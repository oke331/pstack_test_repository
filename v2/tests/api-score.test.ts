import { afterEach, describe, expect, it, vi } from 'vitest'
import { SCORE_TIMEOUT_MS, submitScore } from '../src/api/score'
import { MIN_PLAUSIBLE_MS } from '../src/ranking'

const TIMES = [312, 287, 265, 251, 240]

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** abort されるまで終わらない fetch。渡された signal を返す */
function hangingFetch() {
  let passed: AbortSignal | undefined
  const fetchFn = (_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_, reject) => {
      passed = init?.signal ?? undefined
      passed?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })
  return { fetchFn, signal: () => passed }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('submitScore', () => {
  it('times だけを POST /api/score に JSON で送り、順位と全セット数を返す', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ rank: 123, total: 4567 }))
    await expect(submitScore(TIMES, undefined, fetchFn)).resolves.toEqual({ rank: 123, total: 4567 })

    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('/api/score')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    // 平均は Worker が計算する。名前などは送らない
    expect(JSON.parse(init?.body as string)).toEqual({ times: TIMES })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('返事に余計な項目があっても rank と total だけを返す', async () => {
    const result = await submitScore(TIMES, undefined, async () => jsonResponse({ rank: 1, total: 2, extra: 'x' }))
    expect(result).toEqual({ rank: 1, total: 2 })
  })

  it('範囲外の記録（人には無理な速さなど）を含むセットは送らずに null', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ rank: 1, total: 1 }))
    await expect(submitScore([...TIMES.slice(0, 4), MIN_PLAUSIBLE_MS - 1], undefined, fetchFn)).resolves.toBeNull()
    await expect(submitScore(TIMES.slice(0, 4), undefined, fetchFn)).resolves.toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  const failures: [string, () => Promise<Response>][] = [
    ['ネットワークエラー', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['429', async () => jsonResponse({ error: 'rate_limited' }, 429)],
    ['502', async () => jsonResponse({ error: 'ranking_unavailable' }, 502)],
    ['400', async () => jsonResponse({ error: 'bad_request' }, 400)],
    ['JSON でない本文', async () => new Response('<html>', { status: 200 })],
    ['本文が null', async () => jsonResponse(null)],
    ['rank が無い', async () => jsonResponse({ total: 3 })],
    ['rank が total より大きい', async () => jsonResponse({ rank: 4, total: 3 })],
    ['rank が 0', async () => jsonResponse({ rank: 0, total: 3 })],
    ['数でない', async () => jsonResponse({ rank: '1', total: '3' })],
  ]

  it.each(failures)('%s なら例外を投げず null を返す', async (_label, fetchFn) => {
    await expect(submitScore(TIMES, undefined, fetchFn)).resolves.toBeNull()
  })

  it('204（順位を止めている）なら本文を読まずに null を返す', async () => {
    const response = new Response(null, { status: 204 })
    const json = vi.spyOn(response, 'json')
    await expect(submitScore(TIMES, undefined, async () => response)).resolves.toBeNull()
    expect(json).not.toHaveBeenCalled()
  })

  it(`${SCORE_TIMEOUT_MS}ms（5 秒）で打ち切って null を返し、タイマーを残さない`, async () => {
    expect(SCORE_TIMEOUT_MS).toBe(5_000)
    vi.useFakeTimers()
    const { fetchFn, signal: passed } = hangingFetch()
    const pending = submitScore(TIMES, new AbortController().signal, fetchFn)
    await vi.advanceTimersByTimeAsync(SCORE_TIMEOUT_MS - 1)
    expect(passed()?.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(passed()?.aborted).toBe(true)
    await expect(pending).resolves.toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('呼び出し側が abort すると通信も中断し、null を返す', async () => {
    const controller = new AbortController()
    const { fetchFn, signal: passed } = hangingFetch()
    const pending = submitScore(TIMES, controller.signal, fetchFn)
    controller.abort()
    expect(passed()?.aborted).toBe(true)
    await expect(pending).resolves.toBeNull()
  })

  it('最初から abort 済みなら呼ばずに null を返す', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ rank: 1, total: 1 }))
    await expect(submitScore(TIMES, AbortSignal.abort(), fetchFn)).resolves.toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('fetchFn を省略すると globalThis.fetch を使う', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ rank: 2, total: 5 }))
    await expect(submitScore(TIMES)).resolves.toEqual({ rank: 2, total: 5 })
    expect(spy).toHaveBeenCalledOnce()
  })
})
