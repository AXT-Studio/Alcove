// ================================================================================================
// Language Adapter Worker: Brainfuck
// ================================================================================================

import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "./../protocol";
import { interpretBrainfuck } from "./interpreter";

let sourceCode: string | null = null;

const workerApi: WorkerAPI = {
    prepare: async (code) => {
        sourceCode = code;
        return { status: "ok" };
    },
    exec: async (stdin) => {
        if (sourceCode == null) return { status: "RE", message: "Run prepare() first." };
        return interpretBrainfuck(sourceCode, stdin);
    },
};

const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

await rpc.ready.asEvent();
