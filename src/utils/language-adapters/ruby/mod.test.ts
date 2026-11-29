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
    it("executes basic code, captures stdout, preserves top-level def/constants/__FILE__/$0, and does not treat stderr alone as RE", async () => {
        const res = await runCode(
            [
                "ANSWER = 42",
                "def add_one(x)",
                "  x + 1",
                "end",
                'puts "hello", add_one(ANSWER)',
                'print "world\\n"',
                'puts [__FILE__, $0].join("|")',
                '$stderr.puts "debug message"',
            ].join("\n"),
        );
        expect(res).toEqual({
            status: "ok",
            stdout: "hello\n43\nworld\n/main.rb|/main.rb\n",
        });
    }, 30_000);

    it("supports gets from stdin", async () => {
        const resGets = await runCode("a, b = gets.split.map(&:to_i)\nputs a + b", "12 30\n");
        expect(resGets).toEqual({ status: "ok", stdout: "42\n" });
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
    }, 30_000);

    it("handles exit and exit 1", async () => {
        expect(await runCode('puts "a"\nexit')).toEqual({ status: "ok", stdout: "a\n" });
        expect(await runCode("exit 1")).toEqual({ status: "RE", message: "Exited with code 1" });
    }, 30_000);

    it("supports Ruby standard libraries (set, prime, tsort, json, strscan, matrix)", async () => {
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
});
