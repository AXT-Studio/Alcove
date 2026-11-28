import "./injected.css";
import { render } from "preact";
import { App } from "@/components/App";
import { waitForLoadAndDelay } from "@/utils/website-adapters/common/waitForLoadAndDelay";
import * as atcoder from "@/utils/website-adapters/atcoder/mod";

export default defineContentScript({
    // matchesでどのページに作用するかを指定します
    matches: ["https://atcoder.jp/contests/*/tasks/*"],
    excludeMatches: ["https://atcoder.jp/contests/*/tasks/*/editorial/"],
    async main(ctx) {
        // Ctrl+S, cmd+Sでページ保存する挙動を消し飛ばす
        const blockSavePage = (event: KeyboardEvent) => {
            if (event.key.toLowerCase() !== "s" || event.altKey || event.shiftKey) return;
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
        };
        window.addEventListener("keydown", blockSavePage, true);
        ctx.onInvalidated(() => window.removeEventListener("keydown", blockSavePage, true));
        // 強引だが0.8秒程度待たないとAtCoder側のなんかのライブラリのせいで変なCSSがあたるので回避
        await waitForLoadAndDelay(800, document, window);
        const ui = createIntegratedUi(ctx, {
            position: "overlay",
            anchor: "body",
            onMount: (container) => {
                render(<App adapter={atcoder} />, container);
                return () => render(null, container);
            },
            onRemove(unmount) {
                unmount?.();
            },
        });
        ui.mount();
    },
});
