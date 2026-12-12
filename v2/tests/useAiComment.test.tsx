// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAiComment } from '../src/hooks/useAiComment'
import type { Phase } from '../src/logic'

const fetchCommentMock = vi.hoisted(() => vi.fn())
vi.mock('../src/api/comment', () => ({ fetchComment: fetchCommentMock }))

interface PendingComment {
  readonly signal: AbortSignal
  readonly resolve: (comment: string | null) => void
}

let pending: PendingComment[]

interface Props {
  readonly phase: Phase
  readonly times: readonly number[]
}

const SET_A: readonly number[] = [200, 210, 220, 230, 240]
const SET_B: readonly number[] = [300, 310, 320, 330, 340]

// StrictMode はマウント時にエフェクトを 2 回実行する。finished のままマウントして、その二重実行を起こす。
const renderInStrictMode = (initialProps: Props) =>
  renderHook(({ phase, times }: Props) => useAiComment(phase, times), { wrapper: StrictMode, initialProps })

beforeEach(() => {
  pending = []
  fetchCommentMock.mockReset()
  fetchCommentMock.mockImplementation(
    (_times: readonly number[], signal: AbortSignal) =>
      new Promise<string | null>((resolve) => {
        pending.push({ signal, resolve })
      }),
  )
})

afterEach(cleanup)

describe('useAiComment', () => {
  it('does not request before the set is finished', () => {
    const { result } = renderInStrictMode({ phase: 'roundResult', times: [200] })

    expect(fetchCommentMock).not.toHaveBeenCalled()
    expect(result.current.comment).toBeNull()
  })

  it('sends exactly one live request even when StrictMode runs the effect twice', async () => {
    const { result } = renderInStrictMode({ phase: 'finished', times: SET_A })

    expect(fetchCommentMock).toHaveBeenCalledTimes(1)
    expect(fetchCommentMock).toHaveBeenCalledWith(SET_A, pending[0]?.signal)
    expect(pending[0]?.signal.aborted).toBe(false)

    await act(async () => pending[0]?.resolve('ナイス'))

    expect(result.current.comment).toBe('ナイス')
  })

  it('does not request again on a re-render of the same set', () => {
    const { rerender } = renderInStrictMode({ phase: 'finished', times: SET_A })

    rerender({ phase: 'finished', times: SET_A })

    expect(fetchCommentMock).toHaveBeenCalledTimes(1)
  })

  it('reset aborts the pending request, clears the comment and ignores the late answer', async () => {
    const { result, rerender } = renderInStrictMode({ phase: 'finished', times: SET_A })
    await act(async () => pending[0]?.resolve('1 回目'))
    rerender({ phase: 'finished', times: SET_B })
    expect(fetchCommentMock).toHaveBeenCalledTimes(2)

    act(() => result.current.reset())

    expect(pending[1]?.signal.aborted).toBe(true)
    expect(result.current.comment).toBeNull()
    await act(async () => pending[1]?.resolve('古い返事'))
    expect(result.current.comment).toBeNull()
  })

  it('aborts the pending request on unmount', async () => {
    const { unmount } = renderInStrictMode({ phase: 'finished', times: SET_A })

    unmount()
    await Promise.resolve()

    expect(pending[0]?.signal.aborted).toBe(true)
  })
})
