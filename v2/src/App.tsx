// 入力（pointerdown・keydown）を useGame に流し、Stage と ResultPanel を切り替える。仕様は 02_SPECIFICATION.md 5章・6章・9章・12章。
// 時刻は event.timeStamp（performance.now と同じ時間軸）を使い、Date.now() は使わない。
// 受け付ける入力の条件（左ボタンだけ・修飾キーなし・結果画面の入力無視）は input.ts。

import { useCallback, useEffect, useRef, type PointerEvent } from 'react'
import { ResultPanel } from './components/ResultPanel'
import { Stage } from './components/Stage'
import { useAiComment } from './hooks/useAiComment'
import { useGame } from './hooks/useGame'
import { useRanking } from './hooks/useRanking'
import { hasShortcutModifier, isPrimaryPress, isWithinResultGuard } from './input'
import type { Phase } from './logic'

/** この状態での入力（キー・ボタン）は START、それ以外は PRESS（5章）。画面へのタップはこの状態では受けない */
const START_PHASES: ReadonlySet<Phase> = new Set<Phase>(['idle', 'finished'])

const SPACE = ' '
const INPUT_KEYS: ReadonlySet<string> = new Set([SPACE, 'Enter'])

/** キー操作を自前で持つ要素。ここで押されたキーはその要素に任せる（ボタンの Enter・Space など） */
const INTERACTIVE_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="textbox"]',
].join(', ')

const isInteractive = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null

export function App() {
  const { state, summary, best, start, press } = useGame()
  const { comment, reset } = useAiComment(state.phase, state.times)
  const { ranking, reset: resetRanking } = useRanking(state.phase, state.times)

  // 最後に送った PRESS の時刻。finished のあいだは、セットを終えた PRESS（finished に入った時刻）になる
  const lastPressAtRef = useRef(Number.NEGATIVE_INFINITY)

  const pressAt = useCallback(
    (at: number) => {
      lastPressAtRef.current = at
      press(at)
    },
    [press],
  )

  const startSet = useCallback(() => {
    reset()
    resetRanking()
    start()
  }, [reset, resetRanking, start])

  /** 結果画面からの START。出たばかりの結果画面は、最終回の連打で消さない */
  const restart = useCallback(
    (at: number) => {
      if (isWithinResultGuard(at, lastPressAtRef.current)) return
      startSet()
    },
    [startSet],
  )

  const handleInput = useCallback(
    (at: number) => {
      if (state.phase === 'finished') restart(at)
      else if (state.phase === 'idle') startSet()
      else pressAt(at)
    },
    [state.phase, restart, startSet, pressAt],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!INPUT_KEYS.has(event.key) || hasShortcutModifier(event) || isInteractive(event.target)) return
      // 押しっぱなしの Space でもページが動かないよう、repeat の判定より先に止める
      if (event.key === SPACE) event.preventDefault()
      if (event.repeat) return
      handleInput(event.timeStamp)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleInput])

  // 画面へのタップは PRESS だけ。idle・finished では受けず、新しいセットはボタン（click）とキーで始める。
  // 1 画面に収まらないときに、スクロールを始めた指で START しないため（スクロールかどうかは pointerdown の時点では分からない）
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!isPrimaryPress(event) || START_PHASES.has(state.phase)) return
    pressAt(event.timeStamp)
  }

  return (
    <div className="play-area" data-testid="play-area" data-phase={state.phase} onPointerDown={onPointerDown}>
      {summary === null ? (
        <Stage state={state} best={best} onStart={startSet} />
      ) : (
        <ResultPanel times={state.times} summary={summary} best={best} comment={comment} ranking={ranking} onRestart={restart} />
      )}
    </div>
  )
}
