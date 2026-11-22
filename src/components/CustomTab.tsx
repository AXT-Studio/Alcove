import { useState } from "preact/hooks";
import { Play, Square } from "lucide-preact";
import { useSession } from "./session";
import { effectiveRandomConfig, filesOfKind } from "./workspace-edits";
import type { Verdict } from "../utils/test-runner/runner";

const formatTime = (time: number | undefined): string => {
    if (time === undefined) return "";
    if (time < 0) return "—";
    return `${time} ms`;
};

const VerdictBadge = ({ verdict, hideAccepted }: { verdict?: Verdict; hideAccepted?: boolean }) => {
    if (verdict === undefined || (hideAccepted && verdict === "AC")) return null;
    return (
        <span class="alcove-verdict" data-verdict={verdict}>
            {verdict}
        </span>
    );
};

export const CustomTab = () => {
    const session = useSession();
    const workspace = session.workspace.value;
    const config = effectiveRandomConfig(workspace);
    const run = session.customRun.value;
    const sols = filesOfKind(workspace, "sol");
    const gens = filesOfKind(workspace, "gen");
    const judges = filesOfKind(workspace, "jdg");
    const [countDraft, setCountDraft] = useState<string | null>(null);
    const countShown = countDraft ?? String(config.count);

    return (
        <div class="alcove-custom">
            <div class="alcove-custom-row">
                <label>
                    <span>Gen</span>
                    <select
                        aria-label="Gen"
                        value={config.genId ?? ""}
                        onChange={(event) => {
                            const genId = event.currentTarget.value;
                            session.setRandom({ genId: genId === "" ? undefined : genId });
                        }}
                    >
                        {gens.length === 0 ? <option value="">選んでください</option> : null}
                        {gens.map((file) => (
                            <option key={file.id} value={file.id}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    <span>Ref</span>
                    <select
                        aria-label="Ref"
                        value={config.refId ?? ""}
                        onChange={(event) => {
                            const refId = event.currentTarget.value;
                            session.setRandom({ refId: refId === "" ? undefined : refId });
                        }}
                    >
                        <option value="">[None]</option>
                        {sols.map((file) => (
                            <option key={file.id} value={file.id}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label class="alcove-count">
                    <span aria-hidden="true">×</span>
                    <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        aria-label="実行回数"
                        value={countShown}
                        onInput={(event) => {
                            const raw = event.currentTarget.value;
                            setCountDraft(raw);
                            const next = Number(raw);
                            if (raw.trim() !== "" && Number.isInteger(next) && next >= 1) {
                                session.setRandom({ count: next });
                            }
                        }}
                        onBlur={() => setCountDraft(null)}
                    />
                </label>
                <button
                    type="button"
                    class="alcove-run"
                    aria-label={run.running ? "停止" : "実行"}
                    onClick={() => (run.running ? session.stopCustom() : session.runCustom())}
                >
                    {run.running ? (
                        <Square size={12} strokeWidth={1.75} aria-hidden="true" />
                    ) : (
                        <Play size={12} strokeWidth={1.75} aria-hidden="true" />
                    )}
                </button>
            </div>
            <div class="alcove-custom-row">
                <label>
                    <span>Sol</span>
                    <select
                        aria-label="Sol"
                        value={config.solId ?? ""}
                        onChange={(event) => session.setRandom({ solId: event.currentTarget.value })}
                    >
                        {sols.map((file) => (
                            <option key={file.id} value={file.id}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label>
                    <span>Jdg</span>
                    <select
                        aria-label="Jdg"
                        value={config.jdgId ?? ""}
                        onChange={(event) => {
                            const jdgId = event.currentTarget.value;
                            session.setRandom({ jdgId: jdgId === "" ? undefined : jdgId });
                        }}
                    >
                        <option value="">[built-in]</option>
                        {judges.map((file) => (
                            <option key={file.id} value={file.id}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <div class="alcove-custom-status">
                    <VerdictBadge verdict={run.verdict} />
                    <span class="alcove-num">{formatTime(run.time)}</span>
                    {run.total > 0 ? (
                        <span class="alcove-num" aria-live="polite">
                            {run.completed}/{run.total}
                        </span>
                    ) : null}
                    <button
                        type="button"
                        disabled={run.failure === undefined}
                        onClick={() => {
                            const failure = run.failure;
                            if (failure === undefined) return;
                            session.loadCase({
                                input: failure.input,
                                expected: failure.expected ?? "",
                                actual: failure.actual ?? "",
                                errorMessage: failure.errorMessage,
                                verdict: failure.verdict,
                                time: failure.time,
                                switchTab: true,
                            });
                        }}
                    >
                        Copy WA Case
                    </button>
                </div>
            </div>
            {run.message === "" ? null : (
                <p class="alcove-error" role="alert">
                    {run.message}
                </p>
            )}
        </div>
    );
};

export { VerdictBadge, formatTime };
