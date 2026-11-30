// ================================================================================================
// IntelliSense: Protocols (共通データ型・Worker RPC 型・Adapter 用 *Satisfies 型)
//
// 座標系規約:
//   プロトコルおよび Adapter 境界における TextPosition / TextRange は、
//   すべて Monaco Editor 準拠の 1-based line / 1-based UTF-16 column に統一する。
//   各言語エンジンの 0-based 表現やコードポイント列との変換は Adapter 内部で行う。
// ================================================================================================

import type { IntelliSenseLanguage } from "./registry";

// ----------------------------------------------------------------
// 共通データ型
// ----------------------------------------------------------------

/** 1-based lineNumber / 1-based UTF-16 column */
export type TextPosition = {
    lineNumber: number;
    column: number;
};

/** 1-based lineNumber / 1-based UTF-16 column（end は exclusive） */
export type TextRange = {
    start: TextPosition;
    end: TextPosition;
};

export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

export type Diagnostic = {
    severity: DiagnosticSeverity;
    message: string;
    range: TextRange;
    source?: string;
    code?: string;
};

export type CompletionItemKind =
    | "function"
    | "method"
    | "variable"
    | "field"
    | "class"
    | "module"
    | "keyword"
    | "constant"
    | "property"
    | "snippet"
    | "text";

export type CompletionItem = {
    label: string;
    kind: CompletionItemKind;
    insertText?: string;
    insertTextAsSnippet?: boolean;
    detail?: string;
    documentation?: string;
    sortText?: string;
    /** 省略時は Manager 側が model.getWordUntilPosition(position) で補完する */
    replaceRange?: TextRange;
};

export type HoverInfo = {
    contents: string;
    range?: TextRange;
};

export type SignatureHelpInfo = {
    signatures: Array<{
        label: string;
        documentation?: string;
        parameters: Array<{
            label: string;
            documentation?: string;
        }>;
    }>;
    activeSignature: number;
    activeParameter: number;
};

// ----------------------------------------------------------------
// RPC メソッド定義
// ----------------------------------------------------------------

export type IntelliSenseMethodMap = {
    analyze: {
        req: { code: string };
        res: Diagnostic[];
    };
    complete: {
        req: { code: string; position: TextPosition; triggerCharacter?: string };
        res: CompletionItem[];
    };
    hover: {
        req: { code: string; position: TextPosition };
        res: HoverInfo | null;
    };
    signatureHelp: {
        req: { code: string; position: TextPosition; triggerCharacter?: string };
        res: SignatureHelpInfo | null;
    };
};

export type IntelliSenseMethod = keyof IntelliSenseMethodMap;

// ----------------------------------------------------------------
// Worker メッセージ型
// ----------------------------------------------------------------

export type IntelliSenseInitMessage = {
    kind: "init";
    language: IntelliSenseLanguage;
    rootFolderPath: string;
};

export type IntelliSenseRequestMessage<M extends IntelliSenseMethod = IntelliSenseMethod> = {
    kind: "request";
    reqId: number;
    method: M;
    payload: IntelliSenseMethodMap[M]["req"];
};

export type IntelliSenseWorkerInboundMessage = IntelliSenseInitMessage | IntelliSenseRequestMessage;

export type IntelliSenseReadyMessage =
    | { kind: "ready"; status: "ok" }
    | { kind: "ready"; status: "error"; message: string };

export type IntelliSenseResponseMessage<M extends IntelliSenseMethod = IntelliSenseMethod> =
    | {
          kind: "response";
          reqId: number;
          status: "ok";
          result: IntelliSenseMethodMap[M]["res"];
      }
    | {
          kind: "response";
          reqId: number;
          status: "error";
          message: string;
      };

export type IntelliSenseWorkerOutboundMessage = IntelliSenseReadyMessage | IntelliSenseResponseMessage;

// ----------------------------------------------------------------
// IntelliSense Adapter Module に期待する型
// ----------------------------------------------------------------

export type IntelliSenseAdapterInitSatisfies<Ctx> = (options: {
    rootFolderPath: string;
}) => Promise<{ status: "ok"; ctx: Ctx } | { status: "error"; message: string }>;

export type IntelliSenseAdapterAnalyzeSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["analyze"]["req"],
) => Promise<IntelliSenseMethodMap["analyze"]["res"]>;

export type IntelliSenseAdapterCompleteSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["complete"]["req"],
) => Promise<IntelliSenseMethodMap["complete"]["res"]>;

export type IntelliSenseAdapterHoverSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["hover"]["req"],
) => Promise<IntelliSenseMethodMap["hover"]["res"]>;

export type IntelliSenseAdapterSignatureHelpSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["signatureHelp"]["req"],
) => Promise<IntelliSenseMethodMap["signatureHelp"]["res"]>;

export type IntelliSenseAdapterModule<Ctx = unknown> = {
    init: IntelliSenseAdapterInitSatisfies<Ctx>;
    analyze?: IntelliSenseAdapterAnalyzeSatisfies<Ctx>;
    complete?: IntelliSenseAdapterCompleteSatisfies<Ctx>;
    hover?: IntelliSenseAdapterHoverSatisfies<Ctx>;
    signatureHelp?: IntelliSenseAdapterSignatureHelpSatisfies<Ctx>;
};
