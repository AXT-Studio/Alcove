import type { SampleCase, WebsiteAdapter } from "./types";

const TASK_PATH = /^\/contests\/[^/]+\/tasks\/([^/]+)\/?$/;
const SAMPLE_INPUT = /(?:入力例|Sample\s+Input)\s*(\d+)/i;
const SAMPLE_OUTPUT = /(?:出力例|Sample\s+Output)\s*(\d+)/i;
const LANGUAGE_ROOT = ".lang-ja, .lang-en";

const FORM_NOT_FOUND = "提出フォームが見つかりません。";
const FIELD_NOT_FOUND = "ソースコードの入力欄が見つかりません。";

type SubmitResult = { ok: true } | { ok: false; errorMessage: string };

type SourceEditor = {
    setValue: (value: string, cursor?: number) => void;
    save?: () => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isSourceEditor = (value: unknown): value is SourceEditor =>
    isRecord(value) && typeof value.setValue === "function";

const readProperty = (target: object, key: string): unknown => {
    try {
        return Reflect.get(target, key);
    } catch {
        return undefined;
    }
};

const isAtCoderTaskUrl = (url: URL): boolean =>
    url.protocol === "https:" && url.hostname === "atcoder.jp" && TASK_PATH.test(url.pathname);

// 末尾の余分な空白と改行だけを落とす。先頭の空白・空行と、行の途中の空行は残す。
const normalizeSampleText = (value: string): string =>
    value
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/[ \t\n]+$/u, "");

const isShown = (element: HTMLElement): boolean => {
    let current: HTMLElement | null = element;
    while (current) {
        if (current.hidden) return false;
        const style = getComputedStyle(current);
        if (style.display === "none" || style.visibility === "hidden") return false;
        current = current.parentElement;
    }
    return true;
};

const hasExplicitInlineDisplay = (element: HTMLElement): boolean => {
    const display = element.style.display.trim().toLowerCase();
    return display !== "" && display !== "none";
};

// AtCoder は span.lang > span { display: none } で両言語を隠し、表示中だけ inline style で出す。
const selectSampleRoot = (statement: Element): Element => {
    const roots = [...statement.querySelectorAll<HTMLElement>(LANGUAGE_ROOT)].filter(
        (element) => element.parentElement?.closest(LANGUAGE_ROOT) == null,
    );
    if (roots.length === 0) return statement;

    const computedVisible = roots.filter(isShown);
    if (computedVisible.length === 1) return computedVisible[0] ?? statement;

    const inlineVisible = roots.filter(hasExplicitInlineDisplay);
    if (inlineVisible.length === 1) return inlineVisible[0] ?? statement;

    const pool = computedVisible.length > 0 ? computedVisible : roots;
    return pool.find((element) => element.classList.contains("lang-ja")) ?? pool[0] ?? statement;
};

const preForHeading = (heading: Element): HTMLPreElement | null => {
    const section = heading.closest("section");
    if (section?.contains(heading)) {
        const pre = section.querySelector("pre");
        if (pre instanceof HTMLPreElement) return pre;
    }

    for (let sibling = heading.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
        if (sibling instanceof HTMLPreElement) return sibling;
        if (/^H[1-6]$/.test(sibling.tagName)) break;
        const nested = sibling.querySelector("pre");
        if (nested instanceof HTMLPreElement) return nested;
    }
    return null;
};

const collectSamples = (root: Element): SampleCase[] => {
    const order: string[] = [];
    const inputs = new Map<string, string>();
    const outputs = new Map<string, string>();

    for (const heading of root.querySelectorAll("h3")) {
        const text = heading.textContent ?? "";
        const inputName = text.match(SAMPLE_INPUT)?.[1];
        const outputName = inputName ? undefined : text.match(SAMPLE_OUTPUT)?.[1];
        const name = inputName ?? outputName;
        if (!name) continue;

        const pre = preForHeading(heading);
        if (!pre) continue;
        const value = normalizeSampleText(pre.textContent ?? "");
        const target = inputName ? inputs : outputs;
        if (target.has(name)) continue;
        if (!order.includes(name)) order.push(name);
        target.set(name, value);
    }

    const samples: SampleCase[] = [];
    for (const label of order) {
        const input = inputs.get(label);
        const expected = outputs.get(label);
        if (input === undefined || expected === undefined) continue;
        samples.push({ label, input, expected });
    }
    return samples;
};

const findSourceTextarea = (scope: ParentNode): HTMLTextAreaElement | null => {
    const named = scope.querySelector("textarea[name='sourceCode'], textarea[name='source_code']");
    if (named instanceof HTMLTextAreaElement) return named;
    const plain = scope.querySelector("#plain-textarea");
    if (plain instanceof HTMLTextAreaElement) return plain;
    return null;
};

