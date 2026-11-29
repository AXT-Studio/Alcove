import { ChevronDown, Pencil, Plus, Settings, Trash } from "lucide-preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isSupportedLanguage, supportedLanguages, type SupportedLanguages } from "@/utils/language-adapters/protocol";
import { languageLabel } from "./labels";
import { bindDialogLightDismiss, bindPopover, closePopover, popoverSupported, toggleFallbackPopover } from "./overlay";
import {
    addFile,
    currentEditFile,
    defaultLanguage,
    deleteFile,
    editorFontSize,
    editorWrapWord,
    files,
    isKind,
    pendingDeleteFile,
    pendingDeleteId,
    renameFile,
    requestDelete,
    saveNote,
    selectFile,
    setDefaultLanguage,
    setEditorFontSize,
    setEditorWrapWord,
    settingsNote,
    snapEditorFontSize,
    solveFiles,
    type Kind,
} from "./workspace";

const kinds = ["Input", "Solve", "Judge"] as const;

export function Header() {
    const file = currentEditFile.value;
    const filePopover = useRef<HTMLDivElement>(null);
    const fileTrigger = useRef<HTMLButtonElement>(null);
    const settingsPopover = useRef<HTMLDivElement>(null);
    const settingsTrigger = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        const popover = filePopover.current;
        const trigger = fileTrigger.current;
        if (!popover || !trigger) return;
        return bindPopover(popover, trigger, "start", { matchWidth: true });
    }, []);

    useEffect(() => {
        const popover = settingsPopover.current;
        const trigger = settingsTrigger.current;
        if (!popover || !trigger) return;
        return bindPopover(popover, trigger, "end");
    }, []);

    return (
        <div class="alcove-topbar">
            <button
                ref={fileTrigger}
                id="axt-alcove-file-trigger"
                type="button"
                class="alcove-btn alcove-file-trigger"
                popovertarget="axt-alcove-files"
                aria-expanded="false"
                aria-controls="axt-alcove-files"
                onClick={() => {
                    const popover = filePopover.current;
                    const trigger = fileTrigger.current;
                    if (!popover || !trigger) return;
                    toggleFallbackPopover(popover, trigger, "start", { matchWidth: true });
                }}
            >
                {file ? <KindBadge kind={file.kind} /> : null}
                {file ? <LangBadge language={file.language} /> : null}
                <span class="alcove-file-name">{file?.name ?? "No file"}</span>
                <ChevronDown size={14} strokeWidth={1.75} class="alcove-chevron" aria-hidden="true" />
            </button>
            <div ref={filePopover} id="axt-alcove-files" class="alcove-float alcove-file-menu" popover="manual">
                <FileList />
            </div>
            <button
                ref={settingsTrigger}
                type="button"
                class="alcove-btn alcove-icon-btn alcove-ghost"
                popovertarget="axt-alcove-settings"
                aria-expanded="false"
                aria-controls="axt-alcove-settings"
                aria-label="Settings"
                onClick={() => {
                    const popover = settingsPopover.current;
                    const trigger = settingsTrigger.current;
                    if (!popover || !trigger) return;
                    toggleFallbackPopover(popover, trigger, "end");
                }}
            >
                <Settings size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <div
                ref={settingsPopover}
                id="axt-alcove-settings"
                class="alcove-float alcove-settings-menu"
                popover="auto"
            >
                <SettingsForm />
            </div>
            {saveNote.value ? <p class="alcove-save-note">{saveNote.value}</p> : null}
        </div>
    );
}

