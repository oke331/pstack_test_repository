import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiBudget, BUDGET_STORAGE_KEY } from '../worker/ai-budget'
import { type BudgetState, consumeBudget, DEFAULT_AI_DAILY_LIMIT, parseDailyLimit, utcDay } from '../worker/budget'

afterEach(() => {
  vi.useRealTimers()
})

describe('parseDailyLimit: AI_DAILY_LIMIT を正の整数として読む', () => {
  it('既定は 2000', () => {
    expect(DEFAULT_AI_DAILY_LIMIT).toBe(2000)
  })

  it.each([
    ['2000', 2000],
    ['1', 1],
    [' 150 ', 150],
  ])('%j → %d', (raw, expected) => {
    expect(parseDailyLimit(raw)).toBe(expected)
  })

  it.each([[undefined], [''], ['0'], ['-5'], ['1.5'], ['abc'], ['1e3'], ['0x10'], ['99999999999999999999']])(
    '不正な値 %j は 2000 に戻す',
    (raw) => {
      expect(parseDailyLimit(raw)).toBe(DEFAULT_AI_DAILY_LIMIT)
    },
  )
})

describe('utcDay: UTC の日付（YYYY-MM-DD）', () => {
  it('日本時間の朝でも UTC の前日として数える', () => {
    expect(utcDay(new Date('2026-12-12T23:59:59.999Z'))).toBe('2026-12-12')
    expect(utcDay(new Date('2026-12-13T00:00:00.000Z'))).toBe('2026-12-13')
  })
})

describe('consumeBudget: 1 日分の数を 1 増やし、上限に達したら断る', () => {
  it('記録が無ければ 1 から数える', () => {
    expect(consumeBudget(undefined, '2026-12-12', 3)).toEqual({
      allowed: true,
      next: { day: '2026-12-12', count: 1 },
    })
  })

  it('上限の手前までは通す', () => {
    expect(consumeBudget({ day: '2026-12-12', count: 2 }, '2026-12-12', 3)).toEqual({
      allowed: true,
      next: { day: '2026-12-12', count: 3 },
    })
  })

  it('上限に達していたら断り、数は増やさない', () => {
    expect(consumeBudget({ day: '2026-12-12', count: 3 }, '2026-12-12', 3)).toEqual({
      allowed: false,
      next: { day: '2026-12-12', count: 3 },
    })
  })

  it('日付が変わったら前日の数を捨てて 1 から数える', () => {
    expect(consumeBudget({ day: '2026-12-11', count: 3 }, '2026-12-12', 3)).toEqual({
      allowed: true,
      next: { day: '2026-12-12', count: 1 },
    })
  })

  it('元の記録を書き換えない', () => {
    const state = Object.freeze({ day: '2026-12-12', count: 1 })
    consumeBudget(state, '2026-12-12', 3)
    expect(state).toEqual({ day: '2026-12-12', count: 1 })
  })
})

/** SQLite 版 Durable Object の同期 KV（ctx.storage.kv）の代わり */
function makeBudget(limit?: string, initial?: unknown) {
  const store = new Map<string, unknown>()
  if (initial !== undefined) store.set(BUDGET_STORAGE_KEY, initial)
  const kv = {
    get: vi.fn((key: string) => store.get(key)),
    put: vi.fn((key: string, value: unknown) => {
      store.set(key, value)
    }),
  }
  const budget = new AiBudget({ storage: { kv } }, { AI_DAILY_LIMIT: limit })
  return { budget, store, kv }
}

describe('AiBudget（Durable Object）', () => {
  it('上限まで true を返し、そのあとは false を返す', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, store } = makeBudget('3')
    const results = [
      await budget.tryConsume(),
      await budget.tryConsume(),
      await budget.tryConsume(),
      await budget.tryConsume(),
      await budget.tryConsume(),
    ]
    expect(results).toEqual([true, true, true, false, false])
    expect(store.get(BUDGET_STORAGE_KEY)).toEqual({ day: '2026-12-12', count: 3 })
  })

  it('UTC の日付が変わると数え直す。保存するのは 1 日分だけ（前日分は上書き）', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T23:59:59Z') })
    const { budget, store } = makeBudget('1')
    expect(await budget.tryConsume()).toBe(true)
    expect(await budget.tryConsume()).toBe(false)

    vi.setSystemTime(new Date('2026-12-13T00:00:01Z'))
    expect(await budget.tryConsume()).toBe(true)
    expect(store.size).toBe(1)
    expect(store.get(BUDGET_STORAGE_KEY)).toEqual({ day: '2026-12-13', count: 1 })
  })

  it('AI_DAILY_LIMIT が無ければ 2000 回で止まる', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget(undefined, { day: '2026-12-12', count: 1999 } satisfies BudgetState)
    expect(await budget.tryConsume()).toBe(true)
    expect(await budget.tryConsume()).toBe(false)
  })

  it('断ったときは書き込まない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, kv } = makeBudget('1', { day: '2026-12-12', count: 1 })
    expect(await budget.tryConsume()).toBe(false)
    expect(kv.put).not.toHaveBeenCalled()
  })

  it.each([[null], ['broken'], [{ day: 1, count: 2 }], [{ day: '2026-12-12', count: -1 }], [{ day: '2026-12-12' }]])(
    '保存された値の形が崩れていたら %j は無いものとして 1 から数える',
    async (stored) => {
      vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
      const { budget, store } = makeBudget('5', stored)
      expect(await budget.tryConsume()).toBe(true)
      expect(store.get(BUDGET_STORAGE_KEY)).toEqual({ day: '2026-12-12', count: 1 })
    },
  )
})
