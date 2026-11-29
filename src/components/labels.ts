import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export const languageLabel: Record<SupportedLanguages, string> = {
    plaintext: "Plaintext",
    brainfuck: "Brainfuck",
    javascript: "JavaScript",
    typescript: "TypeScript",
    python: "Python",
    lua: "Lua",
    ruby: "Ruby",
};

export const verdictLabel = {
    AC: "Accepted",
    WA: "Wrong answer",
    CE: "Compile error",
    RE: "Runtime error",
    TLE: "Time limit exceeded",
    WJ: "Running",
} as const;

export type Verdict = keyof typeof verdictLabel;