function FileList() {
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState("");
    const [adding, setAdding] = useState(false);
    const skipBlur = useRef(false);

    const commit = (input: HTMLInputElement) => {
        if (!editingId) return;
        const name = input.value.trim();
        if (!name) {
            input.setCustomValidity("Enter a name.");
            input.reportValidity();
            return;
        }
        input.setCustomValidity("");
        if (renameFile(editingId, name)) setEditingId(null);
    };

    return (
        <>
            <ul class="alcove-file-list">
                {files.value.map((file) => {
                    const lastSolve = file.kind === "Solve" && solveFiles.value.length <= 1;
                    const editing = editingId === file.uuid;
                    return (
                        <li
                            key={file.uuid}
                            class="alcove-file-row"
                            aria-current={file.uuid === currentEditFile.value?.uuid ? "true" : undefined}
                        >
                            {editing ? (
                                <div class="alcove-file-edit">
                                    <KindBadge kind={file.kind} />
                                    <LangBadge language={file.language} />
                                    <input
                                        class="alcove-input alcove-rename"
                                        aria-label="File name"
                                        value={draft}
                                        autofocus
                                        onInput={(event) => {
                                            event.currentTarget.setCustomValidity("");
                                            setDraft(event.currentTarget.value);
                                        }}
                                        onKeyDown={(event) => {
                                            if (event.key === "Escape") {
                                                event.stopPropagation();
                                                skipBlur.current = true;
                                                setEditingId(null);
                                            }
                                            if (event.key === "Enter") {
                                                event.preventDefault();
                                                commit(event.currentTarget);
                                            }
                                        }}
                                        onBlur={(event) => {
                                            if (skipBlur.current) {
                                                skipBlur.current = false;
                                                return;
                                            }
                                            const name = event.currentTarget.value.trim();
                                            if (!name || name === file.name) {
                                                setEditingId(null);
                                                return;
                                            }
                                            renameFile(file.uuid, name);
                                            setEditingId(null);
                                        }}
                                    />
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    class="alcove-file-open"
                                    onClick={() => {
                                        selectFile(file.uuid);
                                        closePopover("axt-alcove-files");
                                        document.getElementById("axt-alcove-file-trigger")?.focus();
                                    }}
                                >
                                    <KindBadge kind={file.kind} />
                                    <LangBadge language={file.language} />
                                    <span class="alcove-file-name">{file.name}</span>
                                </button>
                            )}
                            <button
                                type="button"
                                class="alcove-btn alcove-icon-btn alcove-ghost"
                                aria-label={`Rename ${file.name}`}
                                onClick={() => {
                                    skipBlur.current = false;
                                    setDraft(file.name);
                                    setEditingId(file.uuid);
                                }}
                            >
                                <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                            <button
                                type="button"
                                class="alcove-btn alcove-icon-btn alcove-ghost alcove-danger-hover"
                                aria-disabled={lastSolve ? "true" : undefined}
                                aria-label={lastSolve ? "At least one Solve file is required." : `Delete ${file.name}`}
                                onClick={() => {
                                    if (lastSolve) return;
                                    requestDelete(file.uuid);
                                }}
                            >
                                <Trash size={13} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                        </li>
                    );
                })}
            </ul>
            {adding ? (
                <AddFileForm
                    onCancel={() => setAdding(false)}
                    onAdded={() => {
                        setAdding(false);
                        closePopover("axt-alcove-files");
                        document.getElementById("axt-alcove-file-trigger")?.focus();
                    }}
                />
            ) : (
                <div class="alcove-file-footer">
                    <button
                        type="button"
                        class="alcove-btn alcove-add-toggle"
                        onClick={() => {
                            setEditingId(null);
                            setAdding(true);
                        }}
                    >
                        <Plus size={14} strokeWidth={1.75} aria-hidden="true" /> Add file
                    </button>
                </div>
            )}
        </>
    );
}

