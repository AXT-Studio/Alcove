import * as monaco from "monaco-editor";
import editorWorker from "monaco-editor/editor/editor.worker.js?worker";
import tsWorker from "monaco-editor/languages/features/typescript/ts.worker.js?worker";

import envDTs from "@/utils/language-adapters/typescript/env.d.ts?raw";

self.MonacoEnvironment = {
    getWorker(_workerId, label) {
        if (label === "typescript" || label === "javascript") {
            return new tsWorker();
        }
        return new editorWorker();
    },
};

const container = document.getElementById("editor")!;
const editor = monaco.editor.create(container, {
    value: 'console.log("Hello");\n',
    language: "typescript",
    theme: "vs-dark",
    automaticLayout: true,
});

monaco.typescript.typescriptDefaults.setCompilerOptions({
    ...monaco.typescript.typescriptDefaults.getCompilerOptions(),
    target: monaco.typescript.ScriptTarget.ESNext,
    module: monaco.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    lib: ["esnext"],
    strict: true,
    noEmit: true,
    allowNonTsExtensions: true,
});

monaco.typescript.typescriptDefaults.addExtraLib(envDTs, "file:///env.d.ts");

// 変更を親（Content Script）へ通知
editor.onDidChangeModelContent(() => {
    window.parent.postMessage({ type: "alcove:monaco:change", value: editor.getValue() }, "*");
});

// 親からの値セットを受け取る
window.addEventListener("message", (event) => {
    const data = event.data;
    if (data?.type === "alcove:monaco:set" && typeof data.value === "string") {
        if (editor.getValue() !== data.value) {
            editor.setValue(data.value);
        }
    }
});
