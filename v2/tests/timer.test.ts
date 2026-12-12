import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_DELAY_MS, MIN_DELAY_MS, randomDelay, scheduleGo } from '../src/timer'

describe('constants', () => {
  it('waits between 1000 and 4000 ms', () => {
    expect(MIN_DELAY_MS).toBe(1000)
    expect(MAX_DELAY_MS).toBe(4000)
  })
})

describe('randomDelay', () => {
  it.each([
    [0, 1000],
    [0.5, 2500],
    [0.999, 3997],
  ])('maps random() = %s to %s ms', (r, expected) => {
    expect(randomDelay(() => r)).toBeCloseTo(expected)
  })

  it('defaults to Math.random and stays in range', () => {
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.25)
    expect(randomDelay()).toBe(1750)
    spy.mockRestore()
  })
})

describe('scheduleGo', () => {
  type FrameCallback = (at: number) => void
  let frames: Map<number, FrameCallback>
  let nextHandle: number

  /** 待っている rAF コールバックを、指定した時刻で全部実行する。 */
  const flushFrames = (at: number) => {
    const pending = [...frames.values()]
    frames.clear()
    pending.forEach((cb) => cb(at))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5) // 2500ms
    frames = new Map()
    nextHandle = 1
    vi.stubGlobal('requestAnimationFrame', (cb: FrameCallback) => {
      const handle = nextHandle++
      frames.set(handle, cb)
      return handle
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn((handle: number) => frames.delete(handle)))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('requests a frame only after randomDelay() ms', () => {
    const onGo = vi.fn()
    scheduleGo(onGo)

    vi.advanceTimersByTime(2499)
    expect(frames.size).toBe(0)

    vi.advanceTimersByTime(1)
    expect(frames.size).toBe(1)
    expect(onGo).not.toHaveBeenCalled()
  })

  it('uses the injected random for the wait instead of Math.random', () => {
    const onGo = vi.fn()
    scheduleGo(onGo, () => 0) // 1000ms

    vi.advanceTimersByTime(999)
    expect(frames.size).toBe(0)

    vi.advanceTimersByTime(1)
    expect(frames.size).toBe(1)
    expect(Math.random).not.toHaveBeenCalled()
  })

  it('passes the rAF timestamp to onGo exactly once', () => {
    const onGo = vi.fn()
    scheduleGo(onGo)

    vi.advanceTimersByTime(2500)
    flushFrames(1234.5)
    vi.advanceTimersByTime(10_000)
    flushFrames(9999)

    expect(onGo).toHaveBeenCalledTimes(1)
    expect(onGo).toHaveBeenCalledWith(1234.5)
  })

  it('cancel before the timeout fires prevents any frame and onGo', () => {
    const onGo = vi.fn()
    const cancel = scheduleGo(onGo)

    cancel()
    vi.advanceTimersByTime(10_000)
    flushFrames(1)

    expect(frames.size).toBe(0)
    expect(onGo).not.toHaveBeenCalled()
  })

  it('cancel after the timeout clears the pending frame', () => {
    const onGo = vi.fn()
    const cancel = scheduleGo(onGo)
    vi.advanceTimersByTime(2500)
    expect(frames.size).toBe(1)

    cancel()

    expect(cancelAnimationFrame).toHaveBeenCalledWith(1)
    expect(frames.size).toBe(0)
    expect(onGo).not.toHaveBeenCalled()
  })

  it('ignores a frame callback that still runs after cancel', () => {
    vi.stubGlobal('cancelAnimationFrame', vi.fn()) // 取り消しが効かないブラウザを想定
    const onGo = vi.fn()
    const cancel = scheduleGo(onGo)
    vi.advanceTimersByTime(2500)

    cancel()
    flushFrames(42)

    expect(onGo).not.toHaveBeenCalled()
  })

  it('cancel is safe to call many times, before and after firing', () => {
    const onGo = vi.fn()
    const cancel = scheduleGo(onGo)
    vi.advanceTimersByTime(2500)
    flushFrames(7)

    expect(() => {
      cancel()
      cancel()
      cancel()
    }).not.toThrow()
    expect(onGo).toHaveBeenCalledTimes(1)
    expect(cancelAnimationFrame).not.toHaveBeenCalled()
  })
})
