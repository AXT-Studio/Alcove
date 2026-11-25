// ================================================================================================
// Code Executor: Offscreen Document (MV3 Only)
// ================================================================================================

import { callWorkerAndExecute } from "@/utils/code-executor/caller";
import type { RelayMessageData, ReturnMessageData } from "@/utils/code-executor/protocol";

const relayCallbackMain = async (message: RelayMessageData): Promise<ReturnMessageData> => {
    const { execId, language, code, stdin, timeLimit } = message;
    const executionResult = await callWorkerAndExecute(execId, { language, code, stdin, timeLimit });
    return {
        ...executionResult,
        kind: "return",
        execId,
    };
};

browser.runtime.onMessage.addListener((message: { kind?: string }) => {
    if (message?.kind !== "relay") return;
    return relayCallbackMain(message as RelayMessageData);
});
