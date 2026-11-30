import type * as Monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { IntelliSenseWorkerInboundMessage, IntelliSenseWorkerOutboundMessage } from "./protocol";
import { createIntelliSenseManager } from "./manager";

class MockWorker {
    public readonly posted: IntelliSenseWorkerInboundMessage[] = [];
    public terminated = false;
    private readonly listeners = new Map<string, Set<(event: Event) => void>>();

    addEventListener(type: string, listener: (event: Event) => void): void {
        let set = this.listeners.get(type);
        if (!set) {
            set = new Set();
            this.listeners.set(type, set);
        }
        set.add(listener);
    }

    postMessage(data: unknown): void {
        this.posted.push(data as IntelliSenseWorkerInboundMessage);
    }

    terminate(): void {
        this.terminated = true;
    }

    emitMessage(data: IntelliSenseWorkerOutboundMessage): void {
        const event = new MessageEvent("message", { data });
        for (const listener of this.listeners.get("message") ?? []) {
            listener(event);
        }
    }

    emitError(): void {
        const event = new Event("error");
        for (const listener of this.listeners.get("error") ?? []) {
            listener(event);
        }
    }
}

type MockModel = {
    uri: { toString: () => string };
    value: string;
    versionId: number;
    disposed: boolean;
    getValue: () => string;
    getVersionId: () => number;
    isDisposed: () => boolean;
    getWordUntilPosition: (pos: Monaco.IPosition) => { word: string; startColumn: number; endColumn: number };
};

const createMockModel = (uri: string, initialValue: string): MockModel => {
    const model: MockModel = {
        uri: { toString: () => uri },
        value: initialValue,
        versionId: 1,
        disposed: false,
        getValue: () => model.value,
        getVersionId: () => model.versionId,
        isDisposed: () => model.disposed,
        getWordUntilPosition: (pos) => ({
            word: "",
            startColumn: pos.column,
            endColumn: pos.column,
        }),
    };
    return model;
};

const createHarness = (opts?: {
    analyzeDebounceMs?: number;
    pullTimeoutMs?: number;
    analyzeTimeoutMs?: number;
    maxConsecutiveTimeouts?: number;
}) => {
    const workers: MockWorker[] = [];
    const completionProviders = new Map<string, Monaco.languages.CompletionItemProvider>();
    const hoverProviders = new Map<string, Monaco.languages.HoverProvider>();
    const signatureProviders = new Map<string, Monaco.languages.SignatureHelpProvider>();
    const markersByModel = new Map<MockModel, Map<string, Monaco.editor.IMarkerData[]>>();
    const contentListeners = new Set<() => void>();
    let currentModel: MockModel | null = createMockModel("file:///alcove/solve.txt", "");

    const monacoApi = {
        MarkerSeverity: {
            Hint: 1,
            Info: 2,
            Warning: 4,
            Error: 8,
        },
        languages: {
            CompletionItemKind: {
                Method: 0,
                Function: 1,
                Field: 3,
                Variable: 4,
                Class: 5,
                Module: 8,
                Property: 9,
                Constant: 14,
                Keyword: 17,
                Text: 18,
                Snippet: 27,
            },
            CompletionItemInsertTextRule: {
                InsertAsSnippet: 4,
            },
            registerCompletionItemProvider: vi.fn((lang: string, provider: Monaco.languages.CompletionItemProvider) => {
                completionProviders.set(lang, provider);
                return { dispose: () => completionProviders.delete(lang) };
            }),
            registerHoverProvider: vi.fn((lang: string, provider: Monaco.languages.HoverProvider) => {
                hoverProviders.set(lang, provider);
                return { dispose: () => hoverProviders.delete(lang) };
            }),
            registerSignatureHelpProvider: vi.fn((lang: string, provider: Monaco.languages.SignatureHelpProvider) => {
                signatureProviders.set(lang, provider);
                return { dispose: () => signatureProviders.delete(lang) };
            }),
        },
        editor: {
            setModelMarkers: vi.fn((model: MockModel, owner: string, markers: Monaco.editor.IMarkerData[]) => {
                let map = markersByModel.get(model);
                if (!map) {
                    map = new Map();
                    markersByModel.set(model, map);
                }
                map.set(owner, markers);
            }),
        },
    } as unknown as typeof Monaco;

    const editor = {
        getModel: () => currentModel as unknown as Monaco.editor.ITextModel | null,
        onDidChangeModelContent: vi.fn((cb: () => void) => {
            contentListeners.add(cb);
            return { dispose: () => contentListeners.delete(cb) };
        }),
    } as unknown as Monaco.editor.IStandaloneCodeEditor;

    const manager = createIntelliSenseManager(monacoApi, editor, {
        rootFolderPath: "chrome-extension://test",
        createWorker: () => {
            const w = new MockWorker();
            workers.push(w);
            return w as unknown as Worker;
        },
        ...opts,
    });

    const editCurrentModel = (nextValue: string) => {
        if (!currentModel) return;
        currentModel.value = nextValue;
        currentModel.versionId += 1;
        for (const cb of contentListeners) cb();
    };

    const switchModel = (next: MockModel) => {
        currentModel = next;
    };

    return {
        manager,
        workers,
        completionProviders,
        hoverProviders,
        signatureProviders,
        markersByModel,
        getCurrentModel: () => currentModel!,
        editCurrentModel,
        switchModel,
    };
};

