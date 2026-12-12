# NOBU さんの担当: 待機と計測（timer.js）

## 担当

- ファイル: `timer.js`、`tests/timer.test.js`
- ブランチ: `feat/timer`
- ほかのファイルは触りません。

## 試すスキル

`/pstack:arena` で、複数の実装案を同時に作らせ、一番よい案に他の案の長所を合体させます。

- 例: `/pstack:arena timer.js の JSDoc の約束どおりに randomDelay と scheduleGo を実装し、tests/timer.test.js も書いて。評価軸は「色が変わった瞬間をどれだけ正確に捉えるか」と「取り消しの安全さ」`
- arena は名前を打ったときだけ動くスキルです。上のように `/pstack:arena` から始めてください。

## 変えてはいけない約束

`timer.js` に書かれた関数名・引数・戻り値・定数名（JSDoc）は、OKE さんの画面側が使います。変えたいときは全員に相談してください。

## 完了条件

1. `node --test tests/*.test.js` が通る
2. `feat/timer` を push して PR を出す

## 振り返りで話すこと

- 候補ごとに、計測方法の考え方がどう違ったか
- 最終的にどの案が選ばれ、何が合体されたか

## 補足

arena は既定で Claude と Grok を競わせます。Claude Code では Grok が使えないため、Claude 同士の対戦になります（スキルが自動で切り替えます）。
