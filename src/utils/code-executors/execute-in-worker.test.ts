import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { executeInDisposableWorker } from "./execute-in-worker";
import type { ExecutionRequest } from "./protocol";

class FakeWorker extends EventTarget {
    static last: FakeWorker | undefined;
    readonly url: string;
    readonly options: WorkerOptions | undefined;
    readonly posted: unknown[] = [];
    terminated = false;
    mode: "succeed" | "ce" | "re" | "hang" | "crash" = "succeed";

    constructor(url: URL | string, options?: WorkerOptions) {
        super();
        this.url = String(url);
        this.options = options;
        FakeWorker.last = this;
    }

    postMessage(data: unknown): void {
        this.posted.push(data);
        if (this.terminated) return;
        const message = data as { kind?: string; execId?: string };
        if (message.kind === "prepare") {
            if (this.mode === "crash") {
                this.dispatchEvent(new Event("error"));
                return;
            }
            if (this.mode === "ce") {
                this.emit({ kind: "ready", execId: message.execId, status: "CE", errorMessage: "compile failed" });
                return;
            }
            this.emit({ kind: "ready", execId: message.execId, status: "OK" });
            return;
        }
        if (message.kind !== "execute" || this.mode === "hang") return;
        if (this.mode === "re") {
            this.emit({ kind: "finished", execId: message.execId, status: "RE", errorMessage: "runtime failed" });
            return;
        }
        this.emit({ kind: "finished", execId: message.execId, status: "succeed", returnValue: "ok" });
    }

    emit(data: unknown): void {
        this.dispatchEvent(new MessageEvent("message", { data }));
    }

    terminate(): void {
        this.terminated = true;
    }
}

const request: ExecutionRequest = {
    execId: "exec-1",
    code: "const sol = () => 'ok';",
    fnName: "sol",
    fnParams: [],
    isStrict: false,
    timeLimit: 1_000,
};

const install = (mode: FakeWorker["mode"]): void => {
    vi.stubGlobal(
        "Worker",
        class extends FakeWorker {
            constructor(url: URL | string, options?: WorkerOptions) {
                super(url, options);
                this.mode = mode;
            }
        },
    );
};

describe("executeInDisposableWorker", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        FakeWorker.last = undefined;
    });

    it("prepares, executes, and terminates the worker", async () => {
        install("succeed");
        const result = await executeInDisposableWorker(request);
        expect(result).toMatchObject({ status: "succeed", returnValue: "ok", execId: "exec-1" });
        if (result.status === "succeed") expect(result.time).toBeGreaterThanOrEqual(0);
        expect(FakeWorker.last?.terminated).toBe(true);
        expect(FakeWorker.last?.options?.type).toBe("module");
        expect(FakeWorker.last?.url).toContain("worker.ts");
        expect(FakeWorker.last?.posted.map((message) => (message as { kind: string }).kind)).toEqual([
            "prepare",
            "execute",
        ]);
    });

    it("reports a compile error without executing", async () => {
        install("ce");
        await expect(executeInDisposableWorker(request)).resolves.toEqual({
            execId: "exec-1",
            status: "CE",
            errorMessage: "compile failed",
            time: -1,
        });
        expect(FakeWorker.last?.posted).toHaveLength(1);
        expect(FakeWorker.last?.terminated).toBe(true);
    });

    it("reports a runtime error", async () => {
        install("re");
        const result = await executeInDisposableWorker(request);
        expect(result.status).toBe("RE");
        if (result.status === "RE") {
            expect(result.errorMessage).toBe("runtime failed");
            expect(result.time).toBeGreaterThanOrEqual(0);
        }
    });

    it("terminates the worker when the time limit expires", async () => {
        install("hang");
        await expect(executeInDisposableWorker({ ...request, timeLimit: 30 })).resolves.toEqual({
            execId: "exec-1",
            status: "TLE",
            errorMessage: "Time limit exceeded.",
            time: 30,
        });
        expect(FakeWorker.last?.terminated).toBe(true);
        expect(FakeWorker.last?.posted.map((message) => (message as { kind: string }).kind)).toEqual([
            "prepare",
            "execute",
        ]);
    });

    it("reports a worker failure during preparation as CE", async () => {
        install("crash");
        const result = await executeInDisposableWorker(request);
        expect(result.status).toBe("CE");
        expect(result.time).toBe(-1);
        if (result.status === "CE") expect(result.errorMessage).toBe("Web Worker failed.");
    });
});
