import { createAlcoveEditor } from "../../components/monaco-env";
import { EDITOR_CHANNEL, isEditorHostMessage, type EditorFrameMessage } from "../../components/editor-channel";

const host = document.querySelector("#editor");
if (host instanceof HTMLElement) {
    try {
        host.replaceChildren();
        const editor = createAlcoveEditor(host, "");
        let parentOrigin = "";
        let applying = false;
        let linked = false;

        const post = (message: EditorFrameMessage): void => {
            if (parentOrigin === "") return;
            window.parent.postMessage(message, parentOrigin);
        };

        editor.onDidChangeModelContent(() => {
            if (applying) return;
            post({ channel: EDITOR_CHANNEL, kind: "change", value: editor.getValue() });
        });

        // iframe の初期化が親の listener より先に終わっても、set-value が届くまで ready を繰り返す。
        const announce = window.setInterval(() => {
            window.parent.postMessage({ channel: EDITOR_CHANNEL, kind: "ready" } satisfies EditorFrameMessage, "*");
        }, 200);

        window.addEventListener("message", (event: MessageEvent) => {
            if (event.source !== window.parent || !isEditorHostMessage(event.data)) return;
            if (!linked) {
                linked = true;
                window.clearInterval(announce);
            }
            parentOrigin = event.origin;
            if (editor.getValue() === event.data.value) return;
            applying = true;
            editor.setValue(event.data.value);
            applying = false;
        });

        window.parent.postMessage({ channel: EDITOR_CHANNEL, kind: "ready" } satisfies EditorFrameMessage, "*");
    } catch (error) {
        host.textContent = error instanceof Error ? error.message : String(error);
    }
}
