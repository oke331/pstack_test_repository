// 担当: SHINODA（AI コメント）。画面から POST /api/comment を呼ぶ。仕様は 02_SPECIFICATION.md 9章。
// AI コメントはおまけなので、どんな失敗でも例外を投げず null を返す（AC-9）。

import { summarize } from '../logic'

/** Worker 側は 3 秒で打ち切る。通信にかかる分を足して、画面側は少し長めに待つ。 */
export const COMMENT_TIMEOUT_MS = 5_000

const NO_CONTENT = 204

type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/**
 * 1 セットの記録に対する AI のひとことを取ってくる。
 * @param times 1 セット分の記録（ms）。空なら呼ばない
 * @param signal 呼び出し側の中断用（画面を離れたときなど）。内部のタイムアウトと合わせて使う
 * @param fetchFn テスト用の差し替え。省略時は globalThis.fetch
 * @returns コメント。失敗・制限・タイムアウト・中断・AI 停止中（204）のときは null
 */
export async function fetchComment(
  times: readonly number[],
  signal?: AbortSignal,
  fetchFn?: FetchFn,
): Promise<string | null> {
  if (times.length === 0 || signal?.aborted) return null
  const doFetch = fetchFn ?? ((input, init) => globalThis.fetch(input, init))
  try {
    const { average, fastest } = summarize(times)
    const timeout = AbortSignal.timeout(COMMENT_TIMEOUT_MS)
    const response = await doFetch('/api/comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ times, average, fastest }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    // 204 は Worker 側で AI を止めている合図。本文は無い
    if (response.status === NO_CONTENT || !response.ok) return null
    const body: unknown = await response.json()
    const comment = (body as { comment?: unknown } | null)?.comment
    return typeof comment === 'string' && comment.trim() !== '' ? comment : null
  } catch {
    return null
  }
}
