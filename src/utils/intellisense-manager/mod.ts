// ================================================================================================
// IntelliSense Manager (Worker 1本管理・デバウンス・Monaco Provider 接続)
// ================================================================================================

import { createBirpc, type BirpcReturn } from "birpc";
import type * as Monaco from "monaco-editor";
import {
    intelliSenseLanguages,
    isIntelliSenseLanguage,
    type CallerAPI,
    type IntelliSenseLanguage,
    type WorkerAPI,
} from "../intellisense-workers/protocol";
import type { SupportedLanguages } from "../language-workers/protocol";

const MARKER_OWNER = "alcove-intellisense";

const COMPLETION_TRIGGERS: Record<IntelliSenseLanguage, string[]> = {
    python: ["."],
    lua: [".", ":"],
    ruby: [".", ":"],
};

const SIGNATURE_HELP_TRIGGERS = ["(", ","];

const createIntelliSenseWorker = (language: IntelliSenseLanguage): Worker => {
    // 言語ごとに静的に列挙する (Vite が Worker チャンクを解決できるようにするため)
    switch (language) {
        case "python":
            return new Worker(new URL("../intellisense-workers/python/worker.ts", import.meta.url), {
                type: "module",
            });
        case "lua":
            return new Worker(new URL("../intellisense-workers/lua/worker.ts", import.meta.url), {
                type: "module",
            });
        case "ruby":
            return new Worker(new URL("../intellisense-workers/ruby/worker.ts", import.meta.url), {
                type: "module",
            });
    }
};

export type IntelliSenseManagerOptions = {
    rootFolderPath: string;
    /** テスト用 Worker ファクトリ（省略時は標準の Web Worker を生成する） */
    createWorker?: (language: IntelliSenseLanguage) => Worker;
    analyzeDebounceMs?: number;
};

export type IntelliSenseManager = {
    setLanguage(language: SupportedLanguages): void;
    getLanguage(): SupportedLanguages;
    dispose(): void;
};

type WorkerSession = {
    language: IntelliSenseLanguage;
    rpc: BirpcReturn<WorkerAPI, CallerAPI>;
    initPromise: Promise<boolean>;
    disposed: boolean;
};

