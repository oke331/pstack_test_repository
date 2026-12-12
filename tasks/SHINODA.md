# SHINODA さんの担当: 状態遷移（logic.js）

## 担当

- ファイル: `logic.js`、`tests/logic.test.js`
- ブランチ: `feat/logic`
- ほかのファイルは触りません。

## 試すスキル

1. `/pstack:statechart` で、ゲームの状態遷移を検証して図にします。
   - 例: `/pstack:statechart 02_SPECIFICATION.md の2章の状態遷移を検証して`
   - フライングや5回目の終了で、おかしな経路がないかを見ます。
2. `/pstack:tdd` で、テストを先に書いてから `logic.js` を実装します。
   - 例: `/pstack:tdd logic.js の JSDoc の約束どおりに next と summarize を実装して`

## 変えてはいけない約束

`logic.js` に書かれた関数名・引数・戻り値の形（JSDoc）は、ほかの3人が使います。変えたいときは全員に相談してください。遷移の細かい判断は、スキルに考えさせてください。

## 完了条件

1. `node --test tests/*.test.js` が通る
2. `feat/logic` を push して PR を出す

## 振り返りで話すこと

- statechart の図や指摘で、気づいたことがあったか
- tdd がどんなテストを先に書いたか

## 事前準備

`/pstack:statechart` は初回に TLA+ の検証ツール（TLC）と Java を mise で入れ、ネットにつなぎます。動かないときは `/pstack:architect` に切り替えてください。
