import type * as monaco from "monaco-editor";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

const CLASS_DECLARATION_PATTERN = /^\s*class\s+[^\s{]+.*\{/;
const FUNCTION_DECLARATION_PATTERN = /^\s*function\s+(?!Main(?![\w$]))[^\s(<]+(?:<[^>]*>)?\s*\(/;

export const autoFoldRules: Record<SupportedLanguages, RegExp[]> = {
    typescript: [CLASS_DECLARATION_PATTERN, FUNCTION_DECLARATION_PATTERN],
    javascript: [CLASS_DECLARATION_PATTERN, FUNCTION_DECLARATION_PATTERN],
    python: [],
    lua: [],
    ruby: [],
    brainfuck: [],
    plaintext: [],
};

const REGION_START_PATTERN = /^\s*\/\/\s*#?region\b/;
const REGION_END_PATTERN = /^\s*\/\/\s*#?endregion\b/;

/** Monaco の computeIndentLevel と同様にインデント幅を返す。空白行は -1。 */
function computeIndentLevel(line: string, tabSize: number): number {
    let indent = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line.charCodeAt(i);
        if (ch === 32 /* space */) {
            indent++;
        } else if (ch === 9 /* tab */) {
            indent = indent - (indent % tabSize) + tabSize;
        } else {
            return indent;
        }
    }
    return -1;
}

/**
 * 指定行が折りたたみ範囲の開始行になり得るかを判定する。
 * 1行だけの要素で親ブロックが誤って畳まれるのを防ぐため、折りたたみ可能な開始行のみ true を返す。
 */
function isFoldableStartLine(
    model: monaco.editor.ITextModel,
    lineNumber: number,
    language: SupportedLanguages,
    tabSize: number,
): boolean {
    const lineCount = model.getLineCount();
    if (lineNumber >= lineCount) return false;

    const lineContent = model.getLineContent(lineNumber);
    if ((language === "typescript" || language === "javascript") && REGION_START_PATTERN.test(lineContent)) {
        for (let nextLine = lineNumber + 1; nextLine <= lineCount; nextLine++) {
            if (REGION_END_PATTERN.test(model.getLineContent(nextLine))) return true;
        }
        return false;
    }

    const currentIndent = computeIndentLevel(lineContent, tabSize);
    if (currentIndent === -1) return false;

    for (let nextLine = lineNumber + 1; nextLine <= lineCount; nextLine++) {
        const nextIndent = computeIndentLevel(model.getLineContent(nextLine), tabSize);
        if (nextIndent === -1) continue;
        return nextIndent > currentIndent;
    }
    return false;
}

/**
 * ルールに一致し、かつ折りたたみ開始行として有効な行番号（editor.fold 用の 0-based）を返す。
 */
export function findAutoFoldLines(
    model: monaco.editor.ITextModel,
    language: SupportedLanguages,
    rules: Record<SupportedLanguages, RegExp[]> = autoFoldRules,
): number[] {
    const targetPatterns = rules[language];
    if (targetPatterns.length === 0) return [];

    const lineCount = model.getLineCount();
    const tabSize = model.getOptions().tabSize;
    const matchedLines: number[] = [];

    for (let lineNumber = 1; lineNumber <= lineCount; lineNumber++) {
        const lineContent = model.getLineContent(lineNumber);
        const matched = targetPatterns.some((pattern) => {
            if (pattern.global || pattern.sticky) pattern.lastIndex = 0;
            return pattern.test(lineContent);
        });
        if (!matched) continue;
        if (isFoldableStartLine(model, lineNumber, language, tabSize)) {
            matchedLines.push(lineNumber - 1);
        }
    }

    return matchedLines;
}
