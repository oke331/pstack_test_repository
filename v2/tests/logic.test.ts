import { describe, expect, it } from 'vitest'
import {
  ROUNDS_PER_SET,
  initialState,
  next,
  summarize,
  type GameEvent,
  type GameState,
} from '../src/logic'

const start: GameEvent = { type: 'START' }
const go = (at: number): GameEvent => ({ type: 'GO', at })
const press = (at: number): GameEvent => ({ type: 'PRESS', at })

const deepFreeze = (state: GameState): GameState =>
  Object.freeze({ ...state, times: Object.freeze([...state.times]) })

// 状態を作るときも、渡した state を凍らせて「書き換えない」ことを毎回確かめる
const run = (state: GameState, ...events: GameEvent[]): GameState =>
  events.reduce((s, e) => next(deepFreeze(s), e), state)

describe('next', () => {
  it('initialState はスタート画面で記録なし', () => {
    expect(initialState()).toEqual({ phase: 'idle', times: [], goAt: null, lastMs: null })
  })

  it('スタートで待機に入る', () => {
    expect(run(initialState(), start).phase).toBe('waiting')
  })

  it('合図で go になり、合図の時刻を覚える', () => {
    const s = run(initialState(), start, go(1000))
    expect(s.phase).toBe('go')
    expect(s.goAt).toBe(1000)
  })

  it('合図の後に押すと反応時間を四捨五入して記録する', () => {
    const s = run(initialState(), start, go(1000), press(1234.6))
    expect(s.phase).toBe('roundResult')
    expect(s.times).toEqual([235])
    expect(s.lastMs).toBe(235)
    expect(s.goAt).toBeNull()
  })

  it('押した時刻が合図より前に見えても反応時間は 0 未満にならない', () => {
    const s = run(initialState(), start, go(1000), press(999))
    expect(s.times).toEqual([0])
  })

  it('色が変わる前に押すとフライングで、回数は進まない', () => {
    const s = run(initialState(), start, go(1000), press(1200), press(1300), press(1400))
    expect(s.phase).toBe('foul')
    expect(s.times).toEqual([200])
  })

  it('フライングの後は同じ回をやり直す', () => {
    const s = run(initialState(), start, press(10), press(20), go(1000), press(1100))
    expect(s.phase).toBe('roundResult')
    expect(s.times).toEqual([100])
  })

  it(`${ROUNDS_PER_SET} 回目で finished になる`, () => {
    const round = (base: number): GameEvent[] => [go(base), press(base + 100), press(base + 200)]
    let s = run(initialState(), start)
    for (let i = 0; i < ROUNDS_PER_SET - 1; i += 1) s = run(s, ...round(i * 1000))
    s = run(s, go(9000), press(9150))
    expect(s.phase).toBe('finished')
    expect(s.times).toEqual([100, 100, 100, 100, 150])
  })

  it('finished からスタートすると新しいセットになる', () => {
    const finished: GameState = { phase: 'finished', times: [1, 2, 3, 4, 5], goAt: null, lastMs: 5 }
    expect(run(finished, start)).toEqual({ phase: 'waiting', times: [], goAt: null, lastMs: null })
  })

  it('表にない組み合わせでは同じ state を返す', () => {
    const cases: [GameState, GameEvent][] = [
      [initialState(), press(1)],
      [initialState(), go(1)],
      [run(initialState(), start), start],
      [run(initialState(), start, go(1)), go(2)],
      [run(initialState(), start, go(1)), start],
      [run(initialState(), start, press(1)), go(2)],
      [{ phase: 'finished', times: [1, 2, 3, 4, 5], goAt: null, lastMs: 5 }, press(1)],
    ]
    for (const [state, event] of cases) {
      const frozen = deepFreeze(state)
      expect(next(frozen, event), `${state.phase} + ${event.type}`).toBe(frozen)
    }
  })
})

describe('summarize', () => {
  it('summarize は平均を四捨五入し、最速を返す', () => {
    expect(summarize([200, 201, 202, 203, 205])).toEqual({ average: 202, fastest: 200 })
    expect(summarize([100, 101])).toEqual({ average: 101, fastest: 100 })
  })
})
