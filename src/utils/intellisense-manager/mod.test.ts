import { createBirpc } from "birpc";
import type * as Monaco from "monaco-editor";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import {
    CompletionItemKind,
    MarkerSeverity,
    type CallerAPI,
    type IntelliSenseLanguage,
    type WorkerAPI,
} from "../intellisense-workers/protocol";
import { createIntelliSenseManager } from "./mod";

type MockWorkerEntry = {
    language: IntelliSenseLanguage;
    worker: Worker;
    terminated: boolean;
    calls: Array<{ method: string; args: unknown[] }>;
};

const createInMemoryWorker = (
    language: IntelliSenseLanguage,
    handlers: Partial<WorkerAPI>,
    onCreated: (entry: MockWorkerEntry) => void,
): Worker => {
    const callerListeners = new Set<(event: MessageEvent) => void>();
    const workerListeners = new Set<(event: MessageEvent) => void>();

    const entry: MockWorkerEntry = {
        language,
        worker: null as unknown as Worker,
        terminated: false,
        calls: [],
    };

    const api: WorkerAPI = {
        init: async (rootFolderPath) => {
            entry.calls.push({ method: "init", args: [rootFolderPath] });
            return handlers.init ? handlers.init(rootFolderPath) : { status: "ok" };
        },
        diagnose: async (code) => {
            entry.calls.push({ method: "diagnose", args: [code] });
            return handlers.diagnose ? handlers.diagnose(code) : [];
        },
        complete: async (code, position, triggerCharacter) => {
            entry.calls.push({ method: "complete", args: [code, position, triggerCharacter] });
            return handlers.complete ? handlers.complete(code, position, triggerCharacter) : [];
        },
        hover: async (code, position) => {
            entry.calls.push({ method: "hover", args: [code, position] });
            return handlers.hover ? handlers.hover(code, position) : null;
        },
        signatureHelp: async (code, position, triggerCharacter) => {
            entry.calls.push({ method: "signatureHelp", args: [code, position, triggerCharacter] });
            return handlers.signatureHelp ? handlers.signatureHelp(code, position, triggerCharacter) : null;
        },
    };

    const rpc = createBirpc<CallerAPI, WorkerAPI>(api, {
        post: (data) => {
            queueMicrotask(() => {
                for (const fn of callerListeners) {
                    fn({ data } as MessageEvent);
                }
            });
        },
        on: (fn) => {
            workerListeners.add((event) => fn(event.data));
        },
    });

    const mockWorker = {
        postMessage(data: unknown) {
            queueMicrotask(() => {
                for (const fn of workerListeners) {
                    fn({ data } as MessageEvent);
                }
            });
        },
        addEventListener(_type: string, listener: EventListenerOrEventListenerObject) {
            if (typeof listener === "function") {
                callerListeners.add(listener as (event: MessageEvent) => void);
            }
        },
        removeEventListener(_type: string, listener: EventListenerOrEventListenerObject) {
            if (typeof listener === "function") {
                callerListeners.delete(listener as (event: MessageEvent) => void);
            }
        },
        terminate() {
            entry.terminated = true;
            rpc.$close();
        },
    } as unknown as Worker;

    entry.worker = mockWorker;
    onCreated(entry);
    void rpc.ready.asEvent();
    return mockWorker;
};

const createMockModel = (initialValue: string, languageId: string) => {
    let value = initialValue;
    let versionId = 1;
    let lang = languageId;
    let disposed = false;

    return {
        getValue: () => value,
        setValue: (next: string) => {
            value = next;
            versionId += 1;
        },
        getVersionId: () => versionId,
        getLanguageId: () => lang,
        setLanguageId: (nextLang: string) => {
            lang = nextLang;
        },
        isDisposed: () => disposed,
        dispose: () => {
            disposed = true;
        },
        getWordUntilPosition: (pos: Monaco.IPosition) => {
            const line = value.split(/\r?\n/)[pos.lineNumber - 1] ?? "";
            const before = line.slice(0, pos.column - 1);
            const match = /([A-Za-z0-9_]+)$/.exec(before);
            const word = match?.[1] ?? "";
            return {
                word,
                startColumn: pos.column - word.length,
                endColumn: pos.column,
            };
        },
    };
};

