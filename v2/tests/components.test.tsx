// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ResultPanel } from '../src/components/ResultPanel'
import { Stage } from '../src/components/Stage'
import { initialState, type GameState, type Phase } from '../src/logic'
import type { AiCommentState } from '../src/hooks/useAiComment'
import type { Best } from '../src/storage'

beforeAll(() => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
})

afterEach(cleanup)

const renderUi = (ui: ReactNode) => render(<MantineProvider>{ui}</MantineProvider>)

const NO_BEST: Best = { bestAverage: null, bestSingle: null }
const NO_COMMENT: AiCommentState = { status: 'none' }
const readyComment = (text: string): AiCommentState => ({ status: 'ready', text })

/** a が b より文書の前にある */
const isBefore = (a: Node, b: Node): boolean => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

const stateIn = (phase: Phase, times: number[] = [312, 280]): GameState => ({
  ...initialState(),
  phase,
  times,
  lastMs: times.at(-1) ?? null,
})

describe('Stage', () => {
  it.each([
    ['waiting', 'まだ待って…', '3 / 5'],
    ['go', '今押して！', '3 / 5'],
    ['roundResult', '280 ms', '2 / 5'],
    ['foul', 'フライング！', '3 / 5'],
  ] as const)('%s shows its message and round', (phase, message, round) => {
    renderUi(<Stage state={stateIn(phase)} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByRole('heading').textContent).toBe(message)
    expect(screen.getByText(round)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([
    ['waiting', '緑になったら押してください'],
    ['roundResult', '画面をタップ（Space / Enter）で次の回へ'],
    ['foul', '緑になる前に押しました。画面をタップ（Space / Enter）でやり直す'],
  ] as const)('%s tells the player what to do next', (phase, hint) => {
    renderUi(<Stage state={stateIn(phase)} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByText(hint, { exact: true })).toBeTruthy()
  })

  it('waiting shows only the headline, the round and the hint (no countdown)', () => {
    const { container } = renderUi(<Stage state={stateIn('waiting')} best={NO_BEST} onStart={() => {}} />)
    expect(container.querySelector('.screen')?.textContent).toBe('まだ待って…3 / 5緑になったら押してください')
  })

  it('go shows only the headline and the round so it reads instantly', () => {
    const { container } = renderUi(<Stage state={stateIn('go')} best={NO_BEST} onStart={() => {}} />)
    expect(container.querySelector('.screen')?.textContent).toBe('今押して！3 / 5')
  })

  it('idle shows the title and a numbered how-to above the start button', () => {
    renderUi(<Stage state={initialState()} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('反応速度ゲーム')
    expect(screen.getByRole('heading', { level: 2, name: '遊び方' })).toBeTruthy()
    const list = screen.getByRole('list')
    expect(list.tagName).toBe('OL')
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '「スタート」を押すと、画面が赤くなります',
      '赤のあいだは押さずに待ちます（押すとフライング）',
      '緑になったら、すぐに画面をタップします（PC はクリックか Space / Enter）',
      '5 回の平均と最速を記録します',
    ])
    const button = screen.getByRole('button', { name: 'スタート' })
    expect(list.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each(['waiting', 'go', 'roundResult', 'foul', 'finished'] as const)('%s does not show the how-to', (phase) => {
    renderUi(<Stage state={stateIn(phase)} best={NO_BEST} onStart={() => {}} />)
    expect(screen.queryByText('遊び方')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('keeps the how-to out of the live region so only state changes are announced', () => {
    renderUi(<Stage state={initialState()} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByRole('heading', { level: 1 }).closest('[aria-live="polite"]')).not.toBeNull()
    expect(screen.getByRole('list').closest('[aria-live]')).toBeNull()
  })

  it('idle shows a start button that starts without the press reaching the page', () => {
    const onStart = vi.fn()
    const pagePress = vi.fn()
    document.addEventListener('pointerdown', pagePress)
    renderUi(<Stage state={initialState()} best={NO_BEST} onStart={onStart} />)
    const button = screen.getByRole('button', { name: 'スタート' })
    fireEvent.pointerDown(button)
    fireEvent.click(button)
    document.removeEventListener('pointerdown', pagePress)
    expect(pagePress).not.toHaveBeenCalled()
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['waiting', 'まだ待って…3 / 5', '緑になったら押してください'],
    ['roundResult', '280 ms2 / 5', '画面をタップ（Space / Enter）で次の回へ'],
    ['foul', 'フライング！3 / 5', '緑になる前に押しました。画面をタップ（Space / Enter）でやり直す'],
  ] as const)('%s announces only the headline and the round, not the hint', (phase, announced, hint) => {
    const { container } = renderUi(<Stage state={stateIn(phase)} best={NO_BEST} onStart={() => {}} />)
    const regions = container.querySelectorAll('[aria-live]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.textContent).toBe(announced)
    expect(screen.getByText(hint, { exact: true }).closest('[aria-live]')).toBeNull()
  })

  it('idle keeps the best record out of the live region', () => {
    renderUi(<Stage state={initialState()} best={{ bestAverage: 300, bestSingle: 250 }} onStart={() => {}} />)
    expect(screen.getByText('ベスト平均: 300 ms').closest('[aria-live]')).toBeNull()
  })

  it('labels the how-to with a generated id, not a fixed one', () => {
    renderUi(<Stage state={initialState()} best={NO_BEST} onStart={() => {}} />)
    const heading = screen.getByRole('heading', { level: 2, name: '遊び方' })
    expect(heading.id).not.toBe('')
    expect(heading.id).not.toBe('how-to-play')
    expect(screen.getByRole('region', { name: '遊び方' })).toBeTruthy()
  })

  it('announces state changes politely', () => {
    renderUi(<Stage state={stateIn('waiting')} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByRole('heading').closest('[aria-live="polite"]')).not.toBeNull()
  })

  it('idle shows the saved best record so it is visible after a reload (AC-5)', () => {
    renderUi(<Stage state={initialState()} best={{ bestAverage: 300, bestSingle: 250 }} onStart={() => {}} />)
    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()
    expect(screen.getByText('ベスト最速: 250 ms')).toBeTruthy()
  })

  it('idle omits best rows that have no record', () => {
    renderUi(<Stage state={initialState()} best={{ bestAverage: 300, bestSingle: null }} onStart={() => {}} />)
    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()
    expect(screen.queryByText(/ベスト最速/)).toBeNull()
    cleanup()
    renderUi(<Stage state={initialState()} best={NO_BEST} onStart={() => {}} />)
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it.each(['waiting', 'go', 'roundResult', 'foul'] as const)('%s does not show the best record', (phase) => {
    renderUi(<Stage state={stateIn(phase)} best={{ bestAverage: 300, bestSingle: 250 }} onStart={() => {}} />)
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it('finished has no round counter', () => {
    renderUi(<Stage state={stateIn('finished', [1, 2, 3, 4, 5])} best={NO_BEST} onStart={() => {}} />)
    expect(screen.queryByText(/\/ 5/)).toBeNull()
  })
})

describe('ResultPanel', () => {
  const times = [312, 280, 345, 299, 301]
  const summary = { average: 307, fastest: 280 }

  it('lists every time, the summary and the best record', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: 300, bestSingle: 250 }} comment={NO_COMMENT} onRestart={() => {}} />)
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(times.map((ms) => `${ms} ms`))
    expect(screen.getByText('平均: 307 ms')).toBeTruthy()
    expect(screen.getByText('最速: 280 ms')).toBeTruthy()
    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()
    expect(screen.getByText('ベスト最速: 250 ms')).toBeTruthy()
  })

  it('omits best rows that have no record', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: null, bestSingle: null }} comment={NO_COMMENT} onRestart={() => {}} />)
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it('shows the AI comment when there is one', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment={readyComment('いい反応！')} onRestart={() => {}} />)
    expect(screen.getByTestId('ai-comment').textContent).toBe('いい反応！')
  })

  it('shows the AI comment card right after 平均・最速, above the list of times and the best rows', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: 300, bestSingle: 250 }} comment={readyComment('いい反応！')} onRestart={() => {}} />)
    const card = screen.getByTestId('ai-comment-card')
    const heading = screen.getByRole('heading', { name: '結果' })
    expect(isBefore(heading, screen.getByText('平均: 307 ms'))).toBe(true)
    expect(isBefore(screen.getByText('最速: 280 ms'), card)).toBe(true)
    expect(isBefore(card, screen.getByRole('list'))).toBe(true)
    expect(isBefore(card, screen.getByText('ベスト平均: 300 ms'))).toBe(true)
    expect(isBefore(card, screen.getByRole('button', { name: 'もう一度' }))).toBe(true)
  })

  it('shows the loading card in the same place while the comment is on its way', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment={{ status: 'loading' }} onRestart={() => {}} />)
    const loading = screen.getByTestId('ai-comment-loading')
    expect(isBefore(screen.getByText('最速: 280 ms'), loading)).toBe(true)
    expect(isBefore(loading, screen.getByRole('list'))).toBe(true)
    expect(screen.queryByTestId('ai-comment')).toBeNull()
  })

  it('has no comment card but keeps one empty live region when there is no comment', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment={NO_COMMENT} onRestart={() => {}} />)
    expect(screen.queryByTestId('ai-comment')).toBeNull()
    expect(screen.queryByTestId('ai-comment-card')).toBeNull()
    const regions = document.querySelectorAll('[aria-live]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.textContent).toBe('')
  })

  it('全体順位は平均・最速のすぐ下、AI のひとことのカードより上に出す', () => {
    renderUi(
      <ResultPanel
        times={times}
        summary={summary}
        best={NO_BEST}
        comment={readyComment('いい反応！')}
        ranking={{ status: 'ready', rank: 3, total: 10 }}
        onRestart={() => {}}
      />,
    )
    const ranking = screen.getByTestId('ranking')
    expect(isBefore(screen.getByText('最速: 280 ms'), ranking)).toBe(true)
    expect(isBefore(ranking, screen.getByTestId('ai-comment-card'))).toBe(true)
  })

  it('全体順位の読み上げ領域は AI のひとことの領域と別で、入れ子にしない', () => {
    renderUi(
      <ResultPanel
        times={times}
        summary={summary}
        best={NO_BEST}
        comment={readyComment('いい反応！')}
        ranking={{ status: 'ready', rank: 3, total: 10 }}
        onRestart={() => {}}
      />,
    )
    const rankingRegion = screen.getByTestId('ranking').closest('[aria-live]')
    const commentRegion = screen.getByTestId('ai-comment').closest('[aria-live]')
    expect(rankingRegion).not.toBeNull()
    expect(rankingRegion).not.toBe(commentRegion)
    expect(rankingRegion?.contains(commentRegion ?? null)).toBe(false)
    expect(commentRegion?.contains(rankingRegion ?? null)).toBe(false)
  })

  it('全体順位を渡さなければ（none）何も出さない', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment={NO_COMMENT} onRestart={() => {}} />)
    expect(screen.queryByText(/全体順位|順位を計算中/)).toBeNull()
  })

  it('does not nest the comment live region inside another live region', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment={readyComment('いい反応！')} onRestart={() => {}} />)
    const region = screen.getByTestId('ai-comment').closest('[aria-live]')
    expect(region).not.toBeNull()
    expect(region?.parentElement?.closest('[aria-live]')).toBeNull()
  })

  it('もう一度 restarts without the press reaching the page', () => {
    const onRestart = vi.fn()
    const pagePress = vi.fn()
    document.addEventListener('pointerdown', pagePress)
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: null, bestSingle: null }} comment={NO_COMMENT} onRestart={onRestart} />)
    const button = screen.getByRole('button', { name: 'もう一度' })
    fireEvent.pointerDown(button)
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    Object.defineProperty(click, 'timeStamp', { value: 1_234 })
    fireEvent(button, click)
    document.removeEventListener('pointerdown', pagePress)
    expect(pagePress).not.toHaveBeenCalled()
    // 結果画面に入った直後の連打を見分けるため、click の時刻を渡す
    expect(onRestart).toHaveBeenCalledExactlyOnceWith(1_234)
  })
})
