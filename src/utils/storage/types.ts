export type FileKind = "sol" | "gen" | "jdg";

export type CodeFile = {
    id: string;
    name: string;
    kind: FileKind;
    code: string;
    updatedAt: number;
};

export type RandomConfig = {
    solId?: string;
    genId?: string;
    refId?: string;
    jdgId?: string;
    count: number;
};

export type ProblemWorkspace = {
    schemaVersion: 1;
    files: CodeFile[];
    activeFileId: string;
    submitFileId: string;
    customInput: string;
    customExpected: string;
    randomConfig?: RandomConfig;
};

export type JudgeMode = "token" | "exact";

export type GlobalSettings = {
    schemaVersion: 1;
    isStrict: boolean;
    defaultTimeLimit: number;
    defaultJudgeMode: JudgeMode;
    defaultFloatTolerance: number;
};
