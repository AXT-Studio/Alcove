# AyaExpTech Alcove

[![README](https://img.shields.io/badge/README-gray?logo=github&logoColor=white)](https://github.com/AXT-Studio/Alcove) [![Chrome Web Store: Click to Install](https://img.shields.io/badge/Click_to_Install-brightgreen?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/ayaexptech-alcove/deefnlmiedjalbkeanfclcbhkpkpnjfh) [![Firefox Add-ons: Click to Install](https://img.shields.io/badge/Click_to_Install-orange?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)](https://addons.mozilla.org/ja/firefox/addon/ayaexptech-alcove/)

<p align="center">
  <img width="256" height="256" src="https://axtech.dev/icons/AyaExpTech/alcove.svg" />
</p>

AyaExpTech Alcove (`/ˈeɪekstek ˈæˌlkoʊv/`のように発音)は、競技プログラミングの問題ページに、ブラウザ上で動作が完結するコードエディター・テスターを追加するWeb拡張機能です。

AyaExpTech Alcove (pronouned like `/ˈeɪekstek ˈæˌlkoʊv/`) is a browser extension that adds a self-contained code editor and tester directly to competitive programming problem pages.

- Supported Browsers: Chromium-based or Firefox-based browsers
- Supported Languages: TypeScript, JavaScript, Python, Lua, Ruby, Brainfuck, Text
- Supported Websites: AtCoder, ShareOJ

## License

copyright (c) 2026- **Ayasaka-Koto (AyaExpTech)**.  
This project is licensed under the **MIT License**. See the [LICENSE](./LICENSE) file for details.

> [!NOTE]
> この拡張機能は、対応言語の一部について、主に入出力を容易に扱うためのテンプレートコードを提供しています。  
> テンプレートコードは`src/utils/language-templates`フォルダ内に同梱されています。(アクセス集約のための`src/utils/language-templates/index.ts`は除きます。)
>
> [AtCoderのルール](https://info.atcoder.jp/entry/llm-rules-ja#ライセンスの確認)を踏まえ、`src/utils/language-templates/index.ts`を除く`src/utils/language-templates`フォルダ内の各ファイルに限り、**BSD Zero Clause License**を適用します。
>
> ```txt
> Copyright (c) 2026- Ayasaka-Koto(AyaExpTech)
>
> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
> ```

> [!TIP]
> この拡張機能の制作では、AIによるコーディングを積極的に活用しています(一部、人間が書いたコードも含まれています)。  
> 制作で使用しているAIモデルとその使用経路は以下のとおりです。
>
> |        使用経路 | 使用モデル                                                |
> | --------------: | :-------------------------------------------------------- |
> |          Cursor | Grok 4.7 / Composer 2.5 / Gemini 4 Neon / Claude Opus 5.5 |
> | Antigravity IDE | Gemini 4 Neon / Gemini 4 Hydrogen                         |

## Install

- Chromium-based Browsers → [Chrome Web Store](https://chromewebstore.google.com/detail/ayaexptech-alcove/deefnlmiedjalbkeanfclcbhkpkpnjfh)
- Firefox-based Browsers → [Firefox Add-ons](https://addons.mozilla.org/ja/firefox/addon/ayaexptech-alcove/)

現在公開されているバージョンやリリース履歴は、[GitHub Releases](https://github.com/AXT-Studio/Alcove/releases)をご確認ください。

---

## User Guide

### Table of Contents

- [Features](#features)
- [Quick Start](#quick-start)
    - [画面構成](#画面構成)
        - [テスト実行UI](#テスト実行ui)
    - [ユーザーコードの種類](#ユーザーコードの種類)
    - [Supported Environment](#supported-environment)
    - [Supported Websites](#supported-websites)
    - [Supported Programming Languages](#supported-programming-languages)

### Features

1. **高度なコード編集**: VSCodeの内部と同じ[Monaco Editor](https://microsoft.github.io/monaco-editor/)を採用し、高度な編集機能が利用できます
2. **ブラウザ完結のコードテスト**: コードテストはブラウザ内(Web Worker)で行われ、安定したテスト実行が可能です
3. **豊富なテストモード**: ランダムテスト・スペシャルジャッジのような高度なテストを行うことができます
4. **複数言語への対応**: 複数のプログラミング言語に対応しています (後述)

### Quick Start

### 画面構成

![](./images/screenshot_sample.webp)

上部のファイル選択UI、中央部のエディタ、下部のテスト実行UIの3つから成ります。  
ファイル選択UI・エディタについては直感的な操作が可能なので説明は省略します。

> [!NOTE]
> 以下の点には留意すると良いかもしれません。
>
> - ファイルの名前に拡張子を書いても言語判定には反映されません
> - 提出ボタンは、問題ページ下部の提出欄へのコピペ・言語選択・ページ下部へのスクロールのみを行います

#### テスト実行UI

テスト実行UIは3つのタブを持ちます。

##### 1. Sample

![](./images/capture_tab_sample.webp)

問題で提供されている入出力例に正答できるかを簡易的にチェックします。

- チェック対象は提出ボタンの隣のドロップダウンで選択されているコードです
- 「Run All」ボタンで全サンプルを実行でき、各サンプルを個別実行することもできます
- 入出力例の名前(大抵番号)部分をクリックすると、そのサンプルをManualタブにコピーすることができます。

##### 2. Custom

![](./images/capture_tab_custom.webp)

特殊なテストを含むほとんどのテストを実行できます。

このタブのテストは、以下の手順で行われます。

1. **入力の生成**: `Gen`に指定されたInputコードを実行し、(2)(3)で与える入力を得ます
2. **対象の実行**: `Sol`に指定されたSolveコードを実行し、判定対象のコードの出力を得ます
3. **比較コード**: `Ref`にSolveコードが指定されていればそれを実行し、比較対象のコードの出力を得ます
4. **正誤判定**: `Jdg`に指定されたJudgeコードを実行し、AC/WAの判定を得ます

実行回数や実行時間制限を指定することができます。  
また、ACとならなかったケースは「Copy Wrong Case」ボタンでManualタブにコピーすることができます。

<!--
> [!NOTE]
> このタブの使用方法の実例は、記事「(TODO: 記事を書いてここに載せる)」もご覧ください。
-->

##### 3. Manual

![](./images/capture_tab_manual.webp)

入力・期待する出力をそれぞれ手入力して実行できます。

- チェック対象は提出ボタンの隣のドロップダウンで選択されているコードです
- チェック対象のコードの実行時間制限を設定することができます
- Judgeコード (後述)を書けばジャッジ方法を選択することもできます

### ユーザーコードの種類

この拡張機能のユーザーは、3つの種類のコードを書くことができます。

1. **Solve**: 問題回答コード
    - 各問題で規定されている入力をstdinから受け取り、各問題で規定された出力をstdoutに出力します
    - その性質上、必ず書くことになります
2. **Input**: 入力生成コード
    - 入力を受け取らずに、各問題で規定されている入力をstdoutに出力します
    - ランダムテストなどを行いたいときに書きます
3. **Judge**: 正誤判定コード
    - Inputの出力・判定対象のSolveの出力・比較用のSolveの出力を受け取り、ACかWAを出力します
    - スペシャルジャッジ問題などのテストを独自に行いたいときに書きます

> [!NOTE]
> Judgeコードの入出力ルールは、厳密には以下のとおりです。
>
> Inputの出力文字列を $I$ 、判定対象のSolveの出力文字列を $T$ 、比較用のSolveの出力文字列を $C$ とします。  
> また、文字列 $x$ の**UTF-8エンコーディング時のバイト数**を $f(x) $とします。  
> このとき、正誤判定コードのstdinには以下が与えられます。
>
> ```
> f(I) f(T) f(C) I T C
> ```
>
> $I$, $T$, $C$ は空文字列である可能性があります。この場合でも $I$, $T$, $C$ を区切る半角スペースは固定で挿入されます。  
> Judgeコードのstdinに与えられる可能性のある最も短い文字列は、 $I$, $T$, $C$ がすべて空文字列である`0 0 0   `です。
>
> Judgeコードは、これらの入力から「判定対象のSolveの出力が合っているか」を判定し、その結果をstdoutに出力します。  
> 判定結果の報告は原則として`AC`か`WA`を文字通りstdoutに出力することで行います。  
> ただし、実際は「**先頭末尾の空白改行文字をtrimしたあとの文字列が文字通り`AC`ならAC、そうでなければWA**」として扱われます。

### Supported Environment

この拡張機能は、以下の環境で動作することを想定しています。

> [!NOTE]
> このセクションでは、「保証(環境)」「期待(環境)」という表現を用います。これらはそれぞれ、以下を意味します。
>
> - 保証(環境)
>     - 当該環境は正式に動作環境として対応を行います
>     - もしバグ等で動作しない状態になっている場合、この拡張機能自体の保守が継続されている限り修正対応を行います
> - 期待(環境)
>     - 当該環境は、正式に対応はしていないものの、本拡張機能が動作することが期待できます
>     - ただし、バグなどで動作しなかったとしても、それらの修正に対応するとは限りません

#### Browsers

- 保証: Mozilla Firefox, Google Chrome (いずれも最新のStableリリース)
- 期待: Firefoxベース、もしくはChromiumベースの各ブラウザ

また、[`window.innerWidth`](https://developer.mozilla.org/ja/docs/Web/API/Window/innerWidth)が狭いときにはAlcoveのUIパネルは表示されません。
目安として、1200px以上あればAlcoveのUIパネルが表示されることを期待できます。

### Supported Websites

この拡張機能の各機能は、以下の競技プログラミングコンテストサイトに対応しています。

|                              Website | Edit/Test Code | Sample Testcase | Submit Button |
| -----------------------------------: | :------------: | :-------------: | :-----------: |
|       [AtCoder](https://atcoder.jp/) |       ✅️       |       ✅️        |      ✅️       |
| [ShareOJ](https://www.share-oj.net/) |       ✅️       |       ✅️        |      ✅️       |

#### AtCoder

- 対応ページ: `https://atcoder.jp/contests/*/tasks/*`
    - ただし、`https://atcoder.jp/contests/*/tasks/*/editorial/`を除く

#### ShareOJ

- 対応ページ: `https://www.share-oj.net/problems/*`
    - ただし、`?view=editorial`・`?view=submissions`・`?view=my-submissions` のようなクエリ文字列を含むURLを除く
- 制約
    - サンプルテストケースはShareOJのテストケースとして登録されたサンプルを取得します（問題文のMarkdown内にのみ記述された入出力例は取得されません）

### Supported Programming Languages

この拡張機能の各機能は、以下のプログラミング言語に対応しています。

|   Language | Edit/Test Code | Syntax Highlight | IntelliSense | Template |
| ---------: | :------------: | :--------------: | :----------: | :------: |
| TypeScript |       ✅️       |        ✅️        |      ✅️      |    ✅️    |
| JavaScript |       ✅️       |        ✅️        |      ✅️      |    ❌️    |
|     Python |       ✅️       |        ✅️        |      ⚠️      |    ❌️    |
|        Lua |       ✅️       |        ✅️        |      ⚠️      |    ❌️    |
|       Ruby |       ✅️       |        ✅️        |      ⚠️      |    ❌️    |
|  Brainfuck |       ✅️       |        ✅️        |      ❌️      |    ➖️    |
|  Plaintext |       ✅️       |        ➖️        |      ➖️      |    ➖️    |

#### TypeScript

- Alcove内実行方法: [`@tsrs/wasm`](https://github.com/oxc-project/tsrs/blob/main/npm/tsrs-wasm/README.md), [`AXT-AyaKoto/quickjs-ng-wasi`](https://github.com/AXT-AyaKoto/quickjs-ng-wasi)
- 想定ジャッジ
    - AtCoder: `TypeScript 5.9 (tsc 5.9.2 (Bun 1.2.21))`, `TypeScript 5.9 (tsc 5.9.2 (Node.js 22.19.0))`
- 制約
    - CommonJS `require()`は使用できません
    - `console`は`log`と`error`以外使用できません
    - `node:fs`以外の`node:`は使用できません
    - `node:fs`は`readFileSync`以外使用できません
    - ECMAScript 2025仕様に含まれないメソッドは使用できないことが多いです
    - AtCoderジャッジ環境で使える各種ライブラリ(`data-structure-typed`, `immutable`, `lodash`, `mathjs`, `tstl`)は使えません
    - 深い再帰が必要なコードは(コールスタックサイズの制限により)動作しないことがあります
    - 基本的な`WebAssembly`は使用できます

#### JavaScript

- Alcove内実行方法: [`AXT-AyaKoto/quickjs-ng-wasi`](https://github.com/AXT-AyaKoto/quickjs-ng-wasi)
- 想定ジャッジ
    - AtCoder: `JavaScript (Bun 1.2.21)`, `JavaScript (Node.js 22.19.0)`
- 制約
    - TypeScriptとほぼ同様です。TypeScriptの“制約”を参照してください

#### Python

- Alcove内実行方法: [`Pyodide`](https://github.com/pyodide/pyodide) (`314.0.8` / Python 3.14.2)
- 想定ジャッジ
    - AtCoder: `Python (CPython 3.13.7)`, `Python (PyPy 3.11-v7.3.20)`
- 制約
    - 実行環境が Python 3.14.2 ベースのため、想定ジャッジ (CPython 3.13.7 / PyPy 3.11) と一部の言語仕様やエラー表記に差異がある場合があります
    - 利用可能な外部ライブラリは以下に限定されます
        - `ac-library-python` (`atcoder`)
        - `sortedcontainers`
        - `more-itertools` (`more_itertools`)
        - `numpy`
    - 巨大な整数の文字列変換制限は解除済みです (`sys.set_int_max_str_digits(0)`)
    - ネットワーク通信やローカルファイルI/Oなど、ブラウザサンドボックス外の機能は利用できません
    - IntelliSenseはPyodide内蔵の`ast.parse`と`jedi`, `parso`を用いた簡易的なものです

#### Lua

- Alcove内実行方法: [`AXT-AyaKoto/lua-wasi`](https://github.com/AXT-AyaKoto/lua-wasi) (Lua 5.4.7)
- 想定ジャッジ
    - AtCoder: `Lua (Lua 5.4.7)`
- 制約
    - 標準ライブラリのみ利用可能です（LuaJIT 独自機能や外部ライブラリは利用できません）
    - `io.popen` は未サポート、`os.execute`・`os.tmpname`・`io.tmpfile` は失敗を返します
    - ネットワーク通信やローカルファイルI/Oなど、ブラウザサンドボックス外の機能は利用できません
    - 極端に深い C スタック再帰（`pcall` やメタメソッドの多重ネスト等）はスタックサイズ制限（16MiB）により動作しないことがあります
    - IntelliSenseは`lua.wasm --compile`と標準ライブラリの静的定義、および`luacheck`を用いた簡易的なものです

#### Ruby

- Alcove内実行方法: [`ruby.wasm`](https://github.com/ruby/ruby.wasm) (`@ruby/3.4-wasm-wasi` `2.10.1` / CRuby 3.4.1)
- 想定ジャッジ
    - AtCoder: `Ruby 3.4 (ruby 3.4.5)`
- 制約
    - 実行環境が CRuby 3.4.1 ベースのため、想定ジャッジ (CRuby 3.4.5) と一部のパッチレベルの挙動やエラー表記に差異がある場合があります
    - 利用可能な外部ライブラリ（gem）は純 Ruby 実装の以下に限定されます（`rbtree`, `sorted_set`, `bit_utils`, `or-tools` などの C 拡張 gem や、`bigdecimal` など一部 C 拡張を含むライブラリは利用できません）
        - `ac-library-rb` (`1.2.0`)
        - `sorted_containers` (`1.1.0`)
        - `bitarray` (`1.3.1`)
        - `rgl` (`0.6.6`, 依存 gem の `pairing_heap` / `stream` を含む)
        - `faster_prime` (`1.0.2`)
    - スレッド（`Thread`, `Timeout` 等）やネットワーク通信、ローカルファイルI/O、外部プロセス実行など、ブラウザ／WASI サンドボックス外の機能は利用できません
    - IntelliSenseはRuby内蔵の`Prism`と独自の補完・型推定実装による簡易的なものです

#### Brainfuck

- Alcove内実行方法: TypeScriptによるインタプリタの独自実装
- 想定ジャッジ
    - AtCoder: `JavaScript (Bun 1.2.21)`, `JavaScript (Node.js 22.19.0)`
- 制約
    - 1セル8bitモードです。つまり、255+1→0, 0-1→255になります
    - `,`命令処理時、すでに入力を末尾まで読んでいた場合に代入される値は-1(255)です
    - テープ量の上限や実行速度、細かいエラー、ASCII文字以外を入力した場合など、細かい挙動については保証されません

#### Plaintext

- Alcove内実行方法: 自前実装
- 想定ジャッジ
    - AtCoder: `Text (cat 9.4)`

## Privacy Policy

本拡張機能は、競技プログラミングサイトの問題ページ上でのコーディング支援を目的として動作し、ユーザーの個人情報の取得・送信は行いません。

1. 収集する情報
    - 本拡張機能は、対応する競技プログラミングサイトからのみWebコンテンツを読み取ります。
        - 対応する競技プログラミングサイトは、本ドキュメントの「Supported Websites」セクションを確認してください。
        - 読み取る情報は、実行時間制限や入力例・出力例などの問題情報に限定されます。
    - 本拡張機能は、ユーザーが拡張機能UIで入力したコード・設定値を、ローカルの拡張機能ストレージに保存します。
        - このために、本拡張機能は`storage`, `unlimitStorage`権限を要求します。
2. 利用目的
    - 読み取った問題文情報は、テスト入力自動設定や実行制限の初期値反映など、本拡張機能が持つ機能のためにのみ利用します。
    - ローカル保存情報は、言語設定・コード自動保存の復元にのみ利用します。
3. 送信・共有について
    - 取得・保存した情報は外部サーバや第三者への共有・送信を行いません。
    - 個人情報の収集・保存は行っていません。
4. ユーザーの権利
    - ユーザーはブラウザの拡張機能設定からいつでも`LocalStorage`をクリアできます。

本ポリシーは、拡張機能の更新に応じて随時改善します。
本拡張機能に関するご質問・ご意見は、GitHubリポジトリのIssueや、開発者の連絡先までお知らせください。

- GitHubリポジトリ: [AXT-Studio/Alcove](https://github.com/AXT-Studio/Alcove)
- 開発者連絡先: `ayasaka.koto@axtech.dev`, [Twitter: @AXT_AyaKoto](https://x.com/AXT_AyaKoto)

---

## Developer Guide

> [!NOTE]
> ここから下は本拡張機能の開発者向けの情報です。普通のユーザーは読む必要はありません。

### 環境構築

[Vite+](https://viteplus.dev)の使用を前提とします。

```sh
# インストール・環境設定
vp install

# 開発サーバー
vp run dev:chrome
vp run dev:firefox

# Format, Lint, Type-check
vp check
vp check --fix
vp fmt               # format only
vp lint              # lint only
vp run typecheck:tsc # type-check using tsc

# Test
vp test

# ビルド
vp run build:chrome
vp run build:firefox

# ビルド → Zip化
vp run zip:chrome
vp run zip:firefox

# WXT関連 型定義の更新 (以下2つのどちらでもOK)
vp run postinstall
vp exec wxt prepare
```

Firefoxでは、一時的なアドオンの読み込みは`about:debugging#/runtime/this-firefox`から行えます。

### ディレクトリ構成

主要なディレクトリのみ取り上げます。

```
dist/
modules/ ... WXT Modules
plugins/ ... Vite Virtual Plugins
src/
    components/                 ... UI Components (※UIの状態はworkspace.tsのsignals)
    entrypoints/
        <website>.content/      ... Content Script
        background/             ... Background Script
        monaco/                 ... Unlisted Page (Monaco Editor Iframe)
        offscreen/              ... Offscreen Document (for Chrome MV3)
    utils/
        code-executor/          ... Code Executor (Runner of User codes)
        language-workers/       ... Language Adapter Workers
            <language>/
                worker.ts
        language-templates/     ... Built-in Template of User codes
            <language>/
                input.ts
                solve.ts
                judge.ts
        intellisense-manager/   ... IntelliSense Manager Module
            mod.ts
        intellisense-workers/   ... IntelliSense Adapter Worker
            <language>/
                worker.ts
        monarch-tokenizers/     ... Monaco Editor Syntax Highlighting
            <language>/
                mod.ts
        storage/                ... Wrapper of WXT Storage
        test-runner/            ... Test Runner
        website-adapters/       ... Website Integration
vite.config.ts                  ... Vite+ Config
wxt.config.ts                   ... WXT Config
README.md
```

### 対応言語の追加手順

後述する抽象化により、そこまで大きなことはしなくて良いです。

- `src/utils/language-workers/protocol.ts`
    - `supportedLanguages`に言語名を追加
        - Monaco Editorのそれと合わせると楽です
        - Monacoに同じ言語IDがないときは`src/utils/monarch-tokenizers/brainfuck/mod.ts`を参考に登録してください
- `src/utils/language-workers/<language>/worker.ts` (新規)
    - `birpc`を用いて通信相手に`prepare()`, `exec()`をRPCとして公開するよう書き、`rpc.ready.asEvent()`します
    - シンプルな例は`plaintext`と`brainfuck`を、wasmモジュールなどが必要なものは`javascript`を参考にしてください
- `src/utils/code-executor/caller.ts`
    - `getLangAdapterWorker`のswitch文に当該言語を追加します。静的に書かないとViteが解決してくれないので注意
- `src/components/labels.ts`
    - `languageLabel`に当該言語の表示名を追加します
- `src/entrypoints/monaco/main.ts`
    - `fileExtension`に当該言語の拡張子を追加します
- `src/utils/website-adapters/atcoder/mod.ts`
    - `languageSelectElementSearchQuery`にAtCoderの言語選択欄と一致する正規表現を追加します
- `src/entrypoints/monaco/autoFold.ts`
    - `autoFoldRules`に`<language>: []`を追加します (配列の要素は任意 (後述))
- `README.md`
    - [Supported Programming Languages](#supported-programming-languages)セクションに記述を追加してください

実行にTypeScript以外のファイル(とくにwasmなど)を用いる場合、`javascript`の実装を参考にしてください。  
とくに、以下に注意してください。

- Firefox拡張機能は、同梱されるテキストファイルをすべて5MB未満にする必要があります
    - addons.mozilla.orgのaddon-linter検証に通らなくなるため
    - wasmのBase64埋め込みなどが天敵になるのでなんとかして回避してください
        - 例: `plugins/stripTsrsDefaultWasmUrlPlugin.ts` (`@tsrs/wasm`の埋め込みを回避するために強引に参照を`undefined`に置き換えるVite Plugin)
    - Language Adapter WorkerはWorkerなので、`browser.runtime.getURL`が使えないことに注意してください
        - `prepare()`の第2引数`rootFolderPath`を使って、`browser.runtime.getURL("/hoge.wasm")`の代わりに`rootFolderPath + "/hoge.wasm"`と書けます
    - `node_modules`などローカルにあることが保証されるファイルを抜き出して拡張機能に同梱したい場合、`modules/copy-public-assets.ts`が使えます
        - `internalPublicAssets`に新しく登録を追加すれば以降のビルドで適用されます
    - GitHub Releasesなど外部ファイルをダウンロードして拡張機能に同梱したい場合、`modules/download-public-assets.ts`が使えます
        - `externalPublicAssets`に新しく登録を追加すれば以降のビルドで適用されます
        - `localPath`(ローカルでの保存先)は`.build_cache`フォルダを使ってください。gitignoreされていてこのために用意したディレクトリです

また、任意で以下を追加することもできます。

- 新規ユーザーコードのテンプレートを提供したい場合
    - `src/utils/language-templates/<languages>`に`input.<ext>`, `solve.<ext>`, `judge.<ext>`を追加します
    - `src/utils/language-templates/index.ts`でそれらのファイルを`?raw` importし、`template`に足します
- コードのその行が特定の条件を満たすような行から始まる折りたたみ可能な場所を自動で折りたたみたい場合
    - `src/entrypoints/monaco/autoFold.ts`の`autoFoldRules`に、折りたたみ開始行にマッチする正規表現を追加します
- 独自のIntelliSenseを追加する場合
    - `src/utils/intellisense-workers/protocol.ts`の`intelliSenseLanguages`に当該言語を追加します
    - `src/utils/intellisense-workers/<language>/worker.ts` (新規)
        - `birpc`を用いて通信相手に`init()`, `diagnose()`, `complete()`, `hover()`, `signatureHelp()`をRPCとして公開するよう書き、`rpc.ready.asEvent()`します
        - Worker内では`monaco-editor`の値をimportせず、`import type`と`protocol.ts`の定数 (`MarkerSeverity`, `CompletionItemKind`等)を使うようにしてください
    - `src/utils/intellisense-manager/mod.ts`
        - `COMPLETION_TRIGGERS`に、当該言語の補完のトリガーとなる文字の配列を追加します
        - `createIntelliSenseWorker`のswitch文に当該言語を追加します。静的に書かないとViteが解決してくれないので注意
    - `README.md`
        - [Supported Programming Languages](#supported-programming-languages)セクションの記述を適切に更新してください

### 対応サイトの追加手順

- `src/utils/website-adapters/<site>/mod.ts`
    - `siteId: WebsiteAdapterModule["siteId"]`, `getProblemId: WebsiteAdapterModule["getProblemId"]`, `getSamples: WebsiteAdapterModule["getSamples"]`, `tryPrepareSubmit: WebsiteAdapterModule["tryPrepareSubmit"]`の4つをexportします
- `src/entrypoints/<site>.content/index.tsx`
    - 適切に`defineContentScript`して`<App />`に`website-adapters`を渡してマウントするように書きます
    - `atcoder.content/index.tsx`も参考にしてください
    - `<App />`を適切に配置するためにCSSを書く必要があり、それは`injected.css`に名前を揃えてほしいです
    - 諸事情でロードから一定時間待ってからマウントする場合、`src/utils/website-adapters/common/waitForLoadAndDelay.ts`を使ってください
        - 例: AtCoderではページのロード完了から少し待たないとBootstrapの適用にUIが巻き込まれてしまうので、これを使った待機を行っています
- `wxt.config.ts`
    - `web_accessible_resources`の`matches`に追加するサイトのオリジンを追加します
- `README.md`
    - [Supported Websites](#supported-websites)セクションに記述を追加してください

### 技術的補足

#### Test Runner / Code Executor / Language Adapter Workers

> [!NOTE]
> 詳細は[『人間が介入している部分の設計と契約』(`docs/humans-intervene-in-designs.md`)](./docs/humans-intervene-in-designs.md)も参照してください。

コード実行基盤は3段階の抽象化を行っています。

1. Language Adapter Workers
    - 各言語のコードをstdinを与えながら実行してstdout・stderrを得る一連の流れをRPCとして提供するWorkerです
2. Code Executor
    - Language Adapter Workersを使って実際にコードを実行する処理を行うモジュールです
    - 多少複雑な処理(後述)を行う必要があり、それを気にせず使うためにContent ScriptにAPIをおいて分離する抽象化を行っています
3. Test Runner
    - Code Executorを使ってコードテストの処理をするモジュールです
    - UIから直接使われるのはTest Runnerで、Code Executorは直接使われることはほぼありません

Code Executorは拡張機能のセキュリティ要件上ユーザーコードなどをContent Scriptから分離された環境のWeb Workerで実行します。  
Firefox MV2ビルドではBackground Script上、Chrome MV3ビルドではOffscreen Document上でWeb Workerを立てます。
Web Workerを立てる環境までの通信経路は以下のとおりです。

```
[Content Script] src/utils/code-executor/mod.ts
    ① ↓ RequestMessageData
    ⑧ ↑ ReportMessageData
[Background Script] src/entrypoints/background/index.ts
    ② ↓ RelayMessageData (Chrome MV3 Only)
    ⑦ ↑ ReturnMessageData (Chrome MV3 Only)
[Offscreen Document] src/entrypoints/offscreen/index.html, 同main.ts (Chrome MV3 Only)
```

Web Workerを立てる環境とWeb Workerは`birpc`を使いRPC的に2往復半(Workerインスタンス作成を含めると3往復)の通信を行います。

```
[Caller] src/utils/code-executor/caller.ts
    ⓪ ↓ (Worker起動)
    ① ↑ rpc.ready.asEvent()
    ② ↓ await rpc.prepare(code, rootFolderPath)
    ③ ↑ return ({ status: "ok" } | { status: "CE"; message: string })
    ④ ↓ await rpc.exec(stdin)
    ⑤ ↑ return ({ status: "ok"; stdout: string } | { status: "RE", message: string })
[Worker] src/utils/language-workers/<language>/worker.ts
```

### リリース時の処理

ビルド前に、`wxt.config.ts`と`package.json`の`version`フィールドにある拡張機能のバージョンをちゃんと編集すること！

また、AMO申請時は審査担当者にビルド手順を伝達してください。

```
Requires: Vite+
Build command: `vp install` -> `vp run build:firefox`
```

#### GitHub Releasesへの記載

GitHub Releaseの最初の行にはバッジを3つ置きます。
順に「READMEへのリンク」「Chrome版のリリース状況とリンク」「Firefox版のリリース状況とリンク」です。
後ろ2つは状況に応じて更新する必要があり、いちいち書くのは面倒なのでここからコピペしてください。バッジ間は半角スペース区切り。

- README [![README](https://img.shields.io/badge/README-gray?logo=github&logoColor=white)](https://github.com/AXT-Studio/Alcove)
    ```md
    [![README](https://img.shields.io/badge/README-gray?logo=github&logoColor=white)](https://github.com/AXT-Studio/Alcove)
    ```
- 審査中 ![Chrome Web Store: Under Review...](https://img.shields.io/badge/Under_Review...-slategray?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store) ![Firefox Add-ons: Under Review...](https://img.shields.io/badge/Under_Review...-slategray?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)
    ```md
    ![Chrome Web Store: Under Review...](https://img.shields.io/badge/Under_Review...-slategray?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store)
    ```
    ```md
    ![Firefox Add-ons: Under Review...](https://img.shields.io/badge/Under_Review...-slategray?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)
    ```
- 公開済み [![Chrome Web Store: Click to Install](https://img.shields.io/badge/Click_to_Install-brightgreen?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/ayaexptech-alcove/deefnlmiedjalbkeanfclcbhkpkpnjfh) [![Firefox Add-ons: Click to Install](https://img.shields.io/badge/Click_to_Install-orange?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)](https://addons.mozilla.org/ja/firefox/addon/ayaexptech-alcove/)
    ```md
    [![Chrome Web Store: Click to Install](https://img.shields.io/badge/Click_to_Install-brightgreen?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/ayaexptech-alcove/deefnlmiedjalbkeanfclcbhkpkpnjfh)
    ```
    ```md
    [![Firefox Add-ons: Click to Install](https://img.shields.io/badge/Click_to_Install-orange?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)](https://addons.mozilla.org/ja/firefox/addon/ayaexptech-alcove/)
    ```
- 審査却下 ![Chrome Web Store: Rejected](https://img.shields.io/badge/Rejected-darkviolet?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store) ![Firefox Add-ons: Rejected](https://img.shields.io/badge/Rejected-darkviolet?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)
    ```md
    ![Chrome Web Store: Rejected](https://img.shields.io/badge/Rejected-darkviolet?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store)
    ```
    ```md
    ![Firefox Add-ons: Rejected](https://img.shields.io/badge/Rejected-darkviolet?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)
    ```
- リリーススキップ ![Chrome Web Store: Release Skipped](https://img.shields.io/badge/Release_Skipped-dimgray?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store) ![Firefox Add-ons: Release Skipped](https://img.shields.io/badge/Release_Skipped-dimgray?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)
    ```md
    ![Chrome Web Store: Release Skipped](https://img.shields.io/badge/Release_Skipped-dimgray?logo=chromewebstore&logoColor=white&label=Chrome%20Web%20Store)
    ```
    ```md
    ![Firefox Add-ons: Release Skipped](https://img.shields.io/badge/Release_Skipped-dimgray?logo=firefoxbrowser&logoColor=white&label=Firefox%20Add-ons)
    ```
