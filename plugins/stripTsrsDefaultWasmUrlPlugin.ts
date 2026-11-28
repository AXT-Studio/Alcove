import type { Plugin } from "vite-plus";

/**
 * @tsrs/wasm の既定 wasm URL を消す。
 * これを書かないとtsrsのwasmをJSバンドルして13MBくらいのくそでかBase64付きjsファイルが誕生してfirefoxのaddon-linterに弾かれるので……
 */
export function stripTsrsDefaultWasmUrlPlugin(): Plugin {
    return {
        name: "strip-tsrs-default-wasm-url",
        enforce: "pre",
        transform(code, id) {
            if (!id.includes("@tsrs/wasm")) return;
            return code.replace(/new URL\(["']\.\/tsrs\.wasm["'],\s*import\.meta\.url\)/g, "undefined");
        },
    };
}
