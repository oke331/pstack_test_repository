import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_RANKING_DAILY_LIMIT,
  DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT,
  parseRankingClientDailyLimit,
  parseRankingDailyLimit,
} from '../worker/budget'
import {
  CLIENT_EXHAUSTED_MAX_ENTRIES,
  CLIENT_EXHAUSTED_TTL_MS,
  createClientExhaustionCache,
  GLOBAL_EXHAUSTED_TTL_MS,
  isBudgetExhausted,
  markBudgetExhausted,
  rankingBudgetCache,
  rankingClientCache,
  resetBudgetCacheForTesting,
} from '../worker/budget-cache'

afterEach(() => {
  resetBudgetCacheForTesting()
  rankingBudgetCache.reset()
  rankingClientCache.reset()
})

describe('全体順位の 1 日の上限（RANKING_DAILY_LIMIT・RANKING_DAILY_LIMIT_PER_CLIENT）', () => {
  it('既定は全体 5000 回、接続元ごと 30 回', () => {
    expect(DEFAULT_RANKING_DAILY_LIMIT).toBe(5000)
    expect(DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT).toBe(30)
  })

  it.each([
    ['5000', 5000],
    [' 7 ', 7],
    ['0', 0],
  ])('%j → %d（0 は「受け付けない」）', (raw, expected) => {
    expect(parseRankingDailyLimit(raw)).toBe(expected)
    expect(parseRankingClientDailyLimit(raw)).toBe(expected)
  })

  it.each([[undefined], [''], ['-1'], ['1.5'], ['abc'], ['1e3'], ['99999999999999999999']])('不正な値 %j は既定値に戻す', (raw) => {
    expect(parseRankingDailyLimit(raw)).toBe(DEFAULT_RANKING_DAILY_LIMIT)
    expect(parseRankingClientDailyLimit(raw)).toBe(DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT)
  })
})

describe('全体の上限切れの記憶: 全体順位と AI コメントは別々に覚える', () => {
  const DAY = '2026-12-13'
  const NOW = Date.parse('2026-12-13T10:00:00Z')

  it('全体順位の上限切れを覚えても、AI コメントの予算切れにはならない（逆も同じ）', () => {
    rankingBudgetCache.mark(DAY, NOW)
    expect(rankingBudgetCache.isExhausted(DAY, NOW + 1)).toBe(true)
    expect(isBudgetExhausted(DAY, NOW + 1)).toBe(false)

    rankingBudgetCache.reset()
    markBudgetExhausted(DAY, NOW)
    expect(isBudgetExhausted(DAY, NOW + 1)).toBe(true)
    expect(rankingBudgetCache.isExhausted(DAY, NOW + 1)).toBe(false)
  })

  it('全体順位も 60 秒・同じ UTC の日のうちだけ覚え、時計が戻ったら使わない', () => {
    rankingBudgetCache.mark(DAY, NOW)
    expect(rankingBudgetCache.isExhausted(DAY, NOW + GLOBAL_EXHAUSTED_TTL_MS - 1)).toBe(true)
    expect(rankingBudgetCache.isExhausted(DAY, NOW + GLOBAL_EXHAUSTED_TTL_MS)).toBe(false)
    expect(rankingBudgetCache.isExhausted('2026-12-14', NOW + 1)).toBe(false)
    expect(rankingBudgetCache.isExhausted(DAY, NOW - 1)).toBe(false)
  })
})

