// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRanking } from '../src/hooks/useRanking'
import type { Phase } from '../src/logic'
import type { RankResult } from '../src/ranking'

const submitScoreMock = vi.hoisted(() => vi.fn())
vi.mock('../src/api/score', () => ({ submitScore: submitScoreMock }))

interface PendingScore {
  readonly signal: AbortSignal
  readonly resolve: (result: RankResult | null) => void
}

let pending: PendingScore[]

interface Props {
  readonly phase: Phase
  readonly times: readonly number[]
}

const SET_A: readonly number[] = [200, 210, 220, 230, 240]
const SET_B: readonly number[] = [300, 310, 320, 330, 340]
/** 人には無理な速さ（100ms 未満）を含むセット。送らない */
const IMPLAUSIBLE_SET: readonly number[] = [200, 210, 220, 230, 40]

const renderInStrictMode = (initialProps: Props) =>
  renderHook(({ phase, times }: Props) => useRanking(phase, times), { wrapper: StrictMode, initialProps })

beforeEach(() => {
  pending = []
  submitScoreMock.mockReset()
  submitScoreMock.mockImplementation(
    (_times: readonly number[], signal: AbortSignal) =>
      new Promise<RankResult | null>((resolve) => {
        pending.push({ signal, resolve })
      }),
  )
})

afterEach(cleanup)

describe('useRanking', () => {
  it('セットの途中では送らず、順位も無い', () => {
    const { result } = renderInStrictMode({ phase: 'roundResult', times: [200] })
    expect(submitScoreMock).not.toHaveBeenCalled()
    expect(result.current.ranking).toEqual({ status: 'none' })
  })

  it('終わったセットの最初の描画から返事が来るまで loading、来たら ready', async () => {
    const { result } = renderInStrictMode({ phase: 'finished', times: SET_A })
    expect(result.current.ranking).toEqual({ status: 'loading' })

    await act(async () => pending[0]?.resolve({ rank: 123, total: 4567 }))

    expect(result.current.ranking).toEqual({ status: 'ready', rank: 123, total: 4567 })
  })

  it('返事が null（停止中・制限・失敗・タイムアウト）なら none', async () => {
    const { result } = renderInStrictMode({ phase: 'finished', times: SET_A })
    await act(async () => pending[0]?.resolve(null))
    expect(result.current.ranking).toEqual({ status: 'none' })
  })

  it('送信が reject しても例外を出さず none', async () => {
    submitScoreMock.mockImplementation(() => Promise.reject(new Error('boom')))
    const { result } = renderInStrictMode({ phase: 'finished', times: SET_A })
    await act(async () => {})
    expect(result.current.ranking).toEqual({ status: 'none' })
  })

  it('範囲外の記録を含むセットは送らず、読み込み中も出さずに none', () => {
    const { result } = renderInStrictMode({ phase: 'finished', times: IMPLAUSIBLE_SET })
    expect(submitScoreMock).not.toHaveBeenCalled()
    expect(result.current.ranking).toEqual({ status: 'none' })
  })

  it('StrictMode でエフェクトが 2 回動いても、送るのは 1 回で中断もしない', async () => {
    const { result } = renderInStrictMode({ phase: 'finished', times: SET_A })
    expect(submitScoreMock).toHaveBeenCalledTimes(1)
    expect(submitScoreMock).toHaveBeenCalledWith(SET_A, pending[0]?.signal)
    expect(pending[0]?.signal.aborted).toBe(false)
    await act(async () => pending[0]?.resolve({ rank: 1, total: 1 }))
    expect(result.current.ranking).toEqual({ status: 'ready', rank: 1, total: 1 })
  })

  it('同じセットの描画し直しでは送り直さない', () => {
    const { rerender } = renderInStrictMode({ phase: 'finished', times: SET_A })
    rerender({ phase: 'finished', times: SET_A })
    expect(submitScoreMock).toHaveBeenCalledTimes(1)
  })

  it('新しいセットが終わったら、前の順位ではなく loading に戻る', async () => {
    const { result, rerender } = renderInStrictMode({ phase: 'finished', times: SET_A })
    await act(async () => pending[0]?.resolve({ rank: 5, total: 9 }))
    rerender({ phase: 'finished', times: SET_B })
    expect(result.current.ranking).toEqual({ status: 'loading' })
    expect(submitScoreMock).toHaveBeenCalledTimes(2)
  })

  it('reset は送信中のものを中断して none にし、遅れて届いた返事は使わない', async () => {
    const { result } = renderInStrictMode({ phase: 'finished', times: SET_A })
    act(() => result.current.reset())
    expect(pending[0]?.signal.aborted).toBe(true)
    expect(result.current.ranking).toEqual({ status: 'none' })
    await act(async () => pending[0]?.resolve({ rank: 1, total: 2 }))
    expect(result.current.ranking).toEqual({ status: 'none' })
  })

  it('アンマウントで送信中のものを中断する', async () => {
    const { unmount } = renderInStrictMode({ phase: 'finished', times: SET_A })
    unmount()
    await Promise.resolve()
    expect(pending[0]?.signal.aborted).toBe(true)
  })
})
