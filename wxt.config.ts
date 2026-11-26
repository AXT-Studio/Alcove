import preact from "@preact/preset-vite";
import { defineConfig } from "wxt";

export default defineConfig({
    srcDir: "src",
    outDir: "dist",
    vite: () => ({
        plugins: [preact()],
    }),
    webExt: {
        startUrls: ["https://atcoder.jp/contests/abc388/tasks/abc388_a"],
    },
    manifest: ({ browser, manifestVersion }) => {
        return {
            version: "0.1.0",
            name: "AyaExpTech Alcove",
            description:
                "Web extension provides a code editor/tester for Competitive Programming Websites, which can be completed in the browser.",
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
        };
    },
    zip: {
        excludeSources: [".build_cache"],
    },
});
