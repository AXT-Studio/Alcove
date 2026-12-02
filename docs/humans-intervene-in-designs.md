# AyaExpTech Alcove 人間が介入している部分の設計と契約

Author: 綾坂こと

AyaExpTech Alcoveは、AI主導のAgentic Codingを基本としつつ、基盤の整理のために一部の設計とコーディングに人間である私が介入しています。^[より詳細には、一度全部Agentic Codingで作ったときに遠回りで複雑な解決策を取ったり過剰性能となったりした部分に対して、構造を明瞭にするためのリファクタリングとして人間が介入しています。]
人間(私)が介入している範囲では、その境界のインターフェース(関数のシグネチャなど)を定めることによって、私が責任を持つ範囲の浸食を防ぐ腐敗防止層を設けています。^[AIエージェントと私を「別の開発チーム」として捉えている、と考えると自然な方策だと思います。]

人間(私)が介入している、またはする範囲は、現在のところ以下のとおりです。

- **テスト実行・ユーザーコード実行共通基盤**
    - 拡張機能では、セキュリティ要件を満たしながらユーザーコード実行を実現するため、また競技プログラミング特有の「実行時間の計測」「TLEノックアウト」を実現するために、いくつかの工夫が必要になります
    - それらの工夫は外部に隠蔽してよく、またAI Agentは遠回りで複雑な解決策をとったため、この部分に人間の介入を適用しています
- **Content Scriptsの配置・対応Webサイト追加の共通基盤**
    - Alcoveでは複数のコンテストサイトに対応する予定があります
    - 各サイトへの対応をAI Agentに実装させたところ遠回りで複雑な解決策をとったため、この部分に人間の介入を適用しています

以下に、人間(私)が介入している範囲の境界と、そのインターフェースについて記述します。
また、各範囲の実装の概要についても言及します。

## ユーザーコード実行共通基盤

「ユーザーコードを実行してその結果を得る」ための一連の設計・アルゴリズムは、人間によって設計され、インターフェースと契約によって隠蔽されます。

この基盤は、「Code Executor」と呼ばれます。

### 境界

この領域は、2つの境界インターフェースを持ちます。

1. async function `executeCode()`
    - ユーザーコードを実行したいContent Scriptが呼び出すメソッドです
    - async functionにより内部の処理が隠蔽され、さもユーザーコードを実行する関数が存在するかのように扱うことができます
2. Language Adapter Worker
    - 各言語の実行方法を提供するWeb Workerの契約です
    - Language Adapter Worker自体はAIによって作成されます
    - Web Workerとその呼び出し元の間の通信についての契約を境界としています

> [!NOTE]
> `executeCode()`の主な使用者は、同じく人間介入領域であるテスト実行基盤(Test Runner)です。

#### async function `executeCode()`

`src/utils/code-executor/mod.ts`は、async function `executeCode()`を公開しています。
`executeCode()`のシグネチャは以下のとおりです。

```ts
export const executeCode = async (
    language: SupportedLanguages,
    code: string,
    stdin: string,
    timeLimit: number,
): Promise<
    | {
          status: "ok";
          stdout: string;
          time: number; // <- 単位はミリ秒
      }
    | {
          status: "CE" | "RE" | "TLE";
          message: string;
          time: number;
      }
> => { ... };
```

- 引数
    - `language: SupportedLanguage`: `code`の言語を示す言語ID文字列です
    - `code: string`: 言語が`language`である、実行したいコードです
    - `stdin: string`: `code`の標準入力に与える文字列です
    - `timeLimit: number`: 実行時間制限(単位はミリ秒)です
- 戻り値 (実行に成功した場合、Promiseの解決値として)
    - `status: "ok"`
    - `stdout: string`: ユーザーコードが標準出力に出力した文字列です
    - `time: number`: 実行にかかった時間(単位はミリ秒)です
