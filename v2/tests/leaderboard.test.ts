import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_PLAUSIBLE_MS, MIN_PLAUSIBLE_MS } from '../src/ranking'
import { MAX_CLIENT_KEY_LENGTH } from '../worker/budget'
import { Leaderboard, type LeaderboardEnv } from '../worker/leaderboard'
import { makeSqlStorage, makeState, type FakeStorage } from './stubs/sql-storage'

const CLIENT = '203.0.113.7'
/** 上限に当たらないよう大きくした設定（順位の数え方だけを見るテスト用） */
const NO_CAPS: LeaderboardEnv = { RANKING_DAILY_LIMIT: '1000000', RANKING_DAILY_LIMIT_PER_CLIENT: '1000000' }

function makeLeaderboard(env: LeaderboardEnv = NO_CAPS, storage: FakeStorage = makeSqlStorage()) {
  const leaderboard = new Leaderboard(makeState(storage), env)
  const scores = () => storage.db.prepare('SELECT score_ms, count FROM score_counts ORDER BY score_ms').all()
  const rows = (table: string) => storage.db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()
  return { leaderboard, storage, scores, rows }
}

/** SQL で表を全部読んで数えた順位と全セット数（Fenwick tree の答えと比べる相手） */
function rankByScan(storage: FakeStorage, scoreMs: number) {
  const row = storage.db
    .prepare(
      'SELECT COALESCE(SUM(CASE WHEN score_ms < ? THEN count END), 0) AS below, COALESCE(SUM(count), 0) AS total FROM score_counts',
    )
    .get(scoreMs) as { below: number; total: number }
  return { rank: row.below + 1, total: row.total }
}

