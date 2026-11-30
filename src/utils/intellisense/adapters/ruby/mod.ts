// ================================================================================================
// IntelliSense Adapter Module: Ruby (ruby+stdlib.wasm 内蔵 Prism + 静的標準定義 + gems.json)
// ================================================================================================

import {
    ConsoleStdout,
    Directory,
    File,
    OpenFile,
    PreopenDirectory,
    WASI,
    type Inode,
} from "@bjorn3/browser_wasi_shim";
import { RubyVM } from "@ruby/wasm-wasi/dist/vm";
import type {
    CompletionItem,
    Diagnostic,
    HoverInfo,
    IntelliSenseAdapterAnalyzeSatisfies,
    IntelliSenseAdapterCompleteSatisfies,
    IntelliSenseAdapterHoverSatisfies,
    IntelliSenseAdapterInitSatisfies,
    IntelliSenseAdapterSignatureHelpSatisfies,
    SignatureHelpInfo,
    TextPosition,
    TextRange,
} from "@/utils/intellisense/protocol";
import { RUBY_GEMS_JSON_RELATIVE_DEST, RUBY_WASM_RELATIVE_DEST } from "../../../language-adapters/ruby/gems";
import {
    RUBY_KERNEL_ENTRIES,
    RUBY_KEYWORDS,
    RUBY_STDLIB_CLASSES,
    type RubyClassDef,
    type RubyMethodDef,
} from "./stdlib";

type RawPrismIssue = {
    message: string;
    startLine: number;
    startCharCol: number;
    endLine: number;
    endCharCol: number;
};

type RawRubyClass = {
    name: string;
    kind: "class" | "module";
    line: number;
};

type RawRubyDef = {
    name: string;
    owner: string;
    singleton: boolean;
    paramsStr: string;
    params: string[];
    line: number;
};

type RawRubyVar = {
    name: string;
    inferredType: string;
    line: number;
    scopeStartLine?: number;
    scopeEndLine?: number;
};

type RawParsedAst = {
    errors: RawPrismIssue[];
    warnings: RawPrismIssue[];
    classes: RawRubyClass[];
    defs: RawRubyDef[];
    locals: RawRubyVar[];
    ivars: RawRubyVar[];
    consts: RawRubyVar[];
    includes: string[];
};

type RawGemMethod = {
    name: string;
    paramsStr: string;
    params: string[];
};

type RawGemClass = {
    name: string;
    kind: "class" | "module";
    includes: string[];
    classMethods: RawGemMethod[];
    instanceMethods: RawGemMethod[];
};

export type RubyGemClassMeta = {
    name: string;
    isModule: boolean;
    includes: string[];
    classMethods: RubyMethodDef[];
    instanceMethods: RubyMethodDef[];
};

export type Ctx = {
    vm: RubyVM;
    root: Directory;
    enc: TextEncoder;
    gemClasses: Map<string, RubyGemClassMeta>;
    lastCode?: string;
    lastParsed?: RawParsedAst;
};

const isRemoteUrl = (value: string): boolean => /^(?:https?|chrome-extension|moz-extension):\/\//.test(value);

const loadRubyAssets = async (
    rootFolderPath: string,
): Promise<{ wasmModule: WebAssembly.Module; gemsText: string | null }> => {
    const base = rootFolderPath.replace(/\/+$/, "");

    if (isRemoteUrl(rootFolderPath)) {
        const wasmRes = await fetch(`${base}/${RUBY_WASM_RELATIVE_DEST}`);
        if (!wasmRes.ok) {
            throw new Error(`Failed to fetch ${RUBY_WASM_RELATIVE_DEST}: ${wasmRes.status} ${wasmRes.statusText}`);
        }
        const wasmModule = await WebAssembly.compileStreaming(wasmRes);

        let gemsText: string | null = null;
        try {
            const gemsRes = await fetch(`${base}/${RUBY_GEMS_JSON_RELATIVE_DEST}`);
            if (gemsRes.ok) {
                gemsText = await gemsRes.text();
            }
        } catch {
            // gems.json が取得できなくても標準ライブラリ＋Prismのみで動作を継続する
        }
        return { wasmModule, gemsText };
    }

    // Rolldown がブラウザ Worker バンドルへ Node 専用依存を取り込まないよう動的指定する
    const fsMod = "node:fs/promises";
    const { readFile } = (await import(/* @vite-ignore */ fsMod)) as typeof import("node:fs/promises");
    const wasmBytes = await readFile(`${base}/${RUBY_WASM_RELATIVE_DEST}`);
    const wasmModule = await WebAssembly.compile(wasmBytes);

    let gemsText: string | null = null;
    try {
        gemsText = await readFile(`${base}/${RUBY_GEMS_JSON_RELATIVE_DEST}`, "utf8");
    } catch {
        // 同様にフォールバック
    }
    return { wasmModule, gemsText };
};

