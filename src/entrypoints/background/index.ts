import { executeInDisposableWorker } from "@/utils/code-executors/execute-in-worker";
import {
    isOffscreenReadyMessage,
    isRequestMessage,
    isReturnMessage,
    toRelay,
    toReport,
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

const reportFailure = (message: RequestMessage, error: unknown): void => {
    const errorMessage = error instanceof Error ? error.message : String(error);
    void browser.runtime.sendMessage(
        toReport({
            execId: message.execId,
            status: "RE",
            errorMessage,
            time: -1,
        }),
    );
};

// MV3 では Service Worker から Worker を立てず、Offscreen Document に中継する。
// relay 送信後に Service Worker が止まっても、return が再び起こす。
const registerManifestV3Relay = (): void => {
    browser.runtime.onMessage.addListener((message: unknown) => {
        if (isRequestMessage(message)) {
            void ensureOffscreenDocument()
                .then(() => browser.runtime.sendMessage(toRelay(message)))
                .catch((error: unknown) => {
                    reportFailure(message, error);
                });
            return;
        }
        if (isReturnMessage(message)) {
            void browser.runtime.sendMessage(toReport(message));
        }
    });
};

// MV2 の Background Page は DOM を持つので、ここで直接 Worker を起動する。
const registerManifestV2Host = (): void => {
    browser.runtime.onMessage.addListener((message: unknown) => {
        if (!isRequestMessage(message)) return;
        void executeInDisposableWorker(message)
            .then((result) => browser.runtime.sendMessage(toReport(result)))
            .catch((error: unknown) => {
                reportFailure(message, error);
            });
    });
};

export default defineBackground(() => {
    if (import.meta.env.MANIFEST_VERSION === 3) {
        registerManifestV3Relay();
        return;
    }
    registerManifestV2Host();
});
