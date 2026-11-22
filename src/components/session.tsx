import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { signal, type Signal } from "@preact/signals";
import type { SampleCase, WebsiteAdapter } from "../utils/website-adapters";
import { buildSubmissionCode } from "../utils/submission/build-submission";
import { saveSettings } from "../utils/storage/settings";
import { createDebouncedWorkspaceSaver, type DebouncedWorkspaceSaver } from "../utils/storage/workspace";
import type { FileKind, GlobalSettings, ProblemWorkspace, RandomConfig } from "../utils/storage/types";
import { runSingleTestCase, runTestBatch, type TestCaseResult, type Verdict } from "../utils/test-runner/runner";
import { customParams, manualParams, sampleParams, SOLVE_FUNCTION } from "./run-plans";
import {
    addFile,
    deleteFile,
    fileById,
    patchRandomConfig,
    renameFile,
    setActiveFile,
    setFileCode,
    setSubmitFile,
} from "./workspace-edits";

export type PanelTab = "sample" | "custom" | "manual";

export type SampleRunState = {
    running: boolean;
    result?: TestCaseResult;
};

export type ManualRunState = {
    running: boolean;
    judged: boolean;
    verdict?: Verdict;
    time?: number;
    actual: string;
    errorMessage?: string;
};

export type CustomRunState = {
    running: boolean;
    completed: number;
    total: number;
    verdict?: Verdict;
    time?: number;
    failure?: TestCaseResult;
    message: string;
};

export type SubmitState = {
    busy: boolean;
    error: string;
};

export type CaseLoad = {
    input: string;
    expected: string;
    actual: string;
    errorMessage?: string;
    verdict?: Verdict;
    time?: number;
    switchTab: boolean;
};

export type Session = {
    adapter: WebsiteAdapter;
    samples: readonly SampleCase[];
    workspace: Signal<ProblemWorkspace>;
    settings: Signal<GlobalSettings>;
    tab: Signal<PanelTab>;
    sampleRuns: Signal<Record<string, SampleRunState>>;
    sampleBatch: Signal<boolean>;
    sampleMessage: Signal<string>;
    manualRun: Signal<ManualRunState>;
    customRun: Signal<CustomRunState>;
    submitState: Signal<SubmitState>;
    saveError: Signal<string>;
    setCode: (id: string, code: string) => void;
    selectFile: (id: string) => void;
    renameFile: (id: string, name: string) => boolean;
    deleteFile: (id: string) => void;
    addFile: (kind: FileKind) => void;
    setSubmitFile: (id: string) => void;
    setCustomField: (field: "customInput" | "customExpected", value: string) => void;
    setRandom: (patch: Partial<RandomConfig>) => void;
    patchSettings: (partial: Partial<GlobalSettings>) => void;
    loadCase: (detail: CaseLoad) => void;
    runSample: (label: string) => void;
    runAllSamples: () => void;
    runCustom: () => void;
    stopCustom: () => void;
    runManual: () => void;
    submit: () => void;
    dispose: () => Promise<void>;
};

type SessionSource = {
    adapter: WebsiteAdapter;
    problemId: string;
    workspace: ProblemWorkspace;
    settings: GlobalSettings;
    samples: readonly SampleCase[];
};

const emptyManual = (): ManualRunState => ({ running: false, judged: false, actual: "" });

const emptyCustom = (): CustomRunState => ({ running: false, completed: 0, total: 0, message: "" });

const inspectable = (verdict: Verdict): boolean => verdict === "WA" || verdict === "RE" || verdict === "TLE";

const errorText = (error: unknown, fallback: string): string => (error instanceof Error ? error.message : fallback);

