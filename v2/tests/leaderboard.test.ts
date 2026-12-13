import { describe, expect, it } from 'vitest'
import { MAX_PLAUSIBLE_MS, MIN_PLAUSIBLE_MS } from '../src/ranking'
import { Leaderboard } from '../worker/leaderboard'
import { makeSqlStorage } from './stubs/sql-storage'

function makeLeaderboard() {
  const storage = makeSqlStorage()
  const leaderboard = new Leaderboard({ storage }, {})
  const rows = () => storage.db.prepare('SELECT score_ms, count FROM score_counts ORDER BY score_ms').all()
  return { leaderboard, storage, rows }
}

describe('Leaderboard.submit（Durable Object、SQLite）: 平均ごとのセット数を数え、順位を返す', () => {
  it('最初の 1 セットは 1 位 / 1', async () => {
    const { leaderboard, rows } = makeLeaderboard()
    expect(await leaderboard.submit(250)).toEqual({ rank: 1, total: 1 })
    expect(rows()).toEqual([{ score_ms: 250, count: 1 }])
  })

  it('順位 = 自分より速い（小さい）平均のセット数 + 1。全体はこのセットを含めた数', async () => {
    const { leaderboard } = makeLeaderboard()
    await leaderboard.submit(200)
    await leaderboard.submit(300)
    await leaderboard.submit(400)
    expect(await leaderboard.submit(350)).toEqual({ rank: 3, total: 4 })
    expect(await leaderboard.submit(150)).toEqual({ rank: 1, total: 5 })
    expect(await leaderboard.submit(999)).toEqual({ rank: 6, total: 6 })
  })

  it('同じ平均は同じ順位（同着）。行は増やさず数を 1 増やす', async () => {
    const { leaderboard, rows } = makeLeaderboard()
    await leaderboard.submit(200)
    expect(await leaderboard.submit(300)).toEqual({ rank: 2, total: 2 })
    expect(await leaderboard.submit(300)).toEqual({ rank: 2, total: 3 })
    expect(await leaderboard.submit(300)).toEqual({ rank: 2, total: 4 })
    expect(rows()).toEqual([
      { score_ms: 200, count: 1 },
      { score_ms: 300, count: 3 },
    ])
  })

  it('範囲の境界（100 ms と 5000 ms）は受け付ける', async () => {
    const { leaderboard } = makeLeaderboard()
    expect(await leaderboard.submit(MIN_PLAUSIBLE_MS)).toEqual({ rank: 1, total: 1 })
    expect(await leaderboard.submit(MAX_PLAUSIBLE_MS)).toEqual({ rank: 2, total: 2 })
  })

  it.each([MIN_PLAUSIBLE_MS - 1, MAX_PLAUSIBLE_MS + 1, 250.5, Number.NaN, '250', null])(
    '範囲外・整数でない値 %j は例外を投げ、何も保存しない',
    async (score) => {
      const { leaderboard, rows } = makeLeaderboard()
      await expect(leaderboard.submit(score as number)).rejects.toThrow()
      expect(rows()).toEqual([])
    },
  )

  it('数え上げの途中で失敗したら、増やした分も取り消す（1 つのトランザクション）', async () => {
    const { leaderboard, storage, rows } = makeLeaderboard()
    await leaderboard.submit(200)
    const realExec = storage.sql.exec.bind(storage.sql)
    storage.sql.exec = ((query: string, ...bindings: never[]) => {
      if (/^\s*select/i.test(query)) throw new Error('read failed')
      return realExec(query, ...bindings)
    }) as typeof storage.sql.exec
    await expect(leaderboard.submit(300)).rejects.toThrow('read failed')
    expect(rows()).toEqual([{ score_ms: 200, count: 1 }])
  })

  it('保存する表の形は承認済みのものから変えない（score_counts の 1 つだけ。名前・IP・時刻・1 セットごとの行は持たない）', () => {
    const { storage } = makeLeaderboard()
    const tables = storage.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()
    expect(tables.map((t) => t.name)).toEqual(['score_counts'])
    const columns = storage.db
      .prepare('PRAGMA table_info(score_counts)')
      .all()
      .map((c) => [c.name, c.type, c.notnull, c.pk])
    expect(columns).toEqual([
      ['score_ms', 'INTEGER', 0, 1],
      ['count', 'INTEGER', 1, 0],
    ])
  })

  it('同じ保存領域で作り直しても表を消さない（CREATE TABLE IF NOT EXISTS）', async () => {
    const { leaderboard, storage } = makeLeaderboard()
    await leaderboard.submit(200)
    const again = new Leaderboard({ storage }, {})
    expect(await again.submit(300)).toEqual({ rank: 2, total: 2 })
  })
})
