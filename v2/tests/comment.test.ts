import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker, {
  AI_TIMEOUT_MS,
  DEFAULT_MODEL,
  MAX_COMMENT_LENGTH,
  type Env,
} from '../worker/index'

const TIMES = [312, 287, 265, 251, 240]
const URL_COMMENT = 'https://example.test/api/comment'

function aiReply(content: unknown, finishReason = 'stop') {
  return { choices: [{ message: { content }, finish_reason: finishReason }], usage: { neurons: 1.7 } }
}

function makeEnv(overrides: Partial<Env> = {}) {
  const run = vi.fn<Env['AI']['run']>(async () => aiReply('徐々にタイムが縮まっていて素晴らしいです。'))
  const limit = vi.fn<Env['COMMENT_LIMITER']['limit']>(async () => ({ success: true }))
  const assetsFetch = vi.fn<Env['ASSETS']['fetch']>(async () => new Response('asset'))
  const env: Env = {
    AI: { run },
    COMMENT_LIMITER: { limit },
    ASSETS: { fetch: assetsFetch },
    AI_MODEL: '@cf/test/model',
    AI_ENABLED: 'true',
    ...overrides,
  }
  return { env, run, limit, assetsFetch }
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(URL_COMMENT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

async function call(request: Request, env: Env) {
  const response = await worker.fetch(request, env)
  const text = await response.text()
  const isJson = response.headers.get('Content-Type')?.includes('application/json') ?? false
  return { status: response.status, text, json: isJson ? JSON.parse(text) : null }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('POST /api/comment: 正常系', () => {
  it('AI のコメントを 200 で返す', async () => {
    const { env } = makeEnv()
    const res = await call(post({ times: TIMES, average: 271, fastest: 240 }), env)
    expect(res.status).toBe(200)
    expect(res.json).toEqual({ comment: '徐々にタイムが縮まっていて素晴らしいです。' })
  })

  it('平均・最速は送られた値を使わず times から再計算してプロンプトに入れる', async () => {
    const { env, run } = makeEnv()
    await call(post({ times: TIMES, average: 1, fastest: 9999 }), env)
    const input = run.mock.calls[0]![1] as { messages: { role: string; content: string }[] }
    const user = input.messages.find((m) => m.role === 'user')!.content
    expect(user).toBe('5回の記録: 312, 287, 265, 251, 240 ms。平均 271 ms、最速 240 ms。')
  })

  it('AI_MODEL のモデルを、推論オフの指定付きで呼ぶ', async () => {
    const { env, run } = makeEnv()
    await call(post({ times: TIMES }), env)
    const [model, input] = run.mock.calls[0]!
    expect(model).toBe('@cf/test/model')
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false })
    expect(input.max_tokens).toBe(120)
  })

  it('AI_MODEL が空なら既定のモデルを使う', async () => {
    const { env, run } = makeEnv({ AI_MODEL: '' })
    await call(post({ times: TIMES }), env)
    expect(run.mock.calls[0]?.[0]).toBe(DEFAULT_MODEL)
  })

  it('80 文字を超えるコメントは 80 文字に切り詰める（絵文字などのサロゲートペアを壊さない）', async () => {
    const long = '😀'.repeat(50) + 'あ'.repeat(50)
    const { env } = makeEnv({ AI: { run: vi.fn(async () => aiReply(long)) } })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(200)
    const comment = res.json.comment as string
    expect(Array.from(comment)).toHaveLength(MAX_COMMENT_LENGTH)
    expect(comment).toBe('😀'.repeat(50) + 'あ'.repeat(30))
  })

  it('前後の空白・改行を取り除く', async () => {
    const { env } = makeEnv({ AI: { run: vi.fn(async () => aiReply('\n  いい調子です。 \n')) } })
    const res = await call(post({ times: TIMES }), env)
    expect(res.json).toEqual({ comment: 'いい調子です。' })
  })

  it('境界値 0 と 10000 は受け付ける', async () => {
    const { env } = makeEnv()
    const res = await call(post({ times: [0, 10000, 0, 10000, 5000] }), env)
    expect(res.status).toBe(200)
  })
})

describe('POST /api/comment: 入力検査（400）', () => {
  const cases: [string, unknown][] = [
    ['times が無い', {}],
    ['times が配列でない', { times: '312,287' }],
    ['times が 4 件', { times: TIMES.slice(0, 4) }],
    ['times が 6 件', { times: [...TIMES, 230] }],
    ['小数を含む', { times: [312, 287.5, 265, 251, 240] }],
    ['負の値を含む', { times: [312, -1, 265, 251, 240] }],
    ['10000 を超える', { times: [312, 10001, 265, 251, 240] }],
    ['文字列の数字を含む', { times: [312, '287', 265, 251, 240] }],
    ['null を含む', { times: [312, null, 265, 251, 240] }],
    ['本文が配列', [312, 287, 265, 251, 240]],
    ['本文が null', null],
  ]

  it.each(cases)('%s なら 400 を返し、AI も回数制限も呼ばない', async (_label, body) => {
    const { env, run, limit } = makeEnv()
    const res = await call(post(body), env)
    expect(res.status).toBe(400)
    expect(res.json).toEqual({ error: 'bad_request' })
    expect(run).not.toHaveBeenCalled()
    expect(limit).not.toHaveBeenCalled()
  })

  it('JSON として読めない本文は 400', async () => {
    const { env, run } = makeEnv()
    const res = await call(post('{not json'), env)
    expect(res.status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it('Content-Length の申告が大きすぎれば本文を読まずに 400', async () => {
    const { env, run } = makeEnv()
    const res = await call(post({ times: TIMES }, { 'Content-Length': '999999' }), env)
    expect(res.status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it('大きすぎる本文は 400', async () => {
    const { env, run } = makeEnv()
    const res = await call(post({ times: TIMES, pad: 'x'.repeat(5000) }), env)
    expect(res.status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })
})

describe('POST /api/comment: 回数制限', () => {
  it('CF-Connecting-IP が無いときは共通のキーで数える', async () => {
    const { env, limit } = makeEnv()
    const request = new Request(URL_COMMENT, { method: 'POST', body: JSON.stringify({ times: TIMES }) })
    await call(request, env)
    expect(limit).toHaveBeenCalledWith({ key: 'unknown' })
  })

  it('接続元 IP をキーに制限を確かめる', async () => {
    const { env, limit } = makeEnv()
    await call(post({ times: TIMES }), env)
    expect(limit).toHaveBeenCalledWith({ key: '203.0.113.7' })
  })

  it('制限に当たったら 429 を返し、AI を呼ばない', async () => {
    const { env, run } = makeEnv({ COMMENT_LIMITER: { limit: vi.fn(async () => ({ success: false })) } })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(429)
    expect(res.json).toEqual({ error: 'rate_limited' })
    expect(run).not.toHaveBeenCalled()
  })

  it('制限の確認自体が失敗したら AI を呼ばずに 502（詳細は返さない）', async () => {
    const { env, run } = makeEnv({
      COMMENT_LIMITER: { limit: vi.fn(async () => Promise.reject(new Error('limiter down: secret-detail'))) },
    })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.text).not.toContain('secret-detail')
    expect(run).not.toHaveBeenCalled()
  })
})

describe('POST /api/comment: AI の失敗（502、詳細は返さない）', () => {
  it('AI が例外を投げたら 502', async () => {
    const { env } = makeEnv({ AI: { run: vi.fn(async () => Promise.reject(new Error('5007: secret-detail'))) } })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.json).toEqual({ error: 'ai_unavailable' })
    expect(res.text).not.toContain('secret-detail')
  })

  it('Error 以外が投げられても 502', async () => {
    const { env } = makeEnv({ AI: { run: vi.fn(async () => Promise.reject('plain string')) } })
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
  })

  it('本文が空なら 502', async () => {
    const { env } = makeEnv({ AI: { run: vi.fn(async () => aiReply('   ')) } })
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
  })

  it('finish_reason が stop でない（途中で切れた）なら 502', async () => {
    const { env } = makeEnv({ AI: { run: vi.fn(async () => aiReply('途中で', 'length')) } })
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
  })

  it('応答の形が想定外なら 502', async () => {
    const { env } = makeEnv({ AI: { run: vi.fn(async () => ({ response: 'old style' })) } })
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
  })

  it(`${AI_TIMEOUT_MS}ms で打ち切って 502`, async () => {
    vi.useFakeTimers()
    const { env } = makeEnv({ AI: { run: vi.fn(() => new Promise<never>(() => {})) } })
    const pending = worker.fetch(post({ times: TIMES }), env)
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS)
    const response = await pending
    expect(response.status).toBe(502)
  })
})

describe('POST /api/comment: 停止スイッチ（AI_ENABLED）', () => {
  it.each([['false'], [''], ['TRUE'], ['1'], [undefined]])(
    'AI_ENABLED が %j なら 204 を返し、本文を読まず AI も回数制限も呼ばない',
    async (value) => {
      const { env, run, limit } = makeEnv({ AI_ENABLED: value })
      const request = post({ times: TIMES })
      const response = await worker.fetch(request, env)
      expect(response.status).toBe(204)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(await response.text()).toBe('')
      expect(request.bodyUsed).toBe(false)
      expect(run).not.toHaveBeenCalled()
      expect(limit).not.toHaveBeenCalled()
    },
  )

  it('止めていても /api/comment 以外の振り分けは変わらない', async () => {
    const { env, assetsFetch } = makeEnv({ AI_ENABLED: 'false' })
    const res = await call(new Request('https://example.test/'), env)
    expect(res.text).toBe('asset')
    expect(assetsFetch).toHaveBeenCalledOnce()
  })
})

describe('振り分け', () => {
  it('/api/comment への GET は 405', async () => {
    const { env, run } = makeEnv()
    const res = await call(new Request(URL_COMMENT), env)
    expect(res.status).toBe(405)
    expect(run).not.toHaveBeenCalled()
  })

  it('知らない /api/* は 404', async () => {
    const { env, assetsFetch } = makeEnv()
    const res = await call(new Request('https://example.test/api/other', { method: 'POST' }), env)
    expect(res.status).toBe(404)
    expect(assetsFetch).not.toHaveBeenCalled()
  })

  it('/api 以外は静的アセットへ渡す', async () => {
    const { env, assetsFetch } = makeEnv()
    const res = await call(new Request('https://example.test/'), env)
    expect(res.text).toBe('asset')
    expect(assetsFetch).toHaveBeenCalledOnce()
  })
})
