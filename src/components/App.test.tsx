// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { fakeBrowser } from "wxt/testing/fake-browser";

vi.mock("./monaco-env", () => ({
    createAlcoveEditor: (container: HTMLElement, value: string) => {
        const textarea = document.createElement("textarea");
        textarea.className = "alcove-monaco-stub";
        textarea.value = value;
        container.append(textarea);
        return {
            getValue: () => textarea.value,
            setValue: (next: string) => {
                textarea.value = next;
            },
            dispose: () => textarea.remove(),
            onDidChangeModelContent: (listener: () => void) => {
                textarea.addEventListener("input", listener);
                return { dispose: () => textarea.removeEventListener("input", listener) };
            },
        };
    },
}));

Reflect.set(globalThis, "browser", fakeBrowser);
Reflect.set(globalThis, "chrome", fakeBrowser);

const { render } = await import("preact");
const { App } = await import("./App");

const flush = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve, 30));
};

const waitFor = async <T extends Element>(read: () => T | null): Promise<T> => {
    const started = Date.now();
    while (Date.now() - started < 2000) {
        const found = read();
        if (found) return found;
        await flush();
    }
    throw new Error("画面が出ませんでした。");
};

const setPage = (url: string): void => {
    Reflect.get(window, "happyDOM").setURL(url);
};

const host = document.createElement("div");

describe("App", () => {
    afterEach(() => {
        render(null, host);
        host.remove();
        document.body.replaceChildren();
        fakeBrowser.reset();
    });

    it("shows the editor, the three tabs, and a file that cannot be deleted while it is the only solution", async () => {
        setPage("https://atcoder.jp/contests/abc350/tasks/abc350_a");
        document.body.append(host);
        document.body.insertAdjacentHTML(
            "beforeend",
            `
            <div id="task-statement">
                <span class="lang-ja">
                    <section><h3>入力例 1</h3><pre>1</pre></section>
                    <section><h3>出力例 1</h3><pre>2</pre></section>
                </span>
            </div>
        `,
        );
        render(<App />, host);

        await waitFor(() => document.querySelector<HTMLElement>("#alcove-file-trigger"));
        const stub = await waitFor(() => document.querySelector<HTMLTextAreaElement>(".alcove-monaco-stub"));
        expect(document.querySelector("#alcove-file-trigger")?.textContent).toContain("main");
        expect(document.querySelector("#alcove-tab-sample")?.getAttribute("aria-selected")).toBe("true");
        expect(document.querySelector("#alcove-tab-custom")?.getAttribute("aria-selected")).toBe("false");
        expect(document.querySelector("#alcove-panel-custom")?.hasAttribute("hidden")).toBe(true);
        expect(document.querySelector("#alcove-panel-sample")?.hasAttribute("hidden")).toBe(false);
        expect(document.querySelector("button[aria-label='サンプル 1 を実行']")).not.toBeNull();
        expect(document.querySelector<HTMLButtonElement>("button[aria-label='main を削除']")?.disabled).toBe(true);
        expect(stub.value).toContain("function solve");

        document.querySelector<HTMLButtonElement>("button[aria-label='Gen を追加']")?.click();
        await waitFor(() => (stub.value.includes("function generate") ? stub : null));
        expect(document.querySelector("#alcove-file-trigger")?.textContent).toContain("generator");

        document.querySelector<HTMLButtonElement>("button[aria-label='Sol を追加']")?.click();
        await flush();
        expect(document.querySelector<HTMLButtonElement>("button[aria-label='main を削除']")?.disabled).toBe(false);
    });

    it("stays quiet on a page without an adapter", async () => {
        setPage("https://www.share-oj.net/problems/1");
        document.body.append(host);
        render(<App />, host);

        const note = await waitFor(() => document.querySelector("#axt-alcove-app.alcove-boot"));
        expect(note).not.toBeNull();
    });
});
