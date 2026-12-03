import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { MarkerSeverity, type WorkerAPI } from "../protocol";
import { createPythonWorkerApi } from "./engine";

describe("Python IntelliSense Worker Engine", () => {
    let api: WorkerAPI;

    beforeAll(async () => {
        api = createPythonWorkerApi();
        const root = resolve(process.cwd(), ".build_cache");
        const res = await api.init(root);
        expect(res).toEqual({ status: "ok" });
    }, 30_000);

    it("detects syntax errors with UTF-16 column conversion", async () => {
        const code = 'msg = "あいう"\nif msg ==\n';
        const markers = await api.diagnose(code);
        expect(markers.length).toBeGreaterThan(0);
        expect(markers[0]?.severity).toBe(MarkerSeverity.Error);
        expect(markers[0]?.startLineNumber).toBe(2);
    });

    it("provides completion, hover, and signatureHelp via jedi", async () => {
        const code = ["import math", "x = math.sq", "math.gcd(12, 18)"].join("\n");

        const completions = await api.complete(code, { lineNumber: 2, column: 12 }, ".");
        expect(completions.some((c) => c.label === "sqrt")).toBe(true);

        const hover = await api.hover(code, { lineNumber: 3, column: 7 });
        expect(hover).not.toBeNull();
        expect(hover?.contents[0]?.value).toContain("gcd");

        const sig = await api.signatureHelp(code, { lineNumber: 3, column: 13 }, ",");
        expect(sig).not.toBeNull();
        expect(sig?.signatures[0]?.label).toContain("gcd");
        expect(sig?.activeParameter).toBe(1);
    });
});
