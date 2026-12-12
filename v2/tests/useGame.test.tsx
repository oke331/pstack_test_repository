// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGame } from '../src/hooks/useGame'
import { ROUNDS_PER_SET } from '../src/logic'
import { STORAGE_KEY } from '../src/storage'
import { MAX_DELAY_MS } from '../src/timer'

type FrameCallback = (at: number) => void

let frames: Map<number, FrameCallback>
let nextHandle: number
let requestedFrames: number

/** 待っている rAF コールバックを、指定した時刻で全部実行する。 */
const flushFrames = (at: number) =>
  act(() => {
    const pending = [...frames.values()]
    frames.clear()
    pending.forEach((cb) => cb(at))
  })

/** 待機時間の上限まで進める。満了したタイマーはフレームを要求する。 */
const waitOut = () =>
  act(() => {
    vi.advanceTimersByTime(MAX_DELAY_MS)
  })

const renderGame = () => renderHook(() => useGame(), { wrapper: StrictMode })

type Game = ReturnType<typeof renderGame>['result']

/** waiting から 1 回分を遊ぶ。GO の時刻を goAt、押した時刻を goAt + ms にする。 */
const playRound = (result: Game, goAt: number, ms: number) => {
  waitOut()
  flushFrames(goAt)
  act(() => result.current.press(goAt + ms))
}

/** idle / finished から 1 セットを遊び切る。 */
const playSet = (result: Game, times: readonly number[]) => {
  act(() => result.current.start())
  times.forEach((ms, i) => {
    playRound(result, 10_000 * (i + 1), ms)
    if (i < times.length - 1) act(() => result.current.press(10_000 * (i + 1) + ms + 500))
  })
}

const setItemCalls = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(([key]) => key === STORAGE_KEY).length

