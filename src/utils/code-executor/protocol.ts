// ================================================================================================
// Code Executor: Protocols (Type def, et al.)
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-workers/protocol";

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
export type ReturnMessageData = MessageData<"return", MessagesCommonPayloadReturn>;
export type ReportMessageData = MessageData<"report", MessagesCommonPayloadReturn>;
