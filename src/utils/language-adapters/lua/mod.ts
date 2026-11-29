// ================================================================================================
// Language Adapter Module: Lua (lua-wasi / Lua 5.4.7)
// ================================================================================================

import type { LanguageAdapterInitSatisfies, LanguageAdapterRunSatisfies } from "@/utils/code-executor/protocol";
import { WASI, File, OpenFile, PreopenDirectory, wasi, type Inode } from "@bjorn3/browser_wasi_shim";

export type Ctx = {
    wasi: WASI;
    instance: WebAssembly.Instance;
    stdoutFile: File;
    stderrFile: File;
    enc: TextEncoder;
    dec: TextDecoder;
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

const loadLuaWasmModule = async (rootFolderPath: string): Promise<WebAssembly.Module> => {
    const base = rootFolderPath.replace(/\/+$/, "");
    if (isRemoteUrl(rootFolderPath)) {
        const res = await fetch(`${base}/wasm/lua.wasm`);
        if (!res.ok) {
            throw new Error(`Failed to fetch lua.wasm: ${res.status} ${res.statusText}`);
        }
        return await WebAssembly.compileStreaming(res);
    }

    // Rolldown がブラウザ Worker バンドルへ Node 専用依存を取り込まないよう動的指定する
    const fsMod = "node:fs/promises";
    const { readFile } = (await import(/* @vite-ignore */ fsMod)) as typeof import("node:fs/promises");
    const bytes = await readFile(`${base}/wasm/lua.wasm`);
    return await WebAssembly.compile(bytes);
};

const formatErrorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    return String(error);
};

export const init: LanguageAdapterInitSatisfies<Ctx> = async (code, { rootFolderPath }) => {
    try {
        const enc = new TextEncoder();
        const dec = new TextDecoder();
        const wasmModule = await loadLuaWasmModule(rootFolderPath);

        const compileStdout = new File([]);
        const compileStderr = new File([]);
        const compileRoot = createReadOnlyRoot([["main.lua", new File(enc.encode(code))]]);
        const compileWasi = new WASI(
            ["lua.wasm", "--compile", "/main.lua"],
            [],
            [new OpenFile(new File([])), new OpenFile(compileStdout), new OpenFile(compileStderr), compileRoot],
        );
        const compileInstance = await WebAssembly.instantiate(wasmModule, {
            wasi_snapshot_preview1: compileWasi.wasiImport,
        });

        try {
            const exitCode = compileWasi.start(compileInstance as unknown as Parameters<WASI["start"]>[0]);
            if (exitCode !== 0) {
                const stderrText = dec.decode(compileStderr.data).trimEnd();
                return {
                    status: "CE",
                    message: stderrText || `Lua compilation failed (exit code ${exitCode})`,
                };
            }
        } catch (error) {
            const stderrText = dec.decode(compileStderr.data).trimEnd();
            return {
                status: "CE",
                message: stderrText || formatErrorMessage(error),
            };
        }

        const bytecode = compileStdout.data;
        const stdoutFile = new File([]);
        const stderrFile = new File([]);
        const execRoot = createReadOnlyRoot([["main.luac", new File(bytecode)]]);
        const execWasi = new WASI(
            ["lua.wasm", "/main.luac"],
            [],
            [new OpenFile(new File([])), new OpenFile(stdoutFile), new OpenFile(stderrFile), execRoot],
        );
        const execInstance = await WebAssembly.instantiate(wasmModule, {
            wasi_snapshot_preview1: execWasi.wasiImport,
        });

        return {
            status: "ok",
            ctx: {
                wasi: execWasi,
                instance: execInstance,
                stdoutFile,
                stderrFile,
                enc,
                dec,
            },
        };
    } catch (error) {
        return {
            status: "CE",
            message: formatErrorMessage(error),
        };
    }
};

export const run: LanguageAdapterRunSatisfies<Ctx> = async (ctx, stdin) => {
    const { wasi: execWasi, instance, stdoutFile, stderrFile, enc, dec } = ctx;
    execWasi.fds[0] = new OpenFile(new File(enc.encode(stdin)));

    try {
        const exitCode = execWasi.start(instance as unknown as Parameters<WASI["start"]>[0]);
        if (exitCode === 0) {
            return {
                status: "ok",
                stdout: dec.decode(stdoutFile.data),
            };
        }

        const stderr = dec.decode(stderrFile.data).trimEnd();
        return {
            status: "RE",
            message: stderr || `Exited with code ${exitCode}`,
        };
    } catch (error) {
        const stderr = dec.decode(stderrFile.data).trimEnd();
        const errMsg = formatErrorMessage(error);
        return {
            status: "RE",
            message: stderr || errMsg || "Runtime Error",
        };
    }
};
