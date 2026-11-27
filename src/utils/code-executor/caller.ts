// ================================================================================================
// Code Executor: Worker Caller (Background Script or Offscreen Document)
// ================================================================================================

import type {
    ExecMessageData,
    FinishedMessageData,
    MessagesCommonPayloadOutbound,
    MessagesCommonPayloadReturn,
    PrepareMessageData,
    ReadyMessageData,
} from "@/utils/code-executor/protocol";

// ----------------------------------------------------------------
// Worker呼び出しパート共通化
// ----------------------------------------------------------------

export const callWorkerAndExecute = async (
    execId: string,
    { language, code, stdin, timeLimit }: MessagesCommonPayloadOutbound,
): Promise<MessagesCommonPayloadReturn> => {
    // workerを立てる
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    // workerにprepareメッセージを送る
    worker.postMessage({
        kind: "prepare",
        execId,
        language,
        code,
        rootFolderPath: browser.runtime.getURL("/wasm/qjs.wasm").replace("/wasm/qjs.wasm", ""),
    } satisfies PrepareMessageData);
    // workerからのreadyメッセージを待つ (※直後の登録なのでタスクキューより先に処理されて確実に受信できるはず)
    const readyData = await new Promise<ReadyMessageData>((resolve) => {
        const abortController = new AbortController();
        worker.addEventListener(
            "message",
            (event: Event) => {
                const data: { kind?: string } = event instanceof MessageEvent ? event.data : undefined;
                if (data?.kind === "ready") {
                    abortController.abort();
                    resolve(data as ReadyMessageData);
                }
            },
            { signal: abortController.signal },
        );
    });
    // readyのstatusがCEならCEで返却
    if (readyData.status === "CE") {
        return {
            status: "CE",
            message: readyData.message,
            time: -1,
        };
    }
    // reeadyのstatusがokの場合はexecで実行
    // timeLimitのTLEノックアウトをつけなきゃいけない
    const startTimestamp = performance.now();
    const execAbortController = new AbortController();
    const knockoutPromise = new Promise<"TLE">((resolve) => {
        setTimeout(() => {
            execAbortController.abort();
            resolve("TLE");
        }, timeLimit);
    });
    const finishedDataPromise = new Promise<FinishedMessageData>((resolve) => {
        worker.addEventListener(
            "message",
            (event: Event) => {
                const data: { kind?: string } = event instanceof MessageEvent ? event.data : undefined;
                if (data?.kind === "finished") {
                    execAbortController.abort();
                    resolve(data as FinishedMessageData);
                }
            },
            { signal: execAbortController.signal },
        );
    });
    // 実行を投げる
    worker.postMessage({
        kind: "exec",
        execId,
        stdin,
    } satisfies ExecMessageData);
    // 先に来る方を受ける
    const winner = await Promise.race([knockoutPromise, finishedDataPromise]);
    const executionTime = Math.round(performance.now() - startTimestamp);
    // ここでterminateしてOK
    worker.terminate();
    // fnishedがTLEだった場合はTLEで返却
    if (winner === "TLE") {
        return {
            status: "TLE",
            message: `Time limit (${timeLimit.toFixed(0)} msec) exceeded.`,
            time: executionTime,
        };
    }
    // finishedがREだった場合はREで返却
    if (winner.status === "RE") {
        return {
            status: "RE",
            message: winner.message,
            time: executionTime,
        };
    }
    // finishedがokだった場合はokで返却
    return {
        status: "ok",
        stdout: winner.stdout,
        time: executionTime,
    };
};
