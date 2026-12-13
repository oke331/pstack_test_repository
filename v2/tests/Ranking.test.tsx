// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { formatRanking, Ranking, RANKING_LOADING_TEXT } from '../src/components/Ranking'
import type { RankingState } from '../src/hooks/useRanking'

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

const LOADING: RankingState = { status: 'loading' }
const NONE: RankingState = { status: 'none' }
const ready = (rank: number, total: number): RankingState => ({ status: 'ready', rank, total })

describe('formatRanking: 全体順位の文言', () => {
  it.each([
    [123, 4567, '全体順位 123 位 / 4,567 セット（上位 3%）'],
    [1, 4567, '全体順位 1 位 / 4,567 セット（上位 1%）'],
    [2, 2, '全体順位 2 位 / 2 セット（上位 100%）'],
    [1, 1_234_567, '全体順位 1 位 / 1,234,567 セット（上位 1%）'],
    [12_345, 1_234_567, '全体順位 12,345 位 / 1,234,567 セット（上位 1%）'],
  ])('%d 位 / %d → %s', (rank, total, text) => {
    expect(formatRanking(rank, total)).toBe(text)
  })

  it('全体が 1 セット（このセットだけ）なら「最初の記録です」', () => {
    expect(formatRanking(1, 1)).toBe('全体順位 1 位（最初の記録です）')
  })
})

describe('Ranking', () => {
  it('ready: 順位の 1 行を出す', () => {
    render(<Ranking ranking={ready(123, 4567)} />, { wrapper })
    expect(screen.getByTestId('ranking').textContent).toBe('全体順位 123 位 / 4,567 セット（上位 3%）')
    expect(screen.queryByTestId('ranking-loading')).toBeNull()
  })

  it('loading: 「順位を計算中…」を出す', () => {
    render(<Ranking ranking={LOADING} />, { wrapper })
    expect(RANKING_LOADING_TEXT).toBe('順位を計算中…')
    expect(screen.getByTestId('ranking-loading').textContent).toBe(RANKING_LOADING_TEXT)
    expect(screen.queryByTestId('ranking')).toBeNull()
  })

  it('none: 何も出さない（読み上げの領域も置かない）', () => {
    const { container } = render(<Ranking ranking={NONE} />, { wrapper })
    expect(screen.queryByTestId('ranking')).toBeNull()
    expect(screen.queryByTestId('ranking-loading')).toBeNull()
    expect(screen.queryByText(/全体順位|順位を計算中/)).toBeNull()
    expect(container.querySelector('[aria-live]')).toBeNull()
  })

  it('読み込み中と順位は同じ大きさ（sm）の 1 行（届いたときに下が動かない）', () => {
    const { rerender } = render(<Ranking ranking={LOADING} />, { wrapper })
    expect(screen.getByTestId('ranking-loading').getAttribute('data-size')).toBe('sm')
    rerender(<Ranking ranking={ready(3, 10)} />)
    expect(screen.getByTestId('ranking').getAttribute('data-size')).toBe('sm')
  })

  it('長い数でも折り返す（375px で横にはみ出さない）', () => {
    render(<Ranking ranking={ready(12_345, 1_234_567)} />, { wrapper })
    expect(screen.getByTestId('ranking').style.overflowWrap).toBe('anywhere')
  })

  describe('読み上げ: 順位が届いたときに 1 回だけ、控えめに（polite）読む', () => {
    it('loading のときから aria-live="polite" の領域が 1 つあり、読み込み中の文言はその外にある（読み上げない）', () => {
      const { container } = render(<Ranking ranking={LOADING} />, { wrapper })
      const regions = container.querySelectorAll('[aria-live]')
      expect(regions).toHaveLength(1)
      expect(regions[0]?.getAttribute('aria-live')).toBe('polite')
      expect(regions[0]?.textContent).toBe('')
      expect(screen.getByTestId('ranking-loading').closest('[aria-live]')).toBeNull()
    })

    it('順位は loading のときからある同じ領域に入る（領域ごと差し込むと読まれないため）', () => {
      const { container, rerender } = render(<Ranking ranking={LOADING} />, { wrapper })
      const before = container.querySelector('[aria-live="polite"]')
      rerender(<Ranking ranking={ready(3, 10)} />)
      const after = container.querySelector('[aria-live="polite"]')
      expect(after).toBe(before)
      expect(after?.contains(screen.getByTestId('ranking'))).toBe(true)
      expect(after?.getAttribute('aria-atomic')).toBe('true')
    })
  })
})
