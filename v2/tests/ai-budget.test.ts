import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiBudget, type AiBudgetEnv } from '../worker/ai-budget'
import {
  canConsume,
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_AI_DAILY_LIMIT_PER_CLIENT,
  isValidClientKey,
  MAX_CLIENT_KEY_LENGTH,
  parseClientDailyLimit,
  parseDailyLimit,
  utcDay,
} from '../worker/budget'
import { makeSqlStorage } from './stubs/sql-storage'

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

describe('parseClientDailyLimit: AI_DAILY_LIMIT_PER_CLIENT を正の整数として読む', () => {
  it('既定は 20', () => {
    expect(DEFAULT_AI_DAILY_LIMIT_PER_CLIENT).toBe(20)
  })

  it.each([
    ['20', 20],
    ['1', 1],
    [' 50 ', 50],
  ])('%j → %d', (raw, expected) => {
    expect(parseClientDailyLimit(raw)).toBe(expected)
  })

  it.each([[undefined], [''], ['0'], ['-1'], ['2.5'], ['twenty'], ['1e2'], ['99999999999999999999']])(
    '不正な値 %j は 20 に戻す',
    (raw) => {
      expect(parseClientDailyLimit(raw)).toBe(DEFAULT_AI_DAILY_LIMIT_PER_CLIENT)
    },
  )
})

describe('utcDay: UTC の日付（YYYY-MM-DD）', () => {
  it('日本時間の朝でも UTC の前日として数える', () => {
    expect(utcDay(new Date('2026-12-12T23:59:59.999Z'))).toBe('2026-12-12')
    expect(utcDay(new Date('2026-12-13T00:00:00.000Z'))).toBe('2026-12-13')
  })
})

describe('canConsume: 全体と接続元の両方が上限の手前なら通す', () => {
  const limits = { total: 3, client: 2 }

  it.each([
    [{ total: 0, client: 0 }, true],
    [{ total: 2, client: 1 }, true],
    [{ total: 3, client: 0 }, false],
    [{ total: 0, client: 2 }, false],
    [{ total: 5, client: 5 }, false],
  ])('%j → %s', (usage, expected) => {
    expect(canConsume(usage, limits)).toBe(expected)
  })
})

describe('isValidClientKey: 接続元のキーとして受け付ける値', () => {
  it.each([['203.0.113.7'], ['2001:db8:1:2::/64'], ['x'.repeat(MAX_CLIENT_KEY_LENGTH)]])('%j は受け付ける', (key) => {
    expect(isValidClientKey(key)).toBe(true)
  })

  it.each([[''], ['x'.repeat(MAX_CLIENT_KEY_LENGTH + 1)], [undefined], [null], [42]])('%j は断る', (key) => {
    expect(isValidClientKey(key)).toBe(false)
  })
})

function makeBudget(env: AiBudgetEnv = {}) {
  const storage = makeSqlStorage()
  const budget = new AiBudget({ storage }, env)
  const rows = (table: string) => storage.db.prepare(`SELECT * FROM ${table} ORDER BY day, 1`).all()
  return { budget, storage, rows }
}

async function consumeTimes(budget: AiBudget, client: string, times: number): Promise<boolean[]> {
  const results: boolean[] = []
  for (let i = 0; i < times; i += 1) results.push(await budget.tryConsume(client))
  return results
}

describe('AiBudget（Durable Object、SQLite）', () => {
  it('接続元ごとの上限まで true、そのあとは false。他の接続元は別に数える', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget({ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '2' })
    expect(await consumeTimes(budget, '203.0.113.7', 3)).toEqual([true, true, false])
    expect(await consumeTimes(budget, '198.51.100.1', 3)).toEqual([true, true, false])
  })

  it('全体の上限に達したら、まだ使っていない接続元も false', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget({ AI_DAILY_LIMIT: '3', AI_DAILY_LIMIT_PER_CLIENT: '2' })
    expect(await consumeTimes(budget, 'a', 2)).toEqual([true, true])
    expect(await consumeTimes(budget, 'b', 2)).toEqual([true, false])
    expect(await budget.tryConsume('c')).toBe(false)
  })

  it('接続元の上限で断ったときは、全体の数も増やさない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget({ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '1' })
    await consumeTimes(budget, 'a', 5)
    expect(rows('usage_total')).toEqual([{ day: '2026-12-12', count: 1 }])
    expect(rows('usage_by_client')).toEqual([{ day: '2026-12-12', client: 'a', count: 1 }])
  })

  it('全体の上限で断ったときは、接続元の数も増やさない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget({ AI_DAILY_LIMIT: '1', AI_DAILY_LIMIT_PER_CLIENT: '5' })
    expect(await budget.tryConsume('a')).toBe(true)
    expect(await budget.tryConsume('b')).toBe(false)
    expect(rows('usage_total')).toEqual([{ day: '2026-12-12', count: 1 }])
    expect(rows('usage_by_client')).toEqual([{ day: '2026-12-12', client: 'a', count: 1 }])
  })

  it('同時に呼ばれても上限を超えない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget({ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '20' })
    const results = await Promise.all(Array.from({ length: 30 }, () => budget.tryConsume('a')))
    expect(results.filter(Boolean)).toHaveLength(20)
  })

  it('UTC の日付が変わると数え直し、前日までの行を消す', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T23:59:59Z') })
    const { budget, rows } = makeBudget({ AI_DAILY_LIMIT: '1', AI_DAILY_LIMIT_PER_CLIENT: '1' })
    expect(await budget.tryConsume('a')).toBe(true)
    expect(await budget.tryConsume('a')).toBe(false)

    vi.setSystemTime(new Date('2026-12-13T00:00:01Z'))
    expect(await budget.tryConsume('a')).toBe(true)
    expect(rows('usage_total')).toEqual([{ day: '2026-12-13', count: 1 }])
    expect(rows('usage_by_client')).toEqual([{ day: '2026-12-13', client: 'a', count: 1 }])
  })

  it('var が無ければ全体 2000 回・接続元ごと 20 回で止まる', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, storage } = makeBudget()
    expect((await consumeTimes(budget, 'a', 21)).filter(Boolean)).toHaveLength(20)

    storage.db.prepare('UPDATE usage_total SET count = 1999').run()
    expect(await budget.tryConsume('b')).toBe(true)
    expect(await budget.tryConsume('c')).toBe(false)
  })

  it('インスタンスを作り直しても（再起動）、保存した数から続ける', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const env = { AI_DAILY_LIMIT_PER_CLIENT: '2' }
    const { budget, storage } = makeBudget(env)
    expect(await budget.tryConsume('a')).toBe(true)
    const restarted = new AiBudget({ storage }, env)
    expect(await consumeTimes(restarted, 'a', 2)).toEqual([true, false])
  })

  it.each([[''], ['x'.repeat(MAX_CLIENT_KEY_LENGTH + 1)]])('接続元のキー %j は数えずに false', async (key) => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget()
    expect(await budget.tryConsume(key)).toBe(false)
    expect(rows('usage_total')).toEqual([])
  })
})