/** 決まった種から作る疑似乱数 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Leaderboard.submit: 順位の数え方', () => {
  it('最初の 1 セットは 1 位 / 1', async () => {
    const { leaderboard, scores } = makeLeaderboard()
    expect(await leaderboard.submit(250, CLIENT)).toEqual({ ok: true, rank: 1, total: 1 })
    expect(scores()).toEqual([{ score_ms: 250, count: 1 }])
  })

  it('順位 = 自分より速い（小さい）平均のセット数 + 1。全体はこのセットを含めた数', async () => {
    const { leaderboard } = makeLeaderboard()
    for (const score of [200, 300, 400]) await leaderboard.submit(score, CLIENT)
    expect(await leaderboard.submit(350, CLIENT)).toEqual({ ok: true, rank: 3, total: 4 })
    expect(await leaderboard.submit(150, CLIENT)).toEqual({ ok: true, rank: 1, total: 5 })
    expect(await leaderboard.submit(999, CLIENT)).toEqual({ ok: true, rank: 6, total: 6 })
  })

  it('同じ平均は同じ順位（同着）。行は増やさず数を 1 増やす', async () => {
    const { leaderboard, scores } = makeLeaderboard()
    await leaderboard.submit(200, CLIENT)
    expect(await leaderboard.submit(300, CLIENT)).toEqual({ ok: true, rank: 2, total: 2 })
    expect(await leaderboard.submit(300, CLIENT)).toEqual({ ok: true, rank: 2, total: 3 })
    expect(scores()).toEqual([
      { score_ms: 200, count: 1 },
      { score_ms: 300, count: 2 },
    ])
  })

  it('範囲の境界（100 ms と 5000 ms）は受け付ける', async () => {
    const { leaderboard } = makeLeaderboard()
    expect(await leaderboard.submit(MIN_PLAUSIBLE_MS, CLIENT)).toEqual({ ok: true, rank: 1, total: 1 })
    expect(await leaderboard.submit(MAX_PLAUSIBLE_MS, CLIENT)).toEqual({ ok: true, rank: 2, total: 2 })
  })

  it('乱数の記録で、毎回 SQL で全部数えた答えと一致する（メモリの木と表がずれない）', async () => {
    const { leaderboard, storage } = makeLeaderboard()
    const random = seededRandom(7)
    for (let i = 0; i < 400; i += 1) {
      const score = MIN_PLAUSIBLE_MS + Math.floor(random() * (MAX_PLAUSIBLE_MS - MIN_PLAUSIBLE_MS + 1))
      const result = await leaderboard.submit(score, `198.51.100.${i % 200}`)
      expect(result).toEqual({ ok: true, ...rankByScan(storage, score) })
    }
  })

  it('作り直しても前の記録で順位を数える（起動後の最初の受け付けで表から木を作る）', async () => {
    const storage = makeSqlStorage()
    const first = makeLeaderboard(NO_CAPS, storage)
    for (const score of [200, 300, 300, 400]) await first.leaderboard.submit(score, CLIENT)
    const restarted = makeLeaderboard(NO_CAPS, storage)
    expect(await restarted.leaderboard.submit(350, CLIENT)).toEqual({ ok: true, rank: 4, total: 5 })
  })

  it('表の作成は blockConcurrencyWhile の中で行う（終わるまで RPC を受けない）', () => {
    const state = makeState()
    const block = vi.spyOn(state, 'blockConcurrencyWhile')
    new Leaderboard(state, NO_CAPS)
    expect(block).toHaveBeenCalledOnce()
  })

  /** storage.sql.exec に渡った文のうち、score_counts を読むもの */
  function scoreReads(exec: { mock: { calls: unknown[][] } }) {
    return exec.mock.calls.map(([query]) => String(query)).filter((q) => /^\s*select[\s\S]*score_counts/i.test(q))
  }

  it('起動しただけでは score_counts を読まない（起動のたびの全件読みを、受け付けた送信のときだけにする）', async () => {
    const storage = makeSqlStorage()
    const first = makeLeaderboard(NO_CAPS, storage)
    for (const score of [200, 300]) await first.leaderboard.submit(score, CLIENT)
    const exec = vi.spyOn(storage.sql, 'exec')
    makeLeaderboard(NO_CAPS, storage)
    expect(scoreReads(exec)).toEqual([])
  })

  it('上限で断る送信は score_counts を読まない（読むのは今日の数とこの接続元の数だけ）', async () => {
    const storage = makeSqlStorage()
    const first = makeLeaderboard(NO_CAPS, storage)
    for (const score of [200, 300]) await first.leaderboard.submit(score, CLIENT)
    const restarted = makeLeaderboard({ RANKING_DAILY_LIMIT: '0' }, storage)
    const exec = vi.spyOn(storage.sql, 'exec')
    expect(await restarted.leaderboard.submit(250, CLIENT)).toEqual({ ok: false, reason: 'global' })
    expect(scoreReads(exec)).toEqual([])
  })

  it('起動後に受け付けた最初の送信で 1 回だけ score_counts を読み、そのセットを二重に数えない', async () => {
    const storage = makeSqlStorage()
    const first = makeLeaderboard(NO_CAPS, storage)
    for (const score of [200, 300, 300]) await first.leaderboard.submit(score, CLIENT)
    const restarted = makeLeaderboard(NO_CAPS, storage)
    const exec = vi.spyOn(storage.sql, 'exec')
    expect(await restarted.leaderboard.submit(250, CLIENT)).toEqual({ ok: true, rank: 2, total: 4 })
    expect(await restarted.leaderboard.submit(300, CLIENT)).toEqual({ ok: true, rank: 3, total: 5 })
    expect(scoreReads(exec)).toHaveLength(1)
  })

  it('submit は score_counts を読まない（読む行は今日の数とこの接続元の数だけ。表の大きさに比例しない）', async () => {
    const { leaderboard, storage } = makeLeaderboard()
    for (let score = MIN_PLAUSIBLE_MS; score < MIN_PLAUSIBLE_MS + 50; score += 1) await leaderboard.submit(score, CLIENT)
    const exec = vi.spyOn(storage.sql, 'exec')
    await leaderboard.submit(4000, CLIENT)
    const queries = exec.mock.calls.map(([query]) => query.replace(/\s+/g, ' ').trim())
    const selects = queries.filter((q) => /^select/i.test(q))
    expect(selects).toHaveLength(2)
    expect(selects.every((q) => /FROM submissions_(total|by_client) WHERE day = \?( AND client = \?)?$/.test(q))).toBe(true)
    expect(queries.some((q) => /^select.*score_counts/i.test(q))).toBe(false)
  })

  it.each([MIN_PLAUSIBLE_MS - 1, MAX_PLAUSIBLE_MS + 1, 250.5, Number.NaN, '250', null])(
    '範囲外・整数でない平均 %j は例外を投げ、何も保存しない',
    async (score) => {
      const { leaderboard, scores, rows } = makeLeaderboard()
      await expect(leaderboard.submit(score as number, CLIENT)).rejects.toThrow(RangeError)
      expect(scores()).toEqual([])
      expect(rows('submissions_total')).toEqual([])
    },
  )

  it('途中で失敗したら何も残さず（表もメモリの木も）、次の順位がずれない', async () => {
    const { leaderboard, storage, scores, rows } = makeLeaderboard()
    await leaderboard.submit(200, CLIENT)
    const realExec = storage.sql.exec.bind(storage.sql)
    const failing = vi.spyOn(storage.sql, 'exec').mockImplementation(((query: string, ...bindings: never[]) => {
      if (/INSERT INTO score_counts/.test(query)) throw new Error('write failed')
      return realExec(query, ...bindings)
    }) as typeof storage.sql.exec)
    await expect(leaderboard.submit(100, CLIENT)).rejects.toThrow('write failed')
    failing.mockRestore()
    expect(scores()).toEqual([{ score_ms: 200, count: 1 }])
    expect(rows('submissions_total')).toEqual([expect.objectContaining({ count: 1 })])
    expect(await leaderboard.submit(300, CLIENT)).toEqual({ ok: true, rank: 2, total: 2 })
  })
})

