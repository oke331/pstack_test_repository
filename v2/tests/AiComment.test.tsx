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
})
