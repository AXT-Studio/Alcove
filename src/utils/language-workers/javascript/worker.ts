// ================================================================================================
// Language Adapter Worker: JavaScript
// ================================================================================================

import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "./../protocol";
import { initJsRuntime, runJsRuntime, type JsRuntimeCtx } from "./runtime";

let ctx: JsRuntimeCtx | null = null;

const workerApi: WorkerAPI = {
    prepare: async (code, rootFolderPath) => {
        const result = await initJsRuntime(code, rootFolderPath);
        if (result.status !== "ok") {
            return result;
        }
        ctx = result.ctx;
        return { status: "ok" };
    },
    exec: async (stdin) => {
        if (ctx == null) return { status: "RE", message: "Run prepare() first." };
        return await runJsRuntime(ctx, stdin);
    },
};

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
