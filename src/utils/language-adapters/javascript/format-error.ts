// ================================================================================================
// Error Formatting Utilities for JavaScript / TypeScript Runtime Errors
// ================================================================================================

import { GREATEST_LOWER_BOUND, LEAST_UPPER_BOUND, TraceMap, originalPositionFor } from "@jridgewell/trace-mapping";

const TAB_WIDTH = 4;
const TAB_SPACES = " ".repeat(TAB_WIDTH);

const RUNTIME_FRAME_RE = /^(\s+at\s+.*\()(\/main\.js):(\d+):(\d+)(\))$/;
const SYNTAX_FRAME_RE = /^(\s+at\s+)(\/main\.js):(\d+):(\d+)()$/;
const STACK_FRAME_LINE_RE = /^\s+at\s+/;

const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const ZERO_WIDTH_CODE_POINT_RE = /^[\p{Cc}\p{Cf}\p{Mn}\p{Me}]$/u;

const graphemeSegmenter =
    typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
        : null;

export const splitLines = (source: string): string[] => source.split(/\r\n|\n|\r/);

const utf8ByteLengthOfCodePoint = (cp: number): number => {
    if (cp <= 0x7f) return 1;
    if (cp <= 0x7ff) return 2;
    if (cp <= 0xffff) return 3;
    return 4;
};

/**
 * Converts QuickJS-NG's 1-based UTF-8 byte column on `line` into a 0-based UTF-16 code unit index.
 */
export const utf8ByteColToUtf16Col = (line: string, byteCol1Based: number): number => {
    const targetByteOffset = Math.max(0, byteCol1Based - 1);
    let byteOffset = 0;
    let utf16Offset = 0;

    while (utf16Offset < line.length) {
        if (byteOffset >= targetByteOffset) {
            return utf16Offset;
        }
        const cp = line.codePointAt(utf16Offset)!;
        const cpUtf16Len = cp > 0xffff ? 2 : 1;
        const cpByteLen = utf8ByteLengthOfCodePoint(cp);
        if (byteOffset + cpByteLen > targetByteOffset) {
            return utf16Offset;
        }
        byteOffset += cpByteLen;
        utf16Offset += cpUtf16Len;
    }

    return line.length;
};

const isWideCodePoint = (cp: number): boolean => {
    return (
        (cp >= 0x1100 && cp <= 0x115f) ||
        cp === 0x2329 ||
        cp === 0x232a ||
        (cp >= 0x2e80 && cp <= 0x303e) ||
        (cp >= 0x3040 && cp <= 0x3247) ||
        (cp >= 0x3250 && cp <= 0x4dbf) ||
        (cp >= 0x4e00 && cp <= 0xa4cf) ||
        (cp >= 0xa960 && cp <= 0xa97f) ||
        (cp >= 0xac00 && cp <= 0xd7a3) ||
        (cp >= 0xf900 && cp <= 0xfaff) ||
        (cp >= 0xfe10 && cp <= 0xfe19) ||
        (cp >= 0xfe30 && cp <= 0xfe6f) ||
        (cp >= 0xff01 && cp <= 0xff60) ||
        (cp >= 0xffe0 && cp <= 0xffe6) ||
        (cp >= 0x20000 && cp <= 0x3fffd)
    );
};

const isRegionalIndicator = (cp: number): boolean => cp >= 0x1f1e6 && cp <= 0x1f1ff;

const isVariationSelector = (cp: number): boolean => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);

const graphemeVisualWidth = (grapheme: string): number => {
    if (grapheme === "\t") return TAB_WIDTH;
    if (EXTENDED_PICTOGRAPHIC_RE.test(grapheme)) return 2;

    let hasRegionalIndicator = false;
    let firstVisibleCp: number | null = null;
    for (const ch of grapheme) {
        const cp = ch.codePointAt(0)!;
        if (isRegionalIndicator(cp)) {
            hasRegionalIndicator = true;
            break;
        }
        if (cp === 0x200d || isVariationSelector(cp) || ZERO_WIDTH_CODE_POINT_RE.test(ch)) {
            continue;
        }
        if (firstVisibleCp === null) {
            firstVisibleCp = cp;
        }
    }

    if (hasRegionalIndicator) return 2;
    if (firstVisibleCp === null) return 0;
    return isWideCodePoint(firstVisibleCp) ? 2 : 1;
};

const measureVisualWidth = (text: string): number => {
    if (!text) return 0;
    let width = 0;
    if (graphemeSegmenter) {
        for (const { segment } of graphemeSegmenter.segment(text)) {
            width += graphemeVisualWidth(segment);
        }
    } else {
        for (const ch of text) {
            width += graphemeVisualWidth(ch);
        }
    }
    return width;
};

/**
 * Formats a single source line with a caret underline (`^` or `^^^`) aligned by visual cell width.
 */
export const formatCodeFrameLine = (
    line1Based: number,
    rawLine: string,
    startColUtf16: number,
    endColUtf16?: number,
): string => {
    const clampedStart = Math.max(0, Math.min(startColUtf16, rawLine.length));
    const leadingIndentLen = /^[ \t]*/.exec(rawLine)?.[0].length ?? 0;
    const trimLen =
        leadingIndentLen > 0 && leadingIndentLen < rawLine.length && clampedStart >= leadingIndentLen
            ? leadingIndentLen
            : 0;
    const trimmedLine = rawLine.slice(trimLen);
    const adjustedStart = clampedStart - trimLen;
    const adjustedEnd =
        endColUtf16 == null ? undefined : Math.max(adjustedStart, Math.min(endColUtf16, rawLine.length) - trimLen);

    const caretOffset = measureVisualWidth(trimmedLine.slice(0, adjustedStart));
    const caretWidth =
        adjustedEnd == null || adjustedEnd <= adjustedStart
            ? 1
            : Math.max(1, measureVisualWidth(trimmedLine.slice(adjustedStart, adjustedEnd)));

    const prefix = `${line1Based} | `;
    const displayLine = trimmedLine.replace(/\t/g, TAB_SPACES);
    const pointerLine = `${" ".repeat(prefix.length + caretOffset)}${"^".repeat(caretWidth)}`;
    return `${prefix}${displayLine}\n${pointerLine}`;
};

