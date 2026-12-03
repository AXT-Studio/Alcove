// ================================================================================================
// IntelliSense Adapter Worker: Python (Pyodide + jedi / parso)
// ================================================================================================

import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "../protocol";
import { createPythonWorkerApi } from "./engine";

const workerApi = createPythonWorkerApi();

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
