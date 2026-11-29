// ================================================================================================
// Landuage Adapter Module: TypeScript
// ================================================================================================

import type { LanguageAdapterInitSatisfies, LanguageAdapterRunSatisfies } from "@/utils/code-executor/protocol";
import { formatRuntimeError } from "@/utils/language-adapters/javascript/format-error";
import * as javascript from "@/utils/language-adapters/javascript/mod";
import { File, OpenFile } from "@bjorn3/browser_wasi_shim";
import { tsc } from "@tsrs/wasm";
import env_d_ts from "./env.d.ts?raw";
import { formatTscDiagnostics } from "./format-diagnostics";

// init()からrun()にわたす実行コンテキスト (使い捨て)
export type Ctx = javascript.Ctx & {
    tsCode: string;
    sourceMapJson: string | undefined;
};

const tsconfig = {
    compilerOptions: {
        target: "esnext",
        lib: ["esnext"],
        module: "esnext",
        moduleResolution: "bundler",
        strict: true,
        noEmitOnError: true,
        outDir: "/out",
        sourceMap: true,
    },
    include: ["/main.ts", "/env.d.ts"],
};

// 実行コンテキストの生成
export const init: LanguageAdapterInitSatisfies<Ctx> = async (code, { rootFolderPath }) => {
    const tscResult = await tsc(["-p", "/tsconfig.json"], {
        cwd: "/",
        files: {
            "/main.ts": code,
            "/tsconfig.json": JSON.stringify(tsconfig),
            "/env.d.ts": env_d_ts,
        },
        diagnostics: "json",
        url: `${rootFolderPath}/wasm/tsrs.wasm`,
    });
    // exitCodeが非0ならトランスパイルでなにかしらエラーは起きていて、それを報告
    if (tscResult.exitCode !== 0) {
        const message =
            tscResult.diagnostics && tscResult.diagnostics.length > 0
                ? formatTscDiagnostics(tscResult.diagnostics, {
                      "/main.ts": code,
                      "/env.d.ts": env_d_ts,
                  })
                : tscResult.stderr || tscResult.stdout || "TypeScript compilation failed";
        return {
            status: "CE",
            message,
        };
    }
    // そうでなければJSになったコードは存在して、それを取得してWASIインスタンス化をJSのLanguage Adapterに委任
    const jsCode = tscResult.files?.["/out/main.js"];
    if (jsCode == null) {
        return {
            status: "CE",
            message: "jsCode not found",
        };
    }
    const sourceMapJson = tscResult.files?.["/out/main.js.map"];
    const jsInitResult = await javascript.init(jsCode, { rootFolderPath });
    if (jsInitResult.status !== "ok") {
        return jsInitResult;
    }
    return {
        status: "ok",
        ctx: {
            ...jsInitResult.ctx,
            tsCode: code,
            sourceMapJson,
        },
    };
};

// 実行
export const run: LanguageAdapterRunSatisfies<Ctx> = async (ctx, stdin) => {
    const { code: jsCode, tsCode, sourceMapJson, wasi, instance, enc, stdoutFile, stderrFile } = ctx;
    const dec = new TextDecoder();
    wasi.fds[0] = new OpenFile(new File(enc.encode(stdin)));
    try {
        const exitCode = wasi.start(instance as any);
        if (exitCode !== 0) throw new Error("Runtime Error");
        return {
            status: "ok",
            stdout: dec.decode(stdoutFile.data),
        };
    } catch (error) {
        const rawStderr = dec.decode(stderrFile.data);
        const message = rawStderr
            ? formatRuntimeError(rawStderr, { jsCode, tsCode, sourceMapJson })
            : error instanceof Error
              ? error.message
              : JSON.stringify(error);
        return {
            status: "RE",
            message,
        };
    }
};
