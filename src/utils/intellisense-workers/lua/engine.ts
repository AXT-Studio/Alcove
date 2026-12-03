// ================================================================================================
// IntelliSense Adapter Engine: Lua (lua.wasm --compile + luacheck + Lua 5.4 静的定義)
// ================================================================================================

import { Directory, File, OpenFile, PreopenDirectory, WASI, wasi, type Inode } from "@bjorn3/browser_wasi_shim";
import type * as monaco from "monaco-editor";
import { CompletionItemKind, MarkerSeverity, type WorkerAPI, type WorkerCompletionItem } from "../protocol";
import { LUACHECK_JSON_RELATIVE_DEST, type LuacheckBundle } from "./luacheck-meta";
import {
    LUA_FILE_METHODS,
    LUA_GLOBALS,
    LUA_KEYWORDS,
    LUA_MODULE_DOCS,
    LUA_MODULE_NAMES,
    LUA_MODULES,
    LUA_STRING_METHODS,
    type LuaEntryDef,
} from "./stdlib";
import {
    analyzeCompletionContext,
    analyzeHoverTarget,
    analyzeSignatureContext,
    getVisibleSymbolsAt,
    parseLuaDocument,
    positionToOffset,
    type LuaLocalSymbol,
    type LuaParsedDoc,
} from "./symbols";

type LuaCtx = {
    wasmModule: WebAssembly.Module;
    luacheckDir: Directory | null;
    enc: TextEncoder;
    dec: TextDecoder;
    lastCode?: string;
    lastParsed?: LuaParsedDoc;
};

const isRemoteUrl = (value: string): boolean => /^(?:https?|chrome-extension|moz-extension):\/\//.test(value);

const createReadOnlyRoot = (entries: Array<[string, Inode]>): PreopenDirectory => {
    const fsRoot = new PreopenDirectory("/", new Map<string, Inode>(entries));
    fsRoot.fd_fdstat_get = () => {
        const fdstat = new wasi.Fdstat(wasi.FILETYPE_DIRECTORY, 0);
        fdstat.fs_rights_inherited = BigInt(wasi.RIGHTS_FD_READ);
        return { ret: wasi.ERRNO_SUCCESS, fdstat };
    };
    return fsRoot;
};

type DirTree = {
    files: Map<string, Uint8Array>;
    dirs: Map<string, DirTree>;
};

const buildDirectoryFromFiles = (files: Record<string, string>, enc: TextEncoder): Directory => {
    const root: DirTree = { files: new Map(), dirs: new Map() };
    for (const [relativePath, source] of Object.entries(files)) {
        const parts = relativePath.split("/").filter((part) => part !== "" && part !== ".");
        if (parts.length === 0 || parts.includes("..")) continue;
        let current = root;
        for (const part of parts.slice(0, -1)) {
            let child = current.dirs.get(part);
            if (!child) {
                child = { files: new Map(), dirs: new Map() };
                current.dirs.set(part, child);
            }
            current = child;
        }
        const fileName = parts[parts.length - 1];
        if (fileName) {
            current.files.set(fileName, enc.encode(source));
        }
    }

    const toDirectory = (tree: DirTree): Directory => {
        const contents = new Map<string, Inode>();
        for (const [name, data] of tree.files) {
            contents.set(name, new File(data));
        }
        for (const [name, child] of tree.dirs) {
            contents.set(name, toDirectory(child));
        }
        return new Directory(contents);
    };

    return toDirectory(root);
};

const loadLuaAssets = async (
    rootFolderPath: string,
): Promise<{ wasmModule: WebAssembly.Module; luacheckBundle: LuacheckBundle | null }> => {
    const base = rootFolderPath.replace(/\/+$/, "");

    if (isRemoteUrl(rootFolderPath)) {
        const wasmRes = await fetch(`${base}/wasm/lua.wasm`);
        if (!wasmRes.ok) {
            throw new Error(`Failed to fetch lua.wasm: ${wasmRes.status} ${wasmRes.statusText}`);
        }
        const wasmModule = await WebAssembly.compileStreaming(wasmRes);

        let luacheckBundle: LuacheckBundle | null = null;
        try {
            const lcRes = await fetch(`${base}/${LUACHECK_JSON_RELATIVE_DEST}`);
            if (lcRes.ok) {
                luacheckBundle = (await lcRes.json()) as LuacheckBundle;
            }
        } catch {
            // luacheck が取得できなくても --compile 診断のみで動作を継続する
        }
        return { wasmModule, luacheckBundle };
    }

    // Rolldown がブラウザ Worker バンドルへ Node 専用依存を取り込まないよう動的指定する
    const fsMod = "node:fs/promises";
    const { readFile } = (await import(/* @vite-ignore */ fsMod)) as typeof import("node:fs/promises");
    const wasmBytes = await readFile(`${base}/wasm/lua.wasm`);
    const wasmModule = await WebAssembly.compile(wasmBytes);

    let luacheckBundle: LuacheckBundle | null = null;
    try {
        const lcText = await readFile(`${base}/${LUACHECK_JSON_RELATIVE_DEST}`, "utf8");
        luacheckBundle = JSON.parse(lcText) as LuacheckBundle;
    } catch {
        // 同様にフォールバック
    }

    return { wasmModule, luacheckBundle };
};

