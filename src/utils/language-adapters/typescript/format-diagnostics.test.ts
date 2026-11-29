import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { tsc, type Diagnostic } from "@tsrs/wasm";
import { describe, expect, it } from "vite-plus/test";
import { formatTscDiagnostics } from "./format-diagnostics";

const envDts = readFileSync(resolve(process.cwd(), "src/utils/language-adapters/typescript/env.d.ts"), "utf8");

async function compileTsDiagnostics(code: string): Promise<string> {
    const tsconfig = {
        compilerOptions: {
            target: "esnext",
            lib: ["esnext"],
            module: "esnext",
            moduleResolution: "bundler",
            strict: true,
            noEmitOnError: true,
            outDir: "/out",
        },
        include: ["/main.ts", "/env.d.ts"],
    };
    const res = await tsc(["-p", "/tsconfig.json"], {
        cwd: "/",
        files: {
            "/main.ts": code,
            "/tsconfig.json": JSON.stringify(tsconfig),
            "/env.d.ts": envDts,
        },
        diagnostics: "json",
    });
    expect(res.exitCode).not.toBe(0);
    return formatTscDiagnostics(res.diagnostics ?? [], {
        "/main.ts": code,
        "/env.d.ts": envDts,
    });
}

describe("formatTscDiagnostics", () => {
    it("formats Example 1 cleanly", async () => {
        const formatted = await compileTsDiagnostics("const a: string = 1;");
        expect(formatted).toBe(
            [
                "1 | const a: string = 1;",
                "          ^",
                "main.ts(1,7): error TS2322: Type 'number' is not assignable to type 'string'.",
            ].join("\n"),
        );
    });

    it("draws multi-character carets matching identifier width and handles fullwidth characters", async () => {
        const formatted = await compileTsDiagnostics("const 名前: string = 123;");
        expect(formatted).toBe(
            [
                "1 | const 名前: string = 123;",
                "          ^^^^",
                "main.ts(1,7): error TS2322: Type 'number' is not assignable to type 'string'.",
            ].join("\n"),
        );
    });

    it("separates multiple diagnostics with a blank line", async () => {
        const code = ["const a: string = 1;", 'const b: number = "x";'].join("\n");
        const formatted = await compileTsDiagnostics(code);
        expect(formatted).toBe(
            [
                "1 | const a: string = 1;",
                "          ^",
                "main.ts(1,7): error TS2322: Type 'number' is not assignable to type 'string'.",
                "",
                '2 | const b: number = "x";',
                "          ^",
                "main.ts(2,7): error TS2322: Type 'string' is not assignable to type 'number'.",
            ].join("\n"),
        );
    });

    it("includes indented messageChain entries", async () => {
        const code = "const f: (a: number) => string = (a: string) => a;";
        const formatted = await compileTsDiagnostics(code);
        expect(formatted).toBe(
            [
                "1 | const f: (a: number) => string = (a: string) => a;",
                "          ^",
                "main.ts(1,7): error TS2322: Type '(a: string) => string' is not assignable to type '(a: number) => string'.",
                "  Types of parameters 'a' and 'a' are incompatible.",
                "    Type 'number' is not assignable to type 'string'.",
            ].join("\n"),
        );
    });

    it("includes relatedInformation with indented code frames", async () => {
        const code = ["function f(x: number) { return x; }", "f();"].join("\n");
        const formatted = await compileTsDiagnostics(code);
        expect(formatted).toBe(
            [
                "2 | f();",
                "    ^",
                "main.ts(2,1): error TS2554: Expected 1 arguments, but got 0.",
                "  related: main.ts(1,12): An argument for 'x' was not provided.",
                "  1 | function f(x: number) { return x; }",
                "                 ^^^^^^^^^",
            ].join("\n"),
        );
    });

    it("handles 0-length spans and multi-line spans (start col to end of start line)", () => {
        const zeroSpanDiag: Diagnostic = {
            fileName: "/main.ts",
            pos: 10,
            end: 10,
            startPosition: { line: 0, character: 10 },
            endPosition: { line: 0, character: 10 },
            code: 1005,
            category: 1,
            text: "';' expected.",
        };
        expect(formatTscDiagnostics([zeroSpanDiag], { "/main.ts": "const x = " })).toBe(
            ["1 | const x = ", "              ^", "main.ts(1,11): error TS1005: ';' expected."].join("\n"),
        );

        const multiLineDiag: Diagnostic = {
            fileName: "/main.ts",
            pos: 10,
            end: 25,
            startPosition: { line: 0, character: 10 },
            endPosition: { line: 1, character: 5 },
            code: 2322,
            category: 1,
            text: "Multiline error.",
        };
        expect(formatTscDiagnostics([multiLineDiag], { "/main.ts": "const x = {\n  a: 1\n};" })).toBe(
            ["1 | const x = {", "              ^", "main.ts(1,11): error TS2322: Multiline error."].join("\n"),
        );
    });

    it("strips leading indentation in code frames while preserving original column numbers", async () => {
        const code = ["function f() {", "        const a: string = 1;", "    return a;", "}"].join("\n");
        const formatted = await compileTsDiagnostics(code);
        expect(formatted).toBe(
            [
                "2 | const a: string = 1;",
                "          ^",
                "main.ts(2,15): error TS2322: Type 'number' is not assignable to type 'string'.",
            ].join("\n"),
        );
    });
});
