// @vitest-environment happy-dom

import { describe, expect, it } from "vite-plus/test";
import { atcoderAdapter } from "./atcoder";
import { getWebsiteAdapter } from "./index";

const parse = (html: string): Document => new DOMParser().parseFromString(html, "text/html");

const section = (title: string, body: string, extra = ""): string =>
    `<div class="part"><section><h3>${title}</h3><pre>${body}</pre>${extra}</section></div>`;

const jaSamples = [
    section("問題文", "本文"),
    section("入力", "N\n"),
    section("入力例 1", "3\n1 2 3\n"),
    section("出力例 1", "6\n", "<p>和</p><pre>説明用</pre>"),
    section("入力例 2", "  keep\n\n\tline\n"),
    section("出力例 2", "a \n\nb\n"),
].join("");

const enSamples = [
    section("Problem Statement", "body"),
    section("Input", "N\n"),
    section("Sample Input 1", "EN-IN-1\n"),
    section("Sample Output 1", "EN-OUT-1\n"),
    section("Sample Input 2", "EN-IN-2\n"),
    section("Sample Output 2", "EN-OUT-2\n"),
].join("");

const bilingual = (jaStyle: string, enStyle: string, ja = jaSamples, en = enSamples): string => `\
<style>span.lang > span { display: none; }</style>
<div id="task-statement">
  <span class="lang">
    <span class="lang-ja"${jaStyle}>${ja}</span>
    <span class="lang-en"${enStyle}>${en}</span>
  </span>
</div>`;

const preventNavigation = (doc: Document): { submitted: () => boolean; formData: () => FormData | undefined } => {
    const form = doc.querySelector("form");
    if (!(form instanceof HTMLFormElement)) throw new Error("form missing");
    let didSubmit = false;
    let data: FormData | undefined;
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        didSubmit = true;
        data = new FormData(form);
    });
    return {
        submitted: () => didSubmit,
        formData: () => data,
    };
};

describe("atcoder adapter urls", () => {
    it("matches a task url and reads the task id", () => {
        const url = new URL("https://atcoder.jp/contests/abc350/tasks/abc350_a?lang=en#task-statement");
        expect(atcoderAdapter.siteId).toBe("atcoder");
        expect(atcoderAdapter.match(url)).toBe(true);
        expect(atcoderAdapter.getProblemId(url)).toBe("abc350_a");
        expect(atcoderAdapter.getProblemId(new URL("https://atcoder.jp/contests/abs/tasks/practice_1/"))).toBe(
            "practice_1",
        );
        expect(getWebsiteAdapter(url)).toBe(atcoderAdapter);
    });

    it("rejects other pages and hosts", () => {
        const rejected = [
            "http://atcoder.jp/contests/abc350/tasks/abc350_a",
            "https://atcoder.jp/contests/abc350/tasks",
            "https://atcoder.jp/contests/abc350/tasks/abc350_a/editorial",
            "https://atcoder.jp/contests/abc350/submit",
            "https://www.share-oj.net/problems/0zJJBYksms3jZiZ8CM65dT",
            "https://example.com/contests/abc350/tasks/abc350_a",
        ];
        for (const href of rejected) {
            const url = new URL(href);
            expect(atcoderAdapter.match(url), href).toBe(false);
            expect(atcoderAdapter.getProblemId(url), href).toBeNull();
            expect(getWebsiteAdapter(url), href).toBeNull();
        }
    });
});

