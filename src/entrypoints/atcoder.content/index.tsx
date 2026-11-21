import "./injected.css";
import { render } from "preact";
import { App } from "@/components/App";

// 強引だが0.8秒程度待たないとAtCoder側のなんかのライブラリのせいで変なCSSがあたるので回避
const MOUNT_DELAY_MS = 800;
const waitForLoadAndDelay = async (): Promise<void> => {
    await new Promise<void>((resolve) => {
        if (document.readyState === "complete") {
            resolve();
            return;
        }
        window.addEventListener("load", () => resolve(), { once: true });
    });
    await new Promise((resolve) => setTimeout(resolve, MOUNT_DELAY_MS));
};

export default defineContentScript({
    // matchesでどのページに作用するかを指定します
    matches: ["https://atcoder.jp/contests/*/tasks/*"],
    excludeMatches: ["https://atcoder.jp/contests/*/tasks/*/editorial/"],
    async main(ctx) {
        await waitForLoadAndDelay();
        const ui = createIntegratedUi(ctx, {
            position: "overlay",
            anchor: "body",
            onMount: (container) => {
                render(<App />, container);
                return () => render(null, container);
            },
            onRemove(unmount) {
                unmount?.();
            },
        });
        ui.mount();
    },
});
