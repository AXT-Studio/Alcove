import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { ensureLuacheckJson } from "../../../../../modules/build-luacheck";
import { analyze, complete, hover, init, signatureHelp, type Ctx } from "./mod";

const resolveLuaWasmRoot = (): string => {
    const candidates = [
        resolve(process.cwd(), ".build_cache"),
        resolve(process.cwd(), "dist/chrome-mv3"),
        resolve(process.cwd(), "dist/firefox-mv2"),
    ];
    for (const dir of candidates) {
        if (existsSync(resolve(dir, "wasm/lua.wasm"))) {
            return dir;
        }
    }
    return "";
};

describe("Lua IntelliSense adapter", () => {
    let ctx: Ctx;

    beforeAll(async () => {
        const rootFolderPath = resolveLuaWasmRoot();
        expect(rootFolderPath).not.toBe("");
        await ensureLuacheckJson(process.cwd());
        const res = await init({ rootFolderPath });
        expect(res.status).toBe("ok");
        if (res.status !== "ok") {
            throw new Error(res.message);
        }
        ctx = res.ctx;
    }, 30_000);

    it("returns zero diagnostics for valid Lua 5.4 code including <const> and trailing whitespace", async () => {
        const code = [
            "local x <const> = 42   ",
            "local function add(a, b)",
            "  return a + b",
            "end",
            "print(add(x, 1))",
        ].join("\n");
        const diags = await analyze(ctx, { code });
        expect(diags).toEqual([]);
    });

    it("reports syntax errors from lua.wasm --compile with line numbers", async () => {
        const code = ["local a = 1", "local x = ("].join("\n");
        const diags = await analyze(ctx, { code });
        expect(diags).toHaveLength(1);
        expect(diags[0]?.severity).toBe("error");
        expect(diags[0]?.source).toBe("lua");
        expect(diags[0]?.range.start.lineNumber).toBe(2);
    });

    it("reports luacheck warnings with accurate 1-based UTF-16 ranges across multibyte characters", async () => {
        const code = [
            'local label = "日本語😀"',
            "local unused_var = 10",
            'print(label); print("😀" .. unknown_global)',
        ].join("\n");
        const diags = await analyze(ctx, { code });
        const codes = diags.map((d) => d.code);
        expect(codes).toContain("W211");
        expect(codes).toContain("W113");

        const undefDiag = diags.find((d) => d.code === "W113")!;
        expect(undefDiag.severity).toBe("warning");
        expect(undefDiag.source).toBe("luacheck");
        expect(undefDiag.range.start.lineNumber).toBe(3);

        // W111 (setting non-standard global variable) should be reported as hint
        const globalSetCode = ['A, B = io.read("*n", "*n")', "print((A + B) ^ 2)"].join("\n");
        const globalSetDiags = await analyze(ctx, { code: globalSetCode });
        expect(globalSetDiags.some((d) => d.code === "W111" && d.severity === "hint")).toBe(true);

        // Verify the extracted UTF-16 substring matches "unknown_global"
        const line3 = code.split("\n")[2]!;
        const slice = line3.slice(undefDiag.range.start.column - 1, undefDiag.range.end.column - 1);
        expect(slice).toBe("unknown_global");
    });

    it("provides completions for standard modules, aliases, colon methods, locals, and suppresses inside comments/strings", async () => {
        const modCode = "local m = math\nm.fl";
        const modItems = await complete(ctx, { code: modCode, position: { lineNumber: 2, column: 5 } });
        expect(modItems.some((item) => item.label === "floor")).toBe(true);

        const strCode = 'local s = "abc"\ns:su';
        const strItems = await complete(ctx, { code: strCode, position: { lineNumber: 2, column: 5 } });
        expect(strItems.some((item) => item.label === "sub")).toBe(true);

        const fileCode = "io.stdin:re";
        const fileItems = await complete(ctx, { code: fileCode, position: { lineNumber: 1, column: 12 } });
        expect(fileItems.some((item) => item.label === "read")).toBe(true);

        const localCode = ["local function solve_case(n)", "  local ans = n * 2", "  return a", "end"].join("\n");
        const localItems = await complete(ctx, { code: localCode, position: { lineNumber: 3, column: 11 } });
        expect(localItems.some((item) => item.label === "ans")).toBe(true);

        const commentCode = "-- math.";
        expect(await complete(ctx, { code: commentCode, position: { lineNumber: 1, column: 9 } })).toEqual([]);

        const stringCode = '"math."';
        expect(await complete(ctx, { code: stringCode, position: { lineNumber: 1, column: 7 } })).toEqual([]);
    });

    it("provides hover information with accurate ranges for stdlib and local symbols", async () => {
        const code = ["local function helper(v)", "  return math.floor(v)", "end", "print(io.stdin:read())"].join("\n");

        const floorHover = await hover(ctx, { code, position: { lineNumber: 2, column: 16 } });
        expect(floorHover).not.toBeNull();
        expect(floorHover?.contents).toContain("math.floor(x)");
        expect(floorHover?.range).toEqual({
            start: { lineNumber: 2, column: 15 },
            end: { lineNumber: 2, column: 20 },
        });

        const readHover = await hover(ctx, { code, position: { lineNumber: 4, column: 17 } });
        expect(readHover).not.toBeNull();
        expect(readHover?.contents).toContain("file:read(...)");

        const helperHover = await hover(ctx, { code, position: { lineNumber: 1, column: 17 } });
        expect(helperHover).not.toBeNull();
        expect(helperHover?.contents).toContain("function helper(v)");
    });

    it("provides signature help with activeParameter tracking for stdlib, colon methods, and user functions", async () => {
        const sortCode = "table.sort(arr, ";
        const sortSig = await signatureHelp(ctx, { code: sortCode, position: { lineNumber: 1, column: 17 } });
        expect(sortSig).not.toBeNull();
        expect(sortSig?.activeParameter).toBe(1);
        expect(sortSig?.signatures[0]?.label).toBe("table.sort(list, comp?)");

        const subCode = 'local s = "hello"\ns:sub(1, ';
        const subSig = await signatureHelp(ctx, { code: subCode, position: { lineNumber: 2, column: 10 } });
        expect(subSig).not.toBeNull();
        expect(subSig?.signatures[0]?.label).toBe("s:sub(i, j?)");
        expect(subSig?.signatures[0]?.parameters.map((p) => p.label)).toEqual(["i", "j?"]);
        expect(subSig?.activeParameter).toBe(1);

        const userCode = ["local function foo(x, y)", "  return x + y", "end", "foo(10, "].join("\n");
        const userSig = await signatureHelp(ctx, { code: userCode, position: { lineNumber: 4, column: 9 } });
        expect(userSig).not.toBeNull();
        expect(userSig?.signatures[0]?.label).toBe("foo(x, y)");
        expect(userSig?.activeParameter).toBe(1);
    });
});
