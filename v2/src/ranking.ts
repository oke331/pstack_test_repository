// 全体順位（仕様 12 章）で画面と Worker が共有する純粋関数と定数。DOM・fetch・保存には触らない。
// 順位の基準は 5 回の平均（logic.ts の summarize と同じ四捨五入）。平均の計算はここに書かず summarize を使う。

import { ROUNDS_PER_SET } from './logic'

/**
 * 1 回の記録として受け付ける最小値（ms）。人が見てから押すまでには、どれだけ速くても 100ms 前後かかる。
 * これより速いのは見てからの反応ではなく、合図の前に押し始めたまぐれなので、順位の集計に入れない
 */
export const MIN_PLAUSIBLE_MS = 100

/**
 * 1 回の記録として受け付ける最大値（ms）。ゲームの記録そのものには上限が無い（押すまで待つ）。
 * 5 秒以上は画面から目を離していたなどで、反応速度の比較にならないので集計に入れない。
 * 範囲を絞ると表の行数も 4,901 行（100〜5000 の整数）までに収まる
 */
export const MAX_PLAUSIBLE_MS = 5_000

/** 全体順位の返事。rank は 1 以上 total 以下（同じ平均は同じ順位）。total はこのセットを含めた全セット数 */
export interface RankResult {
  readonly rank: number
  readonly total: number
}

/** 1 回の記録が受け付ける範囲（MIN_PLAUSIBLE_MS〜MAX_PLAUSIBLE_MS の整数、両端を含む）にあるか */
export function isPlausibleTime(ms: unknown): ms is number {
  return Number.isInteger(ms) && (ms as number) >= MIN_PLAUSIBLE_MS && (ms as number) <= MAX_PLAUSIBLE_MS
}

/** ちょうど 1 セット分（ROUNDS_PER_SET 回）あり、すべてが受け付ける範囲にあるか */
export function isPlausibleSet(times: readonly unknown[]): times is readonly number[] {
  return times.length === ROUNDS_PER_SET && times.every(isPlausibleTime)
}

const isPositiveSafeInteger = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1

/** 外から届いた値が RankResult の形（1 ≤ rank ≤ total の整数）か */
export function isRankResult(value: unknown): value is RankResult {
  if (typeof value !== 'object' || value === null) return false
  const { rank, total } = value as { rank?: unknown; total?: unknown }
  return isPositiveSafeInteger(rank) && isPositiveSafeInteger(total) && rank <= total
}

/**
 * 上位何 % か。rank / total を百分率にして切り上げる（最小 1）。
 * 浮動小数点の誤差（3 / 100 * 100 = 3.0000000000000004）で 1 つ上がらないよう、整数のまま割る
 */
export function topPercent(rank: number, total: number): number {
  return Math.max(1, Math.ceil((rank * 100) / total))
}
