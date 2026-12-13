// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AI_COMMENT_LABEL, AI_COMMENT_LOADING_TEXT, AiComment } from '../src/components/AiComment'
import type { AiCommentState } from '../src/hooks/useAiComment'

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

const LOADING: AiCommentState = { status: 'loading' }
const NONE: AiCommentState = { status: 'none' }
const ready = (text: string): AiCommentState => ({ status: 'ready', text })

const liveRegions = (container: HTMLElement) => container.querySelectorAll('[aria-live]')

describe('AiComment', () => {
  describe('ready', () => {
    it('ラベル「AI からのひとこと」と本文をカードに出す', () => {
      render(<AiComment comment={ready('いい調子です。')} />, { wrapper })
      expect(screen.getByText(AI_COMMENT_LABEL)).toBeTruthy()
      expect(AI_COMMENT_LABEL).toBe('AI からのひとこと')
      // data-testid="ai-comment" は本文だけを持つ（ラベルを含まない）
      expect(screen.getByTestId('ai-comment').textContent).toBe('いい調子です。')
      expect(screen.getByTestId('ai-comment-card')).toBeTruthy()
      expect(screen.queryByTestId('ai-comment-loading')).toBeNull()
    })

    it('本文は薄い色（dimmed）や小さい文字にしない', () => {
      render(<AiComment comment={ready('いい調子です。')} />, { wrapper })
      const text = screen.getByTestId('ai-comment')
      expect(text.getAttribute('data-size')).not.toBe('sm')
      expect(text.getAttribute('data-size')).not.toBe('xs')
      expect(text.style.color).not.toContain('dimmed')
    })

    it('3 行のコメントは行ごとに改行して出し、先頭のラベル（良い点・課題・次の一手）を太字にする', () => {
      const text = '良い点：5回目の240 msが最速です。\n課題：1回目が312 msと遅めです。\n次の一手：構えを早めに作る。'
      render(<AiComment comment={ready(text)} />, { wrapper })
      const body = screen.getByTestId('ai-comment')
      // 本文の要素の文字は届いた文そのまま（改行を含む）。改行は white-space: pre-line で見せる
      expect(body.textContent).toBe(text)
      expect(body.style.whiteSpace).toBe('pre-line')
      const labels = Array.from(body.querySelectorAll('strong')).map((el) => el.textContent)
      expect(labels).toEqual(['良い点：', '課題：', '次の一手：'])
    })

    it('ラベルの無い行・文の途中のラベルの言葉は太字にしない', () => {
      const text = '1回目が遅めでした。\n次は課題：を意識して。'
      render(<AiComment comment={ready(text)} />, { wrapper })
      const body = screen.getByTestId('ai-comment')
      expect(body.textContent).toBe(text)
      expect(body.querySelectorAll('strong')).toHaveLength(0)
    })

    it('ラベルと本文はカードの中にある', () => {
      render(<AiComment comment={ready('いい調子です。')} />, { wrapper })
      const card = screen.getByTestId('ai-comment-card')
      expect(card.contains(screen.getByText(AI_COMMENT_LABEL))).toBe(true)
      expect(card.contains(screen.getByTestId('ai-comment'))).toBe(true)
    })
  })

  describe('loading', () => {
    it('同じ形のカードに Loader と「AI がコメントを考えています…」を出す', () => {
      render(<AiComment comment={LOADING} />, { wrapper })
      const loading = screen.getByTestId('ai-comment-loading')
      expect(AI_COMMENT_LOADING_TEXT).toBe('AI がコメントを考えています…')
      expect(loading.textContent).toContain(AI_COMMENT_LOADING_TEXT)
      expect(loading.querySelector('.mantine-Loader-root')).not.toBeNull()
      expect(screen.getByTestId('ai-comment-card').contains(loading)).toBe(true)
      expect(screen.queryByTestId('ai-comment')).toBeNull()
    })

    it('Loader そのものは読み上げない（文言だけを読む）', () => {
      render(<AiComment comment={LOADING} />, { wrapper })
      const loader = screen.getByTestId('ai-comment-loading').querySelector('.mantine-Loader-root')
      expect(loader?.closest('[aria-hidden="true"]')).not.toBeNull()
    })
  })

  describe('none', () => {
    it('カードを出さない（AI なしでもゲームは動く・AC-9）', () => {
      render(<AiComment comment={NONE} />, { wrapper })
      expect(screen.queryByTestId('ai-comment-card')).toBeNull()
      expect(screen.queryByTestId('ai-comment')).toBeNull()
      expect(screen.queryByTestId('ai-comment-loading')).toBeNull()
    })
  })

  describe('読み上げ（aria-live）', () => {
    it.each([LOADING, NONE, ready('いい調子です。')])('%j でも aria-live="polite" の領域はひとつだけ', (comment) => {
      const { container } = render(<AiComment comment={comment} />, { wrapper })
      expect(liveRegions(container)).toHaveLength(1)
      expect(container.querySelector('[aria-live="polite"]')).not.toBeNull()
    })

    it('none のときは領域を空で置いておく（本文と同時に差し込むと読み上げられないため）', () => {
      const { container } = render(<AiComment comment={NONE} />, { wrapper })
      expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe('')
    })

    it('loading → ready で、同じ領域のまま中身だけが変わり、本文が領域の中に入る', () => {
      const { container, rerender } = render(<AiComment comment={LOADING} />, { wrapper })
      const before = container.querySelector('[aria-live="polite"]')
      expect(before?.contains(screen.getByTestId('ai-comment-loading'))).toBe(true)

      rerender(<AiComment comment={ready('いい調子です。')} />)

      const after = container.querySelector('[aria-live="polite"]')
      expect(after).toBe(before)
      expect(after?.contains(screen.getByTestId('ai-comment'))).toBe(true)
      expect(after?.textContent).not.toContain(AI_COMMENT_LOADING_TEXT)
    })

    it('loading のまま描画し直しても、読み込み中の文言は差し替わらない（繰り返し読み上げない）', () => {
      const { rerender } = render(<AiComment comment={LOADING} />, { wrapper })
      const textNode = screen.getByText(AI_COMMENT_LOADING_TEXT)

      rerender(<AiComment comment={{ status: 'loading' }} />)
      rerender(<AiComment comment={{ status: 'loading' }} />)

      expect(screen.getByText(AI_COMMENT_LOADING_TEXT)).toBe(textNode)
    })

    it('none → ready でも同じ領域に本文が入る', () => {
      const { container, rerender } = render(<AiComment comment={NONE} />, { wrapper })
      const before = container.querySelector('[aria-live="polite"]')
      rerender(<AiComment comment={ready('いい調子です。')} />)
      expect(container.querySelector('[aria-live="polite"]')).toBe(before)
      expect(before?.contains(screen.getByTestId('ai-comment'))).toBe(true)
    })

    it('Alert の role="alert"（割り込みの読み上げ）を使わない', () => {
      const { container } = render(<AiComment comment={ready('いい調子です。')} />, { wrapper })
      expect(container.querySelector('[role="alert"]')).toBeNull()
    })
  })
})
