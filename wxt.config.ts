import preact from "@preact/preset-vite";
import { defineConfig } from "wxt";
import { bundleEditorPage } from "./src/build/bundle-editor-page";

const wasmUnsafeEvalCsp = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';";

export default defineConfig({
    srcDir: "src",
    outDir: "dist",
    manifest: ({ manifestVersion }) => {
        const editorResources = ["editor.html"];
        const editorMatches = ["https://atcoder.jp/*", "https://www.share-oj.net/*"];
        return {
            permissions: [...(manifestVersion === 3 ? ["offscreen"] : []), "storage", "unlimitedStorage"],
            // MV2 の既定 CSP は wasm をコンパイルできない。MV3 は Chrome の既定と同じ内容を明示する。
            content_security_policy: {
                extension_pages: wasmUnsafeEvalCsp,
            },
            // コンテンツスクリプトの iframe から editor.html を開く。Worker はその拡張機能ページ内で動く。
            web_accessible_resources:
                manifestVersion === 2 ? editorResources : [{ resources: editorResources, matches: editorMatches }],
        };
    },
    vite: () => ({
        plugins: [preact(), bundleEditorPage()],
        worker: {
            format: "es",
            plugins: () => [
                {
                    name: "alcove-emit-worker-assets",
                    // MV2 の background は library mode で、その設定が Worker バンドルへコピーされる。
                    // library mode は wasm を data URL として埋め込むため、Worker 側では外す。
                    configResolved(config) {
                        const client = config.environments.client;
                        if (!client) return;
                        // ResolvedConfig は readonly だが、Worker 用の解決済み設定だけ差し替える。
                        const workerConfig = config as {
                            environments: typeof config.environments;
                            build: typeof config.build;
                        };
                        workerConfig.environments = {
                            ...config.environments,
                            client: {
                                ...client,
                                build: {
                                    ...client.build,
                                    lib: false,
                                },
                            },
                        };
                        workerConfig.build = {
                            ...config.build,
                            lib: false,
                        };
                    },
                },
            ],
        },
    }),
    webExt: {
        startUrls: [
            "https://atcoder.jp/contests/abs/tasks/practice_1",
            "https://www.share-oj.net/problems/0zJJBYksms3jZiZ8CM65dT",
        ],
    },
});
