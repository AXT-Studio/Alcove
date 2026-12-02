// ================================================================================================
// Language Adapter Worker: TypeScript
// ================================================================================================

import { tsc } from "@tsrs/wasm";
import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "./../protocol";
import { initJsRuntime, runJsRuntime, type JsRuntimeCtx } from "../javascript/runtime";
import env_d_ts from "./env.d.ts?raw";
import { formatTscDiagnostics } from "./format-diagnostics";

type Ctx = {
    jsCtx: JsRuntimeCtx;
    tsCode: string;
    sourceMapJson: string | undefined;
};

let ctx: Ctx | null = null;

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

const workerApi: WorkerAPI = {
    prepare: async (code, rootFolderPath) => {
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
        // そうでなければJSになったコードは存在して、それを取得してWASIインスタンス化をJSランタイムに委任
        const jsCode = tscResult.files?.["/out/main.js"];
        if (jsCode == null) {
            return {
                status: "CE",
                message: "jsCode not found",
            };
        }
        const sourceMapJson = tscResult.files?.["/out/main.js.map"];
        const jsInitResult = await initJsRuntime(jsCode, rootFolderPath);
        if (jsInitResult.status !== "ok") {
            return jsInitResult;
        }
        ctx = {
            jsCtx: jsInitResult.ctx,
            tsCode: code,
            sourceMapJson,
        };
        return { status: "ok" };
    },
    exec: async (stdin) => {
        if (ctx == null) return { status: "RE", message: "Run prepare() first." };
        return await runJsRuntime(ctx.jsCtx, stdin, {
            tsCode: ctx.tsCode,
            sourceMapJson: ctx.sourceMapJson,
        });
    },
};

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
