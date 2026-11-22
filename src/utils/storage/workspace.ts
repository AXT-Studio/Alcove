import { storage } from "wxt/utils/storage";
import DEFAULT_SOLUTION_CODE from "../../assets/templates/sol.ts?raw";
import type { CodeFile, FileKind, ProblemWorkspace, RandomConfig } from "./types";

export { DEFAULT_SOLUTION_CODE };

export type DebouncedWorkspaceSaver = {
    save: (workspace: ProblemWorkspace) => void;
    flush: () => Promise<void>;
    cancel: () => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const isFileKind = (value: unknown): value is FileKind => value === "sol" || value === "gen" || value === "jdg";

const isCodeFile = (value: unknown): value is CodeFile =>
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.name === "string" &&
    isFileKind(value.kind) &&
    typeof value.code === "string" &&
    typeof value.updatedAt === "number" &&
    Number.isFinite(value.updatedAt);

const isCodeFileList = (value: unknown): value is CodeFile[] =>
    Array.isArray(value) && value.length > 0 && value.every(isCodeFile);

const hasUniqueIds = (files: readonly CodeFile[]): boolean =>
    new Set(files.map((file) => file.id)).size === files.length;

const isOptionalString = (value: unknown): boolean => value === undefined || typeof value === "string";

const isRandomConfig = (value: unknown): value is RandomConfig =>
    isRecord(value) &&
    typeof value.count === "number" &&
    Number.isInteger(value.count) &&
    value.count >= 1 &&
    isOptionalString(value.solId) &&
    isOptionalString(value.genId) &&
    isOptionalString(value.refId) &&
    isOptionalString(value.jdgId);

const isProblemWorkspace = (value: unknown): value is ProblemWorkspace => {
    if (!isRecord(value) || value.schemaVersion !== 1) return false;
    const files: unknown = value.files;
    if (!isCodeFileList(files) || !hasUniqueIds(files)) return false;
    const activeId = value.activeFileId;
    if (typeof activeId !== "string" || !files.some((file) => file.id === activeId)) return false;
    const submitId = value.submitFileId;
    const submit = typeof submitId === "string" ? files.find((file) => file.id === submitId) : undefined;
    if (submit === undefined || submit.kind !== "sol") return false;
    if (typeof value.customInput !== "string" || typeof value.customExpected !== "string") return false;
    if (value.randomConfig === undefined) return true;
    return isRandomConfig(value.randomConfig);
};

export const workspaceStorageKey = (siteId: string, problemId: string): `local:workspace:${string}` =>
    `local:workspace:${siteId}:${problemId}`;

export const createDefaultWorkspace = (): ProblemWorkspace => {
    const id = crypto.randomUUID();
    const file: CodeFile = {
        id,
        name: "main",
        kind: "sol",
        code: DEFAULT_SOLUTION_CODE,
        updatedAt: Date.now(),
    };
    return {
        schemaVersion: 1,
        files: [file],
        activeFileId: id,
        submitFileId: id,
        customInput: "",
        customExpected: "",
    };
};

export const loadWorkspace = async (siteId: string, problemId: string): Promise<ProblemWorkspace> => {
    const stored = await storage.getItem(workspaceStorageKey(siteId, problemId));
    if (!isProblemWorkspace(stored)) return createDefaultWorkspace();
    return stored;
};

export const saveWorkspace = async (siteId: string, problemId: string, workspace: ProblemWorkspace): Promise<void> => {
    await storage.setItem(workspaceStorageKey(siteId, problemId), workspace);
};

export const createDebouncedWorkspaceSaver = (
    siteId: string,
    problemId: string,
    delayMs = 500,
): DebouncedWorkspaceSaver => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: ProblemWorkspace | undefined;
    let chain: Promise<void> = Promise.resolve();

    const clearTimer = (): void => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
    };

    const commit = (workspace: ProblemWorkspace): Promise<void> => {
        const write = chain.then(() => saveWorkspace(siteId, problemId, workspace));
        chain = write.then(
            () => undefined,
            () => undefined,
        );
        return write;
    };

    return {
        save(workspace) {
            pending = workspace;
            clearTimer();
            timer = setTimeout(() => {
                timer = undefined;
                const next = pending;
                pending = undefined;
                if (next === undefined) return;
                void commit(next);
            }, delayMs);
        },
        async flush() {
            clearTimer();
            const next = pending;
            pending = undefined;
            if (next !== undefined) {
                await commit(next);
                return;
            }
            await chain;
        },
        cancel() {
            clearTimer();
            pending = undefined;
        },
    };
};