const LUACHECK_RUNNER_LUA = `
package.path = "/luacheck/?.lua;/luacheck/?/init.lua"
local luacheck = require("luacheck")
local src = io.read("*a")
local ok, report = pcall(luacheck.check_strings, { src }, { std = "lua54", ignore = { "6" } })
if not ok or type(report) ~= "table" or type(report[1]) ~= "table" then
  return
end
for _, ev in ipairs(report[1]) do
  local msg = luacheck.get_message(ev)
  if type(msg) == "string" then
    msg = msg:gsub("[\\r\\n]+", " ")
  else
    msg = ""
  end
  print(string.format("%s\\t%d\\t%d\\t%d\\t%s", tostring(ev.code or ""), ev.line or 1, ev.column or 1, ev.end_column or ev.column or 1, msg))
end
`;

const getParsedDoc = (ctx: LuaCtx, code: string): LuaParsedDoc => {
    if (ctx.lastCode === code && ctx.lastParsed) {
        return ctx.lastParsed;
    }
    const parsed = parseLuaDocument(code);
    ctx.lastCode = code;
    ctx.lastParsed = parsed;
    return parsed;
};

/** 1-based Unicode コードポイント列を 1-based UTF-16 列へ変換する */
const codePointColToUtf16Col = (lineText: string, cpCol: number): number => {
    const target = Math.max(1, cpCol);
    let currentCp = 1;
    let utf16Offset = 0;
    for (const ch of lineText) {
        if (currentCp >= target) break;
        utf16Offset += ch.length;
        currentCp += 1;
    }
    return utf16Offset + 1;
};

const runCompileCheck = async (ctx: LuaCtx, code: string): Promise<monaco.editor.IMarkerData | null> => {
    const stdoutFile = new File([]);
    const stderrFile = new File([]);
    const root = createReadOnlyRoot([["main.lua", new File(ctx.enc.encode(code))]]);
    const compileWasi = new WASI(
        ["lua.wasm", "--compile", "/main.lua"],
        [],
        [new OpenFile(new File([])), new OpenFile(stdoutFile), new OpenFile(stderrFile), root],
        { debug: false },
    );
    const instance = await WebAssembly.instantiate(ctx.wasmModule, {
        wasi_snapshot_preview1: compileWasi.wasiImport,
    });

    let exitCode = 0;
    try {
        exitCode = compileWasi.start(instance as unknown as Parameters<WASI["start"]>[0]);
    } catch {
        exitCode = 1;
    }

    if (exitCode === 0) return null;

    const lines = code.split(/\r?\n/);
    const rawErr = ctx.dec.decode(stderrFile.data).trim();
    const match = /^\/main\.lua:(\d+):\s*(.+)$/m.exec(rawErr);
    const rawLine = match ? Number.parseInt(match[1]!, 10) : 1;
    const lineNumber = Math.max(1, Math.min(lines.length || 1, Number.isFinite(rawLine) ? rawLine : 1));
    const lineText = lines[lineNumber - 1] ?? "";
    const message = (match?.[2] ?? rawErr) || "Syntax error";

    return {
        severity: MarkerSeverity.Error,
        message,
        source: "lua",
        startLineNumber: lineNumber,
        startColumn: 1,
        endLineNumber: lineNumber,
        endColumn: Math.max(2, lineText.length + 1),
    };
};

