// 画面側の fetch（/api/comment・/api/score）が共有する中断の部品。仕様は 02_SPECIFICATION.md 9章「タイムアウト」。

export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/**
 * 呼び出し側の signal とタイムアウトのどちらかで abort される signal を作る。
 * AbortSignal.any は Safari 17.4 からなので使わない（16.4〜17.3 では TypeError になり、何も出なくなる）。
 * 使い終わったら dispose でタイマーと呼び出し側への登録を外す。
 */
export function abortOnEither(signal: AbortSignal | undefined, ms: number): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController()
  const onAbort = () => controller.abort(signal?.reason)
  const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), ms)
  signal?.addEventListener('abort', onAbort, { once: true })
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    },
  }
}
