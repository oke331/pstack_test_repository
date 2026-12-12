// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ResultPanel } from '../src/components/ResultPanel'
import { Stage } from '../src/components/Stage'
import { initialState, type GameState, type Phase } from '../src/logic'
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

const stateIn = (phase: Phase, times: number[] = [312, 280]): GameState => ({
  ...initialState(),
  phase,
  times,
  lastMs: times.at(-1) ?? null,
})

describe('Stage', () => {
  it.each([
    ['waiting', '待って…', '3 / 5'],
    ['go', '今！', '3 / 5'],
    ['roundResult', '280 ms', '2 / 5'],
    ['foul', 'フライング！この回はやり直し', '3 / 5'],
  ] as const)('%s shows its message and round', (phase, message, round) => {
    renderUi(<Stage state={stateIn(phase)} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByRole('heading').textContent).toBe(message)
    expect(screen.getByText(round)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('tells the player how to continue after a result or a foul', () => {
    renderUi(<Stage state={stateIn('roundResult')} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByText(/で次へ/)).toBeTruthy()
    cleanup()
    renderUi(<Stage state={stateIn('foul')} best={NO_BEST} onStart={() => {}} />)
    expect(screen.getByText(/でやり直す/)).toBeTruthy()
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
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: 300, bestSingle: 250 }} comment={null} onRestart={() => {}} />)
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(times.map((ms) => `${ms} ms`))
    expect(screen.getByText('平均: 307 ms')).toBeTruthy()
    expect(screen.getByText('最速: 280 ms')).toBeTruthy()
    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()
    expect(screen.getByText('ベスト最速: 250 ms')).toBeTruthy()
  })

  it('omits best rows that have no record', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: null, bestSingle: null }} comment={null} onRestart={() => {}} />)
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it('shows the AI comment when there is one', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment="いい反応！" onRestart={() => {}} />)
    expect(screen.getByTestId('ai-comment').textContent).toBe('いい反応！')
  })

  it('has no comment text but keeps one empty live region when the comment is null', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment={null} onRestart={() => {}} />)
    expect(screen.queryByTestId('ai-comment')).toBeNull()
    const regions = document.querySelectorAll('[aria-live]')
    expect(regions).toHaveLength(1)
    expect(regions[0]?.textContent).toBe('')
  })

  it('does not nest the comment live region inside another live region', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={NO_BEST} comment="いい反応！" onRestart={() => {}} />)
    const region = screen.getByTestId('ai-comment').closest('[aria-live]')
    expect(region).not.toBeNull()
    expect(region?.parentElement?.closest('[aria-live]')).toBeNull()
  })

  it('もう一度 restarts without the press reaching the page', () => {
    const onRestart = vi.fn()
    const pagePress = vi.fn()
    document.addEventListener('pointerdown', pagePress)
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: null, bestSingle: null }} comment={null} onRestart={onRestart} />)
    const button = screen.getByRole('button', { name: 'もう一度' })
    fireEvent.pointerDown(button)
    fireEvent.click(button)
    document.removeEventListener('pointerdown', pagePress)
    expect(pagePress).not.toHaveBeenCalled()
    expect(onRestart).toHaveBeenCalledTimes(1)
  })
})
