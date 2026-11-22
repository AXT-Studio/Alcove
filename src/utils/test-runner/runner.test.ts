import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { executeCode, type CodeExecutionResult } from "../code-executors/api";
import { runSingleTestCase, runTestBatch, type TestCaseParams, type TestCaseResult } from "./runner";

vi.mock("../code-executors/api", () => ({
    executeCode: vi.fn(),
}));

const mockedExecute = vi.mocked(executeCode);

const succeed = (returnValue: unknown, time: number): CodeExecutionResult<unknown> => ({
    status: "succeed",
    returnValue,
    time,
});

const crash = (status: "CE" | "RE" | "TLE", errorMessage: string, time: number): CodeExecutionResult<unknown> => ({
    status,
    errorMessage,
    time,
});

const params = (overrides: Partial<TestCaseParams> = {}): TestCaseParams => ({
    generator: { type: "text", value: "1 2\n" },
    solution: { code: "sol-code", fnName: "sol" },
    reference: { type: "text", value: "3" },
    checker: { type: "builtin", mode: "exact" },
    isStrict: true,
    timeLimit: 2_000,
    ...overrides,
});

const accepted = (overrides: Partial<TestCaseResult> = {}): TestCaseResult => ({
    verdict: "AC",
    input: "1 2\n",
    actual: "3",
    expected: "3",
    time: 15,
    ...overrides,
});

const hangExecution = (): { finish: (value: CodeExecutionResult<unknown>) => void } => {
    let finish: ((value: CodeExecutionResult<unknown>) => void) | undefined;
    mockedExecute.mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
    );
    return {
        finish: (value) => {
            if (!finish) throw new Error("execution finished before it started");
            finish(value);
        },
    };
};

const untilExecutionStarts = async (callCount: number): Promise<void> => {
    await Promise.resolve();
    expect(mockedExecute).toHaveBeenCalledTimes(callCount);
};

