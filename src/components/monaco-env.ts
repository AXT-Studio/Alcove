// このモジュールは拡張機能ページ（editor.html）から読む。
// ページ上の content script から Worker を作ると、Firefox では blob の module Worker が起動しない。
import EditorWorker from "../../node_modules/monaco-editor/esm/vs/editor/editor.worker.js?worker";
import TsWorker from "../../node_modules/monaco-editor/esm/vs/language/typescript/ts.worker.js?worker";
import "../../node_modules/monaco-editor/min/vs/editor/editor.main.css";
import * as monaco from "../../node_modules/monaco-editor/esm/vs/editor/editor.api.js";
import "../../node_modules/monaco-editor/esm/vs/languages/definitions/typescript/register.js";
import {
    ModuleKind,
    ModuleResolutionKind,
    ScriptTarget,
    typescriptDefaults,
} from "../../node_modules/monaco-editor/esm/vs/languages/features/typescript/register.js";

export type AlcoveEditor = {
    getValue: () => string;
    setValue: (value: string) => void;
    dispose: () => void;
    onDidChangeModelContent: (listener: () => void) => { dispose: () => void };
};

const globalScope = globalThis as typeof globalThis & {
    MonacoEnvironment?: { getWorker: (workerId: string, label: string) => Worker };
};

globalScope.MonacoEnvironment = {
    getWorker(_workerId, label) {
        if (label === "typescript" || label === "javascript") return new TsWorker();
        return new EditorWorker();
    },
};

// setCompilerOptions は既定を置き換える。allowNonTsExtensions を落とすと、
// 拡張子のないモデルを言語サービスが無視して補完も折りたたみも出ない。
typescriptDefaults.setCompilerOptions({
    strict: true,
    target: ScriptTarget.ESNext,
    module: ModuleKind.ESNext,
    moduleResolution: ModuleResolutionKind.NodeJs,
    allowJs: false,
    allowNonTsExtensions: true,
    lib: ["esnext"],
});
typescriptDefaults.setEagerModelSync(true);

const MODEL_URI = monaco.Uri.parse("file:///alcove/active.ts");

const THEME: monaco.editor.IStandaloneThemeData = {
    base: "vs-dark",
    inherit: true,
    rules: [],
    colors: {
        "editor.background": "#0b0b0b",
        "editor.foreground": "#f5f5f5",
        "editor.lineHighlightBackground": "#161616",
        "editorLineNumber.foreground": "#5a5a5a",
        "editorLineNumber.activeForeground": "#f5f5f5",
        "editorCursor.foreground": "#807cf8",
        "editor.selectionBackground": "#6c62eb40",
        "editor.inactiveSelectionBackground": "#6c62eb22",
    },
};

try {
    monaco.editor.defineTheme("alcove", THEME);
} catch (error) {
    if (!(error instanceof Error) || !/already/i.test(error.message)) throw error;
}

const modelFor = (value: string): monaco.editor.ITextModel => {
    const existing = monaco.editor.getModel(MODEL_URI);
    if (existing) {
        if (existing.getValue() !== value) existing.setValue(value);
        return existing;
    }
    return monaco.editor.createModel(value, "typescript", MODEL_URI);
};

export const createAlcoveEditor = (container: HTMLElement, value: string): AlcoveEditor => {
    const model = modelFor(value);
    const editor = monaco.editor.create(container, {
        model,
        theme: "alcove",
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 13,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        scrollBeyondLastLine: false,
        tabSize: 4,
        detectIndentation: false,
        wordWrap: "off",
        padding: { top: 8 },
        fixedOverflowWidgets: true,
        overviewRulerLanes: 0,
        renderLineHighlight: "line",
        folding: true,
        foldingStrategy: "indentation",
        showFoldingControls: "always",
        foldingHighlight: true,
    });
    return {
        getValue: () => editor.getValue(),
        setValue: (next) => editor.setValue(next),
        dispose: () => {
            editor.dispose();
            if (!model.isDisposed()) model.dispose();
        },
        onDidChangeModelContent: (listener) => editor.onDidChangeModelContent(listener),
    };
};
