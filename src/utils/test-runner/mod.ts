// ================================================================================================
// Test Runner
// ================================================================================================

import { executeCode } from "@/utils/code-executor/mod";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";
import BUILTIN_JUDGE_TS_CODE from "@/utils/language-templates/typescript/judge.ts?raw";

// ----------------------------------------------------------------
// 型
// ----------------------------------------------------------------

type TestStep = { code: string; language: SupportedLanguages; timeLimit: number };

type TestRunnerResult = (
    | {
          status: "AC";
          detail: "Jdg AC";
      }
    | {
          status: "WA";
          detail: "Jdg WA";
      }
    | {
          status: "CE" | "RE" | "TLE";
          detail: `${"Gen" | "Sol" | "Ref" | "Jdg"} ${"CE" | "RE" | "TLE"}`;
          message: string;
      }
) & {
    time: { gen: number; sol: number; ref: number; jdg: number };
    output: { gen: string; sol: string; ref: string; jdg: string };
};

// ----------------------------------------------------------------
// 特殊なテストで使う値
// ----------------------------------------------------------------

/** refを実行したくない場合 (Plaintextで空文字列を吐き出すのが最も軽いのでそれで代替) */
export const TEST_REF_NONE: TestStep = {
    code: "",
    language: "plaintext",
    timeLimit: 2000,
};

/** jdgでビルトインのトークン一致比較ジャッジを使いたい場合 */
export const TEST_JDG_BUILTIN: TestStep = {
    code: BUILTIN_JUDGE_TS_CODE,
    language: "typescript",
    timeLimit: 2000,
};

// ----------------------------------------------------------------
// テスト実行関数
// ----------------------------------------------------------------

/**
 * 指定されたコードを用いてテストを1回実行します。
 *
 * @param gen - sol, refに与える入力を生成するコード
 * @param sol - テスト対象の問題回答コード
 * @param ref - 回答が正しいか確認するために使う参照実装の問題回答コード
 * @param jdg - solの出力が正しいか判定するコード
 * @returns - Promiseで、テスト結果で解決します。WAの場合testcaseにWAと判定された入力が、CE/RE/TLEとなった場合その実行のメッセージが与えられます
 */
export const runSingleTest = async (
    gen: TestStep,
    sol: TestStep,
    ref: TestStep,
    jdg: TestStep,
): Promise<TestRunnerResult> => {
    // 1. genコードを実行して入力を得る
    const genResult = await executeCode(gen.language, gen.code, "", gen.timeLimit);
    if (genResult.status !== "ok") {
        return {
            status: genResult.status,
            detail: `Gen ${genResult.status}`,
            message: genResult.message,
            time: { gen: genResult.time, sol: NaN, ref: NaN, jdg: NaN },
            output: { gen: genResult.message, sol: "", ref: "", jdg: "" },
        };
    }
    // sol, refへの入力を生成
    const solve_stdin = genResult.stdout;
    // 2. solコードを実行して出力を得る
    const solResult = await executeCode(sol.language, sol.code, solve_stdin, sol.timeLimit);
    if (solResult.status !== "ok") {
        return {
            status: solResult.status,
            detail: `Sol ${solResult.status}`,
            message: solResult.message,
            time: { gen: genResult.time, sol: solResult.time, ref: NaN, jdg: NaN },
            output: { gen: genResult.stdout, sol: solResult.message, ref: "", jdg: "" },
        };
    }
    // 3. refコードを実行して比較用出力を得る
    const refResult = await executeCode(ref.language, ref.code, solve_stdin, ref.timeLimit);
    if (refResult.status !== "ok") {
        return {
            status: refResult.status,
            detail: `Ref ${refResult.status}`,
            message: refResult.message,
            time: { gen: genResult.time, sol: solResult.time, ref: refResult.time, jdg: NaN },
            output: { gen: genResult.stdout, sol: solResult.stdout, ref: refResult.message, jdg: "" },
        };
    }
    // jdgへの入力を生成
    const judge_stdin = (() => {
        const textEncoder = new TextEncoder();
        const I_length = textEncoder.encode(solve_stdin).length;
        const T_length = textEncoder.encode(solResult.stdout).length;
        const C_length = textEncoder.encode(refResult.stdout).length;
        return `${I_length} ${T_length} ${C_length} ${solve_stdin} ${solResult.stdout} ${refResult.stdout}`;
    })();
    // 4. jdgコードを実行して判定結果を得る
    const jdgResult = await executeCode(jdg.language, jdg.code, judge_stdin, jdg.timeLimit);
    if (jdgResult.status !== "ok") {
        return {
            status: jdgResult.status,
            detail: `Jdg ${jdgResult.status}`,
            message: jdgResult.message,
            time: { gen: genResult.time, sol: solResult.time, ref: refResult.time, jdg: jdgResult.time },
            output: { gen: genResult.stdout, sol: solResult.stdout, ref: refResult.stdout, jdg: jdgResult.message },
        };
    }
    const isAC = jdgResult.stdout.trim() === "AC";
    if (!isAC) {
        return {
            status: "WA",
            detail: "Jdg WA",
            time: { gen: genResult.time, sol: solResult.time, ref: refResult.time, jdg: jdgResult.time },
            output: { gen: genResult.stdout, sol: solResult.stdout, ref: refResult.stdout, jdg: jdgResult.stdout },
        };
    }
    return {
        status: "AC",
        detail: "Jdg AC",
        time: { gen: genResult.time, sol: solResult.time, ref: refResult.time, jdg: jdgResult.time },
        output: { gen: genResult.stdout, sol: solResult.stdout, ref: refResult.stdout, jdg: jdgResult.stdout },
    };
};

/**
 * 指定されたコードを用いてテストを繰り返し実行します。
 *
 * @param gen - sol, refに与える入力を生成するコード
 * @param sol - テスト対象の問題回答コード
 * @param ref - 回答が正しいか確認するために使う参照実装の問題回答コード
 * @param jdg - solの出力が正しいか判定するコード
 * @param options - maxCount: (最大)実行回数, signal: AbortSignalを設定した場合abort()で現在の回で実行終了, onProgress: (完了回数completed, 指定実行回数total)を受け取ってなにかする関数 (関数実行時・1回完了ごと(最終回除く)に実行)
 * @returns - Promiseで、テスト結果で解決します。overallStatusが総合結果で、resultsに各回の結果が格納されます (resultsの長さが実行回数)
 */
export const runRepetitionTest = async (
    gen: TestStep,
    sol: TestStep,
    ref: TestStep,
    jdg: TestStep,
    options: {
        maxCount: number;
        signal?: AbortSignal;
        onProgress?: (completed: number, total: number) => void;
    },
): Promise<{
    overallStatus: "AC" | "WA" | "CE" | "RE" | "TLE";
    results: TestRunnerResult[];
}> => {
    const results: TestRunnerResult[] = [];
    // signal.abortされるかmaxCountに到達するかAC以外になるかするまで繰り返す
    for (let i = 0; i < options.maxCount; i++) {
        options.onProgress?.(i, options.maxCount);
        const result = await runSingleTest(gen, sol, ref, jdg);
        results.push(result);
        if (result.status !== "AC") break;
        if (options.signal?.aborted) break;
    }
    // resultsの最後をoverallStatusとして採用していい
    const overallStatus = results.at(-1)?.status ?? "AC";
    return { overallStatus, results };
};
