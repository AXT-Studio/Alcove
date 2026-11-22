import type { GlobalSettings, ProblemWorkspace } from "../utils/storage/types";
import type { CheckerSource, TestCaseParams } from "../utils/test-runner/runner";
import { effectiveRandomConfig, fileById } from "./workspace-edits";

export const SOLVE_FUNCTION = "solve";
export const GENERATE_FUNCTION = "generate";
export const JUDGE_FUNCTION = "judge";

// Expected が空のときは成否を付けない。参照なしの組み込み判定は空文字と比べて WA になるため、常に真を返すチェッカーを通す。
const PASS_THROUGH_JUDGE = `function ${JUDGE_FUNCTION}(): boolean {\n    return true;\n}\n`;

export const builtinChecker = (settings: GlobalSettings): CheckerSource =>
    settings.defaultJudgeMode === "exact"
        ? { type: "builtin", mode: "exact" }
        : { type: "builtin", mode: "token", tolerance: settings.defaultFloatTolerance };

const solutionOf = (workspace: ProblemWorkspace, id: string | undefined): { code: string } | undefined => {
    if (id === undefined) return undefined;
    const file = fileById(workspace, id);
    if (file === undefined || file.kind !== "sol") return undefined;
    return { code: file.code };
};

export const sampleParams = (
    workspace: ProblemWorkspace,
    settings: GlobalSettings,
    input: string,
    expected: string,
): TestCaseParams | null => {
    const solution = solutionOf(workspace, workspace.submitFileId);
    if (solution === undefined) return null;
    return {
        generator: { type: "text", value: input },
        solution: { code: solution.code, fnName: SOLVE_FUNCTION },
        reference: { type: "text", value: expected },
        checker: builtinChecker(settings),
        isStrict: settings.isStrict,
        timeLimit: settings.defaultTimeLimit,
    };
};

export type ManualPlan = {
    params: TestCaseParams;
    judged: boolean;
};

export const manualParams = (
    workspace: ProblemWorkspace,
    settings: GlobalSettings,
    input: string,
    expected: string,
): ManualPlan | null => {
    const solution = solutionOf(workspace, workspace.submitFileId);
    if (solution === undefined) return null;
    const judged = expected.length > 0;
    return {
        judged,
        params: {
            generator: { type: "text", value: input },
            solution: { code: solution.code, fnName: SOLVE_FUNCTION },
            reference: judged ? { type: "text", value: expected } : { type: "none" },
            checker: judged
                ? builtinChecker(settings)
                : { type: "code", code: PASS_THROUGH_JUDGE, fnName: JUDGE_FUNCTION },
            isStrict: settings.isStrict,
            timeLimit: settings.defaultTimeLimit,
        },
    };
};

export type CustomPlan = { ok: true; params: TestCaseParams; count: number } | { ok: false; errorMessage: string };

export const customParams = (workspace: ProblemWorkspace, settings: GlobalSettings): CustomPlan => {
    const config = effectiveRandomConfig(workspace);
    const generator = config.genId === undefined ? undefined : fileById(workspace, config.genId);
    if (generator === undefined || generator.kind !== "gen") {
        return { ok: false, errorMessage: "Gen を選んでください。" };
    }
    const solution = solutionOf(workspace, config.solId ?? workspace.submitFileId);
    if (solution === undefined) return { ok: false, errorMessage: "Sol を選んでください。" };
    const reference = config.refId === undefined ? undefined : fileById(workspace, config.refId);
    const judge = config.jdgId === undefined ? undefined : fileById(workspace, config.jdgId);
    return {
        ok: true,
        count: config.count,
        params: {
            generator: { type: "code", code: generator.code, fnName: GENERATE_FUNCTION },
            solution: { code: solution.code, fnName: SOLVE_FUNCTION },
            reference:
                reference !== undefined && reference.kind === "sol"
                    ? { type: "code", code: reference.code, fnName: SOLVE_FUNCTION }
                    : { type: "none" },
            checker:
                judge !== undefined && judge.kind === "jdg"
                    ? { type: "code", code: judge.code, fnName: JUDGE_FUNCTION }
                    : builtinChecker(settings),
            isStrict: settings.isStrict,
            timeLimit: settings.defaultTimeLimit,
        },
    };
};
