import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { buildSubmissionCode } from "./build-submission";

const USER_CODE = `\
function solve(input) {
    return JSON.stringify(input);
}
`;

const runtimeAvailable = (command: string): boolean =>
    spawnSync(command, ["--version"], { encoding: "utf8" }).status === 0;

const withTempDir = (run: (dir: string) => void): void => {
    const dir = mkdtempSync(join(tmpdir(), "alcove-submit-"));
    try {
        run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
};

const runFile = (command: string, args: string[], dir: string, input: string) =>
    spawnSync(command, args, { cwd: dir, input, encoding: "utf8" });

describe("buildSubmissionCode", () => {
    it("appends an isolated stdin wrapper that calls solve", () => {
        const code = buildSubmissionCode(`${USER_CODE.trimEnd()}`, "solve");
        expect(code.startsWith(USER_CODE.trimEnd())).toBe(true);
        expect(code).toContain(";(() => {");
        expect(code).toContain("const __aibp_readStdin");
        expect(code).toContain("const __aibp_input");
        expect(code).toContain("const __aibp_output");
        expect(code).toContain('require("node:fs").readFileSync(0, "utf8")');
        expect(code).toContain('__aibp_process.getBuiltinModule("node:fs").readFileSync(0, "utf8")');
        expect(code).toContain('Deno.readTextFileSync("/dev/stdin")');
        expect(code).toContain("console.log(__aibp_output)");
        expect(code).toContain("solve(__aibp_input)");
    });

    it("uses the given function name and rejects names that are not identifiers", () => {
        expect(buildSubmissionCode("function answer() { return ''; }\n", "answer")).toContain("answer(__aibp_input)");
        expect(() => buildSubmissionCode("code", "solve;")).toThrow(/関数名が不正です/);
        expect(() => buildSubmissionCode("code", "a-b")).toThrow(/関数名が不正です/);
        expect(() => buildSubmissionCode("code", "1solve")).toThrow(/関数名が不正です/);
    });

    it("typechecks under strict tsc without node types", () => {
        const source = buildSubmissionCode(`\
function solve(input: string): string {
    return input;
}
`);
        withTempDir((dir) => {
            const file = join(dir, "main.ts");
            writeFileSync(file, source);
            const tsc = join(process.cwd(), "node_modules/typescript/lib/tsc.js");
            const result = spawnSync(
                process.execPath,
                [
                    tsc,
                    "--strict",
                    "--target",
                    "ES2022",
                    "--module",
                    "nodenext",
                    "--moduleResolution",
                    "nodenext",
                    "--pretty",
                    "false",
                    "--noEmit",
                    "--skipLibCheck",
                    "--ignoreConfig",
                    file,
                ],
                { encoding: "utf8" },
            );
            expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
        });
    });

    it("reads raw stdin and does not clash with a user variable on Node.js", () => {
        const code = buildSubmissionCode(`\
const __aibp_input = "kept";
function solve(input) {
    return __aibp_input + ":" + JSON.stringify(input);
}
`);
        withTempDir((dir) => {
            writeFileSync(join(dir, "main.js"), code);
            const result = runFile(process.execPath, ["main.js"], dir, "a\nb\n");
            expect(result.status, result.stderr).toBe(0);
            expect(result.stdout).toBe('kept:"a\\nb\\n"\n');
        });
    });

    it("reads stdin from Node.js ESM", () => {
        const code = buildSubmissionCode(USER_CODE);
        withTempDir((dir) => {
            writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
            writeFileSync(join(dir, "main.js"), code);
            const result = runFile(process.execPath, ["main.js"], dir, "a\nb\n");
            expect(result.status, result.stderr).toBe(0);
            expect(result.stdout).toBe('"a\\nb\\n"\n');
        });
    });

    it.skipIf(!runtimeAvailable("bun"))("reads stdin on Bun", () => {
        const code = buildSubmissionCode(USER_CODE);
        withTempDir((dir) => {
            writeFileSync(join(dir, "main.js"), code);
            const result = runFile("bun", ["main.js"], dir, "a\nb\n");
            expect(result.status, result.stderr).toBe(0);
            expect(result.stdout).toBe('"a\\nb\\n"\n');
        });
    });

    it.skipIf(!runtimeAvailable("deno"))("reads stdin on Deno", () => {
        const code = buildSubmissionCode(USER_CODE);
        withTempDir((dir) => {
            writeFileSync(join(dir, "main.js"), code);
            const result = runFile("deno", ["run", "--allow-read", "main.js"], dir, "a\nb\n");
            expect(result.status, result.stderr).toBe(0);
            expect(result.stdout).toBe('"a\\nb\\n"\n');
        });
    });
});
