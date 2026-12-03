import { computed, signal } from "@preact/signals";
import { getTemplate } from "@/utils/language-templates";
import { isSupportedLanguage, type SupportedLanguages } from "@/utils/language-workers/protocol";
import { GlobalStorage, ProblemStorage } from "@/utils/storage/mod";
import { runRepetitionTest, runSingleTest, TEST_JDG_BUILTIN, TEST_REF_NONE } from "@/utils/test-runner/mod";
import type { WebsiteAdapterModule } from "@/utils/website-adapters/common/type";
import { verdictLabel, type Verdict } from "./labels";

export type Kind = "Input" | "Solve" | "Judge";
export type Tab = "sample" | "custom" | "manual";
export type RunLock = "sample" | "custom" | "manual" | null;
export type SampleState = Verdict | "running" | "idle";
export type ManualState = Verdict | "WJ" | "idle";
export type StepName = "gen" | "sol" | "ref" | "jdg";

export type CodeFile = {
    uuid: string;
    name: string;
    kind: Kind;
    code: string;
    language: SupportedLanguages;
};

type StoredFile = {
    name: string;
    kind: Kind;
    code: string;
    language: SupportedLanguages;
};

type CaseResult = Awaited<ReturnType<typeof runRepetitionTest>>["results"][number];

const SAMPLE_LIMIT = 2000;
export const DEFAULT_EDITOR_FONT_SIZE = /Mac|iPod|iPhone|iPad/i.test(navigator.platform) ? 12 : 14;

export const ready = signal(false);
export const bootError = signal("");
export const saveNote = signal("");
export const files = signal<CodeFile[]>([]);
export const currentEditId = signal("");
export const currentTab = signal<Tab>("sample");
export const submitTargetId = signal("");
export const defaultLanguage = signal<SupportedLanguages>("typescript");
export const editorFontSize = signal<number>(DEFAULT_EDITOR_FONT_SIZE);
export const editorWrapWord = signal<boolean>(false);
export const settingsNote = signal("");
export const manualInput = signal("");
export const manualExpected = signal("");
export const manualActual = signal("");
export const manualStatus = signal<ManualState>("idle");
export const manualDetail = signal("");
export const manualError = signal("");
export const manualJdgId = signal("builtin");
export const manualSolLimit = signal(SAMPLE_LIMIT);
export const sampleList = signal<{ name: string; input: string; output: string }[]>([]);
export const sampleStatus = signal<Record<string, SampleState>>({});
export const sampleError = signal("");
export const statusMessage = signal("");
export const customGenId = signal("");
export const customRefId = signal("none");
export const customSolId = signal("");
export const customJdgId = signal("builtin");
export const customCount = signal(1);
export const customLimits = signal<Record<StepName, number>>({ gen: 2000, sol: 2000, ref: 2000, jdg: 2000 });
export const customStatus = signal<Verdict | null>(null);
export const customProgress = signal<string | null>(null);
export const customTime = signal<number | null>(null);
export const customResults = signal<CaseResult[]>([]);
export const customNote = signal("");
export const runLock = signal<RunLock>(null);
export const pendingDeleteId = signal<string | null>(null);
export const submitNote = signal("");
export const submitting = signal(false);

export const solveFiles = computed(() => files.value.filter((file) => file.kind === "Solve"));
export const inputFiles = computed(() => files.value.filter((file) => file.kind === "Input"));
export const judgeFiles = computed(() => files.value.filter((file) => file.kind === "Judge"));
export const currentEditFile = computed(() => files.value.find((file) => file.uuid === currentEditId.value) ?? null);
export const editLanguage = computed(() => currentEditFile.value?.language ?? "typescript");
export const pendingDeleteFile = computed(
    () => files.value.find((file) => file.uuid === pendingDeleteId.value) ?? null,
);
export const canRunCustom = computed(() => {
    const gen = files.value.some((file) => file.uuid === customGenId.value && file.kind === "Input");
    const sol = files.value.some((file) => file.uuid === customSolId.value && file.kind === "Solve");
    const ref =
        customRefId.value === "none" ||
        files.value.some((file) => file.uuid === customRefId.value && file.kind === "Solve");
    const jdg =
        customJdgId.value === "builtin" ||
        files.value.some((file) => file.uuid === customJdgId.value && file.kind === "Judge");
    return gen && sol && ref && jdg;
});
export const hasWrongCase = computed(() => customResults.value.some((result) => result.status !== "AC"));

