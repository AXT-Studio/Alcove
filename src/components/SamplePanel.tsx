import { Play } from "lucide-preact";
import { verdictLabel } from "./labels";
import {
    openSampleInManual,
    runLock,
    runSamples,
    sampleError,
    sampleList,
    sampleStatus,
    type SampleState,
} from "./workspace";

export function SamplePanel() {
    const samples = sampleList.value;
    const locked = runLock.value !== null;
    return (
        <div class="alcove-sample-row">
            <button
                type="button"
                class="alcove-btn alcove-primary"
                disabled={locked || samples.length === 0}
                onClick={() => void runSamples(samples.map((sample) => sample.name))}
            >
                <Play size={13} strokeWidth={2} aria-hidden="true" />
                Run all
            </button>
            {sampleError.value ? <p class="alcove-error">{sampleError.value}</p> : null}
            {!sampleError.value && samples.length === 0 ? <p class="alcove-hint">No samples on this page.</p> : null}
            {samples.map((sample) => {
                const state = sampleStatus.value[sample.name] ?? "idle";
                return (
                    <div
                        key={sample.name}
                        class={`alcove-pill is-${state}`}
                        role="group"
                        aria-label={`Sample ${sample.name}`}
                    >
                        <button type="button" class="alcove-pill-open" onClick={() => openSampleInManual(sample.name)}>
                            <span class="alcove-sr">Open sample </span>
                            <span class="alcove-pill-num">{sample.name}</span>
                            <SampleVerdict state={state} />
                            <span class="alcove-sr"> in Manual</span>
                        </button>
                        <button
                            type="button"
                            class="alcove-pill-run"
                            aria-label={`Run sample ${sample.name}`}
                            disabled={locked}
                            onClick={() => void runSamples([sample.name])}
                        >
                            <Play size={12} strokeWidth={2} aria-hidden="true" />
                        </button>
                    </div>
                );
            })}
        </div>
    );
}

function SampleVerdict(props: { state: SampleState }) {
    const visible = props.state === "idle" ? "—" : props.state === "running" ? "WJ" : props.state;
    const spoken =
        props.state === "idle" ? "Not run" : props.state === "running" ? "Running" : verdictLabel[props.state];
    return (
        <span class={`alcove-pill-verdict is-${props.state}`}>
            {visible}
            <span class="alcove-sr">, {spoken}</span>
        </span>
    );
}
