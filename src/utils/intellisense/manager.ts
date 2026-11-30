// ================================================================================================
// IntelliSense: Manager (Main Thread)
//
// Monaco Editor との接続（Pull 型 Provider 登録・Push 型 setModelMarkers）、
// Worker ライフサイクル管理（遅延起動・即時 terminate）、および優先度付き 1-in-flight キューを担う。
// Node / Vitest 環境で単体テストできるよう monaco-editor は型専用 import に留める。
// ================================================================================================

import type * as Monaco from "monaco-editor";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";
import type {
    CompletionItem,
    CompletionItemKind,
    Diagnostic,
    DiagnosticSeverity,
    HoverInfo,
    IntelliSenseInitMessage,
    IntelliSenseMethod,
    IntelliSenseMethodMap,
    IntelliSenseRequestMessage,
    IntelliSenseWorkerOutboundMessage,
    SignatureHelpInfo,
    TextRange,
} from "./protocol";
import { intelliSenseLanguages, intelliSenseRegistry, isIntelliSenseLanguage } from "./registry";

const MARKER_OWNER = "alcove-intellisense";
const DEFAULT_ANALYZE_DEBOUNCE_MS = 350;
const DEFAULT_PULL_TIMEOUT_MS = 2500;
const DEFAULT_ANALYZE_TIMEOUT_MS = 5000;
const DEFAULT_MAX_CONSECUTIVE_TIMEOUTS = 3;

const METHOD_PRIORITY: Record<IntelliSenseMethod, number> = {
    complete: 3,
    signatureHelp: 2,
    hover: 1,
    analyze: 0,
};

export type IntelliSenseManagerOptions = {
    rootFolderPath: string;
    /** テスト用 Worker ファクトリ（省略時は標準の Web Worker を生成する） */
    createWorker?: () => Worker;
    analyzeDebounceMs?: number;
    pullTimeoutMs?: number;
    analyzeTimeoutMs?: number;
    maxConsecutiveTimeouts?: number;
};

export type IntelliSenseManager = {
    setLanguage(language: SupportedLanguages): void;
    getLanguage(): SupportedLanguages;
    dispose(): void;
};

type QueuedPullRequest<M extends "complete" | "hover" | "signatureHelp" = "complete" | "hover" | "signatureHelp"> = {
    kind: "pull";
    method: M;
    language: SupportedLanguages;
    model: Monaco.editor.ITextModel;
    payload: IntelliSenseMethodMap[M]["req"];
    token: Monaco.CancellationToken;
    resolve: (value: IntelliSenseMethodMap[M]["res"]) => void;
};

type QueuedAnalyzeRequest = {
    kind: "analyze";
    language: SupportedLanguages;
    model: Monaco.editor.ITextModel;
    versionId: number;
    code: string;
};

type InFlightEntry =
    | {
          reqId: number;
          kind: "pull";
          method: "complete" | "hover" | "signatureHelp";
          language: SupportedLanguages;
          model: Monaco.editor.ITextModel;
          token: Monaco.CancellationToken;
          timeoutId: ReturnType<typeof setTimeout>;
          resolve: (value: unknown) => void;
      }
    | {
          reqId: number;
          kind: "analyze";
          method: "analyze";
          language: SupportedLanguages;
          model: Monaco.editor.ITextModel;
          versionId: number;
          timeoutId: ReturnType<typeof setTimeout>;
      };

const defaultCreateWorker = (): Worker => {
    return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
};

const emptyPullResult = <M extends "complete" | "hover" | "signatureHelp">(
    method: M,
): IntelliSenseMethodMap[M]["res"] => {
    return (method === "complete" ? [] : null) as IntelliSenseMethodMap[M]["res"];
};

const toMonacoRange = (range: TextRange): Monaco.IRange => ({
    startLineNumber: range.start.lineNumber,
    startColumn: range.start.column,
    endLineNumber: range.end.lineNumber,
    endColumn: range.end.column,
});

const toMarkerSeverity = (monacoApi: typeof Monaco, severity: DiagnosticSeverity): Monaco.MarkerSeverity => {
    switch (severity) {
        case "error":
            return monacoApi.MarkerSeverity.Error;
        case "warning":
            return monacoApi.MarkerSeverity.Warning;
        case "info":
            return monacoApi.MarkerSeverity.Info;
        case "hint":
            return monacoApi.MarkerSeverity.Hint;
    }
};

