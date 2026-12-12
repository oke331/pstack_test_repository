const names = {
  idle: "スタート画面",
  waiting: "赤：待って…",
  go: "緑：今！",
  roundResult: "今回のタイム表示",
  foul: "フライング！",
  finished: "結果：平均と最速",
};
export const title = "反応速度ゲーム（5回で1セット）";
export const state = (v) => names[v.phase];
export const group = (v) => (v.phase === "foul" ? "失格" : v.phase === "finished" ? "終了" : "プレイ中");
export const colors = { 失格: "orange", 終了: "teal", プレイ中: "blue" };
export const step = (action, from, to) => {
  switch (action) {
    case "YouPressStart": return "スタートを押す";
    case "SignalShows": return "1〜4秒たって色が変わる";
    case "StaleTimerFires": return "古いタイマーが鳴る";
    case "YouPressTooEarly": return "色が変わる前に押す";
    case "YouPressOnSignal": return to.phase === "finished" ? "押す [5回目]" : "押す [1〜4回目]";
    case "YouPressToContinue": return "押して次へ";
    default: return action;
  }
};
