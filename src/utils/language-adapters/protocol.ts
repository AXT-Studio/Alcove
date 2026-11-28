export const supportedLanguages = ["plaintext", "brainfuck", "javascript", "typescript"] as const;

export type SupportedLanguages = (typeof supportedLanguages)[number];
