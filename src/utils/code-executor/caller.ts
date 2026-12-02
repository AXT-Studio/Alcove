// ================================================================================================
// Code Executor: Worker Caller (Background Script or Offscreen Document)
// ================================================================================================

import type { MessagesCommonPayloadOutbound, MessagesCommonPayloadReturn } from "@/utils/code-executor/protocol";
import type { SupportedLanguages, WorkerAPI, CallerAPI } from "../language-workers/protocol";
import { createBirpc } from "birpc";

// ----------------------------------------------------------------
// Workerの選択部分を分離
// ----------------------------------------------------------------

const getLangAdapterWorker = (language: SupportedLanguages) => {
    // 言語ごとに列挙します (じゃないとViteが解決してくれないので！)
    switch (language) {
        case "javascript":
            return new Worker(new URL("./../language-workers/javascript/worker.ts", import.meta.url), {
                type: "module",
            });
        case "typescript":
            return new Worker(new URL("./../language-workers/typescript/worker.ts", import.meta.url), {
                type: "module",
            });
        case "brainfuck":
            return new Worker(new URL("./../language-workers/brainfuck/worker.ts", import.meta.url), {
                type: "module",
            });
        case "lua":
            return new Worker(new URL("./../language-workers/lua/worker.ts", import.meta.url), {
                type: "module",
            });
        case "python":
            return new Worker(new URL("./../language-workers/python/worker.ts", import.meta.url), {
                type: "module",
            });
        case "ruby":
            return new Worker(new URL("./../language-workers/ruby/worker.ts", import.meta.url), {
                type: "module",
            });
        default:
            return new Worker(new URL("./../language-workers/plaintext/worker.ts", import.meta.url), {
                type: "module",
            });
    }
};

// ----------------------------------------------------------------
// Worker呼び出しパート共通化
// ----------------------------------------------------------------

export const callWorkerAndExecute = async ({
    language,
    code,
    stdin,
    timeLimit,
}: MessagesCommonPayloadOutbound): Promise<MessagesCommonPayloadReturn> => {
    // workerを立てる
    const worker = getLangAdapterWorker(language);
    // workerからreadyを受け取ったときに解決するPromiseを先に作っておく
    const { promise: readyPromise, resolve: readyResolve } = Promise.withResolvers<void>();
    // workerをRPCで包む
    const rpc = createBirpc<WorkerAPI, CallerAPI>(
        {
            ready: readyResolve,
        },
        {
            post: (data) => worker.postMessage(data),
            on: (fn) => {
                worker.addEventListener("message", (event) => fn(event.data));
            },
            off: () => {
                worker.terminate();
            },
        },
    );
    // readyが来るのを待つ
    await readyPromise;
    // workerにprepareを投げる
    const prepareResult = await rpc.prepare(code, browser.runtime.getURL("").replace(/\/+$/, ""));
    // prepareの戻り値がCEならCEで返却
    if (prepareResult.status === "CE") {
        rpc.$close();
        return { status: "CE", message: prepareResult.message, time: -1 };
    }
    // prepareの戻り値がokならtimeLImitのTLEノックアウトを並行させながらexecで実行
    const startTimestamp = performance.now();
    const execPromise = rpc.exec(stdin);
    const knockoutPromise = new Promise<"TLE">((resolve) => {
        setTimeout(() => {
            resolve("TLE");
        }, timeLimit);
    });
    const execResult = await Promise.race([execPromise, knockoutPromise]);
    const executionTime = Math.round(performance.now() - startTimestamp);
    rpc.$close();
    // TLEノックアウトが勝った場合TLEで返却
    if (execResult === "TLE") {
        return { status: "TLE", message: `Time limit (${timeLimit.toFixed(0)} msec) exceeded.`, time: executionTime };
    }
    // REだった場合はREで返却
    if (execResult.status === "RE") {
        return { status: "RE", message: execResult.message, time: executionTime };
    }
    // okで返却
    return { status: "ok", stdout: execResult.stdout, time: executionTime };
};
