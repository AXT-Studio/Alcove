# IntelliSense 基盤 設計書（Lua / Python / Ruby）

本書は、AyaExpTech Alcove の Monaco Editor 上で **Lua / Python / Ruby** の IntelliSense（補完・ホバー・シグネチャヘルプ・診断）を提供するための設計書です。

> [!NOTE]
> TypeScript / JavaScript は Monaco 標準の `tsWorker` を継続利用し、Brainfuck / Plaintext は対象外とします。

---

## 1. 概要・設計方針

### 1.1 対象言語と導入優先順

段階的に検証しながら導入するため、以下の順序で実装します。

1. **Phase 1: Lua（L1 方針）** — 静的 Lua 5.4 標準ライブラリ定義 ＋ `lua.wasm --compile` 構文診断 ＋ `luacheck`（`--std lua54`）静的リント ＋ ファイル内シンボル抽出
2. **Phase 2: Python（P1 方針）** — 既存同梱 Pyodide (`314.0.8`) ＋ 公式ロック収録済み `jedi` (`0.19.2`) / `parso` (`0.8.6`) による型推論補完・ホバー・シグネチャヘルプ・構文診断
3. **Phase 3: Ruby（R1 方針）** — 既存同梱 `ruby+stdlib.wasm` 内蔵の `Prism` によるエラー耐性構文診断・AST シンボル抽出 ＋ 静的標準クラス・同梱 gem 定義による補完・ホバー

### 1.2 設計原則

- **個人開発で維持できる複雑度と工数に収める**
    - 競技プログラミングの単一ファイル（数十〜数百行）を前提とし、マルチファイルプロジェクト解析やフル LSP 準拠は追い求めません。
    - 初期フェーズでは既存同梱ランタイム（`lua.wasm` / Pyodide / `ruby+stdlib.wasm`）を再利用し、カスタム WASM ビルドの自前 CI 保守を増やしません。
- **Monaco 標準 API に直接接続する**
    - `monaco-languageclient`（`@codingame/monaco-vscode-api`）はバンドル増大（数 MB〜10 MB 規模）とスタンドアロン Monaco 構成との相性リスクが大きいため採用しません。
    - Monaco 標準の Pull 型 Provider API（`registerCompletionItemProvider` / `registerHoverProvider` / `registerSignatureHelpProvider`）および Push 型 API（`monaco.editor.setModelMarkers`）へ直接接続します。
- **Code Executor / Language Adapter と対称な 2 層分離**
    - 通信・ライフサイクル・Monaco 連携を担う **IntelliSense Manager** と、言語ごとの純粋な解析処理を担う **IntelliSense Adapter Module** に分離します。
- **サイレント初期化・無害フォールバック**
    - Worker の初期化中や、初期化失敗・タイムアウト・クラッシュ時にも UI 通知は出さず、空の結果を返して通常エディタとして動作し続けます。編集とテスト実行を絶対に阻害しません。
- **言語切替時は旧 Worker を即時 `terminate()` する**
    - WASM ランタイムは JS 側からリニアメモリを縮小・解放できないため、同時常駐は最大 1 Worker とし、別言語（非アダプタ言語を含む）へ切り替えた時点で旧 Worker を即 `terminate()` します。

---

## 2. 全体アーキテクチャ・ディレクトリ構成

### 2.1 コンテキスト配置

`src/entrypoints/monaco/index.html`（`monaco.html`）は拡張機能オリジン上の Unlisted Page であり、すでに `tsWorker` や `editorWorker` を直接生成しています。そのため、Code Executor のような Background Script / Offscreen Document 経由の中継は不要で、**Monaco ページから直接 IntelliSense Worker を 1 本生成**します。

```text
[monaco.html (Main Thread)]
  src/entrypoints/monaco/main.ts
    │ createIntelliSenseManager(editor, { rootFolderPath })
    │ setLanguage(language) / getLanguage() / dispose()
    ▼
  src/utils/intellisense/manager.ts  (IntelliSense Manager)
    │ - Pull 型 Provider の登録（起動時 1 回）
    │ - onDidChangeModelContent 購読 + 診断用 setModelMarkers
    │ - Worker の起動 / 即時 terminate / 優先度付き 1-in-flight キュー
    │   (postMessage: init / request <-> ready / response)
    ▼
[Web Worker (1 セッション = 1 言語)]
  src/utils/intellisense/worker.ts
    │ 動的 import() で該当言語の Adapter Module を読み込み
    ▼
  src/utils/intellisense/adapters/<language>/mod.ts  (IntelliSense Adapter Module)
    - init(options) -> Ctx
    - analyze / complete / hover / signatureHelp
```

