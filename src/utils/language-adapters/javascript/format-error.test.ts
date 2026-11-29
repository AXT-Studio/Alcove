import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { WASI, File, OpenFile, PreopenDirectory, Directory, wasi, type Inode } from "@bjorn3/browser_wasi_shim";
import { tsc } from "@tsrs/wasm";
import * as esbuild from "esbuild";
import { describe, expect, it } from "vite-plus/test";
import { formatCodeFrame, formatRuntimeError, utf8ByteColToUtf16Col } from "./format-error";
import { createHostWasmBridge } from "./host-wasm";

describe("utf8ByteColToUtf16Col", () => {
    it("handles ASCII, fullwidth CJK, and surrogate-pair emoji", () => {
        expect(utf8ByteColToUtf16Col("({}).b.c;", 1)).toBe(0);
        // "/*あ*/ ({}).b.c;": /* (2) + あ (3) + */ (2) + space (1) => '(' is byte 9 (1-based)
        expect(utf8ByteColToUtf16Col("/*あ*/ ({}).b.c;", 9)).toBe(6);
        // "/*😀*/ ({}).b.c;": /* (2) + 😀 (4) + */ (2) + space (1) => '(' is byte 10 (1-based), UTF-16 idx 7
        expect(utf8ByteColToUtf16Col("/*😀*/ ({}).b.c;", 10)).toBe(7);
        // EOF past end of line clamps to line.length
        expect(utf8ByteColToUtf16Col("const あ = ;", 99)).toBe("const あ = ;".length);
    });
});

describe("formatCodeFrame", () => {
    it("renders single-caret and multi-caret spans", () => {
        expect(formatCodeFrame("const a: string = 1;", 1, 6, 7)).toBe("1 | const a: string = 1;\n          ^");
        expect(formatCodeFrame("const a: string = 1;", 1, 6, 15)).toBe("1 | const a: string = 1;\n          ^^^^^^^^^");
    });

    it("renders at least 1 caret for 0-length spans", () => {
        expect(formatCodeFrame("const a = ;", 1, 10, 10)).toBe("1 | const a = ;\n              ^");
    });

    it("expands tabs to 4 spaces and treats fullwidth CJK & emoji as 2 cells", () => {
        expect(formatCodeFrame("\t({}).b.c;", 1, 1)).toBe("1 | ({}).b.c;\n    ^");
        expect(formatCodeFrame("a\t({}).b.c;", 1, 2)).toBe("1 | a    ({}).b.c;\n         ^");
        expect(formatCodeFrame("const あ = 123;", 1, 10, 13)).toBe("1 | const あ = 123;\n               ^^^");
        expect(formatCodeFrame('const x = "😀"; const y = 1;', 1, 22, 23)).toBe(
            '1 | const x = "😀"; const y = 1;\n                          ^',
        );
    });

    it("strips leading indentation when error is outside leading whitespace, and keeps it otherwise", () => {
        expect(formatCodeFrame("        const a: string = 1;", 1, 14, 15)).toBe(
            "1 | const a: string = 1;\n          ^",
        );
        expect(formatCodeFrame("    \t  const x = 1;", 1, 7)).toBe("1 | const x = 1;\n    ^");
        expect(formatCodeFrame("    const x = 1;", 1, 2)).toBe("1 |     const x = 1;\n      ^");
        expect(formatCodeFrame("    ", 1, 2)).toBe("1 |     \n      ^");
    });

    it("returns null for out-of-range line numbers", () => {
        expect(formatCodeFrame("abc", 0, 0)).toBeNull();
        expect(formatCodeFrame("abc", 2, 0)).toBeNull();
    });
});