const createMockMonacoAndEditor = () => {
    const completionProviders = new Map<string, Monaco.languages.CompletionItemProvider>();
    const hoverProviders = new Map<string, Monaco.languages.HoverProvider>();
    const signatureProviders = new Map<string, Monaco.languages.SignatureHelpProvider>();
    const markerHistory: Array<{ owner: string; markers: Monaco.editor.IMarkerData[] }> = [];
    const contentListeners = new Set<() => void>();

    let activeModel = createMockModel("", "plaintext");

    const monacoApi = {
        editor: {
            setModelMarkers: (_model: unknown, owner: string, markers: Monaco.editor.IMarkerData[]) => {
                markerHistory.push({ owner, markers });
            },
        },
        languages: {
            registerCompletionItemProvider: (lang: string, provider: Monaco.languages.CompletionItemProvider) => {
                completionProviders.set(lang, provider);
                return { dispose: () => completionProviders.delete(lang) };
            },
            registerHoverProvider: (lang: string, provider: Monaco.languages.HoverProvider) => {
                hoverProviders.set(lang, provider);
                return { dispose: () => hoverProviders.delete(lang) };
            },
            registerSignatureHelpProvider: (lang: string, provider: Monaco.languages.SignatureHelpProvider) => {
                signatureProviders.set(lang, provider);
                return { dispose: () => signatureProviders.delete(lang) };
            },
        },
    } as unknown as typeof Monaco;

    const editor = {
        getModel: () => activeModel,
        setModel: (next: ReturnType<typeof createMockModel>) => {
            activeModel = next;
        },
        onDidChangeModelContent: (listener: () => void) => {
            contentListeners.add(listener);
            return { dispose: () => contentListeners.delete(listener) };
        },
        triggerContentChange: () => {
            for (const fn of contentListeners) fn();
        },
    };

    return {
        monacoApi,
        editor,
        completionProviders,
        hoverProviders,
        signatureProviders,
        markerHistory,
        getActiveModel: () => activeModel,
    };
};

const flushMicrotasks = async () => {
    for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
    }
};