### 2.2 ディレクトリ構成

```text
src/utils/intellisense/
  ├── protocol.ts              ... 共通データ型・Worker RPC 型・Adapter 用 *Satisfies 型
  ├── registry.ts              ... 対象言語・トリガー文字・対応機能フラグの軽量メタ定義
  ├── manager.ts               ... IntelliSense Manager (Main Thread)
  ├── worker.ts                ... IntelliSense Worker (Adapter の動的 import と RPC ディスパッチ)
  └── adapters/
      ├── lua/
      │   └── mod.ts           ... Lua Adapter
      ├── python/
      │   └── mod.ts           ... Python Adapter
      └── ruby/
          └── mod.ts           ... Ruby Adapter
```

> [!NOTE]
> `registry.ts` を Adapter 本体から分離するのは、`manager.ts`（Main Thread バンドル）が Adapter 本体の重い実装や Worker 依存を誤って静的 `import` しないようにするためです。

### 2.3 `src/entrypoints/monaco/main.ts` との統合ポイント

1. **起動時（`monaco.editor.create(...)` の直後、1 回だけ）**
    - `rootFolderPath` を `new URL("/", window.location.href).href.replace(/\/+$/, "")` で算出し、`createIntelliSenseManager(editor, { rootFolderPath })` を呼び出します。
    - この時点では Monaco への Provider / リスナー登録のみを行い、Worker は起動しません。
2. **ドキュメント切替時（`openDocument()` 内の `editor.setModel(next)` の直後）**
    - `intellisense.setLanguage(language)` を呼び出します。
    - `openDocument()` では `applying = true` の間に `next.setValue(value)` や `editor.setModel(next)` が呼ばれるため、Manager 側は `setLanguage()` 呼び出し時にデバウンス中タイマーをクリアし、新モデルに対する診断を 1 回だけ明示的にスケジュールします。

---

## 3. コンポーネント仕様

### 3.1 Registry (`src/utils/intellisense/registry.ts`)

起動時に Main Thread から同期参照する軽量定義を置きます。

```ts
import type { SupportedLanguages } from "@/utils/language-adapters/protocol";

export const intelliSenseLanguages = ["lua", "python", "ruby"] as const;

export type IntelliSenseLanguage = (typeof intelliSenseLanguages)[number];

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

言語ごとの初期設定は以下の通りです（Monaco の仕様上、トリガー文字は 1 文字単位。Ruby の `::` は `":"` で受けて Adapter 側で直前 2 文字を判定します）。

| 言語     | `completionTriggerCharacters` | `signatureHelpTriggerCharacters` | 備考                                               |
| :------- | :---------------------------- | :------------------------------- | :------------------------------------------------- |
| `lua`    | `[".", ":"]`                  | `["(", ","]`                     | メソッド呼び出し `:` に対応                        |
| `python` | `["."]`                       | `["(", ","]`                     | 属性・モジュール補完に対応                         |
| `ruby`   | `[".", ":"]`                  | `["(", ","]`                     | `.` と `::` に対応（`signatureHelp` は段階対応可） |

`isIntelliSenseLanguage(language: SupportedLanguages): language is IntelliSenseLanguage` ヘルパーも同ファイルで提供します。

---

### 3.2 IntelliSense Manager (`src/utils/intellisense/manager.ts`)

#### 公開 API

```ts
export type IntelliSenseManagerOptions = {
    rootFolderPath: string;
};

export type IntelliSenseManager = {
    setLanguage(language: SupportedLanguages): void;
    getLanguage(): SupportedLanguages;
    dispose(): void;
};

