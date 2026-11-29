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
