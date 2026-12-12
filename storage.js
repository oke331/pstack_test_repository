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
  try {
    const saved = JSON.parse((storage ?? window.localStorage).getItem(STORAGE_KEY));
    return {
      bestAverage: parseBestScore(saved?.bestAverage),
      bestSingle: parseBestScore(saved?.bestSingle),
    };
  } catch {
    return { bestAverage: null, bestSingle: null };
  }
}

/**
 * 今までのベストと今回の集計を比べ、小さいほうを採った新しい Best を返す（純粋関数）。
 * @param {Best} best
 * @param {{ average: number, fastest: number }} summary
 * @returns {Best}
 */
function updateBest(best, summary) {
  return {
    bestAverage: pickBestScore(best.bestAverage, summary.average),
    bestSingle: pickBestScore(best.bestSingle, summary.fastest),
  };
}

/**
 * ベスト記録を保存する。失敗しても例外を投げない。
 * @param {Best} best
 * @param {Storage} [storage] 省略時は window.localStorage（テストで差し替える）
 * @returns {boolean} 保存できたら true
 */
function saveBest(best, storage) {
  try {
    const { bestAverage, bestSingle } = best;
    (storage ?? window.localStorage).setItem(STORAGE_KEY, JSON.stringify({ bestAverage, bestSingle }));
    return true;
  } catch {
    return false;
  }
}

// 他ファイルとトップレベルの名前を共有するため、補助関数にも Best を含む名前を付ける。
function parseBestScore(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function pickBestScore(saved, current) {
  return saved === null ? current : Math.min(saved, current);
}

if (typeof module !== 'undefined') {
  module.exports = { STORAGE_KEY, loadBest, updateBest, saveBest };
}