describe("atcoder samples", () => {
    it("reads the visible japanese samples and ignores the english copy", () => {
        const doc = parse(bilingual(' style="display: inline"', ""));
        expect(atcoderAdapter.getSamples(doc)).toEqual([
            { label: "1", input: "3\n1 2 3", expected: "6" },
            { label: "2", input: "  keep\n\n\tline", expected: "a \n\nb" },
        ]);
    });

    it("reads the visible english samples when japanese is hidden", () => {
        const doc = parse(bilingual("", ' style="display: inline"'));
        expect(atcoderAdapter.getSamples(doc)).toEqual([
            { label: "1", input: "EN-IN-1", expected: "EN-OUT-1" },
            { label: "2", input: "EN-IN-2", expected: "EN-OUT-2" },
        ]);
    });

    it("prefers japanese when both languages stay hidden", () => {
        const doc = parse(bilingual("", ""));
        expect(atcoderAdapter.getSamples(doc).map((sample) => sample.expected)).toEqual(["6", "a \n\nb"]);
    });

    it("reads samples from the whole statement when language spans are absent", () => {
        const doc = parse(`<div id="task-statement">${jaSamples}</div>`);
        expect(atcoderAdapter.getSamples(doc)).toHaveLength(2);
        expect(atcoderAdapter.getSamples(doc)[0]).toEqual({ label: "1", input: "3\n1 2 3", expected: "6" });
    });

    it("keeps a copy button in the heading from changing the sample number", () => {
        const html = `\
<div id="task-statement">
  <section><h3>入力例 1<span class="btn-copy">コピー</span></h3><pre>A\n</pre></section>
  <section><h3>出力例 1<span class="btn-copy">コピー</span></h3><pre>B\n</pre></section>
</div>`;
        expect(atcoderAdapter.getSamples(parse(html))).toEqual([{ label: "1", input: "A", expected: "B" }]);
    });

    it("drops a sample that has no matching output and ignores a missing statement", () => {
        const html = `\
<div id="task-statement">
  ${section("入力例 1", "only-in\n")}
  ${section("出力例 2", "orphan\n")}
</div>`;
        expect(atcoderAdapter.getSamples(parse(html))).toEqual([]);
        expect(atcoderAdapter.getSamples(parse("<p>no statement</p>"))).toEqual([]);
    });

    it("strips only the trailing whitespace run and normalizes newlines", () => {
        const doc = parse(
            `<div id="task-statement">${section("入力例 1", "placeholder")}${section("出力例 1", "placeholder")}</div>`,
        );
        const pres = doc.querySelectorAll("pre");
        const input = pres[0];
        const expected = pres[1];
        if (!(input instanceof HTMLPreElement) || !(expected instanceof HTMLPreElement)) {
            throw new Error("pre missing");
        }
        input.textContent = "\n  a \r\n\r\nb  \r\n";
        expected.textContent = " \n";
        expect(atcoderAdapter.getSamples(doc)).toEqual([{ label: "1", input: "\n  a \n\nb", expected: "" }]);
    });
});

