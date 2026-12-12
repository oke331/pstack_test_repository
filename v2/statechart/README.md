# 状態遷移の検証（/pstack:statechart）

`logic.js` を実装する前に、ゲームの状態遷移を TLA+ で書き、TLC で検証しました。

- 結果: 21 状態・26 ステップを調べ、次の5つのルールがすべて成り立ちました。
  - `CountInRange`: 記録の件数は 0〜5 件
  - `FinishedExactlyAtFive`: 結果画面になるのは、ちょうど5件そろったときだけ
  - `NoTimerOutsideWaiting`: 待機中以外で待機タイマーが動いていない
  - `FoulKeepsCount`: フライングしても回数は進まない
  - `NoDeadlock`: どの画面からも次に進める
- 前提: `NoTimerOutsideWaiting` は「フライングしたら `app.js` が `scheduleGo` の取り消し関数を呼ぶ」前提で成り立ちます。取り消さないと、古いタイマーが次の回の待機中に鳴り、合図が早く出ます。
- 図: `chart.mmd`（Mermaid）

再実行:

```sh
<pstack>/skills/statechart/scripts/statechart Reaction.tla --config Reaction.cfg --view view.ts --out out
```
