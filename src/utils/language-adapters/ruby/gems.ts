// ================================================================================================
// Ruby: 同梱 gem（純 Ruby）と ruby.wasm ランタイムのメタデータ
// ================================================================================================

export const RUBY_WASM_NPM_VERSION = "2.10.1";

export const RUBY_WASM_URL =
    `https://cdn.jsdelivr.net/npm/@ruby/3.4-wasm-wasi@${RUBY_WASM_NPM_VERSION}/dist/ruby+stdlib.wasm` as const;

export const RUBY_WASM_SHA256 = "4b814fc9d13505ea5b4c1f3bd3a7cc7ccca137f551196b9b21f0a7caf9cc5878";

export const RUBY_WASM_RELATIVE_DEST = "wasm/ruby+stdlib.wasm";

export const RUBY_GEMS_JSON_RELATIVE_DEST = "ruby/gems.json";

/** gems.json のレイアウト変更時にインクリメントする（キャッシュ無効化用） */
export const RUBY_GEMS_LAYOUT = 1;

export type RubyGemSpec = {
    name: string;
    version: string;
    /** RubyGems 配布 `.gem` アーカイブの SHA-256（16進） */
    sha256: string;
    /** ユーザー向け機能として同梱する gem か（rgl の内部依存は false） */
    userFacing: boolean;
    /** gemspec の require_paths。省略時は `["lib"]` */
    requirePaths?: readonly string[];
};

/**
 * AtCoder Ruby (CRuby 3.4.5) 環境で利用可能な主要 gem のうち、純 Ruby で動作するもの。
 * rgl のランタイム依存（pairing_heap, stream）も含む。
 */
export const RUBY_GEMS: readonly RubyGemSpec[] = [
    {
        name: "pairing_heap",
        version: "3.1.1",
        sha256: "c71a74ecdf9d6accc7545b38075b2f4e8d98b550aabe0f0758a587ee12e93588",
        userFacing: false,
    },
    {
        name: "stream",
        version: "0.5.6",
        sha256: "2733607ce840d60c72eb181714d45f0a7b077ee62fec0a94510a29c39175610f",
        userFacing: false,
    },
    {
        name: "ac-library-rb",
        version: "1.2.0",
        sha256: "8923d7daffaf92e623a2552e10ca0bb401b51790e078a676602fc7d1fbb3d8b3",
        userFacing: true,
        // ジャッジと同じ `require "ac-library-rb/dsu"` 形式で読み込めるようにする
        requirePaths: ["lib_lock", "lib_helpers"],
    },
    {
        name: "bitarray",
        version: "1.3.1",
        sha256: "6ec714933c4a6100b31dcb49a68135a0409524a1834c9d614b0bd929e3da0743",
        userFacing: true,
    },
    {
        name: "sorted_containers",
        version: "1.1.0",
        sha256: "9928f6fbaf6d3cc1d0f8116df823d2f4e01ea6506839baa7029233c40039141c",
        userFacing: true,
    },
    {
        name: "rgl",
        version: "0.6.6",
        sha256: "2611d75509bcf31be2955c0a14b063c7a198dabba3e95b6a67c8653bd30c5136",
        userFacing: true,
    },
    {
        name: "faster_prime",
        version: "1.0.2",
        sha256: "78da3a4ae5fad9b685daf1dfc6e7f0e6013c33b84cf69a11bb6357de921d3ad6",
        userFacing: true,
    },
];

export const gemDownloadUrl = (gem: RubyGemSpec): string => `https://rubygems.org/gems/${gem.name}-${gem.version}.gem`;

export const gemRequirePaths = (gem: RubyGemSpec): readonly string[] => gem.requirePaths ?? ["lib"];

export const rubyGemsStamp = (): string =>
    `layout${RUBY_GEMS_LAYOUT}:${RUBY_GEMS.map((gem) => `${gem.name}@${gem.version}`).join(",")}`;

export type RubyGemsBundle = {
    stamp: string;
    /** `$LOAD_PATH` に追加するパス（`/gems` からの相対） */
    loadPaths: string[];
    files: Record<string, string>;
};
