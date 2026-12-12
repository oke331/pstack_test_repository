// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../src/App'
import { MAX_DELAY_MS } from '../src/timer'

// 入力が START / PRESS のどちらに何回流れたかを数えるため、useGame の start・press を包む。
const spies = vi.hoisted(() => ({ start: vi.fn(), press: vi.fn(), fetchComment: vi.fn() }))

vi.mock('../src/hooks/useGame', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/hooks/useGame')>()
  return {
    useGame: () => {
      const game = actual.useGame()
      return {
        ...game,
        start: () => {
          spies.start()
          game.start()
        },
        press: (at: number) => {
          spies.press(at)
          game.press(at)
        },
      }
    },
  }
})

vi.mock('../src/api/comment', () => ({ fetchComment: spies.fetchComment }))

type FrameCallback = (at: number) => void

let frames: Map<number, FrameCallback>
let nextHandle: number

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

/** 時刻つきのイベントを作る。jsdom の timeStamp は Date 由来なので上書きする。 */
const withTimeStamp = <E extends Event>(event: E, at: number): E => {
  Object.defineProperty(event, 'timeStamp', { value: at })
  return event
}

const pointerDown = (target: Element, at: number, isPrimary = true) =>
  act(() => {
    fireEvent(target, withTimeStamp(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, isPrimary }), at))
  })

const keyDown = (target: EventTarget, key: string, at: number, repeat = false) => {
  const event = withTimeStamp(new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true }), at)
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

const playArea = () => screen.getByTestId('play-area')
const phase = () => playArea().dataset.phase

/** 新しいセットを始めるボタン（idle の「スタート」、結果画面の「もう一度」）を押す。指で押したときと同じく pointerdown → click の順に送る */
const pressStartButton = (at: number) => {
  const button = screen.getByRole('button', { name: /^(スタート|もう一度)$/ })
  pointerDown(button, at)
  act(() => {
    fireEvent.click(button)
  })
}

/** 合図を出し、goAt + ms の時刻で押す。 */
const playRound = (goAt: number, ms: number) => {
  waitOut()
  flushFrames(goAt)
  pointerDown(playArea(), goAt + ms)
}

/** idle / finished からボタンで始め、以降は画面のタップだけで 1 セットを遊び切る。 */
const playSet = (times: readonly number[]) => {
  pressStartButton(1)
  times.forEach((ms, i) => {
    const goAt = 10_000 * (i + 1)
    playRound(goAt, ms)
    if (i < times.length - 1) pointerDown(playArea(), goAt + ms + 500)
  })
}

const renderApp = () =>
  render(
    <StrictMode>
      <MantineProvider>
        <App />
      </MantineProvider>
    </StrictMode>,
  )

interface PendingComment {
  readonly signal: AbortSignal
  readonly resolve: (comment: string | null) => void
}

let pending: PendingComment[]

beforeAll(() => {
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList
})

