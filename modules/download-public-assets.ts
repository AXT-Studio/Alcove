// ================================================================================================
// WXT Module: 外部ファイルをダウンロードしてPublic Assetsとして同梱する
//
// `.build_cache` にキャッシュし、SHA-256が一致するときだけ拡張機能へコピーする。
// 同梱するファイルを増やすときは `externalPublicAssets` に要素を足す。
// ================================================================================================

// ----------------------------------------------------------------
// import
// ----------------------------------------------------------------

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { defineWxtModule } from "wxt/modules";

// ----------------------------------------------------------------
// 設定
// ----------------------------------------------------------------

const externalPublicAssets: ExternalPublicAsset[] = [
    {
        url: "https://github.com/AXT-AyaKoto/quickjs-ng-wasi/releases/download/v0.2.1/qjs-host-wasm.wasm",
        sha256: "b1436f9d5508cbaaa46cd692b24a0f80289e0bcf226bf5d2a96379a3aa92af0a",
        localPath: ".build_cache/wasm/qjs.wasm",
        relativeDest: "wasm/qjs.wasm",
    },
    {
        url: "https://github.com/AXT-AyaKoto/lua-wasi/releases/download/v0.1.0/lua.wasm",
        sha256: "5ac5312cd59c1a1a4458be7189048f40d509fc72d427458548c68e4cff7ba999",
        localPath: ".build_cache/wasm/lua.wasm",
        relativeDest: "wasm/lua.wasm",
    },
    {
        url: "https://cdn.jsdelivr.net/npm/@ruby/3.4-wasm-wasi@2.10.1/dist/ruby+stdlib.wasm",
        sha256: "4b814fc9d13505ea5b4c1f3bd3a7cc7ccca137f551196b9b21f0a7caf9cc5878",
        localPath: ".build_cache/wasm/ruby+stdlib.wasm",
        relativeDest: "wasm/ruby+stdlib.wasm",
    },
    {
        url: "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
        sha256: "a292c1f5d7d8a2208cd5e94fc467604c131cabcd2fc14fed6eefde121e7fabdf",
        localPath: ".build_cache/pyodide/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
        relativeDest: "pyodide/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
    },
    {
        url: "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/sortedcontainers-2.4.0-py2.py3-none-any.whl",
        sha256: "48fd2a467d25069008ff7195db0ed1767d9bad14d1d45e54cfbe95d26ff3b596",
        localPath: ".build_cache/pyodide/sortedcontainers-2.4.0-py2.py3-none-any.whl",
        relativeDest: "pyodide/sortedcontainers-2.4.0-py2.py3-none-any.whl",
    },
    {
        url: "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/more_itertools-11.0.1-py3-none-any.whl",
        sha256: "f969b7b2dac6c78a527430279d5a56fc7ef61c2ccd2b4f0e817c3d79e3894ba0",
        localPath: ".build_cache/pyodide/more_itertools-11.0.1-py3-none-any.whl",
        relativeDest: "pyodide/more_itertools-11.0.1-py3-none-any.whl",
    },
    {
        url: "https://files.pythonhosted.org/packages/04/a5/2327a9e3e9c311d6caa56e05d0ed656a986160eb961f99cc09962045c0e4/ac_library_python-0.1.0-py3-none-any.whl",
        sha256: "569cdaf4837e9b820c867b1c7546483542e0e08c8a2732b5fefa11aa917d1d9d",
        localPath: ".build_cache/pyodide/ac_library_python-0.1.0-py3-none-any.whl",
        relativeDest: "pyodide/ac_library_python-0.1.0-py3-none-any.whl",
    },
    {
        url: "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/jedi-0.19.2-py2.py3-none-any.whl",
        sha256: "14346bd3f7aabb699b9e1223afdfae706f9a391212659d2cbf74c66c715095b4",
        localPath: ".build_cache/pyodide/jedi-0.19.2-py2.py3-none-any.whl",
        relativeDest: "pyodide/jedi-0.19.2-py2.py3-none-any.whl",
    },
    {
        url: "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/parso-0.8.6-py2.py3-none-any.whl",
        sha256: "6a4e296bc54f0e3489ce61ff9f30e9538dc382bdae10fa6413b34000883385d8",
        localPath: ".build_cache/pyodide/parso-0.8.6-py2.py3-none-any.whl",
        relativeDest: "pyodide/parso-0.8.6-py2.py3-none-any.whl",
    },
];

// ----------------------------------------------------------------
// 実装
// ----------------------------------------------------------------

/** Public Assetsとして同梱する外部ファイル */
type ExternalPublicAsset = {
    /** ダウンロード元URL */
    url: string;
    /** SHA-256チェックサム (16進) */
    sha256: string;
    /** ダウンロードしたファイルのローカル配置場所 (リポジトリルート相対) */
    localPath: string;
    /**
     * 拡張機能内での同梱先パス (出力ディレクトリ相対)。
     * 拡張機能URLの `/wasm/qjs.wasm` は、ここでは先頭スラッシュなしの `wasm/qjs.wasm` にする。
     * 先頭スラッシュがあると出力ディレクトリの外へ解決される。
     */
    relativeDest: string;
};

const sha256Of = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const isEnoent = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT";

const readIfExists = async (path: string): Promise<Buffer | undefined> => {
    try {
        return await readFile(path);
    } catch (error) {
        if (isEnoent(error)) return undefined;
        throw error;
    }
};

/** キャッシュが無いかチェックサム不一致ならダウンロードし、一致したファイルの絶対パスを返す */
const ensureCachedAsset = async (
    root: string,
    asset: ExternalPublicAsset,
    log: { info: (...args: unknown[]) => void; warn: (...args: unknown[]) => void },
): Promise<string> => {
    const absoluteSrc = resolve(root, asset.localPath);
    const expected = asset.sha256.toLowerCase();
    const cached = await readIfExists(absoluteSrc);

    if (cached) {
        const actual = sha256Of(cached);
        if (actual === expected) {
            log.info(`キャッシュを使用: ${asset.localPath}`);
            return absoluteSrc;
        }
        log.warn(`SHA-256が一致しないため再取得します: ${asset.localPath} (got ${actual})`);
    } else {
        log.info(`ダウンロード: ${asset.url}`);
    }

    const response = await fetch(asset.url, {
        headers: { "User-Agent": "AXT Alcove (WXT public asset downloader)" },
    });
    if (!response.ok) {
        throw new Error(`Failed to download ${asset.url}: ${response.status} ${response.statusText}`);
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = sha256Of(bytes);
    if (actual !== expected) {
        throw new Error(`SHA-256 mismatch for ${asset.url}: expected ${expected}, got ${actual}`);
    }

    await mkdir(dirname(absoluteSrc), { recursive: true });
    await writeFile(absoluteSrc, bytes);
    return absoluteSrc;
};

export default defineWxtModule({
    name: "Download Public Assets",
    setup(wxt) {
        wxt.hook("prepare:publicPaths", (_, paths) => {
            for (const asset of externalPublicAssets) {
                paths.push(asset.relativeDest);
            }
        });
        wxt.hook("build:publicAssets", async (_, assets) => {
            for (const asset of externalPublicAssets) {
                const absoluteSrc = await ensureCachedAsset(wxt.config.root, asset, wxt.logger);
                assets.push({
                    absoluteSrc,
                    relativeDest: asset.relativeDest,
                });
            }
        });
    },
});
