import { Play } from "lucide-preact";
import { formatTime, VerdictBadge } from "./CustomTab";
import { useSession } from "./session";

export const ManualTab = () => {
    const session = useSession();
    const workspace = session.workspace.value;
    const run = session.manualRun.value;
    const showVerdict = run.judged || (run.verdict !== undefined && run.verdict !== "AC");
    return (
        <div class="alcove-manual">
            <div class="alcove-columns">
                <label>
                    <span>Input</span>
                    <textarea
                        spellcheck={false}
                        value={workspace.customInput}
                        onInput={(event) => session.setCustomField("customInput", event.currentTarget.value)}
                    />
                </label>
                <label>
                    <span>Expected</span>
                    <textarea
                        spellcheck={false}
                        value={workspace.customExpected}
                        onInput={(event) => session.setCustomField("customExpected", event.currentTarget.value)}
                    />
                </label>
                <label>
                    <span>Actual</span>
                    <textarea spellcheck={false} readOnly value={run.actual} />
                </label>
            </div>
            <div class="alcove-manual-bar">
                <button
                    type="button"
                    class="alcove-run"
                    aria-label="実行"
                    disabled={run.running}
                    onClick={() => session.runManual()}
                >
                    <Play size={12} strokeWidth={1.75} aria-hidden="true" />
                    実行
                </button>
                {showVerdict ? <VerdictBadge verdict={run.verdict} /> : null}
                <span class="alcove-num">{formatTime(run.time)}</span>
                {run.errorMessage === undefined || run.errorMessage === "" ? null : (
                    <p class="alcove-error" role="alert">
                        {run.errorMessage}
                    </p>
                )}
            </div>
        </div>
    );
};