describe("formatRuntimeError (JavaScript)", () => {
    it("formats basic TypeError with code frame (Example 2)", () => {
        const jsCode = "({}).b.c;";
        const raw = "TypeError: cannot read property 'c' of undefined\n    at <anonymous> (/main.js:1:1)\n\n";
        expect(formatRuntimeError(raw, { jsCode })).toBe(
            [
                "1 | ({}).b.c;",
                "    ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at <anonymous> (/main.js:1:1)",
            ].join("\n"),
        );
    });

    it("formats SyntaxError frames without parentheses", () => {
        const jsCode = "const あ = 1;\nconst x = ;";
        // Byte col of ';' on line 2 is 11
        const raw = "SyntaxError: unexpected token in expression: ';'\n    at /main.js:2:11\n\n";
        expect(formatRuntimeError(raw, { jsCode })).toBe(
            [
                "2 | const x = ;",
                "              ^",
                "SyntaxError: unexpected token in expression: ';'",
                "    at /main.js:2:11",
            ].join("\n"),
        );
    });

    it("rewrites all /main.js frames to UTF-16 and places code frame on the first user frame", () => {
        const jsCode = [
            "function inner() {",
            "  const あ = 1; ({}).b.c;",
            "}",
            "function outer() {",
            "  const い = 2; inner();",
            "}",
            "outer();",
        ].join("\n");
        // Line 2: "  const あ = 1; ({}).b.c;" -> '(' is UTF-16 index 15, byte 18 (1-based)
        // Line 5: "  const い = 2; inner();" -> 'i' is UTF-16 index 15, byte 18 (1-based)
        const raw = [
            "TypeError: cannot read property 'c' of undefined",
            "    at inner (/main.js:2:18)",
            "    at outer (/main.js:5:18)",
            "    at <anonymous> (/main.js:7:1)",
            "",
        ].join("\n");

        expect(formatRuntimeError(raw, { jsCode })).toBe(
            [
                "2 | const あ = 1; ({}).b.c;",
                "                  ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at inner (/main.js:2:16)",
                "    at outer (/main.js:5:16)",
                "    at <anonymous> (/main.js:7:1)",
            ].join("\n"),
        );
    });

    it("skips non-user frames (native / shims) when choosing the code frame target", () => {
        const jsCode = "import { readFileSync } from 'node:fs';\nreadFileSync('/missing');";
        const raw = [
            "Error: ENOENT",
            "    at readFileSync (/shims/node/fs.js:10:5)",
            "    at <anonymous> (/main.js:2:1)",
            "",
        ].join("\n");

        expect(formatRuntimeError(raw, { jsCode })).toBe(
            [
                "2 | readFileSync('/missing');",
                "    ^",
                "Error: ENOENT",
                "    at readFileSync (/shims/node/fs.js:10:5)",
                "    at <anonymous> (/main.js:2:1)",
            ].join("\n"),
        );
    });

    it("handles function names containing parentheses", () => {
        const jsCode = 'const obj = { "a (b)"() { ({}).b.c; } }; obj["a (b)"]();';
        const raw = [
            "TypeError: cannot read property 'c' of undefined",
            "    at a (b) (/main.js:1:27)",
            "    at <anonymous> (/main.js:1:42)",
        ].join("\n");

        expect(formatRuntimeError(raw, { jsCode })).toBe(
            [
                '1 | const obj = { "a (b)"() { ({}).b.c; } }; obj["a (b)"]();',
                "                              ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at a (b) (/main.js:1:27)",
                "    at <anonymous> (/main.js:1:42)",
            ].join("\n"),
        );
    });

    it("preserves console.error lines above the trailing exception block", () => {
        const jsCode = "console.error('debug');\n({}).b.c;";
        const raw = [
            "debug",
            "TypeError: cannot read property 'c' of undefined",
            "    at <anonymous> (/main.js:2:1)",
            "",
        ].join("\n");

        expect(formatRuntimeError(raw, { jsCode })).toBe(
            [
                "debug",
                "",
                "2 | ({}).b.c;",
                "    ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at <anonymous> (/main.js:2:1)",
            ].join("\n"),
        );
    });

    it("returns raw stderr unchanged when there is no stack trace", () => {
        const raw = "custom fail\n";
        expect(formatRuntimeError(raw, { jsCode: "process.exit(1);" })).toBe(raw);
    });
});