- 戻り値 (実行に失敗した場合、Promiseの解決値として)
    - `status: "CE" | "RE" | "TLE"`: 失敗理由を示します
        - `"CE"`: コードのコンパイル・トランスパイルなど、実行前にエラーが発生した
        - `"RE"`: コードの実行を開始したあとにエラーが発生した
        - `"TLE"`: エラーは発生しなかったが、実行時間が`timeLimit`を超えた
    - `message: string`: 発生したエラーについての、ユーザーに見せる説明文字列です
    - `time: number`: 実行にかかった時間(単位はミリ秒)です
        - `"CE"`, の場合`-1`、`"RE"`・`"TLE"`の場合実行打ち切りまでの時間になります

#### Language Adapter Workers' Contract

対応言語を追加したい場合、`src/utils/language-workers/<language>/worker.ts`を作成し、これを後述の契約に従う形で制作します。
必要に応じて、`src/utils/language-workers/<language>`フォルダ内に別のファイルを作って、それをimportして用いることが推奨されます。また、wasmなどの外部モジュールファイルを同梱する必要がある場合などに、`plugins`フォルダにVite Pluginを制作したり、`modules`フォルダにWXT Moduleを制作することができます。

> [!TIP]
> ビルドに外部アセットファイルをダウンロードして含めたい場合は`modules/download-public-assets.ts`を、ビルドに`node_modules`内にあるファイルをコピーして含めたい場合は`modules/copy-public-assets.ts`を、それぞれ使用することができます。

