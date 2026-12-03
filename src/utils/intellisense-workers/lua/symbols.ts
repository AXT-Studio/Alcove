// ================================================================================================
// Lua 5.4 耐障害字句スキャナ・シンボル抽出・カーソルコンテキスト解析
// ================================================================================================

import type * as monaco from "monaco-editor";
import { LUA_KEYWORDS, LUA_MODULE_NAMES } from "./stdlib";

export type LuaInferredType = "string" | "file" | "table" | "function" | "unknown";

export type LuaLocalSymbol = {
    name: string;
    kind: "variable" | "function" | "parameter";
    inferredType: LuaInferredType;
    /** `local m = math` のような標準モジュールエイリアス */
    moduleAlias?: string;
    /** テーブルリテラルのトップレベルキー */
    tableFields?: string[];
    signature?: string;
    params?: string[];
    lineNumber: number;
    /** スコープの開始・終了オフセット（UTF-16 0-based） */
    scopeStart: number;
    scopeEnd: number;
};

export type LuaParsedDoc = {
    lineStarts: number[];
    tokens: LuaToken[];
    nonCodeSpans: Array<{ start: number; end: number }>;
    symbols: LuaLocalSymbol[];
    tableMethods: Map<string, LuaLocalSymbol[]>;
};

type TokenKind = "ident" | "string" | "number" | "punct" | "eof";

type LuaToken = {
    kind: TokenKind;
    value: string;
    start: number;
    end: number;
    lineNumber: number;
    column: number;
};

const KEYWORD_SET = new Set(LUA_KEYWORDS);
const MODULE_SET = new Set(LUA_MODULE_NAMES);

const isIdentStart = (ch: string): boolean => /[A-Za-z_]/.test(ch);
const isIdentPart = (ch: string): boolean => /[A-Za-z0-9_]/.test(ch);
const isDigit = (ch: string): boolean => /[0-9]/.test(ch);
const isWhitespace = (ch: string): boolean =>
    ch === " " || ch === "\t" || ch === "\r" || ch === "\n" || ch === "\f" || ch === "\v";

const computeLineStarts = (code: string): number[] => {
    const starts = [0];
    for (let i = 0; i < code.length; i += 1) {
        if (code[i] === "\n") {
            starts.push(i + 1);
        }
    }
    return starts;
};

export const positionToOffset = (lineStarts: readonly number[], codeLength: number, pos: monaco.IPosition): number => {
    const lineIdx = Math.max(0, Math.min(lineStarts.length - 1, pos.lineNumber - 1));
    const lineStart = lineStarts[lineIdx] ?? 0;
    const nextLineStart = lineIdx + 1 < lineStarts.length ? (lineStarts[lineIdx + 1] ?? codeLength) - 1 : codeLength;
    return Math.max(lineStart, Math.min(nextLineStart, lineStart + Math.max(0, pos.column - 1)));
};

export const offsetToPosition = (lineStarts: readonly number[], offset: number): monaco.IPosition => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const start = lineStarts[mid] ?? 0;
        if (start <= offset) {
            lo = mid + 1;
        } else {
            hi = mid - 1;
        }
    }
    const lineIdx = Math.max(0, hi);
    return {
        lineNumber: lineIdx + 1,
        column: offset - (lineStarts[lineIdx] ?? 0) + 1,
    };
};

/** `[[...]]` / `[=[...]=]` の開始 `=` の数を返す（該当しなければ -1） */
const matchLongBracketOpen = (code: string, pos: number): number => {
    if (code[pos] !== "[") return -1;
    let i = pos + 1;
    let eq = 0;
    while (i < code.length && code[i] === "=") {
        eq += 1;
        i += 1;
    }
    if (code[i] === "[") return eq;
    return -1;
};

/** `[=[...]=]` の終端直後のオフセットを返す */
const scanLongBracketEnd = (code: string, startAfterOpen: number, eqCount: number): number => {
    let i = startAfterOpen;
    while (i < code.length) {
        if (code[i] === "]") {
            let j = i + 1;
            let eq = 0;
            while (j < code.length && code[j] === "=" && eq < eqCount) {
                eq += 1;
                j += 1;
            }
            if (eq === eqCount && code[j] === "]") {
                return j + 1;
            }
        }
        i += 1;
    }
    return code.length;
};

