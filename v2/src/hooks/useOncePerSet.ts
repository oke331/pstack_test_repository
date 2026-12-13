// 終わったセットごとに 1 回だけ取りに行くフックの共通部分。AI のひとこと（useAiComment）と全体順位（useRanking）が使う。
// どちらもおまけなので、失敗しても「出すものなし」になるだけで例外は投げない。

import { useCallback, useEffect, useRef, useState } from 'react'
import type { GameState, Phase } from '../logic'

/**
 * 取りに行ったものの状態。
 * - loading: そのセットのリクエストの返事を待っている
 * - ready: 返事が届いた
 * - none: 出すものがない（セット中・送らないセット・停止中・回数制限・失敗・タイムアウト・中断）
 */
export type OncePerSetState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: T }
  | { readonly status: 'none' }

/** セットの記録を送り、返事を受け取る。中断・失敗なら null（reject しても none として扱う） */
export type SetRequest<T> = (times: GameState['times'], signal: AbortSignal) => Promise<T | null>

export interface UseOncePerSetResult<T> {
  readonly state: OncePerSetState<T>
  /** 進行中の取得を中断し、表示中のものを消す。新しいセットを始めるときに呼ぶ */
  readonly reset: () => void
}

/** どのセット（times の配列）への返事か。value が null なら「出すものなし」 */
interface Answer<T> {
  readonly times: GameState['times']
  readonly value: T | null
}

const ALWAYS = (): boolean => true

/**
 * 状態は保持せず、phase・times と「どのセットへの返事か」から導く。
 * finished に入った最初の描画から loading になり、エフェクトを待つ間に空の一瞬が挟まらない。
 */
function deriveState<T>(
  phase: Phase,
  times: GameState['times'],
  isEligible: boolean,
  answer: Answer<T> | null,
): OncePerSetState<T> {
  if (phase !== 'finished' || !isEligible) return { status: 'none' }
  if (answer?.times !== times) return { status: 'loading' }
  return answer.value === null ? { status: 'none' } : { status: 'ready', value: answer.value }
}

/**
 * phase が 'finished' になったら、そのセットについて request を 1 回だけ呼ぶ。eligible が false のセットは呼ばずに none。
 * times の配列はセットごとに新しく作られるので、同一性で「取得済み」と「どのセットへの返事か」を判定する。
 * StrictMode のエフェクト二重実行でリクエストを重ねたり、送ったものを中断したりしないよう、
 * 取得のエフェクトはクリーンアップで中断しない。中断は reset（新しいセットの開始）とアンマウントで行う。
 */
export function useOncePerSet<T>(
  phase: Phase,
  times: GameState['times'],
  request: SetRequest<T>,
  eligible: (times: GameState['times']) => boolean = ALWAYS,
): UseOncePerSetResult<T> {
  const [answer, setAnswer] = useState<Answer<T> | null>(null)
  const requestedTimesRef = useRef<GameState['times'] | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const isEligible = eligible(times)

  useEffect(() => {
    if (phase !== 'finished' || !isEligible || requestedTimesRef.current === times) return
    requestedTimesRef.current = times
    const controller = new AbortController()
    controllerRef.current = controller
    void request(times, controller.signal)
      .catch(() => null)
      .then((value) => {
        // 中断済み＝古いセットへの返事。遅れて届いても使わない
        if (!controller.signal.aborted) setAnswer({ times, value })
      })
  }, [phase, times, isEligible, request])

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
    // 中断したセットは「出すものなし」にする（読み込み中のまま残さない）
    setAnswer({ times: requestedTimesRef.current ?? [], value: null })
  }, [])

  return { state: deriveState(phase, times, isEligible, answer), reset }
}
