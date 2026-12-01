# IntelliSense 基盤 設計書

AyaExpTech Alcove の Monaco Editor 上で、補完・ホバー・シグネチャヘルプ・診断を提供する共通基盤の仕組み・契約と、各言語の IntelliSense Adapter の実装をまとめた保守者向けドキュメントです。

## 1. 全体の仕組み

### リクエストの流れ

`src/entrypoints/monaco/index.html`（`monaco.html`）は拡張機能オリジン上の Unlisted Page であり、Background Script や Offscreen Document を挟まずに Web Worker を直接起動できます。IntelliSense 基盤もこの構成を活かし、Monaco ページから専用の Web Worker を 1 本だけ起動して、コード実行基盤と同梱している既存のランタイム（WASM 等）を再利用します。

```text
[monaco.html (Main Thread)]
  src/entrypoints/monaco/main.ts
    │ createIntelliSenseManager(monaco, editor, { rootFolderPath })
    │ setLanguage(language) / getLanguage() / dispose()
    ▼
  src/utils/intellisense/manager.ts (IntelliSense Manager)
    │ postMessage: init / request <-> ready / response
    ▼
[Web Worker (1 セッション = 1 言語)]
  src/utils/intellisense/worker.ts
    │ 言語に応じた Adapter Module を動的 import()
    ▼
  src/utils/intellisense/adapters/<language>/mod.ts
```

### なぜこの構成なのか

#### 起動コストを抑えつつ Monaco へ接続する

`monaco-languageclient`（`@codingame/monaco-vscode-api`）を導入するとバンドルサイズが大きくなり、スタンドアロンの Monaco 構成にも影響が出ます。競技プログラミングの単一ファイル（数十〜数百行）を扱う前提ではフル LSP 準拠も不要なため、Monaco 標準の Pull 型 Provider API（`registerCompletionItemProvider` / `registerHoverProvider` / `registerSignatureHelpProvider`）と Push 型診断 API（`monaco.editor.setModelMarkers`）へ直接接続しています。

起動時に重いランタイムや解析エンジンを読み込まないよう、Main Thread 側は対象言語・トリガー文字・対応機能フラグだけを抜き出した軽量な [registry.ts](../src/utils/intellisense/registry.ts) を参照します。`createIntelliSenseManager()` は起動時に全対象言語の Provider を 1 回だけ登録し、実際の Worker 起動は `openDocument()` から `setLanguage()` が呼ばれたタイミングまで遅らせます。

#### 言語切替時のメモリ解放

WASM ランタイムは JS 側からリニアメモリを縮小・解放できません。複数の言語ランタイムを同じページに常駐させるとメモリを圧迫し続けるため、**同時常駐は最大 1 Worker（1 セッション = 1 言語）** に制限しています。

別の言語へ切り替えたときは旧 Worker を即座に `terminate()` し、現在モデルに付いている `"alcove-intellisense"` オーナーの診断マーカーを消去します。一方で、同じ言語のまま別ファイルへ切り替えたときは Worker を再利用し、保留中の古い要求を破棄したうえで新しいモデルに対して `analyze` を実行します。

#### シングルスレッド Worker の詰まりを防ぐ

Worker はシングルスレッドで動くため、高速なタイプ中に編集ごとの診断や複数の補完要求が重なると応答が詰まります。これを防ぐため、Manager 側で次の制御を行っています。

- Worker へ同時に投げるリクエストは **1-in-flight（最大 1 件）** に絞り、待機中は対話的な Pull 要求を `analyze` より優先します（`complete` > `signatureHelp` > `hover` > `analyze`）。
- 編集イベント（`onDidChangeModelContent`）による `analyze` は 350 ms（`analyzeDebounceMs`）デバウンスし、`analyze` 実行中に次の編集が起きた場合は最新スナップショット（`model` + `versionId` + `code`）1 件だけを保持して完了後に 1 回だけ再送します。
- Pull 要求の待機中に Monaco の `token.isCancellationRequested` が `true` になったら Worker へ送らず空結果（`[]` / `null`）を返し、結果が返ったあともモデル・言語・`versionId` が変わっていれば反映を破棄します。
- 初期化失敗時やタイムアウト時（Pull 2,500 ms / `analyze` 5,000 ms）は UI 通知を出さず空結果を返して通常エディタとして動き続けます。単発のタイムアウトでは Worker を終了せず、3 回連続（`maxConsecutiveTimeouts`）でタイムアウトしたときだけハングとみなして `terminate()` し、そのセッションをサイレント無効化します。