function AddFileForm(props: { onCancel: () => void; onAdded: () => void }) {
    const [kind, setKind] = useState<Kind>("Solve");
    const [language, setLanguage] = useState<SupportedLanguages>(defaultLanguage.value);
    const nameRef = useRef<HTMLInputElement>(null);

    const onSubmit = (event: Event) => {
        event.preventDefault();
        const input = nameRef.current;
        if (!input) return;
        const name = input.value.trim();
        if (!name) {
            input.setCustomValidity("Enter a name.");
            input.reportValidity();
            return;
        }
        input.setCustomValidity("");
        if (addFile({ name, kind, language })) props.onAdded();
    };

    return (
        <form class="alcove-add-file" onSubmit={onSubmit}>
            <div class="alcove-add-file-row">
                <div class="alcove-field">
                    <label class="alcove-label" for="axt-alcove-new-kind">
                        Kind
                    </label>
                    <select
                        id="axt-alcove-new-kind"
                        name="kind"
                        class="alcove-select"
                        value={kind}
                        onChange={(event) => {
                            const value = event.currentTarget.value;
                            if (isKind(value)) setKind(value);
                        }}
                    >
                        {kinds.map((item) => (
                            <option key={item} value={item}>
                                {item}
                            </option>
                        ))}
                    </select>
                </div>
                <div class="alcove-field">
                    <label class="alcove-label" for="axt-alcove-new-language">
                        Language
                    </label>
                    <select
                        id="axt-alcove-new-language"
                        name="language"
                        class="alcove-select"
                        value={language}
                        onChange={(event) => {
                            const value = event.currentTarget.value;
                            if (isSupportedLanguage(value)) setLanguage(value);
                        }}
                    >
                        {supportedLanguages.map((item) => (
                            <option key={item} value={item}>
                                {languageLabel[item]}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
            <div class="alcove-field">
                <label class="alcove-label" for="axt-alcove-new-name">
                    Name
                </label>
                <input
                    ref={nameRef}
                    id="axt-alcove-new-name"
                    name="name"
                    class="alcove-input"
                    required
                    autofocus
                    onInput={(event) => event.currentTarget.setCustomValidity("")}
                />
            </div>
            <div class="alcove-form-actions">
                <button type="button" class="alcove-btn" onClick={props.onCancel}>
                    Cancel
                </button>
                <button type="submit" class="alcove-btn alcove-primary">
                    Add file
                </button>
            </div>
        </form>
    );
}

function SettingsForm() {
    const [fontDraft, setFontDraft] = useState(String(editorFontSize.value));

    useEffect(() => {
        setFontDraft(String(editorFontSize.value));
    }, [editorFontSize.value]);

    return (
        <form
            class="alcove-settings-form"
            onSubmit={(event) => {
                event.preventDefault();
                closePopover("axt-alcove-settings");
            }}
        >
            <h2 class="alcove-heading">Settings</h2>
            <div class="alcove-field">
                <label class="alcove-label" for="axt-alcove-default-language">
                    Default language
                </label>
                <p id="axt-alcove-default-hint" class="alcove-hint">
                    Used when a problem has no Solve file yet.
                </p>
                <select
                    id="axt-alcove-default-language"
                    class="alcove-select"
                    aria-describedby="axt-alcove-default-hint"
                    value={defaultLanguage.value}
                    onChange={(event) => {
                        const value = event.currentTarget.value;
                        if (isSupportedLanguage(value)) void setDefaultLanguage(value);
                    }}
                >
                    {supportedLanguages.map((item) => (
                        <option key={item} value={item}>
                            {languageLabel[item]}
                        </option>
                    ))}
                </select>
            </div>
            <div class="alcove-field">
                <label class="alcove-label" for="axt-alcove-editor-font-size">
                    Editor font size (px)
                </label>
                <input
                    id="axt-alcove-editor-font-size"
                    class="alcove-input alcove-num"
                    type="number"
                    inputMode="numeric"
                    min={6}
                    max={100}
                    step={1}
                    value={fontDraft}
                    onInput={(event) => {
                        setFontDraft(event.currentTarget.value);
                        const next = event.currentTarget.valueAsNumber;
                        if (Number.isFinite(next) && next >= 6 && next <= 100) {
                            void setEditorFontSize(next);
                        }
                    }}
                    onBlur={(event) => {
                        const snapped = snapEditorFontSize(event.currentTarget.valueAsNumber);
                        setFontDraft(String(snapped));
                        if (snapped !== editorFontSize.value) void setEditorFontSize(snapped);
                    }}
                />
            </div>
            <label class="alcove-check" for="axt-alcove-editor-wrap">
                <input
                    id="axt-alcove-editor-wrap"
                    type="checkbox"
                    checked={editorWrapWord.value}
                    onChange={(event) => {
                        void setEditorWrapWord(event.currentTarget.checked);
                    }}
                />
                <span>Wrap long lines</span>
            </label>
            <div class="alcove-settings-footer">
                {settingsNote.value ? <p class="alcove-hint">{settingsNote.value}</p> : <span />}
                <button
                    type="button"
                    class="alcove-btn"
                    popovertarget="axt-alcove-settings"
                    popovertargetaction="hide"
                    onClick={() => {
                        if (!popoverSupported()) closePopover("axt-alcove-settings");
                    }}
                >
                    Close
                </button>
            </div>
        </form>
    );
}

function KindBadge(props: { kind: Kind }) {
    return <span class={`alcove-kind alcove-kind-${props.kind}`}>{props.kind}</span>;
}

function LangBadge(props: { language: SupportedLanguages }) {
    return <span class="alcove-lang">{languageLabel[props.language]}</span>;
}

export function DeleteDialog() {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const file = pendingDeleteFile.value;

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        return bindDialogLightDismiss(dialog);
    }, []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || !file || dialog.open) return;
        dialog.showModal();
    }, [file?.uuid]);

    return (
        <dialog
            ref={dialogRef}
            id="axt-alcove-delete"
            class="alcove-dialog"
            closedby="any"
            aria-labelledby="axt-alcove-delete-title"
            aria-describedby="axt-alcove-delete-desc"
            onClose={(event) => {
                const dialog = event.currentTarget;
                const id = pendingDeleteId.value;
                const shouldDelete = dialog.returnValue === "delete";
                dialog.returnValue = "";
                pendingDeleteId.value = null;
                if (!shouldDelete || !id) return;
                deleteFile(id);
                closePopover("axt-alcove-files");
                document.getElementById("axt-alcove-file-trigger")?.focus();
            }}
        >
            <form method="dialog" class="alcove-dialog-form">
                <h1 id="axt-alcove-delete-title" class="alcove-heading">
                    {file ? `Delete ${file.name}?` : "Delete file?"}
                </h1>
                <p id="axt-alcove-delete-desc" class="alcove-hint">
                    Removes this file from the problem.
                </p>
                <div class="alcove-form-actions">
                    <button type="submit" class="alcove-btn" value="cancel" autofocus>
                        Cancel
                    </button>
                    <button type="submit" class="alcove-btn alcove-danger" value="delete">
                        Delete
                    </button>
                </div>
            </form>
        </dialog>
    );
}
