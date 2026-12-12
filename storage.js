// 担当: HORIUCHI（storage.js）。指示書は tasks/HORIUCHI.md
// ベスト記録の読み込み・更新・保存。
// 関数名・引数・戻り値の形は 4 人の約束。変えるときは全員に相談する。

const STORAGE_KEY = 'reaction-game:best';

/**
 * @typedef {{ bestAverage: number|null, bestSingle: number|null }} Best
 */

/**
 * 保存済みのベスト記録を返す。
 * 保存なし・壊れた値・localStorage が使えない場合も例外を投げず、該当項目を null で返す。
 * @param {Storage} [storage] 省略時は window.localStorage（テストで差し替える）
 * @returns {Best}
 */
function loadBest(storage) {
  throw new Error('未実装: loadBest');
}

/**
 * 今までのベストと今回の集計を比べ、小さいほうを採った新しい Best を返す（純粋関数）。
 * @param {Best} best
 * @param {{ average: number, fastest: number }} summary
 * @returns {Best}
 */
function updateBest(best, summary) {
  throw new Error('未実装: updateBest');
}

/**
 * ベスト記録を保存する。失敗しても例外を投げない。
 * @param {Best} best
 * @param {Storage} [storage] 省略時は window.localStorage（テストで差し替える）
 * @returns {boolean} 保存できたら true
 */
function saveBest(best, storage) {
  throw new Error('未実装: saveBest');
}

if (typeof module !== 'undefined') {
  module.exports = { STORAGE_KEY, loadBest, updateBest, saveBest };
}
