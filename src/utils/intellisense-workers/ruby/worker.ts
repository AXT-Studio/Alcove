// ================================================================================================
// IntelliSense Adapter Worker: Ruby (ruby+stdlib.wasm 内蔵 Prism + 標準定義 + gems.json)
// ================================================================================================

import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "../protocol";
import { createRubyWorkerApi } from "./engine";

const workerApi = createRubyWorkerApi();

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