let problem: ProblemStorage | null = null;
let globals: GlobalStorage | null = null;
let website: WebsiteAdapterModule | null = null;
let workspaceGeneration = 0;
let detachPageListeners: (() => void) | null = null;
let filesTimer = 0;
let filesSaveToken = 0;
let manualTimer = 0;
let manualSaveToken = 0;
let customAbort: AbortController | null = null;

function resetProblemState(): void {
    ready.value = false;
    bootError.value = "";
    saveNote.value = "";
    files.value = [];
    currentEditId.value = "";
    currentTab.value = "sample";
    submitTargetId.value = "";
    manualInput.value = "";
    manualExpected.value = "";
    manualActual.value = "";
    manualStatus.value = "idle";
    manualDetail.value = "";
    manualError.value = "";
    manualJdgId.value = "builtin";
    manualSolLimit.value = SAMPLE_LIMIT;
    sampleList.value = [];
    sampleStatus.value = {};
    sampleError.value = "";
    statusMessage.value = "";
    customGenId.value = "";
    customRefId.value = "none";
    customSolId.value = "";
    customJdgId.value = "builtin";
    clearCustomResult();
    runLock.value = null;
    pendingDeleteId.value = null;
    submitNote.value = "";
    submitting.value = false;
}

export function disposeWorkspace(): void {
    flushPendingSaves();
    customAbort?.abort();
    customAbort = null;
    ++workspaceGeneration;
    detachPageListeners?.();
    detachPageListeners = null;
    problem = null;
    website = null;
    ready.value = false;
}

export function initWorkspace(adapter: WebsiteAdapterModule): Promise<boolean> {
    disposeWorkspace();
    const generation = ++workspaceGeneration;
    resetProblemState();
    return loadWorkspace(adapter, generation);
}

export function snapCount(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(100, Math.max(1, Math.round(value)));
}

export function snapLimit(value: number): number {
    if (!Number.isFinite(value)) return 2000;
    const snapped = Math.round(value / 500) * 500;
    return Math.min(10000, Math.max(500, snapped));
}

export function snapEditorFontSize(value: number): number {
    if (!Number.isFinite(value)) return DEFAULT_EDITOR_FONT_SIZE;
    return Math.min(100, Math.max(6, Math.round(value)));
}

let announceTimer = 0;

export function announce(message: string): void {
    window.clearTimeout(announceTimer);
    statusMessage.value = "";
    announceTimer = window.setTimeout(() => {
        statusMessage.value = message;
    }, 40);
}

function focusTestcase(): void {
    requestAnimationFrame(() => document.getElementById("axt-alcove-testcase")?.focus());
}

export function setTab(tab: Tab): void {
    currentTab.value = tab;
    void problem?.setItem("currentTab", tab);
}

export function setSubmitTarget(id: string): void {
    if (!files.value.some((file) => file.uuid === id && file.kind === "Solve")) return;
    submitTargetId.value = id;
    void problem?.setItem("currentSubmitTargetCode", id);
    if (runLock.value === null) sampleStatus.value = {};
}

export function selectFile(id: string): void {
    if (!files.value.some((file) => file.uuid === id) || id === currentEditId.value) return;
    flushSaveFiles();
    currentEditId.value = id;
    void problem?.setItem("currentEditCode", id);
}

export function renameFile(id: string, name: string): boolean {
    const next = name.trim();
    if (!next || !files.value.some((file) => file.uuid === id)) return false;
    files.value = files.value.map((file) => (file.uuid === id ? { ...file, name: next } : file));
    flushSaveFiles();
    return true;
}

