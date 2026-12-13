import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_RANKING_DAILY_LIMIT,
  DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT,
  parseRankingClientDailyLimit,
  parseRankingDailyLimit,
} from '../worker/budget'
import {
  GLOBAL_EXHAUSTED_TTL_MS,
  isBudgetExhausted,
  markBudgetExhausted,
  rankingBudgetCache,
  resetBudgetCacheForTesting,
} from '../worker/budget-cache'

afterEach(() => {
  resetBudgetCacheForTesting()
  rankingBudgetCache.reset()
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
