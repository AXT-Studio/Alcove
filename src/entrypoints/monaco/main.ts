import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import tsWorker from "monaco-editor/languages/features/typescript/ts.worker.js?worker";
import envDTs from "@/utils/language-adapters/typescript/env.d.ts?raw";
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";
import { isMonacoHostMessage } from "@/components/monacoProtocol";
import { createIntelliSenseManager } from "@/utils/intellisense/manager";
import { ensureBrainfuckLanguage } from "@/utils/language-adapters/brainfuck/monarch-tokenizer";
import { findAutoFoldLines } from "./autoFold";

self.MonacoEnvironment = {
    getWorker(_workerId, label) {
        if (label === "typescript" || label === "javascript") return new tsWorker();
        return new editorWorker();
    },
};

const fileExtension: Record<SupportedLanguages, string> = {
    typescript: "ts",
    javascript: "js",
    python: "py",
    lua: "lua",
    ruby: "rb",
    plaintext: "txt",
    brainfuck: "bf",
};

const parentOrigin = (() => {
    if (!document.referrer) return "*";
    try {
        return new URL(document.referrer).origin;
    } catch {
        return "*";
    }
})();

function postToHost(
    message:
        | { type: "alcove:monaco:ready" }
        | { type: "alcove:monaco:pointerdown" }
        | { type: "alcove:monaco:change"; fileId: string; value: string },
) {
    window.parent.postMessage(message, parentOrigin);
}

const typescriptOptions = {
    ...monaco.typescript.typescriptDefaults.getCompilerOptions(),
    target: monaco.typescript.ScriptTarget.ESNext,
    module: monaco.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    lib: ["esnext"],
    strict: true,
    noEmit: true,
};
const javascriptOptions = {
    target: monaco.typescript.ScriptTarget.ESNext,
    module: monaco.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    lib: ["esnext"],
    strict: false,
    strictNullChecks: false,
    allowJs: true,
    checkJs: true,
    noEmit: true,
};
// モデルURIが .ts / .js でも、in-memory モデルを言語サービスが拒否しないように既定のフラグを残す。
Object.assign(typescriptOptions, { allowNonTsExtensions: true });
Object.assign(javascriptOptions, { allowNonTsExtensions: true });
monaco.typescript.typescriptDefaults.setCompilerOptions(typescriptOptions);
monaco.typescript.javascriptDefaults.setCompilerOptions(javascriptOptions);
monaco.typescript.typescriptDefaults.setDiagnosticsOptions({
    ...monaco.typescript.typescriptDefaults.getDiagnosticsOptions(),
    noSemanticValidation: false,
    noSyntaxValidation: false,
});
monaco.typescript.javascriptDefaults.setDiagnosticsOptions({
    ...monaco.typescript.javascriptDefaults.getDiagnosticsOptions(),
    noSemanticValidation: false,
    noSyntaxValidation: false,
});
monaco.typescript.typescriptDefaults.addExtraLib(envDTs, "file:///alcove/env.d.ts");
monaco.typescript.javascriptDefaults.addExtraLib(envDTs, "file:///alcove/env.d.ts");
monaco.typescript.typescriptDefaults.setEagerModelSync(true);
monaco.typescript.javascriptDefaults.setEagerModelSync(true);

ensureBrainfuckLanguage();

const schemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const theme = () => (schemeQuery.matches ? "vs-dark" : "vs");
const motionOptions = () => ({
    smoothScrolling: !motionQuery.matches,
    cursorSmoothCaretAnimation: motionQuery.matches ? ("off" as const) : ("on" as const),
    cursorBlinking: motionQuery.matches ? ("solid" as const) : ("smooth" as const),
});

const container = document.getElementById("editor");
if (!container) throw new Error("editor container missing");

const editor = monaco.editor.create(container, {
    value: "",
    language: "plaintext",
    theme: theme(),
    automaticLayout: true,
    minimap: { enabled: false },
    fontFamily: "ui-monospace, monospace",
    lineHeight: 0,
    tabSize: 4,
    scrollBeyondLastLine: false,
    glyphMargin: true,
    padding: { top: 8, bottom: 8 },
    renderLineHighlight: "line",
    overviewRulerLanes: 0,
    hideCursorInOverviewRuler: true,
    stickyScroll: { enabled: true, maxLineCount: 4 },
    fixedOverflowWidgets: true,
    wordWrap: "off",
    ariaLabel: "Code",
    ...motionOptions(),
});

