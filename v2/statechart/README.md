# 状態遷移の検証（/pstack:statechart）

ゲームの状態遷移を TLA+ で書き、TLC で検証しました。この検証は v1 の `logic.js` を実装する前に行ったもので、v2 にはそのまま持ち込んでいます（`03_STRUCTURE.md` 3章）。v2 の `src/logic.ts` は `logic.js` に型を付けたもので、遷移は変えていないため、結果はそのまま当てはまります。

- 結果: 21 状態・26 ステップを調べ、次の5つのルールがすべて成り立ちました。
  - `CountInRange`: 記録の件数は 0〜5 件
  - `FinishedExactlyAtFive`: 結果画面になるのは、ちょうど5件そろったときだけ
  - `NoTimerOutsideWaiting`: 待機中以外で待機タイマーが動いていない
  - `FoulKeepsCount`: フライングしても回数は進まない
  - `NoDeadlock`: どの画面からも次に進める
- 前提: `NoTimerOutsideWaiting` は「待機中が終わったら `scheduleGo` の取り消し関数を呼ぶ」前提で成り立ちます。v2 では `src/hooks/useGame.ts` が、`phase === 'waiting'` の間だけ `useEffect` で `scheduleGo` を呼び、クリーンアップで取り消します（`02_SPECIFICATION.md` 4.2）。取り消さないと、古いタイマーが次の回の待機中に鳴り、合図が早く出ます。
- 図: `chart.mmd`（Mermaid）

## 仕様を変えるとき

`src/logic.ts` の遷移を変えるときは、先に `Reaction.tla` を直して再検査します（`03_STRUCTURE.md` 3章）。

`v2/statechart/` で再実行します。

```sh
<pstack>/skills/statechart/scripts/statechart Reaction.tla --config Reaction.cfg --view view.ts --out out
```