describe('Leaderboard.submit: 1 日（UTC）の上限', () => {
  it('接続元ごとの上限まで受け付け、そのあとは client。他の接続元は別に数える', async () => {
    const { leaderboard } = makeLeaderboard({ RANKING_DAILY_LIMIT: '100', RANKING_DAILY_LIMIT_PER_CLIENT: '2' })
    expect((await leaderboard.submit(200, 'a')).ok).toBe(true)
    expect((await leaderboard.submit(210, 'a')).ok).toBe(true)
    expect(await leaderboard.submit(220, 'a')).toEqual({ ok: false, reason: 'client' })
    expect(await leaderboard.submit(230, 'b')).toEqual({ ok: true, rank: 3, total: 3 })
  })

  it('全体の上限に達したら、まだ送っていない接続元も global', async () => {
    const { leaderboard } = makeLeaderboard({ RANKING_DAILY_LIMIT: '2', RANKING_DAILY_LIMIT_PER_CLIENT: '5' })
    await leaderboard.submit(200, 'a')
    await leaderboard.submit(210, 'b')
    expect(await leaderboard.submit(220, 'c')).toEqual({ ok: false, reason: 'global' })
  })

  it('上限で断ったときは何も保存せず、順位の数にも入れない', async () => {
    const { leaderboard, scores, rows } = makeLeaderboard({ RANKING_DAILY_LIMIT: '100', RANKING_DAILY_LIMIT_PER_CLIENT: '1' })
    await leaderboard.submit(300, 'a')
    await leaderboard.submit(100, 'a')
    expect(scores()).toEqual([{ score_ms: 300, count: 1 }])
    expect(rows('submissions_by_client')).toEqual([expect.objectContaining({ client: 'a', count: 1 })])
    expect(rows('submissions_total')).toEqual([expect.objectContaining({ count: 1 })])
    expect(await leaderboard.submit(200, 'b')).toEqual({ ok: true, rank: 1, total: 2 })
  })

  it.each<[LeaderboardEnv, 'global' | 'client']>([
    [{ RANKING_DAILY_LIMIT: '0', RANKING_DAILY_LIMIT_PER_CLIENT: '30' }, 'global'],
    [{ RANKING_DAILY_LIMIT: '5000', RANKING_DAILY_LIMIT_PER_CLIENT: '0' }, 'client'],
  ])('上限 "0" は受け付けない（%j → %s）', async (env, reason) => {
    const { leaderboard, scores } = makeLeaderboard(env)
    expect(await leaderboard.submit(250, CLIENT)).toEqual({ ok: false, reason })
    expect(scores()).toEqual([])
  })

  it('既定（未設定）は全体 5000 回・接続元ごと 30 回', async () => {
    const { leaderboard } = makeLeaderboard({})
    for (let i = 0; i < 30; i += 1) expect((await leaderboard.submit(250, CLIENT)).ok).toBe(true)
    expect(await leaderboard.submit(250, CLIENT)).toEqual({ ok: false, reason: 'client' })
  })

  it('日付が変わったら数え直し、前の日の行を消す（順位の表は消さない）', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T23:59:00Z') })
    const { leaderboard, rows, scores } = makeLeaderboard({ RANKING_DAILY_LIMIT: '100', RANKING_DAILY_LIMIT_PER_CLIENT: '1' })
    await leaderboard.submit(200, 'a')
    expect(await leaderboard.submit(200, 'a')).toEqual({ ok: false, reason: 'client' })
    vi.setSystemTime(new Date('2026-12-14T00:00:01Z'))
    expect(await leaderboard.submit(300, 'a')).toEqual({ ok: true, rank: 2, total: 2 })
    expect(rows('submissions_total')).toEqual([{ day: '2026-12-14', count: 1 }])
    expect(rows('submissions_by_client')).toEqual([{ day: '2026-12-14', client: 'a', count: 1 }])
    expect(scores()).toHaveLength(2)
  })

  it('次の日以降の最初の送信は、上限で断っても前の日の行（IP から作る接続元のキーを含む）を消す', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T12:00:00Z') })
    const { leaderboard, storage, rows } = makeLeaderboard({ RANKING_DAILY_LIMIT: '100', RANKING_DAILY_LIMIT_PER_CLIENT: '1' })
    await leaderboard.submit(200, 'a')
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'))
    // 次に届くまでは前の日の行が残る（送信が届かない間は消す機会が無い）
    expect(rows('submissions_by_client')).toEqual([{ day: '2026-12-13', client: 'a', count: 1 }])
    const refused = makeLeaderboard({ RANKING_DAILY_LIMIT: '0' }, storage)
    expect(await refused.leaderboard.submit(200, 'b')).toEqual({ ok: false, reason: 'global' })
    expect(rows('submissions_total')).toEqual([])
    expect(rows('submissions_by_client')).toEqual([])
  })

  it.each([[''], ['x'.repeat(MAX_CLIENT_KEY_LENGTH + 1)], [undefined], [null], [42]])(
    '不正な接続元のキー %j は client として断り、何も保存しない',
    async (key) => {
      const { leaderboard, scores, rows } = makeLeaderboard()
      expect(await leaderboard.submit(250, key as string)).toEqual({ ok: false, reason: 'client' })
      expect(scores()).toEqual([])
      expect(rows('submissions_total')).toEqual([])
    },
  )
})

describe('Leaderboard: 保存する表の形', () => {
  it('承認済みの 3 つの表だけを持つ（名前・時刻・1 セットごとの行は持たない。IP から作るキーは submissions_by_client にだけ持つ）', () => {
    const { storage } = makeLeaderboard()
    const tables = storage.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()
    expect(tables.map((t) => t.name)).toEqual(['score_counts', 'submissions_by_client', 'submissions_total'])
    const columns = (table: string) =>
      storage.db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => [c.name, c.type, c.notnull, c.pk])
    expect(columns('score_counts')).toEqual([
      ['score_ms', 'INTEGER', 0, 1],
      ['count', 'INTEGER', 1, 0],
    ])
    expect(columns('submissions_total')).toEqual([
      ['day', 'TEXT', 0, 1],
      ['count', 'INTEGER', 1, 0],
    ])
    expect(columns('submissions_by_client')).toEqual([
      ['day', 'TEXT', 1, 1],
      ['client', 'TEXT', 1, 2],
      ['count', 'INTEGER', 1, 0],
    ])
  })
})