export function createIntelliSenseManager(
    monacoApi: typeof Monaco,
    editor: Monaco.editor.IStandaloneCodeEditor,
    options: IntelliSenseManagerOptions,
): IntelliSenseManager {
    const debounceMs = options.analyzeDebounceMs ?? 350;
    const workerFactory = options.createWorker ?? createIntelliSenseWorker;

    let currentLanguage: SupportedLanguages = "plaintext";
    let activeSession: WorkerSession | null = null;
    let diagnoseTimer: ReturnType<typeof setTimeout> | null = null;
    let managerDisposed = false;

    const clearDiagnoseTimer = (): void => {
        if (diagnoseTimer !== null) {
            clearTimeout(diagnoseTimer);
            diagnoseTimer = null;
        }
    };

    const clearCurrentMarkers = (): void => {
        const model = editor.getModel();
        if (model && !model.isDisposed()) {
            monacoApi.editor.setModelMarkers(model, MARKER_OWNER, []);
        }
    };

    const closeActiveSession = (): void => {
        clearDiagnoseTimer();
        clearCurrentMarkers();
        if (activeSession) {
            activeSession.disposed = true;
            activeSession.rpc.$close();
            activeSession = null;
        }
    };

    const runDiagnose = async (session: WorkerSession): Promise<void> => {
        if (managerDisposed || session.disposed || activeSession !== session) return;
        const ok = await session.initPromise;
        if (!ok || managerDisposed || session.disposed || activeSession !== session) return;

        const model = editor.getModel();
        if (!model || model.isDisposed() || model.getLanguageId() !== session.language) return;

        const versionId = model.getVersionId();
        const code = model.getValue();
        try {
            const markers = await session.rpc.diagnose(code);
            if (managerDisposed || session.disposed || activeSession !== session) return;
            if (editor.getModel() !== model || model.isDisposed() || model.getVersionId() !== versionId) return;
            monacoApi.editor.setModelMarkers(model, MARKER_OWNER, markers);
        } catch {
            // 診断失敗時は黙ってスキップし、通常エディタの動作を妨げない
        }
    };

    const scheduleDiagnose = (): void => {
        clearDiagnoseTimer();
        const session = activeSession;
        if (!session || managerDisposed) return;
        diagnoseTimer = setTimeout(() => {
            diagnoseTimer = null;
            void runDiagnose(session);
        }, debounceMs);
    };

    const startSession = (language: IntelliSenseLanguage): WorkerSession => {
        const worker = workerFactory(language);
        const { promise: readyPromise, resolve: readyResolve } = Promise.withResolvers<void>();

        const rpc = createBirpc<WorkerAPI, CallerAPI>(
            { ready: readyResolve },
            {
                post: (data) => worker.postMessage(data),
                on: (fn) => {
                    worker.addEventListener("message", (event) => fn(event.data));
                },
                off: () => {
                    worker.terminate();
                },
            },
        );

        const session: WorkerSession = {
            language,
            rpc,
            initPromise: Promise.resolve(false),
            disposed: false,
        };

        session.initPromise = (async () => {
            try {
                await readyPromise;
                if (session.disposed || managerDisposed) return false;
                const res = await rpc.init(options.rootFolderPath);
                return res.status === "ok";
            } catch {
                return false;
            }
        })();

        return session;
    };

    const getReadySession = async (
        language: IntelliSenseLanguage,
        token: Monaco.CancellationToken,
    ): Promise<WorkerSession | null> => {
        const session = activeSession;
        if (managerDisposed || !session || session.disposed || session.language !== language) return null;
        if (token.isCancellationRequested) return null;
        const ok = await session.initPromise;
        if (!ok || managerDisposed || session.disposed || activeSession !== session || token.isCancellationRequested) {
            return null;
        }
        return session;
    };

    const disposables: Monaco.IDisposable[] = [];

    for (const language of intelliSenseLanguages) {
        disposables.push(
            monacoApi.languages.registerCompletionItemProvider(language, {
                triggerCharacters: COMPLETION_TRIGGERS[language],
                provideCompletionItems: async (model, position, context, token) => {
                    const session = await getReadySession(language, token);
                    if (!session || editor.getModel() !== model || model.isDisposed()) {
                        return { suggestions: [] };
                    }
                    try {
                        const items = await session.rpc.complete(model.getValue(), position, context.triggerCharacter);
                        if (token.isCancellationRequested || session.disposed || model.isDisposed()) {
                            return { suggestions: [] };
                        }
                        const word = model.getWordUntilPosition(position);
                        const defaultRange: Monaco.IRange = {
                            startLineNumber: position.lineNumber,
                            startColumn: word.startColumn,
                            endLineNumber: position.lineNumber,
                            endColumn: word.endColumn,
                        };
                        return {
                            suggestions: items.map((item) => ({
                                ...item,
                                range: item.range ?? defaultRange,
                            })),
                        };
                    } catch {
                        return { suggestions: [] };
                    }
                },
            }),
        );

        disposables.push(
            monacoApi.languages.registerHoverProvider(language, {
                provideHover: async (model, position, token) => {
                    const session = await getReadySession(language, token);
                    if (!session || editor.getModel() !== model || model.isDisposed()) return null;
                    try {
                        const hover = await session.rpc.hover(model.getValue(), position);
                        if (token.isCancellationRequested || session.disposed) return null;
                        return hover;
                    } catch {
                        return null;
                    }
                },
            }),
        );

        disposables.push(
            monacoApi.languages.registerSignatureHelpProvider(language, {
                signatureHelpTriggerCharacters: SIGNATURE_HELP_TRIGGERS,
                provideSignatureHelp: async (model, position, token, context) => {
                    const session = await getReadySession(language, token);
                    if (!session || editor.getModel() !== model || model.isDisposed()) return null;
                    try {
                        const sig = await session.rpc.signatureHelp(
                            model.getValue(),
                            position,
                            context.triggerCharacter,
                        );
                        if (!sig || token.isCancellationRequested || session.disposed) return null;
                        return { value: sig, dispose: () => {} };
                    } catch {
                        return null;
                    }
                },
            }),
        );
    }

    disposables.push(
        editor.onDidChangeModelContent(() => {
            if (!isIntelliSenseLanguage(currentLanguage)) return;
            scheduleDiagnose();
        }),
    );

    return {
        setLanguage(language) {
            if (managerDisposed) return;

            if (language === currentLanguage && isIntelliSenseLanguage(language) && activeSession) {
                clearDiagnoseTimer();
                void runDiagnose(activeSession);
                return;
            }

            closeActiveSession();
            currentLanguage = language;

            if (!isIntelliSenseLanguage(language)) return;

            const session = startSession(language);
            activeSession = session;
            void runDiagnose(session);
        },

        getLanguage() {
            return currentLanguage;
        },

        dispose() {
            if (managerDisposed) return;
            managerDisposed = true;
            closeActiveSession();
            for (const d of disposables) {
                d.dispose();
            }
            disposables.length = 0;
        },
    };
}
