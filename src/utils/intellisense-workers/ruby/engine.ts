// ================================================================================================
// IntelliSense Adapter Engine: Ruby (Prism AST + 標準ライブラリ + gems.json + チェーン推論)
// ================================================================================================

import type * as monaco from "monaco-editor";
import { CompletionItemKind, MarkerSeverity, type WorkerAPI, type WorkerCompletionItem } from "../protocol";
import { createRubyPrismContext, getParsedRubyAst, type RawParsedAst, type RawPrismIssue, type RubyCtx } from "./prism";
import {
    RUBY_KERNEL_ENTRIES,
    RUBY_KEYWORDS,
    RUBY_STDLIB_CLASSES,
    type RubyClassDef,
    type RubyMethodDef,
} from "./stdlib";

/** 0-based Unicode コードポイント列を 1-based UTF-16 列へ変換する */
const codePointCol0ToUtf16Col1 = (lineText: string, cpCol0: number): number => {
    const target = Math.max(0, cpCol0);
    let currentCp = 0;
    let utf16Offset = 0;
    for (const ch of lineText) {
        if (currentCp >= target) break;
        utf16Offset += ch.length;
        currentCp += 1;
    }
    return utf16Offset + 1;
};

const toDiagnosticRange = (lines: readonly string[], issue: RawPrismIssue): monaco.IRange => {
    const startLine = Math.max(1, Math.min(lines.length || 1, issue.startLine || 1));
    const startLineText = lines[startLine - 1] ?? "";
    const startColumn = codePointCol0ToUtf16Col1(startLineText, issue.startCharCol);

    const endLineRaw = Math.max(startLine, Math.min(lines.length || 1, issue.endLine || startLine));
    const endLineText = lines[endLineRaw - 1] ?? "";
    let endColumn = codePointCol0ToUtf16Col1(endLineText, issue.endCharCol);

    if (endLineRaw === startLine && endColumn <= startColumn) {
        endColumn = Math.min(startLineText.length + 1, startColumn + 1);
        if (endColumn <= startColumn) endColumn = startColumn + 1;
    }

    return {
        startLineNumber: startLine,
        startColumn,
        endLineNumber: endLineRaw,
        endColumn,
    };
};

const computeOffset = (lines: readonly string[], position: monaco.IPosition): number => {
    let offset = 0;
    const maxLineIdx = Math.min(lines.length - 1, Math.max(0, position.lineNumber - 1));
    for (let i = 0; i < maxLineIdx; i += 1) {
        offset += (lines[i]?.length ?? 0) + 1;
    }
    const lineLen = lines[maxLineIdx]?.length ?? 0;
    return offset + Math.max(0, Math.min(lineLen, position.column - 1));
};

const isPositionInCommentOrString = (code: string, lines: readonly string[], position: monaco.IPosition): boolean => {
    const targetOffset = computeOffset(lines, position);
    let i = 0;
    let inComment = false;
    let quote: string | null = null;

    while (i < targetOffset && i < code.length) {
        const ch = code[i]!;
        if (inComment) {
            if (ch === "\n") inComment = false;
            i += 1;
            continue;
        }
        if (quote) {
            if (ch === "\\") {
                i += 2;
                continue;
            }
            if (ch === quote) {
                quote = null;
            }
            i += 1;
            continue;
        }
        if (ch === "#") {
            inComment = true;
            i += 1;
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            i += 1;
            continue;
        }
        i += 1;
    }

    return inComment || quote !== null;
};

const collectAllInstanceMethods = (
    ctx: RubyCtx,
    className: string,
    visited = new Set<string>(),
    byName = new Map<string, RubyMethodDef>(),
): RubyMethodDef[] => {
    if (visited.has(className)) return [...byName.values()];
    visited.add(className);

    const stdCls: RubyClassDef | undefined = RUBY_STDLIB_CLASSES[className];
    const gemCls = ctx.gemClasses.get(className);

    for (const m of stdCls?.instanceMethods ?? []) {
        if (!byName.has(m.name)) byName.set(m.name, m);
    }
    for (const m of gemCls?.instanceMethods ?? []) {
        if (!byName.has(m.name)) byName.set(m.name, m);
    }

    for (const parent of stdCls?.includes ?? []) {
        collectAllInstanceMethods(ctx, parent, visited, byName);
    }
    for (const parent of gemCls?.includes ?? []) {
        collectAllInstanceMethods(ctx, parent, visited, byName);
    }

    return [...byName.values()];
};

const resolveClassNameWithIncludes = (ctx: RubyCtx, rawName: string, includes: readonly string[]): string | null => {
    if (!rawName) return null;
    if (RUBY_STDLIB_CLASSES[rawName] || ctx.gemClasses.has(rawName)) {
        return rawName;
    }
    for (const ns of includes) {
        const qualified = `${ns}::${rawName}`;
        if (RUBY_STDLIB_CLASSES[qualified] || ctx.gemClasses.has(qualified)) {
            return qualified;
        }
    }
    return null;
};

const collectClassMembers = (ctx: RubyCtx, className: string): RubyMethodDef[] => {
    const stdCls = RUBY_STDLIB_CLASSES[className];
    const gemCls = ctx.gemClasses.get(className);
    const byName = new Map<string, RubyMethodDef>();

    for (const m of stdCls?.classMethods ?? []) byName.set(m.name, m);
    for (const c of stdCls?.constants ?? []) byName.set(c.name, c);
    for (const m of gemCls?.classMethods ?? []) {
        if (!byName.has(m.name)) byName.set(m.name, m);
    }
    return [...byName.values()];
};

