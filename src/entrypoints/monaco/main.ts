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
}); // <- Hint: このへんは言語変更とかコード変更とかあり得るのでうまいこと対応していただいて……

monaco.typescript.typescriptDefaults.setCompilerOptions({
    ...monaco.typescript.typescriptDefaults.getCompilerOptions(),
    target: monaco.typescript.ScriptTarget.ESNext, // <- Hint: ESNextでいいです！
    module: monaco.typescript.ModuleKind.ESNext,
    moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
    lib: ["esnext"], // <- Hint: domは外す (競プロ環境にdomはないので。consoleとかnode:fsとかの必要なやつは後述のextraLibで入るので問題なし)
    strict: true,
    noEmit: true,
    allowNonTsExtensions: true, // <- Hint: これがないと`inmemory://model/1`は`.ts`じゃないから知らないよ〜って言われてエラーになります
});

// Hint: addExtraLibを使ってd.tsを注入できます。んで、"@/utils/language-adapters/typescript/env.d.ts?raw"を注入すると今回対応したいものが全部入るので入れてください

monaco.typescript.typescriptDefaults.addExtraLib(envDTs, "file:///env.d.ts");

// Hint: iframeに逃がした都合でMonaco Editorとやりとりが必要な機能はpostMessageでやり取りしなきゃいけないことに注意。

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
