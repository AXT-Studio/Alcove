import { Play } from "lucide-preact";
import { verdictLabel } from "./labels";
import { VerdictBadge } from "./VerdictBadge";
import {
    judgeFiles,
    manualActual,
    manualDetail,
    manualError,
    manualExpected,
    manualInput,
    manualJdgId,
    manualSolLimit,
    manualStatus,
    runLock,
    runManual,
    setManualExpected,
    setManualInput,
    snapLimit,
} from "./workspace";

export function ManualPanel() {
    const status = manualStatus.value;
    const isError = status === "CE" || status === "RE" || status === "TLE";
    const locked = runLock.value !== null;
    const judges = judgeFiles.value;
    return (
        <div class="alcove-manual">
            <div class={isError ? "alcove-manual-grid is-error" : "alcove-manual-grid"}>
                <div class="alcove-manual-field">
                    <label class="alcove-label" for="axt-alcove-testcase">
                        Testcase
                    </label>
                    <textarea
                        id="axt-alcove-testcase"
                        class="alcove-textarea"
                        value={manualInput.value}
                        spellcheck={false}
                        autocapitalize="off"
                        onInput={(event) => setManualInput(event.currentTarget.value)}
                    />
                </div>
                <div class="alcove-manual-field">
                    <label class="alcove-label" for="axt-alcove-expected">
                        Expected
                    </label>
                    <textarea
                        id="axt-alcove-expected"
                        class="alcove-textarea"
                        value={manualExpected.value}
                        spellcheck={false}
                        autocapitalize="off"
                        onInput={(event) => setManualExpected(event.currentTarget.value)}
                    />
                </div>
                <div class="alcove-manual-field">
                    <label
                        class={isError ? `alcove-label is-error is-${status}` : "alcove-label"}
                        for="axt-alcove-actual"
                    >
                        {isError ? "Error" : "Actual"}
                    </label>
                    <textarea
                        id="axt-alcove-actual"
                        class={
                            isError
                                ? `alcove-textarea alcove-readonly is-error is-${status}`
                                : "alcove-textarea alcove-readonly"
                        }
                        readOnly
                        wrap={isError ? "off" : undefined}
                        value={isError ? manualError.value : manualActual.value}
                        spellcheck={false}
                    />
                </div>
            </div>
            <div class="alcove-manual-bar">
                <button
                    type="button"
                    class="alcove-btn alcove-primary"
                    disabled={locked}
                    onClick={() => void runManual()}
                >
                    <Play size={12} strokeWidth={2} aria-hidden="true" />
                    Run
                </button>
                <VerdictBadge
                    tone={status === "idle" ? null : status}
                    visible={status === "idle" ? "—" : status}
                    spoken={status === "idle" ? "No result" : verdictLabel[status]}
                />
                {manualDetail.value ? <span class="alcove-detail">{manualDetail.value}</span> : null}
                <div class="alcove-manual-limit">
                    <label class="alcove-label" for="axt-alcove-manual-limit">
                        Limit (ms)
                    </label>
                    <input
                        id="axt-alcove-manual-limit"
                        class="alcove-input alcove-num"
                        type="number"
                        inputMode="numeric"
                        min={500}
                        max={10000}
                        step={500}
                        value={manualSolLimit.value}
                        disabled={locked}
                        onInput={(event) => {
                            const next = event.currentTarget.valueAsNumber;
                            if (Number.isFinite(next)) manualSolLimit.value = next;
                        }}
                        onBlur={(event) => {
                            manualSolLimit.value = snapLimit(event.currentTarget.valueAsNumber);
                        }}
                    />
                </div>
                <div class="alcove-manual-judge">
                    <label class="alcove-label" for="axt-alcove-manual-jdg">
                        Jdg
                    </label>
                    <select
                        id="axt-alcove-manual-jdg"
                        class="alcove-select"
                        value={manualJdgId.value}
                        disabled={locked}
                        onChange={(event) => {
                            manualJdgId.value = event.currentTarget.value;
                        }}
                    >
                        <option value="builtin">[Built-in]</option>
                        {judges.map((file) => (
                            <option key={file.uuid} value={file.uuid}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
        </div>
    );
}