describe("runSingleTestCase", () => {
    beforeEach(() => {
        mockedExecute.mockReset();
    });

    it("runs the solution and accepts an exact match, including trailing newlines", async () => {
        mockedExecute.mockResolvedValue(succeed("3\r\n", 15));

        await expect(runSingleTestCase(params())).resolves.toEqual(accepted({ actual: "3\r\n" }));
        expect(mockedExecute).toHaveBeenCalledTimes(1);
        expect(mockedExecute).toHaveBeenCalledWith("sol-code", "sol", ["1 2\n"], true, 2_000);
    });

    it("returns WA when the builtin checker rejects the output", async () => {
        mockedExecute.mockResolvedValue(succeed("4", 8));

        await expect(runSingleTestCase(params())).resolves.toEqual(accepted({ verdict: "WA", actual: "4", time: 8 }));
    });

    it("passes each code stage the values produced so far", async () => {
        mockedExecute
            .mockResolvedValueOnce(succeed("generated\n", 1))
            .mockResolvedValueOnce(succeed("actual-out", 9))
            .mockResolvedValueOnce(succeed("expected-out", 4))
            .mockResolvedValueOnce(succeed(false, 7));

        const result = await runSingleTestCase(
            params({
                generator: { type: "code", code: "gen-code", fnName: "gen" },
                reference: { type: "code", code: "ref-code", fnName: "ref" },
                checker: { type: "code", code: "jdg-code", fnName: "jdg" },
                isStrict: false,
                timeLimit: 250,
            }),
        );

        expect(result).toEqual({
            verdict: "WA",
            input: "generated\n",
            actual: "actual-out",
            expected: "expected-out",
            time: 9,
        });
        expect(mockedExecute).toHaveBeenNthCalledWith(1, "gen-code", "gen", [], false, 250);
        expect(mockedExecute).toHaveBeenNthCalledWith(2, "sol-code", "sol", ["generated\n"], false, 250);
        expect(mockedExecute).toHaveBeenNthCalledWith(3, "ref-code", "ref", ["generated\n"], false, 250);
        expect(mockedExecute).toHaveBeenNthCalledWith(
            4,
            "jdg-code",
            "jdg",
            ["generated\n", "actual-out", "expected-out"],
            false,
            250,
        );
    });

    it("uses an empty expected string when the reference is none", async () => {
        mockedExecute.mockResolvedValueOnce(succeed("actual-out", 6)).mockResolvedValueOnce(succeed(true, 2));

        await expect(
            runSingleTestCase(
                params({
                    reference: { type: "none" },
                    checker: { type: "code", code: "jdg-code", fnName: "jdg" },
                }),
            ),
        ).resolves.toEqual(
            accepted({
                actual: "actual-out",
                expected: "",
                time: 6,
            }),
        );
        expect(mockedExecute).toHaveBeenNthCalledWith(2, "jdg-code", "jdg", ["1 2\n", "actual-out", ""], true, 2_000);
    });

    it("applies token tolerance from the builtin checker", async () => {
        mockedExecute.mockResolvedValue(succeed("100", 3));
        const caseParams = params({
            reference: { type: "text", value: "100.5" },
            checker: { type: "builtin", mode: "token", tolerance: 0.006 },
        });

        await expect(runSingleTestCase(caseParams)).resolves.toEqual(
            accepted({ actual: "100", expected: "100.5", time: 3 }),
        );

        mockedExecute.mockResolvedValue(succeed("100", 3));
        await expect(
            runSingleTestCase(params({ ...caseParams, checker: { type: "builtin", mode: "token", tolerance: 0.004 } })),
        ).resolves.toMatchObject({ verdict: "WA" });
    });

    it("stops at a generator failure and does not run later stages", async () => {
        mockedExecute.mockResolvedValue(crash("CE", "compile failed", -1));

        await expect(
            runSingleTestCase(params({ generator: { type: "code", code: "gen-code", fnName: "gen" } })),
        ).resolves.toEqual({
            verdict: "CE",
            input: "",
            time: -1,
            errorMessage: "compile failed",
            failedStage: "gen",
        });
        expect(mockedExecute).toHaveBeenCalledTimes(1);
    });

    it("stops at a solution failure and keeps the generated input", async () => {
        mockedExecute.mockResolvedValue(crash("TLE", "Time limit exceeded.", 2_000));

        await expect(runSingleTestCase(params())).resolves.toEqual({
            verdict: "TLE",
            input: "1 2\n",
            time: 2_000,
            errorMessage: "Time limit exceeded.",
            failedStage: "sol",
        });
    });

    it("stops at a reference failure and keeps the solution output and time", async () => {
        mockedExecute
            .mockResolvedValueOnce(succeed("actual-out", 11))
            .mockResolvedValueOnce(crash("RE", "reference exploded", 40));

        await expect(
            runSingleTestCase(params({ reference: { type: "code", code: "ref-code", fnName: "ref" } })),
        ).resolves.toEqual({
            verdict: "RE",
            input: "1 2\n",
            actual: "actual-out",
            time: 11,
            errorMessage: "reference exploded",
            failedStage: "ref",
        });
        expect(mockedExecute).toHaveBeenCalledTimes(2);
    });

    it("stops at a checker failure and keeps both outputs", async () => {
        mockedExecute
            .mockResolvedValueOnce(succeed("actual-out", 11))
            .mockResolvedValueOnce(crash("CE", "checker failed to compile", -1));

        await expect(
            runSingleTestCase(
                params({
                    reference: { type: "text", value: "expected-out" },
                    checker: { type: "code", code: "jdg-code", fnName: "jdg" },
                }),
            ),
        ).resolves.toEqual({
            verdict: "CE",
            input: "1 2\n",
            actual: "actual-out",
            expected: "expected-out",
            time: 11,
            errorMessage: "checker failed to compile",
            failedStage: "jdg",
        });
    });

    it("treats a non-string or non-boolean return as RE on that stage", async () => {
        mockedExecute.mockResolvedValue(succeed(1, 5));
        await expect(
            runSingleTestCase(params({ generator: { type: "code", code: "gen-code", fnName: "gen" } })),
        ).resolves.toEqual({
            verdict: "RE",
            input: "",
            time: -1,
            errorMessage: "Expected a string, but received a number.",
            failedStage: "gen",
        });

        mockedExecute.mockReset();
        mockedExecute.mockResolvedValue(succeed({ value: "3" }, 6));
        await expect(runSingleTestCase(params())).resolves.toEqual({
            verdict: "RE",
            input: "1 2\n",
            time: 6,
            errorMessage: "Expected a string, but received an object.",
            failedStage: "sol",
        });

        mockedExecute.mockReset();
        mockedExecute.mockResolvedValueOnce(succeed("actual-out", 12)).mockResolvedValueOnce(succeed(["3"], 1));
        await expect(
            runSingleTestCase(params({ reference: { type: "code", code: "ref-code", fnName: "ref" } })),
        ).resolves.toEqual({
            verdict: "RE",
            input: "1 2\n",
            actual: "actual-out",
            time: 12,
            errorMessage: "Expected a string, but received an array.",
            failedStage: "ref",
        });

        mockedExecute.mockReset();
        mockedExecute.mockResolvedValueOnce(succeed("3", 13)).mockResolvedValueOnce(succeed("true", 1));
        await expect(
            runSingleTestCase(params({ checker: { type: "code", code: "jdg-code", fnName: "jdg" } })),
        ).resolves.toEqual({
            verdict: "RE",
            input: "1 2\n",
            actual: "3",
            expected: "3",
            time: 13,
            errorMessage: "Expected a boolean, but received a string.",
            failedStage: "jdg",
        });
        expect(mockedExecute).toHaveBeenCalledTimes(2);
    });
});

