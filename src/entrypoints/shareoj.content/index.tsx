import "./injected.css";
import { render } from "preact";
import { App } from "@/components/App";

// 強引だが0.5秒程度待たないとmainが読み込まれないっぽいので回避
const MOUNT_DELAY_MS = 500;
const ANCHOR = "main#main";
const problemPage = new MatchPattern("https://www.share-oj.net/problems/*");

export default defineContentScript({
    // SPA遷移ではcontent scriptが再実行されないのでサイト全体で起動だけしてwxt:locationchangeイベントでつけ外しをする
    matches: ["https://www.share-oj.net/*"],
    async main(ctx) {
        const ui = createIntegratedUi(ctx, {
            position: "inline",
            anchor: ANCHOR,
            onMount: (container) => {
                render(<App />, container);
                return () => render(null, container);
            },
            onRemove(unmount) {
                unmount?.();
            },
        });

        const waitForLoadAndDelay = (): Promise<void> =>
            new Promise((resolve) => {
                const finish = () => {
                    ctx.setTimeout(resolve, MOUNT_DELAY_MS);
                };
                if (document.readyState === "complete") {
                    finish();
                    return;
                }
                ctx.addEventListener(window, "load", finish, { once: true });
            });

        // つけ外しをする関数
        let generation = 0;
        const sync = async (url: URL) => {
            const current = ++generation;
            const stale = () => current !== generation || !ctx.isValid;

            if (!problemPage.includes(url)) {
                ui.remove();
                return;
            }

            // navigateはURL確定前の可能性があり、ちょっと待ってから実際のURLを見る方針を取ったほうがいい
            await waitForLoadAndDelay();
            if (stale() || new URL(location.href).href !== url.href) return;
            if (document.querySelector(ANCHOR) == null) return;

            // 問題ページ間の遷移を踏まえると一旦外してつけ直すべき
            ui.remove();
            ui.mount();
        };

        // つけ外しをする関数をイベントごと + 起動時に呼ぶ
        ctx.addEventListener(window, "wxt:locationchange", ({ newUrl }) => {
            void sync(newUrl);
        });
        await sync(new URL(location.href));
    },
});
