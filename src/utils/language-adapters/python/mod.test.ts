import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { init, run } from "./mod";

const resolvePyodideAssetDir = (): string => {
    const candidates = [
        resolve(process.cwd(), "dist/chrome-mv3/pyodide"),
        resolve(process.cwd(), "dist/firefox-mv2/pyodide"),
    ];
    for (const dir of candidates) {
        if (existsSync(resolve(dir, "ac_library_python-0.1.0-py3-none-any.whl"))) {
            return dir;
        }
    }
    return "";
};

const runCode = async (code: string, stdin = "", rootFolderPath = "") => {
    const initRes = await init(code, { rootFolderPath });
    if (initRes.status !== "ok") return initRes;
    try {
        return await run(initRes.ctx, stdin);
    } finally {
        initRes.ctx.internalGlobals.destroy();
    }
};

describe("Python language adapter", () => {
    it("executes basic code, captures stdout, disables int_max_str_digits, and does not treat stderr alone as RE", async () => {
        const res = await runCode(
            [
                "import sys",
                "n = int('9' * 10000)",
                "s = str(10 ** 10000)",
                "print('hello', 42, len(str(n)), len(s))",
                "sys.stderr.write('debug message\\n')",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "hello 42 10000 10001\n",
        });
    }, 30_000);

    it("supports input() from stdin", async () => {
        const resInput = await runCode("a = input()\nb = input()\nprint(f'{a}|{b}')", "first\nsecond");
        expect(resInput).toEqual({ status: "ok", stdout: "first|second\n" });
    }, 30_000);

    it("reports CE in init() for SyntaxError with /main.py location", async () => {
        const syntaxRes = await init("x = (\n", { rootFolderPath: "" });
        expect(syntaxRes.status).toBe("CE");
        if (syntaxRes.status === "CE") {
            expect(syntaxRes.message).toContain('/main.py"');
            expect(syntaxRes.message).toContain("SyntaxError");
        }
    }, 30_000);

    it("reports RE with clean /main.py traceback (without internal wrapper frames)", async () => {
        const zeroDiv = await runCode("def f():\n    return 1 // 0\nf()");
        expect(zeroDiv.status).toBe("RE");
        if (zeroDiv.status === "RE") {
            expect(zeroDiv.message).toContain('File "/main.py", line 3, in <module>');
            expect(zeroDiv.message).toContain('File "/main.py", line 2, in f');
            expect(zeroDiv.message).toContain("ZeroDivisionError");
            expect(zeroDiv.message).not.toContain('File "<exec>"');
            expect(zeroDiv.message).not.toContain('File "<string>"');
        }
    }, 30_000);

    it("handles exit() and sys.exit(1) according to CPython semantics", async () => {
        expect(await runCode("print('c')\nexit()")).toEqual({ status: "ok", stdout: "c\n" });

        const exitOne = await runCode("import sys\nsys.exit(1)");
        expect(exitOne.status).toBe("RE");
        if (exitOne.status === "RE") {
            expect(exitOne.message).toBe("Exited with code 1");
            expect(exitOne.message).not.toContain("Traceback");
        }
    }, 30_000);

    it("loads and runs all 4 allowlisted libraries offline from bundled assets", async () => {
        const assetDir = resolvePyodideAssetDir();
        expect(assetDir).not.toBe("");

        const res = await runCode(
            [
                "from atcoder.dsu import DSU",
                "from sortedcontainers import SortedList",
                "from more_itertools import distinct_permutations",
                "import numpy as np",
                "d = DSU(3)",
                "d.merge(0, 1)",
                "sl = SortedList([3, 1, 2])",
                "perms = list(distinct_permutations([1, 1, 2]))",
                "arr = np.array([1, 2, 3])",
                "print(d.same(0, 1), d.same(0, 2), list(sl), len(perms), int(arr.sum()))",
            ].join("\n"),
            "",
            assetDir,
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "True False [1, 2, 3] 3 6\n",
        });
    }, 60_000);
});