export function createIntelliSenseManager(
    editor: monaco.editor.IStandaloneCodeEditor,
    options: IntelliSenseManagerOptions,
): IntelliSenseManager;
```

- **初期状態**: `currentLanguage = "plaintext"`、`worker = null`。
- **`createIntelliSenseManager()` が行うこと**:
    1. `intelliSenseLanguages` の全言語について、`monaco.languages` へ Pull 型 Provider（`registerCompletionItemProvider` / `registerHoverProvider` / `registerSignatureHelpProvider`）を **起動時 1 回だけ** 登録する（`capabilities` が `true` の機能のみ）。
    2. Push 型診断用に `editor.onDidChangeModelContent(...)` リスナーを登録する。
    3. 作成したすべての `monaco.IDisposable` を配列に保持する。

#### `setLanguage(language)` の状態遷移

`setLanguage(language)` は現在の `currentLanguage` と渡された `language`、および開いているモデルに応じて以下の 3 通りに振る舞います。

1. **言語が変化し、新言語が非アダプタ言語（TS / JS / Plaintext / Brainfuck）の場合**
    - 旧 Worker が存在すれば即 `worker.terminate()` し、`worker = null` にする。
    - 保留中のデバウンスタイマー・待機キュー・in-flight 要求をすべて破棄する。
    - 既存モデルに `"alcove-intellisense"` オーナーのマーカーが残っていれば空配列で消去する。
    - `currentLanguage = language` に更新する。
2. **言語が変化し、新言語がアダプタ言語（`lua` / `python` / `ruby`）の場合**
    - 旧 Worker が存在すれば即 `worker.terminate()` し、保留中のタイマー・待機キュー・in-flight 要求を破棄する。
    - 既存モデルの `"alcove-intellisense"` マーカーを消去する。
    - `currentLanguage = language` に更新する。
    - 新しい `Worker(new URL("./worker.ts", import.meta.url), { type: "module" })` を生成し、`{ kind: "init", language, rootFolderPath }` を送信する（サイレント待機）。
    - `{ kind: "ready", status: "ok" }` を受信したら、その時点でエディタにアタッチされているモデルが引き続き `language` であれば初回 `analyze` を実行する。
    - `ready` で `status: "error"`、または Worker 起動エラーが起きた場合は Worker を `terminate()` して `sessionFailed = true` とし、同セッション中は空結果のみ返す。
3. **同じアダプタ言語のまま別ファイル（別モデル）へ切り替えた場合**
    - Worker は `terminate()` せず再利用する。
    - 進行中のデバウンスタイマーと古いモデル向けの未送信 `analyze` を破棄する。
    - 新モデルの `"alcove-intellisense"` マーカーを一旦クリアし、新しいモデルに対して `analyze` を 1 回スケジュール／実行する（Worker が `ready` 済みなら即時、`init` 中なら `ready` 後に実行）。

#### `dispose()`

- Worker が起動していれば即 `terminate()` する。
- 登録済みの全 `IDisposable`（各 Provider・`onDidChangeModelContent`）、デバウンスタイマー、待機中の Promise（空結果または `null` で解決）を解放する。

#### 競合制御・キューイング・安全装置

Worker はシングルスレッドで動作するため、Manager 側で以下の制御を行います。

1. **1-in-flight 制御と優先度キュー**
    - Worker へ同時に投げる `request` は最大 1 件に制限します。
    - 待機中のリクエストがある場合は **Pull 系を `analyze` より優先** して実行します（優先順: `complete` > `signatureHelp` > `hover` > `analyze`）。
2. **`analyze` のデバウンスと最新上書き**
    - `editor.onDidChangeModelContent` 発火時は **350 ms** のデバウンス後に `analyze` をキューへ積みます。
    - `analyze` 実行中に新たな編集が発生した場合は、複数件をキューに積まず「最新のスナップショット（`modelUri` + `versionId` + `code`）1 件のみ」保持し、完了後に 1 回だけ再送します。
3. **キャンセルと stale ガード**
    - Pull 系リクエストがキュー待機中に Monaco の `token.isCancellationRequested` が `true` になった場合、Worker へ送信せず即座に空結果（`[]` / `null`）で解決して間引きます。
    - `analyze` 結果が返却された時点で、現在アタッチされているモデルの URI・言語・`getVersionId()`（または `code`）がリクエスト時と異なっていれば、マーカー反映を破棄します。
    - Pull 系結果が返却された時点で `token.isCancellationRequested` または言語・モデル不一致があれば結果を破棄します。
4. **タイムアウトと連続障害による保護**
    - `complete` / `hover` / `signatureHelp` は **2,500 ms**、`analyze` は **5,000 ms** をタイムアウト目安とします。
    - タイムアウト時は空結果（`[]` / `null`）を返して UI をブロックしません。
    - 単発のタイムアウト（例: Pyodide で初回 `import numpy` 解析に時間を要したケース）で即 `terminate()` はせず、**連続 3 回タイムアウト** した場合のみ Worker ハングとみなして `terminate()` します（以降はその言語セッションをサイレント無効化、または次回の言語再選択時に復帰）。
5. **診断マーカーのオーナー分離**
    - `monaco.editor.setModelMarkers(model, "alcove-intellisense", markers)` を固定オーナー名で呼び、Monaco 標準の他言語診断と干渉しないようにします。

---

### 3.3 Worker 通信プロトコル (`src/utils/intellisense/protocol.ts` / `worker.ts`)

#### 座標系規約

各エンジン（Jedi の 0-based column、Prism の 0-based 位置、Lua の 1-based 等）の差異を上位層へ漏らさないため、**プロトコルおよび Adapter 境界はすべて Monaco 準拠の 1-based line / 1-based UTF-16 column に統一**します。変換責務は各 Adapter 内部に閉じ込めます。

#### 共通データ型・メッセージ型

```ts
import type { IntelliSenseLanguage } from "./registry";