const RUBY_INTELLISENSE_SETUP_SCRIPT = `
require "prism"
require "json"

module AlcoveRubyIntellisense
  def self.serialize_issue(issue)
    loc = issue.location
    {
      message: issue.message,
      startLine: loc.start_line,
      startCharCol: loc.respond_to?(:start_character_column) ? loc.start_character_column : loc.start_column,
      endLine: loc.end_line,
      endCharCol: loc.respond_to?(:end_character_column) ? loc.end_character_column : loc.end_column
    }
  end

  def self.extract_param_names(params_node)
    return [] unless params_node
    names = []
    params_node.requireds.each { |p| names << p.name.to_s if p.respond_to?(:name) }
    params_node.optionals.each { |p| names << "#{p.name} = ..." if p.respond_to?(:name) }
    if params_node.respond_to?(:rest) && params_node.rest && params_node.rest.respond_to?(:name) && params_node.rest.name
      names << "*#{params_node.rest.name}"
    end
    params_node.posts.each { |p| names << p.name.to_s if p.respond_to?(:name) }
    params_node.keywords.each do |p|
      if p.respond_to?(:name)
        names << "#{p.name}:"
      end
    end
    if params_node.respond_to?(:keyword_rest) && params_node.keyword_rest && params_node.keyword_rest.respond_to?(:name) && params_node.keyword_rest.name
      names << "**#{params_node.keyword_rest.name}"
    end
    if params_node.respond_to?(:block) && params_node.block && params_node.block.respond_to?(:name) && params_node.block.name
      names << "&#{params_node.block.name}"
    end
    names
  end

  def self.infer_node_type(node)
    return "" unless node
    case node
    when Prism::ArrayNode
      "Array"
    when Prism::HashNode
      "Hash"
    when Prism::StringNode, Prism::InterpolatedStringNode
      "String"
    when Prism::IntegerNode
      "Integer"
    when Prism::FloatNode
      "Float"
    when Prism::RangeNode
      "Range"
    when Prism::ConstantReadNode, Prism::ConstantPathNode
      slice = node.slice
      return "IO" if slice == "STDIN" || slice == "STDOUT" || slice == "STDERR"
      ""
    when Prism::CallNode
      m = node.name.to_s
      if m == "new" && node.receiver
        recv = node.receiver.slice
        return recv if recv.match?(/\\A[A-Z][A-Za-z0-9_:]*(::[A-Z][A-Za-z0-9_]*)*\\z/)
      end
      if m == "open" && node.receiver && node.receiver.slice == "File"
        return "IO"
      end
      if node.receiver.nil?
        return "String" if m == "gets" || m == "readline"
        return "Array" if m == "readlines"
      end
      case m
      when "split", "map", "collect", "select", "filter", "reject", "sort", "sort_by", "chars", "bytes", "codepoints", "to_a", "readlines", "keys", "values", "uniq", "flatten", "compact", "combination", "permutation", "digits", "reverse"
        "Array"
      when "tally", "group_by", "to_h", "invert", "transform_values", "transform_keys"
        "Hash"
      when "chomp", "strip", "lstrip", "rstrip", "to_s", "join", "upcase", "downcase", "sub", "gsub", "chr"
        "String"
      when "to_i", "size", "length", "count", "gcd", "lcm", "ord", "bit_length", "floor", "ceil"
        "Integer"
      when "to_f"
        "Float"
      when "to_set"
        "Set"
      else
        ""
      end
    else
      ""
    end
  end

  class GemWalker < Prism::Visitor
    attr_reader :classes

    def initialize
      @classes = {}
      @ns = []
    end

    def ensure_entry(name, kind)
      @classes[name] ||= { name: name, kind: kind, includes: [], classMethods: [], instanceMethods: [] }
    end

    def visit_module_node(node)
      @ns.push(node.constant_path.slice)
      ensure_entry(@ns.join("::"), "module")
      super
      @ns.pop
    end

    def visit_class_node(node)
      @ns.push(node.constant_path.slice)
      ensure_entry(@ns.join("::"), "class")
      super
      @ns.pop
    end

    def visit_call_node(node)
      cur = @ns.join("::")
      if !cur.empty? && node.receiver.nil? && node.name == :include && node.arguments
        entry = ensure_entry(cur, "class")
        node.arguments.arguments.each do |arg|
          entry[:includes] << arg.slice
        end
      end
      super
    end

    def visit_def_node(node)
      cur = @ns.join("::")
      unless cur.empty?
        name = node.name.to_s
        unless name.start_with?("_")
          entry = ensure_entry(cur, "class")
          params_str = node.parameters ? node.parameters.slice : ""
          params = AlcoveRubyIntellisense.extract_param_names(node.parameters)
          target = node.receiver ? entry[:classMethods] : entry[:instanceMethods]
          target << { name: name, paramsStr: params_str, params: params }
        end
      end
      super
    end
  end

  def self.extract_gems(path)
    bundle = JSON.parse(File.read(path))
    walker = GemWalker.new
    files = bundle["files"] || {}
    files.each do |rel, src|
      next if rel.start_with?("pairing_heap/") || rel.start_with?("stream/")
      res = Prism.parse(src)
      res.value.accept(walker) if res && res.value
    end
    JSON.generate(walker.classes.values)
  end

  class UserWalker < Prism::Visitor
    attr_reader :classes, :defs, :locals, :ivars, :consts, :includes

    def initialize(total_lines)
      @total_lines = total_lines
      @classes = []
      @defs = []
      @locals = []
      @ivars = []
      @consts = []
      @includes = []
      @ns = []
      @scope_stack = [[1, total_lines]]
    end

    def current_scope
      @scope_stack.last
    end

    def visit_module_node(node)
      @ns.push(node.constant_path.slice)
      @classes << { name: @ns.join("::"), kind: "module", line: node.location.start_line }
      @scope_stack.push([node.location.start_line, node.location.end_line])
      super
      @scope_stack.pop
      @ns.pop
    end

    def visit_class_node(node)
      @ns.push(node.constant_path.slice)
      @classes << { name: @ns.join("::"), kind: "class", line: node.location.start_line }
      @scope_stack.push([node.location.start_line, node.location.end_line])
      super
      @scope_stack.pop
      @ns.pop
    end

    def visit_def_node(node)
      owner = @ns.join("::")
      params_str = node.parameters ? node.parameters.slice : ""
      params = AlcoveRubyIntellisense.extract_param_names(node.parameters)
      @defs << {
        name: node.name.to_s,
        owner: owner,
        singleton: !node.receiver.nil?,
        paramsStr: params_str,
        params: params,
        line: node.location.start_line
      }
      @scope_stack.push([node.location.start_line, node.location.end_line])
      if node.parameters
        s_line = node.location.start_line
        e_line = node.location.end_line
        node.parameters.requireds.each do |p|
          @locals << { name: p.name.to_s, inferredType: "", line: p.location.start_line, scopeStartLine: s_line, scopeEndLine: e_line } if p.respond_to?(:name)
        end
        node.parameters.optionals.each do |p|
          @locals << { name: p.name.to_s, inferredType: AlcoveRubyIntellisense.infer_node_type(p.value), line: p.location.start_line, scopeStartLine: s_line, scopeEndLine: e_line } if p.respond_to?(:name)
        end
        node.parameters.posts.each do |p|
          @locals << { name: p.name.to_s, inferredType: "", line: p.location.start_line, scopeStartLine: s_line, scopeEndLine: e_line } if p.respond_to?(:name)
        end
        node.parameters.keywords.each do |p|
          @locals << { name: p.name.to_s, inferredType: "", line: p.location.start_line, scopeStartLine: s_line, scopeEndLine: e_line } if p.respond_to?(:name)
        end
      end
      super
      @scope_stack.pop
    end

    def visit_block_node(node)
      @scope_stack.push([node.location.start_line, node.location.end_line])
      if node.parameters && node.parameters.respond_to?(:parameters) && node.parameters.parameters
        bp = node.parameters.parameters
        s_line = node.location.start_line
        e_line = node.location.end_line
        bp.requireds.each do |p|
          @locals << { name: p.name.to_s, inferredType: "", line: p.location.start_line, scopeStartLine: s_line, scopeEndLine: e_line } if p.respond_to?(:name)
        end
      end
      super
      @scope_stack.pop
    end

    def visit_local_variable_write_node(node)
      s_line, e_line = current_scope
      @locals << {
        name: node.name.to_s,
        inferredType: AlcoveRubyIntellisense.infer_node_type(node.value),
        line: node.location.start_line,
        scopeStartLine: s_line,
        scopeEndLine: e_line
      }
      super
    end

    def visit_instance_variable_write_node(node)
      @ivars << {
        name: node.name.to_s,
        inferredType: AlcoveRubyIntellisense.infer_node_type(node.value),
        line: node.location.start_line
      }
      super
    end

    def visit_constant_write_node(node)
      @consts << {
        name: node.name.to_s,
        inferredType: AlcoveRubyIntellisense.infer_node_type(node.value),
        line: node.location.start_line
      }
      super
    end

    def visit_call_node(node)
      if node.receiver.nil? && node.name == :include && node.arguments
        node.arguments.arguments.each do |arg|
          @includes << arg.slice
        end
      end
      super
    end
  end

  def self.parse_user_code
    src = File.read("/input.rb")
    total_lines = [src.lines.length, 1].max
    res = Prism.parse(src)
    walker = UserWalker.new(total_lines)
    res.value.accept(walker) if res && res.value
    JSON.generate({
      errors: res.errors.map { |e| serialize_issue(e) },
      warnings: res.warnings.map { |w| serialize_issue(w) },
      classes: walker.classes,
      defs: walker.defs,
      locals: walker.locals,
      ivars: walker.ivars,
      consts: walker.consts,
      includes: walker.includes.uniq
    })
  end
end
`;

