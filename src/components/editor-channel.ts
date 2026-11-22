export const EDITOR_CHANNEL = "alcove-editor";

export type EditorHostMessage = {
    channel: typeof EDITOR_CHANNEL;
    kind: "set-value";
    value: string;
};

export type EditorFrameMessage =
    | {
          channel: typeof EDITOR_CHANNEL;
          kind: "ready";
      }
    | {
          channel: typeof EDITOR_CHANNEL;
          kind: "change";
          value: string;
      };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export const isEditorHostMessage = (value: unknown): value is EditorHostMessage =>
    isRecord(value) &&
    value.channel === EDITOR_CHANNEL &&
    value.kind === "set-value" &&
    typeof value.value === "string";

export const isEditorFrameMessage = (value: unknown): value is EditorFrameMessage => {
    if (!isRecord(value) || value.channel !== EDITOR_CHANNEL) return false;
    if (value.kind === "ready") return true;
    return value.kind === "change" && typeof value.value === "string";
};

export const editorPageUrl = (): string => browser.runtime.getURL("/editor.html");

export const editorPageOrigin = (): string => new URL(editorPageUrl()).origin;