Language Adapter Workerは、その呼び出し元(である人間介入領域)と[`birpc`](https://www.npmjs.com/package/birpc) (GitHub Repo: [`made-in-common/birpc`](https://github.com/made-in-common/birpc))を用いてRPC通信を行います。
双方がRPCで公開するメソッドの型は、`src/utils/language-workers/protocol.ts`に定められています。呼び出し元が公開するメソッド群が`CallerAPI`、Workerが公開する必要のあるメソッド群が`WorkerAPI`で、それぞれ以下のとおりです。

```ts
// src/utils/language-workers/protocol.ts
export interface CallerAPI {
    ready(): void;
}
export interface WorkerAPI {
    prepare(
        code: string,
        rootFolderPath: string,
    ): Promise<{ status: "ok" } | { status: "CE"; message: string }>;
    exec(
        stdin: string,
    ): Promise<{ status: "ok"; stdout: string } | { status: "RE"; message: string }>;
}
```

- `ready()`: 呼び出し元に、`prepare()`を実行する準備ができたことを通知します
    - 必ず`rpc.ready.asEvent()`として呼び出す必要があります
- `prepare()`: コードの実行準備を行い、その成否を(失敗時はエラーメッセージも)返します
    - `code: string`: このあと実行するコードです
    - `rootFolderPath: string`: `manifest.json`のあるフォルダの完全修飾パスです
        - 本来Workerでは`browser` APIが利用できずアセットファイルの完全修飾パスの取得が困難ですが、これを解決します
        - `browser.runtime.getURL("/path/to/asset.ext")`を`rootFolderPath + "/path/to/asset.ext"`に置き換えることで正しい完全修飾パスが取得できます
    - 戻り値の`message: string`は、発生したエラーについてのユーザーに見せる説明文字列です
        - `status`が`"CE"`の場合のみ含まれます
- `exec()`: コードに入力を与え実行し、その成否と出力またはエラーメッセージを返します
    - `stdin: string`: 標準入力に与える文字列です
    - `stdout: string`: 標準出力された文字列です (`status`が`"ok"`の場合のみ含まれます)
    - `message: string`: 発生したエラーについてのユーザーに見せる説明文字列です (`status`が`"RE"`の場合のみ含まれます)

> [!INFO]
> Language Adapter Workerは、以下を仮定した設計として良いです。
>
> - `prepare()`は必ずこちらが`ready()`を送信したあとに呼ばれる
> - `exec()`は`prepare()`の実行が完了したあとに呼ばれる
> - 同じメソッドが複数回呼ばれることはない (Workerインスタンスは実行ごとに使い捨て)

すべてのLanguage Adapter Workerは、たとえば以下のような構造になります。

```ts
// src/utils/language-workers/plaintext/worker.ts
import { createBirpc } from "birpc";
import type { CallerAPI, WorkerAPI } from "./../protocol.ts";

// prepareを受け取る前に用意しておきたいものは先に用意しておく
// たとえば、WebAssemblyインスタンスの生成や、perpareからexecに受け渡したい値の置き場所となる変数の作成などを行う

let stdout: string | null = null;

// prepare, execを用意する
const workerApi: WorkerAPI = {
    prepare: async (code) => {
        stdout = code;
        return { status: "ok" };
    },
    exec: async () => {
        if (stdout == null) return { status: "RE", message: "Run prepare() first." };
        return { status: "ok", stdout };
    },
};

// rpcオブジェクトを作る
const rpc = createBirpc<CallerAPI, WorkerAPI>(workerApi, {
    post: (data) => self.postMessage(data),
    on: (fn) => {
        self.addEventListener("message", (event) => fn(event.data));
    },
});

// あとはreadyをeventとして呼べば良い
rpc.ready.asEvent();
```

## テスト実行基盤

「指定したユーザーコードの実行によりテストを行い、その結果を得る」ための一連の設計・アルゴリズムは人間によって設計され、インターフェースによって隠蔽されます。

この基盤は、「Test Runner」と呼ばれます。

### 境界

この領域は、2つの境界インターフェースを持ちます。

1. async funciton `runSingleTest()`
    - テストを1度実行します
2. async function `runRepetitionTest()`
    - テストを指定回数繰り返し実行します
    - 内部的には`runSingleTest()`のラッパーです

> [!NOTE]
> Test Runnerは内部でCode Executorを使用します。

テストは4つのコード`Gen`, `Sol`, `Ref`, `Jdg`を以下のとおり実行することで行います。

1. **入力の生成**: `Gen`に指定されたInputコードを実行し、(2)(3)で与える入力を得ます
2. **対象の実行**: `Sol`に指定されたSolveコードを実行し、判定対象のコードの出力を得ます
3. **比較コード**: `Ref`にSolveコードが指定されていればそれを実行し、比較対象のコードの出力を得ます
4. **正誤判定**: `Jdg`に指定されたJudgeコードを実行し、AC/WAの判定を得ます

ほぼCode Executorのラッパーなので詳細は実装と型定義を見てください。
`src/utils/test-runner/mod.ts`に実装されています。

## 対応Webサイト追加の共通基盤

「対応Webサイトから特定の情報を取得したり、逆に今開いているサイトになんらかの影響を与える」ための一連のメソッド群の共通ルールは人間によって制定され、契約によって隠蔽されます。

この基盤は、「Website Adapter Module」と呼ばれます。

### 境界

この領域は、1つの境界インターフェースを持ちます。

1. ES Module `WebsiteAdapterModule`
    - ある競プロコンテストサイトとの統合・接続機能メソッドをまとめたモジュールです

Website Adapter Moduleは以下の型の通りメソッド・プロパティを公開します。

```ts
export type WebsiteAdapterModule = {
    siteId: string;
    getProblemId: (url: string) => string;
    getSamples: (document: Document) => Promise<
        Map<
            string,
            {
                input: string;
                output: string;
            }
        >
    >;
    tryPrepareSubmit: (
        code: string,
        language: SupportedLanguages,
        document: Document,
    ) => Promise<boolean>;
};
```

- `siteId`: 拡張機能内で一意のサイトID文字列です
- `getProblemId()`: URLを入力すると、サイト内で一意の問題IDを返す関数です
- `getSamples()`: `document`からサンプルテストケースを取得して返します
    - 戻り値は「keyがサンプル名、valueが入出力文字列の組であるMap」で解決するPromiseです
- `tryPrepareSubmit()`: `code`を言語を`language`として提出することを試みます
    - 戻り値は成功したかを表すbooleanで解決するPromiseです
    - 必ずしも提出する必要はなく、例えば「提出欄にコピペ」を代わりに実装しても良いです