beforeEach(() => {
  vi.useFakeTimers()
  frames = new Map()
  nextHandle = 1
  vi.stubGlobal('requestAnimationFrame', (cb: FrameCallback) => {
    const handle = nextHandle++
    frames.set(handle, cb)
    return handle
  })
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => frames.delete(handle))
  window.localStorage.clear()
  spies.start.mockClear()
  spies.press.mockClear()
  pending = []
  spies.fetchComment.mockReset()
  spies.fetchComment.mockImplementation(
    (_times: readonly number[], signal: AbortSignal) =>
      new Promise<string | null>((resolve) => {
        pending.push({ signal, resolve })
      }),
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('App: pointer input', () => {
  // R3: 1 画面に収まらない idle でスクロールを始めた指が START にならないよう、開始はボタンとキーだけ
  it('a pointerdown on the play area in idle does not start (headline, best record, blank space)', () => {
    window.localStorage.setItem('reaction-game:best', JSON.stringify({ bestAverage: 300, bestSingle: 250 }))
    renderApp()
    expect(phase()).toBe('idle')

    pointerDown(playArea(), 100)
    pointerDown(screen.getByRole('heading', { level: 1 }), 101)
    pointerDown(screen.getByText('ベスト平均: 300 ms'), 102)

    expect(phase()).toBe('idle')
    expect(spies.start).not.toHaveBeenCalled()
    expect(spies.press).not.toHaveBeenCalled()
  })

  it('a pointerdown on the play area in finished does not start a new set', () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])
    spies.start.mockClear()
    spies.press.mockClear()

    pointerDown(playArea(), 99_000)
    pointerDown(screen.getByRole('heading', { name: '結果' }), 99_001)

    expect(phase()).toBe('finished')
    expect(spies.start).not.toHaveBeenCalled()
    expect(spies.press).not.toHaveBeenCalled()
    expect(pending[0]?.signal.aborted).toBe(false)
  })

  it('presses with the event timeStamp after the go signal', () => {
    renderApp()
    pressStartButton(1)
    waitOut()
    flushFrames(5_000)
    expect(phase()).toBe('go')

    pointerDown(playArea(), 5_234)

    expect(spies.press).toHaveBeenCalledWith(5_234)
    expect(phase()).toBe('roundResult')
    expect(screen.getByRole('heading').textContent).toBe('234 ms')
  })

  it('ignores a non-primary pointer (a second finger)', () => {
    renderApp()
    pressStartButton(1)

    pointerDown(playArea(), 100, false)

    expect(phase()).toBe('waiting')
    expect(spies.press).not.toHaveBeenCalled()
  })

  it('a pointerdown on the how-to list in idle does not start (reading or scrolling it)', () => {
    renderApp()

    pointerDown(screen.getByRole('list'), 100)
    pointerDown(screen.getByRole('heading', { level: 2, name: '遊び方' }), 101)

    expect(phase()).toBe('idle')
    expect(spies.start).not.toHaveBeenCalled()
  })

  it('a pointerdown while waiting is a foul, and a pointerdown on the foul screen waits again', () => {
    renderApp()
    pressStartButton(1)

    pointerDown(playArea(), 2)
    expect(phase()).toBe('foul')
    expect(spies.press).toHaveBeenLastCalledWith(2)

    pointerDown(playArea(), 3)
    expect(phase()).toBe('waiting')
    expect(spies.press).toHaveBeenLastCalledWith(3)
    expect(spies.start).toHaveBeenCalledTimes(1)
  })

  it('a pointerdown on the round result goes to the next round', () => {
    renderApp()
    pressStartButton(1)
    playRound(5_000, 250)
    expect(phase()).toBe('roundResult')

    pointerDown(playArea(), 6_000)

    expect(phase()).toBe('waiting')
    expect(spies.press).toHaveBeenLastCalledWith(6_000)
    expect(screen.getByText('2 / 5')).toBeTruthy()
  })
})