const scanShortStringEnd = (code: string, openPos: number, quote: string): number => {
    let i = openPos + 1;
    while (i < code.length) {
        const ch = code[i]!;
        if (ch === "\\") {
            i += 2;
            continue;
        }
        if (ch === quote) {
            return i + 1;
        }
        if (ch === "\n" || ch === "\r") {
            return i;
        }
        i += 1;
    }
    return code.length;
};

const tokenizeLua = (code: string, lineStarts: readonly number[]) => {
    const tokens: LuaToken[] = [];
    const nonCodeSpans: Array<{ start: number; end: number }> = [];
    let i = 0;

    while (i < code.length) {
        const ch = code[i]!;
        if (isWhitespace(ch)) {
            i += 1;
            continue;
        }

        // コメント
        if (ch === "-" && code[i + 1] === "-") {
            const start = i;
            const eq = matchLongBracketOpen(code, i + 2);
            if (eq >= 0) {
                const end = scanLongBracketEnd(code, i + 2 + eq + 2, eq);
                nonCodeSpans.push({ start, end });
                i = end;
            } else {
                let end = i + 2;
                while (end < code.length && code[end] !== "\n") {
                    end += 1;
                }
                nonCodeSpans.push({ start, end });
                i = end;
            }
            continue;
        }

        // 短文字列
        if (ch === '"' || ch === "'") {
            const start = i;
            const end = scanShortStringEnd(code, i, ch);
            nonCodeSpans.push({ start, end });
            const pos = offsetToPosition(lineStarts, start);
            tokens.push({
                kind: "string",
                value: code.slice(start, end),
                start,
                end,
                lineNumber: pos.lineNumber,
                column: pos.column,
            });
            i = end;
            continue;
        }

        // 長文字列 [[...]] / [=[...]=]
        const longEq = matchLongBracketOpen(code, i);
        if (longEq >= 0) {
            const start = i;
            const end = scanLongBracketEnd(code, i + longEq + 2, longEq);
            nonCodeSpans.push({ start, end });
            const pos = offsetToPosition(lineStarts, start);
            tokens.push({
                kind: "string",
                value: code.slice(start, end),
                start,
                end,
                lineNumber: pos.lineNumber,
                column: pos.column,
            });
            i = end;
            continue;
        }

        // 識別子・キーワード
        if (isIdentStart(ch)) {
            const start = i;
            i += 1;
            while (i < code.length && isIdentPart(code[i]!)) {
                i += 1;
            }
            const pos = offsetToPosition(lineStarts, start);
            tokens.push({
                kind: "ident",
                value: code.slice(start, i),
                start,
                end: i,
                lineNumber: pos.lineNumber,
                column: pos.column,
            });
            continue;
        }

        // 数値リテラル（簡易スキャン）
        if (isDigit(ch) || (ch === "." && isDigit(code[i + 1] ?? ""))) {
            const start = i;
            i += 1;
            while (i < code.length && /[0-9A-Fa-fxXpP._]/.test(code[i]!)) {
                if (
                    (code[i] === "e" || code[i] === "E" || code[i] === "p" || code[i] === "P") &&
                    (code[i + 1] === "+" || code[i + 1] === "-")
                ) {
                    i += 2;
                    continue;
                }
                i += 1;
            }
            const pos = offsetToPosition(lineStarts, start);
            tokens.push({
                kind: "number",
                value: code.slice(start, i),
                start,
                end: i,
                lineNumber: pos.lineNumber,
                column: pos.column,
            });
            continue;
        }

        // 複数文字記号
        const three = code.slice(i, i + 3);
        const two = code.slice(i, i + 2);
        const punct =
            three === "..."
                ? "..."
                : two === ".." ||
                    two === "==" ||
                    two === "~=" ||
                    two === "<=" ||
                    two === ">=" ||
                    two === "//" ||
                    two === "::" ||
                    two === "<<" ||
                    two === ">>"
                  ? two
                  : ch;
        const start = i;
        i += punct.length;
        const pos = offsetToPosition(lineStarts, start);
        tokens.push({
            kind: "punct",
            value: punct,
            start,
            end: i,
            lineNumber: pos.lineNumber,
            column: pos.column,
        });
    }

    return { tokens, nonCodeSpans };
};

