// 担当: SHINODA（logic.ts）。指示書は tasks/SHINODA.md
// 状態遷移と集計。DOM・タイマー・localStorage には触らない純粋関数だけを置く。
// 関数名・引数・戻り値の形は 4 人の約束。変えるときは全員に相談する。

export const ROUNDS_PER_SET = 5

export type Phase = 'idle' | 'waiting' | 'go' | 'roundResult' | 'foul' | 'finished'

export interface GameState {
  phase: Phase
  times: readonly number[]
  goAt: number | null
  lastMs: number | null
}

export type GameEvent = { type: 'START' } | { type: 'GO'; at: number } | { type: 'PRESS'; at: number }

export interface Summary {
  average: number
  fastest: number
}

/** 時刻を持つイベント。switch のキーが文字列なので TypeScript が絞り込めず、ここで型を明示する。 */
type TimedEvent = Extract<GameEvent, { at: number }>

/**
 * 最初の状態を返す。
 * @returns phase は 'idle'、times は空配列、goAt と lastMs は null
 */
export function initialState(): GameState {
  return { phase: 'idle', times: [], goAt: null, lastMs: null }
}

/**
 * 次の状態を返す。引数の state は書き換えず、必ず新しいオブジェクトを返す。
 * 遷移の考え方は 02_SPECIFICATION.md 2章を参照。表にない組み合わせでは state をそのまま返す。
 */
export function next(state: GameState, event: GameEvent): GameState {
  switch (`${state.phase}:${event.type}`) {
    case 'idle:START':
    case 'finished:START':
      return { ...initialState(), phase: 'waiting' }
    case 'waiting:GO':
      return { ...state, phase: 'go', goAt: (event as TimedEvent).at }
    case 'waiting:PRESS':
      return { ...state, phase: 'foul', goAt: null }
    case 'go:PRESS': {
      // phase が 'go' のとき goAt は必ず数値（waiting:GO で入る）
      const ms = Math.max(0, Math.round((event as TimedEvent).at - (state.goAt as number)))
      const times = [...state.times, ms]
      const phase = times.length >= ROUNDS_PER_SET ? 'finished' : 'roundResult'
      return { ...state, phase, times, goAt: null, lastMs: ms }
    }
    case 'roundResult:PRESS':
    case 'foul:PRESS':
      return { ...state, phase: 'waiting' }
    default:
      return state
  }
}

/**
 * 1 セットの記録を集計する。
 * @param times 1 件以上
 * @returns average は四捨五入した整数、fastest は最小値
 */
export function summarize(times: readonly number[]): Summary {
  const total = times.reduce((sum, ms) => sum + ms, 0)
  return { average: Math.round(total / times.length), fastest: Math.min(...times) }
}
