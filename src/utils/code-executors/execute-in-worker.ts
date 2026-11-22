import {
    isFinishedMessage,
    isReadyMessage,
    type ExecuteMessage,
    type ExecutionReport,
    type ExecutionRequest,
    type FinishedMessage,
    type PrepareMessage,
    type ReadyMessage,
} from "./protocol";

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const workerErrorMessage = (event: Event): string => {
    if ("message" in event && typeof event.message === "string" && event.message.length > 0) return event.message;
    return "Web Worker failed.";
};

type Listener<T> = {
    promise: Promise<T>;
    cancel: () => void;
};

const listen = <T>(worker: Worker, matches: (value: unknown) => value is T): Listener<T> => {
    let cancel = (): void => undefined;
    const promise = new Promise<T>((resolve, reject) => {
        const cleanup = (): void => {
            worker.removeEventListener("message", onMessage);
            worker.removeEventListener("error", onError);
        };
        const onMessage = (event: Event): void => {
            const data: unknown = event instanceof MessageEvent ? event.data : undefined;
            if (!matches(data)) return;
            cleanup();
            resolve(data);
        };
        const onError = (event: Event): void => {
            cleanup();
            reject(new Error(workerErrorMessage(event)));
        };
        cancel = cleanup;
        worker.addEventListener("message", onMessage);
        worker.addEventListener("error", onError);
    });
    return { promise, cancel: () => cancel() };
};

// MV2 の Background Page と MV3 の Offscreen Document で共有する。
// Worker は実行ごとに作り、終わったら terminate する。TLE も Worker.terminate() で止める。
export const executeInDisposableWorker = async (request: ExecutionRequest): Promise<ExecutionReport> => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopTimer = (): void => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
    };
    let cancelReady = (): void => undefined;
    let cancelFinished = (): void => undefined;

    try {
        const ready = listen(worker, (value): value is ReadyMessage => isReadyMessage(value, request.execId));
        cancelReady = ready.cancel;
        worker.postMessage({
            kind: "prepare",
            execId: request.execId,
            code: request.code,
            fnName: request.fnName,
            isStrict: request.isStrict,
        } satisfies PrepareMessage);

        let readyMessage: ReadyMessage;
        try {
            readyMessage = await ready.promise;
        } catch (error) {
            return { execId: request.execId, status: "CE", errorMessage: errorText(error), time: -1 };
        }

        if (readyMessage.status === "CE") {
            return {
                execId: request.execId,
                status: "CE",
                errorMessage: readyMessage.errorMessage,
                time: -1,
            };
        }

        const finished = listen(worker, (value): value is FinishedMessage => isFinishedMessage(value, request.execId));
        cancelFinished = finished.cancel;
        const startedAt = performance.now();
        const timeout = new Promise<{ kind: "timeout" }>((resolve) => {
            timer = setTimeout(() => {
                cancelFinished();
                worker.terminate();
                resolve({ kind: "timeout" });
            }, request.timeLimit);
        });

        worker.postMessage({
            kind: "execute",
            execId: request.execId,
            fnParams: request.fnParams,
        } satisfies ExecuteMessage);

        const winner = await Promise.race([
            finished.promise.then(
                (message) => ({ kind: "finished" as const, message }),
                (error: unknown) => ({ kind: "crashed" as const, error }),
            ),
            timeout,
        ]);
        stopTimer();

        if (winner.kind === "timeout") {
            return {
                execId: request.execId,
                status: "TLE",
                errorMessage: "Time limit exceeded.",
                time: request.timeLimit,
            };
        }
        const time = Math.max(0, performance.now() - startedAt);
        if (winner.kind === "crashed") {
            return { execId: request.execId, status: "RE", errorMessage: errorText(winner.error), time };
        }
        if (winner.message.status === "succeed") {
            return {
                execId: request.execId,
                status: "succeed",
                returnValue: winner.message.returnValue,
                time,
            };
        }
        return {
            execId: request.execId,
            status: "RE",
            errorMessage: winner.message.errorMessage,
            time,
        };
    } finally {
        cancelReady();
        cancelFinished();
        stopTimer();
        worker.terminate();
    }
};