beforeEach(() => {
  vi.useFakeTimers()
  frames = new Map()
  nextHandle = 1
  requestedFrames = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameCallback) => {
    requestedFrames += 1
    const handle = nextHandle++
    frames.set(handle, cb)
    return handle
  })
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => frames.delete(handle))
  window.localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('useGame', () => {
  it('starts idle with no summary and an empty best', () => {
    const { result } = renderGame()

    expect(result.current.state.phase).toBe('idle')
    expect(result.current.summary).toBeNull()
    expect(result.current.best).toEqual({ bestAverage: null, bestSingle: null })
  })

  it('does not schedule a timer outside waiting', () => {
    renderGame()

    waitOut()

    expect(requestedFrames).toBe(0)
  })

  it('fires GO exactly once per round under StrictMode, with the rAF timestamp as goAt', () => {
    const { result } = renderGame()
    act(() => result.current.start())

    waitOut()
    expect(requestedFrames).toBe(1)
    flushFrames(1234.5)

    expect(result.current.state.phase).toBe('go')
    expect(result.current.state.goAt).toBe(1234.5)

    waitOut()
    expect(requestedFrames).toBe(1)
  })

  it('measures the reaction time from goAt to the press timestamp', () => {
    const { result } = renderGame()
    act(() => result.current.start())

    playRound(result, 1000, 245.6)

    expect(result.current.state.phase).toBe('roundResult')
    expect(result.current.state.lastMs).toBe(246)
  })

  it('cancels the pending timer on a foul so no stale GO arrives (V-10)', () => {
    const { result } = renderGame()
    act(() => result.current.start())

    act(() => result.current.press(500))
    expect(result.current.state.phase).toBe('foul')
    waitOut()
    waitOut()

    expect(requestedFrames).toBe(0)
    expect(result.current.state.phase).toBe('foul')
    expect(result.current.state.times).toEqual([])
  })

  it('cancels a frame already requested when the phase leaves waiting', () => {
    const { result } = renderGame()
    act(() => result.current.start())
    waitOut()
    expect(frames.size).toBe(1)

    act(() => result.current.press(500))

    expect(frames.size).toBe(0)
    expect(result.current.state.phase).toBe('foul')
  })

  it('schedules a fresh timer when retrying after a foul', () => {
    const { result } = renderGame()
    act(() => result.current.start())
    act(() => result.current.press(500))

    act(() => result.current.press(600))
    expect(result.current.state.phase).toBe('waiting')
    waitOut()
    flushFrames(7000)

    expect(requestedFrames).toBe(1)
    expect(result.current.state.phase).toBe('go')
  })

  it('cancels the timer on unmount', () => {
    const { result, unmount } = renderGame()
    act(() => result.current.start())

    unmount()
    waitOut()

    expect(requestedFrames).toBe(0)
  })

  it('loads the saved best record on mount and does not re-read it on rerender', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ bestAverage: 250, bestSingle: 180 }))
    const getItem = vi.spyOn(Storage.prototype, 'getItem')

    const { result, rerender } = renderGame()
    const readsOnMount = getItem.mock.calls.length
    rerender()
    act(() => result.current.start())

    expect(result.current.best).toEqual({ bestAverage: 250, bestSingle: 180 })
    expect(readsOnMount).toBeGreaterThan(0)
    expect(getItem.mock.calls.length).toBe(readsOnMount)
  })

  it('summarizes and saves the best record exactly once per finished set', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { result, rerender } = renderGame()

    playSet(result, [300, 200, 250, 350, 400])

    expect(result.current.state.phase).toBe('finished')
    expect(result.current.state.times).toHaveLength(ROUNDS_PER_SET)
    expect(result.current.summary).toEqual({ average: 300, fastest: 200 })
    expect(result.current.best).toEqual({ bestAverage: 300, bestSingle: 200 })
    expect(setItemCalls(setItem)).toBe(1)

    rerender()
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(setItemCalls(setItem)).toBe(1)
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')).toEqual({
      bestAverage: 300,
      bestSingle: 200,
    })
  })

  it('START from finished begins a new set, and the next set saves once more', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { result } = renderGame()
    playSet(result, [300, 200, 250, 350, 400])

    act(() => result.current.start())
    expect(result.current.state.phase).toBe('waiting')
    expect(result.current.state.times).toEqual([])
    expect(result.current.summary).toBeNull()

    for (let i = 0; i < ROUNDS_PER_SET; i += 1) {
      playRound(result, 100_000 * (i + 1), 150)
      if (i < ROUNDS_PER_SET - 1) act(() => result.current.press(100_000 * (i + 1) + 900))
    }

    expect(result.current.state.phase).toBe('finished')
    expect(setItemCalls(setItem)).toBe(2)
    expect(result.current.best).toEqual({ bestAverage: 150, bestSingle: 150 })
  })

  it('keeps the better saved record when the new set is slower', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ bestAverage: 100, bestSingle: 90 }))
    const { result } = renderGame()

    playSet(result, [300, 200, 250, 350, 400])

    expect(result.current.best).toEqual({ bestAverage: 100, bestSingle: 90 })
  })

  it('keeps a better record saved by another tab after mount (R2)', () => {
    const { result } = renderGame()
    // 別タブがマウント後に、より良い記録を保存した
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ bestAverage: 200, bestSingle: 150 }))

    playSet(result, [250, 250, 250, 250, 250])

    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')).toEqual({
      bestAverage: 200,
      bestSingle: 150,
    })
    expect(result.current.best).toEqual({ bestAverage: 200, bestSingle: 150 })
  })

  it('omits the best record display when saving fails (spec 8, R3)', () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ bestAverage: 400, bestSingle: 380 }))
    const { result } = renderGame()
    expect(result.current.best).toEqual({ bestAverage: 400, bestSingle: 380 })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })

    playSet(result, [300, 200, 250, 350, 400])

    expect(result.current.state.phase).toBe('finished')
    expect(result.current.summary).toEqual({ average: 300, fastest: 200 })
    expect(result.current.best).toEqual({ bestAverage: null, bestSingle: null })
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'ignores a press with a non-finite timestamp (%s)',
    (at) => {
      const { result } = renderGame()
      act(() => result.current.start())
      waitOut()
      flushFrames(1000)

      act(() => result.current.press(at))
      expect(result.current.state.phase).toBe('go')
      expect(result.current.state.times).toEqual([])

      act(() => result.current.press(1200))
      expect(result.current.state.lastMs).toBe(200)
    },
  )

  it('ignores a non-finite press while waiting (no foul)', () => {
    const { result } = renderGame()
    act(() => result.current.start())

    act(() => result.current.press(Number.NaN))

    expect(result.current.state.phase).toBe('waiting')
  })
})

describe('useGame GO commit timing (R1)', () => {
  function PhaseProbe() {
    const { state, start } = useGame()
    return (
      <button type="button" data-testid="phase" onClick={start}>
        {state.phase}
      </button>
    )
  }

  it('shows go in the DOM within the same rAF callback that fires GO', () => {
    const { getByTestId } = render(
      <StrictMode>
        <PhaseProbe />
      </StrictMode>,
    )
    const phase = getByTestId('phase')
    act(() => phase.click())
    waitOut()
    expect(phase.textContent).toBe('waiting')
    expect(frames.size).toBe(1)

    // act() の外で rAF を実行し、同じ tick のうちに DOM を読む。
    // act で包むと描画が同期で流れ、本番の「次のフレームまで緑が出ない」問題が隠れる。
    const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    const previous = actEnv.IS_REACT_ACT_ENVIRONMENT
    actEnv.IS_REACT_ACT_ENVIRONMENT = false
    let shownInFrame: string | null = null
    try {
      const pending = [...frames.values()]
      frames.clear()
      pending.forEach((cb) => {
        cb(1000)
        shownInFrame = phase.textContent
      })
    } finally {
      actEnv.IS_REACT_ACT_ENVIRONMENT = previous
    }

    expect(shownInFrame).toBe('go')
  })
})
