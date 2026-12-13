import { describe, expect, it } from 'vitest'
import { ROUNDS_PER_SET } from '../src/logic'
import {
  isPlausibleSet,
  isPlausibleTime,
  isRankResult,
  MAX_PLAUSIBLE_MS,
  MIN_PLAUSIBLE_MS,
  topPercent,
} from '../src/ranking'

const SET = [312, 287, 265, 251, 240]

describe('記録として受け付ける範囲（人の反応の限界）', () => {
  it('範囲は 100〜5000 ms（名前付きの定数）', () => {
    expect(MIN_PLAUSIBLE_MS).toBe(100)
    expect(MAX_PLAUSIBLE_MS).toBe(5000)
  })

  it.each([MIN_PLAUSIBLE_MS, 250, MAX_PLAUSIBLE_MS])('%d ms は受け付ける（境界を含む）', (ms) => {
    expect(isPlausibleTime(ms)).toBe(true)
  })

  it.each([MIN_PLAUSIBLE_MS - 1, MAX_PLAUSIBLE_MS + 1, 0, -1, 250.5, Number.NaN, Infinity, '250', null, undefined])(
    '%j は受け付けない',
    (ms) => {
      expect(isPlausibleTime(ms)).toBe(false)
    },
  )

  it('5 回分そろい、すべて範囲内のセットだけを受け付ける', () => {
    expect(isPlausibleSet(SET)).toBe(true)
    expect(isPlausibleSet(SET.slice(0, ROUNDS_PER_SET - 1))).toBe(false)
    expect(isPlausibleSet([...SET, 300])).toBe(false)
    expect(isPlausibleSet([...SET.slice(0, 4), MIN_PLAUSIBLE_MS - 1])).toBe(false)
    expect(isPlausibleSet([])).toBe(false)
  })
})

describe('isRankResult: 順位の返事の形', () => {
  it.each([
    { rank: 1, total: 1 },
    { rank: 123, total: 4567 },
    { rank: 4567, total: 4567 },
  ])('%j は正しい', (value) => {
    expect(isRankResult(value)).toBe(true)
  })

  it.each([
    null,
    undefined,
    'x',
    [],
    {},
    { rank: 0, total: 1 },
    { rank: 2, total: 1 },
    { rank: 1.5, total: 2 },
    { rank: 1, total: '2' },
    { rank: '1', total: 2 },
    { rank: 1, total: Number.MAX_SAFE_INTEGER + 1 },
  ])('%j は正しくない', (value) => {
    expect(isRankResult(value)).toBe(false)
  })
})

describe('topPercent: 上位何 % か（切り上げ、最小 1 %）', () => {
  it.each([
    [123, 4567, 3],
    [1, 4567, 1],
    [1, 1, 100],
    [1, 100_000, 1],
    [50, 100, 50],
    [51, 100, 51],
    [100, 100, 100],
    // 3 / 100 * 100 は浮動小数点で 3.0000000000000004 になり、素直に切り上げると 4 になる
    [3, 100, 3],
    [7, 100, 7],
  ])('%d 位 / %d → 上位 %d%%', (rank, total, expected) => {
    expect(topPercent(rank, total)).toBe(expected)
  })
})
