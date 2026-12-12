// 担当: SHINODA（logic.js）。指示書は tasks/SHINODA.md
// 状態遷移と集計。DOM・タイマー・localStorage には触らない純粋関数だけを置く。
// 関数名・引数・戻り値の形は 4 人の約束。変えるときは全員に相談する。

const ROUNDS_PER_SET = 5;

/**
 * @typedef {'idle'|'waiting'|'go'|'roundResult'|'foul'|'finished'} Phase
 * @typedef {{ phase: Phase, times: number[], goAt: number|null, lastMs: number|null }} GameState
 * @typedef {{ type: 'START' } | { type: 'GO', at: number } | { type: 'PRESS', at: number }} GameEvent
 * @typedef {{ average: number, fastest: number }} Summary
 */

/**
 * 最初の状態を返す。
 * @returns {GameState} phase は 'idle'、times は空配列、goAt と lastMs は null
 */
function initialState() {
  throw new Error('未実装: initialState');
}

/**
 * 次の状態を返す。引数の state は書き換えず、必ず新しいオブジェクトを返す。
 * 遷移の考え方は 02_SPECIFICATION.md 2章を参照。表にない組み合わせでは state をそのまま返す。
 * @param {GameState} state
 * @param {GameEvent} event
 * @returns {GameState}
 */
function next(state, event) {
  throw new Error('未実装: next');
}

/**
 * 1 セットの記録を集計する。
 * @param {number[]} times 1 件以上
 * @returns {Summary} average は四捨五入した整数、fastest は最小値
 */
function summarize(times) {
  throw new Error('未実装: summarize');
}

if (typeof module !== 'undefined') {
  module.exports = { ROUNDS_PER_SET, initialState, next, summarize };
}