#### エンジンごとの差異をプロトコル境界で吸収する

解析エンジンによって 0-based / 1-based や Unicode コードポイント列 / UTF-16 列など、扱う座標系が異なります。差異を Manager や Monaco 側へ漏らさないよう、プロトコルおよび Adapter 境界は **Monaco 準拠の 1-based 行 / 1-based UTF-16 列**（`TextRange.end` は exclusive）に統一し、変換処理は各 Adapter 内部に閉じています。

また、ドキュメント同期は差分パッチを持たず毎回 `req.code` 全文を渡すステートレス契約です。同じコードに対する再パースを避けたい場合は、各 Adapter の `Ctx` 内にキャッシュ（`{ lastCode, lastParsed }` 等）を保持します。

---

## 2. コンポーネント構成と契約

### ディレクトリと責務

```text
src/utils/intellisense/
  ├── protocol.ts                    ... 共通データ型・Worker RPC 型・Adapter 用 *Satisfies 型
  ├── registry.ts                    ... 対象言語・トリガー文字・対応機能フラグの軽量メタ定義
  ├── manager.ts                     ... IntelliSense Manager (Main Thread)
  ├── manager.test.ts                ... Manager 単体テスト
  ├── worker.ts                      ... IntelliSense Worker (Adapter の動的 import と RPC ディスパッチ)
  └── adapters/<language>/
      ├── mod.ts                     ... 言語ごとの IntelliSense Adapter
      └── mod.test.ts                ... Adapter 単体テスト
```

### トリガー文字と Provider 登録

[registry.ts](../src/utils/intellisense/registry.ts) には対象言語ごとに `completionTriggerCharacters`、`signatureHelpTriggerCharacters`、`capabilities`（`analyze` / `complete` / `hover` / `signatureHelp` の有効フラグ）を定義します。Monaco の仕様上、トリガー文字は 1 文字単位で登録するため、2 文字以上の演算子で補完を発火させたい場合は末尾 1 文字を登録し、Adapter 側で直前文字を判定して反応を制御します。

### Manager と Worker の境界

`createIntelliSenseManager(monacoApi, editor, options)`（[manager.ts](../src/utils/intellisense/manager.ts)）は、Node / Vitest 環境で DOM ポリフィルなしに単体テストできるよう `monaco-editor` を `import type` のみに留め、実行時の `monaco` インスタンスを第 1 引数で受け取ります。

[src/entrypoints/monaco/main.ts](../src/entrypoints/monaco/main.ts) との統合ポイントは次の 2 箇所です。

1. `monaco.editor.create(...)` の直後に 1 回だけ `rootFolderPath`（`new URL("/", window.location.href).href.replace(/\/+$/, "")`）を渡して `createIntelliSenseManager()` を呼び出す。
2. `openDocument()` 内でモデルの切替が完了した直後に `intellisense.setLanguage(language)` を呼び出す。`openDocument()` 中はプログラム側から `next.setValue()` や `editor.setModel()` が走るため、Manager は `setLanguage()` 時に保留中のデバウンスタイマーをクリアして新モデルに対する診断を 1 回だけ明示実行する。

Main Thread と Worker（[worker.ts](../src/utils/intellisense/worker.ts)）の間では次のメッセージをやり取りします。

- Main → Worker: `init`（`language`, `rootFolderPath`）、`request`（`reqId`, `method`, `payload`）
- Worker → Main: `ready`（`status: "ok" | "error"`, `message?`）、`response`（`reqId`, `status: "ok" | "error"`, `result? | message?`）

