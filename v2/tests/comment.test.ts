import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker, {
  AI_MAX_TOKENS,
  AI_TEMPERATURE,
  AI_TIMEOUT_MS,
  DEFAULT_MODEL,
  MAX_BODY_BYTES,
  MAX_COMMENT_LENGTH,
  AiBudget,
  rateLimitKey,
  STUB_COMMENT,
  type AiBudgetStub,
  type Env,
} from '../worker/index'
import * as workerEntry from '../worker/index'
import { AiBudget as AiBudgetClass } from '../worker/ai-budget'
import { GLOBAL_EXHAUSTED_TTL_MS, resetBudgetCacheForTesting } from '../worker/budget-cache'
import { analyzeSet } from '../worker/analysis'
import { buildUserPrompt, SYSTEM_PROMPT } from '../worker/prompt'
import { COMMENT_LABELS } from '../src/comment-labels'

const TIMES = [312, 287, 265, 251, 240]
const ORIGIN = 'https://example.test'
const URL_COMMENT = `${ORIGIN}/api/comment`
/** 正しい送り方のヘッダ一式（同一オリジンの画面からの JSON POST） */
const BASE_HEADERS = { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.7' }

function aiReply(content: unknown, finishReason = 'stop') {
  return { choices: [{ message: { content }, finish_reason: finishReason }], usage: { neurons: 1.7 } }
}

function makeEnv(overrides: Partial<Env> = {}) {
  const run = vi.fn<Env['AI']['run']>(async () => aiReply('徐々にタイムが縮まっていて素晴らしいです。'))
  const limit = vi.fn<Env['COMMENT_LIMITER']['limit']>(async () => ({ success: true }))
  const consume = vi.fn<AiBudgetStub['consume']>(async () => 'ok')
  // 旧版 Worker 向けに Durable Object に残している口。新版の Worker は呼ばない（呼んだら分かるよう true を返す）
  const legacyTryConsume = vi.fn(async (_clientKey: string) => true)
  const stub = { consume, tryConsume: legacyTryConsume }
  const idFromName = vi.fn<Env['AI_BUDGET']['idFromName']>(() => 'budget-id')
  const getBudget = vi.fn<Env['AI_BUDGET']['get']>(() => stub)
  const assetsFetch = vi.fn<Env['ASSETS']['fetch']>(async () => new Response('asset'))
  const env: Env = {
    AI: { run },
    COMMENT_LIMITER: { limit },
    AI_BUDGET: { idFromName, get: getBudget },
    ASSETS: { fetch: assetsFetch },
    // /api/score（tests/score.test.ts）の分。/api/comment では使わない
    SCORE_LIMITER: { limit: vi.fn(async () => ({ success: true })) },
    LEADERBOARD: { idFromName: () => 'leaderboard-id', get: () => ({ submit: async () => ({ ok: true, rank: 1, total: 1 }) as const }) },
    AI_MODEL: '@cf/test/model',
    AI_ENABLED: 'true',
    ...overrides,
  }
  return { env, run, limit, consume, legacyTryConsume, idFromName, getBudget, assetsFetch }
}

/** workerd が RPC の相手に無いメソッドを呼んだときに投げる例外（wrangler dev で実測した形） */
function missingRpcMethod(name: string): TypeError {
  return new TypeError(`The RPC receiver does not implement the method "${name}".`)
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(URL_COMMENT, {
    method: 'POST',
    headers: { ...BASE_HEADERS, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/** Origin などを外したリクエスト。headers に書いたものだけを付ける */
function postWith(headers: Record<string, string>, body: unknown = { times: TIMES }) {
  return new Request(URL_COMMENT, { method: 'POST', headers, body: JSON.stringify(body) })
}

/** times を含む、ちょうど bytes バイトの JSON 本文（ASCII のみ） */
function bodyOfBytes(bytes: number): string {
  const head = JSON.stringify({ times: TIMES, pad: '' })
  return JSON.stringify({ times: TIMES, pad: 'x'.repeat(bytes - head.length) })
}

/**
 * Content-Length の無い（chunked の）本文。chunkSize バイトずつ、合計 totalBytes まで出す。
 * 何回読まれたかを pulls で返す。
 */
function chunkedPost(chunks: Uint8Array[] | { chunkSize: number; totalBytes: number }) {
  let pulls = 0
  const list = Array.isArray(chunks)
    ? [...chunks]
    : Array.from({ length: Math.ceil(chunks.totalBytes / chunks.chunkSize) }, () =>
        new Uint8Array(chunks.chunkSize).fill(0x20),
      )
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1
      const next = list.shift()
      if (next === undefined) controller.close()
      else controller.enqueue(next)
    },
  })
  const request = new Request(URL_COMMENT, {
    method: 'POST',
    headers: BASE_HEADERS,
    body: stream,
    duplex: 'half',
  } as RequestInit)
  return { request, pulls: () => pulls }
}

async function call(request: Request, env: Env) {
  const response = await worker.fetch(request, env)
  const text = await response.text()
  const isJson = response.headers.get('Content-Type')?.includes('application/json') ?? false
  return { status: response.status, text, json: isJson ? JSON.parse(text) : null }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // 「その日の全体の予算切れ」は isolate のメモリに残るので、テストごとに忘れさせる
  resetBudgetCacheForTesting()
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

  it('平均・最速は送られた値を使わず、times から出した特徴でプロンプトを作る', async () => {
    const { env, run } = makeEnv()
    await call(post({ times: TIMES, average: 1, fastest: 9999 }), env)
    const input = run.mock.calls[0]![1] as { messages: { role: string; content: string }[] }
    expect(input.messages).toEqual([
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(analyzeSet(TIMES)) },
    ])
    const user = input.messages[1]!.content
    expect(user).toContain('平均 271 ms')
    expect(user).toContain('最速 240 ms')
    expect(user).not.toContain('9999')
  })

  it('3 行（良い点・課題・次の一手）の応答は、改行を残して返す', async () => {
    const three = '良い点：5回目の240 msが最速です。\n課題：1回目が312 msと遅めです。\n次の一手：構えを早めに作る。'
    const { env } = makeEnv({ AI: { run: vi.fn(async () => aiReply(`**${three}**\n`)) } })
    const res = await call(post({ times: TIMES }), env)
    expect(res.json).toEqual({ comment: three })
  })

  it('AI_MODEL のモデルを、推論オフの指定付きで呼ぶ', async () => {
    const { env, run } = makeEnv()
    await call(post({ times: TIMES }), env)
    const [model, input] = run.mock.calls[0]!
    expect(model).toBe('@cf/test/model')
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false })
    expect(input.max_tokens).toBe(AI_MAX_TOKENS)
    expect(input.temperature).toBe(AI_TEMPERATURE)
  })

  it('3 行に足りる出力の上限と、言い回しが変わる程度の温度にする（仕様 9.2 の実測）', () => {
    expect(AI_MAX_TOKENS).toBe(160)
    expect(AI_TEMPERATURE).toBeGreaterThanOrEqual(0.8)
    expect(AI_TEMPERATURE).toBeLessThanOrEqual(0.9)
  })

  it('AI_MODEL が空なら既定のモデルを使う', async () => {
    const { env, run } = makeEnv({ AI_MODEL: '' })
    await call(post({ times: TIMES }), env)
    expect(run.mock.calls[0]?.[0]).toBe(DEFAULT_MODEL)
  })

  it(`${MAX_COMMENT_LENGTH} 文字を超える 1 行のコメントは切り詰める（絵文字などのサロゲートペアを壊さない）`, async () => {
    const long = '😀'.repeat(100) + 'あ'.repeat(100)
    const { env } = makeEnv({ AI: { run: vi.fn(async () => aiReply(long)) } })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(200)
    const comment = res.json.comment as string
    expect(Array.from(comment)).toHaveLength(MAX_COMMENT_LENGTH)
    expect(comment).toBe('😀'.repeat(100) + 'あ'.repeat(MAX_COMMENT_LENGTH - 100))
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
  it.each([[{}], [{ 'CF-Connecting-IP': '' }], [{ 'CF-Connecting-IP': '   ' }]])(
    'CF-Connecting-IP が無い・空なら共通のキーで数えずに 400（%j）',
    async (ipHeader) => {
      const { env, limit, consume, run } = makeEnv()
      const res = await call(postWith({ 'Content-Type': 'application/json', Origin: ORIGIN, ...ipHeader }), env)
      expect(res.status).toBe(400)
      expect(res.json).toEqual({ error: 'bad_request' })
      expect(limit).not.toHaveBeenCalled()
      expect(consume).not.toHaveBeenCalled()
      expect(run).not.toHaveBeenCalled()
    },
  )

  it('停止中は CF-Connecting-IP が無くても 204（IP の確認は停止スイッチの後）', async () => {
    const { env } = makeEnv({ AI_ENABLED: 'false' })
    const res = await call(postWith({ 'Content-Type': 'application/json', Origin: ORIGIN }), env)
    expect(res.status).toBe(204)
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
    'AI_ENABLED が %j なら 204 を返し、AI も回数制限も日次の予算も使わない',
    async (value) => {
      const { env, run, limit, consume } = makeEnv({ AI_ENABLED: value })
      const response = await worker.fetch(post({ times: TIMES }), env)
      expect(response.status).toBe(204)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(await response.text()).toBe('')
      expect(run).not.toHaveBeenCalled()
      expect(limit).not.toHaveBeenCalled()
      expect(consume).not.toHaveBeenCalled()
    },
  )

  it('止めていても GET は 405（停止スイッチはメソッド判定より後）', async () => {
    const { env } = makeEnv({ AI_ENABLED: 'false' })
    expect((await call(new Request(URL_COMMENT), env)).status).toBe(405)
  })

  it('止めていても Origin の無いリクエストは 403', async () => {
    const { env } = makeEnv({ AI_ENABLED: 'false' })
    expect((await call(postWith({ 'Content-Type': 'application/json' }), env)).status).toBe(403)
  })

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


describe('POST /api/comment: 本文の大きさ（Content-Length に頼らない）', () => {
  it('Content-Length の無い chunked 本文が上限を超えたら 400 を返し、残りを読まずに打ち切る', async () => {
    const { env, run, limit } = makeEnv()
    const { request, pulls } = chunkedPost({ chunkSize: 256, totalBytes: 1024 * 1024 })
    const res = await call(request, env)
    expect(res.status).toBe(400)
    expect(res.json).toEqual({ error: 'bad_request' })
    // 1 MiB を 256 バイトずつ = 4096 回。上限 1024 バイトを超えた時点で止まるはず
    expect(pulls()).toBeLessThan(16)
    expect(run).not.toHaveBeenCalled()
    expect(limit).not.toHaveBeenCalled()
  })

  it('Content-Length の無い chunked 本文でも、上限以内で正しければ 200', async () => {
    const { env } = makeEnv()
    const bytes = new TextEncoder().encode(bodyOfBytes(MAX_BODY_BYTES))
    const { request } = chunkedPost([bytes.slice(0, 500), bytes.slice(500)])
    expect((await call(request, env)).status).toBe(200)
  })

  it('Content-Length が数でない（abc）とき、上限を超える本文は 400 で、残りを読まずに打ち切る', async () => {
    const { env, run } = makeEnv()
    const { request, pulls } = chunkedPost({ chunkSize: 256, totalBytes: 1024 * 1024 })
    const invalid = new Request(request, { headers: { ...BASE_HEADERS, 'Content-Length': 'abc' } })
    expect((await call(invalid, env)).status).toBe(400)
    expect(pulls()).toBeLessThan(16)
    expect(run).not.toHaveBeenCalled()
  })

  it('Content-Length が数でない（abc）とき、上限を 1 バイト超える本文も 400', async () => {
    const { env, run } = makeEnv()
    const res = await call(post(bodyOfBytes(MAX_BODY_BYTES + 1), { 'Content-Length': 'abc' }), env)
    expect(res.status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it('Content-Length が数でなくても、上限以内で正しい本文は 200', async () => {
    const { env } = makeEnv()
    expect((await call(post({ times: TIMES }, { 'Content-Length': 'abc' }), env)).status).toBe(200)
  })

  it('Content-Length を小さく偽っても、実際の本文が上限を超えれば 400', async () => {
    const { env, run } = makeEnv()
    const { request } = chunkedPost({ chunkSize: 512, totalBytes: 4096 })
    const lying = new Request(request, { headers: { ...BASE_HEADERS, 'Content-Length': '10' } })
    expect((await call(lying, env)).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it('本文の読み込みが途中で失敗したら（送信元の切断など）400', async () => {
    const { env, run } = makeEnv()
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('connection reset'))
      },
    })
    const request = new Request(URL_COMMENT, {
      method: 'POST',
      headers: BASE_HEADERS,
      body: stream,
      duplex: 'half',
    } as RequestInit)
    expect((await call(request, env)).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it(`ちょうど ${MAX_BODY_BYTES} バイトの本文は受け付ける`, async () => {
    const { env } = makeEnv()
    const body = bodyOfBytes(MAX_BODY_BYTES)
    expect(new TextEncoder().encode(body).length).toBe(MAX_BODY_BYTES)
    expect((await call(post(body), env)).status).toBe(200)
  })

  it(`${MAX_BODY_BYTES + 1} バイトの本文は 400`, async () => {
    const { env } = makeEnv()
    expect((await call(post(bodyOfBytes(MAX_BODY_BYTES + 1)), env)).status).toBe(400)
  })
})

describe('POST /api/comment: Origin（同一オリジンだけ、403）', () => {
  const cases: [string, Record<string, string>][] = [
    ['Origin が無い', { 'Content-Type': 'application/json' }],
    ['別サイトの Origin', { 'Content-Type': 'application/json', Origin: 'https://evil.example' }],
    ['Origin が null', { 'Content-Type': 'application/json', Origin: 'null' }],
    ['スキームだけ違う', { 'Content-Type': 'application/json', Origin: 'http://example.test' }],
    ['ポートだけ違う', { 'Content-Type': 'application/json', Origin: 'https://example.test:8443' }],
  ]

  it.each(cases)('%s なら 403 を返し、本文を読まず AI も回数制限も呼ばない', async (_label, headers) => {
    const { env, run, limit, consume } = makeEnv()
    const request = postWith(headers)
    const res = await call(request, env)
    expect(res.status).toBe(403)
    expect(res.json).toEqual({ error: 'forbidden' })
    expect(request.bodyUsed).toBe(false)
    expect(run).not.toHaveBeenCalled()
    expect(limit).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()
  })
})

describe('POST /api/comment: Content-Type（application/json だけ、415）', () => {
  const cases: [string, Record<string, string>][] = [
    ['Content-Type が無い', { Origin: ORIGIN }],
    ['text/plain（no-cors で送れる型）', { Origin: ORIGIN, 'Content-Type': 'text/plain' }],
    ['application/x-www-form-urlencoded', { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' }],
    ['multipart/form-data', { Origin: ORIGIN, 'Content-Type': 'multipart/form-data; boundary=x' }],
    ['application/jsonp（前方一致の取り違え）', { Origin: ORIGIN, 'Content-Type': 'application/jsonp' }],
  ]

  it.each(cases)('%s なら 415 を返し、本文を読まず AI も回数制限も呼ばない', async (_label, headers) => {
    const { env, run, limit } = makeEnv()
    const request = postWith(headers)
    const res = await call(request, env)
    expect(res.status).toBe(415)
    expect(res.json).toEqual({ error: 'unsupported_media_type' })
    expect(request.bodyUsed).toBe(false)
    expect(run).not.toHaveBeenCalled()
    expect(limit).not.toHaveBeenCalled()
  })

  it.each([['application/json; charset=utf-8'], ['Application/JSON']])('%s は受け付ける', async (type) => {
    const { env } = makeEnv()
    expect((await call(post({ times: TIMES }, { 'Content-Type': type }), env)).status).toBe(200)
  })
})

describe('POST /api/comment: 検査の順番', () => {
  it('メソッド → Origin: Origin の無い GET は 405', async () => {
    const { env } = makeEnv()
    expect((await call(new Request(URL_COMMENT), env)).status).toBe(405)
  })

  it('Origin → Content-Type: 別サイトからの text/plain は 403', async () => {
    const { env } = makeEnv()
    const res = await call(postWith({ Origin: 'https://evil.example', 'Content-Type': 'text/plain' }), env)
    expect(res.status).toBe(403)
  })

  it('Content-Type → 本文: text/plain で大きな Content-Length でも 415', async () => {
    const { env } = makeEnv()
    const res = await call(post({ times: TIMES }, { 'Content-Type': 'text/plain', 'Content-Length': '999999' }), env)
    expect(res.status).toBe(415)
  })

  it('IP ごと → 日次の予算: IP ごとの制限に当たったら予算は数えない', async () => {
    const { env, consume } = makeEnv({ COMMENT_LIMITER: { limit: vi.fn(async () => ({ success: false })) } })
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect(consume).not.toHaveBeenCalled()
  })
})

describe('POST /api/comment: 日次の予算（Durable Object AI_BUDGET）', () => {
  it('IP ごとの制限を通ったあと、名前 "global" の 1 インスタンスで予算を 1 回分消費する', async () => {
    const { env, limit, consume, idFromName, getBudget } = makeEnv()
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(limit).toHaveBeenCalledOnce()
    expect(idFromName).toHaveBeenCalledWith('global')
    expect(getBudget).toHaveBeenCalledWith('budget-id')
    expect(consume).toHaveBeenCalledOnce()
  })

  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2::aaaa', '2001:db8:1:2::/64'],
    ['::ffff:192.0.2.1', '192.0.2.1'],
  ])('接続元ごとの日次上限のため、回数制限と同じキーを予算に渡す（%s → %s）', async (ip, key) => {
    const { env, limit, consume } = makeEnv()
    await call(post({ times: TIMES }, { 'CF-Connecting-IP': ip }), env)
    expect(limit).toHaveBeenCalledWith({ key })
    expect(consume).toHaveBeenCalledWith(key)
  })

  it.each([['client'], ['global']] as const)(
    '予算を使い切っていたら（%s）429（IP ごとと同じ本文）を返し、AI を呼ばない',
    async (reason) => {
      const { env, run, consume } = makeEnv()
      consume.mockResolvedValue(reason)
      const res = await call(post({ times: TIMES }), env)
      expect(res.status).toBe(429)
      expect(res.json).toEqual({ error: 'rate_limited' })
      expect(run).not.toHaveBeenCalled()
    },
  )

  it('AI の呼び出しが失敗しても、使った 1 回分は返さない（予算に対して呼ぶのは consume の 1 回だけ）', async () => {
    const run = vi.fn<Env['AI']['run']>(async () => {
      throw new Error('AI down')
    })
    const { env, consume, getBudget } = makeEnv({ AI: { run } })
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
    expect(consume).toHaveBeenCalledOnce()
    // 払い戻しのためにもう一度 Durable Object を取りに行かない
    expect(getBudget).toHaveBeenCalledOnce()
  })

  it('新版の Worker は理由付きの consume を呼び、旧版向けの tryConsume（boolean）は呼ばない', async () => {
    const { env, consume, legacyTryConsume } = makeEnv()
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledOnce()
    expect(legacyTryConsume).not.toHaveBeenCalled()
  })

  it.each([
    [{ AI_DAILY_LIMIT: '0' }],
    [{ AI_DAILY_LIMIT_PER_CLIENT: '0' }],
    [{ AI_DAILY_LIMIT: ' 00 ', AI_DAILY_LIMIT_PER_CLIENT: '20' }],
  ])('%j なら Durable Object を呼ばずに 429（AI も呼ばない）', async (vars) => {
    const { env, run, consume, idFromName } = makeEnv(vars)
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(429)
    expect(res.json).toEqual({ error: 'rate_limited' })
    expect(idFromName).not.toHaveBeenCalled()
    expect(consume).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it.each([[{ AI_DAILY_LIMIT: 'abc' }], [{ AI_DAILY_LIMIT_PER_CLIENT: '-1' }], [{ AI_DAILY_LIMIT: '1' }]])(
    '%j は 0 ではない（既定値に戻すか正の上限）ので Durable Object に聞く',
    async (vars) => {
      const { env, consume } = makeEnv(vars)
      expect((await call(post({ times: TIMES }), env)).status).toBe(200)
      expect(consume).toHaveBeenCalledOnce()
    },
  )

  it('Durable Object の呼び出しが失敗したら AI を呼ばずに 502（詳細は返さない。旧版向けの tryConsume にも回さない）', async () => {
    const { env, run, consume, legacyTryConsume } = makeEnv()
    consume.mockRejectedValue(new Error('budget down: secret-detail'))
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.json).toEqual({ error: 'ai_unavailable' })
    expect(res.text).not.toContain('secret-detail')
    expect(run).not.toHaveBeenCalled()
    expect(legacyTryConsume).not.toHaveBeenCalled()
  })

  it('スタブの取得が同期的に例外を投げても 502 で、AI を呼ばない', async () => {
    const { env, run, idFromName } = makeEnv()
    idFromName.mockImplementation(() => {
      throw new Error('no binding: secret-detail')
    })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.text).not.toContain('secret-detail')
    expect(run).not.toHaveBeenCalled()
  })

  it('wrangler が見つけられるよう、Durable Object のクラスを Worker の入口から export する', () => {
    expect(AiBudget).toBe(AiBudgetClass)
  })

  it('テスト用の関数（予算切れの記憶を消すもの）は Worker の入口から export しない', () => {
    expect(workerEntry).not.toHaveProperty('resetBudgetCacheForTesting')
  })
})

describe('rateLimitKey: IPv6 は /64 単位、IPv4 はアドレスそのもの', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2::/64'],
    ['2001:db8:1:2::1', '2001:db8:1:2::/64'],
    ['2001:DB8:0001:0002:ffff::9', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::1', '0:0:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['unknown', 'unknown'],
  ])('%s → %s', (ip, key) => {
    expect(rateLimitKey(ip)).toBe(key)
  })

  it.each([
    ['::ffff:192.0.2.1', '192.0.2.1'],
    ['::FFFF:192.0.2.1', '192.0.2.1'],
    ['0:0:0:0:0:ffff:192.0.2.1', '192.0.2.1'],
    ['::ffff:c000:201', '192.0.2.1'],
    ['::ffff:C000:0201', '192.0.2.1'],
    ['0:0:0:0:0:ffff:cb00:7107', '203.0.113.7'],
  ])('IPv4-mapped（%s）は中の IPv4 アドレス（%s）として数える', (ip, key) => {
    expect(rateLimitKey(ip)).toBe(key)
  })

  it('IPv4-mapped の利用者どうしは別々のキーになる（/64 にまとめない）', () => {
    expect(rateLimitKey('::ffff:192.0.2.1')).not.toBe(rateLimitKey('::ffff:192.0.2.2'))
  })

  it('::ffff: 以外の先頭を持つ IPv4 埋め込みは、通常の IPv6 と同じく /64', () => {
    expect(rateLimitKey('64:ff9b::192.0.2.1')).toBe('64:ff9b:0:0::/64')
    expect(rateLimitKey('1::ffff:192.0.2.1')).toBe('1:0:0:0::/64')
  })

  it.each([['::ffff:192.0.2.256'], ['::ffff:192.0.2'], ['::ffff:192.0.02.1'], ['::ffff:1.2.3.4.5'], ['2001:db8:1:2::zzzz'], ['1.2.3.4::1'], ['0:0:0:0:0:ffff:192.0.2.1:1']])(
    '形の崩れた値 %s は、そのままキーにする',
    (ip) => {
      expect(rateLimitKey(ip)).toBe(ip)
    },
  )

  it('同じ /64 の中でアドレスを替えても、同じキーで数える', async () => {
    const { env, limit } = makeEnv()
    await call(post({ times: TIMES }, { 'CF-Connecting-IP': '2001:db8:1:2::aaaa' }), env)
    await call(post({ times: TIMES }, { 'CF-Connecting-IP': '2001:db8:1:2:ffff:ffff:ffff:ffff' }), env)
    expect(limit.mock.calls.map(([options]) => options.key)).toEqual(['2001:db8:1:2::/64', '2001:db8:1:2::/64'])
  })

  it('形の崩れた IPv6 風の値は、そのままキーにする', () => {
    expect(rateLimitKey('1:2:3:4:5:6:7:8:9')).toBe('1:2:3:4:5:6:7:8:9')
    expect(rateLimitKey('1::2::3')).toBe('1::2::3')
    expect(rateLimitKey('zzzz::1')).toBe('zzzz::1')
  })
})

describe('POST /api/comment: AI 呼び出しの中断', () => {
  it(`${AI_TIMEOUT_MS}ms で打ち切ったら、AI 呼び出しに渡した signal も中断する`, async () => {
    vi.useFakeTimers()
    const run = vi.fn<Env['AI']['run']>(() => new Promise<never>(() => {}))
    const { env } = makeEnv({ AI: { run } })
    const pending = worker.fetch(post({ times: TIMES }), env)
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS)
    expect((await pending).status).toBe(502)
    const signal = run.mock.calls[0]?.[2]?.signal
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(true)
  })

  it('間に合ったときは signal を中断しない', async () => {
    const { env, run } = makeEnv()
    await call(post({ times: TIMES }), env)
    expect(run.mock.calls[0]?.[2]?.signal?.aborted).toBe(false)
  })
})

describe('POST /api/comment: 段階的デプロイで旧版の Durable Object（consume が無い）に当たったとき', () => {
  it('consume が「メソッドが無い」で失敗したら tryConsume に回し、true なら AI を呼ぶ', async () => {
    const { env, run, consume, legacyTryConsume } = makeEnv()
    consume.mockRejectedValue(missingRpcMethod('consume'))
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(200)
    expect(consume).toHaveBeenCalledOnce()
    expect(legacyTryConsume).toHaveBeenCalledOnce()
    expect(legacyTryConsume).toHaveBeenCalledWith('203.0.113.7')
    expect(run).toHaveBeenCalledOnce()
  })

  it('tryConsume が false なら 429。理由が分からないので全体の予算切れとしては覚えない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { env, run, consume, legacyTryConsume } = makeEnv()
    consume.mockRejectedValue(missingRpcMethod('consume'))
    legacyTryConsume.mockResolvedValueOnce(false)
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(429)
    expect(res.json).toEqual({ error: 'rate_limited' })
    expect(run).not.toHaveBeenCalled()

    // 次のリクエストはまた Durable Object に聞く（'global' として覚えていない）
    expect((await call(post({ times: TIMES }, { 'CF-Connecting-IP': '198.51.100.1' }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledTimes(2)
    expect(legacyTryConsume).toHaveBeenCalledTimes(2)
  })

  it('tryConsume が true 以外（想定外の値）なら通さない', async () => {
    const { env, run, consume, legacyTryConsume } = makeEnv()
    consume.mockRejectedValue(missingRpcMethod('consume'))
    legacyTryConsume.mockResolvedValueOnce('ok' as unknown as boolean)
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect(run).not.toHaveBeenCalled()
  })

  it('tryConsume も失敗したら AI を呼ばずに 502（1 リクエストで回すのは 1 回だけ）', async () => {
    const { env, run, consume, legacyTryConsume } = makeEnv()
    consume.mockRejectedValue(missingRpcMethod('consume'))
    legacyTryConsume.mockRejectedValue(new Error('budget down'))
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.json).toEqual({ error: 'ai_unavailable' })
    expect(consume).toHaveBeenCalledOnce()
    expect(legacyTryConsume).toHaveBeenCalledOnce()
    expect(run).not.toHaveBeenCalled()
  })

  it.each([
    ['別のメソッドが無い', missingRpcMethod('other')],
    ['文言の違う TypeError', new TypeError('Cannot read properties of undefined')],
    ['TypeError ではない同じ文言', new Error('The RPC receiver does not implement the method "consume".')],
  ])('「consume が無い」以外の失敗（%s）は tryConsume に回さず 502', async (_label, err) => {
    const { env, run, consume, legacyTryConsume } = makeEnv()
    consume.mockRejectedValue(err)
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
    expect(legacyTryConsume).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })
})

describe('POST /api/comment: 全体の予算切れを isolate のメモリに短い間だけ覚える', () => {
  it('覚える長さは 60 秒（名前付きの定数）', () => {
    expect(GLOBAL_EXHAUSTED_TTL_MS).toBe(60_000)
  })

  it('Durable Object が全体の予算切れ（global）を返したら、覚えている間は Durable Object を呼ばずに 429', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { env, run, consume, idFromName } = makeEnv()
    consume.mockResolvedValue('global')
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect(consume).toHaveBeenCalledOnce()

    vi.setSystemTime(new Date(Date.parse('2026-12-12T10:00:00Z') + GLOBAL_EXHAUSTED_TTL_MS - 1))
    const res = await call(post({ times: TIMES }, { 'CF-Connecting-IP': '198.51.100.1' }), env)
    expect(res.status).toBe(429)
    expect(res.json).toEqual({ error: 'rate_limited' })
    expect(consume).toHaveBeenCalledOnce()
    expect(idFromName).toHaveBeenCalledOnce()
    expect(run).not.toHaveBeenCalled()
  })

  it('覚える長さを過ぎたら、同じ UTC の日でももう一度 Durable Object に聞く', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { env, run, consume } = makeEnv()
    consume.mockResolvedValueOnce('global')
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)

    vi.setSystemTime(new Date(Date.parse('2026-12-12T10:00:00Z') + GLOBAL_EXHAUSTED_TTL_MS))
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenCalledOnce()
  })

  it('時計が覚えた時刻より前に戻ったら、覚えた値を使わずに Durable Object に聞く', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { env, consume } = makeEnv()
    consume.mockResolvedValueOnce('global')
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)

    vi.setSystemTime(new Date('2026-12-12T09:59:59Z'))
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledTimes(2)
  })

  it('覚える長さの内でも、UTC の日付が変わったらもう一度 Durable Object に聞く', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T23:59:59Z') })
    const { env, run, consume } = makeEnv()
    consume.mockResolvedValueOnce('global')
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)

    vi.setSystemTime(new Date('2026-12-13T00:00:00Z'))
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenCalledOnce()
  })

  it('接続元ごとの上限（client）では覚えない。他の接続元は Durable Object に聞く', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { env, consume } = makeEnv()
    consume.mockResolvedValueOnce('client')
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect((await call(post({ times: TIMES }, { 'CF-Connecting-IP': '198.51.100.1' }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledTimes(2)
  })

  it('Durable Object の呼び出しが失敗したときは覚えない', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-12T10:00:00Z') })
    const { env, consume } = makeEnv()
    consume.mockRejectedValueOnce(new Error('budget down'))
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(consume).toHaveBeenCalledTimes(2)
  })
})

describe('POST /api/comment: 開発用のスタブ（AI_STUB）', () => {
  it('AI_STUB が "true" なら本物の AI を呼ばず、決まったコメントを 200 で返す', async () => {
    const { env, run } = makeEnv({ AI_STUB: 'true' })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(200)
    expect(res.json).toEqual({ comment: STUB_COMMENT })
    expect(run).not.toHaveBeenCalled()
  })

  it(`スタブは画面に出せる長さ（${MAX_COMMENT_LENGTH} 文字以内）の空でない文`, () => {
    expect(STUB_COMMENT.trim()).not.toBe('')
    expect(Array.from(STUB_COMMENT).length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH)
    // 本物と同じ 3 行の形（画面の表示を開発サーバーで確かめられるように）
    const lines = STUB_COMMENT.split('\n')
    expect(lines).toHaveLength(3)
    lines.forEach((line, i) => expect(line.startsWith(COMMENT_LABELS[i]!)).toBe(true))
    // README の画像にもそのまま使うので、見本だと断る文や過去との比較は入れない
    expect(STUB_COMMENT).not.toMatch(/見本|スタブ|更新|自己ベスト/)
  })

  it('スタブでも検査・回数制限・日次の予算はそのまま通す（ローカルで流れを確かめられる）', async () => {
    const { env, limit, consume } = makeEnv({ AI_STUB: 'true' })
    await call(post({ times: TIMES }), env)
    expect(limit).toHaveBeenCalledOnce()
    expect(consume).toHaveBeenCalledOnce()
  })

  it('スタブでも停止スイッチ（AI_ENABLED）が優先する', async () => {
    const { env } = makeEnv({ AI_STUB: 'true', AI_ENABLED: 'false' })
    expect((await call(post({ times: TIMES }), env)).status).toBe(204)
  })

  it.each([[undefined], [''], ['false'], ['TRUE'], ['1']])('AI_STUB が %j なら本物の AI を呼ぶ', async (value) => {
    const { env, run } = makeEnv({ AI_STUB: value })
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(run).toHaveBeenCalledOnce()
  })
})