const inferTypeFromRhs = (
    tokens: readonly LuaToken[],
    startIdx: number,
    aliases: ReadonlyMap<string, string>,
): { inferredType: LuaInferredType; moduleAlias?: string; tableFields?: string[] } => {
    const first = tokens[startIdx];
    if (!first) return { inferredType: "unknown" };

    if (first.kind === "string") {
        return { inferredType: "string" };
    }

    // 標準モジュールエイリアス: local m = math
    if (first.kind === "ident" && !KEYWORD_SET.has(first.value)) {
        const next = tokens[startIdx + 1];
        const isStandalone =
            !next || (next.value !== "." && next.value !== ":" && next.value !== "(" && next.value !== "[");
        if (isStandalone) {
            if (MODULE_SET.has(first.value)) {
                return { inferredType: "table", moduleAlias: first.value };
            }
            const aliased = aliases.get(first.value);
            if (aliased) {
                return { inferredType: "table", moduleAlias: aliased };
            }
        }
    }

    // io.stdin / io.stdout / io.stderr / io.open(...) / io.tmpfile()
    if (first.kind === "ident" && first.value === "io" && tokens[startIdx + 1]?.value === ".") {
        const member = tokens[startIdx + 2]?.value;
        if (
            member === "stdin" ||
            member === "stdout" ||
            member === "stderr" ||
            member === "open" ||
            member === "tmpfile"
        ) {
            return { inferredType: "file" };
        }
        if (member === "read") {
            return { inferredType: "string" };
        }
    }

    // string.* / table.concat(...)
    if (first.kind === "ident" && tokens[startIdx + 1]?.value === ".") {
        const modName = aliases.get(first.value) ?? first.value;
        const member = tokens[startIdx + 2]?.value;
        if (
            modName === "string" &&
            member &&
            member !== "byte" &&
            member !== "find" &&
            member !== "len" &&
            member !== "packsize"
        ) {
            return { inferredType: "string" };
        }
        if (modName === "table" && member === "concat") {
            return { inferredType: "string" };
        }
    }

    // テーブルリテラル { a = 1, b = 2 }
    if (first.kind === "punct" && first.value === "{") {
        const fields: string[] = [];
        let depth = 1;
        let idx = startIdx + 1;
        while (idx < tokens.length && depth > 0) {
            const tok = tokens[idx]!;
            if (tok.value === "{") depth += 1;
            else if (tok.value === "}") depth -= 1;
            else if (
                depth === 1 &&
                tok.kind === "ident" &&
                !KEYWORD_SET.has(tok.value) &&
                tokens[idx + 1]?.value === "="
            ) {
                fields.push(tok.value);
            }
            idx += 1;
        }
        return { inferredType: "table", tableFields: fields };
    }

    if (first.kind === "ident" && first.value === "function") {
        return { inferredType: "function" };
    }

    return { inferredType: "unknown" };
};

const skipLocalAttribute = (tokens: readonly LuaToken[], idx: number): number => {
    // Lua 5.4: <const> / <close>
    if (tokens[idx]?.value === "<" && tokens[idx + 1]?.kind === "ident" && tokens[idx + 2]?.value === ">") {
        return idx + 3;
    }
    return idx;
};

const parseParamList = (
    tokens: readonly LuaToken[],
    openParenIdx: number,
): { params: string[]; afterCloseIdx: number } => {
    const params: string[] = [];
    let i = openParenIdx + 1;
    while (i < tokens.length) {
        const tok = tokens[i]!;
        if (tok.value === ")") {
            return { params, afterCloseIdx: i + 1 };
        }
        if (tok.kind === "ident" && !KEYWORD_SET.has(tok.value)) {
            params.push(tok.value);
        } else if (tok.value === "...") {
            params.push("...");
        }
        i += 1;
    }
    return { params, afterCloseIdx: i };
};