describe("createIntelliSenseManager", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("creates at most 1 worker, terminates on language switch, and clears markers", async () => {
        const { monacoApi, editor, markerHistory, getActiveModel } = createMockMonacoAndEditor();
        const created: MockWorkerEntry[] = [];

        const manager = createIntelliSenseManager(monacoApi, editor as unknown as Monaco.editor.IStandaloneCodeEditor, {
            rootFolderPath: "/test",
            analyzeDebounceMs: 100,
            createWorker: (lang) =>
                createInMemoryWorker(
                    lang,
                    {
                        diagnose: async () => [
                            {
                                severity: MarkerSeverity.Error,
                                message: "Syntax error",
                                startLineNumber: 1,
                                startColumn: 1,
                                endLineNumber: 1,
                                endColumn: 2,
                            },
                        ],
                    },
                    (e) => created.push(e),
                ),
        });

        const pyModel = createMockModel("def broken(:", "python");
        editor.setModel(pyModel);
        manager.setLanguage("python");

        await vi.runAllTimersAsync();
        await flushMicrotasks();

        expect(created).toHaveLength(1);
        expect(created[0]?.language).toBe("python");
        expect(created[0]?.terminated).toBe(false);
        expect(markerHistory.at(-1)?.markers).toHaveLength(1);
        expect(markerHistory.at(-1)?.markers[0]?.message).toBe("Syntax error");

        // Switch to plaintext -> terminates Python worker and clears markers
        const txtModel = createMockModel("hello", "plaintext");
        editor.setModel(txtModel);
        manager.setLanguage("plaintext");
        expect(created[0]?.terminated).toBe(true);
        expect(markerHistory.at(-1)?.markers).toEqual([]);

        // Switch to lua -> spawns new Lua worker
        const luaModel = createMockModel("print(1)", "lua");
        editor.setModel(luaModel);
        manager.setLanguage("lua");
        await vi.runAllTimersAsync();
        await flushMicrotasks();

        expect(created).toHaveLength(2);
        expect(created[1]?.language).toBe("lua");
        expect(created[1]?.terminated).toBe(false);
        expect(getActiveModel()).toBe(luaModel);

        manager.dispose();
        expect(created[1]?.terminated).toBe(true);
    });

    it("debounces diagnose on content change and discards stale version results", async () => {
        const { monacoApi, editor, markerHistory } = createMockMonacoAndEditor();
        const resolveRef: { current: ((markers: Monaco.editor.IMarkerData[]) => void) | null } = { current: null };
        let diagnoseCount = 0;

        const manager = createIntelliSenseManager(monacoApi, editor as unknown as Monaco.editor.IStandaloneCodeEditor, {
            rootFolderPath: "/test",
            analyzeDebounceMs: 200,
            createWorker: (lang) =>
                createInMemoryWorker(
                    lang,
                    {
                        diagnose: async () => {
                            diagnoseCount += 1;
                            if (diagnoseCount === 1) {
                                return [
                                    {
                                        severity: MarkerSeverity.Info,
                                        message: "init",
                                        startLineNumber: 1,
                                        startColumn: 1,
                                        endLineNumber: 1,
                                        endColumn: 2,
                                    },
                                ];
                            }
                            return new Promise((resolve) => {
                                resolveRef.current = resolve;
                            });
                        },
                    },
                    () => {},
                ),
        });

        const model = createMockModel("x = 1", "python");
        editor.setModel(model);
        manager.setLanguage("python");
        await vi.runAllTimersAsync();
        await flushMicrotasks();

        const beforeEditCount = markerHistory.length;

        // Rapid edits should debounce into a single diagnose call
        model.setValue("x = 2");
        editor.triggerContentChange();
        await vi.advanceTimersByTimeAsync(100);
        model.setValue("x = 3");
        editor.triggerContentChange();
        await vi.advanceTimersByTimeAsync(200);
        await flushMicrotasks();

        expect(diagnoseCount).toBe(2);

        // Mutate model while in-flight -> result must be discarded
        model.setValue("x = 4");
        resolveRef.current?.([
            {
                severity: MarkerSeverity.Error,
                message: "stale",
                startLineNumber: 1,
                startColumn: 1,
                endLineNumber: 1,
                endColumn: 2,
            },
        ]);
        await flushMicrotasks();

        expect(markerHistory.length).toBe(beforeEditCount);
        manager.dispose();
    });

    it("provides completion with fallback range, hover, and disposable signatureHelp", async () => {
        const { monacoApi, editor, completionProviders, hoverProviders, signatureProviders } =
            createMockMonacoAndEditor();

        const manager = createIntelliSenseManager(monacoApi, editor as unknown as Monaco.editor.IStandaloneCodeEditor, {
            rootFolderPath: "/test",
            createWorker: (lang) =>
                createInMemoryWorker(
                    lang,
                    {
                        complete: async () => [
                            {
                                label: "append",
                                insertText: "append",
                                kind: CompletionItemKind.Method,
                            },
                        ],
                        hover: async () => ({
                            contents: [{ value: "```ruby\nArray#append\n```" }],
                        }),
                        signatureHelp: async () => ({
                            signatures: [
                                {
                                    label: "append(*args)",
                                    parameters: [{ label: "*args" }],
                                },
                            ],
                            activeSignature: 0,
                            activeParameter: 0,
                        }),
                    },
                    () => {},
                ),
        });

        const model = createMockModel("arr.ap", "ruby");
        editor.setModel(model);
        manager.setLanguage("ruby");
        await flushMicrotasks();

        const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose: () => {} }) };

        const compProvider = completionProviders.get("ruby")!;
        const compRes = await compProvider.provideCompletionItems(
            model as unknown as Monaco.editor.ITextModel,
            { lineNumber: 1, column: 7 } as Monaco.Position,
            { triggerKind: 0 } as Monaco.languages.CompletionContext,
            token,
        );
        expect(compRes?.suggestions).toHaveLength(1);
        expect(compRes?.suggestions[0]?.range).toEqual({
            startLineNumber: 1,
            startColumn: 5,
            endLineNumber: 1,
            endColumn: 7,
        });

        const hoverProvider = hoverProviders.get("ruby")!;
        const hoverRes = await hoverProvider.provideHover(
            model as unknown as Monaco.editor.ITextModel,
            { lineNumber: 1, column: 5 } as Monaco.Position,
            token,
        );
        expect(hoverRes?.contents[0]?.value).toContain("Array#append");

        const sigProvider = signatureProviders.get("ruby")!;
        const sigRes = await sigProvider.provideSignatureHelp(
            model as unknown as Monaco.editor.ITextModel,
            { lineNumber: 1, column: 7 } as Monaco.Position,
            token,
            { triggerKind: 1, isRetrigger: false } as Monaco.languages.SignatureHelpContext,
        );
        expect(sigRes?.value.signatures[0]?.label).toBe("append(*args)");
        expect(typeof sigRes?.dispose).toBe("function");

        manager.dispose();
    });
});
