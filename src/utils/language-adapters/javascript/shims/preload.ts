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
    std.out.puts(formatted.join(" "));
};

const consoleError = (...values: unknown[]): void => {
    const formatted = values.map(formatJSValue);
    std.err.puts(formatted.join(" "));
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
