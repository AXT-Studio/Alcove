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
    it("executes basic code, captures stdout, and does not treat stderr alone as RE", async () => {
        const res = await runCode(
            ["import sys", "print('hello', 42)", "sys.stderr.write('debug message\\n')"].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "hello 42\n",
        });
    }, 30_000);

    it("supports input(), sys.stdin.read(), readline(), buffer.read(), open(0), empty, no trailing newline, UTF-8, and >64KB stdin", async () => {
        const resInput = await runCode("a = input()\nb = input()\nprint(f'{a}|{b}')", "first\nsecond");
        expect(resInput).toEqual({ status: "ok", stdout: "first|second\n" });

        const resRead = await runCode("import sys\nprint(repr(sys.stdin.read()))", "a\nb");
        expect(resRead).toEqual({ status: "ok", stdout: "'a\\nb'\n" });

        const resReadline = await runCode(
            "import sys\nprint(repr(sys.stdin.readline()))\nprint(repr(sys.stdin.readline()))",
            "line1\nline2",
        );
        expect(resReadline).toEqual({ status: "ok", stdout: "'line1\\n'\n'line2'\n" });

        const resBuffer = await runCode(
            "import sys\nprint(sys.stdin.buffer.read().decode('utf-8'))",
            "日本語テスト😀\n2行目",
        );
        expect(resBuffer).toEqual({ status: "ok", stdout: "日本語テスト😀\n2行目\n" });

        const resOpen0 = await runCode("print(repr(open(0, encoding='utf-8').read()))", "via open 0");
        expect(resOpen0).toEqual({ status: "ok", stdout: "'via open 0'\n" });

        const resEmpty = await runCode("import sys\nprint(repr(sys.stdin.read()))", "");
        expect(resEmpty).toEqual({ status: "ok", stdout: "''\n" });

        const largePayload = "あいうえお12345\n".repeat(6000);
        const resLarge = await runCode(
            "import sys\ndata = sys.stdin.read()\nprint(len(data), data.endswith('12345\\n'))",
            largePayload,
        );
        expect(resLarge).toEqual({ status: "ok", stdout: `${largePayload.length} True\n` });
    }, 30_000);

    it("reports CE in init() for SyntaxError, IndentationError, and TabError with /main.py location", async () => {
        const syntaxRes = await init("x = (\n", { rootFolderPath: "" });
        expect(syntaxRes.status).toBe("CE");
        if (syntaxRes.status === "CE") {
            expect(syntaxRes.message).toContain('/main.py"');
            expect(syntaxRes.message).toContain("SyntaxError");
        }

        const indentRes = await init("def f():\nreturn 1\n", { rootFolderPath: "" });
        expect(indentRes.status).toBe("CE");
        if (indentRes.status === "CE") {
            expect(indentRes.message).toContain("IndentationError");
        }

        const tabRes = await init("def f():\n        x = 1\n\ty = 2\n", { rootFolderPath: "" });
        expect(tabRes.status).toBe("CE");
        if (tabRes.status === "CE") {
            expect(tabRes.message).toContain("TabError");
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

        const nameErr = await runCode("print(unknown_var)");
        expect(nameErr.status).toBe("RE");
        if (nameErr.status === "RE") {
            expect(nameErr.message).toContain("NameError");
        }

        const indexErr = await runCode("arr = [1]\nprint(arr[5])");
        expect(indexErr.status).toBe("RE");
        if (indexErr.status === "RE") {
            expect(indexErr.message).toContain("IndexError");
        }
    }, 30_000);

    it("handles SystemExit according to CPython semantics", async () => {
        expect(await runCode("import sys\nprint('a')\nsys.exit()")).toEqual({ status: "ok", stdout: "a\n" });
        expect(await runCode("import sys\nprint('b')\nsys.exit(0)")).toEqual({ status: "ok", stdout: "b\n" });
        expect(await runCode("print('c')\nexit()")).toEqual({ status: "ok", stdout: "c\n" });
        expect(await runCode("print('d')\nquit()")).toEqual({ status: "ok", stdout: "d\n" });

        const exitOne = await runCode("import sys\nsys.exit(1)");
        expect(exitOne.status).toBe("RE");
        if (exitOne.status === "RE") {
            expect(exitOne.message).toBe("Exited with code 1");
            expect(exitOne.message).not.toContain("Traceback");
        }

        const exitStr = await runCode("import sys\nsys.exit('bad')");
        expect(exitStr.status).toBe("RE");
        if (exitStr.status === "RE") {
            expect(exitStr.message).toBe("bad");
            expect(exitStr.message).not.toContain("Traceback");
        }
    }, 30_000);

    it("disables int_max_str_digits limit and preserves __name__ and clean globals()", async () => {
        const res = await runCode(
            [
                "n = int('9' * 10000)",
                "s = str(10 ** 10000)",
                "user_keys = [k for k in globals().keys() if k.startswith('__alcove')]",
                "print(__name__, len(str(n)), len(s), user_keys)",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "__main__ 10000 10001 []\n",
        });
    }, 30_000);

    it("does not trigger package loading from comments or strings", async () => {
        const res = await runCode(
            ["# import numpy as np", 'text = "import numpy\\nimport scipy"', "print('ok')"].join("\n"),
        );
        expect(res).toEqual({ status: "ok", stdout: "ok\n" });
    }, 30_000);

    it("reports ModuleNotFoundError for non-allowlisted packages such as scipy", async () => {
        const res = await runCode("import scipy");
        expect(res.status).toBe("RE");
        if (res.status === "RE") {
            expect(res.message).toContain("ModuleNotFoundError");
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