const toCompletionItemKind = (
    monacoApi: typeof Monaco,
    kind: CompletionItemKind,
): Monaco.languages.CompletionItemKind => {
    switch (kind) {
        case "function":
            return monacoApi.languages.CompletionItemKind.Function;
        case "method":
            return monacoApi.languages.CompletionItemKind.Method;
        case "variable":
            return monacoApi.languages.CompletionItemKind.Variable;
        case "field":
            return monacoApi.languages.CompletionItemKind.Field;
        case "class":
            return monacoApi.languages.CompletionItemKind.Class;
        case "module":
            return monacoApi.languages.CompletionItemKind.Module;
        case "keyword":
            return monacoApi.languages.CompletionItemKind.Keyword;
        case "constant":
            return monacoApi.languages.CompletionItemKind.Constant;
        case "property":
            return monacoApi.languages.CompletionItemKind.Property;
        case "snippet":
            return monacoApi.languages.CompletionItemKind.Snippet;
        case "text":
            return monacoApi.languages.CompletionItemKind.Text;
    }
};

const toMonacoDiagnostics = (monacoApi: typeof Monaco, diagnostics: Diagnostic[]): Monaco.editor.IMarkerData[] => {
    return diagnostics.map((d) => ({
        severity: toMarkerSeverity(monacoApi, d.severity),
        message: d.message,
        startLineNumber: d.range.start.lineNumber,
        startColumn: d.range.start.column,
        endLineNumber: d.range.end.lineNumber,
        endColumn: d.range.end.column,
        ...(d.source !== undefined ? { source: d.source } : {}),
        ...(d.code !== undefined ? { code: d.code } : {}),
    }));
};

const toMonacoCompletionItems = (
    monacoApi: typeof Monaco,
    model: Monaco.editor.ITextModel,
    position: Monaco.IPosition,
    items: CompletionItem[],
): Monaco.languages.CompletionItem[] => {
    let fallbackRange: Monaco.IRange | undefined;
    const getFallbackRange = (): Monaco.IRange => {
        if (!fallbackRange) {
            const word = model.getWordUntilPosition(position);
            fallbackRange = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: word.endColumn,
            };
        }
        return fallbackRange;
    };

    return items.map((item) => ({
        label: item.label,
        kind: toCompletionItemKind(monacoApi, item.kind),
        insertText: item.insertText ?? item.label,
        ...(item.insertTextAsSnippet
            ? { insertTextRules: monacoApi.languages.CompletionItemInsertTextRule.InsertAsSnippet }
            : {}),
        ...(item.detail !== undefined ? { detail: item.detail } : {}),
        ...(item.documentation !== undefined ? { documentation: { value: item.documentation } } : {}),
        ...(item.sortText !== undefined ? { sortText: item.sortText } : {}),
        range: item.replaceRange ? toMonacoRange(item.replaceRange) : getFallbackRange(),
    }));
};

const toMonacoHover = (info: HoverInfo): Monaco.languages.Hover => ({
    contents: [{ value: info.contents }],
    ...(info.range ? { range: toMonacoRange(info.range) } : {}),
});

const toMonacoSignatureHelp = (info: SignatureHelpInfo): Monaco.languages.SignatureHelpResult => ({
    value: {
        signatures: info.signatures.map((sig) => ({
            label: sig.label,
            ...(sig.documentation !== undefined ? { documentation: { value: sig.documentation } } : {}),
            parameters: sig.parameters.map((param) => ({
                label: param.label,
                ...(param.documentation !== undefined ? { documentation: { value: param.documentation } } : {}),
            })),
        })),
        activeSignature: info.activeSignature,
        activeParameter: info.activeParameter,
    },
    dispose: () => {},
});

