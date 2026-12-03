// ================================================================================================
// IntelliSense Adapter Workers: Protocol (birpc RPC 契約・Monaco 型直結)
// ================================================================================================

import type * as monaco from "monaco-editor";
import type { SupportedLanguages } from "../language-workers/protocol";

export const intelliSenseLanguages = ["python", "lua", "ruby"] as const satisfies SupportedLanguages[];

export type IntelliSenseLanguage = (typeof intelliSenseLanguages)[number];

export const isIntelliSenseLanguage = (language: SupportedLanguages): language is IntelliSenseLanguage => {
    return (intelliSenseLanguages as readonly string[]).includes(language);
};

/** Worker 側で monaco-editor ランタイムを import せずに使うための定数（Monaco の enum 型と一致を保証） */
export const MarkerSeverity = {
    Hint: 1,
    Info: 2,
    Warning: 4,
    Error: 8,
} as const satisfies Record<string, monaco.MarkerSeverity>;

export const CompletionItemKind = {
    Method: 0,
    Function: 1,
    Constructor: 2,
    Field: 3,
    Variable: 4,
    Class: 5,
    Struct: 6,
    Interface: 7,
    Module: 8,
    Property: 9,
    Constant: 14,
    Keyword: 17,
    Text: 18,
    Snippet: 28,
} as const satisfies Record<string, monaco.languages.CompletionItemKind>;

export const CompletionItemInsertTextRule = {
    None: 0,
    KeepWhitespace: 1,
    InsertAsSnippet: 4,
} as const satisfies Record<string, monaco.languages.CompletionItemInsertTextRule>;

/** range を省略可能にした CompletionItem（省略時は Manager がカーソル位置の単語範囲を補う） */
export type WorkerCompletionItem = Omit<monaco.languages.CompletionItem, "range"> & {
    range?: monaco.languages.CompletionItem["range"];
};

/** IntelliSense Adapter Worker から Manager へ公開する API */
export interface CallerAPI {
    ready(): void;
}

/** 各言語の IntelliSense Adapter Worker が公開する API */
export interface WorkerAPI {
    init(rootFolderPath: string): Promise<{ status: "ok" } | { status: "error"; message: string }>;
    diagnose(code: string): Promise<monaco.editor.IMarkerData[]>;
    complete(code: string, position: monaco.IPosition, triggerCharacter?: string): Promise<WorkerCompletionItem[]>;
    hover(code: string, position: monaco.IPosition): Promise<monaco.languages.Hover | null>;
    signatureHelp(
        code: string,
        position: monaco.IPosition,
        triggerCharacter?: string,
    ): Promise<monaco.languages.SignatureHelp | null>;
}