const runLuacheck = async (ctx: LuaCtx, code: string): Promise<monaco.editor.IMarkerData[]> => {
    if (!ctx.luacheckDir) return [];

    const stdoutFile = new File([]);
    const stderrFile = new File([]);
    const root = createReadOnlyRoot([
        ["luacheck", ctx.luacheckDir],
        ["runner.lua", new File(ctx.enc.encode(LUACHECK_RUNNER_LUA))],
    ]);
    const checkWasi = new WASI(
        ["lua.wasm", "/runner.lua"],
        [],
        [new OpenFile(new File(ctx.enc.encode(code))), new OpenFile(stdoutFile), new OpenFile(stderrFile), root],
        { debug: false },
    );
    const instance = await WebAssembly.instantiate(ctx.wasmModule, {
        wasi_snapshot_preview1: checkWasi.wasiImport,
    });

    try {
        const exitCode = checkWasi.start(instance as unknown as Parameters<WASI["start"]>[0]);
        if (exitCode !== 0) return [];
    } catch {
        return [];
    }

    const stdout = ctx.dec.decode(stdoutFile.data).trim();
    if (!stdout) return [];

    const lines = code.split(/\r?\n/);
    const markers: monaco.editor.IMarkerData[] = [];

    for (const rawLine of stdout.split(/\r?\n/)) {
        const parts = rawLine.split("\t");
        if (parts.length < 5) continue;
        const rawCode = parts[0] ?? "";
        if (!rawCode || rawCode.startsWith("0")) continue;

        const lineNum = Math.max(1, Math.min(lines.length || 1, Number.parseInt(parts[1]!, 10) || 1));
        const cpStartCol = Math.max(1, Number.parseInt(parts[2]!, 10) || 1);
        const cpEndCol = Math.max(cpStartCol, Number.parseInt(parts[3]!, 10) || cpStartCol);
        const message = parts.slice(4).join("\t").trim();
        if (!message) continue;

        const lineText = lines[lineNum - 1] ?? "";
        const startColumn = codePointColToUtf16Col(lineText, cpStartCol);
        const endColumn = Math.max(startColumn + 1, codePointColToUtf16Col(lineText, cpEndCol + 1));

        markers.push({
            severity: rawCode === "111" ? MarkerSeverity.Hint : MarkerSeverity.Warning,
            message,
            source: "luacheck",
            code: `W${rawCode}`,
            startLineNumber: lineNum,
            startColumn,
            endLineNumber: lineNum,
            endColumn,
        });
    }

    return markers;
};

const resolveReceiverMembers = (
    parsed: LuaParsedDoc,
    visible: readonly LuaLocalSymbol[],
    receiver: string,
    separator: "." | ":",
): LuaEntryDef[] => {
    const localMap = new Map(visible.map((s) => [s.name, s]));

    if (separator === ".") {
        // 標準モジュール直接参照（math. / table. 等）
        const directMod = LUA_MODULES[receiver];
        if (directMod) return [...directMod];

        // ローカルエイリアス（local m = math; m.）またはローカルテーブルフィールド
        const sym = localMap.get(receiver);
        if (sym?.moduleAlias && LUA_MODULES[sym.moduleAlias]) {
            return [...LUA_MODULES[sym.moduleAlias]!];
        }

        const items: LuaEntryDef[] = [];
        for (const fieldName of sym?.tableFields ?? []) {
            items.push({
                name: fieldName,
                kind: CompletionItemKind.Field,
                detail: "field",
                documentation: `Table field \`${receiver}.${fieldName}\``,
            });
        }
        for (const fnSym of parsed.tableMethods.get(receiver) ?? []) {
            items.push({
                name: fnSym.name,
                kind: CompletionItemKind.Function,
                ...(fnSym.signature !== undefined ? { signature: fnSym.signature, detail: fnSym.signature } : {}),
                ...(fnSym.params !== undefined ? { parameters: fnSym.params.map((label) => ({ label })) } : {}),
                documentation: `User-defined function \`${fnSym.signature ?? fnSym.name}\``,
            });
        }
        return items;
    }

    // separator === ":"
    if (receiver === "io.stdin" || receiver === "io.stdout" || receiver === "io.stderr") {
        return [...LUA_FILE_METHODS];
    }

    const sym = localMap.get(receiver);
    if (sym?.inferredType === "file") {
        return [...LUA_FILE_METHODS];
    }
    if (sym?.inferredType === "string") {
        return [...LUA_STRING_METHODS];
    }

    const methodItems: LuaEntryDef[] = [];
    for (const fnSym of parsed.tableMethods.get(receiver) ?? []) {
        methodItems.push({
            name: fnSym.name,
            kind: CompletionItemKind.Method,
            ...(fnSym.signature !== undefined ? { signature: fnSym.signature, detail: fnSym.signature } : {}),
            ...(fnSym.params !== undefined ? { parameters: fnSym.params.map((label) => ({ label })) } : {}),
            documentation: `User-defined method \`${fnSym.signature ?? fnSym.name}\``,
        });
    }
    if (methodItems.length > 0) {
        return methodItems;
    }

    // 推定できない変数での `:` 補完は実用頻度の高い string メソッドをフォールバック提案する
    return [...LUA_STRING_METHODS];
};