export function addFile(input: { name: string; kind: Kind; language: SupportedLanguages }): string | null {
    const name = input.name.trim();
    if (!name || !isKind(input.kind) || !isSupportedLanguage(input.language)) return null;
    const file: CodeFile = {
        uuid: crypto.randomUUID(),
        name,
        kind: input.kind,
        language: input.language,
        code: getTemplate(input.language, input.kind) ?? "",
    };
    const hadGenerator = files.value.some((item) => item.uuid === customGenId.value && item.kind === "Input");
    files.value = [...files.value, file];
    if (file.kind === "Input" && !hadGenerator) customGenId.value = file.uuid;
    flushSaveFiles();
    selectFile(file.uuid);
    return file.uuid;
}

export function requestDelete(id: string): void {
    const file = files.value.find((item) => item.uuid === id);
    if (!file) return;
    if (file.kind === "Solve" && solveFiles.value.length <= 1) return;
    pendingDeleteId.value = id;
}

export function deleteFile(id: string): void {
    const file = files.value.find((item) => item.uuid === id);
    if (!file) return;
    if (file.kind === "Solve" && solveFiles.value.length <= 1) return;
    const remaining = files.value.filter((item) => item.uuid !== id);
    files.value = remaining;
    if (currentEditId.value === id) {
        const next = remaining.find((item) => item.kind === "Solve") ?? remaining[0];
        if (next) selectFile(next.uuid);
    }
    if (submitTargetId.value === id) {
        const next = remaining.find((item) => item.kind === "Solve");
        if (next) setSubmitTarget(next.uuid);
    }
    if (customGenId.value === id) customGenId.value = remaining.find((item) => item.kind === "Input")?.uuid ?? "";
    if (customRefId.value === id) customRefId.value = "none";
    if (customSolId.value === id) customSolId.value = submitTargetId.value;
    if (customJdgId.value === id) customJdgId.value = "builtin";
    if (manualJdgId.value === id) manualJdgId.value = "builtin";
    clearCustomResult();
    flushSaveFiles();
}

export function applyEditorChange(fileId: string, value: string): void {
    const current = files.value.find((file) => file.uuid === fileId);
    if (!current || current.code === value) return;
    files.value = files.value.map((file) => (file.uuid === fileId ? { ...file, code: value } : file));
    scheduleSaveFiles();
    if (runLock.value !== null) return;
    if (fileId === submitTargetId.value) sampleStatus.value = {};
    if (affectsCustom(fileId)) clearCustomResult();
}

export function setManualInput(value: string): void {
    manualInput.value = value;
    scheduleSaveManual();
}

export function setManualExpected(value: string): void {
    manualExpected.value = value;
    scheduleSaveManual();
}

export function openSampleInManual(name: string): void {
    const sample = sampleList.value.find((item) => item.name === name);
    if (!sample) return;
    manualInput.value = sample.input;
    manualExpected.value = sample.output;
    manualActual.value = "";
    manualStatus.value = "idle";
    manualDetail.value = "";
    manualError.value = "";
    setTab("manual");
    flushSaveManual();
    focusTestcase();
}

export function clearCustomResult(): void {
    customStatus.value = null;
    customProgress.value = null;
    customTime.value = null;
    customResults.value = [];
    customNote.value = "";
}

async function saveGlobalConfig(): Promise<void> {
    try {
        await globals?.setItem("config", {
            defaultLanguage: defaultLanguage.value,
            editorFontSize: editorFontSize.value,
            editorWrapWord: editorWrapWord.value,
        });
        settingsNote.value = "Saved.";
        announce("Saved.");
    } catch (error) {
        console.error(error);
        settingsNote.value = "Could not save.";
        announce("Could not save.");
    }
}

export async function setDefaultLanguage(language: SupportedLanguages): Promise<void> {
    if (!isSupportedLanguage(language)) return;
    defaultLanguage.value = language;
    await saveGlobalConfig();
}

export async function setEditorFontSize(size: number): Promise<void> {
    editorFontSize.value = snapEditorFontSize(size);
    await saveGlobalConfig();
}

export async function setEditorWrapWord(wrap: boolean): Promise<void> {
    editorWrapWord.value = wrap;
    await saveGlobalConfig();
}

