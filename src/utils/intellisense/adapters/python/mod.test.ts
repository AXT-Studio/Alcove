import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { analyze, complete, hover, init, signatureHelp, type Ctx } from "./mod";

const resolvePythonAssetRoot = (): string => {
    const candidates = [
        resolve(process.cwd(), ".build_cache"),
        resolve(process.cwd(), "dist/chrome-mv3"),
        resolve(process.cwd(), "dist/firefox-mv2"),
    ];
    for (const dir of candidates) {
        if (existsSync(resolve(dir, "pyodide/jedi-0.19.2-py2.py3-none-any.whl"))) {
            return dir;
        }
    }
    return "";
};

describe("Python IntelliSense adapter", () => {
    let ctx: Ctx;

    beforeAll(async () => {
        const rootFolderPath = resolvePythonAssetRoot();
        expect(rootFolderPath).not.toBe("");
        const res = await init({ rootFolderPath });
        expect(res.status).toBe("ok");
        if (res.status !== "ok") {
            throw new Error(res.message);
        }
        ctx = res.ctx;
    }, 30_000);

    it("returns zero diagnostics for valid code and reports SyntaxError with 1-based UTF-16 range", async () => {
        const validCode = ["import math", "def solve(n: int) -> int:", "    return math.isqrt(n)"].join("\n");
        expect(await analyze(ctx, { code: validCode })).toEqual([]);

        // "😀" (UTF-16 length 2, codepoint length 1) precedes the unclosed "("
        const badCode = 'x = "😀" + (1 +\n';
        const diags = await analyze(ctx, { code: badCode });
        expect(diags).toHaveLength(1);
        expect(diags[0]?.severity).toBe("error");
        expect(diags[0]?.source).toBe("python");
        expect(diags[0]?.range.start.lineNumber).toBe(1);
        // UTF-16 column of "(" in `x = "😀" + (1 +`: 0-based UTF-16 index is 11 -> 1-based col 12
        expect(diags[0]?.range.start.column).toBe(12);
    });

    it("provides completions for stdlib, local inference, bundled packages, filters dunders, and suppresses inside comments", async () => {
        const mathCode = ["import math", "math.fl"].join("\n");
        const mathItems = await complete(ctx, { code: mathCode, position: { lineNumber: 2, column: 8 } });
        expect(mathItems.some((item) => item.label === "floor")).toBe(true);

        const listCode = ["a = [1, 2]", "a.ap"].join("\n");
        const listItems = await complete(ctx, { code: listCode, position: { lineNumber: 2, column: 5 } });
        expect(listItems.some((item) => item.label === "append")).toBe(true);

        // Dunder attributes are hidden unless prefix starts with "__"
        const dunderHidden = await complete(ctx, { code: "a = [1, 2]\na.", position: { lineNumber: 2, column: 3 } });
        expect(dunderHidden.some((item) => item.label === "__add__")).toBe(false);

        const aclCode = ["from atcoder.dsu import DSU", "d = DSU(5)", "d.m"].join("\n");
        const aclItems = await complete(ctx, { code: aclCode, position: { lineNumber: 3, column: 4 } });
        expect(aclItems.some((item) => item.label === "merge")).toBe(true);

        const scCode = ["from sortedcontainers import SortedList", "sl = SortedList()", "sl.bi"].join("\n");
        const scItems = await complete(ctx, { code: scCode, position: { lineNumber: 3, column: 6 } });
        expect(scItems.some((item) => item.label === "bisect_left")).toBe(true);

        // Emoji on same line checks UTF-16 -> codepoint column conversion
        const emojiCode = 'import math\n_ = "😀"; math.fl';
        const emojiItems = await complete(ctx, { code: emojiCode, position: { lineNumber: 2, column: 18 } });
        expect(emojiItems.some((item) => item.label === "floor")).toBe(true);

        expect(await complete(ctx, { code: "# math.", position: { lineNumber: 1, column: 8 } })).toEqual([]);
    });

    it("provides hover documentation with accurate user-code range", async () => {
        const code = ["import math", "val = math.floor(3.14)"].join("\n");
        const info = await hover(ctx, { code, position: { lineNumber: 2, column: 13 } });
        expect(info).not.toBeNull();
        expect(info?.contents).toContain("floor");
        expect(info?.range).toEqual({
            start: { lineNumber: 2, column: 12 },
            end: { lineNumber: 2, column: 17 },
        });
    });

    it("provides signature help with activeParameter for stdlib and user-defined functions", async () => {
        const bisectCode = ["import bisect", "a = [1, 2, 3]", "bisect.bisect_left(a, "].join("\n");
        const bisectSig = await signatureHelp(ctx, { code: bisectCode, position: { lineNumber: 3, column: 23 } });
        expect(bisectSig).not.toBeNull();
        expect(bisectSig?.activeParameter).toBe(1);
        expect(bisectSig?.signatures[0]?.label).toContain("bisect_left");
        expect(bisectSig?.signatures[0]?.parameters.length).toBeGreaterThanOrEqual(2);

        const userCode = ["def foo(x, y):", "    return x + y", "foo(10, "].join("\n");
        const userSig = await signatureHelp(ctx, { code: userCode, position: { lineNumber: 3, column: 9 } });
        expect(userSig).not.toBeNull();
        expect(userSig?.activeParameter).toBe(1);
        expect(userSig?.signatures[0]?.label).toContain("foo(");
    });
});