const entryToCompletionItem = (entry: LuaEntryDef, sortPrefix: string, range: monaco.IRange): WorkerCompletionItem => ({
    label: entry.name,
    insertText: entry.name,
    kind: entry.kind,
    ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
    documentation: entry.documentation,
    sortText: `${sortPrefix}${entry.name}`,
    range,
});

const localSymbolToCompletionItem = (sym: LuaLocalSymbol, range: monaco.IRange): WorkerCompletionItem => {
    if (sym.kind === "function") {
        const detail = sym.signature ?? sym.name;
        return {
            label: sym.name,
            insertText: sym.name,
            kind: CompletionItemKind.Function,
            detail,
            documentation: `User-defined function \`${detail}\` (line ${sym.lineNumber})`,
            sortText: `0_${sym.name}`,
            range,
        };
    }

    const detail = sym.moduleAlias ? `module ${sym.moduleAlias}` : sym.inferredType;
    return {
        label: sym.name,
        insertText: sym.name,
        kind: CompletionItemKind.Variable,
        detail,
        documentation: `Local \`${sym.name}\` (line ${sym.lineNumber})`,
        sortText: `0_${sym.name}`,
        range,
    };
};

const formatEntryHover = (entry: LuaEntryDef): string => {
    const header = entry.signature ?? `${entry.name}${entry.detail ? `: ${entry.detail}` : ""}`;
    return `\`\`\`lua\n${header}\n\`\`\`\n\n${entry.documentation}`;
};

const entryToSignatureHelp = (entry: LuaEntryDef, activeParameter: number): monaco.languages.SignatureHelp | null => {
    if (!entry.signature) return null;
    const params = entry.parameters ?? [];
    const clampedParam = params.length === 0 ? 0 : Math.min(activeParameter, params.length - 1);
    return {
        signatures: [
            {
                label: entry.signature,
                documentation: entry.documentation,
                parameters: params.map((p) => ({
                    label: p.label,
                    ...(p.documentation !== undefined ? { documentation: p.documentation } : {}),
                })),
            },
        ],
        activeSignature: 0,
        activeParameter: clampedParam,
    };
};

