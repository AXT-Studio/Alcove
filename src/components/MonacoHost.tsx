import { useEffect, useRef } from "preact/hooks";
import { isMonacoFrameMessage, type MonacoHostMessage } from "./monacoProtocol";
import { closePopover } from "./overlay";
import { applyEditorChange, currentEditId, editLanguage, editorFontSize, editorWrapWord, files } from "./workspace";

function extensionOrigin(): string {
    return new URL(browser.runtime.getURL("/monaco.html")).origin;
}

export function MonacoHost() {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const frameReady = useRef(false);
    const syncedWindow = useRef<Window | null>(null);
    const syncedKey = useRef("");
    const fileId = currentEditId.value;
    const language = editLanguage.value;
    const fontSize = editorFontSize.value;
    const wordWrap = editorWrapWord.value;

    const postOptions = () => {
        const iframe = iframeRef.current;
        if (!iframe?.contentWindow || !frameReady.current) return;
        const message = {
            type: "alcove:monaco:options",
            fontSize: editorFontSize.value,
            wordWrap: editorWrapWord.value,
        } satisfies MonacoHostMessage;
        iframe.contentWindow.postMessage(message, extensionOrigin());
    };

    const postOpen = () => {
        const iframe = iframeRef.current;
        const file = files.value.find((item) => item.uuid === currentEditId.value);
        if (!iframe?.contentWindow || !frameReady.current || !file) return;
        const key = `${file.uuid}:${file.language}`;
        if (syncedKey.current === key) return;
        syncedKey.current = key;
        const message = {
            type: "alcove:monaco:open",
            fileId: file.uuid,
            value: file.code,
            language: file.language,
        } satisfies MonacoHostMessage;
        iframe.contentWindow.postMessage(message, extensionOrigin());
    };
    const syncFrame = () => {
        const frame = iframeRef.current?.contentWindow ?? null;
        if (!frame) return;
        frameReady.current = true;
        if (syncedWindow.current !== frame) syncedKey.current = "";
        syncedWindow.current = frame;
        postOptions();
        postOpen();
    };
    const syncRef = useRef(syncFrame);
    syncRef.current = syncFrame;

    useEffect(() => {
        const iframe = iframeRef.current;
        if (!iframe) return;
        const onMessage = (event: MessageEvent) => {
            if (event.source !== iframe.contentWindow || event.origin !== extensionOrigin()) return;
            if (!isMonacoFrameMessage(event.data)) return;
            if (event.data.type === "alcove:monaco:ready") {
                syncRef.current();
                return;
            }
            if (event.data.type === "alcove:monaco:pointerdown") {
                closePopover("axt-alcove-files");
                closePopover("axt-alcove-settings");
                return;
            }
            applyEditorChange(event.data.fileId, event.data.value);
        };
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, []);

    useEffect(() => {
        syncedKey.current = "";
        postOpen();
    }, [fileId, language]);

    useEffect(() => {
        postOptions();
    }, [fontSize, wordWrap]);

    return (
        <iframe
            ref={iframeRef}
            class="alcove-editor-frame"
            title="Code editor"
            src={browser.runtime.getURL("/monaco.html")}
            allow="local-network-access; loopback-network"
            onLoad={() => syncRef.current()}
        />
    );
}
