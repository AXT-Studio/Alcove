// ================================================================================================
// WXT Module: node_modulesにあるファイルをコピーしてPublic Assetsとして同梱する
//
// ビルドのたびに node_modules から出力ディレクトリへコピーする。
// 同梱するファイルを増やすときは `internalPublicAssets` に要素を足す。
// ================================================================================================

// ----------------------------------------------------------------
// import
// ----------------------------------------------------------------

import { resolve } from "node:path";
import { defineWxtModule } from "wxt/modules";

// ----------------------------------------------------------------
// 設定
// ----------------------------------------------------------------

const internalPublicAssets: InternalPublicAsset[] = [
    {
        nodeModulesPath: "node_modules/@tsrs/wasm/tsrs.wasm",
        relativeDest: "wasm/tsrs.wasm",
    },
    {
        nodeModulesPath: "node_modules/pyodide/pyodide.mjs",
        relativeDest: "pyodide/pyodide.mjs",
    },
    {
        nodeModulesPath: "node_modules/pyodide/pyodide.asm.mjs",
        relativeDest: "pyodide/pyodide.asm.mjs",
    },
    {
        nodeModulesPath: "node_modules/pyodide/pyodide.asm.wasm",
        relativeDest: "pyodide/pyodide.asm.wasm",
    },
    {
        nodeModulesPath: "node_modules/pyodide/pyodide-lock.json",
        relativeDest: "pyodide/pyodide-lock.json",
    },
    {
        nodeModulesPath: "node_modules/pyodide/python_stdlib.zip",
        relativeDest: "pyodide/python_stdlib.zip",
    },
];

// ----------------------------------------------------------------
// 実装
// ----------------------------------------------------------------

/** Public Assetsとして同梱する node_modules 内のファイル */
type InternalPublicAsset = {
    /** コピー元 (リポジトリルート相対。node_modules 配下を指す) */
    nodeModulesPath: string;
    /**
     * 拡張機能内での同梱先パス (出力ディレクトリ相対)。
     * 拡張機能URLの `/wasm/tsrs.wasm` は、ここでは先頭スラッシュなしの `wasm/tsrs.wasm` にする。
     * 先頭スラッシュがあると出力ディレクトリの外へ解決される。
     */
    relativeDest: string;
};

export default defineWxtModule({
    name: "Copy Public Assets",
    setup(wxt) {
        wxt.hook("prepare:publicPaths", (_, paths) => {
            for (const asset of internalPublicAssets) {
                paths.push(asset.relativeDest);
            }
        });
        wxt.hook("build:publicAssets", (_, assets) => {
            for (const asset of internalPublicAssets) {
                assets.push({
                    absoluteSrc: resolve(wxt.config.root, asset.nodeModulesPath),
                    relativeDest: asset.relativeDest,
                });
            }
        });
    },
});
