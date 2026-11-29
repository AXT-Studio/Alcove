import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export const languageLabel: Record<SupportedLanguages, string> = {
    typescript: "TypeScript",
    javascript: "JavaScript",
    python: "Python",
    lua: "Lua",
    ruby: "Ruby",
    plaintext: "Plaintext",
    brainfuck: "Brainfuck",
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
