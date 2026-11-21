import "./injected.css";
import { render } from "preact";
import { App } from "@/components/App";

// 強引だが0.5秒程度待たないとmainが読み込まれないっぽいので回避
const MOUNT_DELAY_MS = 500;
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
    matches: ["https://www.share-oj.net/problems/*"],
    async main(ctx) {
        await waitForLoadAndDelay();
        const ui = createIntegratedUi(ctx, {
            position: "inline",
            anchor: "main#main",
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
