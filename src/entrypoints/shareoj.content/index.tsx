import "./injected.css";
import { render } from "preact";
import { App } from "@/components/App";
import { waitForLoadAndDelay } from "@/utils/website-adapters/common/waitForLoadAndDelay";
import * as shareoj from "@/utils/website-adapters/shareoj/mod";

const MOUNT_DELAY_MS = 500;
const ANCHOR = "main#main";

function isTargetProblemUrl(url: URL): boolean {
    return (
        url.origin === "https://www.share-oj.net" &&
        url.search === "" &&
        /^\/problems\/[0-9A-Za-z]{22}$/.test(url.pathname)
    );
}

function routeKey(url: URL): string {
    return `${url.origin}${url.pathname}${url.search}`;
}

export default defineContentScript({
    // SPA遷移ではcontent scriptが再実行されないのでサイト全体で起動し、wxt:locationchangeでつけ外しする
    matches: ["https://www.share-oj.net/*"],
    async main(ctx) {
        const ui = createIntegratedUi(ctx, {
            position: "inline",
            anchor: ANCHOR,
            onMount: (container) => {
                render(<App adapter={shareoj} />, container);
                return () => render(null, container);
            },
            onRemove(unmount) {
                unmount?.();
            },
        });

        let generation = 0;
        let mountedKey: string | null = null;

        const sync = async (url: URL) => {
            const current = ++generation;
            const stale = () => current !== generation || !ctx.isValid;

            if (!isTargetProblemUrl(url)) {
                mountedKey = null;
                ui.remove();
                return;
            }

            const key = routeKey(url);
            if (mountedKey === key && document.querySelector("#axt-alcove-app") != null) {
                return;
            }

            // 強引だが0.5秒程度待たないとmainが読み込まれないっぽいので回避
            await waitForLoadAndDelay(MOUNT_DELAY_MS, document, window);
            if (stale() || routeKey(new URL(location.href)) !== key) return;
            if (document.querySelector(ANCHOR) == null) return;

            mountedKey = null;
            ui.remove();
            ui.mount();
            mountedKey = key;
        };

        ctx.addEventListener(window, "wxt:locationchange", ({ newUrl }) => {
            void sync(newUrl);
        });
        await sync(new URL(location.href));
    },
});
