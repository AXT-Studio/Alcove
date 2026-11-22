import { executeInDisposableWorker } from "@/utils/code-executors/execute-in-worker";
import {
    isOffscreenReadyMessage,
    isRequestMessage,
    isReturnMessage,
    toRelay,
    toReport,
    type ReportMessage,
    type RequestMessage,
} from "@/utils/code-executors/protocol";

const OFFSCREEN_URL_PATH = "/offscreen.html";
const OFFSCREEN_READY_TIMEOUT_MS = 5_000;

let openingOffscreen: Promise<void> | undefined;

const offscreenUrl = (): string => browser.runtime.getURL(OFFSCREEN_URL_PATH);

const hasOffscreenDocument = async (): Promise<boolean> => {
    const contexts = await browser.runtime.getContexts({
        contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [offscreenUrl()],
    });
    return contexts.length > 0;
};

const waitForOffscreenReady = (): { promise: Promise<void>; cancel: () => void } => {
    let cancel = (): void => undefined;
    const promise = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("Offscreen document did not become ready."));
        }, OFFSCREEN_READY_TIMEOUT_MS);
        const listener = (message: unknown): void => {
            if (!isOffscreenReadyMessage(message)) return;
            cleanup();
            resolve();
        };
        const cleanup = (): void => {
            clearTimeout(timer);
            browser.runtime.onMessage.removeListener(listener);
        };
        cancel = cleanup;
        browser.runtime.onMessage.addListener(listener);
    });
    return { promise, cancel: () => cancel() };
};

const openOffscreenDocument = async (): Promise<void> => {
    if (await hasOffscreenDocument()) return;

    const ready = waitForOffscreenReady();
    try {
        await browser.offscreen.createDocument({
            url: offscreenUrl(),
            reasons: [browser.offscreen.Reason.WORKERS],
            justification: "Run submitted code in a disposable Web Worker so the time limit can terminate it.",
        });
        await ready.promise;
    } catch (error) {
        ready.cancel();
        if (await hasOffscreenDocument()) return;
        throw error;
    }
};

const ensureOffscreenDocument = (): Promise<void> => {
    openingOffscreen ??= openOffscreenDocument().finally(() => {
        openingOffscreen = undefined;
    });
    return openingOffscreen;
};

const failureReport = (message: RequestMessage, error: unknown): ReportMessage =>
    toReport({
        execId: message.execId,
        status: "RE",
        errorMessage: error instanceof Error ? error.message : String(error),
        time: -1,
    });

type ReportResponder = (report: ReportMessage) => void;

// execId ごとに、content script の sendMessage へ返す関数を持つ。
const pendingResponses = new Map<string, ReportResponder>();

const settle = (execId: string, report: ReportMessage): void => {
    const respond = pendingResponses.get(execId);
    pendingResponses.delete(execId);
    respond?.(report);
};

// 応答は listener が返す Promise。別の runtime.sendMessage は Firefox の content script に届かない。
const registerExecutionHost = (): void => {
    browser.runtime.onMessage.addListener((message: unknown) => {
        if (isRequestMessage(message)) {
            if (import.meta.env.MANIFEST_VERSION === 3) {
                return new Promise<ReportMessage>((resolve) => {
                    pendingResponses.set(message.execId, resolve);
                    void ensureOffscreenDocument()
                        .then(() => browser.runtime.sendMessage(toRelay(message)))
                        .catch((error: unknown) => {
                            settle(message.execId, failureReport(message, error));
                        });
                });
            }
            return executeInDisposableWorker(message)
                .then((result) => toReport(result))
                .catch((error: unknown) => failureReport(message, error));
        }
        if (import.meta.env.MANIFEST_VERSION === 3 && isReturnMessage(message)) {
            settle(message.execId, toReport(message));
        }
        return undefined;
    });
};

export default defineBackground(() => {
    registerExecutionHost();
});
