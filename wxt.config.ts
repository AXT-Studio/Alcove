import { resolve } from "node:path";
import preact from "@preact/preset-vite";
import { defineConfig } from "wxt";
import { buildQjsShimsPlugin } from "./plugins/buildQjsShimsPlugin";
import { sameOriginDevWorkersPlugin } from "./plugins/sameOriginDevWorkersPlugin";
import { stripTsrsDefaultWasmUrlPlugin } from "./plugins/stripTsrsDefaultWasmUrlPlugin";

export default defineConfig({
    srcDir: "src",
    outDir: "dist",
    webExt: {
        startUrls: [
            "https://atcoder.jp/contests/abc388/tasks/abc388_a",
            "https://www.share-oj.net/problems/6CSc651DjGVM8uNd4PIiS4",
        ],
        chromiumArgs: ["--remote-debugging-port=9222"],
    },
    manifest: ({ browser, manifestVersion }) => {
        return {
            version: "0.1.0",
            name: "AyaExpTech Alcove",
            description: `\
競技プログラミングの問題ページに、ブラウザ上で動作が完結するコードエディター・テスターを追加するWeb拡張機能。
A browser extension that adds a self-contained code editor and tester directly to competitive programming problem pages.`,
            permissions: [
                "storage",
                "unlimitedStorage",
                ...(browser === "chrome" && manifestVersion === 3 ? ["offscreen"] : []),
            ],
            content_security_policy: {
                extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self' ws:;",
            },
            browser_specific_settings: {
                gecko: {
                    id: "alcove@axtech.dev",
                    data_collection_permissions: {
                        required: ["none"], // This extension does not collect or transmit any data
                    },
                },
            },
            // MV3形式で書く。MV2ビルドではWXTが文字列配列へ変換する。
            // resourcesは modules/download-public-assets.ts の relativeDest と対応する。
            web_accessible_resources: [
                {
                    matches: ["https://atcoder.jp/*", "https://www.share-oj.net/*"],
                    resources: [
                        "/wasm/qjs.wasm",
                        "/wasm/lua.wasm",
                        "/lua/luacheck.json",
                        "/wasm/ruby+stdlib.wasm",
                        "/ruby/gems.json",
                        "/pyodide/pyodide.mjs",
                        "/pyodide/pyodide.asm.mjs",
                        "/pyodide/pyodide.asm.wasm",
                        "/pyodide/pyodide-lock.json",
                        "/pyodide/python_stdlib.zip",
                        "/pyodide/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
                        "/pyodide/sortedcontainers-2.4.0-py2.py3-none-any.whl",
                        "/pyodide/more_itertools-11.0.1-py3-none-any.whl",
                        "/pyodide/ac_library_python-0.1.0-py3-none-any.whl",
                        "/pyodide/jedi-0.19.2-py2.py3-none-any.whl",
                        "/pyodide/parso-0.8.6-py2.py3-none-any.whl",
                        "monaco.html",
                    ],
                },
            ],
        };
    },
    zip: {
        excludeSources: [".build_cache"],
    },
    modules: ["@wxt-dev/auto-icons"],
    autoIcons: {
        baseIconPath: "assets/icon.svg",
        sizes: [128, 96, 48, 32, 16],
        developmentIndicator: "grayscale",
    },
    vite: (env) => ({
        plugins: [
            preact(),
            buildQjsShimsPlugin(),
            ...(env.command === "serve"
                ? [sameOriginDevWorkersPlugin(resolve(`dist/${env.browser}-mv${env.manifestVersion}-dev`))]
                : []),
        ],
        server: {
            cors: { origin: true },
        },
        worker: {
            plugins: () => [buildQjsShimsPlugin(), stripTsrsDefaultWasmUrlPlugin()],
            // ↓ Hint: formatをesに変えて, rolldownOptionsで以下のように指定すると3MBを上限目安にしてバンドルをうまいことやってくれる
            format: "es",
            rolldownOptions: {
                output: {
                    codeSplitting: {
                        groups: [
                            {
                                name: "ts-lib",
                                test: /monaco-editor.*typescript[\\/]lib[\\/]lib/,
                                priority: 20,
                            },
                            {
                                name: "vendor",
                                test: /node_modules/,
                                maxSize: 3_000_000,
                                priority: 10,
                            },
                        ],
                    },
                },
            },
        },
    }),
});
