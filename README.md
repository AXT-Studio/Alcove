# AyaExpTech Alcove

<!-- TODO: あとでここに GitHub Release, Chrome Web Store, Firefox Add-ons の3つのバッジを置く -->

競技プログラミングの問題ページに、ブラウザ上で動作が完結するコードエディター・テスターを追加するWeb拡張機能。  
A browser extension that adds a self-contained code editor and tester directly to competitive programming problem pages.

- Supported Browsers: Chromium-based or Firefox-based browsers
- Supported Languages: TypeScript, JavaScript, Brainfuck, Text
- Supported Websites: AtCoder

## License

copyright (c) 2026- **Ayasaka-Koto (AyaExpTech)**.  
This project is licensed under **the MIT License**. See the [LICENSE](./LICENSE) file for details.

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

## Install

- Chromium-based Browsers → [Chrome Web Store](<>)
- Firefox-based Browsers → [Firefox Add-ons](<>)

---

## User Guide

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

> [!NOTE]
> このタブの使用方法の実例は、記事「TODO」もご覧ください。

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

---

## Developer Guide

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
vp fmt         # format only
vp lint        # lint only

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

まだないですが、今後テストを書く場合は[`vp test`](https://viteplus.dev/guide/test)を使います。

### Firefox版開発・提出時の諸注意

一時的なアドオンの読み込みは`about:debugging#/runtime/this-firefox`から行えます。

AMO申請時、審査担当者にビルド手順を伝達してください。

```
Requires: Vite+
Build command: `vp install` -> `vp run build:firefox`
```

### ディレクトリ構成

### 対応言語の追加手順

### 対応サイトの追加手順

### 技術的補足

#### Code Executor, Language Adapter Modules
