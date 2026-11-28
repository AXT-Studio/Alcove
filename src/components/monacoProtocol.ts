import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export type MonacoHostMessage =
    | {
          type: "alcove:monaco:open";
          fileId: string;
          value: string;
          language: SupportedLanguages;
      }
    | {
          type: "alcove:monaco:options";
          fontSize: number;
          wordWrap: boolean;
      };

export type MonacoFrameMessage =
    | { type: "alcove:monaco:ready" }
    | { type: "alcove:monaco:pointerdown" }
    | { type: "alcove:monaco:change"; fileId: string; value: string };

export function isMonacoFrameMessage(value: unknown): value is MonacoFrameMessage {
    if (typeof value !== "object" || value === null || !("type" in value)) return false;
    if (value.type === "alcove:monaco:ready" || value.type === "alcove:monaco:pointerdown") return true;
    if (value.type !== "alcove:monaco:change") return false;
    return "fileId" in value && typeof value.fileId === "string" && "value" in value && typeof value.value === "string";
}

export function isMonacoHostMessage(value: unknown): value is MonacoHostMessage {
    if (typeof value !== "object" || value === null || !("type" in value)) return false;
    if (value.type === "alcove:monaco:options") {
        return (
            "fontSize" in value &&
            typeof value.fontSize === "number" &&
            Number.isFinite(value.fontSize) &&
            "wordWrap" in value &&
            typeof value.wordWrap === "boolean"
        );
    }
    if (value.type !== "alcove:monaco:open") return false;
    return (
        "fileId" in value &&
        typeof value.fileId === "string" &&
        "value" in value &&
        typeof value.value === "string" &&
        "language" in value &&
        (value.language === "plaintext" ||
            value.language === "brainfuck" ||
            value.language === "javascript" ||
            value.language === "typescript")
    );
}
