// ================================================================================================
// Language Adapter Worker: Python (Pyodide)
// ================================================================================================

import { createBirpc } from "birpc";
import type { PyodideInterface } from "pyodide";
import type { PyProxy } from "pyodide/ffi";
import type { CallerAPI, WorkerAPI } from "./../protocol";
import { loadAllowlistedPackages } from "./packages";

type Ctx = {
    pyodide: PyodideInterface;
    internalGlobals: PyProxy;
    enc: TextEncoder;
    dec: TextDecoder;
};

let ctx: Ctx | null = null;

const isRemoteUrl = (value: string): boolean => /^(?:https?|chrome-extension|moz-extension):\/\//.test(value);

const ensureTrailingSlash = (value: string): string => (value.endsWith("/") ? value : `${value}/`);

const loadPyodideInstance = async (
    rootFolderPath: string,
): Promise<{ pyodide: PyodideInterface; indexURL: string | undefined }> => {
    if (isRemoteUrl(rootFolderPath)) {
        const indexURL = `${rootFolderPath.replace(/\/+$/, "")}/pyodide/`;
        const { loadPyodide } = (await import(/* @vite-ignore */ `${indexURL}pyodide.mjs`)) as typeof import("pyodide");
        const pyodide = await loadPyodide({
            indexURL,
            stdout: () => {},
            stderr: () => {},
        });
        return { pyodide, indexURL };
    }

    // Rolldown がブラウザ Worker バンドルへ pyodide 本体や Node 専用依存を取り込まないよう動的指定する
    const pkgName = "pyodide";
    const { loadPyodide } = (await import(/* @vite-ignore */ pkgName)) as typeof import("pyodide");
    const indexURL = rootFolderPath ? ensureTrailingSlash(rootFolderPath) : undefined;
    const pyodide = await loadPyodide({
        ...(indexURL ? { indexURL } : {}),
        stdout: () => {},
        stderr: () => {},
    });
    return { pyodide, indexURL };
};

const PYTHON_PREPARE_SCRIPT = `
import ast
import sys
import traceback

sys.set_int_max_str_digits(0)

def __alcove_prepare(source):
    try:
        tree = ast.parse(source, filename="/main.py")
        code_obj = compile(tree, "/main.py", "exec")
    except SyntaxError as exc:
        msg = "".join(traceback.format_exception_only(type(exc), exc)).rstrip()
        return [False, msg, []]
    imports = []
    seen = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                top = alias.name.split(".")[0]
                if top and top not in seen:
                    seen.add(top)
                    imports.append(top)
        elif isinstance(node, ast.ImportFrom):
            if node.level == 0 and node.module:
                top = node.module.split(".")[0]
                if top and top not in seen:
                    seen.add(top)
                    imports.append(top)
    return [True, code_obj, imports]

__alcove_prepare_res = __alcove_prepare(__alcove_source)
if __alcove_prepare_res[0]:
    __alcove_code_obj = __alcove_prepare_res[1]
    __alcove_prepare_out = [True, "", __alcove_prepare_res[2]]
else:
    __alcove_code_obj = None
    __alcove_prepare_out = [False, __alcove_prepare_res[1], []]
del __alcove_prepare_res
del __alcove_prepare
del __alcove_source
__alcove_prepare_out
`;

const PYTHON_EXEC_SCRIPT = `
import sys
import traceback

__alcove_user_globals = {"__name__": "__main__", "__file__": "/main.py"}
__alcove_exit_code = 0
__alcove_traceback = ""

try:
    exec(__alcove_code_obj, __alcove_user_globals)
except SystemExit as __alcove_exc:
    __alcove_code = __alcove_exc.code
    if __alcove_code is None or __alcove_code == 0:
        __alcove_exit_code = 0
    elif isinstance(__alcove_code, int):
        __alcove_exit_code = int(__alcove_code)
    else:
        print(__alcove_code, file=sys.stderr)
        __alcove_exit_code = 1
except BaseException as __alcove_exc:
    __alcove_tb = __alcove_exc.__traceback__
    while __alcove_tb is not None and __alcove_tb.tb_frame.f_code.co_filename in ("<exec>", "<string>"):
        __alcove_tb = __alcove_tb.tb_next
    __alcove_traceback = "".join(traceback.format_exception(type(__alcove_exc), __alcove_exc, __alcove_tb)).rstrip()
    __alcove_exit_code = 1
finally:
    sys.stdout.flush()
    sys.stderr.flush()

[__alcove_exit_code, __alcove_traceback]
`;

