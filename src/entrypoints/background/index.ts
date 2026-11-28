// ================================================================================================
// Code Executor: Background Script
// ================================================================================================

import type {
    RequestMessageData,
    RelayMessageData,
    ReturnMessageData,
    ReportMessageData,
} from "@/utils/code-executor/protocol";

import { callWorkerAndExecute } from "@/utils/code-executor/caller";

// ----------------------------------------------------------------
// MV3: request受け取る → relayを投げてreturnを待つ → reportで返す
// ----------------------------------------------------------------

const MV3Listener = async (message: RequestMessageData): Promise<ReportMessageData> => {
    // もしまだOffscreen Documentが起動されていなければ、Offscreen Documentを起動する
    const alreadyHasOffscreenDocument = await browser.offscreen.hasDocument();
    if (!alreadyHasOffscreenDocument) {
        await browser.offscreen.createDocument({
            justification: "Run code tests in an MV3 offscreen document.",
            reasons: ["WORKERS"],
            // src/entrypoints/offscreen/index.html は /offscreen.html としてoutputされるので、それを指定
            // cf. https://wxt.dev/guide/essentials/entrypoints.html#unlisted-pages
            url: "offscreen.html",
        });
    }
    // Offscreen Document の listener は createDocument の直後にはまだ無いことがある。
    // その sendMessage はチャネルが閉じた扱いで失敗するので、短い間隔でやり直す。
    const returnMessage = await relayWhenReady(message);
    return { ...returnMessage, kind: "report" };
};

const relayWhenReady = async (message: RequestMessageData): Promise<ReturnMessageData> => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 8; attempt++) {
        try {
            const result: ReturnMessageData | undefined = await browser.runtime.sendMessage({
                ...message,
                kind: "relay",
            } satisfies RelayMessageData);
            if (result?.kind === "return") return result;
        } catch (error) {
            lastError = error;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw lastError instanceof Error ? lastError : new Error("Offscreen document did not answer.");
};

// ----------------------------------------------------------------
// MV2: request受け取る → その場で実行する → reportで返す
// ----------------------------------------------------------------

const MV2Listener = async (message: RequestMessageData): Promise<ReportMessageData> => {
    const { execId, language, code, stdin, timeLimit } = message;
    const executionResult = await callWorkerAndExecute(execId, { language, code, stdin, timeLimit });
    return {
        execId,
        kind: "report",
        ...executionResult,
    };
};

// ----------------------------------------------------------------
// 登録
// ----------------------------------------------------------------

export default defineBackground(() => {
    browser.runtime.onMessage.addListener((message) => {
        if (message?.kind !== "request") return;
        if (import.meta.env.MANIFEST_VERSION === 3) {
            // MV3の場合はMV3Listnerに任せる
            return MV3Listener(message as RequestMessageData);
        } else {
            // MV2の場合はMV2Listenerに任せる
            return MV2Listener(message as RequestMessageData);
        }
    });
});
