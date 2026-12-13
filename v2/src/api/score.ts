// 画面から POST /api/score を呼び、終わったセットの全体順位を受け取る。仕様は 02_SPECIFICATION.md 12章。
// 全体順位はおまけの目安なので、どんな失敗でも例外を投げず null を返す（ゲームと結果表示は変わらない）。

import { isPlausibleSet, isRankResult, type RankResult } from '../ranking'
import { abortOnEither, type FetchFn } from './abort'

/** 画面側のタイムアウト。Durable Object の処理は速いが、通信の遅い回線でも待ちすぎない長さ */
export const SCORE_TIMEOUT_MS = 5_000

const NO_CONTENT = 204

/**
 * 1 セットの記録を全体の集計に足し、そのセットの順位を受け取る。
 * @param times 1 セット分の記録（ms）。受け付ける範囲（src/ranking.ts）の外の回があれば送らない（Worker も 400 で断る）
 * @param signal 呼び出し側の中断用（「もう一度」など）。内部のタイムアウトと合わせて使う
 * @param fetchFn テスト用の差し替え。省略時は globalThis.fetch
 * @returns 順位と全セット数。範囲外・失敗・回数制限・タイムアウト・中断・停止中（204）のときは null
 */
export async function submitScore(
  times: readonly number[],
  signal?: AbortSignal,
  fetchFn?: FetchFn,
): Promise<RankResult | null> {
  if (!isPlausibleSet(times) || signal?.aborted) return null
  const doFetch = fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  // タイムアウトは本文を読み終えるまで効かせる
  const combined = abortOnEither(signal, SCORE_TIMEOUT_MS)
  try {
    const response = await doFetch('/api/score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ times }),
      signal: combined.signal,
    })
    if (response.status === NO_CONTENT || !response.ok) return null
    const body: unknown = await response.json()
    return isRankResult(body) ? { rank: body.rank, total: body.total } : null
  } catch {
    return null
  } finally {
    combined.dispose()
  }
}
