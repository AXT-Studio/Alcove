// ================================================================================================
// Lua: luacheck (純 Lua 静的チェッカー) バンドルのメタデータ
// ================================================================================================

export const LUACHECK_VERSION = "1.2.0";

export const LUACHECK_TARBALL_URL = `https://github.com/lunarmodules/luacheck/archive/refs/tags/v${LUACHECK_VERSION}.tar.gz`;

export const LUACHECK_TARBALL_SHA256 = "8efe62a7da4fdb32c0c22ec1f7c9306cbc397d7d40493c29988221a059636e25";

export const LUACHECK_JSON_RELATIVE_DEST = "lua/luacheck.json";

/** luacheck.json のレイアウト変更時にインクリメントする（キャッシュ無効化用） */
export const LUACHECK_BUNDLE_LAYOUT = 1;

export const luacheckStamp = (): string => `layout${LUACHECK_BUNDLE_LAYOUT}:luacheck@${LUACHECK_VERSION}`;

export type LuacheckBundle = {
    stamp: string;
    files: Record<string, string>;
};
