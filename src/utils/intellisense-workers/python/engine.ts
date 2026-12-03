// ================================================================================================
// IntelliSense Adapter Engine: Python (Pyodide + jedi / parso + ast)
// ================================================================================================

import type * as monaco from "monaco-editor";
import type { PyodideInterface } from "pyodide";
import type { PyProxy } from "pyodide/ffi";
import { loadAllowlistedPackages } from "../../language-workers/python/packages";
import { CompletionItemKind, MarkerSeverity, type WorkerAPI, type WorkerCompletionItem } from "../protocol";

type PythonCtx = {
    pyodide: PyodideInterface;
    indexURL: string | undefined;
    wheelDir: string;
    numpyLoaded: boolean;
};

const PARSO_WHEEL = "parso-0.8.6-py2.py3-none-any.whl";
const JEDI_WHEEL = "jedi-0.19.2-py2.py3-none-any.whl";
const OPTIONAL_BUNDLED_WHEELS = [
    "ac_library_python-0.1.0-py3-none-any.whl",
    "sortedcontainers-2.4.0-py2.py3-none-any.whl",
    "more_itertools-11.0.1-py3-none-any.whl",
] as const;

const MAX_COMPLETION_ITEMS = 200;

const isRemoteUrl = (value: string): boolean => /^(?:https?|chrome-extension|moz-extension):\/\//.test(value);

const ensureTrailingSlash = (value: string): string => (value.endsWith("/") ? value : `${value}/`);