/**
 * Formats a code frame for a 1-based line and 0-based UTF-16 column range within `source`.
 */
export const formatCodeFrame = (
    source: string,
    line1Based: number,
    startColUtf16: number,
    endColUtf16?: number,
): string | null => {
    const lines = splitLines(source);
    if (!Number.isInteger(line1Based) || line1Based < 1 || line1Based > lines.length) {
        return null;
    }
    return formatCodeFrameLine(line1Based, lines[line1Based - 1] ?? "", startColUtf16, endColUtf16);
};

type FrameMatch = {
    prefix: string;
    line1Based: number;
    byteCol1Based: number;
    suffix: string;
};

const matchMainJsFrame = (line: string): FrameMatch | null => {
    const match = RUNTIME_FRAME_RE.exec(line) ?? SYNTAX_FRAME_RE.exec(line);
    if (!match) return null;
    return {
        prefix: match[1]!,
        line1Based: Number(match[3]),
        byteCol1Based: Number(match[4]),
        suffix: match[5]!,
    };
};

type CodeFrameLocation = {
    source: string;
    line1Based: number;
    colUtf16: number;
};

/**
 * Enhances QuickJS-NG stderr with a code frame and remaps `/main.js` positions to UTF-16
 * (and back to `/main.ts` when `tsCode` + `sourceMapJson` are provided).
 */
export const formatRuntimeError = (
    rawStderr: string,
    options: { jsCode: string; tsCode?: string; sourceMapJson?: string },
): string => {
    if (!rawStderr) return rawStderr;

    const trimmedEnd = rawStderr.replace(/(?:\r?\n)+$/, "");
    if (!trimmedEnd) return rawStderr;

    const lines = splitLines(trimmedEnd);

    let firstStackIdx = lines.length;
    while (firstStackIdx > 0 && STACK_FRAME_LINE_RE.test(lines[firstStackIdx - 1]!)) {
        firstStackIdx -= 1;
    }

    // No trailing stack trace (e.g., process.exit(1) or plain stderr output): preserve as-is.
    if (firstStackIdx === lines.length) {
        return rawStderr;
    }

    const exceptionStartIdx = Math.max(0, firstStackIdx - 1);
    const jsLines = splitLines(options.jsCode);

    let traceMap: TraceMap | null = null;
    if (options.tsCode != null && options.sourceMapJson) {
        try {
            traceMap = new TraceMap(options.sourceMapJson);
        } catch {
            traceMap = null;
        }
    }

    let primaryTsLocation: CodeFrameLocation | null = null;
    let fallbackJsLocation: CodeFrameLocation | null = null;
    const rewrittenStackLines: string[] = [];

    for (const line of lines.slice(firstStackIdx)) {
        const matched = matchMainJsFrame(line);
        if (!matched) {
            rewrittenStackLines.push(line);
            continue;
        }

        const jsLineText = jsLines[matched.line1Based - 1] ?? "";
        const genColUtf16 = utf8ByteColToUtf16Col(jsLineText, matched.byteCol1Based);

        if (traceMap && options.tsCode != null) {
            let mapped = originalPositionFor(traceMap, {
                line: matched.line1Based,
                column: genColUtf16,
                bias: GREATEST_LOWER_BOUND,
            });
            if (mapped.line == null || mapped.column == null) {
                mapped = originalPositionFor(traceMap, {
                    line: matched.line1Based,
                    column: genColUtf16,
                    bias: LEAST_UPPER_BOUND,
                });
            }
            if (mapped.line != null && mapped.column != null) {
                primaryTsLocation ??= {
                    source: options.tsCode,
                    line1Based: mapped.line,
                    colUtf16: mapped.column,
                };
                rewrittenStackLines.push(
                    `${matched.prefix}/main.ts:${mapped.line}:${mapped.column + 1}${matched.suffix}`,
                );
                continue;
            }
        }

        fallbackJsLocation ??= {
            source: options.jsCode,
            line1Based: matched.line1Based,
            colUtf16: genColUtf16,
        };
        rewrittenStackLines.push(`${matched.prefix}/main.js:${matched.line1Based}:${genColUtf16 + 1}${matched.suffix}`);
    }

    const targetLocation = primaryTsLocation ?? fallbackJsLocation;
    const codeFrame = targetLocation
        ? formatCodeFrame(targetLocation.source, targetLocation.line1Based, targetLocation.colUtf16)
        : null;

    const prefixText = lines.slice(0, exceptionStartIdx).join("\n");
    const exceptionHeader = lines.slice(exceptionStartIdx, firstStackIdx).join("\n");
    const exceptionBlock = [exceptionHeader, ...rewrittenStackLines].filter(Boolean).join("\n");

    if (prefixText && codeFrame) {
        return `${prefixText}\n\n${codeFrame}\n${exceptionBlock}`;
    }
    if (codeFrame) {
        return `${codeFrame}\n${exceptionBlock}`;
    }
    return prefixText ? `${prefixText}\n${exceptionBlock}` : exceptionBlock;
};