export async function runSamples(names: string[]): Promise<void> {
    if (runLock.value !== null || names.length === 0) return;
    const sol = solveStep(submitTargetId.value, SAMPLE_LIMIT);
    if (!sol) {
        announce("Choose a Solve file.");
        return;
    }
    const judge = { ...TEST_JDG_BUILTIN, timeLimit: SAMPLE_LIMIT };
    runLock.value = "sample";
    const counts: Partial<Record<Verdict, number>> = {};
    try {
        for (const name of names) {
            const sample = sampleList.value.find((item) => item.name === name);
            if (!sample) continue;
            sampleStatus.value = { ...sampleStatus.value, [name]: "running" };
            try {
                const result = await runSingleTest(
                    plain(sample.input, SAMPLE_LIMIT),
                    sol,
                    plain(sample.output, SAMPLE_LIMIT),
                    judge,
                );
                sampleStatus.value = { ...sampleStatus.value, [name]: result.status };
                counts[result.status] = (counts[result.status] ?? 0) + 1;
            } catch (error) {
                console.error(error);
                sampleStatus.value = { ...sampleStatus.value, [name]: "RE" };
                counts.RE = (counts.RE ?? 0) + 1;
            }
        }
    } finally {
        runLock.value = null;
    }
    announce(sampleSummary(names, counts));
}

export async function runCustom(): Promise<void> {
    if (runLock.value === "custom") {
        customAbort?.abort();
        return;
    }
    if (runLock.value !== null || !canRunCustom.value) return;
    const count = snapCount(customCount.value);
    const limits = {
        gen: snapLimit(customLimits.value.gen),
        sol: snapLimit(customLimits.value.sol),
        ref: snapLimit(customLimits.value.ref),
        jdg: snapLimit(customLimits.value.jdg),
    };
    customCount.value = count;
    customLimits.value = limits;
    const gen = fileStep(customGenId.value, limits.gen);
    const sol = solveStep(customSolId.value, limits.sol);
    const ref =
        customRefId.value === "none"
            ? { ...TEST_REF_NONE, timeLimit: limits.ref }
            : solveStep(customRefId.value, limits.ref);
    const jdg =
        customJdgId.value === "builtin"
            ? { ...TEST_JDG_BUILTIN, timeLimit: limits.jdg }
            : fileStep(customJdgId.value, limits.jdg);
    if (!gen || !sol || !ref || !jdg) return;
    const controller = new AbortController();
    customAbort = controller;
    runLock.value = "custom";
    customStatus.value = null;
    customResults.value = [];
    customTime.value = null;
    customNote.value = "";
    customProgress.value = `0/${count}`;
    try {
        const outcome = await runRepetitionTest(gen, sol, ref, jdg, {
            maxCount: count,
            signal: controller.signal,
            onProgress: (completed, total) => {
                customProgress.value = `${completed}/${total}`;
            },
        });
        customResults.value = outcome.results;
        customStatus.value = outcome.overallStatus;
        customProgress.value = null;
        const last = outcome.results.at(-1);
        customTime.value = last ? totalTime(last.time) : null;
        customNote.value = "";
        announce(`${verdictLabel[outcome.overallStatus]}.`);
    } catch (error) {
        console.error(error);
        customStatus.value = "RE";
        customProgress.value = null;
        customNote.value = "Run failed.";
        announce("Run failed.");
    } finally {
        customAbort = null;
        runLock.value = null;
    }
}