// すべて 1-based, UTF-16 コード単位
export type TextPosition = {
    lineNumber: number;
    column: number;
};

export type TextRange = {
    start: TextPosition;
    end: TextPosition;
};

export type DiagnosticSeverity = "error" | "warning" | "info" | "hint";

export type Diagnostic = {
    severity: DiagnosticSeverity;
    message: string;
    range: TextRange;
    source?: string; // 例: "python", "lua", "luacheck", "prism"
    code?: string; // 例: "W111"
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
    insertText?: string; // 省略時は label を使用
    insertTextAsSnippet?: boolean; // $1 等を使う場合のみ true
    detail?: string; // 候補右側の短い型・シグネチャ表示
    documentation?: string; // Markdown（詳細パネル用）
    sortText?: string; // 並び順制御
    replaceRange?: TextRange; // 省略時は Manager 側で model.getWordUntilPosition(position) を補完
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

// RPC メソッド定義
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

// Main -> Worker
export type IntelliSenseInitMessage = {
    kind: "init";
    language: IntelliSenseLanguage;
    rootFolderPath: string;
};

export type IntelliSenseRequestMessage<M extends IntelliSenseMethod = IntelliSenseMethod> = {
    kind: "request";
    reqId: number;
    method: M;
    payload: IntelliSenseMethodMap[M]["req"];
};

export type IntelliSenseWorkerInboundMessage = IntelliSenseInitMessage | IntelliSenseRequestMessage;

// Worker -> Main
export type IntelliSenseReadyMessage =
    | { kind: "ready"; status: "ok" }
    | { kind: "ready"; status: "error"; message: string };

export type IntelliSenseResponseMessage<M extends IntelliSenseMethod = IntelliSenseMethod> =
    | {
          kind: "response";
          reqId: number;
          status: "ok";
          result: IntelliSenseMethodMap[M]["res"];
      }
    | {
          kind: "response";
          reqId: number;
          status: "error";
          message: string;
      };

export type IntelliSenseWorkerOutboundMessage =
    | IntelliSenseReadyMessage
    | IntelliSenseResponseMessage;
```

#### Worker エントリ (`src/utils/intellisense/worker.ts`)

- `init` メッセージ受信時、`language` に応じて Adapter Module を **動的 `import()`** で読み込み、`adapter.init({ rootFolderPath })` を実行して `ctx` を保持し、`ready` を返します。
- `request` メッセージ受信時、該当 Adapter が該当メソッドを実装していれば実行結果を `response` で返し、未実装（`undefined`）の場合はメソッドに応じた空値（`analyze` / `complete` は `[]`、`hover` / `signatureHelp` は `null`）を返します。例外発生時は `{ status: "error", message }` を返し、Worker 自体は落としません。

---

### 3.4 IntelliSense Adapter Module (`src/utils/intellisense/adapters/<language>/mod.ts`)

既存の [src/utils/code-executor/protocol.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/src/utils/code-executor/protocol.ts#L53-L72) と同様の `*Satisfies` 型を `src/utils/intellisense/protocol.ts` に定義します。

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

- 各 `<language>/mod.ts` は `export type Ctx`、`export const init: IntelliSenseAdapterInitSatisfies<Ctx>`、および対応する `analyze` / `complete` / `hover` / `signatureHelp` をエクスポートします。未実装メソッドは省略（optional）でき、段階的な機能追加を許容します。
- ドキュメント同期は LSP のような差分パッチ同期を行わず、**毎回 `req.code` 全文を渡すステートレス契約**とします。再パースを避けたい場合は各 Adapter が `Ctx` 内に `{ lastCode: string; lastAst: ... }` のような簡易キャッシュを持たせます。
- 補完候補で `replaceRange` を省略した場合、Manager 側が `model.getWordUntilPosition(position)` の範囲を自動で補います。

---

## 4. 言語別実装方針（段階的ロードマップ）

### Phase 1: Lua（L1 方針）

- **目的**: 共通基盤（Manager / Worker / RPC / 競合制御）の動作確認を最速で行いつつ、最小の追加コストで実用的な IntelliSense を実現する。
- **補完・ホバー・シグネチャヘルプ**:
    - Alcove の Lua 環境は Lua 5.4.7 標準ライブラリのみ（外部ライブラリなし）であるため、Lua 5.4 標準ライブラリの API メタデータ（グローバル関数、`math` / `string` / `table` / `io` / `os` / `utf8` / `coroutine` 等）を静的定義データとして同梱します。
    - 自ファイル内の `local` 変数・`function` 定義については、`luacheck` の字句/構文解析結果または Lua 側の軽量スキャナで抽出して補完候補へ合流します（`luaparse` は Lua 5.3 止まりで `<const>` / `<close>` 非対応のため採用しません）。
- **診断（`analyze`）**:
    - 既存同梱の `/wasm/lua.wasm` を `--compile` モードで呼び出し、構文エラーを行・列情報付きで抽出（`severity: "error"`）。
    - 純 Lua 実装の **`luacheck`**（`--std lua54` 指定）を `lua.wasm` 上で実行し、未定義グローバル変数の参照・未使用ローカル変数・シャドウイング等を警告として抽出（`severity: "warning"`）。

### Phase 2: Python（P1 方針）

- **目的**: 競技プログラミングでの利用頻度が高い Python において、既存 Pyodide 資産だけで型推論を含む高精度な補完を実現する。
- **構成・アセット**:
    - 既存同梱の Pyodide (`314.0.8`) の `pyodide-lock.json` に含まれている **`jedi` (`0.19.2`)** および **`parso` (`0.8.6`)** の wheel を `modules/download-public-assets.ts` 経由で同梱します。
    - [src/utils/language-adapters/python/packages.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/src/utils/language-adapters/python/packages.ts) の許可リスト（`atcoder`, `sortedcontainers`, `more_itertools`, `numpy`）を共有参照し、ユーザーコード冒頭の `import` に合わせて（または仮想 `site-packages` へ展開して）同梱ライブラリも補完・ホバー対象に含めます。
- **各機能実装**:
    - `analyze`: `ast.parse`（または `parso.parse`）により構文エラーの `lineno` / `offset` / `end_lineno` / `end_offset` を取得して返却。
    - `complete`: `jedi.Script(code).complete(line, col - 1)` を使用。パフォーマンス劣化を防ぐため、補完一覧生成時は全候補に対する重い `docstring()` 呼び出しを避け、`c.type` / `c.description` 等を中心に軽量変換する（または上位件数のみ詳細付与）。
    - `hover`: `jedi.Script(code).help(line, col - 1)` / `infer(...)` からシグネチャとドキュメント冒頭を整形。
    - `signatureHelp`: `jedi.Script(code).get_signatures(line, col - 1)` の `index` と `params` をそのまま変換。
- **将来的な差し替え余地**:
    - プロトタイプ計測で Jedi の遅延や Pyodide Worker のメモリ消費が許容範囲を超える場合は、Adapter Interface を変えずに Rust/WASM 製エンジン（Astral `ty_wasm` 等）へ差し替え可能な設計を維持します。

### Phase 3: Ruby（R1 方針）

- **目的**: 既存 `ruby+stdlib.wasm`（29 MB）をそのまま活かし、追加のカスタム `rbwasm` ビルド保守なしで構文診断・基本補完を提供する。
- **前調査に基づく制約**:
    - 同梱中の `@ruby/3.4-wasm-wasi@2.10.1` の `ruby+stdlib.wasm` には `prism` / `ripper` / `did_you_mean` が同梱されている一方、C 拡張を含む `rbs` が未同梱のため内蔵 `typeprof` はロードできません。
- **各機能実装**:
    - `analyze`: `Prism.parse(code)` の `errors` および `warnings` をそのまま Monaco の `Diagnostic` へ変換（Prism はエラー回復力が高く、編集途中のコードでも正確な位置を返します）。
    - `complete` / `hover`:
        - `Prism` の AST 走査から自ファイル内のローカル変数・インスタンス変数・メソッド・クラス・定数定義を抽出。
        - 標準主要クラス（`Array`, `Hash`, `String`, `Integer`, `Enumerable`, `Math` 等）および [src/utils/language-adapters/ruby/gems.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/src/utils/language-adapters/ruby/gems.ts) に定義された同梱 gem（`ac-library-rb`, `sorted_containers`, `bitarray`, `rgl`, `faster_prime`）の静的メタデータと、レシーバの簡易推定（配列・文字列・整数リテラルや `Class.new`）を組み合わせて補完・ホバーを返します。
- **将来検討（R2）**:
    - 深い型推論補完が必要になった場合は、`rbwasm` による `rbs` + `typeprof` 入りカスタム WASM ビルドや外部型定義バンドル方式を別途検討します（初期フェーズでは対象外）。

---

## 5. ビルド・拡張機能制約・テスト戦略

### 5.1 Firefox AMO / 拡張機能サイズ制約への配慮

- Firefox AMO には **パッケージ総容量 200 MB 未満** および **同梱テキストファイル 1 本あたり 5 MB 未満** の制限があります。
- `src/utils/intellisense/worker.ts` 内で各言語アダプタを **動的 `import()`** にすることで、Lua / Ruby の静的メタデータや補助スクリプトをチャンク分割し、5 MB 制限と初回ロード負荷を回避します。
- 新規に wheel や Lua スクリプト等の外部アセットを同梱する場合は、[modules/download-public-assets.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/modules/download-public-assets.ts)（または [modules/copy-public-assets.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/modules/copy-public-assets.ts)）への登録と、[wxt.config.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/wxt.config.ts) の `web_accessible_resources` へのパス追記を必ずセットで行います。

### 5.2 開発サーバー（Vite dev）対応

- [plugins/sameOriginDevWorkersPlugin.ts](file:///Users/ayasaka-koto/workspace/github/AXT-Studio/Alcove/plugins/sameOriginDevWorkersPlugin.ts#L40-L46) の `bootstrapName()` に `intellisense/worker.ts` 用の分岐（例: `if (path.endsWith("/intellisense/worker.ts")) return "alcove-intellisense.worker.js";`）を追加し、既存の `code-executor/worker.ts` と出力名・オリジン制約が衝突しないようにします。

### 5.3 テスト戦略（`vp test`）

1. **Adapter 単体テスト（Node / Vitest）**
    - `src/utils/language-adapters/{lua,python,ruby}/mod.test.ts` と同様に、各 IntelliSense Adapter Module（`init`, `analyze`, `complete`, `hover`, `signatureHelp`）を Monaco やブラウザ DOM に依存しない形で `vp test` から直接テストします。
    - 座標変換（1-based line / 1-based UTF-16 column）の境界ケース（マルチバイト文字・空行・末尾行）を重点的に検証します。
2. **Manager 単体テスト（モック Worker / モック Editor）**
    - `manager.ts` のデバウンス動作、優先度付き 1-in-flight キュー、`CancellationToken` による間引き、stale 応答破棄、タイムアウトカウント、言語切替時の即時 `terminate()` および同言語ファイル切替時の再 `analyze` をモックで検証します。
3. **実機 E2E 確認（`vp run dev:chrome` / `vp run dev:firefox`）**
    - Chrome MV3 / Firefox MV2 の両方で実際に AtCoder 問題ページ上の Monaco Editor を開き、言語切替・補完・ホバー・シグネチャヘルプ・赤/黄波線表示・`terminate()` 後のメモリ解放を確認します。
