export const supportedLanguages = [
    "typescript",
    "javascript",
    "python",
    "lua",
    "ruby",
    "plaintext",
    "brainfuck",
] as const;

export type SupportedLanguages = (typeof supportedLanguages)[number];

export const isSupportedLanguage = (value: unknown): value is SupportedLanguages => {
    return typeof value === "string" && (supportedLanguages as readonly string[]).includes(value);
};

/** Language Adapter Workerに公開されるAPI */
export interface CallerAPI {
    ready(): void;
}
/** Language Adapter Workerが公開するAPI */
export interface WorkerAPI {
    prepare(code: string, rootFolderPath: string): Promise<{ status: "ok" } | { status: "CE"; message: string }>;
    exec(stdin: string): Promise<{ status: "ok"; stdout: string } | { status: "RE"; message: string }>;
}