`worker.ts` は `init` を受けると該当言語の Adapter Module を動的 `import()` で読み込み、`adapter.init({ rootFolderPath })` で得た `ctx` を保持して `analyze` / `complete` / `hover` / `signatureHelp` をディスパッチします。未実装のメソッドが呼ばれた場合は型に応じた空値（`[]` または `null`）を返します。また、Adapter が `CompletionItem.replaceRange` を省略した場合は、Manager 側が `model.getWordUntilPosition(position)` の範囲を自動で補います。

<details>
<summary>型定義リファレンス（registry.ts / manager.ts / protocol.ts）</summary>

#### `src/utils/intellisense/registry.ts`

```ts
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export type IntelliSenseCapabilities = {
    analyze: boolean;
    complete: boolean;
    hover: boolean;
    signatureHelp: boolean;
};

export type IntelliSenseLanguageConfig = {
    language: IntelliSenseLanguage;
    completionTriggerCharacters: readonly string[];
    signatureHelpTriggerCharacters: readonly string[];
    capabilities: IntelliSenseCapabilities;
};
```

対象言語の一覧（`intelliSenseLanguages`）、各言語の設定（`intelliSenseRegistry`）、判定ヘルパー `isIntelliSenseLanguage(language: SupportedLanguages): language is IntelliSenseLanguage` を同ファイルで提供しています。

#### `src/utils/intellisense/manager.ts`

```ts
export type IntelliSenseManagerOptions = {
    rootFolderPath: string;
    /** テスト用 Worker ファクトリ（省略時は標準の Web Worker を生成する） */
    createWorker?: () => Worker;
    analyzeDebounceMs?: number; // 既定: 350
    pullTimeoutMs?: number; // 既定: 2500
    analyzeTimeoutMs?: number; // 既定: 5000
    maxConsecutiveTimeouts?: number; // 既定: 3
};

export type IntelliSenseManager = {
    setLanguage(language: SupportedLanguages): void;
    getLanguage(): SupportedLanguages;
    dispose(): void;
};

export function createIntelliSenseManager(
    monacoApi: typeof Monaco,
    editor: Monaco.editor.IStandaloneCodeEditor,
    options: IntelliSenseManagerOptions,
): IntelliSenseManager;
```

#### `src/utils/intellisense/protocol.ts`

```ts
/** 1-based lineNumber / 1-based UTF-16 column */
export type TextPosition = {
    lineNumber: number;
    column: number;
};

/** 1-based lineNumber / 1-based UTF-16 column（end は exclusive） */
export type TextRange = {
    start: TextPosition;
    end: TextPosition;
};

export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

export type Diagnostic = {
    severity: DiagnosticSeverity;
    message: string;
    range: TextRange;
    source?: string;
    code?: string;
};

export type CompletionItemKind =
    | "function"
    | "method"
    | "variable"
    | "field"
    | "class"
    | "module"
    | "keyword"
    | "constant"
    | "property"
    | "snippet"
    | "text";

export type CompletionItem = {
    label: string;
    kind: CompletionItemKind;
    insertText?: string;
    insertTextAsSnippet?: boolean;
    detail?: string;
    documentation?: string;
    sortText?: string;
    /** 省略時は Manager 側が model.getWordUntilPosition(position) で補完する */
    replaceRange?: TextRange;
};

export type HoverInfo = {
    contents: string; // Markdown
    range?: TextRange;
};

export type SignatureHelpInfo = {
    signatures: Array<{
        label: string;
        documentation?: string;
        parameters: Array<{
            label: string; // label 内の部分文字列を指定すると Monaco が該当引数を強調表示
            documentation?: string;
        }>;
    }>;
    activeSignature: number;
    activeParameter: number;
};

export type IntelliSenseMethodMap = {
    analyze: {
        req: { code: string };
        res: Diagnostic[];
    };
    complete: {
        req: { code: string; position: TextPosition; triggerCharacter?: string };
        res: CompletionItem[];
    };
    hover: {
        req: { code: string; position: TextPosition };
        res: HoverInfo | null;
    };
    signatureHelp: {
        req: { code: string; position: TextPosition; triggerCharacter?: string };
        res: SignatureHelpInfo | null;
    };
};

export type IntelliSenseMethod = keyof IntelliSenseMethodMap;
```

