import { executeCode, type CodeExecutionResult } from "../code-executors/api";
import { judgeExact, judgeToken } from "./builtin-judge";

export type GeneratorSource = { type: "text"; value: string } | { type: "code"; code: string; fnName: string };

export type SolutionSource = {
    code: string;
    fnName: string;
};

export type ReferenceSource =
    | { type: "none" }
    | { type: "text"; value: string }
    | { type: "code"; code: string; fnName: string };

export type CheckerSource =
    | { type: "builtin"; mode: "exact" }
    | { type: "builtin"; mode: "token"; tolerance?: number }
    | { type: "code"; code: string; fnName: string };

export type Verdict = "AC" | "WA" | "CE" | "RE" | "TLE";

export type FailedStage = "gen" | "sol" | "ref" | "jdg";

export type TestCaseResult = {
    verdict: Verdict;
    input: string;
    actual?: string;
    expected?: string;
    time: number;
    errorMessage?: string;
    failedStage?: FailedStage;
};

export type TestCaseParams = {
    generator: GeneratorSource;
    solution: SolutionSource;
    reference: ReferenceSource;
    checker: CheckerSource;
    isStrict: boolean;
    timeLimit: number;
};

export type TestProgress = (completed: number, total: number, lastResult: TestCaseResult) => void;

export type TestBatchOptions = {
    count?: number;
    signal?: AbortSignal;
    onProgress?: TestProgress;
};

export type TestBatchResult =
    | { outcome: "passed"; results: TestCaseResult[] }
    | { outcome: "failed"; results: TestCaseResult[]; failure: TestCaseResult }
    | { outcome: "aborted"; results: TestCaseResult[] };

const NOT_EXECUTED = -1;

type StageFailure = {
    status: "CE" | "RE" | "TLE";
    errorMessage: string;
};

type ExecutionFailure = Extract<CodeExecutionResult<unknown>, { status: "CE" | "RE" | "TLE" }>;

type StringStep = { ok: true; value: string; time: number } | { ok: false; failure: StageFailure; time: number };

type ValueStep<T> = { ok: true; value: T } | { ok: false; failure: StageFailure };

const isExecutionFailure = (result: CodeExecutionResult<unknown>): result is ExecutionFailure =>
    result.status !== "succeed";

const receivedPhrase = (value: unknown): string => {
    if (value === null) return "null";
    if (value === undefined) return "undefined";
    if (Array.isArray(value)) return "an array";
    if (typeof value === "object") return "an object";
    return `a ${typeof value}`;
};

const unexpectedReturn = (expected: "string" | "boolean", value: unknown): string =>
    `Expected a ${expected}, but received ${receivedPhrase(value)}.`;

const fail = (
    failedStage: FailedStage,
    failure: StageFailure,
    detail: { input: string; time: number; actual?: string; expected?: string },
): TestCaseResult => {
    const result: TestCaseResult = {
        verdict: failure.status,
        input: detail.input,
        time: detail.time,
        errorMessage: failure.errorMessage,
        failedStage,
    };
    if (detail.actual !== undefined) result.actual = detail.actual;
    if (detail.expected !== undefined) result.expected = detail.expected;
    return result;
};

const callForString = async (
    code: string,
    fnName: string,
    fnParams: string[],
    isStrict: boolean,
    timeLimit: number,
): Promise<StringStep> => {
    const result = await executeCode<string[], unknown>(code, fnName, fnParams, isStrict, timeLimit);
    if (isExecutionFailure(result)) {
        return {
            ok: false,
            failure: { status: result.status, errorMessage: result.errorMessage },
            time: result.time,
        };
    }
    if (typeof result.returnValue !== "string") {
        return {
            ok: false,
            failure: { status: "RE", errorMessage: unexpectedReturn("string", result.returnValue) },
            time: result.time,
        };
    }
    return { ok: true, value: result.returnValue, time: result.time };
};

