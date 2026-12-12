import { describe, expect, it, vi } from 'vitest'
import { COMMENT_TIMEOUT_MS, fetchComment } from '../src/api/comment'

const TIMES = [312, 287, 265, 251, 240]

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('fetchComment', () => {
  it('times と再計算した平均・最速を POST /api/comment に送り、コメントを返す', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ comment: 'いい調子です。' }))
    const comment = await fetchComment(TIMES, fetchFn)
    expect(comment).toBe('いい調子です。')

    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('/api/comment')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(init?.body as string)).toEqual({ times: TIMES, average: 271, fastest: 240 })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('タイムアウトは AbortSignal.timeout で付ける', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await fetchComment(TIMES, async () => jsonResponse({ comment: 'x' }))
    expect(timeout).toHaveBeenCalledWith(COMMENT_TIMEOUT_MS)
    timeout.mockRestore()
  })

  const failures: [string, () => Promise<Response>][] = [
    ['ネットワークエラー', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ['タイムアウト（AbortError）', async () => Promise.reject(new DOMException('timeout', 'TimeoutError'))],
    ['429', async () => jsonResponse({ error: 'rate_limited' }, 429)],
    ['502', async () => jsonResponse({ error: 'ai_unavailable' }, 502)],
    ['400', async () => jsonResponse({ error: 'bad_request' }, 400)],
    ['JSON でない本文', async () => new Response('<html>', { status: 200 })],
    ['comment が無い', async () => jsonResponse({})],
    ['comment が文字列でない', async () => jsonResponse({ comment: 42 })],
    ['comment が空文字', async () => jsonResponse({ comment: '  ' })],
    ['本文が null', async () => jsonResponse(null)],
  ]

  it.each(failures)('%s なら例外を投げず null を返す', async (_label, fetchFn) => {
    await expect(fetchComment(TIMES, fetchFn)).resolves.toBeNull()
  })

  it('times が空なら呼ばずに null を返す', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ comment: 'x' }))
    await expect(fetchComment([], fetchFn)).resolves.toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('fetchFn を省略すると globalThis.fetch を使う', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ comment: '速いです。' }))
    await expect(fetchComment(TIMES)).resolves.toBe('速いです。')
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })
})
