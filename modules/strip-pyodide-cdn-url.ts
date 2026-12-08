// ================================================================================================
// WXT Module: pyodide/pyodide.mjs 内の jsDelivr CDN URL リテラルを除去する
//
// Chrome Web Store の MV3 静的解析 (Blue Argon) でリモートホストコードと誤認されるのを防ぐため、
// 同梱される pyodide/pyodide.mjs のフォールバック CDN URL を void 0 に置換する。
// ================================================================================================

import { readFile } from "node:fs/promises";
import { defineWxtModule } from "wxt/modules";

const TARGET_RELATIVE_DEST = "pyodide/pyodide.mjs";
const CDN_URL_LITERAL_PATTERN = /`https:\/\/cdn\.jsdelivr\.net\/pyodide\/v\$\{[^}]+\}\/full\/`/g;

export default defineWxtModule({
    name: "Strip Pyodide CDN URL",
    setup(wxt) {
        wxt.hook("build:publicAssets", async (_, files) => {
            const index = files.findIndex((file) => file.relativeDest === TARGET_RELATIVE_DEST);
            const entry = index === -1 ? undefined : files[index];
            if (!entry) {
                throw new Error(
                    `Expected ${TARGET_RELATIVE_DEST} to be registered in build:publicAssets before stripping CDN URL.`,
                );
            }

            const source = "absoluteSrc" in entry ? await readFile(entry.absoluteSrc, "utf8") : entry.contents;
            const patched = source.replace(CDN_URL_LITERAL_PATTERN, "void 0");

            if (patched === source || patched.includes("cdn.jsdelivr.net")) {
                throw new Error(
                    `Failed to strip Pyodide CDN URL from ${TARGET_RELATIVE_DEST}; please check the pattern.`,
                );
            }

            files[index] = {
                relativeDest: entry.relativeDest,
                contents: patched,
            };
        });
    },
});