describe('接続元ごとの上限切れの記憶（createClientExhaustionCache）', () => {
  const DAY = '2026-12-13'
  const NEXT_DAY = '2026-12-14'
  const NOW = Date.parse('2026-12-13T10:00:00Z')

  it(`既定は ${CLIENT_EXHAUSTED_TTL_MS / 60_000} 分・${CLIENT_EXHAUSTED_MAX_ENTRIES} 件まで覚える`, () => {
    expect(CLIENT_EXHAUSTED_MAX_ENTRIES).toBe(1000)
    // 接続元ごとの上限は 1 日単位なので、全体の上限切れ（60 秒）より長く覚えてよい
    expect(CLIENT_EXHAUSTED_TTL_MS).toBe(10 * 60_000)
    const cache = createClientExhaustionCache()
    cache.mark(DAY, 'a', NOW)
    expect(cache.isExhausted(DAY, 'a', NOW + CLIENT_EXHAUSTED_TTL_MS - 1)).toBe(true)
    expect(cache.isExhausted(DAY, 'a', NOW + CLIENT_EXHAUSTED_TTL_MS)).toBe(false)
  })

  it('覚えた接続元だけが上限切れで、ほかの接続元は上限切れにならない', () => {
    const cache = createClientExhaustionCache()
    cache.mark(DAY, 'a', NOW)
    expect(cache.isExhausted(DAY, 'a', NOW + 1)).toBe(true)
    expect(cache.isExhausted(DAY, 'b', NOW + 1)).toBe(false)
  })

  it('TTL を過ぎた記憶は使わず、消す', () => {
    const cache = createClientExhaustionCache()
    cache.mark(DAY, 'a', NOW)
    expect(cache.isExhausted(DAY, 'a', NOW + CLIENT_EXHAUSTED_TTL_MS)).toBe(false)
    expect(cache.size()).toBe(0)
  })

  it('UTC の日付が変わったら、前の日の記憶をすべて忘れる', () => {
    const cache = createClientExhaustionCache()
    cache.mark(DAY, 'a', NOW)
    cache.mark(DAY, 'b', NOW)
    expect(cache.isExhausted(NEXT_DAY, 'a', NOW + 1)).toBe(false)
    expect(cache.size()).toBe(0)

    cache.mark(DAY, 'a', NOW)
    cache.mark(NEXT_DAY, 'c', NOW + 1)
    expect(cache.size()).toBe(1)
    expect(cache.isExhausted(NEXT_DAY, 'c', NOW + 2)).toBe(true)
  })

  it('重なったリクエストが前の時刻で mark しても、ほかの記憶を消さない', () => {
    const cache = createClientExhaustionCache()
    cache.mark(DAY, 'b', NOW + 10)
    cache.mark(DAY, 'a', NOW)
    expect(cache.size()).toBe(2)
    expect(cache.isExhausted(DAY, 'a', NOW + 5)).toBe(true)
    expect(cache.isExhausted(DAY, 'b', NOW + 5)).toBe(true)
    expect(cache.isExhausted(DAY, 'a', NOW + CLIENT_EXHAUSTED_TTL_MS)).toBe(false)
    expect(cache.isExhausted(DAY, 'b', NOW + CLIENT_EXHAUSTED_TTL_MS)).toBe(true)
  })

  it('件数の上限を超えたら、いちばん古い記憶から捨てる（件数は上限を超えない）', () => {
    const cache = createClientExhaustionCache(3)
    for (const [index, key] of ['a', 'b', 'c', 'd'].entries()) cache.mark(DAY, key, NOW + index)
    expect(cache.size()).toBe(3)
    expect(cache.isExhausted(DAY, 'a', NOW + 10)).toBe(false)
    expect(['b', 'c', 'd'].map((key) => cache.isExhausted(DAY, key, NOW + 10))).toEqual([true, true, true])
  })

  it('同じ接続元を覚え直すと新しい記憶になり、捨てる順番も後ろに回る', () => {
    const cache = createClientExhaustionCache(2)
    cache.mark(DAY, 'a', NOW)
    cache.mark(DAY, 'b', NOW + 1)
    cache.mark(DAY, 'a', NOW + 2)
    cache.mark(DAY, 'c', NOW + 3)
    expect(cache.size()).toBe(2)
    expect(cache.isExhausted(DAY, 'b', NOW + 4)).toBe(false)
    expect(cache.isExhausted(DAY, 'a', NOW + CLIENT_EXHAUSTED_TTL_MS + 1)).toBe(true)
  })

  it('たくさんの接続元を覚えても、既定の上限の件数を超えない', () => {
    const cache = createClientExhaustionCache()
    for (let index = 0; index < CLIENT_EXHAUSTED_MAX_ENTRIES * 3; index += 1) cache.mark(DAY, `client-${index}`, NOW)
    expect(cache.size()).toBe(CLIENT_EXHAUSTED_MAX_ENTRIES)
  })

  it.each([0, -1, 1.5, Number.NaN])('件数の上限 %s は受け付けない（RangeError）', (maxEntries) => {
    expect(() => createClientExhaustionCache(maxEntries)).toThrow(RangeError)
  })

  it('reset で全部忘れる。全体順位の接続元の記憶は、全体の上限切れの記憶とは別', () => {
    rankingClientCache.mark(DAY, 'a', NOW)
    expect(rankingBudgetCache.isExhausted(DAY, NOW + 1)).toBe(false)
    rankingClientCache.reset()
    expect(rankingClientCache.size()).toBe(0)
  })
})
