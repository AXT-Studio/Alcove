import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { MarkerSeverity, type WorkerAPI } from "../protocol";
import { createRubyWorkerApi } from "./engine";

describe("Ruby IntelliSense Worker Engine", () => {
    let api: WorkerAPI;

    beforeAll(async () => {
        api = createRubyWorkerApi();
        const root = resolve(process.cwd(), ".build_cache");
        const res = await api.init(root);
        expect(res).toEqual({ status: "ok" });
    }, 30_000);

    it("detects syntax errors via Prism with UTF-16 columns", async () => {
        const code = 's = "あいう"\ndef foo(\n';
        const markers = await api.diagnose(code);
        expect(markers.length).toBeGreaterThan(0);
        expect(markers[0]?.severity).toBe(MarkerSeverity.Error);
        expect(markers[0]?.source).toBe("prism");
    });

    it("provides chained completion, &:method completion, and bundled gem completion", async () => {
        const chainCode = "gets.chomp.split.";
        const chainItems = await api.complete(chainCode, { lineNumber: 1, column: chainCode.length + 1 }, ".");
        expect(chainItems.some((c) => c.label === "map")).toBe(true);

        const ampCode = "gets.split.map(&:to_";
        const ampItems = await api.complete(ampCode, { lineNumber: 1, column: ampCode.length + 1 }, ":");
        expect(ampItems.some((c) => c.label === "to_i")).toBe(true);

        const gemCode = ['require "ac-library-rb/dsu"', "include AcLibraryRb", "dsu = DSU.new(5)", "dsu."].join("\n");
        const gemItems = await api.complete(gemCode, { lineNumber: 4, column: 5 }, ".");
        expect(gemItems.some((c) => c.label === "merge")).toBe(true);

        const sigCode = [
            'require "ac-library-rb/dsu"',
            "include AcLibraryRb",
            "dsu = DSU.new(5)",
            "dsu.merge(1, 2)",
        ].join("\n");
        const sig = await api.signatureHelp(sigCode, { lineNumber: 4, column: 14 }, ",");
        expect(sig).not.toBeNull();
        expect(sig?.signatures[0]?.label).toContain("DSU#merge");
        expect(sig?.activeParameter).toBe(1);

        const hover = await api.hover(sigCode, { lineNumber: 4, column: 6 });
        expect(hover).not.toBeNull();
        expect(hover?.contents[0]?.value).toContain("DSU#merge");
    });
});
