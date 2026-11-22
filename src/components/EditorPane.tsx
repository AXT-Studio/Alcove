import { useEffect, useRef, useState } from "preact/hooks";
import { editorPageOrigin, editorPageUrl, isEditorFrameMessage } from "./editor-channel";
import type { AlcoveEditor } from "./monaco-env";
import { useSession } from "./session";

const EmbeddedEditor = () => {
    const session = useSession();
    const workspace = session.workspace.value;
    const active = workspace.files.find((file) => file.id === workspace.activeFileId);
    const host = useRef<HTMLDivElement>(null);
    const editorRef = useRef<AlcoveEditor | null>(null);
    const applying = useRef(false);
    const activeId = useRef(workspace.activeFileId);
    const files = useRef(workspace.files);
    const setCode = useRef(session.setCode);
    const [fallback, setFallback] = useState(false);
    activeId.current = workspace.activeFileId;
    files.current = workspace.files;
    setCode.current = session.setCode;

    useEffect(() => {
        const container = host.current;
        if (container === null) return;
        let disposed = false;
        let editor: AlcoveEditor | undefined;
        let subscription: { dispose: () => void } | undefined;
        void import("./monaco-env")
            .then((mod) => {
                if (disposed) return;
                const current = files.current.find((file) => file.id === activeId.current);
                editor = mod.createAlcoveEditor(container, current?.code ?? "");
                editorRef.current = editor;
                subscription = editor.onDidChangeModelContent(() => {
                    if (applying.current || editor === undefined) return;
                    setCode.current(activeId.current, editor.getValue());
                });
            })
            .catch(() => {
                if (!disposed) setFallback(true);
            });
        return () => {
            disposed = true;
            subscription?.dispose();
            editor?.dispose();
            editorRef.current = null;
        };
    }, []);

    useEffect(() => {
        const editor = editorRef.current;
        const current = files.current.find((file) => file.id === workspace.activeFileId);
        if (editor === null || current === undefined || editor.getValue() === current.code) return;
        applying.current = true;
        editor.setValue(current.code);
        applying.current = false;
    }, [workspace.activeFileId]);

    if (active === undefined) return <div class="alcove-editor" />;

    return (
        <div class="alcove-editor">
            {fallback ? (
                <textarea
                    class="alcove-fallback"
                    spellcheck={false}
                    aria-label="コード"
                    value={active.code}
                    onInput={(event) => session.setCode(active.id, event.currentTarget.value)}
                />
            ) : (
                <div class="alcove-monaco" ref={host} />
            )}
        </div>
    );
};

const FrameEditor = () => {
    const session = useSession();
    const workspace = session.workspace.value;
    const active = workspace.files.find((file) => file.id === workspace.activeFileId);
    const frameRef = useRef<HTMLIFrameElement>(null);
    const ready = useRef(false);
    const origin = useRef("");
    const activeId = useRef(workspace.activeFileId);
    const files = useRef(workspace.files);
    const setCode = useRef(session.setCode);
    activeId.current = workspace.activeFileId;
    files.current = workspace.files;
    setCode.current = session.setCode;

    useEffect(() => {
        const frame = frameRef.current;
        if (frame === null) return;
        origin.current = editorPageOrigin();
        const onMessage = (event: MessageEvent): void => {
            if (event.origin !== origin.current || event.source !== frame.contentWindow) return;
            if (!isEditorFrameMessage(event.data)) return;
            if (event.data.kind === "ready") {
                ready.current = true;
                const current = files.current.find((file) => file.id === activeId.current);
                frame.contentWindow?.postMessage(
                    { channel: "alcove-editor", kind: "set-value", value: current?.code ?? "" },
                    origin.current,
                );
                return;
            }
            setCode.current(activeId.current, event.data.value);
        };
        window.addEventListener("message", onMessage);
        return () => {
            ready.current = false;
            window.removeEventListener("message", onMessage);
        };
    }, []);

    useEffect(() => {
        const frame = frameRef.current;
        if (frame === null || !ready.current) return;
        const current = files.current.find((file) => file.id === workspace.activeFileId);
        if (current === undefined) return;
        frame.contentWindow?.postMessage(
            { channel: "alcove-editor", kind: "set-value", value: current.code },
            origin.current,
        );
    }, [workspace.activeFileId]);

    if (active === undefined) return <div class="alcove-editor" />;

    return (
        <div class="alcove-editor">
            <iframe ref={frameRef} class="alcove-monaco" title="コード" src={editorPageUrl()} />
        </div>
    );
};

export const EditorPane = () => (import.meta.env.MODE === "test" ? <EmbeddedEditor /> : <FrameEditor />);
