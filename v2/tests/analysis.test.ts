import { describe, expect, it } from 'vitest'
import {
  analyzeSet,
  FIRST_ROUND_GAP_MS,
  LARGE_SPREAD_MS,
  levelOf,
  SLOW_AVERAGE_MS,
  SLOWER_TREND_MS,
  STEADY_SPREAD_MS,
  type Focus,
  type Level,
} from '../worker/analysis'

describe('analyzeSet: 数値の特徴', () => {
  it('平均・最速・最遅・差・標準偏差・前後半の差・何回目かを出す', () => {
    const features = analyzeSet([312, 287, 265, 251, 240])
    expect(features).toMatchObject({
      times: [312, 287, 265, 251, 240],
      average: 271,
      fastest: 240,
      fastestRound: 5,
      slowest: 312,
      slowestRound: 1,
      spread: 72,
      // 4〜5 回目の平均 245.5 − 1〜2 回目の平均 299.5 = −54（負は後半のほうが速い）
      trend: -54,
    })
    // 母標準偏差 √(((41)²+(16)²+(−6)²+(−20)²+(−31)²)/5) = √(3334/5) ≈ 25.82
    expect(features.stdDev).toBe(26)
  })

  it('同じ値が並ぶときは最初の回を最速・最遅にする', () => {
    const features = analyzeSet([250, 250, 250, 250, 250])
    expect(features).toMatchObject({ fastestRound: 1, slowestRound: 1, spread: 0, stdDev: 0, trend: 0 })
  })

  it('前後半の差は四捨五入した整数（正は後半のほうが遅い）', () => {
    expect(analyzeSet([200, 201, 300, 260, 261]).trend).toBe(60)
  })

  it('引数の配列は書き換えない', () => {
    const times = Object.freeze([312, 287, 265, 251, 240])
    expect(() => analyzeSet(times)).not.toThrow()
    expect(times).toEqual([312, 287, 265, 251, 240])
  })
})

describe('analyzeSet: そろっているか（isSteady）', () => {
  it('STEADY_SPREAD_MS は 30 ms', () => {
    expect(STEADY_SPREAD_MS).toBe(30)
  })

  it.each([
    ['差 0 ms', [250, 250, 250, 250, 250], true],
    ['差 29 ms', [250, 279, 260, 255, 265], true],
    ['差 30 ms（ちょうど）', [250, 280, 260, 255, 265], false],
    ['差 72 ms', [312, 287, 265, 251, 240], false],
  ])('%s → %s', (_label, times, expected) => {
    expect(analyzeSet(times as number[]).isSteady).toBe(expected)
  })
})

describe('levelOf: 平均からの目安', () => {
  it.each<[number, Level]>([
    [0, 'とても速い'],
    [199, 'とても速い'],
    [200, '速い'],
    [249, '速い'],
    [250, 'ふつう'],
    [299, 'ふつう'],
    [300, 'ややゆっくり'],
    [349, 'ややゆっくり'],
    [350, 'ゆっくり'],
    [10_000, 'ゆっくり'],
  ])('平均 %i ms は「%s」', (average, level) => {
    expect(levelOf(average)).toBe(level)
  })
})

describe('analyzeSet: 観点（focus）の選び方', () => {
  it.each<[string, number[], Focus]>([
    ['1 回目だけ大きく遅い', [420, 260, 250, 255, 248], '立ち上がり'],
    ['1 回目が最遅でも差が小さければ立ち上がりにしない', [300, 260, 250, 255, 248], '維持と次の目標'],
    ['後半ほど遅くなる', [230, 240, 260, 320, 360], '後半の集中'],
    ['1 回だけ飛び抜けて遅い（ばらつき）', [250, 240, 520, 245, 255], 'ばらつき'],
    ['上下に散らばる', [220, 380, 240, 360, 250], 'ばらつき'],
    ['全体にゆっくりで安定', [420, 410, 430, 415, 425], '構え方'],
    ['速くて安定', [210, 205, 215, 208, 212], '維持と次の目標'],
    ['ふつうの速さで安定', [280, 290, 275, 285, 270], '維持と次の目標'],
  ])('%s → %s', (_label, times, focus) => {
    expect(analyzeSet(times).focus).toBe(focus)
  })

  it('境界: 1 回目と残りの平均の差がちょうど FIRST_ROUND_GAP_MS なら立ち上がり', () => {
    const rest = [250, 250, 250, 250]
    expect(analyzeSet([250 + FIRST_ROUND_GAP_MS, ...rest]).focus).toBe('立ち上がり')
    expect(analyzeSet([250 + FIRST_ROUND_GAP_MS - 1, ...rest]).focus).not.toBe('立ち上がり')
  })

  it('境界: 前後半の差は丸めた値で判定し、プロンプトに出す値と食い違わない（39.5 ms → 40 ms → 後半の集中）', () => {
    const features = analyzeSet([250, 250, 260, 289, 290])
    expect(features.trend).toBe(SLOWER_TREND_MS)
    expect(features.focus).toBe('後半の集中')
    // 38.5 ms は 39 ms に丸めるので後半の集中にしない
    expect(analyzeSet([250, 250, 260, 288, 289]).trend).toBe(SLOWER_TREND_MS - 1)
    expect(analyzeSet([250, 250, 260, 288, 289]).focus).not.toBe('後半の集中')
  })

  it('境界: 前後半の差がちょうど SLOWER_TREND_MS なら後半の集中', () => {
    expect(analyzeSet([250, 250, 260, 250 + SLOWER_TREND_MS, 250 + SLOWER_TREND_MS]).focus).toBe('後半の集中')
    expect(analyzeSet([250, 250, 260, 249 + SLOWER_TREND_MS, 249 + SLOWER_TREND_MS]).focus).not.toBe('後半の集中')
  })

  it('境界: 最速と最遅の差がちょうど LARGE_SPREAD_MS ならばらつき', () => {
    expect(analyzeSet([250, 250 + LARGE_SPREAD_MS, 250, 250, 250]).focus).toBe('ばらつき')
    expect(analyzeSet([250, 249 + LARGE_SPREAD_MS, 250, 250, 250]).focus).toBe('維持と次の目標')
  })

  it('境界: 平均がちょうど SLOW_AVERAGE_MS なら構え方', () => {
    expect(analyzeSet(Array(5).fill(SLOW_AVERAGE_MS)).focus).toBe('構え方')
    expect(analyzeSet(Array(5).fill(SLOW_AVERAGE_MS - 1)).focus).toBe('維持と次の目標')
  })

  it('立ち上がりは後半の集中より先に見る（1 回目が遅いと前後半の差は負になる）', () => {
    expect(analyzeSet([400, 250, 250, 300, 300]).focus).toBe('立ち上がり')
  })

  it('後半の集中はばらつきより先に見る（遅くなる流れは差も大きい）', () => {
    expect(analyzeSet([200, 210, 250, 330, 340]).focus).toBe('後半の集中')
  })

  it('ばらつきは構え方より先に見る（遅くても散らばりが目立つならそちら）', () => {
    expect(analyzeSet([400, 600, 400, 420, 410]).focus).toBe('ばらつき')
  })
})
