// ================================================================================================
// Diagnostics Formatting Utilities for TypeScript Compile Errors
// ================================================================================================

import type { Diagnostic } from "@tsrs/wasm";
import { formatCodeFrame, formatCodeFrameLine, splitLines } from "../javascript/format-error";

const categoryLabel = (category: Diagnostic["category"]): string => {
    switch (category) {
        case 0:
            return "warning";
        case 1:
            return "error";
        case 2:
            return "suggestion";
        default:
            return "message";
    }
};

const displayFileName = (fileName: string): string => fileName.replace(/^\/+/, "");

const indentLines = (text: string, indent: string): string =>
    splitLines(text)
        .map((line) => `${indent}${line}`)
        .join("\n");

const buildCodeFrameForDiagnostic = (diag: Diagnostic, sources: Record<string, string>): string | null => {
    if (!diag.startPosition) return null;

    const startLine1Based = diag.startPosition.line + 1;
    const startColUtf16 = diag.startPosition.character;
    const source = diag.fileName ? sources[diag.fileName] : undefined;

    if (source != null) {
        const lines = splitLines(source);
        const rawLine = lines[diag.startPosition.line];
        if (rawLine == null) return null;

        let endColUtf16 = startColUtf16;
        if (diag.endPosition) {
            if (diag.endPosition.line === diag.startPosition.line) {
                endColUtf16 = diag.endPosition.character;
            } else if (diag.endPosition.line > diag.startPosition.line) {
                endColUtf16 = rawLine.length;
            }
        }
        return formatCodeFrame(source, startLine1Based, startColUtf16, endColUtf16);
    }

    const fallbackLine = diag.sourceLines?.find((entry) => entry.line === diag.startPosition!.line);
    if (!fallbackLine) return null;

    const rawLine = fallbackLine.text.replace(/\r?\n$/, "");
    let endColUtf16 = startColUtf16;
    if (diag.endPosition) {
        if (diag.endPosition.line === diag.startPosition.line) {
            endColUtf16 = diag.endPosition.character;
        } else if (diag.endPosition.line > diag.startPosition.line) {
            endColUtf16 = rawLine.length;
        }
    }
    return formatCodeFrameLine(startLine1Based, rawLine, startColUtf16, endColUtf16);
};

const formatLocationPrefix = (diag: Diagnostic): string | null => {
    if (!diag.fileName || !diag.startPosition) return null;
    const file = displayFileName(diag.fileName);
    const line = diag.startPosition.line + 1;
    const col = diag.startPosition.character + 1;
    return `${file}(${line},${col})`;
};

const appendMessageChain = (lines: string[], chain: Diagnostic[] | undefined, depth: number): void => {
    if (!chain || chain.length === 0) return;
    const indent = "  ".repeat(depth);
    for (const item of chain) {
        lines.push(`${indent}${item.text}`);
        appendMessageChain(lines, item.messageChain, depth + 1);
    }
};

const appendRelatedInformation = (
    lines: string[],
    related: Diagnostic[] | undefined,
    sources: Record<string, string>,
): void => {
    if (!related || related.length === 0) return;
    for (const info of related) {
        const location = formatLocationPrefix(info);
        const header = location ? `  related: ${location}: ${info.text}` : `  related: ${info.text}`;
        lines.push(header);
        const codeFrame = buildCodeFrameForDiagnostic(info, sources);
        if (codeFrame) {
            lines.push(indentLines(codeFrame, "  "));
        }
    }
};

const formatSingleDiagnostic = (diag: Diagnostic, sources: Record<string, string>): string => {
    const lines: string[] = [];

    const codeFrame = buildCodeFrameForDiagnostic(diag, sources);
    if (codeFrame) {
        lines.push(codeFrame);
    }

    const location = formatLocationPrefix(diag);
    const cat = categoryLabel(diag.category);
    const header = location
        ? `${location}: ${cat} TS${diag.code}: ${diag.text}`
        : `${cat} TS${diag.code}: ${diag.text}`;
    lines.push(header);

    appendMessageChain(lines, diag.messageChain, 1);
    appendRelatedInformation(lines, diag.relatedInformation, sources);

    return lines.join("\n");
};

/**
 * Formats `@tsrs/wasm` JSON diagnostics into code-framed error messages.
 */
export const formatTscDiagnostics = (diagnostics: Diagnostic[], sources: Record<string, string>): string => {
    return diagnostics.map((diag) => formatSingleDiagnostic(diag, sources)).join("\n\n");
};
