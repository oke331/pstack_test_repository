// 結果画面の AI のひとことを取ってくるフック。仕様は 02_SPECIFICATION.md 9章。
// AI コメントはおまけなので、失敗しても「コメントなし」になるだけで例外は投げない。
// 1 セットに 1 回だけ取りに行く仕組み（StrictMode・中断）は useOncePerSet が受け持つ。

import { fetchComment } from '../api/comment'
import type { GameState, Phase } from '../logic'
import { useOncePerSet } from './useOncePerSet'

/**
 * 結果画面のコメント欄の状態。
 * - loading: そのセットのリクエストの返事を待っている
 * - ready: コメントが届いた（空白だけの文は届かなかった扱い）
 * - none: 出すものがない（セット中・AI 停止中の 204・回数制限・失敗・タイムアウト・中断）
 */
export type AiCommentState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly text: string }
  | { readonly status: 'none' }

export interface UseAiCommentResult {
  /** 今のセットのコメント欄の状態 */
  readonly comment: AiCommentState
  /** 進行中の取得を中断し、表示中のコメントを消す。新しいセットを始めるときに呼ぶ */
  readonly reset: () => void
}

const NONE: AiCommentState = { status: 'none' }

/** phase が 'finished' になったら、そのセットのコメントを 1 回だけ取りに行く */
export function useAiComment(phase: Phase, times: GameState['times']): UseAiCommentResult {
  const { state, reset } = useOncePerSet(phase, times, fetchComment)
  if (state.status !== 'ready') return { comment: state, reset }
  const text = state.value
  return { comment: text.trim() === '' ? NONE : { status: 'ready', text }, reset }
}
