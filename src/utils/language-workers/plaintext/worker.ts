import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "./../protocol";

let stdout: string | null = null;

// prepare, execを用意する
const workerApi: WorkerAPI = {
    prepare: async (code) => {
        stdout = code;
        return { status: "ok" };
    },
    exec: async () => {
        if (stdout == null) return { status: "RE", message: "Run prepare() first." };
        return { status: "ok", stdout };
    },
};

// rpcオブジェクトを作る
const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

// あとはreadyをeventとして呼べば良い
await rpc.ready.asEvent();
