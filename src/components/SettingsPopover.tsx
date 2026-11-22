import { useEffect, useRef, useState } from "preact/hooks";
import { Settings } from "lucide-preact";
import { bindAnchoredPopover } from "./overlays";
import { useSession } from "./session";
import type { JudgeMode } from "../utils/storage/types";

const NumberField = ({
    label,
    value,
    valid,
    step,
    inputMode,
    onCommit,
}: {
    label: string;
    value: number;
    valid: (next: number) => boolean;
    step: string;
    inputMode: "numeric" | "decimal";
    onCommit: (next: number) => void;
}) => {
    const [draft, setDraft] = useState<string | null>(null);
    const shown = draft ?? String(value);
    const parsed = Number(shown);
    const invalid = shown.trim() === "" || !Number.isFinite(parsed) || !valid(parsed);
    return (
        <label>
            <span>{label}</span>
            <input
                type="number"
                inputMode={inputMode}
                step={step}
                value={shown}
                aria-invalid={invalid}
                onInput={(event) => {
                    const raw = event.currentTarget.value;
                    setDraft(raw);
                    const next = Number(raw);
                    if (raw.trim() !== "" && Number.isFinite(next) && valid(next)) onCommit(next);
                }}
                onBlur={() => setDraft(null)}
            />
        </label>
    );
};

export const SettingsPopover = () => {
    const session = useSession();
    const settings = session.settings.value;
    const error = session.saveError.value;
    const triggerRef = useRef<HTMLButtonElement>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const trigger = triggerRef.current;
        const dialog = dialogRef.current;
        if (trigger === null || dialog === null) return;
        return bindAnchoredPopover(trigger, dialog);
    }, []);

    const mode = (value: string): JudgeMode => (value === "exact" ? "exact" : "token");

    return (
        <>
            <button
                ref={triggerRef}
                id="alcove-settings-trigger"
                class="alcove-icon-button alcove-gear"
                type="button"
                aria-label="設定"
                aria-expanded="false"
                commandfor="alcove-settings"
                command="toggle-popover"
            >
                <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <dialog
                ref={dialogRef}
                id="alcove-settings"
                popover="auto"
                class="alcove-popover alcove-settings"
                aria-labelledby="alcove-settings-title"
            >
                <h2 id="alcove-settings-title">設定</h2>
                <label class="alcove-check">
                    <input
                        type="checkbox"
                        checked={settings.isStrict}
                        autofocus
                        onChange={(event) => session.patchSettings({ isStrict: event.currentTarget.checked })}
                    />
                    <span>isStrict</span>
                </label>
                <NumberField
                    label="defaultTimeLimit (ms)"
                    value={settings.defaultTimeLimit}
                    valid={(next) => next > 0}
                    step="any"
                    inputMode="decimal"
                    onCommit={(defaultTimeLimit) => session.patchSettings({ defaultTimeLimit })}
                />
                <label>
                    <span>defaultJudgeMode</span>
                    <select
                        value={settings.defaultJudgeMode}
                        onChange={(event) =>
                            session.patchSettings({ defaultJudgeMode: mode(event.currentTarget.value) })
                        }
                    >
                        <option value="token">token</option>
                        <option value="exact">exact</option>
                    </select>
                </label>
                <NumberField
                    label="defaultFloatTolerance"
                    value={settings.defaultFloatTolerance}
                    valid={(next) => next >= 0}
                    step="any"
                    inputMode="decimal"
                    onCommit={(defaultFloatTolerance) => session.patchSettings({ defaultFloatTolerance })}
                />
                {error === "" ? null : (
                    <p class="alcove-error" role="alert">
                        {error}
                    </p>
                )}
                <button class="alcove-close" type="button" commandfor="alcove-settings" command="hide-popover">
                    閉じる
                </button>
            </dialog>
        </>
    );
};
