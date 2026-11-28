// ================================================================================================
// QuickJS shim: preload (global)
// ================================================================================================

import objectInspect from "object-inspect";
import * as std from "qjs:std";

// ----------------------------------------------------------------
// 複数回使うやつ
// ----------------------------------------------------------------

/**
 * JavaScript値を、出力として適切なstringに変換します。
 *
 * @param {unknown} value - stringに変換したい値
 * @return - 出力として適切な文字列
 */
const formatJSValue = (value: unknown): string => {
    // Symbolを除くprimitiveは独自変換をします
    if (value === null) return "null";
    if (value === undefined) return "undefined";
    if (typeof value === "string") return value;
    if (typeof value === "number") {
        if (Object.is(value, -0)) return "-0";
        return String(value);
    }
    if (typeof value === "boolean") return String(value);
    if (typeof value === "bigint") return String(value) + "n";
    // それ以外はobject-inspectにお任せ！
    return objectInspect(value);
};

// ----------------------------------------------------------------
// 登録する関数
// ----------------------------------------------------------------

const consoleLog = (...values: unknown[]): void => {
    const formatted = values.map(formatJSValue);
    std.out.puts(formatted.join(" ") + "\n");
};

const consoleError = (...values: unknown[]): void => {
    const formatted = values.map(formatJSValue);
    std.err.puts(formatted.join(" ") + "\n");
};

const processExit = (code?: number): void => {
    std.exit(code ?? 0);
};

const processStdoutWrite = (str: string) => {
    std.out.puts(str);
};

const processStderrWrite = (str: string) => {
    std.err.puts(str);
};

const bunFile = (_path: '"/dev/stdin"'): { text: () => string } => {
    const stdin = std.in.readAsString();
    return { text: () => stdin };
};

const encodeUtf8 = (input: string): Uint8Array => {
    const bytes: number[] = [];
    for (const char of input) {
        const code = char.codePointAt(0) ?? 0;
        if (code <= 0x7f) bytes.push(code);
        else if (code <= 0x7ff) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        else if (code <= 0xffff) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        else
            bytes.push(
                0xf0 | (code >> 18),
                0x80 | ((code >> 12) & 0x3f),
                0x80 | ((code >> 6) & 0x3f),
                0x80 | (code & 0x3f),
            );
    }
    return new Uint8Array(bytes);
};

const decodeUtf8 = (input: ArrayLike<number>): string => {
    let out = "";
    for (let index = 0; index < input.length;) {
        const first = input[index] ?? 0;
        if (first < 0x80) {
            out += String.fromCodePoint(first);
            index += 1;
        } else if (first < 0xe0) {
            out += String.fromCodePoint(((first & 0x1f) << 6) | ((input[index + 1] ?? 0) & 0x3f));
            index += 2;
        } else if (first < 0xf0) {
            out += String.fromCodePoint(
                ((first & 0x0f) << 12) | (((input[index + 1] ?? 0) & 0x3f) << 6) | ((input[index + 2] ?? 0) & 0x3f),
            );
            index += 3;
        } else {
            out += String.fromCodePoint(
                ((first & 0x07) << 18) |
                    (((input[index + 1] ?? 0) & 0x3f) << 12) |
                    (((input[index + 2] ?? 0) & 0x3f) << 6) |
                    ((input[index + 3] ?? 0) & 0x3f),
            );
            index += 4;
        }
    }
    return out;
};

// ----------------------------------------------------------------
// 登録
// ----------------------------------------------------------------

// @ts-ignore
globalThis.console = {
    log: consoleLog,
    error: consoleError,
} as any;

// @ts-ignore
globalThis.process = {
    exit: processExit,
    stdout: {
        write: processStdoutWrite,
    },
    stderr: {
        write: processStderrWrite,
    },
} as any;

// @ts-ignore
globalThis.Bun = {
    file: bunFile,
} as any;

// ビルトインジャッジがバイト長で標準入力を切る。QuickJS-NG には TextEncoder が無い。
// @ts-ignore
globalThis.TextEncoder = class {
    encode(input?: string): Uint8Array {
        return encodeUtf8(input ?? "");
    }
};
// @ts-ignore
globalThis.TextDecoder = class {
    decode(input?: ArrayLike<number>): string {
        return decodeUtf8(input ?? []);
    }
};
