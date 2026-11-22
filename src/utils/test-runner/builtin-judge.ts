export const DEFAULT_TOLERANCE = 1e-6;

const TRAILING_LINE_BREAKS = /(?:\r?\n)+$/;

// 十進の整数・小数・指数表記だけを数値として扱う。0x10 のような別記法は文字列のまま比較する。
const NUMERIC_TOKEN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const trimTrailingNewlines = (value: string): string => value.replace(TRAILING_LINE_BREAKS, "");

const tokenize = (value: string): string[] => {
    const trimmed = value.trim();
    if (trimmed === "") return [];
    return trimmed.split(/\s+/);
};

const parseFinite = (token: string): number | undefined => {
    if (!NUMERIC_TOKEN.test(token)) return undefined;
    const value = Number(token);
    return Number.isFinite(value) ? value : undefined;
};

// 相対誤差は |a - b| / max(|a|, |b|)。両方が 0 のときは絶対誤差 0 で一致する。
const withinTolerance = (left: number, right: number, tolerance: number): boolean => {
    const difference = Math.abs(left - right);
    if (difference <= tolerance) return true;
    const magnitude = Math.max(Math.abs(left), Math.abs(right));
    return difference <= tolerance * magnitude;
};

const tokensMatch = (actual: string, expected: string, tolerance: number): boolean => {
    const actualNumber = parseFinite(actual);
    const expectedNumber = parseFinite(expected);
    if (actualNumber !== undefined && expectedNumber !== undefined) {
        return withinTolerance(actualNumber, expectedNumber, tolerance);
    }
    return actual === expected;
};

export const judgeExact = (actual: string, expected: string): boolean =>
    trimTrailingNewlines(actual) === trimTrailingNewlines(expected);

export const judgeToken = (actual: string, expected: string, tolerance: number = DEFAULT_TOLERANCE): boolean => {
    const actualTokens = tokenize(actual);
    const expectedTokens = tokenize(expected);
    if (actualTokens.length !== expectedTokens.length) return false;
    for (let index = 0; index < actualTokens.length; index += 1) {
        const actualToken = actualTokens[index];
        const expectedToken = expectedTokens[index];
        if (actualToken === undefined || expectedToken === undefined) return false;
        if (!tokensMatch(actualToken, expectedToken, tolerance)) return false;
    }
    return true;
};
