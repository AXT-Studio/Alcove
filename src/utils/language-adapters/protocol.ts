export const supportedLanguages = [
    "plaintext",
    "brainfuck",
    "javascript",
    "typescript",
    "python",
    "lua",
    "ruby",
] as const;

export type SupportedLanguages = (typeof supportedLanguages)[number];

export const isSupportedLanguage = (value: unknown): value is SupportedLanguages => {
    return typeof value === "string" && (supportedLanguages as readonly string[]).includes(value);
};
