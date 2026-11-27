あとでちゃんと整えるんで、一旦書かなきゃいけないことメモしてもいいですか

---

### User Codes' Contracts

ユーザーが書くコードについて、内部基盤に多少関連するので先に言及しておきます。
ユーザーが書くコードは次の3種類です。

#### Solve: 回答コード

各問題で規定されている入力をstdinから受け取り、各問題で規定された出力をstdoutに出力します。

#### Input: 入力生成コード

入力を受け取らずに、各問題で規定されている入力をstdoutに出力します。

#### Judge: 正誤判定コード

TL;DR: ①Inputの出力・②判定対象のSolveの出力・③比較用のSolveの出力を受け取り、ACかWAを出力します。

より厳密な説明:

Inputの出力文字列を$I$、判定対象のSolveの出力文字列を$T$、比較用のSolveの出力文字列を$C$とします。
また、文字列$x$の**UTF-8エンコーディング時のバイト数**を$f(x)$とします。
このとき、正誤判定コードのstdinには以下が与えられます。

```
f(I) f(T) f(C) I T C
```

$I$, $T$, $C$は空文字列である可能性があります。この場合でも$I$, $T$, $C$を区切る半角スペースは固定で挿入されます。
Judgeコードのstdinに与えられる可能性のある最も短い文字列は、$I$, $T$, $C$がすべて空文字列である以下の場合です。

```
0 0 0
```

(※末尾に半角スペースが3つ書かれています)

Judgeコードは、これらの入力から「判定対象のSolveの出力が合っているか」を判定し、その結果をstdoutに出力します。
判定結果の報告は原則として`AC`か`WA`を文字通りstdoutに出力することで行います。
ただし、実際は「**先頭末尾の空白改行文字をtrimしたあとの文字列が文字通り`AC`ならAC、そうでなければWA**」として扱われます。

## Dev: 言語追加で書くべきもの

- Language Adapter Module (`src/utils/language-adapters/<language>/mod.ts`)
- `src/utils/language-adapters/protocol.ts` (言語名を足す)
- `src/utils/code-executor/worker.ts` (getModuleに載せる)
- `src/utils/website-adapters/atcoder/mod.ts` (`languageSelectElementSearchQuery`)
- `src/uitls/language-templates/<language>/input, judge, solve.ts`
- `src/uitls/language-templates/index.ts`