export const createSession = (source: SessionSource): Session => {
    const workspace = signal(source.workspace);
    const settings = signal(source.settings);
    const tab = signal<PanelTab>("sample");
    const sampleRuns = signal<Record<string, SampleRunState>>({});
    const sampleBatch = signal(false);
    const sampleMessage = signal("");
    const manualRun = signal<ManualRunState>(emptyManual());
    const customRun = signal<CustomRunState>(emptyCustom());
    const submitState = signal<SubmitState>({ busy: false, error: "" });
    const saveError = signal("");
    const saver: DebouncedWorkspaceSaver = createDebouncedWorkspaceSaver(source.adapter.siteId, source.problemId);
    const sampleToken = new Map<string, number>();
    let manualToken = 0;
    let customAbort: AbortController | undefined;
    let disposed = false;
    let settingsGeneration = 0;

    const commit = (next: ProblemWorkspace): void => {
        workspace.value = next;
        saver.save(next);
    };

    const loadCase = (detail: CaseLoad): void => {
        commit({ ...workspace.value, customInput: detail.input, customExpected: detail.expected });
        manualRun.value = {
            running: false,
            judged: detail.expected.length > 0,
            verdict: detail.verdict,
            time: detail.time,
            actual: detail.actual,
            errorMessage: detail.errorMessage,
        };
        if (detail.switchTab) tab.value = "manual";
    };

    const runSampleCase = async (
        label: string,
        switchOnFailure: boolean,
        captured: { current: boolean },
    ): Promise<void> => {
        const sample = source.samples.find((item) => item.label === label);
        if (sample === undefined) return;
        const token = (sampleToken.get(label) ?? 0) + 1;
        sampleToken.set(label, token);
        const previous = sampleRuns.value[label]?.result;
        sampleRuns.value = { ...sampleRuns.value, [label]: { running: true, result: previous } };
        const params = sampleParams(workspace.value, settings.value, sample.input, sample.expected);
        if (params === null) {
            if (sampleToken.get(label) === token) {
                sampleRuns.value = { ...sampleRuns.value, [label]: { running: false, result: previous } };
                sampleMessage.value = "提出する Sol がありません。";
            }
            return;
        }
        sampleMessage.value = "";
        let result: TestCaseResult;
        try {
            result = await runSingleTestCase(params);
        } catch (error) {
            result = {
                verdict: "RE",
                input: sample.input,
                expected: sample.expected,
                time: -1,
                errorMessage: errorText(error, "実行に失敗しました。"),
            };
        }
        if (disposed || sampleToken.get(label) !== token) return;
        sampleRuns.value = { ...sampleRuns.value, [label]: { running: false, result } };
        if (!inspectable(result.verdict) || (captured.current && !switchOnFailure)) return;
        loadCase({
            input: result.input,
            expected: result.expected ?? sample.expected,
            actual: result.actual ?? "",
            errorMessage: result.errorMessage,
            verdict: result.verdict,
            time: result.time,
            switchTab: switchOnFailure,
        });
        captured.current = true;
    };

    const session: Session = {
        adapter: source.adapter,
        samples: source.samples,
        workspace,
        settings,
        tab,
        sampleRuns,
        sampleBatch,
        sampleMessage,
        manualRun,
        customRun,
        submitState,
        saveError,
        setCode(id, code) {
            const current = workspace.value;
            const file = fileById(current, id);
            if (file === undefined || file.code === code) return;
            commit(setFileCode(current, id, code));
        },
        selectFile(id) {
            commit(setActiveFile(workspace.value, id));
        },
        renameFile(id, name) {
            const next = renameFile(workspace.value, id, name);
            if (next === null) return false;
            commit(next);
            return true;
        },
        deleteFile(id) {
            const next = deleteFile(workspace.value, id);
            if (next !== null) commit(next);
        },
        addFile(kind) {
            commit(addFile(workspace.value, kind));
        },
        setSubmitFile(id) {
            commit(setSubmitFile(workspace.value, id));
        },
        setCustomField(field, value) {
            const current = workspace.value;
            if (current[field] === value) return;
            commit({ ...current, [field]: value });
            manualRun.value = { ...manualRun.value, verdict: undefined, time: undefined, errorMessage: undefined };
        },
        setRandom(patch) {
            commit(patchRandomConfig(workspace.value, patch));
        },
        patchSettings(partial) {
            const previous = settings.value;
            const next: GlobalSettings = { ...previous, ...partial, schemaVersion: 1 };
            if (!Number.isFinite(next.defaultTimeLimit) || next.defaultTimeLimit <= 0) return;
            if (!Number.isFinite(next.defaultFloatTolerance) || next.defaultFloatTolerance < 0) return;
            const generation = ++settingsGeneration;
            settings.value = next;
            void saveSettings(next).catch((error: unknown) => {
                if (generation !== settingsGeneration) return;
                settings.value = previous;
                saveError.value = errorText(error, "設定を保存できませんでした。");
            });
        },
        loadCase,
        runSample(label) {
            if (sampleBatch.value) return;
            void runSampleCase(label, true, { current: false });
        },
        runAllSamples() {
            if (sampleBatch.value) return;
            sampleBatch.value = true;
            const captured = { current: false };
            void (async () => {
                try {
                    for (const sample of source.samples) {
                        if (disposed) return;
                        await runSampleCase(sample.label, false, captured);
                    }
                } finally {
                    sampleBatch.value = false;
                }
            })();
        },
        runCustom() {
            const plan = customParams(workspace.value, settings.value);
            if (!plan.ok) {
                customRun.value = {
                    ...customRun.value,
                    running: false,
                    failure: undefined,
                    message: plan.errorMessage,
                };
                return;
            }
            customAbort?.abort();
            const controller = new AbortController();
            customAbort = controller;
            customRun.value = { running: true, completed: 0, total: plan.count, message: "" };
            void (async () => {
                const batch = await runTestBatch(plan.params, {
                    count: plan.count,
                    signal: controller.signal,
                    onProgress: (completed, total, last) => {
                        if (customAbort !== controller) return;
                        customRun.value = {
                            running: true,
                            completed,
                            total,
                            verdict: last.verdict,
                            time: last.time,
                            message: "",
                        };
                    },
                });
                if (disposed || customAbort !== controller) return;
                const last = batch.results.at(-1);
                if (batch.outcome === "failed") {
                    customRun.value = {
                        running: false,
                        completed: batch.results.length,
                        total: plan.count,
                        verdict: batch.failure.verdict,
                        time: batch.failure.time,
                        failure: batch.failure,
                        message: "",
                    };
                    return;
                }
                customRun.value = {
                    running: false,
                    completed: batch.results.length,
                    total: plan.count,
                    verdict: batch.outcome === "passed" ? "AC" : last?.verdict,
                    time: last?.time,
                    message: "",
                };
            })();
        },
        stopCustom() {
            customAbort?.abort();
        },
        runManual() {
            const token = ++manualToken;
            const current = workspace.value;
            const plan = manualParams(current, settings.value, current.customInput, current.customExpected);
            if (plan === null) {
                manualRun.value = { ...emptyManual(), errorMessage: "提出する Sol がありません。" };
                return;
            }
            manualRun.value = { running: true, judged: plan.judged, actual: manualRun.value.actual };
            void (async () => {
                let result: TestCaseResult;
                try {
                    result = await runSingleTestCase(plan.params);
                } catch (error) {
                    result = {
                        verdict: "RE",
                        input: current.customInput,
                        time: -1,
                        errorMessage: errorText(error, "実行に失敗しました。"),
                    };
                }
                if (disposed || token !== manualToken) return;
                manualRun.value = {
                    running: false,
                    judged: plan.judged,
                    verdict: result.verdict,
                    time: result.time,
                    actual: result.actual ?? "",
                    errorMessage: result.errorMessage,
                };
            })();
        },
        submit() {
            if (submitState.value.busy) return;
            submitState.value = { busy: true, error: "" };
            const file = fileById(workspace.value, workspace.value.submitFileId);
            if (file === undefined || file.kind !== "sol") {
                submitState.value = { busy: false, error: "提出する Sol がありません。" };
                return;
            }
            void (async () => {
                try {
                    const code = buildSubmissionCode(file.code, SOLVE_FUNCTION);
                    const result = await source.adapter.submit(document, code);
                    if (disposed) return;
                    submitState.value = { busy: false, error: result.ok ? "" : result.errorMessage };
                } catch (error) {
                    if (disposed) return;
                    submitState.value = { busy: false, error: errorText(error, "提出に失敗しました。") };
                }
            })();
        },
        async dispose() {
            disposed = true;
            customAbort?.abort();
            try {
                await saver.flush();
            } catch (error) {
                saveError.value = errorText(error, "ワークスペースを保存できませんでした。");
            }
        },
    };

    return session;
};

const SessionContext = createContext<Session | null>(null);

export const SessionProvider = ({ session, children }: { session: Session; children: ComponentChildren }) => (
    <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
);

export const useSession = (): Session => {
    const session = useContext(SessionContext);
    if (session === null) throw new Error("Session がありません。");
    return session;
};
