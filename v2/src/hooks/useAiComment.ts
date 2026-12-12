// 結果画面の AI のひとことを取ってくるフック。仕様は 02_SPECIFICATION.md 9章。
// AI コメントはおまけなので、失敗しても「コメントなし」になるだけで例外は投げない。

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchComment } from '../api/comment'
import type { GameState, Phase } from '../logic'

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

/** どのセット（times の配列）への返事か。返事が null なら「コメントなし」 */
interface Answer {
  readonly times: GameState['times']
  readonly text: string | null
}

const LOADING: AiCommentState = { status: 'loading' }
const NONE: AiCommentState = { status: 'none' }

/**
 * 状態は保持せず、phase・times と「どのセットへの返事か」から導く。
 * finished に入った最初の描画から loading になり、エフェクトを待つ間に空の一瞬が挟まらない。
 */
function deriveState(phase: Phase, times: GameState['times'], answer: Answer | null): AiCommentState {
  if (phase !== 'finished') return NONE
  if (answer?.times !== times) return LOADING
  const text = answer.text
  return text === null || text.trim() === '' ? NONE : { status: 'ready', text }
}

/**
 * phase が 'finished' になったら、そのセットのコメントを 1 回だけ取りに行く。
 * times の配列はセットごとに新しく作られるので、同一性で「取得済み」と「どのセットへの返事か」を判定する。
 * StrictMode のエフェクト二重実行でリクエストを重ねたり、送ったものを中断したりしないよう、
 * 取得のエフェクトはクリーンアップで中断しない。中断は reset（新しいセットの開始）とアンマウントで行う。
 */
export function useAiComment(phase: Phase, times: GameState['times']): UseAiCommentResult {
  const [answer, setAnswer] = useState<Answer | null>(null)
  const requestedTimesRef = useRef<GameState['times'] | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (phase !== 'finished' || requestedTimesRef.current === times) return
    requestedTimesRef.current = times
    const controller = new AbortController()
    controllerRef.current = controller
    void fetchComment(times, controller.signal)
      .catch(() => null)
      .then((text) => {
        // 中断済み＝古いセットへの返事。遅れて届いても使わない
        if (!controller.signal.aborted) setAnswer({ times, text })
      })
  }, [phase, times])

  // アンマウントで中断する。StrictMode の模擬アンマウントはすぐ再マウントされるので、
  // 中断はマイクロタスクまで待ち、その時点でまだ外れているときだけ行う。
  const mountedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      queueMicrotask(() => {
        if (!mountedRef.current) controllerRef.current?.abort()
      })
    }
  }, [])

  const reset = useCallback(() => {
    controllerRef.current?.abort()
    controllerRef.current = null
    // 中断したセットは「コメントなし」にする（読み込み中のまま残さない）
    setAnswer({ times: requestedTimesRef.current ?? [], text: null })
  }, [])

  return { comment: deriveState(phase, times, answer), reset }
}
