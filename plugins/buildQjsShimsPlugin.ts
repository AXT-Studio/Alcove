// ================================================================================================
// Vite Virtual Plugin: QuickJS-NGに差し込むshimのESM文字列を作って提供する
// ================================================================================================

import { resolve } from "node:path";
import * as esbuild from "esbuild";
import type { Plugin } from "vite-plus";

const SHIM_ENTRIES = {
    "preload.js": "src/utils/language-adapters/javascript/shims/preload.ts",
    "node/fs.js": "src/utils/language-adapters/javascript/shims/node/fs.ts",
    "node/readline.js": "src/utils/language-adapters/javascript/shims/node/readline.ts",
    "bare/fs.js": "src/utils/language-adapters/javascript/shims/bare/fs.ts",
    "bare/readline.js": "src/utils/language-adapters/javascript/shims/bare/readline.ts",
} as const;

const VIRTUAL_ID = "virtual:qjs-shims";
const RESOLVED_ID = `\0${VIRTUAL_ID}`;

export function buildQjsShimsPlugin(): Plugin {
    let bundled: Record<string, string> = {};

    return {
        name: "build-qjs-shims",
        async buildStart() {
            const next: Record<string, string> = {};
            for (const [outPath, entryPath] of Object.entries(SHIM_ENTRIES)) {
                const res = await esbuild.build({
                    entryPoints: [resolve(process.cwd(), entryPath)],
                    bundle: true,
                    format: "esm",
                    platform: "browser",
                    external: ["qjs:std", "qjs:os"],
                    write: false,
                });
                next[outPath] = res.outputFiles[0]!.text;
            }
            bundled = next;
        },
        resolveId(id) {
            if (id === VIRTUAL_ID) return RESOLVED_ID;
        },
        load(id) {
            if (id === RESOLVED_ID) {
                return `export default ${JSON.stringify(bundled)};`;
            }
        },
    };
}