Adapter Module 契約は [`src/utils/code-executor/protocol.ts`](../src/utils/code-executor/protocol.ts) と対称な `*Satisfies` 型で定義しています。

```ts
export type IntelliSenseAdapterInitSatisfies<Ctx> = (options: {
    rootFolderPath: string;
}) => Promise<{ status: "ok"; ctx: Ctx } | { status: "error"; message: string }>;

export type IntelliSenseAdapterAnalyzeSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["analyze"]["req"],
) => Promise<IntelliSenseMethodMap["analyze"]["res"]>;

export type IntelliSenseAdapterCompleteSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["complete"]["req"],
) => Promise<IntelliSenseMethodMap["complete"]["res"]>;

export type IntelliSenseAdapterHoverSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["hover"]["req"],
) => Promise<IntelliSenseMethodMap["hover"]["res"]>;

export type IntelliSenseAdapterSignatureHelpSatisfies<Ctx> = (
    ctx: Ctx,
    req: IntelliSenseMethodMap["signatureHelp"]["req"],
) => Promise<IntelliSenseMethodMap["signatureHelp"]["res"]>;

export type IntelliSenseAdapterModule<Ctx = unknown> = {
    init: IntelliSenseAdapterInitSatisfies<Ctx>;
    analyze?: IntelliSenseAdapterAnalyzeSatisfies<Ctx>;
    complete?: IntelliSenseAdapterCompleteSatisfies<Ctx>;
    hover?: IntelliSenseAdapterHoverSatisfies<Ctx>;
    signatureHelp?: IntelliSenseAdapterSignatureHelpSatisfies<Ctx>;
};
```

</details>

---

## 3. 言語別 Adapter の実装

ここまでが言語に依存しない共通基盤と契約です。ここからは、この契約に沿って各言語の IntelliSense Adapter が実際にどのように実装されているかを説明します。

### 対応言語の一覧

| 言語   | 診断（`analyze`）                                             | 補完・ホバー・シグネチャヘルプ                                                                | 補完トリガー | シグネチャトリガー |
| :----- | :------------------------------------------------------------ | :-------------------------------------------------------------------------------------------- | :----------- | :----------------- |
| Lua    | `lua.wasm --compile`（構文エラー）＋ `luacheck`（静的リント） | Lua 5.4.7 標準ライブラリ静的定義 ＋ 耐障害字句スキャナによるローカルシンボル・簡易型推論      | `[".", ":"]` | `["(", ","]`       |
| Python | Pyodide (`314.0.8`) 上の `ast.parse`                          | Pyodide 上の `jedi` (`0.19.2`) / `parso` (`0.8.6`)（標準ライブラリ ＋ 同梱パッケージ型推論）  | `["."]`      | `["(", ","]`       |
| Ruby   | `ruby+stdlib.wasm` 内蔵 `Prism`（エラー・警告）               | `Prism` AST によるシンボル・簡易型推論 ＋ 標準ライブラリ静的定義 ＋ 同梱 `gems.json` 自動抽出 | `[".", ":"]` | `["(", ","]`       |

### Lua

実装は [src/utils/intellisense/adapters/lua/mod.ts](../src/utils/intellisense/adapters/lua/mod.ts) にあります。

