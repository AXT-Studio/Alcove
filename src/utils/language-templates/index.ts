// ================================================================================================
// テンプレートコード string 集約
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

import typescript_input from "./typescript/input.ts?raw";
import typescript_solve from "./typescript/solve.ts?raw";
import typescript_judge from "./typescript/judge.ts?raw";

const template: Partial<
    Record<
        SupportedLanguages,
        {
            Input?: string;
            Solve?: string;
            Judge?: string;
        }
    >
> = {
    typescript: {
        Input: typescript_input,
        Solve: typescript_solve,
        Judge: typescript_judge,
    },
};

export const getTemplate = (language: SupportedLanguages, kind: "Input" | "Solve" | "Judge"): string | undefined => {
    return template?.[language]?.[kind];
};
