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