const concatUint8Arrays = (chunks: Uint8Array[]): Uint8Array => {
    if (chunks.length === 0) return new Uint8Array(0);
    if (chunks.length === 1) return chunks[0]!;
    let total = 0;
    for (const chunk of chunks) total += chunk.length;
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }
    return result;
};

const formatErrorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    return String(error);
};

const workerApi: WorkerAPI = {
    prepare: async (code, rootFolderPath) => {
        try {
            const enc = new TextEncoder();
            const dec = new TextDecoder();
            const { pyodide, indexURL } = await loadPyodideInstance(rootFolderPath);

            pyodide.setStdout({ write: (buffer) => buffer.length, isatty: false });
            pyodide.setStderr({ write: (buffer) => buffer.length, isatty: false });

            pyodide.FS.writeFile("/main.py", code);

            const internalGlobals = pyodide.toPy({ __alcove_source: code }) as PyProxy;
            const rawPrepareProxy = pyodide.runPython(PYTHON_PREPARE_SCRIPT, { globals: internalGlobals }) as PyProxy;
            const [compiledOk, compileErrorMessage, importedModules] = rawPrepareProxy.toJs() as [
                boolean,
                string,
                string[],
            ];
            rawPrepareProxy.destroy();

            if (!compiledOk) {
                internalGlobals.destroy();
                return {
                    status: "CE",
                    message: compileErrorMessage || "SyntaxError",
                };
            }

            await loadAllowlistedPackages(pyodide, importedModules, { indexURL });

            ctx = { pyodide, internalGlobals, enc, dec };
            return { status: "ok" };
        } catch (error) {
            return {
                status: "CE",
                message: formatErrorMessage(error),
            };
        }
    },
    exec: async (stdin) => {
        if (ctx == null) return { status: "RE", message: "Run prepare() first." };
        const { pyodide, internalGlobals, enc, dec } = ctx;

        const stdinBytes = enc.encode(stdin);
        let stdinOffset = 0;
        pyodide.setStdin({
            read(buffer) {
                if (stdinOffset >= stdinBytes.length) return 0;
                const count = Math.min(buffer.length, stdinBytes.length - stdinOffset);
                buffer.set(stdinBytes.subarray(stdinOffset, stdinOffset + count));
                stdinOffset += count;
                return count;
            },
            isatty: false,
        });

        const stdoutChunks: Uint8Array[] = [];
        const stderrChunks: Uint8Array[] = [];
        pyodide.setStdout({
            write(buffer) {
                stdoutChunks.push(buffer.slice());
                return buffer.length;
            },
            isatty: false,
        });
        pyodide.setStderr({
            write(buffer) {
                stderrChunks.push(buffer.slice());
                return buffer.length;
            },
            isatty: false,
        });

        try {
            const rawExecProxy = pyodide.runPython(PYTHON_EXEC_SCRIPT, { globals: internalGlobals }) as PyProxy;
            const [exitCode, tracebackText] = rawExecProxy.toJs() as [number, string];
            rawExecProxy.destroy();

            const stdout = dec.decode(concatUint8Arrays(stdoutChunks));
            const stderr = dec.decode(concatUint8Arrays(stderrChunks)).trimEnd();

            if (exitCode === 0) {
                return {
                    status: "ok",
                    stdout,
                };
            }

            const parts = [stderr, tracebackText].filter(Boolean);
            return {
                status: "RE",
                message: parts.length > 0 ? parts.join("\n") : `Exited with code ${exitCode}`,
            };
        } catch (error) {
            const stderr = dec.decode(concatUint8Arrays(stderrChunks)).trimEnd();
            const errMessage = formatErrorMessage(error);
            const parts = [stderr, errMessage].filter(Boolean);
            return {
                status: "RE",
                message: parts.join("\n") || "Runtime Error",
            };
        }
    },
};

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
