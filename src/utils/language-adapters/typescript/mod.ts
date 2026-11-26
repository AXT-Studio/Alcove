// ================================================================================================
// Landuage Adapter Module: TypeScript
// ================================================================================================

import type { LanguageAdapterInitSatisfies, LanguageAdapterRunSatisfies } from "@/utils/code-executor/protocol";
import * as javascript from "@/utils/language-adapters/javascript/mod";
import { tsc } from "@tsrs/wasm";
import env_d_ts from "./env.d.ts?raw";

// init()からrun()にわたす実行コンテキスト (使い捨て)
export type Ctx = javascript.Ctx;

const tsconfig = {
    compilerOptions: {
        target: "esnext",
        lib: ["esnext"],
        module: "esnext",
        moduleResolution: "bundler",
        strict: true,
        noEmitOnError: true,
        outDir: "/out",
    },
    include: ["/main.ts", "/env.d.ts"],
};

// 実行コンテキストの生成
export const init: LanguageAdapterInitSatisfies<Ctx> = async (code, { rootFolderPath }) => {
    const tscResult = await tsc(["-p", "/tsconfig.json"], {
        cwd: "/",
        files: {
            "/main.ts": code,
            "/tsconfig.json": JSON.stringify(tsconfig),
            "/env.d.ts": env_d_ts,
        },
        diagnostics: "text", // TODO: たぶんここJSONで取ってエラー処理で適切な構築をするとリッチなエラー表示ができる あとでやれ
        url: `${rootFolderPath}/wasm/tsrs.wasm`,
    });
    // exitCodeが非0ならトランスパイルでなにかしらエラーは起きていて、それを報告
    if (tscResult.exitCode !== 0) {
        // const diagnostics: string[] = tscResult.diagnostics?.map((diagnostic) => diagnostic.text) ?? [];
        const diagnostics: string = tscResult.stdout;
        return {
            status: "CE",
            message: diagnostics,
        };
    }
    // そうでなければJSになったコードは存在して、それを取得してあとはJSのLanguage Adapterに委任
    const jsCode = tscResult.files?.["/out/main.js"];
    if (jsCode == null) {
        return {
            status: "CE",
            message: "jsCode not found",
        };
    }
    return await javascript.init(jsCode, { rootFolderPath });
};

// 実行
export const run: LanguageAdapterRunSatisfies<Ctx> = javascript.run;

// テンプレートコード生成: Input
export const getInputTemplate = (_siteId: string, _problemId: string, _url: string): string => ``;

// テンプレートコード生成: Solve
export const getSolveTemplate = (_siteId: string, _problemId: string, _url: string): string => ``;

// テンプレートコード生成: Input
export const getJudgeTemplate = (_siteId: string, _problemId: string, _url: string): string => `AC`;
