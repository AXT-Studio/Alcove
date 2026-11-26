const supportedLanguages = ["plaintext", "brainfuck"] as const;

export type SupportedLanguages = (typeof supportedLanguages)[number];
