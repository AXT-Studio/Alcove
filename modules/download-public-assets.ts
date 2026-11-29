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