const METHOD_RETURN_TYPES: Readonly<Record<string, string>> = {
    // String
    gets: "String",
    readline: "String",
    chomp: "String",
    "chomp!": "String",
    strip: "String",
    lstrip: "String",
    rstrip: "String",
    to_s: "String",
    join: "String",
    upcase: "String",
    downcase: "String",
    swapcase: "String",
    sub: "String",
    gsub: "String",
    chr: "String",
    rjust: "String",
    ljust: "String",
    center: "String",
    delete: "String",
    squeeze: "String",
    tr: "String",
    sprintf: "String",
    format: "String",
    inspect: "String",
    // Array
    readlines: "Array",
    split: "Array",
    map: "Array",
    collect: "Array",
    select: "Array",
    filter: "Array",
    reject: "Array",
    sort: "Array",
    "sort!": "Array",
    sort_by: "Array",
    "sort_by!": "Array",
    chars: "Array",
    bytes: "Array",
    codepoints: "Array",
    to_a: "Array",
    keys: "Array",
    values: "Array",
    uniq: "Array",
    "uniq!": "Array",
    flatten: "Array",
    compact: "Array",
    combination: "Array",
    repeated_combination: "Array",
    permutation: "Array",
    repeated_permutation: "Array",
    product: "Array",
    digits: "Array",
    zip: "Array",
    take: "Array",
    drop: "Array",
    flat_map: "Array",
    minmax: "Array",
    reverse: "Array",
    "reverse!": "Array",
    rotate: "Array",
    transpose: "Array",
    scan: "Array",
    // Hash
    tally: "Hash",
    group_by: "Hash",
    to_h: "Hash",
    invert: "Hash",
    transform_values: "Hash",
    transform_keys: "Hash",
    merge: "Hash",
    "merge!": "Hash",
    // Integer
    to_i: "Integer",
    size: "Integer",
    length: "Integer",
    bytesize: "Integer",
    count: "Integer",
    gcd: "Integer",
    lcm: "Integer",
    ord: "Integer",
    bit_length: "Integer",
    floor: "Integer",
    ceil: "Integer",
    abs: "Integer",
    pred: "Integer",
    next: "Integer",
    succ: "Integer",
    bsearch_index: "Integer",
    index: "Integer",
    rindex: "Integer",
    // Float
    to_f: "Float",
    sqrt: "Float",
    cbrt: "Float",
    log: "Float",
    log2: "Float",
    log10: "Float",
    exp: "Float",
    sin: "Float",
    cos: "Float",
    tan: "Float",
    hypot: "Float",
    // Set & bundled gem helpers
    to_set: "Set",
    to_sorted_a: "SortedContainers::SortedArray",
    to_sorted_set: "SortedContainers::SortedSet",
    to_sorted_h: "SortedContainers::SortedHash",
    to_fenwick_tree: "AcLibraryRb::FenwickTree",
    to_priority_queue: "AcLibraryRb::PriorityQueue",
};

const inferMethodReturnType = (methodName: string): string | null => METHOD_RETURN_TYPES[methodName] ?? null;

type DotReceiverKind =
    | { kind: "instance_of"; rawClassName: string }
    | { kind: "chained_call"; methodName: string }
    | { kind: "expr"; expr: string };

