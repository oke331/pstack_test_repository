import { afterEach, describe, expect, it, vi } from 'vitest'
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

  describe('タイムアウト', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it.each([
      ['signal なし', undefined],
      ['signal あり', new AbortController().signal],
    ])('%s: COMMENT_TIMEOUT_MS で打ち切って null を返す', async (_label, signal) => {
      vi.useFakeTimers()
      const { fetchFn, signal: passed } = hangingFetch()
      const pending = fetchComment(TIMES, signal, fetchFn)
      await vi.advanceTimersByTimeAsync(COMMENT_TIMEOUT_MS - 1)
      expect(passed()?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(passed()?.aborted).toBe(true)
      await expect(pending).resolves.toBeNull()
    })

    it('終わったらタイマーを残さない', async () => {
      vi.useFakeTimers()
      await fetchComment(TIMES, new AbortController().signal, async () => jsonResponse({ comment: 'x' }))
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('AbortSignal.any の無いブラウザ（Safari 17.3 以前）', () => {
    const original = AbortSignal.any
    afterEach(() => {
      AbortSignal.any = original
    })

    function removeAny() {
      // @ts-expect-error 古いブラウザを再現するため消す
      delete AbortSignal.any
      expect(AbortSignal.any).toBeUndefined()
    }

    it('signal を渡してもコメントを返す', async () => {
      removeAny()
      const comment = await fetchComment(TIMES, new AbortController().signal, async () => jsonResponse({ comment: 'いい調子です。' }))
      expect(comment).toBe('いい調子です。')
    })

    it('呼び出し側の abort が fetch に届く', async () => {
      removeAny()
      const controller = new AbortController()
      const { fetchFn, signal: passed } = hangingFetch()
      const pending = fetchComment(TIMES, controller.signal, fetchFn)
      controller.abort()
      expect(passed()?.aborted).toBe(true)
      await expect(pending).resolves.toBeNull()
    })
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
    it('呼び出し側が abort すると、通信中の fetch に渡した signal も abort される', async () => {
      const controller = new AbortController()
      const { fetchFn, signal: passed } = hangingFetch()
      const pending = fetchComment(TIMES, controller.signal, fetchFn)
      expect(passed()).toBeInstanceOf(AbortSignal)
      expect(passed()).not.toBe(controller.signal)
      expect(passed()?.aborted).toBe(false)
      controller.abort()
      expect(passed()?.aborted).toBe(true)
      await expect(pending).resolves.toBeNull()
    })

    it('終わったら呼び出し側の signal から登録を外す', async () => {
      const controller = new AbortController()
      const add = vi.spyOn(controller.signal, 'addEventListener')
      const remove = vi.spyOn(controller.signal, 'removeEventListener')
      await fetchComment(TIMES, controller.signal, async () => jsonResponse({ comment: 'x' }))
      expect(add).toHaveBeenCalledWith('abort', expect.any(Function), expect.anything())
      expect(remove).toHaveBeenCalledWith('abort', add.mock.calls[0]![1])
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
