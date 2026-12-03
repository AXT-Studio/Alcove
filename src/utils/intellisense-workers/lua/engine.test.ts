import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { MarkerSeverity, type WorkerAPI } from "../protocol";
import { createLuaWorkerApi } from "./engine";

describe("Lua IntelliSense Worker Engine", () => {
    let api: WorkerAPI;

    beforeAll(async () => {
        api = createLuaWorkerApi();
        const root = resolve(process.cwd(), ".build_cache");
        const res = await api.init(root);
        expect(res).toEqual({ status: "ok" });
    }, 30_000);

    it("detects syntax errors via lua.wasm --compile and lint warnings via luacheck", async () => {
        const syntaxErr = await api.diagnose("local x = \n");
        expect(syntaxErr).toHaveLength(1);
        expect(syntaxErr[0]?.severity).toBe(MarkerSeverity.Error);
        expect(syntaxErr[0]?.source).toBe("lua");

        const lintWarns = await api.diagnose('local unused = "あ"\nprint(unknown_var)\n');
        expect(lintWarns.some((m) => m.source === "luacheck" && m.severity === MarkerSeverity.Warning)).toBe(true);
    });

    it("provides completion, hover, and signatureHelp for stdlib and locals", async () => {
        const code = ["local function add(a, b)", "  return a + b", "end", "local m = math", "m.fl", "add(1, 2)"].join(
            "\n",
        );

        const completions = await api.complete(code, { lineNumber: 5, column: 5 }, ".");
        expect(completions.some((c) => c.label === "floor")).toBe(true);

        const hover = await api.hover(code, { lineNumber: 6, column: 2 });
        expect(hover).not.toBeNull();
        expect(hover?.contents[0]?.value).toContain("add(a, b)");

        const sig = await api.signatureHelp(code, { lineNumber: 6, column: 8 }, ",");
        expect(sig).not.toBeNull();
        expect(sig?.signatures[0]?.label).toBe("add(a, b)");
        expect(sig?.activeParameter).toBe(1);
    });
});
