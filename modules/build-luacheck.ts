// ================================================================================================
// WXT Module: luacheck (純 Lua) をダウンロード・展開して lua/luacheck.json を生成・同梱する
//
// `.build_cache/lua/` に tarball と生成済み `luacheck.json` をキャッシュする。
// ================================================================================================

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { defineWxtModule } from "wxt/modules";
import {
    LUACHECK_JSON_RELATIVE_DEST,
    LUACHECK_TARBALL_SHA256,
    LUACHECK_TARBALL_URL,
    LUACHECK_VERSION,
    luacheckStamp,
    type LuacheckBundle,
} from "../src/utils/intellisense/adapters/lua/luacheck-meta";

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

const ensureCachedTarball = async (filePath: string, log: Logger): Promise<Uint8Array> => {
    const expected = LUACHECK_TARBALL_SHA256.toLowerCase();
    const cached = await readIfExists(filePath);
    if (cached) {
        const actual = sha256Of(cached);
        if (actual === expected) {
            return cached;
        }
        log.warn(`SHA-256が一致しないため再取得します: ${filePath} (got ${actual})`);
    } else {
        log.info(`ダウンロード: ${LUACHECK_TARBALL_URL}`);
    }

    const response = await fetch(LUACHECK_TARBALL_URL, {
        headers: { "User-Agent": "AXT Alcove (WXT luacheck downloader)" },
    });
    if (!response.ok) {
        throw new Error(`Failed to download ${LUACHECK_TARBALL_URL}: ${response.status} ${response.statusText}`);
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    const actual = sha256Of(bytes);
    if (actual !== expected) {
        throw new Error(`SHA-256 mismatch for ${LUACHECK_TARBALL_URL}: expected ${expected}, got ${actual}`);
    }

    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, bytes);
    return bytes;
};

const hasParentTraversal = (name: string): boolean => name.split("/").includes("..");

const extractLuacheckLuaFiles = (tarGzBytes: Uint8Array): Record<string, string> => {
    const tar = gunzipSync(tarGzBytes);
    const entries = readTarEntries(tar);
    const decoder = new TextDecoder("utf-8");
    const files: Record<string, string> = {};

    for (const entry of entries) {
        if (entry.type !== "0" && entry.type !== "\0") {
            continue;
        }
        const normalized = entry.name.replace(/^\.\//, "");
        const srcMarker = "/src/";
        const srcIndex = normalized.indexOf(srcMarker);
        if (srcIndex === -1 || !normalized.endsWith(".lua")) {
            continue;
        }
        const relativePath = normalized.slice(srcIndex + srcMarker.length);
        if (relativePath === "" || hasParentTraversal(relativePath)) {
            continue;
        }
        files[relativePath] = decoder.decode(entry.data);
    }

    return files;
};

const isValidBundle = (value: unknown, expectedStamp: string): value is LuacheckBundle => {
    if (!value || typeof value !== "object") return false;
    const candidate = value as Partial<LuacheckBundle>;
    return (
        candidate.stamp === expectedStamp &&
        !!candidate.files &&
        typeof candidate.files === "object" &&
        Object.keys(candidate.files).length > 0
    );
};

/** `.build_cache/lua/luacheck.json` を生成（またはキャッシュ再利用）し、その絶対パスを返す */
export const ensureLuacheckJson = async (root: string, log: Logger = defaultLogger): Promise<string> => {
    const cacheDir = resolve(root, ".build_cache/lua");
    const jsonPath = resolve(cacheDir, "luacheck.json");
    const expectedStamp = luacheckStamp();

    const cachedText = await readIfExists(jsonPath);
    if (cachedText) {
        try {
            const parsed: unknown = JSON.parse(cachedText.toString("utf8"));
            if (isValidBundle(parsed, expectedStamp)) {
                log.info("キャッシュを使用: .build_cache/lua/luacheck.json");
                return jsonPath;
            }
        } catch {
            // 壊れた JSON は再生成する
        }
    }

    const tarballBytes = await ensureCachedTarball(resolve(cacheDir, `luacheck-${LUACHECK_VERSION}.tar.gz`), log);
    const files = extractLuacheckLuaFiles(tarballBytes);
    const bundle: LuacheckBundle = {
        stamp: expectedStamp,
        files,
    };
    await mkdir(cacheDir, { recursive: true });
    await writeFile(jsonPath, JSON.stringify(bundle));
    log.info(`生成完了: .build_cache/lua/luacheck.json (${Object.keys(files).length} files)`);
    return jsonPath;
};

export default defineWxtModule({
    name: "Build Luacheck",
    setup(wxt) {
        wxt.hook("prepare:publicPaths", (_, paths) => {
            paths.push(LUACHECK_JSON_RELATIVE_DEST);
        });
        wxt.hook("build:publicAssets", async (_, assets) => {
            const absoluteSrc = await ensureLuacheckJson(wxt.config.root, wxt.logger);
            assets.push({
                absoluteSrc,
                relativeDest: LUACHECK_JSON_RELATIVE_DEST,
            });
        });
    },
});