describe("atcoder submit", () => {
    it("writes the textarea, fires input and change, then submits the form", async () => {
        const doc = parse(`\
<form class="form-code-submit" action="/contests/abc350/submit" method="post">
  <textarea name="sourceCode">old</textarea>
  <button type="submit">提出</button>
</form>`);
        const textarea = doc.querySelector("textarea");
        if (!(textarea instanceof HTMLTextAreaElement)) throw new Error("textarea missing");
        const seen: string[] = [];
        textarea.addEventListener("input", () => seen.push(`input:${textarea.value}`));
        textarea.addEventListener("change", () => seen.push(`change:${textarea.value}`));
        const navigation = preventNavigation(doc);

        const result = await atcoderAdapter.submit(doc, "function solve(){ return 1 }\n");

        expect(result).toEqual({ ok: true });
        expect(textarea.value).toBe("function solve(){ return 1 }\n");
        expect(seen).toEqual(["input:function solve(){ return 1 }\n", "change:function solve(){ return 1 }\n"]);
        expect(navigation.submitted()).toBe(true);
        expect(navigation.formData()?.get("sourceCode")).toBe("function solve(){ return 1 }\n");
    });

    it("sets CodeMirror and does not rely on textarea events", async () => {
        const doc = parse(`\
<form class="form-code-submit" method="post">
  <textarea name="sourceCode">old</textarea>
  <div class="CodeMirror"></div>
  <button type="submit">提出</button>
</form>`);
        const textarea = doc.querySelector("textarea");
        const mirror = doc.querySelector(".CodeMirror");
        if (!(textarea instanceof HTMLTextAreaElement) || !mirror) throw new Error("editor missing");
        let inputEvents = 0;
        textarea.addEventListener("input", () => {
            inputEvents += 1;
        });
        const editor = {
            value: "",
            setValue(value: string) {
                this.value = value;
            },
            save() {
                textarea.value = this.value;
            },
        };
        Reflect.set(mirror, "CodeMirror", editor);
        const navigation = preventNavigation(doc);

        const result = await atcoderAdapter.submit(doc, "cm-code");

        expect(result).toEqual({ ok: true });
        expect(editor.value).toBe("cm-code");
        expect(textarea.value).toBe("cm-code");
        expect(inputEvents).toBe(0);
        expect(navigation.submitted()).toBe(true);
        expect(navigation.formData()?.get("sourceCode")).toBe("cm-code");
    });

    it("sets an Ace editor on the current task form", async () => {
        const doc = parse(`\
<form class="form-horizontal" action="/contests/abc350/submit" method="post">
  <div id="editor"></div>
  <textarea id="plain-textarea" name="sourceCode">old</textarea>
  <button type="submit" id="submit">提出</button>
</form>`);
        const editorElement = doc.querySelector("#editor");
        const textarea = doc.querySelector("#plain-textarea");
        if (!editorElement || !(textarea instanceof HTMLTextAreaElement)) throw new Error("editor missing");
        const calls: string[] = [];
        Reflect.set(editorElement, "env", {
            editor: {
                setValue(value: string, cursor?: number) {
                    calls.push(`${cursor}:${value}`);
                },
            },
        });
        const navigation = preventNavigation(doc);

        const result = await atcoderAdapter.submit(doc, "ace-code");

        expect(result).toEqual({ ok: true });
        expect(calls).toEqual(["-1:ace-code"]);
        expect(textarea.value).toBe("ace-code");
        expect(navigation.submitted()).toBe(true);
    });

    it("syncs a visible Ace editor through the toggle when the instance is unreachable", async () => {
        const doc = parse(`\
<form action="/contests/abc350/submit" method="post">
  <div id="editor"></div>
  <textarea id="plain-textarea" name="sourceCode">old</textarea>
  <button type="button" class="btn-toggle-editor">切り替え</button>
  <button type="submit" id="submit">提出</button>
</form>`);
        const editor = doc.querySelector("#editor");
        const textarea = doc.querySelector("textarea");
        const toggle = doc.querySelector(".btn-toggle-editor");
        if (!(editor instanceof HTMLElement) || !(textarea instanceof HTMLTextAreaElement) || !toggle) {
            throw new Error("editor missing");
        }
        let aceValue = "old";
        toggle.addEventListener("click", () => {
            if (editor.style.display !== "none") {
                textarea.value = aceValue;
                editor.style.display = "none";
                return;
            }
            aceValue = textarea.value;
            editor.style.display = "";
        });
        const navigation = preventNavigation(doc);

        const result = await atcoderAdapter.submit(doc, "toggled");

        expect(result).toEqual({ ok: true });
        expect(aceValue).toBe("toggled");
        expect(textarea.value).toBe("toggled");
        expect(editor.style.display).toBe("");
        expect(navigation.submitted()).toBe(true);
    });

    it("reports a missing form or a form without a source field", async () => {
        const loggedOut = await atcoderAdapter.submit(parse("<p>ログインしてください</p>"), "code");
        expect(loggedOut).toEqual({ ok: false, errorMessage: "提出フォームが見つかりません。" });

        const noField = parse(`\
<form class="form-code-submit" method="post">
  <select name="data.LanguageId"></select>
  <button type="submit">提出</button>
</form>`);
        const result = await atcoderAdapter.submit(noField, "code");
        expect(result).toEqual({ ok: false, errorMessage: "ソースコードの入力欄が見つかりません。" });
    });

    it("reports a submit failure without throwing", async () => {
        const doc = parse(`\
<form class="form-code-submit" method="post">
  <textarea name="sourceCode"></textarea>
  <button type="submit">提出</button>
</form>`);
        const form = doc.querySelector("form");
        if (!(form instanceof HTMLFormElement)) throw new Error("form missing");
        form.requestSubmit = () => {
            throw new Error("invalid");
        };

        const result = await atcoderAdapter.submit(doc, "code");

        expect(result).toEqual({ ok: false, errorMessage: "提出フォームを送信できませんでした。invalid" });
    });
});
