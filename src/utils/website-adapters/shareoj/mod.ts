// ================================================================================================
// Website Adapter Module: ShareOJ
// ================================================================================================

import type { SupportedLanguages } from "@/utils/language-workers/protocol";
import type { WebsiteAdapterModule } from "../common/type";

const BASE62_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE62_RADIX = 62n;

type ShareOJSampleItem = {
    name?: string;
    input?: string;
    output?: string;
    inputFile?: { url?: string };
    outputFile?: { url?: string };
};

type ShareOJSamplesResponse = {
    items?: ShareOJSampleItem[] | null;
};

/** Alcove内におけるサイトのID */
const siteId: WebsiteAdapterModule["siteId"] = "shareoj";

/** サイト内で一意な問題IDをURLから取得します */
const getProblemId: WebsiteAdapterModule["getProblemId"] = (url) => {
    const segments = new URL(url).pathname.split("/").filter(Boolean);
    if (segments[0] !== "problems" || !segments[1]) {
        throw new Error(`[AXT Alcove] Unexpected ShareOJ problem URL: ${url}`);
    }
    return segments[1];
};

/** ShareOJの22文字Base62問題IDを小文字UUIDv4に変換します */
export function problemIdToUuid(problemId: string): string {
    if (!/^[0-9A-Za-z]{22}$/.test(problemId)) {
        throw new Error(`[AXT Alcove] Invalid ShareOJ problem ID: ${problemId}`);
    }
    let value = 0n;
    for (const ch of problemId) {
        const digit = BigInt(BASE62_ALPHABET.indexOf(ch));
        value = value * BASE62_RADIX + digit;
    }
    const hex = value.toString(16).padStart(32, "0");
    if (hex.length !== 32) {
        throw new Error(`[AXT Alcove] ShareOJ problem ID overflows UUID: ${problemId}`);
    }
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function fetchText(url: string): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`[AXT Alcove] Failed to fetch ${url}: ${response.status}`);
    }
    return response.text();
}

/** 問題のサンプル一覧を取得します */
const getSamples: WebsiteAdapterModule["getSamples"] = async (document) => {
    const url = document.defaultView?.location.href ?? document.URL;
    const uuid = problemIdToUuid(getProblemId(url));
    const origin = new URL(url).origin;
    const response = await fetch(`${origin}/api/problems/${uuid}/samples`);
    if (!response.ok) {
        throw new Error(`[AXT Alcove] Failed to fetch ShareOJ samples: ${response.status}`);
    }
    const data = (await response.json()) as ShareOJSamplesResponse;
    const items = data.items ?? [];
    const resolved = await Promise.all(
        items.map(async (item) => {
            const [input, output] = await Promise.all([
                item.inputFile?.url ? fetchText(item.inputFile.url) : Promise.resolve(item.input ?? ""),
                item.outputFile?.url ? fetchText(item.outputFile.url) : Promise.resolve(item.output ?? ""),
            ]);
            return { input, output };
        }),
    );
    const samples = new Map<string, { input: string; output: string }>();
    for (const [index, sample] of resolved.entries()) {
        samples.set(String(index + 1), sample);
    }
    return samples;
};

const runtimeByLanguage: Record<SupportedLanguages, string | null> = {
    plaintext: "text",
    brainfuck: "brainfuck-tritium",
    javascript: "javascript-bun14",
    typescript: "typescript-bun14",
    python: "python314",
    lua: null,
    ruby: "ruby40",
};

type CodeMirror6EditorView = {
    state?: {
        doc?: {
            length?: number;
        };
    };
    dispatch?: (tr: unknown) => void;
};

type CodeMirror6DomNode = {
    view?: CodeMirror6EditorView;
    root?: CodeMirror6DomNode;
    rootView?: CodeMirror6DomNode;
};

type FirefoxWrappedElement = HTMLElement & {
    wrappedJSObject?: {
        cmTile?: CodeMirror6DomNode;
        cmView?: CodeMirror6DomNode;
    };
};

type CloneIntoFn = <T>(value: T, targetScope: object) => T;

function tryReplaceViaCodeMirrorView(cmContent: HTMLElement, code: string, document: Document): boolean {
    const wrapped = (cmContent as FirefoxWrappedElement).wrappedJSObject;
    if (!wrapped) return false;
    const node = wrapped.cmTile ?? wrapped.cmView;
    const view = node?.view ?? node?.root?.view ?? node?.rootView?.view;
    const docLength = view?.state?.doc?.length;
    if (!view || typeof view.dispatch !== "function" || typeof docLength !== "number") return false;
    const clone = (globalThis as { cloneInto?: CloneIntoFn }).cloneInto;
    if (typeof clone !== "function") return false;
    const transaction = clone({ changes: { from: 0, to: docLength, insert: code } }, document.defaultView ?? view);
    view.dispatch(transaction);
    return true;
}

/** コードの提出、あるいはその準備を行います。成功したらtrue、失敗したらfalseで解決します */
const tryPrepareSubmit: WebsiteAdapterModule["tryPrepareSubmit"] = async (
    code,
    language,
    document,
): Promise<boolean> => {
    try {
        const runtimeId = runtimeByLanguage[language];
        if (!runtimeId) return false;

        const formSection = document.querySelector("section.submission-form") as HTMLElement | null;
        if (!formSection) return false;

        const languageSelect = formSection.querySelector("select#submission-language") as HTMLSelectElement | null;
        if (!languageSelect) return false;
        const hasOption = Array.from(languageSelect.options).some((option) => option.value === runtimeId);
        if (!hasOption) return false;
        languageSelect.value = runtimeId;
        languageSelect.dispatchEvent(new Event("change", { bubbles: true }));

        const cmContent = formSection.querySelector(".cm-content") as HTMLElement | null;
        if (!cmContent) return false;

        formSection.scrollIntoView({ behavior: "smooth" });
        cmContent.focus({ preventScroll: true });

        if (tryReplaceViaCodeMirrorView(cmContent, code, document)) return true;

        const isMac = /Mac/i.test(navigator.platform);
        cmContent.dispatchEvent(
            new KeyboardEvent("keydown", {
                key: "a",
                code: "KeyA",
                ctrlKey: !isMac,
                metaKey: isMac,
                bubbles: true,
                cancelable: true,
            }),
        );

        if (code.length === 0) {
            cmContent.dispatchEvent(
                new KeyboardEvent("keydown", {
                    key: "Backspace",
                    code: "Backspace",
                    bubbles: true,
                    cancelable: true,
                }),
            );
        } else {
            const dataTransfer = new DataTransfer();
            dataTransfer.setData("text/plain", code);
            cmContent.dispatchEvent(
                new ClipboardEvent("paste", {
                    clipboardData: dataTransfer,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        }

        return true;
    } catch (error) {
        console.error(error);
        return false;
    }
};

export { siteId, getProblemId, getSamples, tryPrepareSubmit };