export const createLuaWorkerApi = (): WorkerAPI => {
    let ctx: LuaCtx | null = null;

    return {
        init: async (rootFolderPath) => {
            try {
                const enc = new TextEncoder();
                const dec = new TextDecoder("utf-8", { fatal: false });
                const { wasmModule, luacheckBundle } = await loadLuaAssets(rootFolderPath);
                const luacheckDir = luacheckBundle ? buildDirectoryFromFiles(luacheckBundle.files, enc) : null;
                ctx = {
                    wasmModule,
                    luacheckDir,
                    enc,
                    dec,
                };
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
            const compileError = await runCompileCheck(ctx, code);
            if (compileError) {
                return [compileError];
            }
            return await runLuacheck(ctx, code);
        },

        complete: async (code, position) => {
            if (!ctx) return [];
            const parsed = getParsedDoc(ctx, code);
            const context = analyzeCompletionContext(code, parsed, position);
            if (context.kind === "none") return [];

            const offset = positionToOffset(parsed.lineStarts, code.length, position);
            const visible = getVisibleSymbolsAt(parsed, offset);
            const prefixLower = context.prefix.toLowerCase();

            if (context.kind === "member") {
                const members = resolveReceiverMembers(parsed, visible, context.receiver, context.separator);
                return members
                    .filter((m) => m.name.toLowerCase().startsWith(prefixLower))
                    .map((m) => entryToCompletionItem(m, "0_", context.replaceRange));
            }

            const items: WorkerCompletionItem[] = [];
            const seen = new Set<string>();

            // 1. ローカル変数・パラメータ・関数
            for (const sym of visible) {
                if (!sym.name.toLowerCase().startsWith(prefixLower) || seen.has(sym.name)) continue;
                seen.add(sym.name);
                items.push(localSymbolToCompletionItem(sym, context.replaceRange));
            }

            // 2. 標準モジュール名
            for (const modName of LUA_MODULE_NAMES) {
                if (!modName.toLowerCase().startsWith(prefixLower) || seen.has(modName)) continue;
                seen.add(modName);
                items.push({
                    label: modName,
                    insertText: modName,
                    kind: CompletionItemKind.Module,
                    detail: "module",
                    documentation: LUA_MODULE_DOCS[modName] ?? `Lua standard library \`${modName}\``,
                    sortText: `1_${modName}`,
                    range: context.replaceRange,
                });
            }

            // 3. グローバル関数・定数
            for (const g of LUA_GLOBALS) {
                if (!g.name.toLowerCase().startsWith(prefixLower) || seen.has(g.name)) continue;
                seen.add(g.name);
                items.push(entryToCompletionItem(g, "1_", context.replaceRange));
            }

            // 4. キーワード
            for (const kw of LUA_KEYWORDS) {
                if (!kw.toLowerCase().startsWith(prefixLower) || seen.has(kw)) continue;
                seen.add(kw);
                items.push({
                    label: kw,
                    insertText: kw,
                    kind: CompletionItemKind.Keyword,
                    sortText: `2_${kw}`,
                    range: context.replaceRange,
                });
            }

            return items;
        },

        hover: async (code, position) => {
            if (!ctx) return null;
            const parsed = getParsedDoc(ctx, code);
            const target = analyzeHoverTarget(code, parsed, position);
            if (!target) return null;

            const offset = positionToOffset(parsed.lineStarts, code.length, position);
            const visible = getVisibleSymbolsAt(parsed, offset);

            if (target.receiver && target.separator) {
                const members = resolveReceiverMembers(parsed, visible, target.receiver, target.separator);
                const hit = members.find((m) => m.name === target.word);
                if (!hit) return null;
                return {
                    contents: [{ value: formatEntryHover(hit) }],
                    range: target.range,
                };
            }

            const localHit = visible.find((s) => s.name === target.word);
            if (localHit) {
                const header =
                    localHit.kind === "function"
                        ? `function ${localHit.signature ?? localHit.name}`
                        : `local ${localHit.name}: ${localHit.moduleAlias ? `module ${localHit.moduleAlias}` : localHit.inferredType}`;
                return {
                    contents: [{ value: `\`\`\`lua\n${header}\n\`\`\`\n\nDefined at line ${localHit.lineNumber}` }],
                    range: target.range,
                };
            }

            if (LUA_MODULES[target.word]) {
                return {
                    contents: [
                        {
                            value: `\`\`\`lua\nmodule ${target.word}\n\`\`\`\n\n${LUA_MODULE_DOCS[target.word] ?? ""}`,
                        },
                    ],
                    range: target.range,
                };
            }

            const globalHit = LUA_GLOBALS.find((g) => g.name === target.word);
            if (globalHit) {
                return {
                    contents: [{ value: formatEntryHover(globalHit) }],
                    range: target.range,
                };
            }

            return null;
        },

        signatureHelp: async (code, position) => {
            if (!ctx) return null;
            const parsed = getParsedDoc(ctx, code);
            const sigCtx = analyzeSignatureContext(code, parsed, position);
            if (!sigCtx) return null;

            const offset = positionToOffset(parsed.lineStarts, code.length, position);
            const visible = getVisibleSymbolsAt(parsed, offset);

            if (sigCtx.receiver && sigCtx.separator) {
                const members = resolveReceiverMembers(parsed, visible, sigCtx.receiver, sigCtx.separator);
                const hit = members.find((m) => m.name === sigCtx.calleeName);
                return hit ? entryToSignatureHelp(hit, sigCtx.activeParameter) : null;
            }

            const localFn = visible.find((s) => s.name === sigCtx.calleeName && s.kind === "function");
            if (localFn?.signature) {
                const params = localFn.params ?? [];
                const clampedParam = params.length === 0 ? 0 : Math.min(sigCtx.activeParameter, params.length - 1);
                return {
                    signatures: [
                        {
                            label: localFn.signature,
                            documentation: `User-defined function (line ${localFn.lineNumber})`,
                            parameters: params.map((label) => ({ label })),
                        },
                    ],
                    activeSignature: 0,
                    activeParameter: clampedParam,
                };
            }

            const globalHit = LUA_GLOBALS.find((g) => g.name === sigCtx.calleeName);
            return globalHit ? entryToSignatureHelp(globalHit, sigCtx.activeParameter) : null;
        },
    };
};
