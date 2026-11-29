import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { init, run } from "./mod";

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

const runCode = async (code: string, stdin = "") => {
    const rootFolderPath = resolveRubyAssetRoot();
    expect(rootFolderPath).not.toBe("");
    const initRes = await init(code, { rootFolderPath });
    if (initRes.status !== "ok") return initRes;
    return await run(initRes.ctx, stdin);
};

describe("Ruby language adapter", () => {
    it("executes basic code, captures stdout, and does not treat stderr alone as RE", async () => {
        const res = await runCode(['puts "hello", 42', 'print "world\\n"', '$stderr.puts "debug message"'].join("\n"));
        expect(res).toEqual({
            status: "ok",
            stdout: "hello\n42\nworld\n",
        });
    }, 30_000);

    it("supports gets, readlines, STDIN.read, $stdin.gets, ARGF.read, empty, no trailing newline, UTF-8, and >64KB stdin", async () => {
        const resGets = await runCode("a, b = gets.split.map(&:to_i)\nputs a + b", "12 30\n");
        expect(resGets).toEqual({ status: "ok", stdout: "42\n" });

        const resReadlines = await runCode("p readlines(chomp: true)", "first\nsecond");
        expect(resReadlines).toEqual({ status: "ok", stdout: '["first", "second"]\n' });

        const resStdinRead = await runCode("print STDIN.read", "a\nb");
        expect(resStdinRead).toEqual({ status: "ok", stdout: "a\nb" });

        const resDollarStdin = await runCode('a = $stdin.gets.chomp\nb = $stdin.gets\nputs "#{a}|#{b}"', "x\ny");
        expect(resDollarStdin).toEqual({ status: "ok", stdout: "x|y\n" });

        const resArgf = await runCode("data = ARGF.read\nputs [data.bytesize, data[-1]].join('|')", "日本語テスト😀");
        const expectedUtf8Bytes = new TextEncoder().encode("日本語テスト😀").length;
        expect(resArgf).toEqual({ status: "ok", stdout: `${expectedUtf8Bytes}|😀\n` });

        const resEmpty = await runCode("p STDIN.read", "");
        expect(resEmpty).toEqual({ status: "ok", stdout: '""\n' });

        const largePayload = "あいうえお12345\n".repeat(6000);
        const expectedLargeBytes = new TextEncoder().encode(largePayload).length;
        const resLarge = await runCode(
            'data = STDIN.read\nputs "#{data.bytesize} #{data.end_with?("12345\\n")}"',
            largePayload,
        );
        expect(resLarge).toEqual({ status: "ok", stdout: `${expectedLargeBytes} true\n` });
    }, 30_000);

    it("preserves top-level def/constants, __FILE__, and $0", async () => {
        const res = await runCode(
            ["ANSWER = 42", "def add_one(x)", "  x + 1", "end", 'puts [add_one(ANSWER), __FILE__, $0].join("|")'].join(
                "\n",
            ),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "43|/main.rb|/main.rb\n",
        });
    }, 30_000);

    it("reports CE in init() for syntax errors with /main.rb location", async () => {
        const rootFolderPath = resolveRubyAssetRoot();
        expect(rootFolderPath).not.toBe("");

        const syntaxRes = await init("puts(", { rootFolderPath });
        expect(syntaxRes.status).toBe("CE");
        if (syntaxRes.status === "CE") {
            expect(syntaxRes.message).toContain("/main.rb:1:");
            expect(syntaxRes.message).toContain("SyntaxError");
        }
    }, 30_000);

    it("reports RE with clean /main.rb traceback (without internal wrapper frames)", async () => {
        const zeroDiv = await runCode(["def f", "  1 / 0", "end", "f"].join("\n"));
        expect(zeroDiv.status).toBe("RE");
        if (zeroDiv.status === "RE") {
            expect(zeroDiv.message).toContain("ZeroDivisionError");
            expect(zeroDiv.message).toContain("/main.rb:2:in 'Object#f'");
            expect(zeroDiv.message).toContain("/main.rb:4:in '<main>'");
            expect(zeroDiv.message).not.toContain("AlcoveRuntime");
            expect(zeroDiv.message).not.toContain("(eval");
        }

        const nameErr = await runCode("puts unknown_var");
        expect(nameErr.status).toBe("RE");
        if (nameErr.status === "RE") {
            expect(nameErr.message).toContain("NameError");
            expect(nameErr.message).toContain("/main.rb:1:");
        }

        const runtimeErr = await runCode('raise "boom"');
        expect(runtimeErr.status).toBe("RE");
        if (runtimeErr.status === "RE") {
            expect(runtimeErr.message).toContain("RuntimeError: boom");
            expect(runtimeErr.message).toContain("/main.rb:1:");
        }
    }, 30_000);

    it("handles exit, exit 0, exit true, exit 1, exit false, and abort", async () => {
        expect(await runCode('puts "a"\nexit')).toEqual({ status: "ok", stdout: "a\n" });
        expect(await runCode('puts "b"\nexit 0')).toEqual({ status: "ok", stdout: "b\n" });
        expect(await runCode('puts "c"\nexit true')).toEqual({ status: "ok", stdout: "c\n" });

        expect(await runCode("exit 1")).toEqual({ status: "RE", message: "Exited with code 1" });
        expect(await runCode("exit false")).toEqual({ status: "RE", message: "Exited with code 1" });

        const abortRes = await runCode('abort "bad"');
        expect(abortRes.status).toBe("RE");
        if (abortRes.status === "RE") {
            expect(abortRes.message).toContain("bad");
        }
    }, 30_000);

    it("supports Ruby standard libraries (set, prime, tsort, json, strscan, matrix, bigdecimal)", async () => {
        const res = await runCode(
            [
                'require "set"',
                'require "prime"',
                'require "tsort"',
                'require "json"',
                'require "strscan"',
                'require "matrix"',
                "s = Set[3, 1, 2]",
                "j = JSON.parse('{\"ok\":true}')",
                'sc = StringScanner.new("abc123")',
                "sc.scan(/[a-z]+/)",
                "m = Matrix[[1, 2], [3, 4]]",
                "puts [s.size, Prime.prime?(7), j['ok'], sc.rest, m.determinant].join('|')",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "3|true|true|123|-2\n",
        });

        const bigDecimalRes = await runCode('require "bigdecimal"\nputs BigDecimal("0.1") + BigDecimal("0.2")');
        expect(bigDecimalRes.status).toBe("RE");
        if (bigDecimalRes.status === "RE") {
            expect(bigDecimalRes.message).toContain("LoadError");
        }
    }, 30_000);

    it("loads and runs all bundled pure-Ruby gems offline", async () => {
        const res = await runCode(
            [
                'require "ac-library-rb/dsu"',
                'require "sorted_containers"',
                'require "bitarray"',
                'require "rgl/adjacency"',
                'require "rgl/dijkstra"',
                'require "faster_prime"',
                "dsu = AcLibraryRb::DSU.new(3)",
                "dsu.merge(0, 1)",
                "sa = SortedContainers::SortedArray.new([3, 1, 2])",
                "ba = BitArray.new(8)",
                "ba[2] = 1",
                "g = RGL::DirectedAdjacencyGraph[1, 2, 2, 3]",
                "weights = { [1, 2] => 4, [2, 3] => 5 }",
                "path = g.dijkstra_shortest_path(weights, 1, 3)",
                "puts [dsu.same?(0, 1), dsu.same?(0, 2), sa[0], ba[2], g.num_edges, path.join('-'), 13.prime?].join('|')",
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "true|false|1|1|2|1-2-3|true\n",
        });
    }, 60_000);

    it("reports LoadError (RE) for unbundled C-extension gems such as rbtree", async () => {
        const res = await runCode('require "rbtree"');
        expect(res.status).toBe("RE");
        if (res.status === "RE") {
            expect(res.message).toContain("LoadError");
        }
    }, 30_000);
});
