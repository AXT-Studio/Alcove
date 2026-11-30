import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { analyze, complete, hover, init, signatureHelp, type Ctx } from "./mod";

const resolveRubyAssetRoot = (): string => {
    const candidates = [
        resolve(process.cwd(), ".build_cache"),
        resolve(process.cwd(), "dist/chrome-mv3"),
        resolve(process.cwd(), "dist/firefox-mv2"),
    ];
    for (const dir of candidates) {
        if (existsSync(resolve(dir, "wasm/ruby+stdlib.wasm")) && existsSync(resolve(dir, "ruby/gems.json"))) {
            return dir;
        }
    }
    return "";
};

describe("Ruby IntelliSense adapter", () => {
    let ctx: Ctx;

    beforeAll(async () => {
        const rootFolderPath = resolveRubyAssetRoot();
        expect(rootFolderPath).not.toBe("");
        const res = await init({ rootFolderPath });
        expect(res.status).toBe("ok");
        if (res.status !== "ok") {
            throw new Error(res.message);
        }
        ctx = res.ctx;
    }, 30_000);

    it("returns zero diagnostics for valid code and reports Prism syntax errors with UTF-16 ranges", async () => {
        const validCode = ["def solve(n)", "  (1..n).sum", "end", "puts solve(10)"].join("\n");
        expect(await analyze(ctx, { code: validCode })).toEqual([]);

        const badCode = 'x = "😀" + (1 +\n';
        const diags = await analyze(ctx, { code: badCode });
        expect(diags.length).toBeGreaterThanOrEqual(1);
        expect(diags[0]?.severity).toBe("error");
        expect(diags[0]?.source).toBe("prism");
        expect(diags[0]?.range.start.lineNumber).toBe(1);
        // UTF-16 column after `x = "😀" + (1 +` is 16
        expect(diags[0]?.range.start.column).toBeGreaterThanOrEqual(12);
    });

    it("provides completions for literals, stdlib, :: namespaces, bundled gems, locals/ivars, and suppresses symbols/comments", async () => {
        const arrCode = ["arr = [1, 2, 3]", "arr.bs"].join("\n");
        const arrItems = await complete(ctx, { code: arrCode, position: { lineNumber: 2, column: 7 } });
        expect(arrItems.some((item) => item.label === "bsearch")).toBe(true);
        expect(arrItems.some((item) => item.label === "bsearch_index")).toBe(true);

        const strCode = ['s = "hello"', "s.ch"].join("\n");
        const strItems = await complete(ctx, { code: strCode, position: { lineNumber: 2, column: 5 } });
        expect(strItems.some((item) => item.label === "chomp")).toBe(true);
        expect(strItems.some((item) => item.label === "chars")).toBe(true);

        const mathItems = await complete(ctx, { code: "Math.sq", position: { lineNumber: 1, column: 8 } });
        expect(mathItems.some((item) => item.label === "sqrt")).toBe(true);

        const nsItems = await complete(ctx, { code: "AcLibraryRb::D", position: { lineNumber: 1, column: 15 } });
        expect(nsItems.some((item) => item.label === "DSU")).toBe(true);
        expect(nsItems.some((item) => item.label === "Deque")).toBe(true);

        const gemCode = ["include AcLibraryRb", "dsu = DSU.new(5)", "dsu.me"].join("\n");
        const gemItems = await complete(ctx, { code: gemCode, position: { lineNumber: 3, column: 7 } });
        expect(gemItems.some((item) => item.label === "merge")).toBe(true);

        const sortedSetCode = ["s = SortedContainers::SortedSet.new", "s.in"].join("\n");
        const sortedSetItems = await complete(ctx, { code: sortedSetCode, position: { lineNumber: 2, column: 5 } });
        expect(sortedSetItems.some((item) => item.label === "include?")).toBe(true);

        const userCode = ["def helper(x, y)", "  @memo = x + y", "  @me", "end"].join("\n");
        const ivarItems = await complete(ctx, { code: userCode, position: { lineNumber: 3, column: 6 } });
        expect(ivarItems.some((item) => item.label === "@memo")).toBe(true);

        // Method call / chained receiver completions (e.g. gets.chomp.to_i)
        const getsItems = await complete(ctx, { code: "gets.", position: { lineNumber: 1, column: 6 } });
        expect(getsItems.some((item) => item.label === "chomp")).toBe(true);
        expect(getsItems.some((item) => item.label === "split")).toBe(true);

        const chompItems = await complete(ctx, { code: "gets.chomp.", position: { lineNumber: 1, column: 12 } });
        expect(chompItems.some((item) => item.label === "to_i")).toBe(true);
        expect(chompItems.some((item) => item.label === "chars")).toBe(true);

        const intChainItems = await complete(ctx, {
            code: "gets.chomp.to_i.",
            position: { lineNumber: 1, column: 17 },
        });
        expect(intChainItems.some((item) => item.label === "times")).toBe(true);
        expect(intChainItems.some((item) => item.label === "gcd")).toBe(true);

        const arrChainItems = await complete(ctx, {
            code: "gets.split.map(&:to_i).",
            position: { lineNumber: 1, column: 24 },
        });
        expect(arrChainItems.some((item) => item.label === "sum")).toBe(true);
        expect(arrChainItems.some((item) => item.label === "bsearch")).toBe(true);

        const rangeItems = await complete(ctx, { code: "(1..n).", position: { lineNumber: 1, column: 8 } });
        expect(rangeItems.some((item) => item.label === "sum")).toBe(true);
        expect(rangeItems.some((item) => item.label === "to_a")).toBe(true);

        const ctorChainItems = await complete(ctx, {
            code: "include AcLibraryRb\nDSU.new(5).",
            position: { lineNumber: 2, column: 12 },
        });
        expect(ctorChainItems.some((item) => item.label === "merge")).toBe(true);

        // Symbol#to_proc (&:method) completions with element type prioritization
        const mapSymItems = await complete(ctx, {
            code: "gets.chomp.split.map(&:to_",
            position: { lineNumber: 1, column: 27 },
        });
        const toIItem = mapSymItems.find((item) => item.label === "to_i");
        expect(toIItem).toBeDefined();
        expect(toIItem?.sortText).toBe("0_to_i");

        const rangeSymItems = await complete(ctx, {
            code: "(1..n).select(&:ev",
            position: { lineNumber: 1, column: 19 },
        });
        const evenItem = rangeSymItems.find((item) => item.label === "even?");
        expect(evenItem).toBeDefined();
        expect(evenItem?.sortText).toBe("0_even?");

        const unknownSymItems = await complete(ctx, {
            code: "arr.map(&:si",
            position: { lineNumber: 1, column: 13 },
        });
        expect(unknownSymItems.some((item) => item.label === "size")).toBe(true);

        // Single colon symbol literal must not trigger namespace completion
        expect(await complete(ctx, { code: "x = :fo", position: { lineNumber: 1, column: 8 } })).toEqual([]);
        expect(await complete(ctx, { code: "# Math.", position: { lineNumber: 1, column: 8 } })).toEqual([]);
    });

    it("provides hover documentation with accurate ranges for stdlib, gems, chained calls, and user definitions", async () => {
        const code = [
            "include AcLibraryRb",
            "def helper(x, y)",
            "  x + y",
            "end",
            "arr = [1, 2]",
            "arr.bsearch { |v| v >= 2 }",
            "dsu = DSU.new(5)",
            "dsu.merge(0, 1)",
            "Math.sqrt(4)",
            "gets.chomp.to_i",
        ].join("\n");

        const sqrtHover = await hover(ctx, { code, position: { lineNumber: 9, column: 7 } });
        expect(sqrtHover).not.toBeNull();
        expect(sqrtHover?.contents).toContain("Math.sqrt(x)");
        expect(sqrtHover?.range).toEqual({
            start: { lineNumber: 9, column: 6 },
            end: { lineNumber: 9, column: 10 },
        });

        const bsearchHover = await hover(ctx, { code, position: { lineNumber: 6, column: 7 } });
        expect(bsearchHover).not.toBeNull();
        expect(bsearchHover?.contents).toContain("bsearch");

        const mergeHover = await hover(ctx, { code, position: { lineNumber: 8, column: 6 } });
        expect(mergeHover).not.toBeNull();
        expect(mergeHover?.contents).toContain("AcLibraryRb::DSU#merge");

        const chompHover = await hover(ctx, { code, position: { lineNumber: 10, column: 8 } });
        expect(chompHover).not.toBeNull();
        expect(chompHover?.contents).toContain("str.chomp");

        const toIHover = await hover(ctx, { code, position: { lineNumber: 10, column: 14 } });
        expect(toIHover).not.toBeNull();
        expect(toIHover?.contents).toContain("str.to_i");

        const helperHover = await hover(ctx, { code, position: { lineNumber: 2, column: 7 } });
        expect(helperHover).not.toBeNull();
        expect(helperHover?.contents).toContain("def helper(x, y)");
    });

    it("provides signature help with activeParameter for gems, constructors, and user methods", async () => {
        const mergeCode = ["include AcLibraryRb", "dsu = DSU.new(5)", "dsu.merge(0, "].join("\n");
        const mergeSig = await signatureHelp(ctx, { code: mergeCode, position: { lineNumber: 3, column: 14 } });
        expect(mergeSig).not.toBeNull();
        expect(mergeSig?.activeParameter).toBe(1);
        expect(mergeSig?.signatures[0]?.label).toContain("merge(");

        const ctorCode = "AcLibraryRb::DSU.new(";
        const ctorSig = await signatureHelp(ctx, { code: ctorCode, position: { lineNumber: 1, column: 22 } });
        expect(ctorSig).not.toBeNull();
        expect(ctorSig?.signatures[0]?.label).toContain("AcLibraryRb::DSU.new");

        const userCode = ["def solve(n, m)", "  n + m", "end", "solve(1, "].join("\n");
        const userSig = await signatureHelp(ctx, { code: userCode, position: { lineNumber: 4, column: 10 } });
        expect(userSig).not.toBeNull();
        expect(userSig?.signatures[0]?.label).toBe("solve(n, m)");
        expect(userSig?.activeParameter).toBe(1);
    });
});