export async function runManual(): Promise<void> {
    if (runLock.value !== null) return;
    const solLimit = snapLimit(manualSolLimit.value);
    manualSolLimit.value = solLimit;
    const sol = solveStep(submitTargetId.value, solLimit);
    if (!sol) {
        manualStatus.value = "RE";
        manualDetail.value = "";
        manualError.value = "Choose a Solve file.";
        manualActual.value = "";
        announce("Choose a Solve file.");
        return;
    }
    const jdg =
        manualJdgId.value === "builtin"
            ? { ...TEST_JDG_BUILTIN, timeLimit: SAMPLE_LIMIT }
            : fileStep(manualJdgId.value, SAMPLE_LIMIT);
    if (!jdg) {
        manualStatus.value = "RE";
        manualDetail.value = "";
        manualError.value = "Choose a Judge file.";
        manualActual.value = "";
        announce("Choose a Judge file.");
        return;
    }
    runLock.value = "manual";
    manualStatus.value = "WJ";
    manualDetail.value = "";
    manualError.value = "";
    manualActual.value = "";
    try {
        const result = await runSingleTest(
            plain(manualInput.value, SAMPLE_LIMIT),
            sol,
            plain(manualExpected.value, SAMPLE_LIMIT),
            jdg,
        );
        manualStatus.value = result.status;
        manualDetail.value = result.detail;
        manualActual.value = result.stdout.sol ?? "";
        const message = "message" in result ? result.message : "";
        manualError.value = message;
        const ms = Math.round(totalTime(result.time));
        announce(
            message
                ? `${verdictLabel[result.status]}, ${ms} ms. ${message}`
                : `${verdictLabel[result.status]}, ${ms} ms.`,
        );
    } catch (error) {
        console.error(error);
        manualStatus.value = "RE";
        manualDetail.value = "";
        manualError.value = "Run failed.";
        announce("Run failed.");
    } finally {
        runLock.value = null;
    }
}

export function copyWrongCase(): void {
    const failed = customResults.value.find((result) => result.status !== "AC");
    if (!failed) return;
    manualInput.value = failed.stdout.gen ?? "";
    manualExpected.value = failed.stdout.ref ?? "";
    manualActual.value = failed.stdout.sol ?? "";
    manualStatus.value = failed.status;
    manualDetail.value = failed.detail;
    manualError.value = "message" in failed ? failed.message : "";
    manualJdgId.value = customJdgId.value;
    setTab("manual");
    flushSaveManual();
    announce(`${verdictLabel[failed.status]}. Copied to Manual.`);
    focusTestcase();
}

export async function submitCode(): Promise<void> {
    if (!website || submitting.value) return;
    const file = files.value.find((item) => item.uuid === submitTargetId.value && item.kind === "Solve");
    if (!file) {
        submitNote.value = "Submit failed.";
        announce("Submit failed.");
        return;
    }
    submitting.value = true;
    submitNote.value = "";
    try {
        const ok = await website.tryPrepareSubmit(file.code, file.language, document);
        const note = ok ? "Placed in the submit form." : "Submit failed.";
        submitNote.value = note;
        announce(note);
    } catch (error) {
        console.error(error);
        submitNote.value = "Submit failed.";
        announce("Submit failed.");
    } finally {
        submitting.value = false;
    }
}

