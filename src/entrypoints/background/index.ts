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
    // browser.runtime.sendMessageで投げたメッセージはOffscreen Documentでも捕捉して返せるので、それを使う
    const returnMessage: ReturnMessageData = await browser.runtime.sendMessage({
        ...message,
        kind: "relay",
    } satisfies RelayMessageData);
    return { ...returnMessage, kind: "report" };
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
