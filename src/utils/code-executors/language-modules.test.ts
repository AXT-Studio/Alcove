import { describe, expect, it } from "vite-plus/test";
import { disposeCtx, prepare, run, type Ctx } from "./language-modules";

const usePrepared = async (
    code: string,
    fnName: string,
    isStrict: boolean,
    body: (ctx: Ctx) => Promise<void>,
): Promise<void> => {
    const prepared = await prepare(code, fnName, isStrict);
    expect(prepared.succeed, prepared.succeed ? "" : prepared.errorMessage).toBe(true);
    if (!prepared.succeed) return;
    try {
        await body(prepared.ctx);
    } finally {
        disposeCtx(prepared.ctx);
    }
};

describe("language modules", () => {
    it("runs generator, solution, and judge functions", async () => {
        await usePrepared("const gen = (): string => 'case';\n", "gen", true, async (ctx) => {
            await expect(run(ctx, [])).resolves.toEqual({ succeed: true, returnValue: "case" });
        });
        await usePrepared("const sol = (input: string): string => input.trim();\n", "sol", true, async (ctx) => {
            await expect(run(ctx, ["  5  "])).resolves.toEqual({ succeed: true, returnValue: "5" });
        });
        await usePrepared(
            "const jdg = (input: string, actual: string, expected: string): boolean => actual === expected;\n",
            "jdg",
            true,
            async (ctx) => {
                await expect(run(ctx, ["in", "yes", "yes"])).resolves.toEqual({ succeed: true, returnValue: true });
                await expect(run(ctx, ["in", "no", "yes"])).resolves.toEqual({ succeed: true, returnValue: false });
            },
        );
    }, 30_000);

    it("uses strict mode only when asked", async () => {
        const strict = await prepare("const sol = (input) => input;\n", "sol", true);
        expect(strict.succeed).toBe(false);
        if (!strict.succeed) expect(strict.errorMessage).toContain("implicitly has an 'any' type");

        await usePrepared("const sol = (input) => input;\n", "sol", false, async (ctx) => {
            await expect(run(ctx, ["abc"])).resolves.toEqual({ succeed: true, returnValue: "abc" });
        });
    }, 30_000);

    it("reports type errors, syntax errors, and a missing function as compile failures", async () => {
        const typed = await prepare("const sol = (input: string): string => 1;\n", "sol", false);
        expect(typed.succeed).toBe(false);
        if (!typed.succeed) expect(typed.errorMessage).toContain("TS2322");

        const syntax = await prepare("const sol = (input: string) => {\n", "sol", false);
        expect(syntax.succeed).toBe(false);
        if (!syntax.succeed) expect(syntax.errorMessage).toContain("'}' expected");

        const missing = await prepare("const other = (): string => 'x';\n", "sol", false);
        expect(missing.succeed).toBe(false);
        if (!missing.succeed) expect(missing.errorMessage).toContain("sol");
    }, 30_000);

    it("restores TypeScript line and column for runtime errors", async () => {
        const code = "const sol = (input: string): string => {\n    throw new Error('boom');\n};\n";
        await usePrepared(code, "sol", true, async (ctx) => {
            const result = await run(ctx, ["x"]);
            expect(result.succeed).toBe(false);
            if (result.succeed) return;
            expect(result.errorMessage).toContain("Error: boom");
            expect(result.errorMessage).toContain("user.ts:2:");
        });
    }, 30_000);
});
