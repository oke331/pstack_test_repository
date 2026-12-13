import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_PLAUSIBLE_MS, MIN_PLAUSIBLE_MS } from '../src/ranking'
import { Leaderboard as LeaderboardClass } from '../worker/leaderboard'
import worker, { Leaderboard, MAX_BODY_BYTES, type Env } from '../worker/index'
import { LEADERBOARD_NAME, type LeaderboardStub } from '../worker/score'
import { CLIENT_EXHAUSTED_MAX_ENTRIES, CLIENT_EXHAUSTED_TTL_MS, GLOBAL_EXHAUSTED_TTL_MS, rankingBudgetCache, rankingClientCache } from '../worker/budget-cache'

const TIMES = [312, 287, 265, 251, 240] // 平均 271
const ORIGIN = 'https://example.test'
const URL_SCORE = `${ORIGIN}/api/score`
const IP = '203.0.113.7'
const BASE_HEADERS = { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': IP }

function makeEnv(overrides: Partial<Env> = {}) {
  const submit = vi.fn<LeaderboardStub['submit']>(async () => ({ ok: true, rank: 3, total: 10 }))
  const idFromName = vi.fn<Env['LEADERBOARD']['idFromName']>(() => 'leaderboard-id')
  const getLeaderboard = vi.fn<Env['LEADERBOARD']['get']>(() => ({ submit }))
  const scoreLimit = vi.fn<Env['SCORE_LIMITER']['limit']>(async () => ({ success: true }))
  const commentLimit = vi.fn<Env['COMMENT_LIMITER']['limit']>(async () => ({ success: true }))
  const run = vi.fn<Env['AI']['run']>(async () => ({}))
  const consume = vi.fn(async () => 'ok' as const)
  const tryConsume = vi.fn(async () => true)
  const budgetGet = vi.fn<Env['AI_BUDGET']['get']>(() => ({ consume, tryConsume }))
  const env: Env = {
    AI: { run },
    COMMENT_LIMITER: { limit: commentLimit },
    AI_BUDGET: { idFromName: () => 'budget-id', get: budgetGet },
    ASSETS: { fetch: async () => new Response('asset') },
    SCORE_LIMITER: { limit: scoreLimit },
    LEADERBOARD: { idFromName, get: getLeaderboard },
    AI_ENABLED: 'true',
    RANKING_ENABLED: 'true',
    ...overrides,
  }
  return { env, submit, idFromName, getLeaderboard, scoreLimit, commentLimit, run, budgetGet }
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(URL_SCORE, {
    method: 'POST',
    headers: { ...BASE_HEADERS, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/** headers に書いたものだけを付けたリクエスト */
function postWith(headers: Record<string, string>, body: unknown = { times: TIMES }) {
  return new Request(URL_SCORE, { method: 'POST', headers, body: JSON.stringify(body) })
}

async function call(request: Request, env: Env) {
  const response = await worker.fetch(request, env)
  const text = await response.text()
  const isJson = response.headers.get('Content-Type')?.includes('application/json') ?? false
  return { status: response.status, text, json: isJson ? JSON.parse(text) : null, headers: response.headers }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // 「その日の全体の上限切れ」は isolate のメモリに残るので、テストごとに忘れさせる
  rankingBudgetCache.reset()
  rankingClientCache.reset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('POST /api/score: 正常系', () => {
  it('名前 "global" の 1 インスタンスに平均を送り、順位と全セット数を 200 で返す（キャッシュさせない）', async () => {
    const { env, submit, idFromName, getLeaderboard } = makeEnv()
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(200)
    expect(res.json).toEqual({ rank: 3, total: 10 })
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(LEADERBOARD_NAME).toBe('global')
    expect(idFromName).toHaveBeenCalledWith('global')
    expect(getLeaderboard).toHaveBeenCalledWith('leaderboard-id')
    expect(submit).toHaveBeenCalledTimes(1)
    // 平均と、回数制限と同じ接続元のキー（1 日の上限に使う）を渡す
    expect(submit).toHaveBeenCalledWith(271, IP)
  })

  it.each([
    [[250, 251, 250, 251, 251], 251], // 250.6 → 251
    [[250, 251, 250, 251, 250], 250], // 250.4 → 250
  ])('平均は画面と同じ四捨五入で Worker が計算する（%j → %d）', async (times, average) => {
    const { env, submit } = makeEnv()
    await call(post({ times }), env)
    expect(submit).toHaveBeenCalledWith(average, IP)
  })

  it('送られた average などは使わない', async () => {
    const { env, submit } = makeEnv()
    await call(post({ times: TIMES, average: 100, rank: 1 }), env)
    expect(submit).toHaveBeenCalledWith(271, IP)
  })

  it(`境界値 ${MIN_PLAUSIBLE_MS} と ${MAX_PLAUSIBLE_MS} は受け付ける`, async () => {
    const { env, submit } = makeEnv()
    const res = await call(post({ times: [MIN_PLAUSIBLE_MS, MIN_PLAUSIBLE_MS, MAX_PLAUSIBLE_MS, MAX_PLAUSIBLE_MS, MAX_PLAUSIBLE_MS] }), env)
    expect(res.status).toBe(200)
    expect(submit).toHaveBeenCalledWith(3040, IP)
  })

  it('AI コメントの回数制限・予算・AI には触らない', async () => {
    const { env, commentLimit, run, budgetGet } = makeEnv()
    await call(post({ times: TIMES }), env)
    expect(commentLimit).not.toHaveBeenCalled()
    expect(budgetGet).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })
})

describe('POST /api/score: 入力検査（400、何も数えない）', () => {
  it.each([
    ['times が無い', {}],
    ['配列でない本文', [TIMES]],
    ['null', null],
    ['times が配列でない', { times: '312,287' }],
    ['4 回分', { times: TIMES.slice(0, 4) }],
    ['6 回分', { times: [...TIMES, 300] }],
    ['小数', { times: [312, 287, 265, 251, 240.5] }],
    ['文字列の数', { times: [312, 287, 265, 251, '240'] }],
    [`${MIN_PLAUSIBLE_MS - 1} ms（人には無理な速さ）`, { times: [312, 287, 265, 251, MIN_PLAUSIBLE_MS - 1] }],
    [`${MAX_PLAUSIBLE_MS + 1} ms（遅すぎる）`, { times: [312, 287, 265, 251, MAX_PLAUSIBLE_MS + 1] }],
    ['0 ms', { times: [0, 0, 0, 0, 0] }],
    ['負の数', { times: [312, 287, 265, 251, -1] }],
  ])('%s は 400', async (_label, body) => {
    const { env, submit, scoreLimit } = makeEnv()
    const res = await call(post(body), env)
    expect(res.status).toBe(400)
    expect(res.json).toEqual({ error: 'bad_request' })
    expect(scoreLimit).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })

  it('JSON として読めない本文は 400', async () => {
    const { env, submit } = makeEnv()
    const res = await call(post('{"times": ['), env)
    expect(res.status).toBe(400)
    expect(submit).not.toHaveBeenCalled()
  })

  it(`${MAX_BODY_BYTES} バイトを超える本文は 400（Content-Length の申告でも実際の大きさでも）`, async () => {
    const { env, submit } = makeEnv()
    const big = JSON.stringify({ times: TIMES, pad: 'x'.repeat(MAX_BODY_BYTES) })
    expect((await call(post(big), env)).status).toBe(400)
    expect((await call(post({ times: TIMES }, { 'Content-Length': String(MAX_BODY_BYTES + 1) }), env)).status).toBe(400)
    expect(submit).not.toHaveBeenCalled()
  })

  it('CF-Connecting-IP が無い・空なら 400（共通のキーで数えない）', async () => {
    const { env, submit, scoreLimit } = makeEnv()
    const headers = { 'Content-Type': 'application/json', Origin: ORIGIN }
    expect((await call(postWith(headers), env)).status).toBe(400)
    expect((await call(postWith({ ...headers, 'CF-Connecting-IP': '  ' }), env)).status).toBe(400)
    expect(scoreLimit).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})

describe('POST /api/score: メソッド・Origin・Content-Type', () => {
  it('GET は 405（Allow: POST）', async () => {
    const { env } = makeEnv()
    const res = await call(new Request(URL_SCORE), env)
    expect(res.status).toBe(405)
    expect(res.headers.get('Allow')).toBe('POST')
  })

  it.each([
    ['Origin が無い', {}],
    ['別サイト', { Origin: 'https://evil.example' }],
    ['null', { Origin: 'null' }],
  ])('%s は 403', async (_label, origin) => {
    const { env, submit } = makeEnv()
    const res = await call(postWith({ 'Content-Type': 'application/json', 'CF-Connecting-IP': IP, ...origin }), env)
    expect(res.status).toBe(403)
    expect(submit).not.toHaveBeenCalled()
  })

  it.each(['text/plain', 'application/x-www-form-urlencoded', ''])('Content-Type %j は 415', async (type) => {
    const { env, submit } = makeEnv()
    const res = await call(post({ times: TIMES }, { 'Content-Type': type }), env)
    expect(res.status).toBe(415)
    expect(submit).not.toHaveBeenCalled()
  })

  it('application/json; charset=utf-8 は受け付ける', async () => {
    const { env } = makeEnv()
    expect((await call(post({ times: TIMES }, { 'Content-Type': 'application/json; charset=utf-8' }), env)).status).toBe(200)
  })
})

describe('POST /api/score: 停止スイッチ（RANKING_ENABLED）', () => {
  it.each([undefined, 'false', 'TRUE', '', '1'])('%j なら回数制限も数えず、Durable Object も呼ばずに 204', async (value) => {
    const { env, submit, scoreLimit } = makeEnv({ RANKING_ENABLED: value })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(204)
    expect(res.text).toBe('')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(scoreLimit).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })

  it('止めているときは CF-Connecting-IP が無くても 204（IP の確認は停止スイッチの後）', async () => {
    const { env } = makeEnv({ RANKING_ENABLED: 'false' })
    const res = await call(postWith({ 'Content-Type': 'application/json', Origin: ORIGIN }), env)
    expect(res.status).toBe(204)
  })

  it('止めていても範囲外の記録は 400（本文の検査は停止スイッチより前）', async () => {
    const { env } = makeEnv({ RANKING_ENABLED: 'false' })
    expect((await call(post({ times: [1, 1, 1, 1, 1] }), env)).status).toBe(400)
  })

  it('AI_ENABLED とは別のスイッチ（AI を止めても順位は動く）', async () => {
    const { env } = makeEnv({ AI_ENABLED: 'false' })
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
  })
})

describe('POST /api/score: 接続元ごとの回数制限（SCORE_LIMITER）', () => {
  it.each([
    [IP, IP],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['::ffff:192.0.2.1', '192.0.2.1'],
  ])('%s はキー %s で数える（AI コメントと同じキーの決め方。1 日の上限にも同じキーを渡す）', async (ip, key) => {
    const { env, scoreLimit, submit } = makeEnv()
    await call(post({ times: TIMES }, { 'CF-Connecting-IP': ip }), env)
    expect(scoreLimit).toHaveBeenCalledWith({ key })
    expect(submit).toHaveBeenCalledWith(271, key)
  })

  it('制限に当たったら 429 で、数えない', async () => {
    const { env, submit } = makeEnv()
    env.SCORE_LIMITER.limit = vi.fn(async () => ({ success: false }))
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(429)
    expect(res.json).toEqual({ error: 'rate_limited' })
    expect(submit).not.toHaveBeenCalled()
  })

  it('制限の確認自体が失敗したら 502（詳細は返さない）で、数えない', async () => {
    const { env, submit } = makeEnv()
    env.SCORE_LIMITER.limit = vi.fn(async () => {
      throw new Error('limiter secret-detail')
    })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.json).toEqual({ error: 'ranking_unavailable' })
    expect(res.text).not.toContain('secret-detail')
    expect(submit).not.toHaveBeenCalled()
  })
})

describe('POST /api/score: Durable Object（LEADERBOARD）の失敗', () => {
  it('submit が例外を投げたら 502（詳細は返さない）', async () => {
    const { env, submit } = makeEnv()
    submit.mockRejectedValue(new Error('storage secret-detail'))
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(502)
    expect(res.json).toEqual({ error: 'ranking_unavailable' })
    expect(res.text).not.toContain('secret-detail')
  })

  it('スタブの取得が同期的に例外を投げても 502', async () => {
    const { env, getLeaderboard } = makeEnv()
    getLeaderboard.mockImplementation(() => {
      throw new Error('no binding')
    })
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
  })

  it.each([
    null,
    {},
    { ok: true, rank: 0, total: 1 },
    { ok: true, rank: 5, total: 4 },
    { ok: true, rank: '1', total: 1 },
    { rank: 1, total: 1 },
    { ok: false, reason: 'other' },
    { ok: 'true', rank: 1, total: 1 },
  ])(
    '返事の形が想定外（%j）なら 502',
    async (reply) => {
      const { env, submit } = makeEnv()
      submit.mockResolvedValue(reply as never)
      expect((await call(post({ times: TIMES }), env)).status).toBe(502)
    },
  )
})

describe('POST /api/score: 1 日（UTC）の上限（Leaderboard が数える）', () => {
  it(`接続元ごとの上限（client）なら 429 で、${CLIENT_EXHAUSTED_TTL_MS / 60_000} 分はその接続元の送信を Durable Object に聞かずに 429`, async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T10:00:00Z') })
    const { env, submit, scoreLimit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'client' })
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(429)
    expect(res.json).toEqual({ error: 'rate_limited' })
    const again = await call(post({ times: TIMES }), env)
    expect(again.status).toBe(429)
    expect(again.json).toEqual({ error: 'rate_limited' })
    expect(submit).toHaveBeenCalledTimes(1)
    // 回数制限は覚えている間も数える（上限の確認より前）
    expect(scoreLimit).toHaveBeenCalledTimes(2)
  })

  it('接続元ごとの上限切れを覚えていても、ほかの接続元は Durable Object に聞く', async () => {
    const { env, submit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'client' })
    await call(post({ times: TIMES }), env)
    const other = await call(post({ times: TIMES }, { 'CF-Connecting-IP': '198.51.100.9' }), env)
    expect(other.status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(2)
    expect(submit).toHaveBeenLastCalledWith(271, '198.51.100.9')
  })

  it('接続元ごとの記憶は IPv6 の /64 単位（同じ /64 の別アドレスも聞かずに 429）', async () => {
    const { env, submit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'client' })
    await call(post({ times: TIMES }, { 'CF-Connecting-IP': '2001:db8:1:2::1' }), env)
    expect((await call(post({ times: TIMES }, { 'CF-Connecting-IP': '2001:db8:1:2::ffff' }), env)).status).toBe(429)
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('接続元ごとの上限切れは、TTL を過ぎたら Durable Object に聞き直す', async () => {
    const start = Date.parse('2026-12-13T10:00:00Z')
    vi.useFakeTimers({ now: start })
    const { env, submit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'client' })
    await call(post({ times: TIMES }), env)
    vi.setSystemTime(start + CLIENT_EXHAUSTED_TTL_MS - 1)
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    vi.setSystemTime(start + CLIENT_EXHAUSTED_TTL_MS)
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(2)
  })

  it('重なったリクエストで、先に始まった方が後から断られても、ほかの接続元の記憶を消さない', async () => {
    const start = Date.parse('2026-12-13T10:00:00Z')
    vi.useFakeTimers({ now: start })
    const { env, submit } = makeEnv()
    let answerSlow: (value: { ok: false; reason: 'client' }) => void = () => {}
    submit.mockImplementationOnce(() => new Promise((resolve) => (answerSlow = resolve)))
    submit.mockResolvedValueOnce({ ok: false, reason: 'client' })
    const slow = call(post({ times: TIMES }, { 'CF-Connecting-IP': '198.51.100.1' }), env)
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    vi.setSystemTime(start + 1_000)
    expect((await call(post({ times: TIMES }, { 'CF-Connecting-IP': '198.51.100.2' }), env)).status).toBe(429)
    answerSlow({ ok: false, reason: 'client' })
    expect((await slow).status).toBe(429)
    for (const ip of ['198.51.100.1', '198.51.100.2']) {
      expect((await call(post({ times: TIMES }, { 'CF-Connecting-IP': ip }), env)).status).toBe(429)
    }
    expect(submit).toHaveBeenCalledTimes(2)
  })

  it('接続元ごとの上限切れは、Durable Object の返事が届いた時刻から数える', async () => {
    const start = Date.parse('2026-12-13T10:00:00Z')
    vi.useFakeTimers({ now: start })
    const { env, submit } = makeEnv()
    submit.mockImplementationOnce(async () => {
      vi.setSystemTime(start + 5 * 60_000)
      return { ok: false, reason: 'client' }
    })
    await call(post({ times: TIMES }), env)
    vi.setSystemTime(start + CLIENT_EXHAUSTED_TTL_MS + 1_000)
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('接続元ごとの上限切れは、UTC の日付が変わったら Durable Object に聞き直す', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T23:59:50Z') })
    const { env, submit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'client' })
    await call(post({ times: TIMES }), env)
    vi.setSystemTime(new Date('2026-12-14T00:00:01Z'))
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(2)
  })

  it(`接続元ごとの記憶は ${CLIENT_EXHAUSTED_MAX_ENTRIES} 件を超えない（多くの接続元が断られても増え続けない）`, async () => {
    const { env, submit } = makeEnv()
    submit.mockResolvedValue({ ok: false, reason: 'client' })
    const count = CLIENT_EXHAUSTED_MAX_ENTRIES + 5
    for (let index = 0; index < count; index += 1) {
      const ip = `10.${Math.floor(index / 65_536)}.${Math.floor(index / 256) % 256}.${index % 256}`
      await call(post({ times: TIMES }, { 'CF-Connecting-IP': ip }), env)
    }
    expect(submit).toHaveBeenCalledTimes(count)
    expect(rankingClientCache.size()).toBe(CLIENT_EXHAUSTED_MAX_ENTRIES)
  })

  it(`全体の上限（global）なら 429 で、${GLOBAL_EXHAUSTED_TTL_MS / 1000} 秒・同じ UTC の日のうちは Durable Object を呼ばずに 429`, async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T10:00:00Z') })
    const { env, submit, scoreLimit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'global' })
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect((await call(post({ times: TIMES }), env)).status).toBe(429)
    expect(submit).toHaveBeenCalledTimes(1)
    // 回数制限は覚えている間も数える（上限の確認より前）
    expect(scoreLimit).toHaveBeenCalledTimes(2)

    vi.setSystemTime(new Date(Date.parse('2026-12-13T10:00:00Z') + GLOBAL_EXHAUSTED_TTL_MS))
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(2)
  })

  it('覚えている間でも、UTC の日付が変わったら Durable Object に聞く', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-13T23:59:50Z') })
    const { env, submit } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'global' })
    await call(post({ times: TIMES }), env)
    vi.setSystemTime(new Date('2026-12-14T00:00:01Z'))
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(2)
  })

  it.each([['client' as const], ['global' as const]])(
    '前の日に断られた返事（%s）が UTC 0 時をまたいで届いたら、新しい日の上限切れとしては覚えない',
    async (reason) => {
      vi.useFakeTimers({ now: new Date('2026-12-13T23:59:59.900Z') })
      const { env, submit } = makeEnv()
      submit.mockImplementationOnce(async () => {
        vi.setSystemTime(new Date('2026-12-14T00:00:00.100Z')) // 返事を待つ間に日付が変わる
        return { ok: false, reason }
      })
      expect((await call(post({ times: TIMES }), env)).status).toBe(429)
      expect((await call(post({ times: TIMES }), env)).status).toBe(200)
      expect(submit).toHaveBeenCalledTimes(2)
    },
  )

  it.each([
    [{ RANKING_DAILY_LIMIT: '0' }],
    [{ RANKING_DAILY_LIMIT_PER_CLIENT: '0' }],
  ])('上限が "0"（%j）なら Durable Object を呼ばずに 429', async (vars) => {
    const { env, submit } = makeEnv(vars)
    const res = await call(post({ times: TIMES }), env)
    expect(res.status).toBe(429)
    expect(submit).not.toHaveBeenCalled()
  })

  it('Durable Object の失敗は覚えない（次の送信は Durable Object に聞く）', async () => {
    const { env, submit } = makeEnv()
    submit.mockRejectedValueOnce(new Error('boom'))
    expect((await call(post({ times: TIMES }), env)).status).toBe(502)
    expect((await call(post({ times: TIMES }), env)).status).toBe(200)
  })

  it('全体順位の上限切れを覚えても、AI コメントは止めない（別々に覚える）', async () => {
    const { env, submit, budgetGet } = makeEnv()
    submit.mockResolvedValueOnce({ ok: false, reason: 'global' })
    await call(post({ times: TIMES }), env)
    const comment = new Request(`${ORIGIN}/api/comment`, { method: 'POST', headers: BASE_HEADERS, body: JSON.stringify({ times: TIMES }) })
    await call(comment, env)
    expect(budgetGet).toHaveBeenCalledOnce()
  })
})

