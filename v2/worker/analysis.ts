// AI コメントに渡す、1 セット（5 回）の記録の特徴を出す。仕様は 02_SPECIFICATION.md 9.2。
// 保存・時刻・乱数に触らない純粋な関数だけを置く。同じ記録なら必ず同じ特徴と観点になる。
//
// 観点（focus）は AI に「どこを見て助言するか」を 1 つだけ渡すためのもの。AI に選ばせると、
// どの記録にも似た無難な助言になりやすいので、ここで記録から決める。

import { summarize } from '../src/logic'

/**
 * 平均（ms）からの目安。大人が画面の色の変化に反応する時間の、おおまかな目安として置いた区切り。
 * 年齢・端末（画面の遅れ、タッチかキーか）で大きく変わるので、点数や評価としては使わない
 */
export const VERY_FAST_BELOW_MS = 200
export const FAST_BELOW_MS = 250
export const NORMAL_BELOW_MS = 300
export const RELAXED_BELOW_MS = 350

/** 1 回目が残り 4 回の平均よりこれ以上遅ければ「立ち上がり」を見る */
export const FIRST_ROUND_GAP_MS = 80
/** 4〜5 回目の平均が 1〜2 回目の平均よりこれ以上遅ければ「後半の集中」を見る */
export const SLOWER_TREND_MS = 40
/** 最速と最遅の差がこれ以上なら「ばらつき」を見る */
export const LARGE_SPREAD_MS = 120
/** 平均がこれ以上なら「構え方」を見る（目安の「ゆっくり」と同じ区切り） */
export const SLOW_AVERAGE_MS = RELAXED_BELOW_MS
/**
 * 最速と最遅の差がこれ未満なら「そろっている」とみなす。この程度の差は乱れとは言えないので、
 * 「維持と次の目標」では課題に差を挙げさせず、次の目標を書かせる（worker/prompt.ts）
 */
export const STEADY_SPREAD_MS = 30

export type Level = 'とても速い' | '速い' | 'ふつう' | 'ややゆっくり' | 'ゆっくり'

export type Focus = '立ち上がり' | '後半の集中' | 'ばらつき' | '構え方' | '維持と次の目標'

export interface SetFeatures {
  readonly times: readonly number[]
  /** 四捨五入した平均（summarize と同じ） */
  readonly average: number
  readonly fastest: number
  /** 最速の回（1 始まり）。同じ値なら最初の回 */
  readonly fastestRound: number
  readonly slowest: number
  /** 最遅の回（1 始まり）。同じ値なら最初の回 */
  readonly slowestRound: number
  /** 最遅 − 最速 */
  readonly spread: number
  /** 最遅 − 最速が STEADY_SPREAD_MS 未満 */
  readonly isSteady: boolean
  /** 母標準偏差（四捨五入） */
  readonly stdDev: number
  /** 4〜5 回目の平均 − 1〜2 回目の平均（四捨五入）。正なら後半のほうが遅い */
  readonly trend: number
  readonly level: Level
  readonly focus: Focus
}

/** 平均（ms）からの目安 */
export function levelOf(average: number): Level {
  if (average < VERY_FAST_BELOW_MS) return 'とても速い'
  if (average < FAST_BELOW_MS) return '速い'
  if (average < NORMAL_BELOW_MS) return 'ふつう'
  if (average < RELAXED_BELOW_MS) return 'ややゆっくり'
  return 'ゆっくり'
}

const mean = (values: readonly number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length

/** 記録の特徴から観点を 1 つ選ぶ。上から順に見て、最初に当てはまったものにする */
function chooseFocus(times: readonly number[], trend: number, spread: number, average: number): Focus {
  const [first, ...rest] = times
  if (first !== undefined && rest.length > 0 && first - mean(rest) >= FIRST_ROUND_GAP_MS) return '立ち上がり'
  if (trend >= SLOWER_TREND_MS) return '後半の集中'
  if (spread >= LARGE_SPREAD_MS) return 'ばらつき'
  if (average >= SLOW_AVERAGE_MS) return '構え方'
  return '維持と次の目標'
}

/**
 * 1 セットの記録の特徴を出す。
 * @param times 1 セット分（5 件）の記録（ms）。検査済みの値を渡す（worker/index.ts の parseTimes）
 */
export function analyzeSet(times: readonly number[]): SetFeatures {
  const { average, fastest } = summarize(times)
  const slowest = Math.max(...times)
  const spread = slowest - fastest
  const exactMean = mean(times)
  const stdDev = Math.round(Math.sqrt(mean(times.map((t) => (t - exactMean) ** 2))))
  // 観点の判定とプロンプトの文で同じ値を使うよう、丸めてから比べる（39.5 ms は 40 ms として後半の集中）。
  // −0 は 0 にそろえる（プロンプトに「-0」と出さない）
  const trend = Math.round(mean(times.slice(-2)) - mean(times.slice(0, 2))) + 0
  return {
    times,
    average,
    fastest,
    fastestRound: times.indexOf(fastest) + 1,
    slowest,
    slowestRound: times.indexOf(slowest) + 1,
    spread,
    isSteady: spread < STEADY_SPREAD_MS,
    stdDev,
    trend,
    level: levelOf(average),
    focus: chooseFocus(times, trend, spread, average),
  }
}
