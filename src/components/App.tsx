// 仮UI: runSingleTest の手動実行用。後で消す。
import "./style.css";
import { useId, useRef, useState } from "preact/hooks";
import type { WebsiteAdapterModule } from "@/utils/website-adapters/common/type";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";
import { supportedLanguages } from "@/utils/language-adapters/protocol";
import { runSingleTest } from "@/utils/test-runner/mod";

const ROLES = ["gen", "sol", "ref", "jdg"] as const;
type Role = (typeof ROLES)[number];

const ROLE_LEGEND: Record<Role, string> = {
    gen: "gen（入力を生成するコード）",
    sol: "sol（テスト対象の回答コード）",
    ref: "ref（参照実装の回答コード）",
    jdg: "jdg（正誤を判定するコード）",
};

const LANGUAGES = supportedLanguages;

type RoleFields = {
    code: string;
    language: SupportedLanguages;
    timeLimit: string;
};

type Fields = Record<Role, RoleFields>;

const initialFields = (): Fields => ({
    gen: { code: "", language: "plaintext", timeLimit: "1000" },
    sol: { code: "", language: "plaintext", timeLimit: "1000" },
    ref: { code: "", language: "plaintext", timeLimit: "1000" },
    jdg: { code: "", language: "plaintext", timeLimit: "1000" },
});

type TestRunnerResult = Awaited<ReturnType<typeof runSingleTest>>;

type RunState =
    | { phase: "idle" }
    | { phase: "running" }
    | { phase: "done"; result: TestRunnerResult }
    | { phase: "error"; message: string };

const EMPTY = "（なし）";

const isSupportedLanguage = (value: string): value is SupportedLanguages =>
    LANGUAGES.some((language) => language === value);

const resultRows = (state: RunState): Array<{ name: string; value: string }> | null => {
    if (state.phase === "idle" || state.phase === "running") return null;
    if (state.phase === "error") {
        return [
            { name: "status", value: "（例外）" },
            { name: "detail", value: EMPTY },
            { name: "message", value: state.message },
            { name: "testcase", value: EMPTY },
            { name: "time.gen", value: EMPTY },
            { name: "time.sol", value: EMPTY },
            { name: "time.ref", value: EMPTY },
            { name: "time.jdg", value: EMPTY },
        ];
    }
    const { result } = state;
    return [
        { name: "status", value: result.status },
        { name: "detail", value: result.detail },
        { name: "message", value: "message" in result ? result.message : EMPTY },
        { name: "testcase", value: "testcase" in result ? result.testcase : EMPTY },
        { name: "time.gen", value: Number.isNaN(result.time.gen) ? "NaN" : String(result.time.gen) },
        { name: "time.sol", value: Number.isNaN(result.time.sol) ? "NaN" : String(result.time.sol) },
        { name: "time.ref", value: Number.isNaN(result.time.ref) ? "NaN" : String(result.time.ref) },
        { name: "time.jdg", value: Number.isNaN(result.time.jdg) ? "NaN" : String(result.time.jdg) },
    ];
};

const summaryText = (state: RunState): string => {
    if (state.phase === "idle") return "まだ実行していません";
    if (state.phase === "running") return "実行中です";
    if (state.phase === "error") return `例外: ${state.message}`;
    return `${state.result.status} / ${state.result.detail}`;
};

export const App = (_props: { adapter: WebsiteAdapterModule }) => {
    const titleId = useId();
    const runningRef = useRef(false);
    const [fields, setFields] = useState<Fields>(initialFields);
    const [runState, setRunState] = useState<RunState>({ phase: "idle" });
    const rows = resultRows(runState);

    const update = (role: Role, patch: Partial<RoleFields>) => {
        setFields((prev) => ({ ...prev, [role]: { ...prev[role], ...patch } }));
    };

    const onSubmit = (event: SubmitEvent) => {
        event.preventDefault();
        if (runningRef.current) return;
        const args = {} as Record<Role, { code: string; language: SupportedLanguages; timeLimit: number }>;
        for (const role of ROLES) {
            const timeLimit = Number(fields[role].timeLimit);
            if (!Number.isFinite(timeLimit)) return;
            args[role] = {
                code: fields[role].code,
                language: fields[role].language,
                timeLimit,
            };
        }
        runningRef.current = true;
        setRunState({ phase: "running" });
        void runSingleTest(args.gen, args.sol, args.ref, args.jdg)
            .then((result) => {
                setRunState({ phase: "done", result });
            })
            .catch((error: unknown) => {
                setRunState({
                    phase: "error",
                    message: error instanceof Error ? error.message : String(error),
                });
            })
            .finally(() => {
                runningRef.current = false;
            });
    };

    return (
        <div id="axt-alcove-app">
            <div class="shell">
                <h1 id={titleId}>runSingleTest</h1>
                <form method="post" action="#" aria-labelledby={titleId} onSubmit={onSubmit}>
                    <div class="fields">
                        {ROLES.map((role) => {
                            const codeId = `${titleId}-${role}-code`;
                            const languageId = `${titleId}-${role}-language`;
                            const timeLimitId = `${titleId}-${role}-time-limit`;
                            const current = fields[role];
                            return (
                                <fieldset key={role}>
                                    <legend>{ROLE_LEGEND[role]}</legend>
                                    <div class="field">
                                        <label for={codeId}>code</label>
                                        <textarea
                                            id={codeId}
                                            name={`${role}-code`}
                                            value={current.code}
                                            spellcheck={false}
                                            autocorrect="off"
                                            autocapitalize="none"
                                            autocomplete="off"
                                            rows={8}
                                            onInput={(event) => update(role, { code: event.currentTarget.value })}
                                        />
                                    </div>
                                    <div class="pair">
                                        <div class="field">
                                            <label for={languageId}>language</label>
                                            <select
                                                id={languageId}
                                                name={`${role}-language`}
                                                value={current.language}
                                                required
                                                autocomplete="off"
                                                onInput={(event) => {
                                                    const value = event.currentTarget.value;
                                                    if (!isSupportedLanguage(value)) return;
                                                    update(role, { language: value });
                                                }}
                                            >
                                                {LANGUAGES.map((language) => (
                                                    <option key={language} value={language}>
                                                        {language}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                        <div class="field">
                                            <label for={timeLimitId}>timeLimit（必須、ミリ秒）</label>
                                            <input
                                                id={timeLimitId}
                                                name={`${role}-timeLimit`}
                                                type="number"
                                                inputMode="numeric"
                                                min={0}
                                                step="any"
                                                required
                                                autocomplete="off"
                                                enterkeyhint={role === "jdg" ? "done" : "next"}
                                                value={current.timeLimit}
                                                onInput={(event) =>
                                                    update(role, { timeLimit: event.currentTarget.value })
                                                }
                                            />
                                        </div>
                                    </div>
                                </fieldset>
                            );
                        })}
                    </div>
                    <div class="submit-bar">
                        <button type="submit" disabled={runState.phase === "running"}>
                            {runState.phase === "running" ? "実行中…" : "テストを実行"}
                        </button>
                    </div>
                </form>
                <section class="result" aria-busy={runState.phase === "running"}>
                    <h2>結果</h2>
                    <p role="status">{summaryText(runState)}</p>
                    {rows && (
                        <dl>
                            {rows.map((row) => (
                                <div key={row.name}>
                                    <dt>{row.name}</dt>
                                    <dd>{row.value}</dd>
                                </div>
                            ))}
                        </dl>
                    )}
                </section>
            </div>
        </div>
    );
};