const findSubmitForm = (doc: Document): HTMLFormElement | null => {
    const marked = doc.querySelector("form.form-code-submit");
    if (marked instanceof HTMLFormElement) return marked;

    const field = doc.querySelector(
        "textarea[name='sourceCode'], textarea[name='source_code'], #plain-textarea, #editor, .CodeMirror",
    );
    const parent = field?.closest("form");
    if (parent instanceof HTMLFormElement) return parent;

    for (const candidate of doc.querySelectorAll("form")) {
        if (!(candidate instanceof HTMLFormElement)) continue;
        const action = candidate.getAttribute("action") ?? "";
        if (/\/submit\/?$/.test(action)) return candidate;
    }
    return null;
};

const findCodeMirror = (form: HTMLFormElement): SourceEditor | null => {
    for (const element of form.querySelectorAll(".CodeMirror")) {
        const editor = readProperty(element, "CodeMirror");
        if (isSourceEditor(editor)) return editor;
    }

    const textarea = findSourceTextarea(form);
    if (!textarea) return null;
    const onTextarea = readProperty(textarea, "CodeMirror");
    if (isSourceEditor(onTextarea)) return onTextarea;
    const sibling = textarea.nextElementSibling;
    if (!sibling) return null;
    const onSibling = readProperty(sibling, "CodeMirror");
    return isSourceEditor(onSibling) ? onSibling : null;
};

const findAce = (form: HTMLFormElement): SourceEditor | null => {
    for (const element of form.querySelectorAll("#editor, .ace_editor")) {
        const env = readProperty(element, "env");
        if (!isRecord(env)) continue;
        if (isSourceEditor(env.editor)) return env.editor;
    }
    return null;
};

const dispatchValueEvents = (textarea: HTMLTextAreaElement): void => {
    textarea.dispatchEvent(new InputEvent("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));
};

const writeTextarea = (textarea: HTMLTextAreaElement, code: string, notify: boolean): void => {
    textarea.value = code;
    if (notify) dispatchValueEvents(textarea);
};

const canToggleEditor = (element: Element | null): element is HTMLElement => {
    if (!(element instanceof HTMLElement)) return false;
    if (!element.classList.contains("btn-toggle-editor")) return false;
    return !(element instanceof HTMLButtonElement && element.type === "submit");
};

const writeSource = (form: HTMLFormElement, code: string): boolean => {
    const textarea = findSourceTextarea(form);
    const codeMirror = findCodeMirror(form);
    if (codeMirror) {
        codeMirror.setValue(code);
        if (typeof codeMirror.save === "function") codeMirror.save();
        if (textarea) textarea.value = code;
        return true;
    }

    const ace = findAce(form);
    if (ace) {
        ace.setValue(code, -1);
        if (textarea) textarea.value = code;
        return true;
    }

    if (!textarea) return false;

    // Content Script からは Ace の expando が見えない。表示中のエディタは切替ボタン経由で textarea と同期する。
    const editor = form.querySelector("#editor");
    const toggle = form.querySelector(".btn-toggle-editor");
    if (editor instanceof HTMLElement && isShown(editor) && canToggleEditor(toggle)) {
        toggle.click();
        writeTextarea(textarea, code, true);
        toggle.click();
        return true;
    }

    writeTextarea(textarea, code, true);
    return true;
};

const submitForm = (form: HTMLFormElement): void => {
    if (typeof form.requestSubmit === "function") {
        form.requestSubmit();
        return;
    }
    form.submit();
};

const describeError = (error: unknown): string => {
    if (error instanceof Error && error.message) return error.message;
    const text = String(error);
    return text === "" ? "不明なエラー" : text;
};

const failed = (errorMessage: string): SubmitResult => ({ ok: false, errorMessage });

export const atcoderAdapter = {
    siteId: "atcoder",
    match(url: URL): boolean {
        return isAtCoderTaskUrl(url);
    },
    getProblemId(url: URL): string | null {
        if (!isAtCoderTaskUrl(url)) return null;
        return TASK_PATH.exec(url.pathname)?.[1] ?? null;
    },
    getSamples(doc: Document): SampleCase[] {
        const statement = doc.querySelector("#task-statement");
        if (!statement) return [];
        return collectSamples(selectSampleRoot(statement));
    },
    submit(doc: Document, code: string): Promise<SubmitResult> {
        const form = findSubmitForm(doc);
        if (!form) return Promise.resolve(failed(FORM_NOT_FOUND));
        try {
            if (!writeSource(form, code)) return Promise.resolve(failed(FIELD_NOT_FOUND));
            submitForm(form);
        } catch (error) {
            return Promise.resolve(failed(`提出フォームを送信できませんでした。${describeError(error)}`));
        }
        return Promise.resolve({ ok: true });
    },
} satisfies WebsiteAdapter;
