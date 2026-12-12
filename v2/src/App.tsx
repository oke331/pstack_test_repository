// 入力（pointerdown・keydown）を useGame に流し、Stage と ResultPanel を切り替える。仕様は 02_SPECIFICATION.md 5章・6章・9章。
// 時刻は event.timeStamp（performance.now と同じ時間軸）を使い、Date.now() は使わない。

import { useCallback, useEffect, type PointerEvent } from 'react'
import { ResultPanel } from './components/ResultPanel'
import { Stage } from './components/Stage'
import { useAiComment } from './hooks/useAiComment'
import { useGame } from './hooks/useGame'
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

  const startSet = useCallback(() => {
    reset()
    start()
  }, [reset, start])

  const handleInput = useCallback(
    (at: number) => {
      if (START_PHASES.has(state.phase)) startSet()
      else press(at)
    },
    [state.phase, startSet, press],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!INPUT_KEYS.has(event.key) || isInteractive(event.target)) return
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
    if (!event.isPrimary || START_PHASES.has(state.phase)) return
    press(event.timeStamp)
  }

  return (
    <div className="play-area" data-testid="play-area" data-phase={state.phase} onPointerDown={onPointerDown}>
      {summary === null ? (
        <Stage state={state} best={best} onStart={startSet} />
      ) : (
        <ResultPanel times={state.times} summary={summary} best={best} comment={comment} onRestart={startSet} />
      )}
    </div>
  )
}
