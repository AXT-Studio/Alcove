// ================================================================================================
// Shared QuickJS-NG WASI Runtime (used by JavaScript and TypeScript workers)
// ================================================================================================

import { WASI, File, OpenFile, PreopenDirectory, Directory, wasi, type Inode } from "@bjorn3/browser_wasi_shim";
import shims from "virtual:qjs-shims";
import { formatRuntimeError } from "./format-error";
import { createHostWasmBridge } from "./host-wasm";

export type JsRuntimeCtx = {
    code: string;
    wasi: WASI;
    stdoutFile: File;
    stderrFile: File;
    instance: WebAssembly.Instance;
    enc: TextEncoder;
};

export const initJsRuntime = async (
    code: string,
    rootFolderPath: string,
): Promise<{ status: "ok"; ctx: JsRuntimeCtx } | { status: "CE"; message: string }> => {
    try {
        const enc = new TextEncoder();
        const stdoutFile = new File([]);
        const stderrFile = new File([]);
        const fsRoot = new PreopenDirectory(
            "/",
            new Map<string, Inode>([
                ["main.js", new File(enc.encode(code))],
                [
                    "shims",
                    new Directory([
                        ["preload.js", new File(enc.encode(shims["preload.js"]))],
                        [
                            "node",
                            new Directory([
                                ["fs.js", new File(enc.encode(shims["node/fs.js"]))],
                                ["readline.js", new File(enc.encode(shims["node/readline.js"]))],
                            ]),
                        ],
                        [
                            "bare",
                            new Directory([
                                ["fs.js", new File(enc.encode(shims["bare/fs.js"]))],
                                ["readline.js", new File(enc.encode(shims["bare/readline.js"]))],
                            ]),
                        ],
                    ]),
                ],
            ]),
        );
        // これを書かないとファイルの読み取り権がつかないらしい
        fsRoot.fd_fdstat_get = () => {
            const fdstat = new wasi.Fdstat(wasi.FILETYPE_DIRECTORY, 0);
            fdstat.fs_rights_inherited = BigInt(wasi.RIGHTS_FD_READ);
            return { ret: wasi.ERRNO_SUCCESS, fdstat };
        };
        // ファイル記述子を構築
        const fds = [
            new OpenFile(new File([])), // fd 0: stdin（あとで差し替え）
            new OpenFile(stdoutFile), // fd 1: stdout
            new OpenFile(stderrFile), // fd 2: stderr
            // fd 3: 仮想ルートディレクトリ "/"
            fsRoot,
        ];
        const args = ["qjs.wasm", "--shim-dir", "/shims", "/main.js"];
        const systemInterface = new WASI(args, [], fds);
        const hostWasm = createHostWasmBridge();
        const wasmUrl = `${rootFolderPath}/wasm/qjs.wasm`;
        const res = await fetch(wasmUrl);
        const { instance } = await WebAssembly.instantiateStreaming(res, {
            wasi_snapshot_preview1: systemInterface.wasiImport,
            host_wasm: hostWasm.imports,
        });
        hostWasm.bindMemory(instance.exports.memory as WebAssembly.Memory);
        return {
            status: "ok",
            ctx: { code, wasi: systemInterface, instance, enc, stderrFile, stdoutFile },
        };
    } catch (error) {
        return {
            status: "CE",
            message: error instanceof Error ? error.message : JSON.stringify(error),
        };
    }
};

export const runJsRuntime = async (
    ctx: JsRuntimeCtx,
    stdin: string,
    formatOptions?: { tsCode?: string; sourceMapJson?: string },
): Promise<{ status: "ok"; stdout: string } | { status: "RE"; message: string }> => {
    const { code, wasi: systemInterface, instance, enc, stdoutFile, stderrFile } = ctx;
    const dec = new TextDecoder();
    // fds[0]は仮のファイルになっているので、stdinに置き換える
    systemInterface.fds[0] = new OpenFile(new File(enc.encode(stdin)));
    try {
        const exitCode = systemInterface.start(instance as any);
        if (exitCode !== 0) throw new Error("Runtime Error");
        return {
            status: "ok",
            stdout: dec.decode(stdoutFile.data),
        };
    } catch (error) {
        // メモリ上限超過などのwasmトラップはwasi.start()が例外を吐くことでここに来る
        // 単純に終了コードが0じゃないときはtry節でthrowを書いているのでここに来る
        // いずれにせよREメッセージを返さなきゃいけないので、そうする
        const rawStderr = dec.decode(stderrFile.data);
        const message = rawStderr
            ? formatRuntimeError(rawStderr, {
                  jsCode: code,
                  tsCode: formatOptions?.tsCode,
                  sourceMapJson: formatOptions?.sourceMapJson,
              })
            : error instanceof Error
              ? error.message
              : JSON.stringify(error);
        return {
            status: "RE",
            message,
        };
    }
};