- **ランタイムとアセット**: 実行基盤と共通の `/wasm/lua.wasm` を使います。[modules/build-luacheck.ts](../modules/build-luacheck.ts) がビルド時に `luacheck` `v1.2.0` を取得・SHA-256 検証（定数は [luacheck-meta.ts](../src/utils/intellisense/adapters/lua/luacheck-meta.ts)）し、`src/**/*.lua`（57 ファイル）を `/lua/luacheck.json`（`.build_cache/lua/luacheck.json` にキャッシュ）として同梱します。`luacheck.json` の読み込みに失敗した場合も `--compile` 診断のみで動作を続けます。
- **診断**: まず `lua.wasm --compile /main.lua` で構文検査を行い、構文エラー時は 1 件の `error`（`source: "lua"`）を返します。構文が正常なときだけ `luacheck.check_strings({ src }, { std = "lua54", ignore = { "6" } })` を実行して `6xx` 系の空白警告を抑止し、`W111`（`setting non-standard global variable`）は競技プログラミングのグローバル代入を妨げないよう `hint`、その他の警告（`W113` 未定義グローバル、`W211` 未使用ローカル等）は `warning` として返します。luacheck が出す 1-based Unicode コードポイント列（`end_column` は inclusive）は 1-based UTF-16 列（exclusive）へ変換します。
- **補完・ホバー・シグネチャヘルプ**: [stdlib.ts](../src/utils/intellisense/adapters/lua/stdlib.ts) の Lua 5.4.7 標準ライブラリ定義と、[symbols.ts](../src/utils/intellisense/adapters/lua/symbols.ts) の耐障害字句スキャナを組み合わせています。コメント・文字列内の抑止、`local`（`<const>` / `<close>` 含む）・`function`・`for` ループ変数のスコープ抽出、標準モジュールエイリアス（`local m = math`）や簡易型（`string` / `file` / `table` フィールド）の推定を行います。

### Python

実装は [src/utils/intellisense/adapters/python/mod.ts](../src/utils/intellisense/adapters/python/mod.ts) にあります。

- **ランタイムとアセット**: [modules/download-public-assets.ts](../modules/download-public-assets.ts) 経由で `parso-0.8.6-py2.py3-none-any.whl` と `jedi-0.19.2-py2.py3-none-any.whl` を同梱します。`init()` で Pyodide (`314.0.8`) を起動し、`parso` / `jedi` と純 Python 同梱パッケージ（`ac_library_python`, `sortedcontainers`, `more_itertools`）を `site-packages` へ展開します。`numpy`（約 2.96 MB）は起動を重くしないため `init()` では読まず、コード中に `/\bnumpy\b/` が現れた初回のみ [`loadAllowlistedPackages`](../src/utils/language-adapters/python/packages.ts) で遅延ロードします。
- **診断**: `ast.parse(code, filename="/main.py")` で `SyntaxError` を検出し、`lineno` / `offset` / `end_lineno` / `end_offset` を 1-based UTF-16 範囲へ変換して `error`（`source: "python"`）を返します。
- **補完・ホバー・シグネチャヘルプ**: `jedi.Script` を利用し、1-based UTF-16 列と 0-based Unicode コードポイント列を相互変換します。`complete` はコメント内を抑止し、全候補に対する重い `docstring()` 呼び出しを省き、`__` プレフィックス時以外のダンダー属性を除外して最大 200 件まで返します。`hover` は `jedi.Script.help()` の定義側位置ではなく TS 側で算出したユーザーコード側の識別子範囲を `range` として返し、`signatureHelp` は `jedi.Script.get_signatures()` の `index` と `params` を変換します。

### Ruby

実装は [src/utils/intellisense/adapters/ruby/mod.ts](../src/utils/intellisense/adapters/ruby/mod.ts) にあります。

