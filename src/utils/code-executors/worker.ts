import { disposeCtx, prepare, run, type Ctx } from "./language-modules";
import { isExecuteMessage, isPrepareMessage, type FinishedMessage, type ReadyMessage } from "./protocol";

// この Worker は1回の実行で捨てる。prepare で作った ctx はモジュールスコープに置き、execute 後に dispose する。
let ctx: Ctx | undefined;

const post = (message: ReadyMessage | FinishedMessage): void => {
    try {
        self.postMessage(message);
    } catch (error) {
        if (message.kind !== "finished") throw error;
        self.postMessage({
            kind: "finished",
            execId: message.execId,
            status: "RE",
            errorMessage: error instanceof Error ? error.message : String(error),
        } satisfies FinishedMessage);
    }
};

const releaseCtx = (): void => {
    const current = ctx;
    ctx = undefined;
    if (!current) return;
    try {
        disposeCtx(current);
    } catch {
        // ホストが Worker.terminate() するまでの間に落ちても、実行結果はすでに送ってある。
    }
};

const handleMessage = async (data: unknown): Promise<void> => {
    if (isPrepareMessage(data)) {
        const prepared = await prepare(data.code, data.fnName, data.isStrict);
        if (!prepared.succeed) {
            post({
                kind: "ready",
                execId: data.execId,
                status: "CE",
                errorMessage: prepared.errorMessage,
            });
            return;
        }
        ctx = prepared.ctx;
        post({ kind: "ready", execId: data.execId, status: "OK" });
        return;
    }

    if (!isExecuteMessage(data)) return;

    const current = ctx;
    if (!current) {
        post({
            kind: "finished",
            execId: data.execId,
            status: "RE",
            errorMessage: "Executor is not prepared.",
        });
        return;
    }

    try {
        const executed = await run(current, data.fnParams);
        if (executed.succeed) {
            post({
                kind: "finished",
                execId: data.execId,
                status: "succeed",
                returnValue: executed.returnValue,
            });
            return;
        }
        post({
            kind: "finished",
            execId: data.execId,
            status: "RE",
            errorMessage: executed.errorMessage,
        });
    } finally {
        releaseCtx();
    }
};

self.addEventListener("message", (event: Event) => {
    const data: unknown = event instanceof MessageEvent ? event.data : undefined;
    void handleMessage(data);
});