describe('POST /api/score: 検査の順番', () => {
  it('メソッド → Origin: Origin の無い GET は 405', async () => {
    const { env } = makeEnv()
    expect((await call(new Request(URL_SCORE, { method: 'GET' }), env)).status).toBe(405)
  })

  it('Origin → Content-Type: 別サイトからの text/plain は 403', async () => {
    const { env } = makeEnv()
    const res = await call(postWith({ 'Content-Type': 'text/plain', Origin: 'https://evil.example' }), env)
    expect(res.status).toBe(403)
  })

  it('Content-Type → 本文: text/plain で大きな Content-Length でも 415', async () => {
    const { env } = makeEnv()
    const res = await call(post({ times: TIMES }, { 'Content-Type': 'text/plain', 'Content-Length': '999999' }), env)
    expect(res.status).toBe(415)
  })

  it('本文 → 停止スイッチ → 接続元 IP → 回数制限 → Durable Object', async () => {
    const { env, scoreLimit, submit } = makeEnv()
    const order: string[] = []
    scoreLimit.mockImplementation(async () => {
      order.push('limit')
      return { success: true }
    })
    submit.mockImplementation(async () => {
      order.push('submit')
      return { ok: true, rank: 1, total: 1 }
    })
    await call(post({ times: TIMES }), env)
    expect(order).toEqual(['limit', 'submit'])
  })
})

describe('振り分け', () => {
  it('wrangler が見つけられるよう、Leaderboard のクラスを Worker の入口から export する', () => {
    expect(Leaderboard).toBe(LeaderboardClass)
  })

  it('/api/comment は順位の回数制限・Durable Object に触らない', async () => {
    const { env, scoreLimit, getLeaderboard } = makeEnv()
    await call(new Request(`${ORIGIN}/api/comment`, { method: 'POST', headers: BASE_HEADERS, body: JSON.stringify({ times: TIMES }) }), env)
    expect(scoreLimit).not.toHaveBeenCalled()
    expect(getLeaderboard).not.toHaveBeenCalled()
  })

  it('知らない /api/* は今までどおり 404', async () => {
    const { env } = makeEnv()
    expect((await call(new Request(`${ORIGIN}/api/scores`, { method: 'POST' }), env)).status).toBe(404)
  })
})
