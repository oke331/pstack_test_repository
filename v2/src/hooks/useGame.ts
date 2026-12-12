// 状態遷移（logic）・待機タイマー（timer）・ベスト記録（storage）を束ねるフック。
// 仕様は 02_SPECIFICATION.md 4.2 章・8 章。時刻は GO と PRESS のイベントで運び、Date.now() は使わない。

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { initialState, next, summarize, type GameState, type Summary } from '../logic'
import { loadBest, saveBest, updateBest, type Best } from '../storage'
import { scheduleGo } from '../timer'

export interface UseGameResult {
  readonly state: GameState
  /** phase が 'finished' のときだけ集計を返す。それ以外は null */
  readonly summary: Summary | null
  readonly best: Best
  /** START を送る（idle・finished のときだけ遷移する） */
  readonly start: () => void
  /** PRESS を送る。at は押した時刻（event.timeStamp、performance.now と同じ時間軸）。有限でない値は無視する */
  readonly press: (at: number) => void
}

/** 表示しないベスト記録。保存に失敗したときに使う */
const NO_BEST: Best = Object.freeze({ bestAverage: null, bestSingle: null })

export function useGame(): UseGameResult {
  const [state, dispatch] = useReducer(next, undefined, initialState)
  const [best, setBest] = useState<Best>(() => loadBest())
  // 保存済みのセット。times の配列はセットごとに新しく作られるので、同一性で判定する。
  const savedTimesRef = useRef<GameState['times'] | null>(null)

  // NoTimerOutsideWaiting（V-10）: waiting を抜けた瞬間にクリーンアップでタイマーを取り消す。
  // GO は flushSync で同期に確定させ、at のフレームの描画に合図色を間に合わせる（仕様 3 章: goAt は合図色を描画したフレームの時刻）。
  // 通常の dispatch だと rAF 内の更新は後回しにされ、緑が出るのが次のフレーム以降になる。
  useEffect(() => {
    if (state.phase !== 'waiting') return undefined
    return scheduleGo((at) => flushSync(() => dispatch({ type: 'GO', at })))
  }, [state.phase])

  const summary = useMemo(
    () => (state.phase === 'finished' ? summarize(state.times) : null),
    [state.phase, state.times],
  )

  // 1 セットにつき 1 回だけ保存する（StrictMode のエフェクト二重実行でも重ねない）。
  // 比べる相手は保存時点の保存値（別タブの更新を上書きしないため。仕様 8 章「保存値と比べ」）。
  // 保存に失敗したらベスト記録の表示を省く（仕様 8 章）。項目が null なら結果画面は行を出さない。
  useEffect(() => {
    if (summary === null || savedTimesRef.current === state.times) return
    savedTimesRef.current = state.times
    const updated = updateBest(loadBest(), summary)
    setBest(saveBest(updated) ? updated : NO_BEST)
  }, [summary, state.times])

  const start = useCallback(() => dispatch({ type: 'START' }), [])
  const press = useCallback((at: number) => {
    if (!Number.isFinite(at)) return
    dispatch({ type: 'PRESS', at })
  }, [])

  return { state, summary, best, start, press }
}
