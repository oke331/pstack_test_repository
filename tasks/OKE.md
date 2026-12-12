# OKE さんの担当: 画面と統合（app.js・index.html・style.css）

## 担当

- ファイル: `app.js`、`index.html`、`style.css`
- ブランチ: `feat/ui`
- リポジトリ所有者として、開始準備と PR のマージも担当します。

## 開始前（最初の5分）

1. このフォルダの中身を最初のコミットとして `oke331/pstack_test_repository` の main に入れる
2. NOBU・SHINODA・HORIUCHI の3人を Collaborator（Write 権限）に招待する

## 試すスキル

1. `/pstack:poteto-mode` で、画面と入力の配線を実装します。
   - 例: `/pstack:poteto-mode app.js・index.html・style.css を作って。ほかの3ファイルの関数は JSDoc の約束どおりに使う。02_SPECIFICATION.md の2章・6章どおりに動かす`
2. 3人の PR をマージした後、`/pstack:interrogate` で全体を壊しに行きます。
   - 例: `/pstack:interrogate このゲーム全体を壊して。連打、フライング、キー操作、リロードを重点的に`

## 気をつけること

- ほかの3ファイルは、マージされるまで中身が空で、呼ぶとエラーになります。画面の確認は最後にまとめて行います。
- 「スタート」ボタンを押した瞬間の入力が、待機中のクリックとして扱われ、即フライングになる失敗がよく起きます。

## 完了条件

1. 3人の PR と自分の PR を main にマージする
2. `index.html` をブラウザで開き、`02_SPECIFICATION.md` 10章の V-1〜V-7 を全員で確かめる

## 振り返りで話すこと

- interrogate が見つけた問題と、統合でつまずいた箇所
