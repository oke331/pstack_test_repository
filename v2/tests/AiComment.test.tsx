// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AiComment } from '../src/components/AiComment'

// jsdom には matchMedia が無く、MantineProvider が配色の判定で使う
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

function wrapper({ children }: { children: ReactNode }) {
  return <MantineProvider>{children}</MantineProvider>
}

afterEach(cleanup)

describe('AiComment', () => {
  it('コメントがあれば表示する', () => {
    render(<AiComment comment="いい調子です。" />, { wrapper })
    expect(screen.getByText('いい調子です。')).toBeTruthy()
  })

  it.each([null, '', '   '])('コメントが %j なら何も描画しない', (comment) => {
    // MantineProvider が style 要素を差し込むので、textContent ではなく要素の有無で見る
    render(<AiComment comment={comment} />, { wrapper })
    expect(screen.queryByTestId('ai-comment')).toBeNull()
  })

  describe('読み上げ（aria-live）', () => {
    it.each([null, '', '   '])('コメントが %j でも aria-live の領域は空で置いておく', (comment) => {
      // 本文と同時に領域を差し込むとスクリーンリーダーが変化に気づかないため、先に置いておく
      const { container } = render(<AiComment comment={comment} />, { wrapper })
      const region = container.querySelector('[aria-live="polite"]')
      expect(region).not.toBeNull()
      expect(region?.textContent).toBe('')
    })

    it('コメントが届いたら、すでにある領域の中に本文を入れる', () => {
      const { container, rerender } = render(<AiComment comment={null} />, { wrapper })
      const before = container.querySelector('[aria-live="polite"]')
      rerender(<AiComment comment="いい調子です。" />)
      const after = container.querySelector('[aria-live="polite"]')
      // 同じ要素のまま中身だけが変わる（差し替えられると読み上げられない）
      expect(after).toBe(before)
      expect(after?.textContent).toBe('いい調子です。')
      expect(screen.getByTestId('ai-comment').textContent).toBe('いい調子です。')
      expect(after?.contains(screen.getByTestId('ai-comment'))).toBe(true)
    })

    it('aria-live の領域はひとつだけ', () => {
      const { container } = render(<AiComment comment="いい調子です。" />, { wrapper })
      expect(container.querySelectorAll('[aria-live]')).toHaveLength(1)
    })
  })
})
