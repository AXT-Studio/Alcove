import { CircleStop, Play } from "lucide-preact";
import { verdictLabel } from "./labels";
import { VerdictBadge } from "./VerdictBadge";
import {
    canRunCustom,
    clearCustomResult,
    copyWrongCase,
    customCount,
    customGenId,
    customJdgId,
    customLimits,
    customNote,
    customProgress,
    customRefId,
    customResults,
    customSolId,
    customStatus,
    customTime,
    hasWrongCase,
    inputFiles,
    judgeFiles,
    runCustom,
    runLock,
    snapCount,
    snapLimit,
    solveFiles,
    type StepName,
} from "./workspace";

const steps: { step: StepName; label: string }[] = [
    { step: "gen", label: "Gen" },
    { step: "sol", label: "Sol" },
    { step: "ref", label: "Ref" },
    { step: "jdg", label: "Jdg" },
];

export function CustomPanel() {
    const locked = runLock.value !== null;
    const running = runLock.value === "custom";
    const inputs = inputFiles.value;
    const solves = solveFiles.value;
    const judges = judgeFiles.value;
    const progress = customProgress.value;
    const status = customStatus.value;
    const detail = progress ? null : (customResults.value.at(-1)?.detail ?? null);
    const visible = progress ?? status ?? "—";
    const spoken = progress ? progress.replace("/", " of ") : status ? verdictLabel[status] : "No result";
    const time = customTime.value;

    return (
        <div class="alcove-custom">
            <div class="alcove-custom-row">
                <label class="alcove-combo" for="axt-alcove-gen">
                    <span>Gen</span>
                    <select
                        id="axt-alcove-gen"
                        class="alcove-select"
                        value={customGenId.value}
                        disabled={locked || inputs.length === 0}
                        onChange={(event) => {
                            customGenId.value = event.currentTarget.value;
                            clearCustomResult();
                        }}
                    >
                        {inputs.map((file) => (
                            <option key={file.uuid} value={file.uuid}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label class="alcove-combo" for="axt-alcove-sol">
                    <span>Sol</span>
                    <select
                        id="axt-alcove-sol"
                        class="alcove-select"
                        value={customSolId.value}
                        disabled={locked}
                        onChange={(event) => {
                            customSolId.value = event.currentTarget.value;
                            clearCustomResult();
                        }}
                    >
                        {solves.map((file) => (
                            <option key={file.uuid} value={file.uuid}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label class="alcove-combo" for="axt-alcove-ref">
                    <span>Ref</span>
                    <select
                        id="axt-alcove-ref"
                        class="alcove-select"
                        value={customRefId.value}
                        disabled={locked}
                        onChange={(event) => {
                            customRefId.value = event.currentTarget.value;
                            clearCustomResult();
                        }}
                    >
                        <option value="none">[None]</option>
                        {solves.map((file) => (
                            <option key={file.uuid} value={file.uuid}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label class="alcove-combo" for="axt-alcove-jdg">
                    <span>Jdg</span>
                    <select
                        id="axt-alcove-jdg"
                        class="alcove-select"
                        value={customJdgId.value}
                        disabled={locked}
                        onChange={(event) => {
                            customJdgId.value = event.currentTarget.value;
                            clearCustomResult();
                        }}
                    >
                        <option value="builtin">[Built-in]</option>
                        {judges.map((file) => (
                            <option key={file.uuid} value={file.uuid}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label class="alcove-combo alcove-combo-num" for="axt-alcove-count">
                    <span>Runs</span>
                    <input
                        id="axt-alcove-count"
                        class="alcove-input alcove-num"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100}
                        step={1}
                        value={customCount.value}
                        disabled={locked}
                        onInput={(event) => {
                            const next = event.currentTarget.valueAsNumber;
                            if (Number.isFinite(next)) customCount.value = next;
                        }}
                        onBlur={(event) => {
                            const next = snapCount(event.currentTarget.valueAsNumber);
                            const changed = next !== customCount.value;
                            customCount.value = next;
                            if (changed && runLock.value === null) clearCustomResult();
                        }}
                    />
                </label>
            </div>
            <div class="alcove-custom-row alcove-custom-bottom">
                <fieldset class="alcove-limits">
                    <legend class="alcove-limits-legend">Time limit (ms)</legend>
                    <div class="alcove-limits-grid">
                        {steps.map(({ step, label }) => (
                            <label class="alcove-combo alcove-combo-num" key={step} for={`axt-alcove-limit-${step}`}>
                                <span>{label}</span>
                                <input
                                    id={`axt-alcove-limit-${step}`}
                                    class="alcove-input alcove-num"
                                    type="number"
                                    inputMode="numeric"
                                    min={500}
                                    max={10000}
                                    step={500}
                                    value={customLimits.value[step]}
                                    disabled={locked}
                                    onInput={(event) => {
                                        const next = event.currentTarget.valueAsNumber;
                                        if (Number.isFinite(next)) {
                                            customLimits.value = { ...customLimits.value, [step]: next };
                                        }
                                    }}
                                    onBlur={(event) => {
                                        const next = snapLimit(event.currentTarget.valueAsNumber);
                                        const changed = next !== customLimits.value[step];
                                        customLimits.value = { ...customLimits.value, [step]: next };
                                        if (changed && runLock.value === null) clearCustomResult();
                                    }}
                                />
                            </label>
                        ))}
                    </div>
                </fieldset>
                <div class="alcove-custom-actions">
                    <button
                        type="button"
                        class="alcove-btn alcove-primary"
                        disabled={!running && (locked || !canRunCustom.value)}
                        onClick={() => void runCustom()}
                    >
                        {running ? (
                            <CircleStop size={13} strokeWidth={2} aria-hidden="true" />
                        ) : (
                            <Play size={12} strokeWidth={2} aria-hidden="true" />
                        )}
                        {running ? "Stop" : "Run"}
                    </button>
                    <VerdictBadge tone={progress ? null : status} visible={visible} spoken={spoken} />
                    {detail ? <span class="alcove-detail">{detail}</span> : null}
                    <span class="alcove-meter">
                        <span class="alcove-sr">Last run </span>
                        {time === null ? "—" : `${Math.round(time)} ms`}
                    </span>
                    <button
                        type="button"
                        class="alcove-btn"
                        disabled={locked || !hasWrongCase.value}
                        onClick={() => copyWrongCase()}
                    >
                        Copy wrong case
                    </button>
                </div>
            </div>
            {inputs.length === 0 ? <p class="alcove-hint">No input file.</p> : null}
            {customNote.value ? <p class="alcove-error">{customNote.value}</p> : null}
        </div>
    );
}