const rootFolderPath = new URL("/", window.location.href).href.replace(/\/+$/, "");
const intellisense = createIntelliSenseManager(monaco, editor, { rootFolderPath });

schemeQuery.addEventListener("change", () => {
    monaco.editor.setTheme(theme());
});
motionQuery.addEventListener("change", () => {
    editor.updateOptions(motionOptions());
});

let applying = false;
let currentFileId = "";
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState>();
const openedFiles = new Set<string>();
const autoFoldPending = new Set<string>();

function applyAutoFold(fileId: string, model: monaco.editor.ITextModel, language: SupportedLanguages) {
    const selectionLines = findAutoFoldLines(model, language);
    if (selectionLines.length === 0) {
        openedFiles.add(fileId);
        return;
    }
    const foldAction = editor.getAction("editor.fold");
    if (!foldAction) {
        openedFiles.add(fileId);
        return;
    }
    autoFoldPending.add(fileId);
    void foldAction
        .run({ levels: 1, direction: "down", selectionLines })
        .then(
            () => {
                if (currentFileId === fileId && editor.getModel() === model) {
                    openedFiles.add(fileId);
                }
            },
            () => {},
        )
        .finally(() => {
            autoFoldPending.delete(fileId);
        });
}

function openDocument(fileId: string, value: string, language: SupportedLanguages) {
    const uri = monaco.Uri.parse(`file:///alcove/${fileId}.${fileExtension[language]}`);
    const current = editor.getModel();
    if (
        current &&
        !current.isDisposed() &&
        currentFileId === fileId &&
        current.uri.toString() === uri.toString() &&
        current.getLanguageId() === language &&
        current.getValue() === value
    ) {
        return;
    }
    if (
        currentFileId &&
        currentFileId !== fileId &&
        current &&
        !current.isDisposed() &&
        !autoFoldPending.has(currentFileId)
    ) {
        const state = editor.saveViewState();
        if (state) viewStates.set(currentFileId, state);
    }
    applying = true;
    try {
        let next = monaco.editor.getModel(uri);
        if (!next || next.isDisposed()) next = monaco.editor.createModel(value, language, uri);
        else if (next.getValue() !== value) next.setValue(value);
        if (next.getLanguageId() !== language) monaco.editor.setModelLanguage(next, language);
        const attached = editor.getModel();
        if (attached !== next) editor.setModel(next);
        // 前のモデルは、エディタから外れたあとで捨てる。付けたまま dispose すると表示が空になる。
        if (attached && attached !== next && !attached.isDisposed()) attached.dispose();
        currentFileId = fileId;
        intellisense.setLanguage(language);
        const savedState = viewStates.get(fileId);
        if (savedState) {
            editor.restoreViewState(savedState);
            openedFiles.add(fileId);
        } else if (!openedFiles.has(fileId)) {
            applyAutoFold(fileId, next, language);
        }
    } finally {
        // setModel の内容変更通知が同期で終わらないことがある。フラグを先に下ろすと、
        // 空の値が今のファイルの編集として親へ返り、開いたコードが消える。
        setTimeout(() => {
            applying = false;
        }, 0);
    }
}

editor.onDidChangeModelContent(() => {
    if (applying || !currentFileId) return;
    postToHost({ type: "alcove:monaco:change", fileId: currentFileId, value: editor.getValue() });
});

window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    if (parentOrigin !== "*" && event.origin !== parentOrigin) return;
    if (!isMonacoHostMessage(event.data)) return;
    if (event.data.type === "alcove:monaco:options") {
        editor.updateOptions({
            fontSize: event.data.fontSize,
            wordWrap: event.data.wordWrap ? "on" : "off",
        });
        return;
    }
    openDocument(event.data.fileId, event.data.value, event.data.language);
});

window.addEventListener(
    "pointerdown",
    () => {
        postToHost({ type: "alcove:monaco:pointerdown" });
    },
    true,
);

// Ctrl+S, cmd+Sでページ保存する挙動を消し飛ばす
window.addEventListener(
    "keydown",
    (event) => {
        if (event.key.toLowerCase() !== "s" || event.altKey || event.shiftKey) return;
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
    },
    true,
);

postToHost({ type: "alcove:monaco:ready" });
