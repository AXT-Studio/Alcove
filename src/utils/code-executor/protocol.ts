// ================================================================================================
// Code Executor: Protocols (Type def, et al.)
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

// ----------------------------------------------------------------
// コンテキスト間で飛ぶメッセージのdataにつく型
// ----------------------------------------------------------------

type MessageData<K extends string, P extends {}> = {
    execId: string;
    kind: K;
} & P;

export type MessagesCommonPayloadOutbound = {
    language: SupportedLanguages;
    code: string;
    stdin: string;
    timeLimit: number;
};

export type MessagesCommonPayloadReturn = (
    | { status: "ok"; stdout: string }
    | { status: "CE" | "RE" | "TLE"; message: string }
) & { time: number };

// ここまでテンプレ、ここから実際の型

export type RequestMessageData = MessageData<"request", MessagesCommonPayloadOutbound>;
export type RelayMessageData = MessageData<"relay", MessagesCommonPayloadOutbound>;
export type PrepareMessageData = MessageData<
    "prepare",
    {
        language: SupportedLanguages;
        code: string;
        wasmFolderPath: string;
    }
>;
export type ReadyMessageData = MessageData<"ready", { status: "ok" } | { status: "CE"; message: string }>;
export type ExecMessageData = MessageData<"exec", { stdin: string }>;
export type FinishedMessageData = MessageData<
    "finished",
    { status: "ok"; stdout: string } | { status: "RE"; message: string }
>;
export type ReturnMessageData = MessageData<"return", MessagesCommonPayloadReturn>;
export type ReportMessageData = MessageData<"report", MessagesCommonPayloadReturn>;

// ----------------------------------------------------------------
// Language Adapter Moduleの実行関係async functionに期待する型
// ----------------------------------------------------------------

export type LanguageAdapterInitSatisfies<Ctx> = (
    code: string,
    options: {
        wasmFolderPath: string;
    },
) => Promise<{ status: "ok"; ctx: Ctx } | { status: "CE"; message: string }>;

export type LanguageAdapterRunSatisfies<Ctx> = (
    ctx: Ctx,
    stdin: string,
) => Promise<
    | {
          status: "ok";
          stdout: string;
      }
    | {
          status: "RE";
          message: string;
      }
>;