const resolveInput = async (params: TestCaseParams): Promise<ValueStep<string>> => {
    if (params.generator.type === "text") return { ok: true, value: params.generator.value };
    const generated = await callForString(
        params.generator.code,
        params.generator.fnName,
        [],
        params.isStrict,
        params.timeLimit,
    );
    if (!generated.ok) return { ok: false, failure: generated.failure };
    return { ok: true, value: generated.value };
};

const resolveExpected = async (params: TestCaseParams, input: string): Promise<ValueStep<string>> => {
    if (params.reference.type === "none") return { ok: true, value: "" };
    if (params.reference.type === "text") return { ok: true, value: params.reference.value };
    const referenced = await callForString(
        params.reference.code,
        params.reference.fnName,
        [input],
        params.isStrict,
        params.timeLimit,
    );
    if (!referenced.ok) return { ok: false, failure: referenced.failure };
    return { ok: true, value: referenced.value };
};

const judgeBuiltin = (
    checker: Extract<CheckerSource, { type: "builtin" }>,
    actual: string,
    expected: string,
): boolean =>
    checker.mode === "exact" ? judgeExact(actual, expected) : judgeToken(actual, expected, checker.tolerance);

const resolveChecker = async (
    params: TestCaseParams,
    input: string,
    actual: string,
    expected: string,
): Promise<ValueStep<boolean>> => {
    if (params.checker.type === "builtin") {
        return { ok: true, value: judgeBuiltin(params.checker, actual, expected) };
    }
    const result = await executeCode<string[], unknown>(
        params.checker.code,
        params.checker.fnName,
        [input, actual, expected],
        params.isStrict,
        params.timeLimit,
    );
    if (isExecutionFailure(result)) {
        return { ok: false, failure: { status: result.status, errorMessage: result.errorMessage } };
    }
    if (typeof result.returnValue !== "boolean") {
        return { ok: false, failure: { status: "RE", errorMessage: unexpectedReturn("boolean", result.returnValue) } };
    }
    return { ok: true, value: result.returnValue };
};

const judged = (accepted: boolean, input: string, actual: string, expected: string, time: number): TestCaseResult => ({
    verdict: accepted ? "AC" : "WA",
    input,
    actual,
    expected,
    time,
});

export const runSingleTestCase = async (params: TestCaseParams): Promise<TestCaseResult> => {
    const input = await resolveInput(params);
    if (!input.ok) return fail("gen", input.failure, { input: "", time: NOT_EXECUTED });

    const actual = await callForString(
        params.solution.code,
        params.solution.fnName,
        [input.value],
        params.isStrict,
        params.timeLimit,
    );
    if (!actual.ok) return fail("sol", actual.failure, { input: input.value, time: actual.time });

    const expected = await resolveExpected(params, input.value);
    if (!expected.ok) {
        return fail("ref", expected.failure, { input: input.value, actual: actual.value, time: actual.time });
    }

    const verdict = await resolveChecker(params, input.value, actual.value, expected.value);
    if (!verdict.ok) {
        return fail("jdg", verdict.failure, {
            input: input.value,
            actual: actual.value,
            expected: expected.value,
            time: actual.time,
        });
    }

    return judged(verdict.value, input.value, actual.value, expected.value, actual.time);
};

export const runTestBatch = async (
    params: TestCaseParams,
    options: TestBatchOptions = {},
): Promise<TestBatchResult> => {
    const count = options.count ?? 1;
    const signal = options.signal;
    const onProgress = options.onProgress;
    const results: TestCaseResult[] = [];

    for (let index = 0; index < count; index += 1) {
        // 開始前と、各ケースが終わった直後の境界で見る。実行中のケースは中断しない。
        if (signal?.aborted) return { outcome: "aborted", results };
        const result = await runSingleTestCase(params);
        results.push(result);
        onProgress?.(results.length, count, result);
        if (result.verdict !== "AC") return { outcome: "failed", results, failure: result };
        if (signal?.aborted) return { outcome: "aborted", results };
    }

    return { outcome: "passed", results };
};
