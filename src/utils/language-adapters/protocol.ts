export const supportedLanguages = ["plaintext", "brainfuck", "javascript"] as const;

export type SupportedLanguages = (typeof supportedLanguages)[number];
