// ================================================================================================
// Landuage Adapter Module: JavaScript
// ================================================================================================

import type { LanguageAdapterInitSatisfies, LanguageAdapterRunSatisfies } from "@/utils/code-executor/protocol";
import { WASI, File, OpenFile, PreopenDirectory, Directory, wasi, type Inode } from "@bjorn3/browser_wasi_shim";
import shims from "virtual:qjs-shims";

// init()からrun()にわたす実行コンテキスト (使い捨て)
export type Ctx = {
    wasi: WASI;
    stdoutFile: File;
    stderrFile: File;
    instance: WebAssembly.Instance;
    enc: TextEncoder;
};

// 実行コンテキストの生成
export const init: LanguageAdapterInitSatisfies<Ctx> = async (code, { wasmFolderPath }) => {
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
        const wasmUrl = `${wasmFolderPath}/qjs.wasm`;
        const res = await fetch(wasmUrl);
        const { instance } = await WebAssembly.instantiateStreaming(res, {
            wasi_snapshot_preview1: systemInterface.wasiImport,
        });
        return {
            status: "ok",
            ctx: { wasi: systemInterface, instance, enc, stderrFile, stdoutFile },
        };
    } catch (error) {
        return {
            status: "CE",
            message: error instanceof Error ? error.message : JSON.stringify(error),
        };
    }
};

// 実行
export const run: LanguageAdapterRunSatisfies<Ctx> = async (ctx, stdin) => {
    const { wasi, instance, enc, stdoutFile, stderrFile } = ctx;
    const dec = new TextDecoder();
    // fds[0]は仮のファイルになっているので、stdinに置き換える
    wasi.fds[0] = new OpenFile(new File(enc.encode(stdin)));
    try {
        const exitCode = wasi.start(instance as any);
        if (exitCode !== 0) throw new Error("Runtime Error");
        return {
            status: "ok",
            stdout: dec.decode(stdoutFile.data),
        };
    } catch (error) {
        // メモリ上限超過などのwasmトラップはwasi.start()が例外を吐くことでここに来る
        // 単純に終了コードが0じゃないときはtry節でthrowを書いているのでここに来る
        // いずれにせよREメッセージを返さなきゃいけないので、そうする
        return {
            status: "RE",
            message: `${String(error instanceof Error ? error.message : JSON.stringify(error))}\n\n[stderr]\n${dec.decode(stderrFile.data)}\n\n[stdout]\n${dec.decode(stdoutFile.data)}`,
        };
    }
};

// テンプレートコード生成: Input
export const getInputTemplate = (_siteId: string, _problemId: string, _url: string): string => ``;

// テンプレートコード生成: Solve
export const getSolveTemplate = (_siteId: string, _problemId: string, _url: string): string => ``;

// テンプレートコード生成: Input
export const getJudgeTemplate = (_siteId: string, _problemId: string, _url: string): string => `AC`;
