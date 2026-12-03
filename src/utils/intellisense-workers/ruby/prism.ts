// ================================================================================================
// IntelliSense Adapter: Ruby (ruby+stdlib.wasm 内蔵 Prism ランタイム & AST/Gem 解析)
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
import { RUBY_GEMS_JSON_RELATIVE_DEST, RUBY_WASM_RELATIVE_DEST } from "../../language-workers/ruby/gems";
import { CompletionItemKind } from "../protocol";
import type { RubyMethodDef } from "./stdlib";

export type RawPrismIssue = {
    message: string;
    startLine: number;
    startCharCol: number;
    endLine: number;
    endCharCol: number;
};

export type RawRubyClass = {
    name: string;
    kind: "class" | "module";
    line: number;
};

export type RawRubyDef = {
    name: string;
    owner: string;
    singleton: boolean;
    paramsStr: string;
    params: string[];
    line: number;
};

export type RawRubyVar = {
    name: string;
    inferredType: string;
    line: number;
    scopeStartLine?: number;
    scopeEndLine?: number;
};

export type RawParsedAst = {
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

export type RubyCtx = {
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
                kind: CompletionItemKind.Function,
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
                    kind: CompletionItemKind.Function,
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
                kind: CompletionItemKind.Method,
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

export const createRubyPrismContext = async (rootFolderPath: string): Promise<RubyCtx> => {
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

    return { vm, root: preopen.dir, enc, gemClasses };
};

export const getParsedRubyAst = (ctx: RubyCtx, code: string): RawParsedAst => {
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