- **ランタイムとアセット**: 同梱の `/wasm/ruby+stdlib.wasm`（CRuby 3.4.1）内蔵 `Prism` を使用します（`rbs` 未同梱のため `TypeProf` は使いません）。ユーザーコードと `/ruby/gems.json` は `vm.eval` へ文字列補間せず、WASI `PreopenDirectory` の仮想ファイル（`/input.rb`, `/gems.json`）経由で渡します。`init()` 時に `/ruby/gems.json` を `Prism::Visitor` で走査し、同梱 gem（`ac-library-rb`, `sorted_containers`, `bitarray`, `rgl`, `faster_prime`）のクラス・モジュール・`include` 継承・`#initialize` 由来の `.new(...)`・クラス/インスタンスメソッドを自動抽出します。
- **診断**: `Prism.parse(File.read("/input.rb"))` の `errors`（`error`）と `warnings`（`warning`）を 0-based Unicode コードポイント列から 1-based UTF-16 範囲へ変換して返します（`source: "prism"`）。
- **補完・ホバー・シグネチャヘルプ**: [stdlib.ts](../src/utils/intellisense/adapters/ruby/stdlib.ts) の Ruby 3.4 標準ライブラリ定義と `Prism` AST 抽出・抽出済み gem 情報を組み合わせています。`gets.chomp.to_i`、`gets.split.map(&:to_i).`、`(1..n).`、`DSU.new(5).`、ブロック付き呼び出し `arr.map { ... }.` などの返り値型は `extractDotReceiver` / `resolveDotMembers` で解決し、`complete` / `hover` / `signatureHelp` で共有します。また、`Namespace::` の名前空間補完と `&:method`（`Symbol#to_proc`）補完に対応しており、`&:method` では直前メソッドから要素型（`split`/`chars`/`readlines` 等 → `String`、`bytes`/`digits`/`(1..n)` 等 → `Integer`）を推定できる場合にそのクラスのメソッドを最優先で並べます（単独の `:symbol` リテラルには反応しません）。

---

## 4. 新しい言語を追加する手順と開発上の制約

### 新しい言語の Adapter を追加する手順

1. `src/utils/intellisense/adapters/<language>/mod.ts` を作成し、`export type Ctx`、`export const init: IntelliSenseAdapterInitSatisfies<Ctx>`、および必要な `analyze` / `complete` / `hover` / `signatureHelp` をエクスポートする。
2. [src/utils/intellisense/registry.ts](../src/utils/intellisense/registry.ts) の `intelliSenseLanguages` と `intelliSenseRegistry` にトリガー文字と `capabilities` を追加する。
3. [src/utils/intellisense/worker.ts](../src/utils/intellisense/worker.ts) の `loadAdapter()` に動的 `import("./adapters/<language>/mod")` の分岐を追加する。
4. 外部アセットや同梱ファイルが必要なら `modules/` と [wxt.config.ts](../wxt.config.ts) の `web_accessible_resources` の両方を更新する。
5. `src/utils/intellisense/adapters/<language>/mod.test.ts` と [manager.test.ts](../src/utils/intellisense/manager.test.ts) にテストを追加し、`vp test`、`vp check`、`vp run typecheck:tsc`、`vp run build:chrome`、`vp run build:firefox` がすべて通ることを確認する。
6. [README.md](../README.md) の「Supported Programming Languages」表にある `IntelliSense` 列を更新する。

### ビルド・開発環境・テスト上の注意点

- Firefox AMO には **パッケージ総容量 200 MB 未満** と **同梱テキストファイル 1 本あたり 5 MB 未満** の制限があります。`worker.ts` 内で各言語アダプタを動的 `import()` しているのは、言語ごとの静的メタデータや依存コードを別チャンクへ分割するためです。
- 開発サーバー（Vite dev）では、[plugins/sameOriginDevWorkersPlugin.ts](../plugins/sameOriginDevWorkersPlugin.ts) の `bootstrapName()` が `intellisense/worker.ts` を `alcove-intellisense.worker.js` としてマップし、拡張機能オリジン上のブートストラップ経由で起動できるようにしています。
- テストファイルは `vite.config.ts` のリントルールにより `vitest` ではなく `"vite-plus/test"` から import します。
- Vitest 単体実行時は WXT の `@/` パスエイリアス解決を通らないため、`adapters/<language>/mod.ts` から `src/utils/language-adapters/` などの共有定数・関数を値 import する際は相対パスを使います（`import type` のみ `@/` を使用可）。
- テストは [manager.test.ts](../src/utils/intellisense/manager.test.ts)（モック `monaco` / `editor` / `Worker` によるライフサイクル・キュー・キャンセル・stale 破棄・タイムアウト保護の検証）と `src/utils/intellisense/adapters/<language>/mod.test.ts`（各実ランタイムによる診断・補完・ホバー・シグネチャヘルプ・マルチバイト UTF-16 座標変換の検証）に分かれています。