async function loadWorkspace(adapter: WebsiteAdapterModule, generation: number): Promise<boolean> {
    const stale = () => generation !== workspaceGeneration;
    try {
        website = adapter;
        globals = new GlobalStorage();
        const storedConfig = await globals.upsertItem("config", {
            defaultLanguage: "typescript",
            editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
            editorWrapWord: false,
        });
        if (stale()) return false;
        const language =
            storedConfig && isSupportedLanguage(storedConfig.defaultLanguage)
                ? storedConfig.defaultLanguage
                : "typescript";
        const fontSize =
            storedConfig &&
            typeof storedConfig.editorFontSize === "number" &&
            Number.isFinite(storedConfig.editorFontSize)
                ? snapEditorFontSize(storedConfig.editorFontSize)
                : DEFAULT_EDITOR_FONT_SIZE;
        const wrapWord =
            storedConfig && typeof storedConfig.editorWrapWord === "boolean" ? storedConfig.editorWrapWord : false;
        if (
            !storedConfig ||
            storedConfig.defaultLanguage !== language ||
            storedConfig.editorFontSize !== fontSize ||
            storedConfig.editorWrapWord !== wrapWord
        ) {
            await globals.setItem("config", {
                defaultLanguage: language,
                editorFontSize: fontSize,
                editorWrapWord: wrapWord,
            });
            if (stale()) return false;
        }
        defaultLanguage.value = language;
        editorFontSize.value = fontSize;
        editorWrapWord.value = wrapWord;

        const store = new ProblemStorage(adapter.siteId, adapter.getProblemId(location.href));
        problem = store;
        let nextFiles = parseFiles(await store.getItem("userCodes"));
        if (stale()) return false;
        if (!nextFiles.some((file) => file.kind === "Solve")) {
            nextFiles = [
                ...nextFiles,
                {
                    uuid: crypto.randomUUID(),
                    name: "Main",
                    kind: "Solve",
                    language,
                    code: getTemplate(language, "Solve") ?? "",
                },
            ];
            await store.setItem("userCodes", serialize(nextFiles));
            if (stale()) return false;
        }
        files.value = nextFiles;

        const solves = nextFiles.filter((file) => file.kind === "Solve");
        const main = solves.find((file) => file.name === "Main") ?? solves[0];
        if (!main) throw new Error("Solve file missing");

        const storedEdit = await store.getItem("currentEditCode");
        if (stale()) return false;
        const edit = keepId(storedEdit, nextFiles) ?? main.uuid;
        if (edit !== storedEdit) await store.setItem("currentEditCode", edit);
        if (stale()) return false;
        currentEditId.value = edit;

        const storedSubmit = await store.getItem("currentSubmitTargetCode");
        if (stale()) return false;
        const submit = keepSolveId(storedSubmit, solves) ?? main.uuid;
        if (submit !== storedSubmit) await store.setItem("currentSubmitTargetCode", submit);
        if (stale()) return false;
        submitTargetId.value = submit;

        const storedTab = await store.getItem("currentTab");
        if (stale()) return false;
        const tab: Tab =
            storedTab === "custom" || storedTab === "manual" || storedTab === "sample" ? storedTab : "sample";
        if (tab !== storedTab) await store.setItem("currentTab", tab);
        if (stale()) return false;
        currentTab.value = tab;

        const manual = await store.getItem("manualTestcase");
        if (stale()) return false;
        manualInput.value = manual && typeof manual.input === "string" ? manual.input : "";
        manualExpected.value = manual && typeof manual.expected === "string" ? manual.expected : "";

        customGenId.value = nextFiles.find((file) => file.kind === "Input")?.uuid ?? "";
        customRefId.value = "none";
        customSolId.value = submit;
        customJdgId.value = "builtin";
        manualJdgId.value = "builtin";

        try {
            const samples = await adapter.getSamples(document);
            if (stale()) return false;
            sampleList.value = [...samples.entries()].map(([name, sample]) => ({
                name,
                input: sample.input,
                output: sample.output,
            }));
        } catch (error) {
            if (stale()) return false;
            console.error(error);
            sampleList.value = [];
            sampleError.value = "Could not read samples.";
        }

        const onVisibilityChange = () => {
            if (document.visibilityState === "hidden") flushPendingSaves();
        };
        document.addEventListener("visibilitychange", onVisibilityChange);
        window.addEventListener("pagehide", flushPendingSaves);
        detachPageListeners = () => {
            document.removeEventListener("visibilitychange", onVisibilityChange);
            window.removeEventListener("pagehide", flushPendingSaves);
        };
        return true;
    } catch (error) {
        if (stale()) return false;
        console.error(error);
        bootError.value = "Could not open this problem.";
        return false;
    }
}

function flushPendingSaves(): void {
    flushSaveFiles();
    flushSaveManual();
}

function scheduleSaveFiles(): void {
    const token = ++filesSaveToken;
    window.clearTimeout(filesTimer);
    filesTimer = window.setTimeout(() => {
        if (token !== filesSaveToken) return;
        void writeFiles();
    }, 400);
}

function flushSaveFiles(): void {
    ++filesSaveToken;
    window.clearTimeout(filesTimer);
    void writeFiles();
}

async function writeFiles(): Promise<void> {
    if (!problem) return;
    try {
        await problem.setItem("userCodes", serialize(files.value));
        if (saveNote.value) saveNote.value = "";
    } catch (error) {
        console.error(error);
        noteSaveFailure();
    }
}

