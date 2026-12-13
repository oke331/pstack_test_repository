// 結果画面の全体順位を取ってくるフック。仕様は 02_SPECIFICATION.md 12章。
// 終わったセットを 1 回だけ送り（useOncePerSet）、順位と全セット数を受け取る。失敗しても「順位なし」になるだけ。

import { submitScore } from '../api/score'
import type { GameState, Phase } from '../logic'
import { isPlausibleSet } from '../ranking'
import { useOncePerSet } from './useOncePerSet'

/**
 * 結果画面の全体順位の状態。
 * - loading: そのセットの返事を待っている
 * - ready: 順位（1 以上 total 以下）と全セット数（このセットを含む）が届いた
 * - none: 出すものがない（セット中・範囲外の記録を含むセット・停止中の 204・回数制限・失敗・タイムアウト・中断）
 */
export type RankingState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly rank: number; readonly total: number }
  | { readonly status: 'none' }

export interface UseRankingResult {
  readonly ranking: RankingState
  /** 進行中の送信を中断し、表示中の順位を消す。新しいセットを始めるときに呼ぶ */
  readonly reset: () => void
}

/**
 * phase が 'finished' になったら、そのセットを 1 回だけ送る。
 * 範囲外の記録（src/ranking.ts）を含むセットは Worker が断るので、送らずに none（読み込み中も出さない）
 */
export function useRanking(phase: Phase, times: GameState['times']): UseRankingResult {
  const { state, reset } = useOncePerSet(phase, times, submitScore, isPlausibleSet)
  if (state.status !== 'ready') return { ranking: state, reset }
  return { ranking: { status: 'ready', rank: state.value.rank, total: state.value.total }, reset }
}
