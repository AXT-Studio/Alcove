import { describe, expect, it } from "vite-plus/test";
import type { GlobalSettings, ProblemWorkspace } from "../utils/storage/types";
import { customParams, manualParams, sampleParams, SOLVE_FUNCTION } from "./run-plans";

const settings = (): GlobalSettings => ({
    schemaVersion: 1,
    isStrict: true,
    defaultTimeLimit: 2000,
    defaultJudgeMode: "exact",
    defaultFloatTolerance: 1e-6,
});

const workspace = (): ProblemWorkspace => ({
    schemaVersion: 1,
    files: [
        { id: "sol-1", name: "main", kind: "sol", code: "function solve(){return ''}", updatedAt: 1 },
        { id: "gen-1", name: "generator", kind: "gen", code: "function generate(){return '1'}", updatedAt: 2 },
        { id: "jdg-1", name: "judge", kind: "jdg", code: "function judge(){return true}", updatedAt: 3 },
    ],
    activeFileId: "sol-1",
    submitFileId: "sol-1",
    customInput: "in",
    customExpected: "out",
    randomConfig: { solId: "sol-1", genId: "gen-1", refId: "sol-1", jdgId: "jdg-1", count: 5 },
});

describe("run plans", () => {
    it("runs a sample against the submit solution with the builtin checker", () => {
        const params = sampleParams(workspace(), settings(), "1\n", "2\n");

        expect(params).toMatchObject({
            generator: { type: "text", value: "1\n" },
            solution: { fnName: SOLVE_FUNCTION, code: "function solve(){return ''}" },
            reference: { type: "text", value: "2\n" },
            checker: { type: "builtin", mode: "exact" },
            isStrict: true,
            timeLimit: 2000,
        });
    });

    it("shows a run without a verdict when expected is empty", () => {
        const plan = manualParams(workspace(), settings(), "1\n", "");

        expect(plan?.judged).toBe(false);
        expect(plan?.params.reference).toEqual({ type: "none" });
        expect(plan?.params.checker).toMatchObject({ type: "code", fnName: "judge" });
    });

    it("judges a manual case when expected is present", () => {
        const plan = manualParams(
            workspace(),
            { ...settings(), defaultJudgeMode: "token", defaultFloatTolerance: 0.1 },
            "1",
            "2",
        );

        expect(plan?.judged).toBe(true);
        expect(plan?.params.checker).toEqual({ type: "builtin", mode: "token", tolerance: 0.1 });
    });

    it("asks for a generator before a custom batch", () => {
        const current = workspace();
        current.files = current.files.filter((file) => file.kind !== "gen");
        current.randomConfig = undefined;

        expect(customParams(current, settings())).toEqual({ ok: false, errorMessage: "Gen を選んでください。" });
    });

    it("uses the selected generator, reference solution, and judge", () => {
        const plan = customParams(workspace(), settings());

        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.count).toBe(5);
        expect(plan.params.generator).toMatchObject({ type: "code", fnName: "generate" });
        expect(plan.params.reference).toMatchObject({ type: "code", fnName: SOLVE_FUNCTION });
        expect(plan.params.checker).toMatchObject({ type: "code", fnName: "judge" });
    });

    it("uses an empty reference and the builtin checker when none are selected", () => {
        const current = workspace();
        current.randomConfig = { count: 1, genId: "gen-1" };
        const plan = customParams(current, settings());

        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.params.reference).toEqual({ type: "none" });
        expect(plan.params.checker).toEqual({ type: "builtin", mode: "exact" });
        expect(plan.params.solution.code).toContain("function solve");
    });
});