export function createIntelliSenseManager(
    monacoApi: typeof Monaco,
    editor: Monaco.editor.IStandaloneCodeEditor,
    options: IntelliSenseManagerOptions,
): IntelliSenseManager {
    const createWorker = options.createWorker ?? defaultCreateWorker;
    const analyzeDebounceMs = options.analyzeDebounceMs ?? DEFAULT_ANALYZE_DEBOUNCE_MS;
    const pullTimeoutMs = options.pullTimeoutMs ?? DEFAULT_PULL_TIMEOUT_MS;
    const analyzeTimeoutMs = options.analyzeTimeoutMs ?? DEFAULT_ANALYZE_TIMEOUT_MS;
    const maxConsecutiveTimeouts = options.maxConsecutiveTimeouts ?? DEFAULT_MAX_CONSECUTIVE_TIMEOUTS;

    let currentLanguage: SupportedLanguages = "plaintext";
    let disposed = false;
    let worker: Worker | null = null;
    let workerReady = false;
    let sessionFailed = false;
    let sessionId = 0;
    let nextReqId = 1;
    let consecutiveTimeouts = 0;

    let analyzeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let pendingAnalyze: QueuedAnalyzeRequest | null = null;
    const pullQueue: QueuedPullRequest[] = [];
    let inFlight: InFlightEntry | null = null;

    const disposables: Monaco.IDisposable[] = [];

    const clearMarkersOnCurrentModel = (): void => {
        const model = editor.getModel();
        if (model && !model.isDisposed()) {
            monacoApi.editor.setModelMarkers(model, MARKER_OWNER, []);
        }
    };

    const clearDebounceTimer = (): void => {
        if (analyzeDebounceTimer !== null) {
            clearTimeout(analyzeDebounceTimer);
            analyzeDebounceTimer = null;
        }
    };

    const rejectAllPendingPullsAsEmpty = (): void => {
        while (pullQueue.length > 0) {
            const item = pullQueue.shift()!;
            item.resolve(emptyPullResult(item.method));
        }
    };

    const clearInFlight = (): void => {
        if (!inFlight) return;
        clearTimeout(inFlight.timeoutId);
        if (inFlight.kind === "pull") {
            inFlight.resolve(emptyPullResult(inFlight.method));
        }
        inFlight = null;
    };

    const teardownWorkerSession = (): void => {
        sessionId += 1;
        clearDebounceTimer();
        pendingAnalyze = null;
        rejectAllPendingPullsAsEmpty();
        clearInFlight();
        workerReady = false;
        consecutiveTimeouts = 0;
        if (worker) {
            worker.terminate();
            worker = null;
        }
    };

    const isModelStillActive = (model: Monaco.editor.ITextModel, language: SupportedLanguages): boolean => {
        return !disposed && currentLanguage === language && !model.isDisposed() && editor.getModel() === model;
    };

    const dequeueNextPull = (): QueuedPullRequest | null => {
        while (pullQueue.length > 0) {
            let bestIndex = -1;
            let bestPriority = -1;
            for (let i = 0; i < pullQueue.length; i += 1) {
                const entry = pullQueue[i]!;
                if (entry.token.isCancellationRequested || !isModelStillActive(entry.model, entry.language)) {
                    pullQueue.splice(i, 1);
                    entry.resolve(emptyPullResult(entry.method));
                    i -= 1;
                    continue;
                }
                const priority = METHOD_PRIORITY[entry.method];
                if (priority > bestPriority) {
                    bestPriority = priority;
                    bestIndex = i;
                }
            }
            if (bestIndex === -1) return null;
            const [picked] = pullQueue.splice(bestIndex, 1);
            if (picked) return picked;
        }
        return null;
    };

    const pumpQueue = (): void => {
        if (disposed || sessionFailed || !worker || !workerReady || inFlight !== null) {
            return;
        }

        const nextPull = dequeueNextPull();
        if (nextPull) {
            const reqId = nextReqId;
            nextReqId += 1;
            const activeSession = sessionId;
            const timeoutId = setTimeout(() => {
                if (!inFlight || inFlight.reqId !== reqId || sessionId !== activeSession) return;
                handleTimeout(reqId);
            }, pullTimeoutMs);

            inFlight = {
                reqId,
                kind: "pull",
                method: nextPull.method,
                language: nextPull.language,
                model: nextPull.model,
                token: nextPull.token,
                timeoutId,
                resolve: nextPull.resolve as (value: unknown) => void,
            };

            const msg: IntelliSenseRequestMessage = {
                kind: "request",
                reqId,
                method: nextPull.method,
                payload: nextPull.payload,
            };
            worker.postMessage(msg);
            return;
        }

        if (pendingAnalyze) {
            const nextAnalyze = pendingAnalyze;
            pendingAnalyze = null;
            if (!isModelStillActive(nextAnalyze.model, nextAnalyze.language)) {
                return;
            }
            const reqId = nextReqId;
            nextReqId += 1;
            const activeSession = sessionId;
            const timeoutId = setTimeout(() => {
                if (!inFlight || inFlight.reqId !== reqId || sessionId !== activeSession) return;
                handleTimeout(reqId);
            }, analyzeTimeoutMs);

            inFlight = {
                reqId,
                kind: "analyze",
                method: "analyze",
                language: nextAnalyze.language,
                model: nextAnalyze.model,
                versionId: nextAnalyze.versionId,
                timeoutId,
            };

            const msg: IntelliSenseRequestMessage<"analyze"> = {
                kind: "request",
                reqId,
                method: "analyze",
                payload: { code: nextAnalyze.code },
            };
            worker.postMessage(msg);
        }
    };

    const handleTimeout = (reqId: number): void => {
        if (!inFlight || inFlight.reqId !== reqId) return;
        clearTimeout(inFlight.timeoutId);
        if (inFlight.kind === "pull") {
            inFlight.resolve(emptyPullResult(inFlight.method));
        }
        inFlight = null;
        consecutiveTimeouts += 1;

        if (consecutiveTimeouts >= maxConsecutiveTimeouts) {
            sessionFailed = true;
            teardownWorkerSession();
            return;
        }
        pumpQueue();
    };

    const scheduleAnalyzeImmediate = (model: Monaco.editor.ITextModel, language: SupportedLanguages): void => {
        if (disposed || sessionFailed || !isIntelliSenseLanguage(language) || !isModelStillActive(model, language)) {
            return;
        }
        pendingAnalyze = {
            kind: "analyze",
            language,
            model,
            versionId: model.getVersionId(),
            code: model.getValue(),
        };
        pumpQueue();
    };

    const scheduleAnalyzeDebounced = (): void => {
        clearDebounceTimer();
        if (disposed || sessionFailed || !isIntelliSenseLanguage(currentLanguage)) {
            return;
        }
        const scheduledLanguage = currentLanguage;
        const scheduledModel = editor.getModel();
        if (!scheduledModel || scheduledModel.isDisposed()) return;

        analyzeDebounceTimer = setTimeout(() => {
            analyzeDebounceTimer = null;
            if (!isModelStillActive(scheduledModel, scheduledLanguage)) return;
            scheduleAnalyzeImmediate(scheduledModel, scheduledLanguage);
        }, analyzeDebounceMs);
    };

    const startWorkerForLanguage = (language: SupportedLanguages): void => {
        if (!isIntelliSenseLanguage(language)) return;
        sessionFailed = false;
        const activeSession = sessionId;
        let nextWorker: Worker;
        try {
            nextWorker = createWorker();
        } catch {
            sessionFailed = true;
            return;
        }
        worker = nextWorker;

        nextWorker.addEventListener("message", (event: Event) => {
            if (disposed || sessionId !== activeSession || worker !== nextWorker) return;
            if (!(event instanceof MessageEvent)) return;
            const data = event.data as IntelliSenseWorkerOutboundMessage | undefined;
            if (!data || typeof data !== "object" || !("kind" in data)) return;

            if (data.kind === "ready") {
                if (data.status === "ok") {
                    workerReady = true;
                    const model = editor.getModel();
                    if (model && isModelStillActive(model, language)) {
                        scheduleAnalyzeImmediate(model, language);
                    }
                    pumpQueue();
                } else {
                    sessionFailed = true;
                    teardownWorkerSession();
                }
                return;
            }

            if (data.kind === "response") {
                if (!inFlight || inFlight.reqId !== data.reqId) {
                    // タイムアウト後に遅延到着した旧リクエストの応答は無視する
                    return;
                }
                const current = inFlight;
                clearTimeout(current.timeoutId);
                inFlight = null;
                consecutiveTimeouts = 0;

                if (data.status === "error") {
                    if (current.kind === "pull") {
                        current.resolve(emptyPullResult(current.method));
                    }
                    pumpQueue();
                    return;
                }

                if (current.kind === "analyze") {
                    if (
                        isModelStillActive(current.model, current.language) &&
                        current.model.getVersionId() === current.versionId
                    ) {
                        const diagnostics = data.result as Diagnostic[];
                        monacoApi.editor.setModelMarkers(
                            current.model,
                            MARKER_OWNER,
                            toMonacoDiagnostics(monacoApi, diagnostics),
                        );
                    }
                } else {
                    if (!current.token.isCancellationRequested && isModelStillActive(current.model, current.language)) {
                        current.resolve(data.result);
                    } else {
                        current.resolve(emptyPullResult(current.method));
                    }
                }

                pumpQueue();
            }
        });

        nextWorker.addEventListener("error", () => {
            if (disposed || sessionId !== activeSession || worker !== nextWorker) return;
            sessionFailed = true;
            teardownWorkerSession();
        });

        const initMsg: IntelliSenseInitMessage = {
            kind: "init",
            language,
            rootFolderPath: options.rootFolderPath,
        };
        nextWorker.postMessage(initMsg);
    };

    const enqueuePull = <M extends "complete" | "hover" | "signatureHelp">(
        method: M,
        language: SupportedLanguages,
        model: Monaco.editor.ITextModel,
        payload: IntelliSenseMethodMap[M]["req"],
        token: Monaco.CancellationToken,
    ): Promise<IntelliSenseMethodMap[M]["res"]> => {
        if (
            disposed ||
            sessionFailed ||
            !worker ||
            !workerReady ||
            token.isCancellationRequested ||
            !isModelStillActive(model, language)
        ) {
            return Promise.resolve(emptyPullResult(method));
        }

        return new Promise<IntelliSenseMethodMap[M]["res"]>((resolve) => {
            pullQueue.push({
                kind: "pull",
                method,
                language,
                model,
                payload,
                token,
                resolve: resolve as (
                    value: IntelliSenseMethodMap["complete" | "hover" | "signatureHelp"]["res"],
                ) => void,
            });
            pumpQueue();
        });
    };

    // ----------------------------------------------------------------
    // Monaco Pull 型 Provider と Push 型編集リスナーを起動時に 1 回だけ登録
    // ----------------------------------------------------------------

    for (const language of intelliSenseLanguages) {
        const config = intelliSenseRegistry[language];

        if (config.capabilities.complete) {
            disposables.push(
                monacoApi.languages.registerCompletionItemProvider(language, {
                    triggerCharacters: [...config.completionTriggerCharacters],
                    provideCompletionItems: async (model, position, context, token) => {
                        const items = await enqueuePull(
                            "complete",
                            language,
                            model,
                            {
                                code: model.getValue(),
                                position: { lineNumber: position.lineNumber, column: position.column },
                                ...(context.triggerCharacter !== undefined
                                    ? { triggerCharacter: context.triggerCharacter }
                                    : {}),
                            },
                            token,
                        );
                        if (token.isCancellationRequested || !isModelStillActive(model, language)) {
                            return { suggestions: [] };
                        }
                        return {
                            suggestions: toMonacoCompletionItems(monacoApi, model, position, items),
                        };
                    },
                }),
            );
        }

        if (config.capabilities.hover) {
            disposables.push(
                monacoApi.languages.registerHoverProvider(language, {
                    provideHover: async (model, position, token) => {
                        const info = await enqueuePull(
                            "hover",
                            language,
                            model,
                            {
                                code: model.getValue(),
                                position: { lineNumber: position.lineNumber, column: position.column },
                            },
                            token,
                        );
                        if (!info || token.isCancellationRequested || !isModelStillActive(model, language)) {
                            return null;
                        }
                        return toMonacoHover(info);
                    },
                }),
            );
        }

        if (config.capabilities.signatureHelp) {
            disposables.push(
                monacoApi.languages.registerSignatureHelpProvider(language, {
                    signatureHelpTriggerCharacters: [...config.signatureHelpTriggerCharacters],
                    provideSignatureHelp: async (model, position, token, context) => {
                        const info = await enqueuePull(
                            "signatureHelp",
                            language,
                            model,
                            {
                                code: model.getValue(),
                                position: { lineNumber: position.lineNumber, column: position.column },
                                ...(context.triggerCharacter !== undefined
                                    ? { triggerCharacter: context.triggerCharacter }
                                    : {}),
                            },
                            token,
                        );
                        if (!info || token.isCancellationRequested || !isModelStillActive(model, language)) {
                            return null;
                        }
                        return toMonacoSignatureHelp(info);
                    },
                }),
            );
        }
    }

    disposables.push(
        editor.onDidChangeModelContent(() => {
            scheduleAnalyzeDebounced();
        }),
    );

    return {
        setLanguage(language) {
            if (disposed) return;

            if (language !== currentLanguage) {
                clearMarkersOnCurrentModel();
                teardownWorkerSession();
                sessionFailed = false;
                currentLanguage = language;

                if (isIntelliSenseLanguage(language)) {
                    startWorkerForLanguage(language);
                }
                return;
            }

            if (isIntelliSenseLanguage(language)) {
                // 同一言語のまま別ファイルへ切り替えた場合、Worker は再利用しつつ新モデルを再診断する
                clearDebounceTimer();
                pendingAnalyze = null;
                clearMarkersOnCurrentModel();
                if (!sessionFailed && workerReady) {
                    const model = editor.getModel();
                    if (model && !model.isDisposed()) {
                        scheduleAnalyzeImmediate(model, language);
                    }
                }
            }
        },
        getLanguage() {
            return currentLanguage;
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            clearMarkersOnCurrentModel();
            teardownWorkerSession();
            for (const disposable of disposables) {
                disposable.dispose();
            }
            disposables.length = 0;
        },
    };
}
