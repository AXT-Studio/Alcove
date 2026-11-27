// ================================================================================================
// Landuage Adapter Module: Brainfuck
// ================================================================================================

import { interpretBrainfuck } from "./interpreter";
import type { LanguageAdapterInitSatisfies, LanguageAdapterRunSatisfies } from "@/utils/code-executor/protocol";

// init()からrun()にわたす実行コンテキスト (使い捨て)
export type Ctx = string;

// 実行コンテキストの生成
export const init: LanguageAdapterInitSatisfies<Ctx> = async (code) => {
    return {
        status: "ok",
        ctx: code,
    };
};

// 実行
export const run: LanguageAdapterRunSatisfies<Ctx> = async (ctx, stdin) => {
    const result = interpretBrainfuck(ctx, stdin);
    return result;
};
