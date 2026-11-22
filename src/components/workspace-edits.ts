import GEN_TEMPLATE from "../assets/templates/gen.ts?raw";
import JDG_TEMPLATE from "../assets/templates/jdg.ts?raw";
import SOL_TEMPLATE from "../assets/templates/sol.ts?raw";
import type { CodeFile, FileKind, ProblemWorkspace, RandomConfig } from "../utils/storage/types";

const TEMPLATE: Record<FileKind, string> = {
    sol: SOL_TEMPLATE,
    gen: GEN_TEMPLATE,
    jdg: JDG_TEMPLATE,
};

const BASE_NAME: Record<FileKind, string> = {
    sol: "sol",
    gen: "generator",
    jdg: "judge",
};

export const kindLabel = (kind: FileKind): "Sol" | "Gen" | "Jdg" => {
    if (kind === "sol") return "Sol";
    if (kind === "gen") return "Gen";
    return "Jdg";
};

export const fileById = (workspace: ProblemWorkspace, id: string): CodeFile | undefined =>
    workspace.files.find((file) => file.id === id);

export const filesOfKind = (workspace: ProblemWorkspace, kind: FileKind): CodeFile[] =>
    workspace.files.filter((file) => file.kind === kind);

export const canDeleteFile = (workspace: ProblemWorkspace, id: string): boolean => {
    const file = fileById(workspace, id);
    if (file === undefined) return false;
    if (file.kind !== "sol") return true;
    return filesOfKind(workspace, "sol").length > 1;
};

const uniqueName = (workspace: ProblemWorkspace, kind: FileKind): string => {
    const names = new Set(workspace.files.map((file) => file.name));
    const base = BASE_NAME[kind];
    if (!names.has(base)) return base;
    let index = 2;
    while (names.has(`${base}-${index}`)) index += 1;
    return `${base}-${index}`;
};

const clearConfigId = (config: RandomConfig | undefined, id: string): RandomConfig | undefined => {
    if (config === undefined) return undefined;
    const next: RandomConfig = { ...config };
    if (next.solId === id) delete next.solId;
    if (next.genId === id) delete next.genId;
    if (next.refId === id) delete next.refId;
    if (next.jdgId === id) delete next.jdgId;
    return next;
};

export const addFile = (workspace: ProblemWorkspace, kind: FileKind, now = Date.now()): ProblemWorkspace => {
    const file: CodeFile = {
        id: crypto.randomUUID(),
        name: uniqueName(workspace, kind),
        kind,
        code: TEMPLATE[kind],
        updatedAt: now,
    };
    return {
        ...workspace,
        files: [...workspace.files, file],
        activeFileId: file.id,
    };
};

export const renameFile = (workspace: ProblemWorkspace, id: string, name: string): ProblemWorkspace | null => {
    const trimmed = name.trim();
    if (trimmed.length === 0 || fileById(workspace, id) === undefined) return null;
    return {
        ...workspace,
        files: workspace.files.map((file) => (file.id === id ? { ...file, name: trimmed } : file)),
    };
};

export const deleteFile = (workspace: ProblemWorkspace, id: string): ProblemWorkspace | null => {
    if (!canDeleteFile(workspace, id)) return null;
    const files = workspace.files.filter((file) => file.id !== id);
    const submitFileId = files.some((file) => file.id === workspace.submitFileId)
        ? workspace.submitFileId
        : (files.find((file) => file.kind === "sol")?.id ?? workspace.submitFileId);
    let activeFileId = workspace.activeFileId;
    if (!files.some((file) => file.id === activeFileId)) {
        activeFileId = files.some((file) => file.id === submitFileId) ? submitFileId : (files[0]?.id ?? activeFileId);
    }
    return {
        ...workspace,
        files,
        activeFileId,
        submitFileId,
        randomConfig: clearConfigId(workspace.randomConfig, id),
    };
};

export const setFileCode = (
    workspace: ProblemWorkspace,
    id: string,
    code: string,
    now = Date.now(),
): ProblemWorkspace => ({
    ...workspace,
    files: workspace.files.map((file) => (file.id === id ? { ...file, code, updatedAt: now } : file)),
});

export const setActiveFile = (workspace: ProblemWorkspace, id: string): ProblemWorkspace =>
    fileById(workspace, id) === undefined ? workspace : { ...workspace, activeFileId: id };

export const setSubmitFile = (workspace: ProblemWorkspace, id: string): ProblemWorkspace => {
    const file = fileById(workspace, id);
    if (file === undefined || file.kind !== "sol") return workspace;
    return { ...workspace, submitFileId: id };
};

const idOfKind = (files: readonly CodeFile[], id: string | undefined, kind: FileKind): string | undefined => {
    if (id === undefined) return undefined;
    return files.find((file) => file.id === id && file.kind === kind)?.id;
};

export const effectiveRandomConfig = (workspace: ProblemWorkspace): RandomConfig => {
    const stored = workspace.randomConfig;
    const count = stored !== undefined && Number.isInteger(stored.count) && stored.count >= 1 ? stored.count : 1;
    return {
        count,
        solId: idOfKind(workspace.files, stored?.solId, "sol") ?? workspace.submitFileId,
        genId: idOfKind(workspace.files, stored?.genId, "gen") ?? filesOfKind(workspace, "gen")[0]?.id,
        refId: idOfKind(workspace.files, stored?.refId, "sol"),
        jdgId: idOfKind(workspace.files, stored?.jdgId, "jdg"),
    };
};

export const patchRandomConfig = (workspace: ProblemWorkspace, patch: Partial<RandomConfig>): ProblemWorkspace => {
    const next: RandomConfig = { ...effectiveRandomConfig(workspace), ...patch };
    if ("solId" in patch && patch.solId === undefined) delete next.solId;
    if ("genId" in patch && patch.genId === undefined) delete next.genId;
    if ("refId" in patch && patch.refId === undefined) delete next.refId;
    if ("jdgId" in patch && patch.jdgId === undefined) delete next.jdgId;
    return { ...workspace, randomConfig: next };
};
