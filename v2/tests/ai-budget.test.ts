import { afterEach, describe, expect, it, vi } from 'vitest'
import { AiBudget, type AiBudgetEnv } from '../worker/ai-budget'
import {
  DEFAULT_AI_DAILY_LIMIT,
  DEFAULT_AI_DAILY_LIMIT_PER_CLIENT,
  isValidClientKey,
  MAX_CLIENT_KEY_LENGTH,
  parseClientDailyLimit,
  parseDailyLimit,
  type BudgetResult,
  judgeUsage,
  utcDay,
} from '../worker/budget'
import { makeSqlStorage, makeState } from './stubs/sql-storage'

afterEach(() => {
  vi.useRealTimers()
})

describe('parseDailyLimit: AI_DAILY_LIMIT を 0 以上の整数として読む', () => {
  it('既定は 900（3 行のコメントで 1 回の Neurons が増えたため。無料枠に 1 割ほど余裕を残す。仕様 9.2）', () => {
    expect(DEFAULT_AI_DAILY_LIMIT).toBe(900)
  })

  it.each([
    ['2000', 2000],
    ['1', 1],
    [' 150 ', 150],
    ['0', 0],
    ['00', 0],
  ])('%j → %d（0 は「AI を呼ばない」）', (raw, expected) => {
    expect(parseDailyLimit(raw)).toBe(expected)
  })

  it.each([[undefined], [''], ['-5'], ['-0'], ['1.5'], ['abc'], ['1e3'], ['0x10'], ['99999999999999999999']])(
    '不正な値 %j は 900 に戻す',
    (raw) => {
      expect(parseDailyLimit(raw)).toBe(DEFAULT_AI_DAILY_LIMIT)
    },
  )
})

describe('parseClientDailyLimit: AI_DAILY_LIMIT_PER_CLIENT を 0 以上の整数として読む', () => {
  it('既定は 20', () => {
    expect(DEFAULT_AI_DAILY_LIMIT_PER_CLIENT).toBe(20)
  })

  it.each([
    ['20', 20],
    ['1', 1],
    [' 50 ', 50],
    ['0', 0],
  ])('%j → %d（0 は「AI を呼ばない」）', (raw, expected) => {
    expect(parseClientDailyLimit(raw)).toBe(expected)
  })

  it.each([[undefined], [''], ['-1'], ['2.5'], ['twenty'], ['1e2'], ['99999999999999999999']])(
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

describe('judgeUsage: 全体と接続元の両方が上限の手前なら ok、断るときはどちらの上限かを返す', () => {
  const limits = { total: 3, client: 2 }

  it.each<[{ total: number; client: number }, BudgetResult]>([
    [{ total: 0, client: 0 }, 'ok'],
    [{ total: 2, client: 1 }, 'ok'],
    [{ total: 3, client: 0 }, 'global'],
    [{ total: 0, client: 2 }, 'client'],
    // 両方とも上限なら全体を優先する（Worker はこれを見てその日の残りを Durable Object に聞かない）
    [{ total: 5, client: 5 }, 'global'],
  ])('%j → %s', (usage, expected) => {
    expect(judgeUsage(usage, limits)).toBe(expected)
  })

  it('上限 0 なら、使用数 0 でも断る', () => {
    expect(judgeUsage({ total: 0, client: 0 }, { total: 0, client: 20 })).toBe('global')
    expect(judgeUsage({ total: 0, client: 0 }, { total: 2000, client: 0 })).toBe('client')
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
  const budget = new AiBudget(makeState(storage), env)
  const rows = (table: string) => storage.db.prepare(`SELECT * FROM ${table} ORDER BY day, 1`).all()
  return { budget, storage, rows }
}

async function consumeTimes(budget: AiBudget, client: string, times: number): Promise<BudgetResult[]> {
  const results: BudgetResult[] = []
  for (let i = 0; i < times; i += 1) results.push(await budget.consume(client))
  return results
}

describe('AiBudget.consume（Durable Object、SQLite）: 理由付きで 1 回分を使う', () => {
  it('接続元ごとの上限まで ok、そのあとは client。他の接続元は別に数える', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget({ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '2' })
    expect(await consumeTimes(budget, '203.0.113.7', 3)).toEqual(['ok', 'ok', 'client'])
    expect(await consumeTimes(budget, '198.51.100.1', 3)).toEqual(['ok', 'ok', 'client'])
  })

  it('全体の上限に達したら、まだ使っていない接続元も global', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget({ AI_DAILY_LIMIT: '3', AI_DAILY_LIMIT_PER_CLIENT: '2' })
    expect(await consumeTimes(budget, 'a', 2)).toEqual(['ok', 'ok'])
    expect(await consumeTimes(budget, 'b', 2)).toEqual(['ok', 'global'])
    expect(await budget.consume('c')).toBe('global')
  })

  it.each([
    [{ AI_DAILY_LIMIT: '0' }, 'global'],
    [{ AI_DAILY_LIMIT_PER_CLIENT: '0' }, 'client'],
  ] as const)('%j なら 1 回目から断り（%s）、何も保存しない', async (env, expected) => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget(env)
    expect(await consumeTimes(budget, 'a', 2)).toEqual([expected, expected])
    expect(rows('usage_total')).toEqual([])
    expect(rows('usage_by_client')).toEqual([])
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
    expect(await budget.consume('a')).toBe('ok')
    expect(await budget.consume('b')).toBe('global')
    expect(rows('usage_total')).toEqual([{ day: '2026-12-12', count: 1 }])
    expect(rows('usage_by_client')).toEqual([{ day: '2026-12-12', client: 'a', count: 1 }])
  })

  it('同時に呼ばれても上限を超えない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget({ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '20' })
    const results = await Promise.all(Array.from({ length: 30 }, () => budget.consume('a')))
    expect(results.filter((r) => r === 'ok')).toHaveLength(20)
  })

  it('UTC の日付が変わると数え直し、前日までの行を消す', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T23:59:59Z') })
    const { budget, rows } = makeBudget({ AI_DAILY_LIMIT: '1', AI_DAILY_LIMIT_PER_CLIENT: '1' })
    expect(await budget.consume('a')).toBe('ok')
    expect(await budget.consume('a')).toBe('global')

    vi.setSystemTime(new Date('2026-12-13T00:00:01Z'))
    expect(await budget.consume('a')).toBe('ok')
    expect(rows('usage_total')).toEqual([{ day: '2026-12-13', count: 1 }])
    expect(rows('usage_by_client')).toEqual([{ day: '2026-12-13', client: 'a', count: 1 }])
  })

  it('var が無ければ全体 900 回・接続元ごと 20 回で止まる', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, storage } = makeBudget()
    expect((await consumeTimes(budget, 'a', 21)).filter((r) => r === 'ok')).toHaveLength(20)

    storage.db.prepare('UPDATE usage_total SET count = 899').run()
    expect(await budget.consume('b')).toBe('ok')
    expect(await budget.consume('c')).toBe('global')
  })

  it('インスタンスを作り直しても（再起動）、保存した数から続ける', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const env = { AI_DAILY_LIMIT_PER_CLIENT: '2' }
    const { budget, storage } = makeBudget(env)
    expect(await budget.consume('a')).toBe('ok')
    const restarted = new AiBudget(makeState(storage), env)
    expect(await consumeTimes(restarted, 'a', 2)).toEqual(['ok', 'client'])
  })

  it.each([[''], ['x'.repeat(MAX_CLIENT_KEY_LENGTH + 1)]])('接続元のキー %j は数えずに client（全体の予算切れとは扱わない）', async (key) => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget()
    expect(await budget.consume(key)).toBe('client')
    expect(rows('usage_total')).toEqual([])
  })

  it('保存する表の形は変えない（usage_total と usage_by_client の 2 つだけ）', () => {
    const { storage } = makeBudget()
    const columns = (table: string) =>
      storage.db.prepare(`PRAGMA table_info(${table})`).all().map((c) => [c.name, c.type, c.notnull, c.pk])
    const tables = storage.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()
    expect(tables.map((t) => t.name)).toEqual(['usage_by_client', 'usage_total'])
    expect(columns('usage_total')).toEqual([
      ['day', 'TEXT', 0, 1],
      ['count', 'INTEGER', 1, 0],
    ])
    expect(columns('usage_by_client')).toEqual([
      ['day', 'TEXT', 1, 1],
      ['client', 'TEXT', 1, 2],
      ['count', 'INTEGER', 1, 0],
    ])
  })
})

