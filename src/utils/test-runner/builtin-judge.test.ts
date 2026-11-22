import { describe, expect, it } from "vite-plus/test";
import { DEFAULT_TOLERANCE, judgeExact, judgeToken } from "./builtin-judge";

describe("judgeExact", () => {
    it("trims only trailing LF and CRLF before comparing", () => {
        expect(judgeExact("yes\n", "yes")).toBe(true);
        expect(judgeExact("yes\r\n", "yes\n")).toBe(true);
        expect(judgeExact("a\r\n\n\r\n", "a")).toBe(true);
        expect(judgeExact("a\nb\n", "a\nb")).toBe(true);
        expect(judgeExact("\na\n", "\na")).toBe(true);
        expect(judgeExact("a \n", "a ")).toBe(true);

        expect(judgeExact("a ", "a")).toBe(false);
        expect(judgeExact("\na", "a")).toBe(false);
        expect(judgeExact("a\r", "a")).toBe(false);
        expect(judgeExact("a\n\r", "a")).toBe(false);
        expect(judgeExact("a\nb", "a b")).toBe(false);
        expect(judgeExact("yes", "no")).toBe(false);
    });
});

describe("judgeToken", () => {
    it("uses 1e-6 when tolerance is omitted", () => {
        expect(DEFAULT_TOLERANCE).toBe(1e-6);
    });

    it("compares whitespace-separated tokens and rejects a different count", () => {
        expect(judgeToken("1  2\n3\t4", "1\n2 3 4")).toBe(true);
        expect(judgeToken("\n", " \t ")).toBe(true);
        expect(judgeToken("", "")).toBe(true);
        expect(judgeToken("1 2", "1")).toBe(false);
        expect(judgeToken("1 2", "1 2 3")).toBe(false);
        expect(judgeToken("a b", "a c")).toBe(false);
    });

    it("accepts finite numbers within absolute or relative tolerance", () => {
        expect(judgeToken("0", "0.000001")).toBe(true);
        expect(judgeToken("0", "0.0000011")).toBe(false);
        expect(judgeToken("1.0", "1", 0)).toBe(true);
        expect(judgeToken("1.1", "1", 0)).toBe(false);

        expect(judgeToken("10000000", "10000001")).toBe(true);
        expect(judgeToken("-10000000", "-10000001")).toBe(true);
        expect(judgeToken("10000000", "10000020")).toBe(false);
        expect(judgeToken("-10000000", "-10000020")).toBe(false);

        expect(judgeToken("100", "100.5", 0.006)).toBe(true);
        expect(judgeToken("100", "100.5", 0.004)).toBe(false);
        expect(judgeToken("1e2", "100")).toBe(true);
        expect(judgeToken("+1.50", "1.5")).toBe(true);
        expect(judgeToken("-0", "0")).toBe(true);
    });

    it("compares a non-finite token as an exact string", () => {
        expect(judgeToken("foo bar", "foo   bar")).toBe(true);
        expect(judgeToken("Foo", "foo")).toBe(false);
        expect(judgeToken("1", "1x")).toBe(false);
        expect(judgeToken("0x10", "16")).toBe(false);
        expect(judgeToken("1e", "1e")).toBe(true);
        expect(judgeToken("1e", "1")).toBe(false);
        expect(judgeToken("1e309", "1e309")).toBe(true);
        expect(judgeToken("1e309", "Infinity")).toBe(false);
        expect(judgeToken("NaN", "NaN")).toBe(true);
        expect(judgeToken("01", "1")).toBe(true);
    });
});
