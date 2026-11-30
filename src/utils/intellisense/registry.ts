// ================================================================================================
// IntelliSense: 対応言語・トリガー文字・機能フラグの軽量メタ定義
//
// Main Thread の Manager が Adapter 本体を静的 import せずに済むよう分離している。
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export const intelliSenseLanguages = ["lua", "python", "ruby"] as const;

export type IntelliSenseLanguage = (typeof intelliSenseLanguages)[number];

export type IntelliSenseCapabilities = {
    analyze: boolean;
    complete: boolean;
    hover: boolean;
    signatureHelp: boolean;
};

export type IntelliSenseLanguageConfig = {
    language: IntelliSenseLanguage;
    completionTriggerCharacters: readonly string[];
    signatureHelpTriggerCharacters: readonly string[];
    capabilities: IntelliSenseCapabilities;
};

export const intelliSenseRegistry: Readonly<Record<IntelliSenseLanguage, IntelliSenseLanguageConfig>> = {
    lua: {
        language: "lua",
        completionTriggerCharacters: [".", ":"],
        signatureHelpTriggerCharacters: ["(", ","],
        capabilities: {
            analyze: true,
            complete: true,
            hover: true,
            signatureHelp: true,
        },
    },
    python: {
        language: "python",
        completionTriggerCharacters: ["."],
        signatureHelpTriggerCharacters: ["(", ","],
        capabilities: {
            analyze: true,
            complete: true,
            hover: true,
            signatureHelp: true,
        },
    },
    ruby: {
        language: "ruby",
        completionTriggerCharacters: [".", ":"],
        signatureHelpTriggerCharacters: ["(", ","],
        capabilities: {
            analyze: true,
            complete: true,
            hover: true,
            signatureHelp: true,
        },
    },
};

export const isIntelliSenseLanguage = (language: SupportedLanguages): language is IntelliSenseLanguage => {
    return (intelliSenseLanguages as readonly string[]).includes(language);
};
