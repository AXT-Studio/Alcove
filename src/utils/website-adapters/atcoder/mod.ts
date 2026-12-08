// ================================================================================================
// Website Adapter Module: AtCoder
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-workers/protocol";
import type { WebsiteAdapterModule } from "../common/type";

/** Alcove内におけるサイトのID */
const siteId: WebsiteAdapterModule["siteId"] = "atcoder";

/** サイト内で一意な問題IDをURLから取得します */
const getProblemId: WebsiteAdapterModule["getProblemId"] = (url) => {
    const pathname = new URL(url).pathname;
    // ADTを元問題と分けたいので、コンテストIDもproblemIDに含めておく
    const [_1, _2, contest, _3, task] = pathname.split("/");
    return `${contest}_${task}`;
};

/** 問題のサンプル一覧を取得します */
const getSamples: WebsiteAdapterModule["getSamples"] = async (document) => {
    // 一旦inputとoutputを分けて集計
    const sampleInputs = new Map<string, string>();
    const sampleOutputs = new Map<string, string>();
    const sampleElements = document.querySelectorAll(".lang-ja section:has(h3~pre)");
    sampleElements.forEach((section) => {
        const sampleH3Text = section.querySelector("h3")?.childNodes?.[0]?.textContent ?? "";
        const samplePreText = section.querySelector("pre")?.childNodes?.[0]?.textContent ?? "";
        if (sampleH3Text.startsWith("入力例")) {
            const sampleName = sampleH3Text.slice("入力例".length).trim();
            sampleInputs.set(sampleName, samplePreText);
        }
        if (sampleH3Text.startsWith("出力例")) {
            const sampleName = sampleH3Text.slice("出力例".length).trim();
            sampleOutputs.set(sampleName, samplePreText);
        }
    });
    // inputを見ながらoutputにも同じ名前のものがあるやつをまとめる
    const samples = new Map<string, { input: string; output: string }>();
    for (const [name, input] of sampleInputs) {
        if (sampleOutputs.has(name)) {
            samples.set(name, {
                input,
                output: sampleOutputs.get(name)!,
            });
        }
    }
    return samples;
};

const languageSelectElementSearchQuery: Record<SupportedLanguages, RegExp> = {
    plaintext: /Text \(cat 9.4\)/,
    brainfuck: /Brainfuck \(Tritium 1.2.73\)/,
    javascript: /JavaScript \(Bun 1.2.21\)/,
    typescript: /TypeScript 5.9 \(tsc 5.9.2 \(Bun 1.2.21\)\)/,
    python: /Python \(CPython 3.13.7\)/,
    lua: /Lua \(Lua 5\.4\.7\)/,
    ruby: /Ruby 3\.4 \(ruby 3\.4\.5\)/,
};

/** コードの提出、あるいはその準備を行います。成功したらtrue、失敗したらfalseで解決します */
const tryPrepareSubmit: WebsiteAdapterModule["tryPrepareSubmit"] = async (
    code,
    language,
    document,
): Promise<boolean> => {
    // AtCoderはTurnstileが入ってるので提出準備としてコード提出欄への貼り付けだけ行う
    try {
        // 言語選択
        const languageSelectElement = document.querySelector("#select-lang select[name='data.LanguageId']") as
            | HTMLSelectElement
            | undefined;
        if (!languageSelectElement) throw Error("[AXT Alcove] Language selector element not found");
        const options = Array.from(languageSelectElement.options);
        const searchResult = options.filter((option) =>
            languageSelectElementSearchQuery[language].test(option.textContent),
        );
        if (searchResult.length === 0) throw Error("[AXT Alcove] This language is not supported in this site.");
        searchResult[0]!.selected = true;
        languageSelectElement.dispatchEvent(new Event("change", { bubbles: true }));
        // 貼り付け
        if (!document.querySelector("#sourceCode")) throw Error("[AXT Alcove] #sourceCode element not found");
        const sourceCodeElement = document.querySelector("#sourceCode") as HTMLElement;
        sourceCodeElement.scrollIntoView({
            behavior: "smooth",
        });
        const aceEditorElement = document.querySelector("#sourceCode #editor") as HTMLElement;
        const plainTextareaElement = document.querySelector("#sourceCode #plain-textarea") as HTMLTextAreaElement;
        if (!aceEditorElement || !plainTextareaElement)
            throw new Error("[AXT Alcove] #editor or #plain-textarea element not found inside #sourceCode");
        const isAceEditorVisible = aceEditorElement.style.display !== "none";
        const editorToggleButton = document.querySelector(".btn-toggle-editor") as HTMLElement;
        if (isAceEditorVisible) {
            editorToggleButton.click();
        }
        plainTextareaElement.value = code;
        if (isAceEditorVisible) {
            editorToggleButton.click();
        }
        // trueを返す
        return true;
    } catch (error) {
        console.error(error);
        return false;
    }
};

export { siteId, getProblemId, getSamples, tryPrepareSubmit };
