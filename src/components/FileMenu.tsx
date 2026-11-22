import { useEffect, useRef, useState } from "preact/hooks";
import { ChevronDown, Pencil, Plus, Trash } from "lucide-preact";
import { bindFileMenu, closePopover } from "./overlays";
import { useSession } from "./session";
import { canDeleteFile, kindLabel } from "./workspace-edits";
import type { CodeFile, FileKind } from "../utils/storage/types";

const ADD_KINDS: readonly FileKind[] = ["sol", "gen", "jdg"];

const KindBadge = ({ kind }: { kind: CodeFile["kind"] }) => (
    <span class="alcove-kind" data-kind={kind}>
        {kindLabel(kind)}
    </span>
);

export const FileMenu = () => {
    const session = useSession();
    const workspace = session.workspace.value;
    const active = workspace.files.find((file) => file.id === workspace.activeFileId);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const groupRef = useRef<HTMLDivElement>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draft, setDraft] = useState("");

    useEffect(() => {
        const trigger = triggerRef.current;
        const menu = menuRef.current;
        const group = groupRef.current;
        if (trigger === null || menu === null || group === null) return;
        return bindFileMenu(trigger, menu, group);
    }, []);

    useEffect(() => {
        if (editingId !== null && workspace.files.every((file) => file.id !== editingId)) setEditingId(null);
    }, [editingId, workspace.files]);

    const close = (event: { detail: number }): void => {
        const menu = menuRef.current;
        const trigger = triggerRef.current;
        if (menu === null || trigger === null) return;
        closePopover(menu, trigger, event.detail !== 0);
    };

    const commitRename = (file: CodeFile): void => {
        if (session.renameFile(file.id, draft)) setEditingId(null);
        else setDraft(file.name);
    };

    const remove = (file: CodeFile): void => {
        session.deleteFile(file.id);
        queueMicrotask(() => {
            if (document.activeElement?.isConnected) return;
            groupRef.current?.querySelector("button")?.focus();
        });
    };

    return (
        <>
            <button
                ref={triggerRef}
                id="alcove-file-trigger"
                class="alcove-file-trigger"
                type="button"
                aria-haspopup="menu"
                aria-expanded="false"
                commandfor="alcove-file-menu"
                command="toggle-popover"
            >
                {active === undefined ? (
                    <span class="alcove-file-name">ファイル</span>
                ) : (
                    <>
                        <KindBadge kind={active.kind} />
                        <span class="alcove-file-name">{active.name}</span>
                    </>
                )}
                <ChevronDown class="alcove-chevron" size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <div id="alcove-file-menu" ref={menuRef} popover="auto" class="alcove-popover alcove-file-menu">
                <div ref={groupRef} focusgroup="menu nomemory" aria-labelledby="alcove-file-trigger">
                    {workspace.files.map((file) => {
                        const deletable = canDeleteFile(workspace, file.id);
                        const editing = editingId === file.id;
                        return (
                            <div class="alcove-file-row" key={file.id}>
                                {editing ? (
                                    <input
                                        class="alcove-rename"
                                        aria-label={`${file.name} の新しい名前`}
                                        value={draft}
                                        autofocus
                                        onInput={(event) => setDraft(event.currentTarget.value)}
                                        onBlur={() => commitRename(file)}
                                        onKeyDown={(event) => {
                                            event.stopPropagation();
                                            if (event.key === "Enter") {
                                                event.preventDefault();
                                                commitRename(file);
                                            }
                                            if (event.key === "Escape") {
                                                event.preventDefault();
                                                setEditingId(null);
                                            }
                                        }}
                                    />
                                ) : (
                                    <button
                                        type="button"
                                        class="alcove-file-open"
                                        aria-current={file.id === workspace.activeFileId ? "true" : undefined}
                                        onClick={(event) => {
                                            session.selectFile(file.id);
                                            close(event);
                                        }}
                                    >
                                        <KindBadge kind={file.kind} />
                                        <span class="alcove-file-name">{file.name}</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    class="alcove-icon-button"
                                    aria-label={`${file.name} の名前を変更`}
                                    onClick={() => {
                                        setEditingId(file.id);
                                        setDraft(file.name);
                                    }}
                                >
                                    <Pencil size={14} strokeWidth={1.75} aria-hidden="true" />
                                </button>
                                <button
                                    type="button"
                                    class="alcove-icon-button"
                                    aria-label={`${file.name} を削除`}
                                    disabled={!deletable}
                                    onClick={() => remove(file)}
                                >
                                    <Trash size={14} strokeWidth={1.75} aria-hidden="true" />
                                </button>
                            </div>
                        );
                    })}
                    <hr />
                    <div class="alcove-add" role="group" aria-labelledby="alcove-add-label">
                        <span id="alcove-add-label">
                            <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
                            ファイル追加
                        </span>
                        {ADD_KINDS.map((kind) => (
                            <button
                                key={kind}
                                type="button"
                                aria-label={`${kindLabel(kind)} を追加`}
                                onClick={(event) => {
                                    session.addFile(kind);
                                    close(event);
                                }}
                            >
                                {kindLabel(kind)}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </>
    );
};
