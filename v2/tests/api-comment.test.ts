import { describe, expect, it, vi } from 'vitest'
import { COMMENT_TIMEOUT_MS, fetchComment } from '../src/api/comment'

const TIMES = [312, 287, 265, 251, 240]

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('fetchComment', () => {
  it('times と再計算した平均・最速を POST /api/comment に送り、コメントを返す', async () => {
    const fetchFn = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ comment: 'いい調子です。' }))
    const comment = await fetchComment(TIMES, undefined, fetchFn)
    expect(comment).toBe('いい調子です。')

    const [url, init] = fetchFn.mock.calls[0]!
    expect(url).toBe('/api/comment')
    expect(init?.method).toBe('POST')
    // Worker は application/json 以外を 415 で断る（他サイトからの no-cors 送信を防ぐため）
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
    // 同一オリジンの相対パスで呼ぶ（Worker は Origin が自分と一致しないと 403）
    expect(String(url).startsWith('/')).toBe(true)
    expect(JSON.parse(init?.body as string)).toEqual({ times: TIMES, average: 271, fastest: 240 })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('タイムアウトは AbortSignal.timeout で付ける', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await fetchComment(TIMES, undefined, async () => jsonResponse({ comment: 'x' }))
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
    await expect(fetchComment(TIMES, undefined, fetchFn)).resolves.toBeNull()
  })

  it('204（AI を止めている）なら本文を読まずに null を返す', async () => {
    const response = new Response(null, { status: 204 })
    const json = vi.spyOn(response, 'json')
    await expect(fetchComment(TIMES, undefined, async () => response)).resolves.toBeNull()
    expect(json).not.toHaveBeenCalled()
  })

  it('times が空なら呼ばずに null を返す', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ comment: 'x' }))
    await expect(fetchComment([], undefined, fetchFn)).resolves.toBeNull()
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('fetchFn を省略すると globalThis.fetch を使う', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ comment: '速いです。' }))
    await expect(fetchComment(TIMES)).resolves.toBe('速いです。')
    expect(spy).toHaveBeenCalledOnce()
    spy.mockRestore()
  })

  describe('呼び出し側の signal', () => {
    it('signal を渡してもタイムアウトは付いたまま', async () => {
      const timeout = vi.spyOn(AbortSignal, 'timeout')
      const controller = new AbortController()
      await fetchComment(TIMES, controller.signal, async () => jsonResponse({ comment: 'x' }))
      expect(timeout).toHaveBeenCalledWith(COMMENT_TIMEOUT_MS)
      timeout.mockRestore()
    })

    it('呼び出し側が abort すると、fetch に渡した signal も abort される', async () => {
      const controller = new AbortController()
      let passed: AbortSignal | undefined
      const fetchFn = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        passed = init?.signal ?? undefined
        return jsonResponse({ comment: 'x' })
      })
      await fetchComment(TIMES, controller.signal, fetchFn)
      expect(passed).toBeInstanceOf(AbortSignal)
      expect(passed).not.toBe(controller.signal)
      expect(passed?.aborted).toBe(false)
      controller.abort()
      expect(passed?.aborted).toBe(true)
    })

    it('通信中に abort されたら例外を投げず null を返す', async () => {
      const controller = new AbortController()
      const fetchFn = (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        })
      const pending = fetchComment(TIMES, controller.signal, fetchFn)
      controller.abort()
      await expect(pending).resolves.toBeNull()
    })

    it('最初から abort 済みなら呼ばずに null を返す', async () => {
      const fetchFn = vi.fn(async () => jsonResponse({ comment: 'x' }))
      await expect(fetchComment(TIMES, AbortSignal.abort(), fetchFn)).resolves.toBeNull()
      expect(fetchFn).not.toHaveBeenCalled()
    })
  })
})
