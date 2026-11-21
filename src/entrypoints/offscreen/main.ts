import { executeInDisposableWorker } from "@/utils/code-executors/execute-in-worker";
import { isRelayMessage, OFFSCREEN_READY_KIND, toReturn, type ExecutionReport } from "@/utils/code-executors/protocol";

const failure = (execId: string, error: unknown): ExecutionReport => ({
    execId,
    status: "RE",
    errorMessage: error instanceof Error ? error.message : String(error),
    time: -1,
});

browser.runtime.onMessage.addListener((message: unknown) => {
    if (!isRelayMessage(message)) return;
    void executeInDisposableWorker(message)
        .catch((error: unknown) => failure(message.execId, error))
        .then((result) => {
            void browser.runtime.sendMessage(toReturn(result));
        });
});

void browser.runtime.sendMessage({ kind: OFFSCREEN_READY_KIND });
