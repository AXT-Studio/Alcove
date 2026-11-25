// ================================================================================================
// Landuage Adapter Module: Plaintext
// ================================================================================================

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
export const run: LanguageAdapterRunSatisfies<Ctx> = async (ctx, _stdin) => {
    return {
        status: "ok",
        stdout: ctx,
    };
};

// テンプレートコード生成: Input
export const getInputTemplate = (_siteId: string, _problemId: string, _url: string): string => ``;

// テンプレートコード生成: Solve
export const getSolveTemplate = (_siteId: string, _problemId: string, _url: string): string => ``;

// テンプレートコード生成: Input
export const getJudgeTemplate = (_siteId: string, _problemId: string, _url: string): string => `AC`;