const loadPyodideInstance = async (
    rootFolderPath: string,
): Promise<{ pyodide: PyodideInterface; indexURL: string | undefined; wheelDir: string }> => {
    const base = rootFolderPath.replace(/\/+$/, "");

    if (isRemoteUrl(rootFolderPath)) {
        const indexURL = `${base}/pyodide/`;
        const { loadPyodide } = (await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`)) as typeof import("pyodide");
        const pyodide = await loadPyodide({
            indexURL,
            stdout: () => {},
            stderr: () => {},
        });
        return { pyodide, indexURL, wheelDir: indexURL };
    }

    // Rolldown がブラウザ Worker バンドルへ pyodide 本体や Node 専用依存を取り込まないよう動的指定する
    const fsPromisesSpec = "node:fs/promises";
    const pathSpec = "node:path";
    const [{ access }, { resolve }] = await Promise.all([
        import(/* @vite-ignore */ fsPromisesSpec) as Promise<typeof import("node:fs/promises")>,
        import(/* @vite-ignore */ pathSpec) as Promise<typeof import("node:path")>,
    ]);

    const fileExists = async (target: string): Promise<boolean> => {
        try {
            await access(target);
            return true;
        } catch {
            return false;
        }
    };

    let indexURL: string | undefined;
    if (base) {
        if (await fileExists(resolve(base, "pyodide/pyodide.asm.wasm"))) {
            indexURL = ensureTrailingSlash(resolve(base, "pyodide"));
        } else if (await fileExists(resolve(base, "pyodide.asm.wasm"))) {
            indexURL = ensureTrailingSlash(base);
        }
    }

    let wheelDir = base;
    if (base && (await fileExists(resolve(base, "pyodide", JEDI_WHEEL)))) {
        wheelDir = resolve(base, "pyodide");
    }

    const pkgName = "pyodide";
    const { loadPyodide } = (await import(/* @vite-ignore */ pkgName)) as typeof import("pyodide");
    const pyodide = await loadPyodide({
        ...(indexURL ? { indexURL } : {}),
        stdout: () => {},
        stderr: () => {},
    });
    return { pyodide, indexURL, wheelDir };
};

const readWheelBytes = async (wheelDir: string, fileName: string): Promise<Uint8Array | null> => {
    if (isRemoteUrl(wheelDir)) {
        const url = new URL(fileName, wheelDir).href;
        const response = await fetch(url);
        if (!response.ok) return null;
        return new Uint8Array(await response.arrayBuffer());
    }

    const fsPromisesSpec = "node:fs/promises";
    const pathSpec = "node:path";
    const [{ readFile }, { resolve }] = await Promise.all([
        import(/* @vite-ignore */ fsPromisesSpec) as Promise<typeof import("node:fs/promises")>,
        import(/* @vite-ignore */ pathSpec) as Promise<typeof import("node:path")>,
    ]);
    try {
        const bytes = await readFile(resolve(wheelDir, fileName));
        return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    } catch {
        return null;
    }
};

const PYTHON_INTELLISENSE_BOOTSTRAP = `
import ast
import importlib
import json
import jedi

def __alcove_analyze(source):
    try:
        ast.parse(source, filename="/main.py")
        return "[]"
    except SyntaxError as exc:
        return json.dumps([{
            "lineno": exc.lineno or 1,
            "offset": exc.offset or 1,
            "end_lineno": exc.end_lineno or 0,
            "end_offset": exc.end_offset or 0,
            "message": exc.msg or str(exc) or "SyntaxError",
        }])

def __alcove_complete(source, line, col0, limit):
    script = jedi.Script(source, path="/main.py")
    completions = script.complete(line, col0)
    out = []
    for c in completions:
        out.append({
            "name": c.name,
            "type": c.type or "text",
            "description": c.description or "",
        })
        if len(out) >= limit:
            break
    return json.dumps(out)

def __alcove_hover(source, line, col0):
    script = jedi.Script(source, path="/main.py")
    helps = script.help(line, col0)
    if not helps:
        return "null"
    h = helps[0]
    doc = ""
    try:
        doc = h.docstring(raw=False) or ""
    except Exception:
        doc = ""
    return json.dumps({
        "name": h.name or "",
        "type": h.type or "",
        "description": h.description or "",
        "docstring": doc,
    })

def __alcove_signature_help(source, line, col0):
    script = jedi.Script(source, path="/main.py")
    sigs = script.get_signatures(line, col0)
    if not sigs:
        return "null"
    out = []
    for sg in sigs:
        params = []
        for p in sg.params:
            p_str = ""
            try:
                p_str = p.to_string() or p.name
            except Exception:
                p_str = p.name
            params.append({
                "name": p.name,
                "label": p_str,
                "description": getattr(p, "description", "") or "",
            })
        out.append({
            "label": sg.to_string(),
            "index": sg.index if sg.index is not None else 0,
            "params": params,
        })
    return json.dumps(out)
`;

const ensureNumpyIfReferenced = async (ctx: PythonCtx, code: string): Promise<void> => {
    if (ctx.numpyLoaded || !/\bnumpy\b/.test(code)) return;
    ctx.numpyLoaded = true;
    try {
        if (ctx.indexURL) {
            await loadAllowlistedPackages(ctx.pyodide, ["numpy"], { indexURL: ctx.indexURL });
        } else {
            await loadAllowlistedPackages(ctx.pyodide, ["numpy"]);
        }
        ctx.pyodide.runPython("importlib.invalidate_caches()");
    } catch {
        // numpy のロードに失敗しても標準・他ライブラリの補完を継続する
    }
};

const utf16Col1ToCodePoint0 = (lineText: string, utf16Col1: number): number => {
    const clampedUtf16 = Math.max(0, Math.min(lineText.length, utf16Col1 - 1));
    let cp = 0;
    for (const ch of lineText.slice(0, clampedUtf16)) {
        if (ch) cp += 1;
    }
    return cp;
};

const codePointCol1ToUtf16Col1 = (lineText: string, cpCol1: number): number => {
    const target = Math.max(1, cpCol1);
    let currentCp = 1;
    let utf16Offset = 0;
    for (const ch of lineText) {
        if (currentCp >= target) break;
        utf16Offset += ch.length;
        currentCp += 1;
    }
    return utf16Offset + 1;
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

/** 文字列リテラル外の `#` コメント内部にカーソルがあるかを簡易判定する */
const isPositionInPythonComment = (code: string, lines: readonly string[], position: monaco.IPosition): boolean => {
    const targetOffset = computeOffset(lines, position);
    let i = 0;
    let inComment = false;
    let quote: string | null = null;
    let triple = false;

    while (i < targetOffset && i < code.length) {
        const ch = code[i]!;
        if (inComment) {
            if (ch === "\n") inComment = false;
            i += 1;
            continue;
        }
        if (quote) {
            if (triple) {
                if (code.slice(i, i + 3) === quote.repeat(3)) {
                    quote = null;
                    triple = false;
                    i += 3;
                    continue;
                }
                if (ch === "\\") {
                    i += 2;
                    continue;
                }
                i += 1;
                continue;
            }
            if (ch === "\\") {
                i += 2;
                continue;
            }
            if (ch === quote || ch === "\n") {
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
        if (ch === "'" || ch === '"') {
            if (code.slice(i, i + 3) === ch.repeat(3)) {
                quote = ch;
                triple = true;
                i += 3;
            } else {
                quote = ch;
                triple = false;
                i += 1;
            }
            continue;
        }
        i += 1;
    }

    return inComment;
};

const getIdentifierAt = (
    lines: readonly string[],
    position: monaco.IPosition,
): { word: string; range: monaco.IRange } | null => {
    const lineIdx = position.lineNumber - 1;
    const lineText = lines[lineIdx];
    if (lineText === undefined) return null;

    const col0 = Math.max(0, Math.min(lineText.length, position.column - 1));
    const isWordChar = (ch: string): boolean => /[A-Za-z0-9_]/.test(ch);

    let probe = col0;
    if (probe >= lineText.length || !isWordChar(lineText[probe]!)) {
        if (probe > 0 && isWordChar(lineText[probe - 1]!)) {
            probe -= 1;
        } else {
            return null;
        }
    }

    let start = probe;
    while (start > 0 && isWordChar(lineText[start - 1]!)) start -= 1;
    let end = probe + 1;
    while (end < lineText.length && isWordChar(lineText[end]!)) end += 1;

    const word = lineText.slice(start, end);
    if (!word || /^[0-9]/.test(word)) return null;

    return {
        word,
        range: {
            startLineNumber: position.lineNumber,
            startColumn: start + 1,
            endLineNumber: position.lineNumber,
            endColumn: end + 1,
        },
    };
};

const getIdentifierPrefixAt = (lines: readonly string[], position: monaco.IPosition): string => {
    const lineText = lines[position.lineNumber - 1] ?? "";
    const before = lineText.slice(0, Math.max(0, position.column - 1));
    const match = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(before);
    return match?.[1] ?? "";
};

const mapJediTypeToCompletionKind = (jediType: string): monaco.languages.CompletionItemKind => {
    switch (jediType) {
        case "function":
            return CompletionItemKind.Function;
        case "class":
            return CompletionItemKind.Class;
        case "module":
            return CompletionItemKind.Module;
        case "keyword":
            return CompletionItemKind.Keyword;
        case "property":
            return CompletionItemKind.Property;
        case "param":
        case "instance":
        case "statement":
            return CompletionItemKind.Variable;
        default:
            return CompletionItemKind.Text;
    }
};

type PyCallableProxy = PyProxy & ((...args: unknown[]) => unknown);

const callPythonJson = <T>(pyodide: PyodideInterface, fnName: string, args: unknown[]): T => {
    const fn = pyodide.globals.get(fnName) as PyCallableProxy | undefined;
    if (!fn) {
        throw new Error(`Python IntelliSense function ${fnName} missing`);
    }
    try {
        const jsonText = fn(...args) as string;
        return JSON.parse(jsonText) as T;
    } finally {
        fn.destroy();
    }
};

export const createPythonWorkerApi = (): WorkerAPI => {
    let ctx: PythonCtx | null = null;

    return {
        init: async (rootFolderPath) => {
            try {
                const { pyodide, indexURL, wheelDir } = await loadPyodideInstance(rootFolderPath);
                const sitePackagesDir = pyodide.runPython("import site; site.getsitepackages()[0]") as string;

                const [parsoBytes, jediBytes, ...optionalBytes] = await Promise.all([
                    readWheelBytes(wheelDir, PARSO_WHEEL),
                    readWheelBytes(wheelDir, JEDI_WHEEL),
                    ...OPTIONAL_BUNDLED_WHEELS.map((whl) => readWheelBytes(wheelDir, whl)),
                ]);

                if (!parsoBytes || !jediBytes) {
                    return {
                        status: "error",
                        message: "Required Python IntelliSense wheels (parso/jedi) could not be loaded",
                    };
                }

                pyodide.unpackArchive(parsoBytes, "zip", { extractDir: sitePackagesDir });
                pyodide.unpackArchive(jediBytes, "zip", { extractDir: sitePackagesDir });
                for (const bytes of optionalBytes) {
                    if (bytes) {
                        pyodide.unpackArchive(bytes, "zip", { extractDir: sitePackagesDir });
                    }
                }

                pyodide.runPython(PYTHON_INTELLISENSE_BOOTSTRAP);

                ctx = {
                    pyodide,
                    indexURL,
                    wheelDir,
                    numpyLoaded: false,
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
            await ensureNumpyIfReferenced(ctx, code);

            type RawSyntaxError = {
                lineno: number;
                offset: number;
                end_lineno: number;
                end_offset: number;
                message: string;
            };

            const rawErrors = callPythonJson<RawSyntaxError[]>(ctx.pyodide, "__alcove_analyze", [code]);
            if (rawErrors.length === 0) return [];

            const lines = code.split(/\r?\n/);
            const markers: monaco.editor.IMarkerData[] = [];

            for (const err of rawErrors) {
                const startLine = Math.max(1, Math.min(lines.length || 1, err.lineno || 1));
                const startLineText = lines[startLine - 1] ?? "";
                const startColumn = codePointCol1ToUtf16Col1(startLineText, err.offset || 1);

                let endLine = startLine;
                let endColumn: number;

                if (err.end_lineno > 0 && err.end_offset > 0) {
                    endLine = Math.max(startLine, Math.min(lines.length || 1, err.end_lineno));
                    const endLineText = lines[endLine - 1] ?? "";
                    endColumn = codePointCol1ToUtf16Col1(endLineText, err.end_offset);
                    if (endLine === startLine && endColumn <= startColumn) {
                        endColumn = startColumn + 1;
                    }
                } else {
                    endColumn = Math.max(startColumn + 1, startLineText.length + 1);
                }

                markers.push({
                    severity: MarkerSeverity.Error,
                    message: err.message || "SyntaxError",
                    source: "python",
                    startLineNumber: startLine,
                    startColumn,
                    endLineNumber: endLine,
                    endColumn,
                });
            }

            return markers;
        },

        complete: async (code, position) => {
            if (!ctx) return [];
            const lines = code.split(/\r?\n/);
            if (isPositionInPythonComment(code, lines, position)) {
                return [];
            }

            await ensureNumpyIfReferenced(ctx, code);

            const lineText = lines[position.lineNumber - 1] ?? "";
            const col0 = utf16Col1ToCodePoint0(lineText, position.column);
            const prefix = getIdentifierPrefixAt(lines, position);
            const allowDunder = prefix.startsWith("__");

            type RawCompletion = { name: string; type: string; description: string };
            const raw = callPythonJson<RawCompletion[]>(ctx.pyodide, "__alcove_complete", [
                code,
                position.lineNumber,
                col0,
                MAX_COMPLETION_ITEMS,
            ]);

            const items: WorkerCompletionItem[] = [];
            for (const c of raw) {
                if (!allowDunder && c.name.startsWith("__") && c.name.endsWith("__")) {
                    continue;
                }
                const kind = mapJediTypeToCompletionKind(c.type);
                let sortPrefix = "0_";
                if (kind === CompletionItemKind.Keyword) sortPrefix = "3_";
                else if (c.name.startsWith("__")) sortPrefix = "2_";
                else if (c.name.startsWith("_")) sortPrefix = "1_";

                items.push({
                    label: c.name,
                    insertText: c.name,
                    kind,
                    ...(c.description ? { detail: c.description } : {}),
                    sortText: `${sortPrefix}${c.name}`,
                });
            }

            return items;
        },

        hover: async (code, position) => {
            if (!ctx) return null;
            const lines = code.split(/\r?\n/);
            if (isPositionInPythonComment(code, lines, position)) {
                return null;
            }

            const ident = getIdentifierAt(lines, position);
            if (!ident) return null;

            await ensureNumpyIfReferenced(ctx, code);

            const lineText = lines[position.lineNumber - 1] ?? "";
            const col0 = utf16Col1ToCodePoint0(lineText, position.column);

            type RawHover = { name: string; type: string; description: string; docstring: string } | null;
            const raw = callPythonJson<RawHover>(ctx.pyodide, "__alcove_hover", [code, position.lineNumber, col0]);
            if (!raw) return null;

            const doc = raw.docstring.trim();
            const header = raw.description || `${raw.type} ${raw.name}`.trim();
            const parts: string[] = [];
            if (header) {
                parts.push(`\`\`\`python\n${header}\n\`\`\``);
            }
            if (doc) {
                const trimmedDoc = doc.length > 1200 ? `${doc.slice(0, 1200)}\n...` : doc;
                parts.push(trimmedDoc);
            }

            if (parts.length === 0) return null;

            return {
                contents: [{ value: parts.join("\n\n") }],
                range: ident.range,
            };
        },

        signatureHelp: async (code, position) => {
            if (!ctx) return null;
            const lines = code.split(/\r?\n/);
            if (isPositionInPythonComment(code, lines, position)) {
                return null;
            }

            await ensureNumpyIfReferenced(ctx, code);

            const lineText = lines[position.lineNumber - 1] ?? "";
            const col0 = utf16Col1ToCodePoint0(lineText, position.column);

            type RawSignature = {
                label: string;
                index: number;
                params: Array<{ name: string; label: string; description: string }>;
            };

            const raw = callPythonJson<RawSignature[] | null>(ctx.pyodide, "__alcove_signature_help", [
                code,
                position.lineNumber,
                col0,
            ]);
            if (!raw || raw.length === 0) return null;

            return {
                signatures: raw.map((sig) => ({
                    label: sig.label,
                    parameters: sig.params.map((p) => ({
                        label: sig.label.includes(p.label) ? p.label : p.name,
                        ...(p.description ? { documentation: p.description } : {}),
                    })),
                })),
                activeSignature: 0,
                activeParameter: raw[0]?.index ?? 0,
            };
        },
    };
};