describe('App: keyboard input', () => {
  it.each([' ', 'Enter'])('%j starts and then presses with the event timeStamp', (key) => {
    renderApp()

    keyDown(window, key, 1)
    expect(phase()).toBe('waiting')

    waitOut()
    flushFrames(5_000)
    keyDown(window, key, 5_180)

    expect(spies.press).toHaveBeenCalledWith(5_180)
    expect(phase()).toBe('roundResult')
  })

  it.each([' ', 'Enter'])('%j still starts after the how-to list was touched', (key) => {
    renderApp()
    pointerDown(screen.getByRole('list'), 1)

    keyDown(document.body, key, 2)

    expect(phase()).toBe('waiting')
    expect(spies.start).toHaveBeenCalledTimes(1)
  })

  it.each([' ', 'Enter'])('%j starts a new set from the result screen', (key) => {
    renderApp()
    playSet([200, 210, 220, 230, 240])
    spies.start.mockClear()

    keyDown(document.body, key, 99_000)

    expect(phase()).toBe('waiting')
    expect(spies.start).toHaveBeenCalledTimes(1)
  })

  it('prevents the page from scrolling on Space', () => {
    renderApp()

    const event = keyDown(document.body, ' ', 1)

    expect(event.defaultPrevented).toBe(true)
  })

  it('ignores other keys', () => {
    renderApp()

    keyDown(window, 'a', 1)

    expect(phase()).toBe('idle')
    expect(spies.start).not.toHaveBeenCalled()
  })

  it('ignores auto-repeated keydowns', () => {
    renderApp()

    keyDown(window, ' ', 1, true)
    keyDown(window, 'Enter', 2, true)

    expect(phase()).toBe('idle')
    expect(spies.start).not.toHaveBeenCalled()
  })

  it.each([' ', 'Enter'])('ignores %j on a focused button and leaves it to the button', (key) => {
    renderApp()
    const button = screen.getByRole('button', { name: 'スタート' })
    button.focus()

    const event = keyDown(button, key, 1)

    expect(spies.start).not.toHaveBeenCalled()
    expect(phase()).toBe('idle')
    expect(event.defaultPrevented).toBe(false)
  })

  it('ignores keys typed into other interactive elements', () => {
    renderApp()
    const input = document.createElement('input')
    document.body.appendChild(input)

    keyDown(input, 'Enter', 1)
    input.remove()

    expect(spies.start).not.toHaveBeenCalled()
  })

  it('stops listening after unmount', () => {
    const { unmount } = renderApp()
    unmount()

    keyDown(window, 'Enter', 1)

    expect(spies.start).not.toHaveBeenCalled()
  })
})

describe('App: buttons', () => {
  it('スタート starts exactly once (pointerdown + click)', () => {
    renderApp()
    const button = screen.getByRole('button', { name: 'スタート' })

    pointerDown(button, 1)
    act(() => {
      fireEvent.click(button)
    })

    expect(spies.start).toHaveBeenCalledTimes(1)
    expect(spies.press).not.toHaveBeenCalled()
    expect(phase()).toBe('waiting')
  })

  it('もう一度 starts exactly once (pointerdown + click)', () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])
    spies.start.mockClear()
    const button = screen.getByRole('button', { name: 'もう一度' })

    pointerDown(button, 99_000)
    act(() => {
      fireEvent.click(button)
    })

    expect(spies.start).toHaveBeenCalledTimes(1)
    expect(spies.press).toHaveBeenCalledTimes(5 + 4)
    expect(phase()).toBe('waiting')
  })
})