function noteSaveFailure(): void {
    if (saveNote.value === "Could not save.") return;
    saveNote.value = "Could not save.";
    announce("Could not save.");
}

function scheduleSaveManual(): void {
    const token = ++manualSaveToken;
    window.clearTimeout(manualTimer);
    manualTimer = window.setTimeout(() => {
        if (token !== manualSaveToken) return;
        void writeManual();
    }, 400);
}

function flushSaveManual(): void {
    ++manualSaveToken;
    window.clearTimeout(manualTimer);
    void writeManual();
}

async function writeManual(): Promise<void> {
    if (!problem) return;
    try {
        await problem.setItem("manualTestcase", { input: manualInput.value, expected: manualExpected.value });
    } catch (error) {
        console.error(error);
        noteSaveFailure();
    }
}

function sampleSummary(names: string[], counts: Partial<Record<Verdict, number>>): string {
    const order = ["AC", "WA", "CE", "RE", "TLE"] as const;
    const only = names.length === 1 ? names[0] : undefined;
    if (only) {
        const status = order.find((item) => counts[item]);
        return status ? `Sample ${only}: ${verdictLabel[status]}.` : "No samples ran.";
    }
    const parts = order
        .filter((status) => counts[status])
        .map((status) => `${counts[status]} ${verdictLabel[status].toLowerCase()}`);
    return parts.length > 0 ? `Samples finished. ${parts.join(", ")}.` : "No samples ran.";
}

function plain(code: string, timeLimit: number) {
    return { code, language: "plaintext" as const, timeLimit };
}

function fileStep(id: string, timeLimit: number) {
    const file = files.value.find((item) => item.uuid === id);
    if (!file) return null;
    return { code: file.code, language: file.language, timeLimit };
}

function solveStep(id: string, timeLimit: number) {
    const file = files.value.find((item) => item.uuid === id && item.kind === "Solve");
    if (!file) return null;
    return { code: file.code, language: file.language, timeLimit };
}

function affectsCustom(fileId: string): boolean {
    return (
        fileId === customGenId.value ||
        fileId === customSolId.value ||
        fileId === customRefId.value ||
        fileId === customJdgId.value
    );
}

function totalTime(time: { gen: number; sol: number; ref: number; jdg: number }): number {
    return [time.gen, time.sol, time.ref, time.jdg]
        .filter((part) => Number.isFinite(part))
        .reduce((sum, part) => sum + part, 0);
}

export function isKind(value: unknown): value is Kind {
    return value === "Input" || value === "Solve" || value === "Judge";
}

function keepId(id: string | undefined, list: CodeFile[]): string | undefined {
    if (!id) return undefined;
    return list.some((file) => file.uuid === id) ? id : undefined;
}

function keepSolveId(id: string | undefined, list: CodeFile[]): string | undefined {
    if (!id) return undefined;
    return list.some((file) => file.uuid === id && file.kind === "Solve") ? id : undefined;
}

function parseFiles(value: unknown): CodeFile[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    const parsed: CodeFile[] = [];
    for (const entry of value) {
        if (!Array.isArray(entry)) continue;
        const uuid = entry[0];
        const data = entry[1];
        if (typeof uuid !== "string" || seen.has(uuid) || !isStoredFile(data) || !data.name.trim()) continue;
        seen.add(uuid);
        parsed.push({ uuid, name: data.name, kind: data.kind, code: data.code, language: data.language });
    }
    return parsed;
}

function isStoredFile(value: unknown): value is StoredFile {
    if (typeof value !== "object" || value === null) return false;
    if (!("name" in value) || typeof value.name !== "string") return false;
    if (!("kind" in value) || !isKind(value.kind)) return false;
    if (!("code" in value) || typeof value.code !== "string") return false;
    if (!("language" in value) || !isSupportedLanguage(value.language)) return false;
    return true;
}

function serialize(list: CodeFile[]): [string, StoredFile][] {
    return list.map((file) => [
        file.uuid,
        { name: file.name, kind: file.kind, code: file.code, language: file.language },
    ]);
}