const findMatchingOpen = (text: string, closeIdx: number, openCh: string, closeCh: string): number => {
    let depth = 0;
    for (let i = closeIdx; i >= 0; i -= 1) {
        const ch = text[i]!;
        if (ch === closeCh) depth += 1;
        else if (ch === openCh) {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
};

const extractDotReceiver = (textBeforeDot: string): DotReceiverKind | null => {
    const trimmed = textBeforeDot.trimEnd();
    if (!trimmed) return null;
    const lastCh = trimmed.at(-1)!;

    if (lastCh === ")") {
        const openIdx = findMatchingOpen(trimmed, trimmed.length - 1, "(", ")");
        if (openIdx === -1) return null;
        const beforeParen = trimmed.slice(0, openIdx).trimEnd();
        const ctorMatch = /([A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*)\.new$/.exec(beforeParen);
        if (ctorMatch) {
            return { kind: "instance_of", rawClassName: ctorMatch[1]! };
        }
        const callMatch = /([A-Za-z_][A-Za-z0-9_?!]*)$/.exec(beforeParen);
        if (callMatch) {
            const ret = inferMethodReturnType(callMatch[1]!);
            return ret ? { kind: "instance_of", rawClassName: ret } : null;
        }
        const inner = trimmed.slice(openIdx + 1, trimmed.length - 1);
        if (inner.includes("..")) {
            return { kind: "instance_of", rawClassName: "Range" };
        }
        return null;
    }

    if (lastCh === "}") {
        const openIdx = findMatchingOpen(trimmed, trimmed.length - 1, "{", "}");
        if (openIdx === -1) return null;
        let beforeBrace = trimmed.slice(0, openIdx).trimEnd();
        if (beforeBrace.endsWith(")")) {
            const pOpen = findMatchingOpen(beforeBrace, beforeBrace.length - 1, "(", ")");
            if (pOpen !== -1) beforeBrace = beforeBrace.slice(0, pOpen).trimEnd();
        }
        const blockCallMatch = /([A-Za-z_][A-Za-z0-9_?!]*)$/.exec(beforeBrace);
        if (blockCallMatch && /\.\s*[A-Za-z_][A-Za-z0-9_?!]*$/.test(beforeBrace)) {
            const ret = inferMethodReturnType(blockCallMatch[1]!);
            return ret ? { kind: "instance_of", rawClassName: ret } : null;
        }
        return { kind: "instance_of", rawClassName: "Hash" };
    }

    if (lastCh === "]") {
        const openIdx = findMatchingOpen(trimmed, trimmed.length - 1, "[", "]");
        if (openIdx === -1) return null;
        const beforeBracket = trimmed.slice(0, openIdx).trimEnd();
        if (beforeBracket === "" || !/[A-Za-z0-9_)\]}]$/.test(beforeBracket)) {
            return { kind: "instance_of", rawClassName: "Array" };
        }
        return null;
    }

    if (lastCh === '"' || lastCh === "'") {
        return { kind: "instance_of", rawClassName: "String" };
    }

    const exprMatch =
        /((?:@[A-Za-z_][A-Za-z0-9_]*)|(?:[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)|(?:\d+(?:_\d+)*(?:\.\d+(?:_\d+)*)?))$/.exec(
            trimmed,
        );
    if (!exprMatch) return null;
    const expr = exprMatch[1]!;
    const beforeExpr = trimmed.slice(0, trimmed.length - expr.length).trimEnd();
    if (beforeExpr.endsWith(".")) {
        return { kind: "chained_call", methodName: expr };
    }
    return { kind: "expr", expr };
};

const inferReceiverClassName = (
    ctx: RubyCtx,
    parsed: RawParsedAst,
    receiverExpr: string,
    lineNumber: number,
): string | null => {
    const trimmed = receiverExpr.trim();
    if (trimmed.startsWith("[")) return "Array";
    if (trimmed.startsWith("{")) return "Hash";
    if (trimmed.startsWith('"') || trimmed.startsWith("'")) return "String";
    if (/^\d[\d_]*\.\d[\d_]*$/.test(trimmed)) return "Float";
    if (/^\d[\d_]*$/.test(trimmed)) return "Integer";
    if (trimmed === "STDIN" || trimmed === "STDOUT" || trimmed === "STDERR") return "IO";

    if (trimmed.startsWith("@")) {
        let matchedType = "";
        for (const v of parsed.ivars) {
            if (v.name === trimmed && v.inferredType) matchedType = v.inferredType;
        }
        return matchedType ? resolveClassNameWithIncludes(ctx, matchedType, parsed.includes) : null;
    }

    // ローカル変数（スコープ内かつカーソル以前で最後に型推論された定義を優先）
    let inferred = "";
    for (const v of parsed.locals) {
        const sLine = v.scopeStartLine ?? 1;
        const eLine = v.scopeEndLine ?? Number.MAX_SAFE_INTEGER;
        if (
            v.name === trimmed &&
            lineNumber >= sLine &&
            lineNumber <= eLine &&
            v.line <= lineNumber &&
            v.inferredType
        ) {
            inferred = v.inferredType;
        }
    }
    if (inferred) {
        return resolveClassNameWithIncludes(ctx, inferred, parsed.includes);
    }

    for (const c of parsed.consts) {
        if (c.name === trimmed && c.inferredType) {
            return resolveClassNameWithIncludes(ctx, c.inferredType, parsed.includes);
        }
    }

    return null;
};

const resolveDotMembers = (
    ctx: RubyCtx,
    parsed: RawParsedAst,
    textBeforeDot: string,
    lineNumber: number,
): RubyMethodDef[] => {
    const receiver = extractDotReceiver(textBeforeDot);
    if (!receiver) return [];

    if (receiver.kind === "instance_of") {
        const resolved = resolveClassNameWithIncludes(ctx, receiver.rawClassName, parsed.includes);
        return resolved ? collectAllInstanceMethods(ctx, resolved) : [];
    }

    if (receiver.kind === "chained_call") {
        const retType = inferMethodReturnType(receiver.methodName);
        if (!retType) return [];
        const resolved = resolveClassNameWithIncludes(ctx, retType, parsed.includes);
        return resolved ? collectAllInstanceMethods(ctx, resolved) : [];
    }

    const resolvedConst = resolveClassNameWithIncludes(ctx, receiver.expr, parsed.includes);
    if (resolvedConst) {
        return collectClassMembers(ctx, resolvedConst);
    }

    const userOwnedDefs = parsed.defs.filter((d) => d.owner === receiver.expr && d.singleton);
    if (userOwnedDefs.length > 0) {
        return userOwnedDefs.map((d) => ({
            name: d.name,
            kind: CompletionItemKind.Function,
            signature: `${receiver.expr}.${d.name}(${d.paramsStr})`,
            detail: `${receiver.expr}.${d.name}(${d.paramsStr})`,
            parameters: d.params.map((label) => ({ label })),
            documentation: `User-defined singleton method (line ${d.line})`,
        }));
    }

    const inferredClass = inferReceiverClassName(ctx, parsed, receiver.expr, lineNumber);
    if (inferredClass) {
        return collectAllInstanceMethods(ctx, inferredClass);
    }

    const bareCallType = inferMethodReturnType(receiver.expr);
    if (bareCallType) {
        const resolved = resolveClassNameWithIncludes(ctx, bareCallType, parsed.includes);
        if (resolved) {
            return collectAllInstanceMethods(ctx, resolved);
        }
    }

    return [];
};

const collectNamespaceChildren = (
    ctx: RubyCtx,
    parsed: RawParsedAst,
    namespaceName: string,
    range: monaco.IRange,
): WorkerCompletionItem[] => {
    const prefix = `${namespaceName}::`;
    const items: WorkerCompletionItem[] = [];
    const seen = new Set<string>();

    const addChild = (fullName: string, isModule: boolean, doc: string) => {
        if (!fullName.startsWith(prefix)) return;
        const rest = fullName.slice(prefix.length);
        if (!rest || rest.includes("::") || seen.has(rest)) return;
        seen.add(rest);
        items.push({
            label: rest,
            insertText: rest,
            kind: isModule ? CompletionItemKind.Module : CompletionItemKind.Class,
            detail: fullName,
            documentation: doc,
            sortText: `0_${rest}`,
            range,
        });
    };

    for (const cls of Object.values(RUBY_STDLIB_CLASSES)) {
        addChild(cls.name, !!cls.isModule, cls.documentation);
    }
    for (const gemCls of ctx.gemClasses.values()) {
        addChild(gemCls.name, gemCls.isModule, `Gem ${gemCls.isModule ? "module" : "class"} \`${gemCls.name}\``);
    }
    for (const userCls of parsed.classes) {
        addChild(userCls.name, userCls.kind === "module", `User-defined ${userCls.kind} \`${userCls.name}\``);
    }

    const stdParent = RUBY_STDLIB_CLASSES[namespaceName];
    for (const c of stdParent?.constants ?? []) {
        if (seen.has(c.name)) continue;
        seen.add(c.name);
        items.push({
            label: c.name,
            insertText: c.name,
            kind: CompletionItemKind.Constant,
            ...(c.detail !== undefined ? { detail: c.detail } : {}),
            documentation: c.documentation,
            sortText: `1_${c.name}`,
            range,
        });
    }

    return items;
};

const methodDefToCompletion = (m: RubyMethodDef, sortPrefix: string, range: monaco.IRange): WorkerCompletionItem => ({
    label: m.name,
    insertText: m.name,
    kind: m.kind,
    ...(m.detail !== undefined ? { detail: m.detail } : {}),
    documentation: m.documentation,
    sortText: `${sortPrefix}${m.name}`,
    range,
});

const formatMethodHover = (m: RubyMethodDef): string => {
    const header = m.signature ?? `${m.name}: ${m.detail ?? m.kind}`;
    return `\`\`\`ruby\n${header}\n\`\`\`\n\n${m.documentation}`;
};

const methodDefToSignatureHelp = (m: RubyMethodDef, activeParameter: number): monaco.languages.SignatureHelp | null => {
    if (!m.signature) return null;
    const params = m.parameters ?? [];
    const clamped = params.length === 0 ? 0 : Math.min(activeParameter, params.length - 1);
    return {
        signatures: [
            {
                label: m.signature,
                documentation: m.documentation,
                parameters: params.map((p) => ({
                    label: p.label,
                    ...(p.documentation !== undefined ? { documentation: p.documentation } : {}),
                })),
            },
        ],
        activeSignature: 0,
        activeParameter: clamped,
    };
};

const getWordAt = (
    lines: readonly string[],
    position: monaco.IPosition,
): { word: string; range: monaco.IRange; beforeWord: string } | null => {
    const lineText = lines[position.lineNumber - 1];
    if (lineText === undefined) return null;

    const col0 = Math.max(0, Math.min(lineText.length, position.column - 1));
    const isRubyIdentChar = (ch: string): boolean => /[A-Za-z0-9_?!@]/.test(ch);

    let probe = col0;
    if (probe >= lineText.length || !isRubyIdentChar(lineText[probe]!)) {
        if (probe > 0 && isRubyIdentChar(lineText[probe - 1]!)) {
            probe -= 1;
        } else {
            return null;
        }
    }

    let start = probe;
    while (start > 0 && isRubyIdentChar(lineText[start - 1]!)) start -= 1;
    let end = probe + 1;
    while (end < lineText.length && isRubyIdentChar(lineText[end]!)) end += 1;

    const word = lineText.slice(start, end);
    if (!word || /^[0-9?!]/.test(word)) return null;

    return {
        word,
        beforeWord: lineText.slice(0, start),
        range: {
            startLineNumber: position.lineNumber,
            startColumn: start + 1,
            endLineNumber: position.lineNumber,
            endColumn: end + 1,
        },
    };
};

const parseRubySignatureCall = (
    code: string,
    lines: readonly string[],
    position: monaco.IPosition,
): { beforeDot?: string; callee: string; activeParameter: number } | null => {
    const offset = computeOffset(lines, position);
    const before = code.slice(0, offset);

    let parenDepth = 0;
    let bracketDepth = 0;
    let commaCount = 0;
    let openParenPos = -1;

    let i = before.length - 1;
    while (i >= 0) {
        const ch = before[i]!;
        if (ch === ")") {
            parenDepth += 1;
        } else if (ch === "(") {
            if (parenDepth === 0 && bracketDepth === 0) {
                openParenPos = i;
                break;
            }
            if (parenDepth > 0) parenDepth -= 1;
        } else if (ch === "]" || ch === "}") {
            bracketDepth += 1;
        } else if (ch === "[" || ch === "{") {
            if (bracketDepth > 0) bracketDepth -= 1;
            else break;
        } else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
            commaCount += 1;
        } else if (ch === ";" || ch === "\n") {
            if (parenDepth === 0 && bracketDepth === 0) break;
        }
        i -= 1;
    }

    if (openParenPos <= 0) return null;

    const lineStart = before.lastIndexOf("\n", openParenPos) + 1;
    const head = before.slice(lineStart, openParenPos).trimEnd();
    if (/\bdef\s+[A-Za-z_][A-Za-z0-9_.:?!]*$/.test(head)) {
        return null;
    }

    const dotMemberMatch = /\.([A-Za-z_][A-Za-z0-9_?!]*)$/.exec(head);
    if (dotMemberMatch) {
        return {
            beforeDot: head.slice(0, dotMemberMatch.index),
            callee: dotMemberMatch[1]!,
            activeParameter: commaCount,
        };
    }

    const bareMatch = /([A-Za-z_][A-Za-z0-9_?!]*)$/.exec(head);
    if (bareMatch) {
        return {
            callee: bareMatch[1]!,
            activeParameter: commaCount,
        };
    }

    return null;
};

