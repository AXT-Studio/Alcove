import { useEffect } from "preact/hooks";
import { Send } from "lucide-preact";
import { CustomTab } from "./CustomTab";
import { ManualTab } from "./ManualTab";
import { SampleTab } from "./SampleTab";
import type { PanelTab } from "./session";
import { useSession } from "./session";
import { filesOfKind, kindLabel } from "./workspace-edits";

const TABS: readonly { id: PanelTab; label: string }[] = [
    { id: "sample", label: "Sample" },
    { id: "custom", label: "Custom" },
    { id: "manual", label: "Manual" },
];

export const BottomPanel = () => {
    const session = useSession();
    const tab = session.tab.value;
    const workspace = session.workspace.value;
    const submit = session.submitState.value;
    const sols = filesOfKind(workspace, "sol");

    useEffect(() => {
        const selected = document.getElementById(`alcove-tab-${tab}`);
        selected?.scrollIntoView({
            block: "nearest",
            inline: "nearest",
            container: "nearest",
        } as ScrollIntoViewOptions);
    }, [tab]);

    useEffect(() => {
        const panels = document.querySelectorAll<HTMLElement>("#axt-alcove-app [data-panel]");
        const onBeforeMatch = (event: Event): void => {
            const panel = event.currentTarget;
            if (!(panel instanceof HTMLElement)) return;
            const next = panel.dataset.panel;
            if (next === "sample" || next === "custom" || next === "manual") session.tab.value = next;
        };
        for (const panel of panels) panel.addEventListener("beforematch", onBeforeMatch);
        return () => {
            for (const panel of panels) panel.removeEventListener("beforematch", onBeforeMatch);
        };
    }, [session]);

    const reveal = (next: PanelTab): void => {
        session.tab.value = next;
    };

    return (
        <div class="alcove-bottom">
            <div class="alcove-stage">
                {TABS.map((item) => {
                    const selected = item.id === tab;
                    return (
                        <div
                            key={item.id}
                            role="tabpanel"
                            id={`alcove-panel-${item.id}`}
                            class="alcove-panel"
                            aria-labelledby={`alcove-tab-${item.id}`}
                            hidden={selected ? undefined : "until-found"}
                            data-panel={item.id}
                        >
                            <div class="alcove-panel-body">
                                {item.id === "sample" ? <SampleTab /> : null}
                                {item.id === "custom" ? <CustomTab /> : null}
                                {item.id === "manual" ? <ManualTab /> : null}
                            </div>
                        </div>
                    );
                })}
            </div>
            {submit.error === "" ? null : (
                <p class="alcove-error alcove-submit-error" role="alert">
                    {submit.error}
                </p>
            )}
            <div class="alcove-bar">
                <div focusgroup="tablist nomemory" aria-label="テスト" class="alcove-tabs">
                    {TABS.map((item) => {
                        const selected = item.id === tab;
                        return (
                            <button
                                key={item.id}
                                id={`alcove-tab-${item.id}`}
                                type="button"
                                aria-selected={selected ? "true" : "false"}
                                focusgroupstart={selected ? "true" : undefined}
                                onClick={() => reveal(item.id)}
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </div>
                <div class="alcove-submit">
                    <span class="alcove-kind" data-kind="sol" aria-hidden="true">
                        {kindLabel("sol")}
                    </span>
                    <select
                        aria-label="提出対象"
                        value={workspace.submitFileId}
                        onChange={(event) => session.setSubmitFile(event.currentTarget.value)}
                    >
                        {sols.map((file) => (
                            <option key={file.id} value={file.id}>
                                {file.name}
                            </option>
                        ))}
                    </select>
                    <button
                        type="button"
                        class="alcove-submit-button"
                        aria-label="提出"
                        disabled={submit.busy}
                        onClick={() => session.submit()}
                    >
                        <Send size={13} strokeWidth={1.75} aria-hidden="true" />
                        提出
                    </button>
                </div>
            </div>
        </div>
    );
};