const createToken = (cancelled = false): Monaco.CancellationToken => ({
    isCancellationRequested: cancelled,
    onCancellationRequested: () => ({ dispose: () => {} }),
});

describe("IntelliSense Manager", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("registers providers on creation without spawning any worker until setLanguage", () => {
        const h = createHarness();
        expect(h.workers).toHaveLength(0);
        expect(h.manager.getLanguage()).toBe("plaintext");
        expect(h.completionProviders.has("lua")).toBe(true);
        expect(h.hoverProviders.has("lua")).toBe(true);
        expect(h.signatureProviders.has("lua")).toBe(true);
        expect(h.completionProviders.has("python")).toBe(true);
        expect(h.hoverProviders.has("python")).toBe(true);
        expect(h.signatureProviders.has("python")).toBe(true);
        expect(h.completionProviders.has("ruby")).toBe(true);
        expect(h.hoverProviders.has("ruby")).toBe(true);
        expect(h.signatureProviders.has("ruby")).toBe(true);
        h.manager.dispose();
    });

    it("starts worker on setLanguage('lua'), runs initial analyze after ready, and terminates immediately on non-adapter switch", () => {
        const h = createHarness();
        const luaModel = createMockModel("file:///alcove/solve.lua", "print(unknown_var)");
        h.switchModel(luaModel);

        h.manager.setLanguage("lua");
        expect(h.manager.getLanguage()).toBe("lua");
        expect(h.workers).toHaveLength(1);
        const w = h.workers[0]!;
        expect(w.posted).toEqual([{ kind: "init", language: "lua", rootFolderPath: "chrome-extension://test" }]);

        w.emitMessage({ kind: "ready", status: "ok" });
        expect(w.posted).toHaveLength(2);
        const req = w.posted[1]!;
        expect(req.kind).toBe("request");
        if (req.kind === "request") {
            expect(req.method).toBe("analyze");
            w.emitMessage({
                kind: "response",
                reqId: req.reqId,
                status: "ok",
                result: [
                    {
                        severity: "warning",
                        message: "undefined variable",
                        range: { start: { lineNumber: 1, column: 7 }, end: { lineNumber: 1, column: 18 } },
                    },
                ],
            });
        }

        const markers = h.markersByModel.get(luaModel)?.get("alcove-intellisense");
        expect(markers).toHaveLength(1);
        expect(markers?.[0]?.message).toBe("undefined variable");

        // Switching to typescript terminates the worker immediately and clears markers
        h.manager.setLanguage("typescript");
        expect(w.terminated).toBe(true);
        expect(h.workers).toHaveLength(1);
        expect(h.markersByModel.get(luaModel)?.get("alcove-intellisense")).toEqual([]);
        h.manager.dispose();
    });

    it("reuses worker and re-analyzes when switching files within the same adapter language", () => {
        const h = createHarness();
        const solveModel = createMockModel("file:///alcove/solve.lua", "local a = 1");
        const inputModel = createMockModel("file:///alcove/input.lua", "local b = 2");
        h.switchModel(solveModel);
        h.manager.setLanguage("lua");

        const w = h.workers[0]!;
        w.emitMessage({ kind: "ready", status: "ok" });
        expect(w.posted).toHaveLength(2); // init + analyze(solve)
        const firstReq = w.posted[1]!;
        if (firstReq.kind === "request") {
            w.emitMessage({ kind: "response", reqId: firstReq.reqId, status: "ok", result: [] });
        }

        h.switchModel(inputModel);
        h.manager.setLanguage("lua");
        expect(w.terminated).toBe(false);
        expect(h.workers).toHaveLength(1);
        expect(w.posted).toHaveLength(3);
        const secondReq = w.posted[2]!;
        expect(secondReq.kind).toBe("request");
        if (secondReq.kind === "request") {
            expect(secondReq.method).toBe("analyze");
            expect(secondReq.payload).toEqual({ code: "local b = 2" });
        }
        h.manager.dispose();
    });

    it("debounces analyze, keeps only latest snapshot while busy, and prioritizes pull requests over analyze", async () => {
        const h = createHarness({ analyzeDebounceMs: 350 });
        const model = createMockModel("file:///alcove/solve.lua", "local a = 1");
        h.switchModel(model);
        h.manager.setLanguage("lua");
        const w = h.workers[0]!;
        w.emitMessage({ kind: "ready", status: "ok" });

        // Keep initial analyze in-flight
        const initialReq = w.posted[1]!;
        expect(initialReq.kind).toBe("request");

        // Trigger multiple edits while busy -> debounced into latest snapshot
        h.editCurrentModel("local a = 2");
        vi.advanceTimersByTime(100);
        h.editCurrentModel("local a = 3\nmath.");
        vi.advanceTimersByTime(350);

        // Request completion while analyze is in-flight & another analyze is pending
        const provider = h.completionProviders.get("lua")!;
        const token = createToken(false);
        const completionPromise = provider.provideCompletionItems(
            model as unknown as Monaco.editor.ITextModel,
            { lineNumber: 2, column: 6 } as Monaco.Position,
            { triggerKind: 1, triggerCharacter: "." } as Monaco.languages.CompletionContext,
            token,
        );

        // Still only init + initial analyze posted so far
        expect(w.posted).toHaveLength(2);

        // Finish initial analyze -> complete must be dispatched BEFORE pending analyze
        if (initialReq.kind === "request") {
            w.emitMessage({ kind: "response", reqId: initialReq.reqId, status: "ok", result: [] });
        }
        expect(w.posted).toHaveLength(3);
        const nextReq = w.posted[2]!;
        expect(nextReq.kind).toBe("request");
        if (nextReq.kind === "request") {
            expect(nextReq.method).toBe("complete");
            w.emitMessage({
                kind: "response",
                reqId: nextReq.reqId,
                status: "ok",
                result: [{ label: "floor", kind: "function", detail: "math.floor(x)" }],
            });
        }

        const completionResult = await completionPromise;
        expect(completionResult?.suggestions).toHaveLength(1);
        expect(completionResult?.suggestions[0]?.label).toBe("floor");

        // Now pending latest analyze is dispatched with latest code only
        expect(w.posted).toHaveLength(4);
        const latestAnalyze = w.posted[3]!;
        if (latestAnalyze.kind === "request") {
            expect(latestAnalyze.method).toBe("analyze");
            expect(latestAnalyze.payload).toEqual({ code: "local a = 3\nmath." });
        }
        h.manager.dispose();
    });

    it("drops cancelled pull requests before dispatch and ignores stale analyze responses", async () => {
        const h = createHarness();
        const model = createMockModel("file:///alcove/solve.lua", "v1");
        h.switchModel(model);
        h.manager.setLanguage("lua");
        const w = h.workers[0]!;
        w.emitMessage({ kind: "ready", status: "ok" });

        const req1 = w.posted[1]!;
        // Queue a hover request with a token that gets cancelled before dispatch
        let isCancelled = false;
        const token: Monaco.CancellationToken = {
            get isCancellationRequested() {
                return isCancelled;
            },
            onCancellationRequested: () => ({ dispose: () => {} }),
        };
        const hoverPromise = h.hoverProviders
            .get("lua")!
            .provideHover(
                model as unknown as Monaco.editor.ITextModel,
                { lineNumber: 1, column: 1 } as Monaco.Position,
                token,
            );
        isCancelled = true;

        // Mutate model so req1 response becomes stale
        model.value = "v2";
        model.versionId = 2;

        if (req1.kind === "request") {
            w.emitMessage({
                kind: "response",
                reqId: req1.reqId,
                status: "ok",
                result: [
                    {
                        severity: "error",
                        message: "stale error",
                        range: { start: { lineNumber: 1, column: 1 }, end: { lineNumber: 1, column: 2 } },
                    },
                ],
            });
        }

        expect(await hoverPromise).toBeNull();
        // Cancelled hover was never sent to worker
        expect(w.posted).toHaveLength(2);
        // Stale analyze did not overwrite markers with the stale error
        expect(h.markersByModel.get(model)?.get("alcove-intellisense")).toEqual([]);
        h.manager.dispose();
    });

    it("tolerates single timeout and terminates worker after consecutive timeouts", async () => {
        const h = createHarness({ pullTimeoutMs: 100, analyzeTimeoutMs: 100, maxConsecutiveTimeouts: 3 });
        const model = createMockModel("file:///alcove/solve.lua", "math.");
        h.switchModel(model);
        h.manager.setLanguage("lua");
        const w = h.workers[0]!;
        w.emitMessage({ kind: "ready", status: "ok" });

        // 1st timeout (initial analyze)
        vi.advanceTimersByTime(100);
        expect(w.terminated).toBe(false);

        // 2nd timeout (complete)
        const p2 = h.completionProviders
            .get("lua")!
            .provideCompletionItems(
                model as unknown as Monaco.editor.ITextModel,
                { lineNumber: 1, column: 6 } as Monaco.Position,
                { triggerKind: 1, triggerCharacter: "." } as Monaco.languages.CompletionContext,
                createToken(false),
            );
        vi.advanceTimersByTime(100);
        expect((await p2)?.suggestions).toEqual([]);
        expect(w.terminated).toBe(false);

        // 3rd consecutive timeout -> worker is terminated
        const p3 = h.hoverProviders
            .get("lua")!
            .provideHover(
                model as unknown as Monaco.editor.ITextModel,
                { lineNumber: 1, column: 1 } as Monaco.Position,
                createToken(false),
            );
        vi.advanceTimersByTime(100);
        expect(await p3).toBeNull();
        expect(w.terminated).toBe(true);

        // Subsequent requests fall back silently to empty
        const p4 = h.hoverProviders
            .get("lua")!
            .provideHover(
                model as unknown as Monaco.editor.ITextModel,
                { lineNumber: 1, column: 1 } as Monaco.Position,
                createToken(false),
            );
        expect(await p4).toBeNull();
        h.manager.dispose();
    });

    it("falls back silently when worker init fails", async () => {
        const h = createHarness();
        const model = createMockModel("file:///alcove/solve.lua", "math.");
        h.switchModel(model);
        h.manager.setLanguage("lua");
        const w = h.workers[0]!;
        w.emitMessage({ kind: "ready", status: "error", message: "boom" });
        expect(w.terminated).toBe(true);

        const res = await h.completionProviders
            .get("lua")!
            .provideCompletionItems(
                model as unknown as Monaco.editor.ITextModel,
                { lineNumber: 1, column: 6 } as Monaco.Position,
                { triggerKind: 1, triggerCharacter: "." } as Monaco.languages.CompletionContext,
                createToken(false),
            );
        expect(res?.suggestions).toEqual([]);
        h.manager.dispose();
    });
});