describe('App: screens', () => {
  it('shows the best record on the idle screen after a reload (AC-5)', () => {
    window.localStorage.setItem('reaction-game:best', JSON.stringify({ bestAverage: 300, bestSingle: 250 }))

    renderApp()

    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()
    expect(screen.getByText('ベスト最速: 250 ms')).toBeTruthy()
  })

  it('a full set shows the result panel with the AI comment', async () => {
    renderApp()

    playSet([200, 210, 220, 230, 240])

    expect(phase()).toBe('finished')
    expect(screen.getByRole('heading', { name: '結果' })).toBeTruthy()
    expect(screen.getByText('平均: 220 ms')).toBeTruthy()
    expect(spies.fetchComment).toHaveBeenCalledTimes(1)
    expect(spies.fetchComment.mock.calls[0]?.[0]).toEqual([200, 210, 220, 230, 240])
    expect(screen.queryByTestId('ai-comment')).toBeNull()
    // 届くまでは「考えています」のカードを出す
    expect(screen.getByTestId('ai-comment-loading')).toBeTruthy()

    await act(async () => pending[0]?.resolve('いい反応です'))

    expect(screen.getByTestId('ai-comment').textContent).toBe('いい反応です')
    expect(screen.getByText('AI からのひとこと')).toBeTruthy()
    expect(screen.queryByTestId('ai-comment-loading')).toBeNull()
  })

  it('shows no comment text when the AI returns nothing', async () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])

    await act(async () => pending[0]?.resolve(null))

    expect(screen.getByRole('heading', { name: '結果' })).toBeTruthy()
    expect(screen.queryByTestId('ai-comment')).toBeNull()
    expect(screen.queryByTestId('ai-comment-loading')).toBeNull()
    expect(screen.queryByTestId('ai-comment-card')).toBeNull()
  })

  it('the result screen has one live region from the start, holding the loading card, and the comment lands in it (R7)', async () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])

    const regions = document.querySelectorAll('[aria-live]')
    expect(regions).toHaveLength(1)
    const region = regions[0]
    expect(region?.contains(screen.getByTestId('ai-comment-loading'))).toBe(true)

    await act(async () => pending[0]?.resolve('いい反応です'))

    // 同じ要素のまま中身だけが変わる（領域ごと差し替えると読み上げられない）
    expect(document.querySelector('[aria-live]')).toBe(region)
    expect(region?.contains(screen.getByTestId('ai-comment'))).toBe(true)
  })

  it('shows no best record on the idle screen when storage cannot be read (spec 8)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })

    renderApp()

    expect(screen.getByRole('button', { name: 'スタート' })).toBeTruthy()
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it('shows no best record on the result screen when saving fails (spec 8)', () => {
    window.localStorage.setItem('reaction-game:best', JSON.stringify({ bestAverage: 300, bestSingle: 250 }))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    renderApp()
    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()

    playSet([200, 210, 220, 230, 240])

    expect(screen.getByRole('heading', { name: '結果' })).toBeTruthy()
    expect(screen.getByText('平均: 220 ms')).toBeTruthy()
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it('requests the comment only once per set under StrictMode', async () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])

    await act(async () => pending[0]?.resolve('ひとこと'))

    expect(spies.fetchComment).toHaveBeenCalledTimes(1)
    expect(pending[0]?.signal.aborted).toBe(false)
  })

  it('a new set clears the old comment and requests a new one', async () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])
    await act(async () => pending[0]?.resolve('1 回目'))
    expect(screen.getByTestId('ai-comment').textContent).toBe('1 回目')

    playSet([300, 310, 320, 330, 340])

    expect(spies.fetchComment).toHaveBeenCalledTimes(2)
    expect(spies.fetchComment.mock.calls[1]?.[0]).toEqual([300, 310, 320, 330, 340])
    expect(screen.queryByTestId('ai-comment')).toBeNull()
    expect(screen.getByTestId('ai-comment-loading')).toBeTruthy()
    await act(async () => pending[1]?.resolve('2 回目'))
    expect(screen.getByTestId('ai-comment').textContent).toBe('2 回目')
  })

  it('a new set aborts a pending request and ignores its late response', async () => {
    renderApp()
    playSet([200, 210, 220, 230, 240])
    const first = pending[0]

    pressStartButton(99_000)

    expect(first?.signal.aborted).toBe(true)
    ;[300, 310, 320, 330, 340].forEach((ms, i) => {
      const goAt = 200_000 + 10_000 * i
      playRound(goAt, ms)
      if (i < 4) pointerDown(playArea(), goAt + ms + 500)
    })
    expect(phase()).toBe('finished')

    await act(async () => first?.resolve('古いコメント'))

    expect(screen.queryByText('古いコメント')).toBeNull()
    expect(screen.queryByTestId('ai-comment')).toBeNull()
  })

  it('aborts a pending request on unmount', async () => {
    const { unmount } = renderApp()
    playSet([200, 210, 220, 230, 240])

    unmount()
    await Promise.resolve()

    expect(pending[0]?.signal.aborted).toBe(true)
  })
})

describe('App: mobile play area (spec 6.1)', () => {
  it('the top-level element is the play area with the mobile styles', () => {
    renderApp()

    expect(playArea().classList.contains('play-area')).toBe(true)
  })
})