const buildGemClassesMap = (rawList: readonly RawGemClass[]): Map<string, RubyGemClassMeta> => {
    const map = new Map<string, RubyGemClassMeta>();

    for (const raw of rawList) {
        const existing = map.get(raw.name) ?? {
            name: raw.name,
            isModule: raw.kind === "module",
            includes: [],
            classMethods: [],
            instanceMethods: [],
        };
        if (raw.kind === "class") {
            existing.isModule = false;
        }
        for (const inc of raw.includes ?? []) {
            if (!existing.includes.includes(inc)) {
                existing.includes.push(inc);
            }
        }

        const seenClass = new Set(existing.classMethods.map((m) => m.name));
        for (const m of raw.classMethods) {
            if (seenClass.has(m.name)) continue;
            seenClass.add(m.name);
            const sig = `${raw.name}.${m.name}(${m.paramsStr})`;
            existing.classMethods.push({
                name: m.name,
                kind: "function",
                signature: sig,
                detail: sig,
                parameters: m.params.map((label) => ({ label })),
                documentation: `Gem method \`${sig}\``,
            });
        }

        const seenInst = new Set(existing.instanceMethods.map((m) => m.name));
        for (const m of raw.instanceMethods) {
            if (m.name === "initialize" && !seenClass.has("new")) {
                seenClass.add("new");
                const newSig = `${raw.name}.new(${m.paramsStr})`;
                existing.classMethods.push({
                    name: "new",
                    kind: "function",
                    signature: newSig,
                    detail: newSig,
                    parameters: m.params.map((label) => ({ label })),
                    documentation: `Constructs \`${raw.name}\`.`,
                });
            }
            if (seenInst.has(m.name)) continue;
            seenInst.add(m.name);
            const sig = `${raw.name}#${m.name}(${m.paramsStr})`;
            existing.instanceMethods.push({
                name: m.name,
                kind: "method",
                signature: sig,
                detail: sig,
                parameters: m.params.map((label) => ({ label })),
                documentation: `Gem method \`${sig}\``,
            });
        }

        map.set(raw.name, existing);
    }

    return map;
};