export const parseLuaDocument = (code: string): LuaParsedDoc => {
    const lineStarts = computeLineStarts(code);
    const { tokens, nonCodeSpans } = tokenizeLua(code, lineStarts);
    const symbols: LuaLocalSymbol[] = [];
    const tableMethods = new Map<string, LuaLocalSymbol[]>();
    const aliases = new Map<string, string>();
    const blockStack: Array<{ kind: string; symbolsStartIndex: number }> = [];

    const closeBlock = (endOffset: number) => {
        const frame = blockStack.pop();
        if (!frame) return;
        for (let j = frame.symbolsStartIndex; j < symbols.length; j += 1) {
            const sym = symbols[j]!;
            if (sym.scopeEnd === code.length) {
                sym.scopeEnd = endOffset;
            }
        }
    };

    let i = 0;
    while (i < tokens.length) {
        const tok = tokens[i]!;

        if (tok.kind === "ident") {
            // ブロック開始キーワード
            if (tok.value === "do" || tok.value === "then" || tok.value === "repeat") {
                blockStack.push({ kind: tok.value, symbolsStartIndex: symbols.length });
                i += 1;
                continue;
            }
            if (tok.value === "else") {
                closeBlock(tok.start);
                blockStack.push({ kind: "else", symbolsStartIndex: symbols.length });
                i += 1;
                continue;
            }
            if (tok.value === "elseif") {
                closeBlock(tok.start);
                i += 1;
                continue;
            }
            if (tok.value === "end" || tok.value === "until") {
                closeBlock(tok.end);
                i += 1;
                continue;
            }

            // local function name(...) / local a, b = ...
            if (tok.value === "local") {
                const next = tokens[i + 1];
                if (next?.kind === "ident" && next.value === "function") {
                    const fnNameTok = tokens[i + 2];
                    if (
                        fnNameTok?.kind === "ident" &&
                        !KEYWORD_SET.has(fnNameTok.value) &&
                        tokens[i + 3]?.value === "("
                    ) {
                        const { params, afterCloseIdx } = parseParamList(tokens, i + 3);
                        const fnSym: LuaLocalSymbol = {
                            name: fnNameTok.value,
                            kind: "function",
                            inferredType: "function",
                            signature: `${fnNameTok.value}(${params.join(", ")})`,
                            params,
                            lineNumber: fnNameTok.lineNumber,
                            scopeStart: fnNameTok.start,
                            scopeEnd: code.length,
                        };
                        symbols.push(fnSym);
                        blockStack.push({ kind: "function", symbolsStartIndex: symbols.length });
                        for (const p of params) {
                            if (p !== "...") {
                                symbols.push({
                                    name: p,
                                    kind: "parameter",
                                    inferredType: "unknown",
                                    lineNumber: fnNameTok.lineNumber,
                                    scopeStart: fnNameTok.start,
                                    scopeEnd: code.length,
                                });
                            }
                        }
                        i = afterCloseIdx;
                        continue;
                    }
                }

                // local v1 [<attr>], v2 [<attr>] [= expr1, expr2]
                const declNames: LuaToken[] = [];
                let cursor = i + 1;
                while (cursor < tokens.length) {
                    const nameTok = tokens[cursor];
                    if (!nameTok || nameTok.kind !== "ident" || KEYWORD_SET.has(nameTok.value)) break;
                    declNames.push(nameTok);
                    cursor = skipLocalAttribute(tokens, cursor + 1);
                    if (tokens[cursor]?.value === ",") {
                        cursor += 1;
                        continue;
                    }
                    break;
                }

                if (declNames.length > 0) {
                    const rhsByIndex = new Map<number, ReturnType<typeof inferTypeFromRhs>>();
                    if (tokens[cursor]?.value === "=") {
                        let rhsIdx = cursor + 1;
                        let exprIdx = 0;
                        rhsByIndex.set(exprIdx, inferTypeFromRhs(tokens, rhsIdx, aliases));
                        let parenDepth = 0;
                        while (rhsIdx < tokens.length && exprIdx + 1 < declNames.length) {
                            const t = tokens[rhsIdx]!;
                            if (t.value === "(" || t.value === "{" || t.value === "[") parenDepth += 1;
                            else if (t.value === ")" || t.value === "}" || t.value === "]")
                                parenDepth = Math.max(0, parenDepth - 1);
                            else if (parenDepth === 0 && t.value === ",") {
                                exprIdx += 1;
                                rhsByIndex.set(exprIdx, inferTypeFromRhs(tokens, rhsIdx + 1, aliases));
                            } else if (
                                parenDepth === 0 &&
                                t.kind === "ident" &&
                                KEYWORD_SET.has(t.value) &&
                                t.value !== "function" &&
                                t.value !== "true" &&
                                t.value !== "false" &&
                                t.value !== "nil" &&
                                t.value !== "not" &&
                                t.value !== "and" &&
                                t.value !== "or"
                            ) {
                                break;
                            }
                            rhsIdx += 1;
                        }
                    }

                    for (let idx = 0; idx < declNames.length; idx += 1) {
                        const nameTok = declNames[idx]!;
                        const inferred = rhsByIndex.get(idx) ?? { inferredType: "unknown" };
                        if (inferred.moduleAlias) {
                            aliases.set(nameTok.value, inferred.moduleAlias);
                        }
                        symbols.push({
                            name: nameTok.value,
                            kind: "variable",
                            inferredType: inferred.inferredType,
                            ...(inferred.moduleAlias !== undefined ? { moduleAlias: inferred.moduleAlias } : {}),
                            ...(inferred.tableFields !== undefined ? { tableFields: inferred.tableFields } : {}),
                            lineNumber: nameTok.lineNumber,
                            scopeStart: nameTok.start,
                            scopeEnd: code.length,
                        });
                    }
                    i = cursor;
                    continue;
                }
            }

            // function name(...) / function T.name(...) / function T:name(...) / 無名 function(...)
            if (tok.value === "function") {
                const firstName = tokens[i + 1];
                if (firstName?.value === "(") {
                    const { params, afterCloseIdx } = parseParamList(tokens, i + 1);
                    blockStack.push({ kind: "function", symbolsStartIndex: symbols.length });
                    for (const p of params) {
                        if (p !== "...") {
                            symbols.push({
                                name: p,
                                kind: "parameter",
                                inferredType: "unknown",
                                lineNumber: tok.lineNumber,
                                scopeStart: tok.start,
                                scopeEnd: code.length,
                            });
                        }
                    }
                    i = afterCloseIdx;
                    continue;
                }
                if (firstName?.kind === "ident" && !KEYWORD_SET.has(firstName.value)) {
                    let cursor = i + 2;
                    let receiver = firstName.value;
                    let memberSep: "." | ":" | null = null;
                    let memberName = "";
                    while (tokens[cursor]?.value === "." || tokens[cursor]?.value === ":") {
                        const sep = tokens[cursor]!.value as "." | ":";
                        const part = tokens[cursor + 1];
                        if (!part || part.kind !== "ident" || KEYWORD_SET.has(part.value)) break;
                        if (memberName) receiver = `${receiver}.${memberName}`;
                        memberSep = sep;
                        memberName = part.value;
                        cursor += 2;
                        if (sep === ":") break;
                    }
                    if (tokens[cursor]?.value === "(") {
                        const { params, afterCloseIdx } = parseParamList(tokens, cursor);
                        const fullName = memberSep ? `${receiver}${memberSep}${memberName}` : firstName.value;
                        const fnSym: LuaLocalSymbol = {
                            name: memberSep ? memberName : firstName.value,
                            kind: "function",
                            inferredType: "function",
                            signature: `${fullName}(${params.join(", ")})`,
                            params,
                            lineNumber: firstName.lineNumber,
                            scopeStart: 0,
                            scopeEnd: code.length,
                        };
                        if (memberSep === ":" || memberSep === ".") {
                            const existing = tableMethods.get(receiver) ?? [];
                            existing.push(fnSym);
                            tableMethods.set(receiver, existing);
                        } else {
                            symbols.push(fnSym);
                        }
                        blockStack.push({ kind: "function", symbolsStartIndex: symbols.length });
                        for (const p of params) {
                            if (p !== "...") {
                                symbols.push({
                                    name: p,
                                    kind: "parameter",
                                    inferredType: "unknown",
                                    lineNumber: firstName.lineNumber,
                                    scopeStart: firstName.start,
                                    scopeEnd: code.length,
                                });
                            }
                        }
                        i = afterCloseIdx;
                        continue;
                    }
                }
            }

            // for i = ... / for k, v in ...
            if (tok.value === "for") {
                const loopVars: LuaToken[] = [];
                let cursor = i + 1;
                while (cursor < tokens.length) {
                    const v = tokens[cursor];
                    if (!v || v.kind !== "ident" || KEYWORD_SET.has(v.value)) break;
                    loopVars.push(v);
                    if (tokens[cursor + 1]?.value === ",") {
                        cursor += 2;
                        continue;
                    }
                    cursor += 1;
                    break;
                }
                if (loopVars.length > 0 && (tokens[cursor]?.value === "=" || tokens[cursor]?.value === "in")) {
                    blockStack.push({ kind: "for", symbolsStartIndex: symbols.length });
                    for (const v of loopVars) {
                        symbols.push({
                            name: v.value,
                            kind: "variable",
                            inferredType: "unknown",
                            lineNumber: v.lineNumber,
                            scopeStart: v.start,
                            scopeEnd: code.length,
                        });
                    }
                    i = cursor + 1;
                    continue;
                }
            }
        }

        i += 1;
    }

    return {
        lineStarts,
        tokens,
        nonCodeSpans,
        symbols,
        tableMethods,
    };
};

