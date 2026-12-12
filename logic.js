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
  return { phase: 'idle', times: [], goAt: null, lastMs: null };
}

/**
 * 次の状態を返す。引数の state は書き換えず、必ず新しいオブジェクトを返す。
 * 遷移の考え方は 02_SPECIFICATION.md 2章を参照。表にない組み合わせでは state をそのまま返す。
 * @param {GameState} state
 * @param {GameEvent} event
 * @returns {GameState}
 */
function next(state, event) {
  switch (`${state.phase}:${event.type}`) {
    case 'idle:START':
    case 'finished:START':
      return { ...initialState(), phase: 'waiting' };
    case 'waiting:GO':
      return { ...state, phase: 'go', goAt: event.at };
    case 'waiting:PRESS':
      return { ...state, phase: 'foul', goAt: null };
    case 'go:PRESS': {
      const ms = Math.max(0, Math.round(event.at - state.goAt));
      const times = [...state.times, ms];
      const phase = times.length >= ROUNDS_PER_SET ? 'finished' : 'roundResult';
      return { ...state, phase, times, goAt: null, lastMs: ms };
    }
    case 'roundResult:PRESS':
    case 'foul:PRESS':
      return { ...state, phase: 'waiting' };
    default:
      return state;
  }
}

/**
 * 1 セットの記録を集計する。
 * @param {number[]} times 1 件以上
 * @returns {Summary} average は四捨五入した整数、fastest は最小値
 */
function summarize(times) {
  const total = times.reduce((sum, ms) => sum + ms, 0);
  return { average: Math.round(total / times.length), fastest: Math.min(...times) };
}

if (typeof module !== 'undefined') {
  module.exports = { ROUNDS_PER_SET, initialState, next, summarize };
}
