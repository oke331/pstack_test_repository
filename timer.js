// 担当: NOBU（timer.js）。指示書は tasks/NOBU.md
// 待機時間の決定と、合図（色が変わる瞬間）の時刻取得。
// 関数名・引数・戻り値の形は 4 人の約束。変えるときは全員に相談する。

const MIN_DELAY_MS = 1000;
const MAX_DELAY_MS = 4000;

/**
 * 待機時間をランダムに決める。
 * @param {() => number} [random] 0 以上 1 未満を返す関数。省略時は Math.random（テストで差し替える）
 * @returns {number} MIN_DELAY_MS 以上 MAX_DELAY_MS 未満のミリ秒
 */
function randomDelay(random = Math.random) {
  throw new Error('未実装: randomDelay');
}

/**
 * randomDelay() ミリ秒待ち、その次のフレームで onGo(at) を 1 回だけ呼ぶ。
 * onGo は requestAnimationFrame のコールバック内で呼ぶ。
 * at はそのコールバックの引数（performance.now と同じ時間軸のミリ秒）。
 * @param {(at: number) => void} onGo
 * @returns {() => void} 取り消し関数。呼んだ後は onGo が呼ばれない。何回呼んでも安全。
 */
function scheduleGo(onGo) {
  throw new Error('未実装: scheduleGo');
}

if (typeof module !== 'undefined') {
  module.exports = { MIN_DELAY_MS, MAX_DELAY_MS, randomDelay, scheduleGo };
}