export const isInsideNonCode = (parsed: LuaParsedDoc, offset: number): boolean => {
    for (const span of parsed.nonCodeSpans) {
        if (offset > span.start && offset <= span.end) {
            return true;
        }
        if (span.start > offset) break;
    }
    return false;
};

export const getVisibleSymbolsAt = (parsed: LuaParsedDoc, offset: number): LuaLocalSymbol[] => {
    const byName = new Map<string, LuaLocalSymbol>();
    for (const sym of parsed.symbols) {
        if (offset >= sym.scopeStart && offset <= sym.scopeEnd) {
            byName.set(sym.name, sym);
        }
    }
    return [...byName.values()];
};

export type LuaCompletionContext =
    | { kind: "none" }
    | {
          kind: "member";
          receiver: string;
          separator: "." | ":";
          prefix: string;
          replaceRange: monaco.IRange;
      }
    | {
          kind: "identifier";
          prefix: string;
          replaceRange: monaco.IRange;
      };

export const analyzeCompletionContext = (
    code: string,
    parsed: LuaParsedDoc,
    position: monaco.IPosition,
): LuaCompletionContext => {
    const offset = positionToOffset(parsed.lineStarts, code.length, position);
    if (isInsideNonCode(parsed, offset)) {
        return { kind: "none" };
    }

    // カーソル直前の同一行テキストを切り出してチェーンを解析する
    const lineStart = parsed.lineStarts[position.lineNumber - 1] ?? 0;
    const beforeCursor = code.slice(lineStart, offset);

    // 例: "io.stdin:re" / "math.fl" / "s:"
    const memberMatch = /([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)([.:])([A-Za-z_][A-Za-z0-9_]*)?$/.exec(
        beforeCursor,
    );
    if (memberMatch) {
        const receiver = memberMatch[1]!;
        const separator = memberMatch[2]! as "." | ":";
        const prefix = memberMatch[3] ?? "";
        return {
            kind: "member",
            receiver,
            separator,
            prefix,
            replaceRange: {
                startLineNumber: position.lineNumber,
                startColumn: position.column - prefix.length,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
            },
        };
    }

    const identMatch = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(beforeCursor);
    const prefix = identMatch?.[1] ?? "";
    return {
        kind: "identifier",
        prefix,
        replaceRange: {
            startLineNumber: position.lineNumber,
            startColumn: position.column - prefix.length,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
        },
    };
};

export type LuaHoverTarget = {
    word: string;
    receiver?: string;
    separator?: "." | ":";
    range: monaco.IRange;
};

export const analyzeHoverTarget = (
    code: string,
    parsed: LuaParsedDoc,
    position: monaco.IPosition,
): LuaHoverTarget | null => {
    const offset = positionToOffset(parsed.lineStarts, code.length, position);
    if (isInsideNonCode(parsed, offset)) return null;

    // カーソル位置（または直前文字）が識別子文字の上にあるか判定
    let probe = offset;
    if (probe >= code.length || !isIdentPart(code[probe]!)) {
        if (probe > 0 && isIdentPart(code[probe - 1]!)) {
            probe -= 1;
        } else {
            return null;
        }
    }

    let start = probe;
    while (start > 0 && isIdentPart(code[start - 1]!)) start -= 1;
    let end = probe + 1;
    while (end < code.length && isIdentPart(code[end]!)) end += 1;

    const word = code.slice(start, end);
    if (!word || !isIdentStart(word[0]!)) return null;

    const startPos = offsetToPosition(parsed.lineStarts, start);
    const endPos = offsetToPosition(parsed.lineStarts, end);
    const range: monaco.IRange = {
        startLineNumber: startPos.lineNumber,
        startColumn: startPos.column,
        endLineNumber: endPos.lineNumber,
        endColumn: endPos.column,
    };

    const lineStart = parsed.lineStarts[range.startLineNumber - 1] ?? 0;
    const beforeWord = code.slice(lineStart, start);
    const chainMatch = /([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)([.:])$/.exec(beforeWord);
    if (chainMatch) {
        return {
            word,
            receiver: chainMatch[1]!,
            separator: chainMatch[2]! as "." | ":",
            range,
        };
    }

    return { word, range };
};

export type LuaSignatureContext = {
    calleeName: string;
    receiver?: string;
    separator?: "." | ":";
    activeParameter: number;
};

export const analyzeSignatureContext = (
    code: string,
    parsed: LuaParsedDoc,
    position: monaco.IPosition,
): LuaSignatureContext | null => {
    const offset = positionToOffset(parsed.lineStarts, code.length, position);
    if (isInsideNonCode(parsed, offset)) return null;

    const tokensBefore = parsed.tokens.filter((t) => t.end <= offset);
    let parenDepth = 0;
    let bracketDepth = 0;
    let commaCount = 0;
    let openParenIndex = -1;

    for (let i = tokensBefore.length - 1; i >= 0; i -= 1) {
        const tok = tokensBefore[i]!;
        if (tok.kind === "punct") {
            if (tok.value === ")") {
                parenDepth += 1;
            } else if (tok.value === "(") {
                if (parenDepth === 0 && bracketDepth === 0) {
                    openParenIndex = i;
                    break;
                }
                if (parenDepth > 0) parenDepth -= 1;
            } else if (tok.value === "}" || tok.value === "]") {
                bracketDepth += 1;
            } else if (tok.value === "{" || tok.value === "[") {
                if (bracketDepth > 0) bracketDepth -= 1;
                else break;
            } else if (tok.value === "," && parenDepth === 0 && bracketDepth === 0) {
                commaCount += 1;
            } else if (tok.value === ";") {
                break;
            }
        } else if (tok.kind === "ident" && (tok.value === "end" || tok.value === "then" || tok.value === "do")) {
            if (parenDepth === 0 && bracketDepth === 0) break;
        }
    }

    if (openParenIndex <= 0) return null;

    const calleeTok = tokensBefore[openParenIndex - 1];
    if (!calleeTok || calleeTok.kind !== "ident" || KEYWORD_SET.has(calleeTok.value)) {
        return null;
    }

    // 関数定義ヘッダ `function foo(` は呼び出しではないので除外する
    const prevTok = tokensBefore[openParenIndex - 2];
    if (prevTok?.kind === "ident" && prevTok.value === "function") {
        return null;
    }

    // `receiver.fn(` / `receiver:fn(` / `io.stdin:read(` のチェーンを辿る
    if (prevTok && (prevTok.value === "." || prevTok.value === ":")) {
        const parts: string[] = [];
        let cursor = openParenIndex - 3;
        while (cursor >= 0) {
            const identTok = tokensBefore[cursor];
            if (!identTok || identTok.kind !== "ident" || KEYWORD_SET.has(identTok.value)) break;
            parts.unshift(identTok.value);
            if (tokensBefore[cursor - 1]?.value === ".") {
                cursor -= 2;
                continue;
            }
            break;
        }
        if (parts.length > 0 && !(cursor >= 0 && tokensBefore[cursor - 1]?.value === "function")) {
            return {
                calleeName: calleeTok.value,
                receiver: parts.join("."),
                separator: prevTok.value as "." | ":",
                activeParameter: commaCount,
            };
        }
    }

    return {
        calleeName: calleeTok.value,
        activeParameter: commaCount,
    };
};
