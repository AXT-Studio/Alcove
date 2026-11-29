// ================================================================================================
// WXT Module: 純 Ruby gem をダウンロード・展開して ruby/gems.json を生成・同梱する
//
// `.build_cache/ruby/` に gem アーカイブと生成済み `gems.json` をキャッシュする。
// ================================================================================================

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { defineWxtModule } from "wxt/modules";
import {
    gemDownloadUrl,
    gemRequirePaths,
    RUBY_GEMS,
    RUBY_GEMS_JSON_RELATIVE_DEST,
    rubyGemsStamp,
    type RubyGemsBundle,
} from "../src/utils/language-adapters/ruby/gems";

type TarEntry = {
    name: string;
    type: string;
    data: Uint8Array;
};

type Logger = {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
};

const defaultLogger: Logger = {
    info: () => {},
    warn: () => {},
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

const decodeCString = (bytes: Uint8Array): string => {
    const zero = bytes.indexOf(0);
    const slice = zero === -1 ? bytes : bytes.subarray(0, zero);
    return new TextDecoder("utf-8").decode(slice);
};

/** ustar / GNU tar の最小パーサ（.gem / data.tar.gz 展開用） */
const readTarEntries = (buf: Uint8Array): TarEntry[] => {
    const entries: TarEntry[] = [];
    let offset = 0;
    let pendingLongName: string | undefined;
    const decoder = new TextDecoder("utf-8");

    while (offset + 512 <= buf.length) {
        const header = buf.subarray(offset, offset + 512);
        if (header.every((byte) => byte === 0)) {
            break;
        }

        const sizeField = decodeCString(header.subarray(124, 136)).trim();
        const size = Number.parseInt(sizeField, 8);
        const dataSize = Number.isFinite(size) ? size : 0;
        const type = String.fromCharCode(header[156] ?? 48) || "0";
        const name = decodeCString(header.subarray(0, 100));
        const prefix = decodeCString(header.subarray(345, 500));
        const fullName = pendingLongName ?? (prefix === "" ? name : `${prefix}/${name}`);
        pendingLongName = undefined;

        offset += 512;
        const data = buf.subarray(offset, offset + dataSize);
        offset += Math.ceil(dataSize / 512) * 512;

        if (type === "L") {
            let longName = decoder.decode(data);
            while (longName.endsWith("\u0000")) {
                longName = longName.slice(0, -1);
            }
            pendingLongName = longName;
            continue;
        }

        entries.push({ name: fullName, type, data: new Uint8Array(data) });
    }

    return entries;
};

const ensureCachedGem = async (
    filePath: string,
    url: string,
    expectedSha256: string,
    log: Logger,
): Promise<Uint8Array> => {
    const expected = expectedSha256.toLowerCase();
    const cached = await readIfExists(filePath);
    if (cached) {
        const actual = sha256Of(cached);
        if (actual === expected) {
            return cached;
        }
        log.warn(`SHA-256が一致しないため再取得します: ${filePath} (got ${actual})`);
    } else {
        log.info(`ダウンロード: ${url}`);
    }

    const response = await fetch(url, {
        headers: { "User-Agent": "AXT Alcove (WXT Ruby gem downloader)" },
    });
    if (!response.ok) {
        throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = sha256Of(bytes);
    if (actual !== expected) {
        throw new Error(`SHA-256 mismatch for ${url}: expected ${expected}, got ${actual}`);
    }

    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, bytes);
    return bytes;
};

const isUnderRequirePath = (name: string, requirePath: string): boolean =>
    name === `${requirePath}.rb` || name.startsWith(`${requirePath}/`);

const hasParentTraversal = (name: string): boolean => name.split("/").includes("..");

const extractGemRubyFiles = (gemBytes: Uint8Array, requirePaths: readonly string[]): Record<string, string> => {
    const outer = readTarEntries(gemBytes);
    const dataTarGz = outer.find((entry) => entry.name === "data.tar.gz" || entry.name.endsWith("/data.tar.gz"));
    if (!dataTarGz) {
        throw new Error("Ruby gem archive missing data.tar.gz");
    }

    const inner = readTarEntries(gunzipSync(dataTarGz.data));
    const decoder = new TextDecoder("utf-8");
    const files: Record<string, string> = {};

    for (const entry of inner) {
        if (entry.type !== "0" && entry.type !== "\0") {
            continue;
        }
        const name = entry.name.replace(/^\.\//, "");
        if (!name.endsWith(".rb") || hasParentTraversal(name)) {
            continue;
        }
        if (!requirePaths.some((requirePath) => isUnderRequirePath(name, requirePath))) {
            continue;
        }
        files[name] = decoder.decode(entry.data);
    }

    return files;
};

const buildGemsBundle = async (gemsCacheDir: string, log: Logger): Promise<RubyGemsBundle> => {
    const files: Record<string, string> = {};
    const loadPaths: string[] = [];
    await mkdir(gemsCacheDir, { recursive: true });

    for (const gem of RUBY_GEMS) {
        const gemFileName = `${gem.name}-${gem.version}.gem`;
        const gemBytes = await ensureCachedGem(
            resolve(gemsCacheDir, gemFileName),
            gemDownloadUrl(gem),
            gem.sha256,
            log,
        );
        const requirePaths = gemRequirePaths(gem);
        for (const requirePath of requirePaths) {
            loadPaths.push(`${gem.name}/${requirePath}`);
        }
        const extracted = extractGemRubyFiles(gemBytes, requirePaths);
        for (const [relativePath, source] of Object.entries(extracted)) {
            files[`${gem.name}/${relativePath}`] = source;
        }
    }

    return {
        stamp: rubyGemsStamp(),
        loadPaths,
        files,
    };
};

const isValidBundle = (value: unknown, expectedStamp: string): value is RubyGemsBundle => {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<RubyGemsBundle>;
    return (
        candidate.stamp === expectedStamp &&
        Array.isArray(candidate.loadPaths) &&
        candidate.loadPaths.length > 0 &&
        !!candidate.files &&
        typeof candidate.files === "object" &&
        Object.keys(candidate.files).length > 0
    );
};

/** `.build_cache/ruby/gems.json` を生成（またはキャッシュ再利用）し、その絶対パスを返す */
export const ensureRubyGemsJson = async (root: string, log: Logger = defaultLogger): Promise<string> => {
    const cacheDir = resolve(root, ".build_cache/ruby");
    const gemsJsonPath = resolve(cacheDir, "gems.json");
    const expectedStamp = rubyGemsStamp();

    const cachedText = await readIfExists(gemsJsonPath);
    if (cachedText) {
        try {
            const parsed: unknown = JSON.parse(cachedText.toString("utf8"));
            if (isValidBundle(parsed, expectedStamp)) {
                log.info("キャッシュを使用: .build_cache/ruby/gems.json");
                return gemsJsonPath;
            }
        } catch {
            // 壊れた JSON は再生成する
        }
    }

    const bundle = await buildGemsBundle(resolve(cacheDir, "gems"), log);
    await mkdir(cacheDir, { recursive: true });
    await writeFile(gemsJsonPath, JSON.stringify(bundle));
    log.info(`生成完了: .build_cache/ruby/gems.json (${Object.keys(bundle.files).length} files)`);
    return gemsJsonPath;
};

export default defineWxtModule({
    name: "Build Ruby Gems",
    setup(wxt) {
        wxt.hook("prepare:publicPaths", (_, paths) => {
            paths.push(RUBY_GEMS_JSON_RELATIVE_DEST);
        });
        wxt.hook("build:publicAssets", async (_, assets) => {
            const absoluteSrc = await ensureRubyGemsJson(wxt.config.root, wxt.logger);
            assets.push({
                absoluteSrc,
                relativeDest: RUBY_GEMS_JSON_RELATIVE_DEST,
            });
        });
    },
});
