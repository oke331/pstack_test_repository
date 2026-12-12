// 結果画面の AI のひとことを取ってくるフック。仕様は 02_SPECIFICATION.md 9章。
// AI コメントはおまけなので、失敗しても null のまま（fetchComment は例外を投げない）。

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchComment } from '../api/comment'
import type { GameState, Phase } from '../logic'

export interface UseAiCommentResult {
  /** 今のセットのコメント。まだ届いていない・失敗・AI 停止中は null */
  readonly comment: string | null
  /** 進行中の取得を中断し、表示中のコメントを消す。新しいセットを始めるときに呼ぶ */
  readonly reset: () => void
}

/**
 * phase が 'finished' になったら、そのセットのコメントを 1 回だけ取りに行く。
 * times の配列はセットごとに新しく作られるので、同一性で「取得済み」を判定する。
 * StrictMode のエフェクト二重実行でリクエストを重ねたり、送ったものを中断したりしないよう、
 * 取得のエフェクトはクリーンアップで中断しない。中断は reset（新しいセットの開始）とアンマウントで行う。
 */
export function useAiComment(phase: Phase, times: GameState['times']): UseAiCommentResult {
  const [comment, setComment] = useState<string | null>(null)
  const requestedTimesRef = useRef<GameState['times'] | null>(null)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (phase !== 'finished' || requestedTimesRef.current === times) return
    requestedTimesRef.current = times
    const controller = new AbortController()
    controllerRef.current = controller
    void fetchComment(times, controller.signal).then((text) => {
      // 中断済み＝古いセットへの返事。遅れて届いても使わない
      if (!controller.signal.aborted) setComment(text)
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
    setComment(null)
  }, [])

  return { comment, reset }
}