const getParsedAst = (ctx: Ctx, code: string): RawParsedAst => {
    if (ctx.lastCode === code && ctx.lastParsed) {
        return ctx.lastParsed;
    }
    ctx.root.contents.set("input.rb", new File(ctx.enc.encode(code)));
    const jsonText = ctx.vm.eval("AlcoveRubyIntellisense.parse_user_code").toString();
    const parsed = JSON.parse(jsonText) as RawParsedAst;
    ctx.lastCode = code;
    ctx.lastParsed = parsed;
    return parsed;
};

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

const toDiagnosticRange = (lines: readonly string[], issue: RawPrismIssue): TextRange => {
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
        start: { lineNumber: startLine, column: startColumn },
        end: { lineNumber: endLineRaw, column: endColumn },
    };
};

const computeOffset = (lines: readonly string[], position: TextPosition): number => {
    let offset = 0;
    const maxLineIdx = Math.min(lines.length - 1, Math.max(0, position.lineNumber - 1));
    for (let i = 0; i < maxLineIdx; i += 1) {
        offset += (lines[i]?.length ?? 0) + 1;
    }
    const lineLen = lines[maxLineIdx]?.length ?? 0;
    return offset + Math.max(0, Math.min(lineLen, position.column - 1));
};

const isPositionInCommentOrString = (code: string, lines: readonly string[], position: TextPosition): boolean => {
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
    ctx: Ctx,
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

const resolveClassNameWithIncludes = (ctx: Ctx, rawName: string, includes: readonly string[]): string | null => {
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

const collectClassMembers = (ctx: Ctx, className: string): RubyMethodDef[] => {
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

const inferReceiverClassName = (
    ctx: Ctx,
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

const collectNamespaceChildren = (ctx: Ctx, parsed: RawParsedAst, namespaceName: string): CompletionItem[] => {
    const prefix = `${namespaceName}::`;
    const items: CompletionItem[] = [];
    const seen = new Set<string>();

    const addChild = (fullName: string, isModule: boolean, doc: string) => {
        if (!fullName.startsWith(prefix)) return;
        const rest = fullName.slice(prefix.length);
        if (!rest || rest.includes("::") || seen.has(rest)) return;
        seen.add(rest);
        items.push({
            label: rest,
            kind: isModule ? "module" : "class",
            detail: fullName,
            documentation: doc,
            sortText: `0_${rest}`,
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
            kind: "constant",
            ...(c.detail !== undefined ? { detail: c.detail } : {}),
            documentation: c.documentation,
            sortText: `1_${c.name}`,
        });
    }

    return items;
};

const methodDefToCompletion = (m: RubyMethodDef, sortPrefix: string, replaceRange: TextRange): CompletionItem => ({
    label: m.name,
    kind: m.kind,
    ...(m.detail !== undefined ? { detail: m.detail } : {}),
    documentation: m.documentation,
    sortText: `${sortPrefix}${m.name}`,
    replaceRange,
});

const formatMethodHover = (m: RubyMethodDef): string => {
    const header = m.signature ?? `${m.name}: ${m.detail ?? m.kind}`;
    return `\`\`\`ruby\n${header}\n\`\`\`\n\n${m.documentation}`;
};

const methodDefToSignatureHelp = (m: RubyMethodDef, activeParameter: number): SignatureHelpInfo | null => {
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
    position: TextPosition,
): { word: string; range: TextRange; beforeWord: string } | null => {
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
            start: { lineNumber: position.lineNumber, column: start + 1 },
            end: { lineNumber: position.lineNumber, column: end + 1 },
        },
    };
};

const parseRubySignatureCall = (
    code: string,
    lines: readonly string[],
    position: TextPosition,
): { receiver?: string; separator?: "." | "::"; callee: string; activeParameter: number } | null => {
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

    const memberMatch =
        /((?:@[A-Za-z_][A-Za-z0-9_]*)|(?:[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*))\s*(\.|::)\s*([A-Za-z_][A-Za-z0-9_?!]*)$/.exec(
            head,
        );
    if (memberMatch) {
        return {
            receiver: memberMatch[1]!,
            separator: memberMatch[2]! as "." | "::",
            callee: memberMatch[3]!,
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

// ----------------------------------------------------------------
// Exported Adapter Implementation
// ----------------------------------------------------------------

export const init: IntelliSenseAdapterInitSatisfies<Ctx> = async ({ rootFolderPath }) => {
    try {
        const enc = new TextEncoder();
        const { wasmModule, gemsText } = await loadRubyAssets(rootFolderPath);

        const initialFiles = new Map<string, Inode>([["input.rb", new File(new Uint8Array(0))]]);
        if (gemsText !== null) {
            initialFiles.set("gems.json", new File(enc.encode(gemsText)));
        }

        const preopen = new PreopenDirectory("/", initialFiles);
        const wasi = new WASI(
            [],
            [],
            [
                new OpenFile(new File([])),
                ConsoleStdout.lineBuffered(() => {}),
                ConsoleStdout.lineBuffered(() => {}),
                preopen,
            ],
            { debug: false },
        );

        const { vm } = await RubyVM.instantiateModule({ module: wasmModule, wasip1: wasi });
        vm.eval(RUBY_INTELLISENSE_SETUP_SCRIPT);

        let gemClasses = new Map<string, RubyGemClassMeta>();
        if (gemsText !== null) {
            try {
                const rawGemsJson = vm.eval('AlcoveRubyIntellisense.extract_gems("/gems.json")').toString();
                const parsedGems = JSON.parse(rawGemsJson) as RawGemClass[];
                gemClasses = buildGemClassesMap(parsedGems);
            } catch {
                // gems 解析失敗時は標準定義のみで継続する
            }
        }

        return {
            status: "ok",
            ctx: { vm, root: preopen.dir, enc, gemClasses },
        };
    } catch (error) {
        return {
            status: "error",
            message: error instanceof Error ? error.message : String(error),
        };
    }
};

export const analyze: IntelliSenseAdapterAnalyzeSatisfies<Ctx> = async (ctx, { code }) => {
    const parsed = getParsedAst(ctx, code);
    const lines = code.split(/\r?\n/);
    const diagnostics: Diagnostic[] = [];

    for (const err of parsed.errors) {
        diagnostics.push({
            severity: "error",
            message: err.message,
            source: "prism",
            range: toDiagnosticRange(lines, err),
        });
    }

    for (const warn of parsed.warnings) {
        diagnostics.push({
            severity: "warning",
            message: warn.message,
            source: "prism",
            range: toDiagnosticRange(lines, warn),
        });
    }

    return diagnostics;
};

export const complete: IntelliSenseAdapterCompleteSatisfies<Ctx> = async (ctx, { code, position }) => {
    const lines = code.split(/\r?\n/);
    if (isPositionInCommentOrString(code, lines, position)) {
        return [];
    }

    const parsed = getParsedAst(ctx, code);
    const lineText = lines[position.lineNumber - 1] ?? "";
    const beforeCursor = lineText.slice(0, Math.max(0, position.column - 1));

    // 1. Namespace::prefix 補完（単独の `:symbol` では発火させない）
    const nsMatch = /([A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*)::([A-Za-z0-9_]*)$/.exec(beforeCursor);
    if (nsMatch) {
        const nsName = resolveClassNameWithIncludes(ctx, nsMatch[1]!, parsed.includes) ?? nsMatch[1]!;
        const prefix = nsMatch[2] ?? "";
        const prefixLower = prefix.toLowerCase();
        const replaceRange: TextRange = {
            start: { lineNumber: position.lineNumber, column: position.column - prefix.length },
            end: { lineNumber: position.lineNumber, column: position.column },
        };
        return collectNamespaceChildren(ctx, parsed, nsName)
            .filter((item) => item.label.toLowerCase().startsWith(prefixLower))
            .map((item) => ({ ...item, replaceRange }));
    }

    // 2. receiver.prefix 補完
    const memberMatch =
        /((?:@[A-Za-z_][A-Za-z0-9_]*)|(?:[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)|(?:\[[^\]]*\])|(?:"[^"]*")|(?:'[^']*')|(?:\{\})|(?:\d+(?:_\d+)*(?:\.\d+(?:_\d+)*)?))\s*\.([A-Za-z0-9_?!]*)$/.exec(
            beforeCursor,
        );
    if (memberMatch) {
        const receiverExpr = memberMatch[1]!;
        const prefix = memberMatch[2] ?? "";
        const prefixLower = prefix.toLowerCase();
        const replaceRange: TextRange = {
            start: { lineNumber: position.lineNumber, column: position.column - prefix.length },
            end: { lineNumber: position.lineNumber, column: position.column },
        };

        const resolvedConst = resolveClassNameWithIncludes(ctx, receiverExpr, parsed.includes);
        if (resolvedConst) {
            return collectClassMembers(ctx, resolvedConst)
                .filter((m) => m.name.toLowerCase().startsWith(prefixLower))
                .map((m) => methodDefToCompletion(m, "0_", replaceRange));
        }

        const userOwnedDefs = parsed.defs.filter((d) => d.owner === receiverExpr && d.singleton);
        if (userOwnedDefs.length > 0) {
            return userOwnedDefs
                .filter((d) => d.name.toLowerCase().startsWith(prefixLower))
                .map((d) => ({
                    label: d.name,
                    kind: "function" as const,
                    detail: `${receiverExpr}.${d.name}(${d.paramsStr})`,
                    documentation: `User-defined singleton method (line ${d.line})`,
                    sortText: `0_${d.name}`,
                    replaceRange,
                }));
        }

        const inferredClass = inferReceiverClassName(ctx, parsed, receiverExpr, position.lineNumber);
        if (inferredClass) {
            return collectAllInstanceMethods(ctx, inferredClass)
                .filter((m) => m.name.toLowerCase().startsWith(prefixLower))
                .map((m) => methodDefToCompletion(m, "0_", replaceRange));
        }

        return [];
    }

    // 単独の `:`（シンボルリテラル入力）には反応しない
    if (/(?:^|[^:]):[A-Za-z0-9_]*$/.test(beforeCursor)) {
        return [];
    }

    // 3. 裸の識別子補完
    const identMatch = /(@?[A-Za-z_][A-Za-z0-9_?!]*)$/.exec(beforeCursor);
    const prefix = identMatch?.[1] ?? "";
    const prefixLower = prefix.toLowerCase();
    const replaceRange: TextRange = {
        start: { lineNumber: position.lineNumber, column: position.column - prefix.length },
        end: { lineNumber: position.lineNumber, column: position.column },
    };

    const items: CompletionItem[] = [];
    const seen = new Set<string>();

    // ローカル変数（現在スコープ内）
    for (const v of parsed.locals) {
        const sLine = v.scopeStartLine ?? 1;
        const eLine = v.scopeEndLine ?? Number.MAX_SAFE_INTEGER;
        if (position.lineNumber < sLine || position.lineNumber > eLine || v.line > position.lineNumber) continue;
        if (!v.name.toLowerCase().startsWith(prefixLower) || seen.has(v.name)) continue;
        seen.add(v.name);
        items.push({
            label: v.name,
            kind: "variable",
            ...(v.inferredType ? { detail: v.inferredType } : { detail: "local" }),
            documentation: `Local variable defined at line ${v.line}`,
            sortText: `0_${v.name}`,
            replaceRange,
        });
    }

    // インスタンス変数
    for (const iv of parsed.ivars) {
        if (!iv.name.toLowerCase().startsWith(prefixLower) || seen.has(iv.name)) continue;
        seen.add(iv.name);
        items.push({
            label: iv.name,
            kind: "field",
            ...(iv.inferredType ? { detail: iv.inferredType } : { detail: "ivar" }),
            documentation: `Instance variable defined at line ${iv.line}`,
            sortText: `0_${iv.name}`,
            replaceRange,
        });
    }

    // ユーザー定義メソッド
    for (const d of parsed.defs) {
        if (d.singleton || !d.name.toLowerCase().startsWith(prefixLower) || seen.has(d.name)) continue;
        seen.add(d.name);
        const sig = `${d.name}(${d.paramsStr})`;
        items.push({
            label: d.name,
            kind: "function",
            detail: sig,
            documentation: `User-defined method \`${sig}\` (line ${d.line})`,
            sortText: `0_${d.name}`,
            replaceRange,
        });
    }

    // ユーザー定義クラス・モジュール・定数 & include 済み gem クラス
    for (const c of parsed.classes) {
        const shortName = c.name.split("::").at(-1) ?? c.name;
        if (!shortName.toLowerCase().startsWith(prefixLower) || seen.has(shortName)) continue;
        seen.add(shortName);
        items.push({
            label: shortName,
            kind: c.kind === "module" ? "module" : "class",
            detail: c.name,
            documentation: `User-defined ${c.kind} \`${c.name}\` (line ${c.line})`,
            sortText: `1_${shortName}`,
            replaceRange,
        });
    }

    for (const c of parsed.consts) {
        if (!c.name.toLowerCase().startsWith(prefixLower) || seen.has(c.name)) continue;
        seen.add(c.name);
        items.push({
            label: c.name,
            kind: "constant",
            ...(c.inferredType ? { detail: c.inferredType } : { detail: "constant" }),
            documentation: `Constant defined at line ${c.line}`,
            sortText: `1_${c.name}`,
            replaceRange,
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
                kind: gemCls.isModule ? "module" : "class",
                detail: gemCls.name,
                documentation: `Included from \`${ns}\` (\`${gemCls.name}\`)`,
                sortText: `1_${shortName}`,
                replaceRange,
            });
        }
    }

    // Kernel メソッド
    for (const k of RUBY_KERNEL_ENTRIES) {
        if (!k.name.toLowerCase().startsWith(prefixLower) || seen.has(k.name)) continue;
        seen.add(k.name);
        items.push(methodDefToCompletion(k, "2_", replaceRange));
    }

    // トップレベル標準・gem クラス/モジュール
    for (const cls of Object.values(RUBY_STDLIB_CLASSES)) {
        if (cls.name.includes("::") || !cls.name.toLowerCase().startsWith(prefixLower) || seen.has(cls.name)) continue;
        seen.add(cls.name);
        items.push({
            label: cls.name,
            kind: cls.isModule ? "module" : "class",
            detail: cls.isModule ? "module" : "class",
            documentation: cls.documentation,
            sortText: `2_${cls.name}`,
            replaceRange,
        });
    }

    for (const gemCls of ctx.gemClasses.values()) {
        if (gemCls.name.includes("::") || !gemCls.name.toLowerCase().startsWith(prefixLower) || seen.has(gemCls.name)) {
            continue;
        }
        seen.add(gemCls.name);
        items.push({
            label: gemCls.name,
            kind: gemCls.isModule ? "module" : "class",
            detail: gemCls.isModule ? "gem module" : "gem class",
            documentation: `Bundled gem ${gemCls.isModule ? "module" : "class"} \`${gemCls.name}\``,
            sortText: `2_${gemCls.name}`,
            replaceRange,
        });
    }

    // Ruby キーワード
    for (const kw of RUBY_KEYWORDS) {
        if (!kw.toLowerCase().startsWith(prefixLower) || seen.has(kw)) continue;
        seen.add(kw);
        items.push({
            label: kw,
            kind: "keyword",
            sortText: `3_${kw}`,
            replaceRange,
        });
    }

    return items;
};

export const hover: IntelliSenseAdapterHoverSatisfies<Ctx> = async (
    ctx,
    { code, position },
): Promise<HoverInfo | null> => {
    const lines = code.split(/\r?\n/);
    if (isPositionInCommentOrString(code, lines, position)) {
        return null;
    }

    const target = getWordAt(lines, position);
    if (!target) return null;

    const parsed = getParsedAst(ctx, code);

    // 1. Namespace::Const のホバー
    const nsMatch = /([A-Z][A-Za-z0-9_]*(?:::[A-Z][A-Za-z0-9_]*)*)::$/.exec(target.beforeWord);
    if (nsMatch) {
        const fullName = `${nsMatch[1]}::${target.word}`;
        const resolved = resolveClassNameWithIncludes(ctx, fullName, parsed.includes) ?? fullName;
        const stdCls = RUBY_STDLIB_CLASSES[resolved];
        if (stdCls) {
            return {
                contents: `\`\`\`ruby\n${stdCls.isModule ? "module" : "class"} ${stdCls.name}\n\`\`\`\n\n${stdCls.documentation}`,
                range: target.range,
            };
        }
        const gemCls = ctx.gemClasses.get(resolved);
        if (gemCls) {
            return {
                contents: `\`\`\`ruby\n${gemCls.isModule ? "module" : "class"} ${gemCls.name}\n\`\`\`\n\nBundled gem ${gemCls.isModule ? "module" : "class"}`,
                range: target.range,
            };
        }
    }

    // 2. receiver.method のホバー
    const memberMatch =
        /((?:@[A-Za-z_][A-Za-z0-9_]*)|(?:[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*)|(?:\[[^\]]*\])|(?:"[^"]*")|(?:'[^']*')|(?:\d+(?:_\d+)*(?:\.\d+(?:_\d+)*)?))\s*\.$/.exec(
            target.beforeWord,
        );
    if (memberMatch) {
        const receiverExpr = memberMatch[1]!;
        const resolvedConst = resolveClassNameWithIncludes(ctx, receiverExpr, parsed.includes);
        if (resolvedConst) {
            const hit = collectClassMembers(ctx, resolvedConst).find((m) => m.name === target.word);
            if (hit) {
                return { contents: formatMethodHover(hit), range: target.range };
            }
        }

        const inferredClass = inferReceiverClassName(ctx, parsed, receiverExpr, position.lineNumber);
        if (inferredClass) {
            const hit = collectAllInstanceMethods(ctx, inferredClass).find((m) => m.name === target.word);
            if (hit) {
                return { contents: formatMethodHover(hit), range: target.range };
            }
        }
        return null;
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
            contents: `\`\`\`ruby\n${localHit.name}: ${typeLabel}\n\`\`\`\n\nLocal variable defined at line ${localHit.line}`,
            range: target.range,
        };
    }

    const ivarHit = parsed.ivars.find((v) => v.name === target.word);
    if (ivarHit) {
        return {
            contents: `\`\`\`ruby\n${ivarHit.name}: ${ivarHit.inferredType || "unknown"}\n\`\`\`\n\nInstance variable defined at line ${ivarHit.line}`,
            range: target.range,
        };
    }

    const defHit = parsed.defs.find((d) => !d.singleton && d.name === target.word);
    if (defHit) {
        return {
            contents: `\`\`\`ruby\ndef ${defHit.name}(${defHit.paramsStr})\n\`\`\`\n\nDefined at line ${defHit.line}`,
            range: target.range,
        };
    }

    // 4. Kernel・標準クラス・include 済み gem クラス
    const kernelHit = RUBY_KERNEL_ENTRIES.find((k) => k.name === target.word);
    if (kernelHit) {
        return { contents: formatMethodHover(kernelHit), range: target.range };
    }

    const resolvedClass = resolveClassNameWithIncludes(ctx, target.word, parsed.includes);
    if (resolvedClass) {
        const stdCls = RUBY_STDLIB_CLASSES[resolvedClass];
        if (stdCls) {
            return {
                contents: `\`\`\`ruby\n${stdCls.isModule ? "module" : "class"} ${stdCls.name}\n\`\`\`\n\n${stdCls.documentation}`,
                range: target.range,
            };
        }
        const gemCls = ctx.gemClasses.get(resolvedClass);
        if (gemCls) {
            return {
                contents: `\`\`\`ruby\n${gemCls.isModule ? "module" : "class"} ${gemCls.name}\n\`\`\`\n\nBundled gem ${gemCls.isModule ? "module" : "class"}`,
                range: target.range,
            };
        }
    }

    return null;
};

export const signatureHelp: IntelliSenseAdapterSignatureHelpSatisfies<Ctx> = async (
    ctx,
    { code, position },
): Promise<SignatureHelpInfo | null> => {
    const lines = code.split(/\r?\n/);
    if (isPositionInCommentOrString(code, lines, position)) {
        return null;
    }

    const sigCall = parseRubySignatureCall(code, lines, position);
    if (!sigCall) return null;

    const parsed = getParsedAst(ctx, code);

    if (sigCall.receiver && sigCall.separator === ".") {
        const resolvedConst = resolveClassNameWithIncludes(ctx, sigCall.receiver, parsed.includes);
        if (resolvedConst) {
            const hit = collectClassMembers(ctx, resolvedConst).find((m) => m.name === sigCall.callee);
            if (hit) return methodDefToSignatureHelp(hit, sigCall.activeParameter);
        }

        const inferredClass = inferReceiverClassName(ctx, parsed, sigCall.receiver, position.lineNumber);
        if (inferredClass) {
            const hit = collectAllInstanceMethods(ctx, inferredClass).find((m) => m.name === sigCall.callee);
            if (hit) return methodDefToSignatureHelp(hit, sigCall.activeParameter);
        }
        return null;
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
};
