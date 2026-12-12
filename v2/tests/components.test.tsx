// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ResultPanel } from '../src/components/ResultPanel'
import { Stage } from '../src/components/Stage'
import { initialState, type GameState, type Phase } from '../src/logic'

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
    renderUi(<Stage state={stateIn(phase)} onStart={() => {}} />)
    expect(screen.getByRole('heading').textContent).toBe(message)
    expect(screen.getByText(round)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('tells the player how to continue after a result or a foul', () => {
    renderUi(<Stage state={stateIn('roundResult')} onStart={() => {}} />)
    expect(screen.getByText(/で次へ/)).toBeTruthy()
    cleanup()
    renderUi(<Stage state={stateIn('foul')} onStart={() => {}} />)
    expect(screen.getByText(/でやり直す/)).toBeTruthy()
  })

  it('idle shows a start button that starts without the press reaching the page', () => {
    const onStart = vi.fn()
    const pagePress = vi.fn()
    document.addEventListener('pointerdown', pagePress)
    renderUi(<Stage state={initialState()} onStart={onStart} />)
    const button = screen.getByRole('button', { name: 'スタート' })
    fireEvent.pointerDown(button)
    fireEvent.click(button)
    document.removeEventListener('pointerdown', pagePress)
    expect(pagePress).not.toHaveBeenCalled()
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('announces state changes politely', () => {
    renderUi(<Stage state={stateIn('waiting')} onStart={() => {}} />)
    expect(screen.getByRole('heading').closest('[aria-live="polite"]')).not.toBeNull()
  })

  it('finished has no round counter', () => {
    renderUi(<Stage state={stateIn('finished', [1, 2, 3, 4, 5])} onStart={() => {}} />)
    expect(screen.queryByText(/\/ 5/)).toBeNull()
  })
})

describe('ResultPanel', () => {
  const times = [312, 280, 345, 299, 301]
  const summary = { average: 307, fastest: 280 }

  it('lists every time, the summary and the best record', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: 300, bestSingle: 250 }} onRestart={() => {}} />)
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(times.map((ms) => `${ms} ms`))
    expect(screen.getByText('平均: 307 ms')).toBeTruthy()
    expect(screen.getByText('最速: 280 ms')).toBeTruthy()
    expect(screen.getByText('ベスト平均: 300 ms')).toBeTruthy()
    expect(screen.getByText('ベスト最速: 250 ms')).toBeTruthy()
  })

  it('omits best rows that have no record', () => {
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: null, bestSingle: null }} onRestart={() => {}} />)
    expect(screen.queryByText(/ベスト/)).toBeNull()
  })

  it('もう一度 restarts without the press reaching the page', () => {
    const onRestart = vi.fn()
    const pagePress = vi.fn()
    document.addEventListener('pointerdown', pagePress)
    renderUi(<ResultPanel times={times} summary={summary} best={{ bestAverage: null, bestSingle: null }} onRestart={onRestart} />)
    const button = screen.getByRole('button', { name: 'もう一度' })
    fireEvent.pointerDown(button)
    fireEvent.click(button)
    document.removeEventListener('pointerdown', pagePress)
    expect(pagePress).not.toHaveBeenCalled()
    expect(onRestart).toHaveBeenCalledTimes(1)
  })
})
