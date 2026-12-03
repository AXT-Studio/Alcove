// ================================================================================================
// IntelliSense Adapter Worker: Lua (lua.wasm --compile + luacheck + Lua 5.4)
// ================================================================================================

import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "../protocol";
import { createLuaWorkerApi } from "./engine";

const workerApi = createLuaWorkerApi();

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
