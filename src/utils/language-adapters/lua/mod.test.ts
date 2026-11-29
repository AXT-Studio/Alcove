import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { init, run } from "./mod";

const resolveLuaAssetRoot = (): string => {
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

const runCode = async (code: string, stdin = "") => {
    const rootFolderPath = resolveLuaAssetRoot();
    expect(rootFolderPath).not.toBe("");
    const initRes = await init(code, { rootFolderPath });
    if (initRes.status !== "ok") return initRes;
    return await run(initRes.ctx, stdin);
};

describe("Lua language adapter", () => {
    it("executes basic code, captures stdout, and does not treat stderr alone as RE", async () => {
        const res = await runCode(
            ['print("hello", 42)', 'io.write("world\\n")', 'io.stderr:write("debug message\\n")'].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "hello\t42\nworld\n",
        });
    });

    it("supports io.read(*n/*l/*a), io.lines(), io.stdin:read(), empty, no trailing newline, UTF-8, and >64KB stdin", async () => {
        const resNumbers = await runCode(['local a, b = io.read("*n", "*n")', "print(a + b)"].join("\n"), "12 30\n");
        expect(resNumbers).toEqual({ status: "ok", stdout: "42\n" });

        const resLinesRead = await runCode(
            ['local a = io.read("*l")', 'local b = io.read("*l")', 'print(a .. "|" .. b)'].join("\n"),
            "first\nsecond",
        );
        expect(resLinesRead).toEqual({ status: "ok", stdout: "first|second\n" });

        const resAll = await runCode('io.write(io.read("*a"))', "a\nb");
        expect(resAll).toEqual({ status: "ok", stdout: "a\nb" });

        const resLinesIter = await runCode(
            [
                "local out = {}",
                "for line in io.lines() do",
                "  out[#out + 1] = line",
                "end",
                'print(table.concat(out, ","))',
            ].join("\n"),
            "x\ny\nz",
        );
        expect(resLinesIter).toEqual({ status: "ok", stdout: "x,y,z\n" });

        const resStdinRead = await runCode(
            ['local data = io.stdin:read("*a")', "print(#data, data:sub(-4))"].join("\n"),
            "日本語テスト😀",
        );
        const expectedUtf8Bytes = new TextEncoder().encode("日本語テスト😀").length;
        expect(resStdinRead).toEqual({ status: "ok", stdout: `${expectedUtf8Bytes}\t😀\n` });

        const resEmpty = await runCode('print(io.read("*a") == "")', "");
        expect(resEmpty).toEqual({ status: "ok", stdout: "true\n" });

        const largePayload = "あいうえお12345\n".repeat(6000);
        const expectedLargeBytes = new TextEncoder().encode(largePayload).length;
        const resLarge = await runCode(
            ['local data = io.read("*a")', 'print(#data, data:sub(-6) == "12345\\n")'].join("\n"),
            largePayload,
        );
        expect(resLarge).toEqual({ status: "ok", stdout: `${expectedLargeBytes}\ttrue\n` });
    });

    it("reports CE in init() for syntax errors with /main.lua location", async () => {
        const rootFolderPath = resolveLuaAssetRoot();
        expect(rootFolderPath).not.toBe("");

        const syntaxRes = await init("local x = (", { rootFolderPath });
        expect(syntaxRes.status).toBe("CE");
        if (syntaxRes.status === "CE") {
            expect(syntaxRes.message).toContain("/main.lua:");
        }
    });

    it("reports RE with /main.lua traceback preserving line numbers across compiled bytecode", async () => {
        const errRes = await runCode(["local function f()", '  error("boom")', "end", "f()"].join("\n"));
        expect(errRes.status).toBe("RE");
        if (errRes.status === "RE") {
            expect(errRes.message).toContain("/main.lua:2:");
            expect(errRes.message).toContain("boom");
        }

        const undefRes = await runCode(["local a = 1", "unknown_func()"].join("\n"));
        expect(undefRes.status).toBe("RE");
        if (undefRes.status === "RE") {
            expect(undefRes.message).toContain("/main.lua:2:");
        }

        const divZeroRes = await runCode(["local x = 1", "print(x // 0)"].join("\n"));
        expect(divZeroRes.status).toBe("RE");
        if (divZeroRes.status === "RE") {
            expect(divZeroRes.message).toContain("/main.lua:2:");
        }
    });

    it("supports pcall, xpcall, nested pcall, and coroutines", async () => {
        const res = await runCode(
            [
                "local ok1, err1 = pcall(function()",
                "  local ok2, err2 = pcall(error, 'inner')",
                "  assert(not ok2 and err2:find('inner'))",
                "  error('outer')",
                "end)",
                "local ok3, res3 = xpcall(function() error('xboom') end, function(e) return 'handled:' .. e end)",
                "local co = coroutine.create(function(v)",
                "  coroutine.yield(v + 1)",
                "  return v + 2",
                "end)",
                "local c1, v1 = coroutine.resume(co, 10)",
                "local c2, v2 = coroutine.resume(co)",
                "print(ok1, err1:find('outer') ~= nil, ok3, res3:find('handled:') ~= nil, c1, v1, c2, v2)",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "false\ttrue\tfalse\ttrue\ttrue\t11\ttrue\t12\n",
        });
    });

    it("handles os.exit semantics and flushes stdout before exiting", async () => {
        expect(await runCode('print("a")\nos.exit()')).toEqual({ status: "ok", stdout: "a\n" });
        expect(await runCode('print("b")\nos.exit(0)')).toEqual({ status: "ok", stdout: "b\n" });
        expect(await runCode('print("c")\nos.exit(true)')).toEqual({ status: "ok", stdout: "c\n" });

        const exitOne = await runCode("os.exit(1)");
        expect(exitOne).toEqual({ status: "RE", message: "Exited with code 1" });

        const exitFalse = await runCode("os.exit(false)");
        expect(exitFalse).toEqual({ status: "RE", message: "Exited with code 1" });
    });

    it("provides 64-bit integers and standard math/os utilities", async () => {
        const res = await runCode(
            [
                "math.randomseed(42)",
                "local r = math.random(1, 10)",
                "local c = os.clock()",
                "local t = os.time()",
                "print(math.maxinteger == (1 << 63) - 1, math.mininteger == -(1 << 63), r >= 1 and r <= 10, c >= 0, type(t))",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "true\ttrue\ttrue\ttrue\tnumber\n",
        });
    });

    it("supports deep non-tail and tail recursion", async () => {
        const res = await runCode(
            [
                "local function sum_non_tail(n)",
                "  if n == 0 then return 0 end",
                "  return n + sum_non_tail(n - 1)",
                "end",
                "local function sum_tail(n, acc)",
                "  if n == 0 then return acc end",
                "  return sum_tail(n - 1, acc + n)",
                "end",
                "print(sum_non_tail(5000), sum_tail(100000, 0))",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "12502500\t5000050000\n",
        });
    });

    it("handles unsupported OS APIs safely without crashing", async () => {
        const res = await runCode(
            [
                'local exec_ok = os.execute("echo hi")',
                'local popen_ok, popen_err = pcall(io.popen, "echo hi")',
                "print(exec_ok == nil or exec_ok == false, popen_ok, type(popen_err))",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "true\tfalse\tstring\n",
        });
    });
});