describe("formatRuntimeError (TypeScript with @tsrs/wasm sourceMap + qjs.wasm)", () => {
    const envDts = readFileSync(resolve(process.cwd(), "src/utils/language-adapters/typescript/env.d.ts"), "utf8");

    async function compileAndRunTs(tsCode: string): Promise<string> {
        const tsconfig = {
            compilerOptions: {
                target: "esnext",
                lib: ["esnext"],
                module: "esnext",
                moduleResolution: "bundler",
                strict: true,
                noEmitOnError: true,
                outDir: "/out",
                sourceMap: true,
            },
            include: ["/main.ts", "/env.d.ts"],
        };
        const tscResult = await tsc(["-p", "/tsconfig.json"], {
            cwd: "/",
            files: {
                "/main.ts": tsCode,
                "/tsconfig.json": JSON.stringify(tsconfig),
                "/env.d.ts": envDts,
            },
            diagnostics: "json",
        });
        expect(tscResult.exitCode).toBe(0);
        const jsCode = tscResult.files!["/out/main.js"]!;
        const sourceMapJson = tscResult.files!["/out/main.js.map"]!;

        const qjsWasm = readFileSync(resolve(process.cwd(), ".build_cache/wasm/qjs.wasm"));
        const qjsMod = await WebAssembly.compile(qjsWasm);
        const preload = (
            await esbuild.build({
                entryPoints: [resolve(process.cwd(), "src/utils/language-adapters/javascript/shims/preload.ts")],
                bundle: true,
                format: "esm",
                platform: "browser",
                external: ["qjs:std", "qjs:os"],
                write: false,
            })
        ).outputFiles[0]!.text;

        const enc = new TextEncoder();
        const dec = new TextDecoder();
        const stdoutFile = new File([]);
        const stderrFile = new File([]);
        const fsRoot = new PreopenDirectory(
            "/",
            new Map<string, Inode>([
                ["main.js", new File(enc.encode(jsCode))],
                ["shims", new Directory([["preload.js", new File(enc.encode(preload))]])],
            ]),
        );
        fsRoot.fd_fdstat_get = () => {
            const fdstat = new wasi.Fdstat(wasi.FILETYPE_DIRECTORY, 0);
            fdstat.fs_rights_inherited = BigInt(wasi.RIGHTS_FD_READ);
            return { ret: wasi.ERRNO_SUCCESS, fdstat };
        };
        const sys = new WASI(
            ["qjs.wasm", "--shim-dir", "/shims", "/main.js"],
            [],
            [new OpenFile(new File([])), new OpenFile(stdoutFile), new OpenFile(stderrFile), fsRoot],
        );
        const hostWasm = createHostWasmBridge();
        const instance = await WebAssembly.instantiate(qjsMod, {
            wasi_snapshot_preview1: sys.wasiImport,
            host_wasm: hostWasm.imports,
        });
        hostWasm.bindMemory(instance.exports.memory as WebAssembly.Memory);
        try {
            sys.start(instance as any);
        } catch {
            // exit 1 is expected
        }
        return formatRuntimeError(dec.decode(stderrFile.data), { jsCode, tsCode, sourceMapJson });
    }

    it("remaps Example 4 back to /main.ts:1:1", async () => {
        const formatted = await compileAndRunTs("({} as any).b.c;");
        expect(formatted).toBe(
            [
                "1 | ({} as any).b.c;",
                "    ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at <anonymous> (/main.ts:1:1)",
            ].join("\n"),
        );
    });

    it("handles indented parenthesized expressions via LEAST_UPPER_BOUND fallback", async () => {
        const tsCode = ["function f() {", "    ({} as any).b.c;", "}", "f();"].join("\n");
        const formatted = await compileAndRunTs(tsCode);
        expect(formatted).toBe(
            [
                "2 | ({} as any).b.c;",
                "    ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at f (/main.ts:2:5)",
                "    at <anonymous> (/main.ts:4:1)",
            ].join("\n"),
        );
    });

    it("remaps multibyte TS code with console.error prefix and multiple stack frames", async () => {
        const tsCode = [
            'console.error("開始");',
            "type Box = { b?: { c: number } };",
            "function inner(x: Box) {",
            "    const あ = 1; return (x as any).b.c;",
            "}",
            "function outer() {",
            "    return inner({});",
            "}",
            "outer();",
        ].join("\n");
        const formatted = await compileAndRunTs(tsCode);
        expect(formatted).toBe(
            [
                "開始",
                "",
                "4 | const あ = 1; return (x as any).b.c;",
                "                          ^",
                "TypeError: cannot read property 'c' of undefined",
                "    at inner (/main.ts:4:26)",
                "    at outer (/main.ts:7:12)",
                "    at <anonymous> (/main.ts:9:1)",
            ].join("\n"),
        );
    });
});
