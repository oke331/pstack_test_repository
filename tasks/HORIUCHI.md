# HORIUCHI さんの担当: ベスト記録の保存（storage.js）

## 担当

- ファイル: `storage.js`、`tests/storage.test.js`
- ブランチ: `feat/storage`
- ほかのファイルは触りません。

## 試すスキル

1. `/pstack:tdd` で、テストを先に書いてから `storage.js` を実装します。
   - 例: `/pstack:tdd storage.js の JSDoc の約束どおりに loadBest・updateBest・saveBest を実装して`
2. `/pstack:interrogate` で、できあがった実装を「壊しに来る」レビューにかけます。
   - 例: `/pstack:interrogate storage.js を壊して。保存できない環境、壊れた保存データ、初回プレイを重点的に`
   - interrogate は名前を打ったときだけ動くスキルです。

## 変えてはいけない約束

`storage.js` に書かれた関数名・引数・戻り値の形（JSDoc）は、OKE さんの画面側が使います。変えたいときは全員に相談してください。

## 完了条件

1. `node --test tests/*.test.js` が通る
2. interrogate で見つかった問題を直すか、直さない理由を PR に書く
3. `feat/storage` を push して PR を出す

## 振り返りで話すこと

- interrogate が見つけた穴と、それが本当に穴だったか
