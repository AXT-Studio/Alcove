import { Play } from "lucide-preact";
import type { SampleCase } from "../utils/website-adapters";
import type { Verdict } from "../utils/test-runner/runner";
import { useSession } from "./session";

const markOf = (verdict: Verdict | undefined, running: boolean): string => {
    if (running) return "…";
    return verdict ?? "";
};

const Pill = ({ sample }: { sample: SampleCase }) => {
    const session = useSession();
    const state = session.sampleRuns.value[sample.label];
    const batch = session.sampleBatch.value;
    const running = state?.running === true;
    const verdict = state?.result?.verdict;
    const open = (): void => {
        const result = state?.result;
        session.loadCase({
            input: result?.input ?? sample.input,
            expected: result?.expected ?? sample.expected,
            actual: result?.actual ?? "",
            errorMessage: result?.errorMessage,
            verdict: result?.verdict,
            time: result?.time,
            switchTab: true,
        });
    };
    return (
        <span class="alcove-pill" data-verdict={verdict ?? "idle"} data-running={running ? "true" : undefined}>
            <button type="button" onClick={open} aria-label={`サンプル ${sample.label} の結果を開く`}>
                {running || verdict !== undefined ? (
                    <span class="alcove-pill-mark">{markOf(verdict, running)}</span>
                ) : null}
                <span>{sample.label}</span>
            </button>
            <button
                type="button"
                aria-label={`サンプル ${sample.label} を実行`}
                disabled={running || batch}
                onClick={() => session.runSample(sample.label)}
            >
                <Play size={12} strokeWidth={1.75} aria-hidden="true" />
            </button>
        </span>
    );
};

export const SampleTab = () => {
    const session = useSession();
    const batch = session.sampleBatch.value;
    const message = session.sampleMessage.value;
    const busy = batch || session.samples.some((sample) => session.sampleRuns.value[sample.label]?.running);
    return (
        <div class="alcove-sample">
            <button
                type="button"
                class="alcove-sample-all"
                disabled={busy || session.samples.length === 0}
                onClick={() => session.runAllSamples()}
            >
                <Play size={12} strokeWidth={1.75} aria-hidden="true" />
                全実行
            </button>
            {session.samples.length === 0 ? (
                <span class="alcove-muted">サンプルがありません。</span>
            ) : (
                session.samples.map((sample) => <Pill key={sample.label} sample={sample} />)
            )}
            {message === "" ? null : (
                <span class="alcove-error" role="alert">
                    {message}
                </span>
            )}
        </div>
    );
};