const SYMBOL_TO_PROC_FALLBACK_CLASSES = ["String", "Integer", "Float", "Array", "Hash", "Enumerable", "Set"] as const;

const inferSymbolToProcElementClass = (beforeAmpColon: string): string | null => {
    const callMatch =
        /\.\s*(?:map|collect|select|filter|reject|sum|sort_by|any\?|all\?|none\?|one\?|count|min_by|max_by|each|flat_map|find|detect|find_index|group_by)\s*\(\s*$/.exec(
            beforeAmpColon,
        );
    if (!callMatch) return null;

    const receiverExpr = beforeAmpColon.slice(0, callMatch.index).trimEnd();
    if (!receiverExpr) return null;

    let exprWithoutParen = receiverExpr;
    if (exprWithoutParen.endsWith(")")) {
        const openIdx = findMatchingOpen(exprWithoutParen, exprWithoutParen.length - 1, "(", ")");
        if (openIdx !== -1) {
            const inner = exprWithoutParen.slice(openIdx + 1, exprWithoutParen.length - 1);
            const beforeParen = exprWithoutParen.slice(0, openIdx).trimEnd();
            if (beforeParen === "" && inner.includes("..")) {
                return "Integer";
            }
            exprWithoutParen = beforeParen;
        }
    }

    const tailIdent = /([A-Za-z_][A-Za-z0-9_?!]*)$/.exec(exprWithoutParen)?.[1];
    if (!tailIdent) return null;

    if (
        tailIdent === "split" ||
        tailIdent === "chars" ||
        tailIdent === "readlines" ||
        tailIdent === "each_line" ||
        tailIdent === "each_char" ||
        tailIdent === "lines" ||
        tailIdent === "scan"
    ) {
        return "String";
    }
    if (tailIdent === "bytes" || tailIdent === "codepoints" || tailIdent === "each_byte" || tailIdent === "digits") {
        return "Integer";
    }
    return null;
};

const collectSymbolToProcCompletions = (
    ctx: RubyCtx,
    parsed: RawParsedAst,
    beforeAmpColon: string,
    prefix: string,
    range: monaco.IRange,
): WorkerCompletionItem[] => {
    const prefixLower = prefix.toLowerCase();
    const items: WorkerCompletionItem[] = [];
    const seen = new Set<string>();

    const pushMethod = (m: RubyMethodDef, sortPrefix: string) => {
        if (seen.has(m.name) || !m.name.toLowerCase().startsWith(prefixLower)) return;
        seen.add(m.name);
        items.push(methodDefToCompletion(m, sortPrefix, range));
    };

    const preferredClass = inferSymbolToProcElementClass(beforeAmpColon);
    if (preferredClass) {
        for (const m of collectAllInstanceMethods(ctx, preferredClass)) {
            pushMethod(m, "0_");
        }
    }

    for (const d of parsed.defs) {
        if (d.singleton || seen.has(d.name) || !d.name.toLowerCase().startsWith(prefixLower)) continue;
        seen.add(d.name);
        const sig = `${d.name}(${d.paramsStr})`;
        items.push({
            label: d.name,
            insertText: d.name,
            kind: CompletionItemKind.Function,
            detail: sig,
            documentation: `User-defined method \`${sig}\` (line ${d.line})`,
            sortText: `1_${d.name}`,
            range,
        });
    }

    for (const clsName of SYMBOL_TO_PROC_FALLBACK_CLASSES) {
        for (const m of collectAllInstanceMethods(ctx, clsName)) {
            pushMethod(m, "2_");
        }
    }

    return items;
};

export const createRubyWorkerApi = (): WorkerAPI => {
    let ctx: RubyCtx | null = null;

    return {
        init: async (rootFolderPath) => {
            try {
                ctx = await createRubyPrismContext(rootFolderPath);
                return { status: "ok" };
            } catch (error) {
                return {
                    status: "error",
                    message: error instanceof Error ? error.message : String(error),
                };
            }
        },

        diagnose: async (code) => {
            if (!ctx) return [];
            const parsed = getParsedRubyAst(ctx, code);
            const lines = code.split(/\r?\n/);
            const markers: monaco.editor.IMarkerData[] = [];

            for (const err of parsed.errors) {
                markers.push({
                    severity: MarkerSeverity.Error,
                    message: err.message,
                    source: "prism",
                    ...toDiagnosticRange(lines, err),
                });
            }

            for (const warn of parsed.warnings) {
                markers.push({
                    severity: MarkerSeverity.Warning,
                    message: warn.message,
                    source: "prism",
                    ...toDiagnosticRange(lines, warn),
                });
            }

            return markers;
        },

        complete: async (code, position) => {
            if (!ctx) return [];
            const lines = code.split(/\r?\n/);
            if (isPositionInCommentOrString(code, lines, position)) {
                return [];
            }

            const parsed = getParsedRubyAst(ctx, code);
            const lineText = lines[position.lineNumber - 1] ?? "";
            const beforeCursor = lineText.slice(0, Math.max(0, position.column - 1));

            // 1. Namespace::prefix 補完（単独の `:symbol` では発火させない）
            const nsMatch = /([A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*)::([A-Za-z0-9_]*)$/.exec(beforeCursor);
            if (nsMatch) {
                const nsName = resolveClassNameWithIncludes(ctx, nsMatch[1]!, parsed.includes) ?? nsMatch[1]!;
                const prefix = nsMatch[2] ?? "";
                const prefixLower = prefix.toLowerCase();
                const range: monaco.IRange = {
                    startLineNumber: position.lineNumber,
                    startColumn: position.column - prefix.length,
                    endLineNumber: position.lineNumber,
                    endColumn: position.column,
                };
                return collectNamespaceChildren(ctx, parsed, nsName, range).filter((item) => {
                    const labelText = typeof item.label === "string" ? item.label : item.label.label;
                    return labelText.toLowerCase().startsWith(prefixLower);
                });
            }

            // 2. receiver.prefix 補完（メソッド呼び出し・チェーンを含む）
            const dotMatch = /\.([A-Za-z0-9_?!]*)$/.exec(beforeCursor);
            if (dotMatch) {
                const textBeforeDot = beforeCursor.slice(0, dotMatch.index);
                const prefix = dotMatch[1] ?? "";
                const prefixLower = prefix.toLowerCase();
                const range: monaco.IRange = {
                    startLineNumber: position.lineNumber,
                    startColumn: position.column - prefix.length,
                    endLineNumber: position.lineNumber,
                    endColumn: position.column,
                };

                return resolveDotMembers(ctx, parsed, textBeforeDot, position.lineNumber)
                    .filter((m) => m.name.toLowerCase().startsWith(prefixLower))
                    .map((m) => methodDefToCompletion(m, "0_", range));
            }

            // 単独の `:`（シンボルリテラル入力）には反応しない。ただし `&:method`（Symbol#to_proc）は補完する
            const ampColonMatch = /&:([A-Za-z0-9_?!]*)$/.exec(beforeCursor);
            if (ampColonMatch) {
                const beforeAmpColon = beforeCursor.slice(0, ampColonMatch.index);
                const prefix = ampColonMatch[1] ?? "";
                const range: monaco.IRange = {
                    startLineNumber: position.lineNumber,
                    startColumn: position.column - prefix.length,
                    endLineNumber: position.lineNumber,
                    endColumn: position.column,
                };
                return collectSymbolToProcCompletions(ctx, parsed, beforeAmpColon, prefix, range);
            }

            if (/(?:^|[^:]):[A-Za-z0-9_]*$/.test(beforeCursor)) {
                return [];
            }

            // 3. 裸の識別子補完
            const identMatch = /(@?[A-Za-z_][A-Za-z0-9_?!]*)$/.exec(beforeCursor);
            const prefix = identMatch?.[1] ?? "";
            const prefixLower = prefix.toLowerCase();
            const range: monaco.IRange = {
                startLineNumber: position.lineNumber,
                startColumn: position.column - prefix.length,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
            };

            const items: WorkerCompletionItem[] = [];
            const seen = new Set<string>();

            // ローカル変数（現在スコープ内）
            for (const v of parsed.locals) {
                const sLine = v.scopeStartLine ?? 1;
                const eLine = v.scopeEndLine ?? Number.MAX_SAFE_INTEGER;
                if (position.lineNumber < sLine || position.lineNumber > eLine || v.line > position.lineNumber)
                    continue;
                if (!v.name.toLowerCase().startsWith(prefixLower) || seen.has(v.name)) continue;
                seen.add(v.name);
                items.push({
                    label: v.name,
                    insertText: v.name,
                    kind: CompletionItemKind.Variable,
                    ...(v.inferredType ? { detail: v.inferredType } : { detail: "local" }),
                    documentation: `Local variable defined at line ${v.line}`,
                    sortText: `0_${v.name}`,
                    range,
                });
            }

            // インスタンス変数
            for (const iv of parsed.ivars) {
                if (!iv.name.toLowerCase().startsWith(prefixLower) || seen.has(iv.name)) continue;
                seen.add(iv.name);
                items.push({
                    label: iv.name,
                    insertText: iv.name,
                    kind: CompletionItemKind.Field,
                    ...(iv.inferredType ? { detail: iv.inferredType } : { detail: "ivar" }),
                    documentation: `Instance variable defined at line ${iv.line}`,
                    sortText: `0_${iv.name}`,
                    range,
                });
            }

            // ユーザー定義メソッド
            for (const d of parsed.defs) {
                if (d.singleton || !d.name.toLowerCase().startsWith(prefixLower) || seen.has(d.name)) continue;
                seen.add(d.name);
                const sig = `${d.name}(${d.paramsStr})`;
                items.push({
                    label: d.name,
                    insertText: d.name,
                    kind: CompletionItemKind.Function,
                    detail: sig,
                    documentation: `User-defined method \`${sig}\` (line ${d.line})`,
                    sortText: `0_${d.name}`,
                    range,
                });
            }

            // ユーザー定義クラス・モジュール・定数 & include 済み gem クラス
            for (const c of parsed.classes) {
                const shortName = c.name.split("::").at(-1) ?? c.name;
                if (!shortName.toLowerCase().startsWith(prefixLower) || seen.has(shortName)) continue;
                seen.add(shortName);
                items.push({
                    label: shortName,
                    insertText: shortName,
                    kind: c.kind === "module" ? CompletionItemKind.Module : CompletionItemKind.Class,
                    detail: c.name,
                    documentation: `User-defined ${c.kind} \`${c.name}\` (line ${c.line})`,
                    sortText: `1_${shortName}`,
                    range,
                });
            }

            for (const c of parsed.consts) {
                if (!c.name.toLowerCase().startsWith(prefixLower) || seen.has(c.name)) continue;
                seen.add(c.name);
                items.push({
                    label: c.name,
                    insertText: c.name,
                    kind: CompletionItemKind.Constant,
                    ...(c.inferredType ? { detail: c.inferredType } : { detail: "constant" }),
                    documentation: `Constant defined at line ${c.line}`,
                    sortText: `1_${c.name}`,
                    range,
                });
            }

            for (const ns of parsed.includes) {
                const nsPrefix = `${ns}::`;
                for (const gemCls of ctx.gemClasses.values()) {
                    if (!gemCls.name.startsWith(nsPrefix)) continue;
                    const shortName = gemCls.name.slice(nsPrefix.length);
                    if (
                        !shortName ||
                        shortName.includes("::") ||
                        !shortName.toLowerCase().startsWith(prefixLower) ||
                        seen.has(shortName)
                    ) {
                        continue;
                    }
                    seen.add(shortName);
                    items.push({
                        label: shortName,
                        insertText: shortName,
                        kind: gemCls.isModule ? CompletionItemKind.Module : CompletionItemKind.Class,
                        detail: gemCls.name,
                        documentation: `Included from \`${ns}\` (\`${gemCls.name}\`)`,
                        sortText: `1_${shortName}`,
                        range,
                    });
                }
            }

            // Kernel メソッド
            for (const k of RUBY_KERNEL_ENTRIES) {
                if (!k.name.toLowerCase().startsWith(prefixLower) || seen.has(k.name)) continue;
                seen.add(k.name);
                items.push(methodDefToCompletion(k, "2_", range));
            }

            // トップレベル標準・gem クラス/モジュール
            for (const cls of Object.values(RUBY_STDLIB_CLASSES)) {
                if (cls.name.includes("::") || !cls.name.toLowerCase().startsWith(prefixLower) || seen.has(cls.name)) {
                    continue;
                }
                seen.add(cls.name);
                items.push({
                    label: cls.name,
                    insertText: cls.name,
                    kind: cls.isModule ? CompletionItemKind.Module : CompletionItemKind.Class,
                    detail: cls.isModule ? "module" : "class",
                    documentation: cls.documentation,
                    sortText: `2_${cls.name}`,
                    range,
                });
            }

            for (const gemCls of ctx.gemClasses.values()) {
                if (
                    gemCls.name.includes("::") ||
                    !gemCls.name.toLowerCase().startsWith(prefixLower) ||
                    seen.has(gemCls.name)
                ) {
                    continue;
                }
                seen.add(gemCls.name);
                items.push({
                    label: gemCls.name,
                    insertText: gemCls.name,
                    kind: gemCls.isModule ? CompletionItemKind.Module : CompletionItemKind.Class,
                    detail: gemCls.isModule ? "gem module" : "gem class",
                    documentation: `Bundled gem ${gemCls.isModule ? "module" : "class"} \`${gemCls.name}\``,
                    sortText: `2_${gemCls.name}`,
                    range,
                });
            }

            // Ruby キーワード
            for (const kw of RUBY_KEYWORDS) {
                if (!kw.toLowerCase().startsWith(prefixLower) || seen.has(kw)) continue;
                seen.add(kw);
                items.push({
                    label: kw,
                    insertText: kw,
                    kind: CompletionItemKind.Keyword,
                    sortText: `3_${kw}`,
                    range,
                });
            }

            return items;
        },

        hover: async (code, position) => {
            if (!ctx) return null;
            const lines = code.split(/\r?\n/);
            if (isPositionInCommentOrString(code, lines, position)) {
                return null;
            }

            const target = getWordAt(lines, position);
            if (!target) return null;

            const parsed = getParsedRubyAst(ctx, code);

            // 1. Namespace::Const のホバー
            const nsMatch = /([A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*)::$/.exec(target.beforeWord);
            if (nsMatch) {
                const fullName = `${nsMatch[1]}::${target.word}`;
                const resolved = resolveClassNameWithIncludes(ctx, fullName, parsed.includes) ?? fullName;
                const stdCls = RUBY_STDLIB_CLASSES[resolved];
                if (stdCls) {
                    return {
                        contents: [
                            {
                                value: `\`\`\`ruby\n${stdCls.isModule ? "module" : "class"} ${stdCls.name}\n\`\`\`\n\n${stdCls.documentation}`,
                            },
                        ],
                        range: target.range,
                    };
                }
                const gemCls = ctx.gemClasses.get(resolved);
                if (gemCls) {
                    return {
                        contents: [
                            {
                                value: `\`\`\`ruby\n${gemCls.isModule ? "module" : "class"} ${gemCls.name}\n\`\`\`\n\nBundled gem ${gemCls.isModule ? "module" : "class"}`,
                            },
                        ],
                        range: target.range,
                    };
                }
            }

            // 2. receiver.method のホバー（メソッド呼び出し・チェーンを含む）
            if (target.beforeWord.trimEnd().endsWith(".")) {
                const textBeforeDot = target.beforeWord.slice(0, target.beforeWord.lastIndexOf("."));
                const hit = resolveDotMembers(ctx, parsed, textBeforeDot, position.lineNumber).find(
                    (m) => m.name === target.word,
                );
                return hit ? { contents: [{ value: formatMethodHover(hit) }], range: target.range } : null;
            }

            // 3. ユーザー定義変数・メソッド・クラス
            const localHit = parsed.locals.find(
                (v) =>
                    v.name === target.word &&
                    position.lineNumber >= (v.scopeStartLine ?? 1) &&
                    position.lineNumber <= (v.scopeEndLine ?? Number.MAX_SAFE_INTEGER),
            );
            if (localHit) {
                const typeLabel = localHit.inferredType || "unknown";
                return {
                    contents: [
                        {
                            value: `\`\`\`ruby\n${localHit.name}: ${typeLabel}\n\`\`\`\n\nLocal variable defined at line ${localHit.line}`,
                        },
                    ],
                    range: target.range,
                };
            }

            const ivarHit = parsed.ivars.find((v) => v.name === target.word);
            if (ivarHit) {
                return {
                    contents: [
                        {
                            value: `\`\`\`ruby\n${ivarHit.name}: ${ivarHit.inferredType || "unknown"}\n\`\`\`\n\nInstance variable defined at line ${ivarHit.line}`,
                        },
                    ],
                    range: target.range,
                };
            }

            const defHit = parsed.defs.find((d) => !d.singleton && d.name === target.word);
            if (defHit) {
                return {
                    contents: [
                        {
                            value: `\`\`\`ruby\ndef ${defHit.name}(${defHit.paramsStr})\n\`\`\`\n\nDefined at line ${defHit.line}`,
                        },
                    ],
                    range: target.range,
                };
            }

            // 4. Kernel・標準クラス・include 済み gem クラス
            const kernelHit = RUBY_KERNEL_ENTRIES.find((k) => k.name === target.word);
            if (kernelHit) {
                return { contents: [{ value: formatMethodHover(kernelHit) }], range: target.range };
            }

            const resolvedClass = resolveClassNameWithIncludes(ctx, target.word, parsed.includes);
            if (resolvedClass) {
                const stdCls = RUBY_STDLIB_CLASSES[resolvedClass];
                if (stdCls) {
                    return {
                        contents: [
                            {
                                value: `\`\`\`ruby\n${stdCls.isModule ? "module" : "class"} ${stdCls.name}\n\`\`\`\n\n${stdCls.documentation}`,
                            },
                        ],
                        range: target.range,
                    };
                }
                const gemCls = ctx.gemClasses.get(resolvedClass);
                if (gemCls) {
                    return {
                        contents: [
                            {
                                value: `\`\`\`ruby\n${gemCls.isModule ? "module" : "class"} ${gemCls.name}\n\`\`\`\n\nBundled gem ${gemCls.isModule ? "module" : "class"}`,
                            },
                        ],
                        range: target.range,
                    };
                }
            }

            return null;
        },

        signatureHelp: async (code, position) => {
            if (!ctx) return null;
            const lines = code.split(/\r?\n/);
            if (isPositionInCommentOrString(code, lines, position)) {
                return null;
            }

            const sigCall = parseRubySignatureCall(code, lines, position);
            if (!sigCall) return null;

            const parsed = getParsedRubyAst(ctx, code);

            if (sigCall.beforeDot !== undefined) {
                const hit = resolveDotMembers(ctx, parsed, sigCall.beforeDot, position.lineNumber).find(
                    (m) => m.name === sigCall.callee,
                );
                return hit ? methodDefToSignatureHelp(hit, sigCall.activeParameter) : null;
            }

            const userDef = parsed.defs.find((d) => !d.singleton && d.name === sigCall.callee);
            if (userDef) {
                const params = userDef.params;
                const clamped = params.length === 0 ? 0 : Math.min(sigCall.activeParameter, params.length - 1);
                return {
                    signatures: [
                        {
                            label: `${userDef.name}(${userDef.paramsStr})`,
                            documentation: `User-defined method (line ${userDef.line})`,
                            parameters: params.map((label) => ({ label })),
                        },
                    ],
                    activeSignature: 0,
                    activeParameter: clamped,
                };
            }

            const kernelHit = RUBY_KERNEL_ENTRIES.find((k) => k.name === sigCall.callee);
            return kernelHit ? methodDefToSignatureHelp(kernelHit, sigCall.activeParameter) : null;
        },
    };
};