describe('AiBudget.tryConsume: 旧版 Worker 向けに boolean のまま残す（使えたときだけ true）', () => {
  // 段階的デプロイの間、旧版 Worker は新版の Durable Object の tryConsume を呼び、戻り値を真偽で読む。
  // 文字列（'client' / 'global'）を返すと真とみなされて予算を無視されるので、boolean を返し続ける
  it.each<[AiBudgetEnv, string[], boolean[]]>([
    [{ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '1' }, ['a', 'a'], [true, false]],
    [{ AI_DAILY_LIMIT: '1', AI_DAILY_LIMIT_PER_CLIENT: '5' }, ['a', 'b'], [true, false]],
    [{ AI_DAILY_LIMIT: '0' }, ['a'], [false]],
    [{ AI_DAILY_LIMIT_PER_CLIENT: '0' }, ['a'], [false]],
  ])('%j で %j の順に呼ぶと %j（ok だけ true、client・global は false）', async (env, clients, expected) => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget } = makeBudget(env)
    const results: unknown[] = []
    for (const client of clients) results.push(await budget.tryConsume(client))
    expect(results).toEqual(expected)
    for (const result of results) expect(typeof result).toBe('boolean')
  })

  it('不正なキーは false で、何も保存しない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget()
    expect(await budget.tryConsume('')).toBe(false)
    expect(rows('usage_total')).toEqual([])
  })

  it('consume と同じ数を使う（tryConsume で使った分は consume からも見える）', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { budget, rows } = makeBudget({ AI_DAILY_LIMIT: '100', AI_DAILY_LIMIT_PER_CLIENT: '2' })
    expect(await budget.tryConsume('a')).toBe(true)
    expect(await budget.consume('a')).toBe('ok')
    expect(await budget.tryConsume('a')).toBe(false)
    expect(await budget.consume('a')).toBe('client')
    expect(rows('usage_total')).toEqual([{ day: '2026-12-12', count: 2 }])
  })
})
