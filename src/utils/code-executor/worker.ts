// ================================================================================================
// Code Executor: Background Script
// ================================================================================================

import type {
    PrepareMessageData,
    ReadyMessageData,
    ExecMessageData,
    FinishedMessageData,
    LanguageAdapterRunSatisfies,
} from "@/utils/code-executor/protocol";
import type { SupportedLanguages } from "../language-adapters/protocol";

import * as plaintext from "@/utils/language-adapters/plaintext/mod";
import * as brainfuck from "@/utils/language-adapters/brainfuck/mod";
import * as javascript from "@/utils/language-adapters/javascript/mod";
import * as typescript from "@/utils/language-adapters/typescript/mod";
import * as python from "@/utils/language-adapters/python/mod";
import * as lua from "@/utils/language-adapters/lua/mod";
import * as ruby from "@/utils/language-adapters/ruby/mod";

// ----------------------------------------------------------------
// Language Adapters Moduleの選択
// ----------------------------------------------------------------

/** 実行言語のCtxが入るが、実行されるまでどのCtxが入るかわからないのでunknown */
let ctx: unknown = null;

/** 実行言語のrunが入るが、実行されるまでどのrunが入るかわからないのでunknown */
let run: LanguageAdapterRunSatisfies<unknown> | null = null;

/** 使用言語を選択 */
const getModule = (language: SupportedLanguages) => {
    switch (language) {
        case "typescript":
            return typescript;
        case "javascript":
            return javascript;
        case "python":
            return python;
        case "lua":
            return lua;
        case "ruby":
            return ruby;
        case "brainfuck":
            return brainfuck;
        default:
            return plaintext;
    }
};

// ----------------------------------------------------------------
// 1. prepare -> ready
// ----------------------------------------------------------------

const prepareListener = async (data: PrepareMessageData): Promise<ReadyMessageData> => {
    const { execId, language, code } = data;
    const module = getModule(language);
    const initResult = await module.init(code, {
        rootFolderPath: data.rootFolderPath,
    });
    if (initResult.status === "ok") {
        ctx = initResult.ctx;
        run = module.run as LanguageAdapterRunSatisfies<unknown>;
        return {
            execId,
            kind: "ready",
            status: "ok",
        };
    } else {
        return {
            execId,
            kind: "ready",
            status: "CE",
            message: initResult.message,
        };
    }
};

// ----------------------------------------------------------------
// 2. exec -> finished
// ----------------------------------------------------------------

const execListener = async (data: ExecMessageData): Promise<FinishedMessageData> => {
    const { execId, stdin } = data;
    if (run == null || ctx == null) {
        return { execId, kind: "finished", status: "RE", message: "[System] Runner Initialization failed." };
    }
    const runResult = await run(ctx, stdin);
    if (runResult.status === "ok") {
        return { execId, kind: "finished", status: "ok", stdout: runResult.stdout };
    } else {
        return { execId, kind: "finished", status: "RE", message: runResult.message };
    }
};

// ----------------------------------------------------------------
// 登録
// ----------------------------------------------------------------

self.addEventListener("message", async (event: Event) => {
    const data: { kind?: string } = event instanceof MessageEvent ? event.data : undefined;
    if (data?.kind === "prepare") {
        self.postMessage(await prepareListener(data as PrepareMessageData));
    }
    if (data?.kind === "exec") {
        self.postMessage(await execListener(data as ExecMessageData));
    }
});
