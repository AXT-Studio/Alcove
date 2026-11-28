import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Send } from "lucide-preact";
import { languageLabel } from "./labels";
import { CustomPanel } from "./CustomPanel";
import { ManualPanel } from "./ManualPanel";
import { SamplePanel } from "./SamplePanel";
import {
    currentTab,
    sampleList,
    setSubmitTarget,
    setTab,
    solveFiles,
    submitCode,
    submitNote,
    submitTargetId,
    submitting,
    type Tab,
} from "./workspace";

const tabs: { id: Tab; label: string }[] = [
    { id: "sample", label: "Sample" },
    { id: "custom", label: "Custom" },
    { id: "manual", label: "Manual" },
];

const focusGroupSupported = Object.hasOwn(HTMLElement.prototype, "focusGroup");

export function BottomPanel() {
    const selected = currentTab.value;
    const [tabStop, setTabStop] = useState<Tab>(selected);
    const solves = solveFiles.value;
    const firstTabSync = useRef(true);

    useEffect(() => {
        setTabStop(selected);
        if (firstTabSync.current) {
            firstTabSync.current = false;
            return;
        }
        document.getElementById(`axt-alcove-tab-${selected}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [selected]);

    const onTabKey = (event: KeyboardEvent, tab: Tab) => {
        if (focusGroupSupported) return;
        const index = tabs.findIndex((item) => item.id === tab);
        let next = index;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        const id = tabs[next]?.id;
        if (!id) return;
        setTabStop(id);
        document.getElementById(`axt-alcove-tab-${id}`)?.focus();
    };

    return (
        <div class={selected === "manual" ? "alcove-bottom is-manual" : "alcove-bottom"}>
            <div class="alcove-tabbar">
                <div
                    id="axt-alcove-tabs"
                    class="alcove-tablist"
                    {...(focusGroupSupported ? ({ focusgroup: "tablist nomemory" } as { focusgroup: string }) : {})}
                    role={focusGroupSupported ? undefined : "tablist"}
                    aria-label="Tests"
                    tabindex={-1}
                    onBlur={(event) => {
                        const next = event.relatedTarget;
                        if (next instanceof Node && event.currentTarget.contains(next)) return;
                        setTabStop(currentTab.value);
                    }}
                >
                    {tabs.map((tab) => {
                        const isSelected = selected === tab.id;
                        return (
                            <button
                                key={tab.id}
                                id={`axt-alcove-tab-${tab.id}`}
                                type="button"
                                class="alcove-tab"
                                role={focusGroupSupported ? undefined : "tab"}
                                aria-selected={isSelected}
                                {...(focusGroupSupported && isSelected
                                    ? ({ focusgroupstart: "" } as { focusgroupstart: string })
                                    : {})}
                                tabindex={focusGroupSupported ? undefined : tabStop === tab.id ? 0 : -1}
                                onClick={() => setTab(tab.id)}
                                onKeyDown={(event) => onTabKey(event, tab.id)}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
                <div class="alcove-submit-group">
                    {submitNote.value ? (
                        <p
                            class={
                                submitNote.value === "Submit failed."
                                    ? "alcove-submit-note is-bad"
                                    : "alcove-submit-note"
                            }
                        >
                            {submitNote.value}
                        </p>
                    ) : null}
                    <label class="alcove-sr" for="axt-alcove-submit-target">
                        Submit target
                    </label>
                    <select
                        id="axt-alcove-submit-target"
                        class="alcove-select"
                        value={submitTargetId.value}
                        onChange={(event) => setSubmitTarget(event.currentTarget.value)}
                    >
                        {solves.map((file) => (
                            <option key={file.uuid} value={file.uuid}>
                                {solveOption(file.name, file.language, solves)}
                            </option>
                        ))}
                    </select>
                    <button
                        type="button"
                        class="alcove-btn alcove-primary alcove-icon-btn"
                        aria-label="Submit"
                        disabled={submitting.value}
                        onClick={() => void submitCode()}
                    >
                        <Send size={14} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>
            </div>
            <div class="alcove-panel-slot">
                <TestPanel tab="sample" tabIndex={sampleList.value.length === 0 ? 0 : undefined}>
                    <SamplePanel />
                </TestPanel>
                <TestPanel tab="custom">
                    <CustomPanel />
                </TestPanel>
                <TestPanel tab="manual">
                    <ManualPanel />
                </TestPanel>
            </div>
        </div>
    );
}

function TestPanel(props: { tab: Tab; tabIndex?: number; children: ComponentChildren }) {
    const selected = currentTab.value === props.tab;
    useEffect(() => {
        const panel = document.getElementById(`axt-alcove-panel-${props.tab}`);
        if (!panel) return;
        const onMatch = () => setTab(props.tab);
        panel.addEventListener("beforematch", onMatch);
        return () => panel.removeEventListener("beforematch", onMatch);
    }, [props.tab]);

    return (
        <div
            id={`axt-alcove-panel-${props.tab}`}
            role="tabpanel"
            aria-labelledby={`axt-alcove-tab-${props.tab}`}
            class="alcove-tabpanel"
            hidden={selected ? false : "until-found"}
            tabindex={selected ? props.tabIndex : undefined}
        >
            <div class="alcove-tabpanel-body">{props.children}</div>
        </div>
    );
}

function solveOption(
    name: string,
    language: (typeof solveFiles.value)[number]["language"],
    solves: { name: string; language: (typeof solveFiles.value)[number]["language"] }[],
): string {
    const twins = solves.filter((file) => file.name === name);
    if (twins.length < 2) return name;
    return `${name} (${languageLabel[language]})`;
}