describe("runTestBatch", () => {
    beforeEach(() => {
        mockedExecute.mockReset();
    });

    it("defaults to one run and reports progress for every completed case", async () => {
        mockedExecute.mockResolvedValue(succeed("3", 15));
        const progress: Array<[number, number, TestCaseResult["verdict"]]> = [];

        const single = await runTestBatch(params(), {
            onProgress: (completed, total, lastResult) => {
                progress.push([completed, total, lastResult.verdict]);
            },
        });
        expect(single).toEqual({ outcome: "passed", results: [accepted()] });

        progress.length = 0;
        const repeated = await runTestBatch(params(), {
            count: 3,
            onProgress: (completed, total, lastResult) => {
                progress.push([completed, total, lastResult.verdict]);
            },
        });
        expect(repeated.outcome).toBe("passed");
        if (repeated.outcome === "passed") expect(repeated.results).toHaveLength(3);
        expect(progress).toEqual([
            [1, 3, "AC"],
            [2, 3, "AC"],
            [3, 3, "AC"],
        ]);
        expect(mockedExecute).toHaveBeenCalledTimes(4);
    });

    it("stops on the first non-AC verdict and returns that case", async () => {
        mockedExecute
            .mockResolvedValueOnce(succeed("3", 15))
            .mockResolvedValueOnce(succeed("nope", 4))
            .mockResolvedValue(succeed("3", 15));
        const progress: Array<[number, number, TestCaseResult["verdict"]]> = [];

        const batch = await runTestBatch(params(), {
            count: 5,
            onProgress: (completed, total, lastResult) => {
                progress.push([completed, total, lastResult.verdict]);
            },
        });

        expect(batch.outcome).toBe("failed");
        if (batch.outcome !== "failed") return;
        expect(batch.results).toEqual([accepted(), accepted({ verdict: "WA", actual: "nope", time: 4 })]);
        expect(batch.failure).toBe(batch.results[1]);
        expect(progress).toEqual([
            [1, 5, "AC"],
            [2, 5, "WA"],
        ]);
        expect(mockedExecute).toHaveBeenCalledTimes(2);
    });

    it("does not start when the signal is already aborted", async () => {
        const controller = new AbortController();
        controller.abort();
        const onProgress = vi.fn();

        await expect(runTestBatch(params(), { count: 3, signal: controller.signal, onProgress })).resolves.toEqual({
            outcome: "aborted",
            results: [],
        });
        expect(mockedExecute).not.toHaveBeenCalled();
        expect(onProgress).not.toHaveBeenCalled();
    });

    it("finishes the in-flight case after abort and does not start another", async () => {
        const controller = new AbortController();
        const gate = hangExecution();
        const progress: Array<[number, number, TestCaseResult["verdict"]]> = [];

        const pending = runTestBatch(params(), {
            count: 3,
            signal: controller.signal,
            onProgress: (completed, total, lastResult) => {
                progress.push([completed, total, lastResult.verdict]);
            },
        });
        await untilExecutionStarts(1);
        controller.abort();
        gate.finish(succeed("3", 15));

        await expect(pending).resolves.toEqual({ outcome: "aborted", results: [accepted()] });
        expect(progress).toEqual([[1, 3, "AC"]]);
        expect(mockedExecute).toHaveBeenCalledTimes(1);

        const lastController = new AbortController();
        const lastGate = hangExecution();
        const lastCase = runTestBatch(params(), { count: 1, signal: lastController.signal });
        await untilExecutionStarts(2);
        lastController.abort();
        lastGate.finish(succeed("3", 15));
        await expect(lastCase).resolves.toEqual({ outcome: "aborted", results: [accepted()] });
    });

    it("reports a non-AC in-flight case as a failure when the signal aborts", async () => {
        const controller = new AbortController();
        const gate = hangExecution();

        const pending = runTestBatch(params(), { count: 3, signal: controller.signal });
        await untilExecutionStarts(1);
        controller.abort();
        gate.finish(succeed("nope", 4));

        await expect(pending).resolves.toEqual({
            outcome: "failed",
            results: [accepted({ verdict: "WA", actual: "nope", time: 4 })],
            failure: accepted({ verdict: "WA", actual: "nope", time: 4 }),
        });
        expect(mockedExecute).toHaveBeenCalledTimes(1);
    });
});
