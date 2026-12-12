// 担当: SHINODA（AI コメント）。指示書は tasks/SHINODA.md、仕様は 02_SPECIFICATION.md 9章。
// POST /api/comment だけをここで処理し、それ以外は静的アセットへ渡す。
// 失敗の詳細は利用者に返さない（ログにだけ残す）。
//
// 課金される AI 呼び出しを守るため、次の順で確かめる（安いもの・回数を数えないものが先）:
//   メソッド → Origin → Content-Type → 本文の大きさ・読み込み → JSON の検査 → 停止スイッチ
//   → 接続元 IP（CF-Connecting-IP）→ IP ごとの回数制限 → 日次の予算（Durable Object）→ AI
// 停止スイッチを回数制限より前に置くのは、止めている間に枠を消費させないため。
//
// 日次の予算は全体（AI_DAILY_LIMIT、既定 2000 回）と接続元ごと（AI_DAILY_LIMIT_PER_CLIENT、既定 20 回）の 2 段。
// 接続元ごとの上限があるので、1 つの IP（IPv6 は /64）では全体の予算を使い切れない
// （60 秒 5 回の制限だけだと 1 つの IP から 1 日 7,200 回送れて、1 つで使い切れた）。
// ただし使い切るのに要る数は IP の種類で違う。IPv4 では約 100 個のアドレスが要る。
// IPv6 は /64 単位で数えるので、/56・/48 を持つ 1 契約は中の /64 を替えるだけで 100 個の接続元になれる
// （/48 が 1 つあれば足り、数分で使い切れる）。使い切られると、他の利用者は UTC 0 時までコメントを受け取れない。
// それでもよいとしている理由: 困るのは UTC 0 時まで AI コメントが出ないことだけで、ゲーム本体は変わらず動く（AC-9）。
// 一方で課金・無料枠の超過は、この予算で確実に止まる。
// IPv6 を /48 で数えない理由: /48 にすると、同じ通信会社から /48 の中の /56・/64 を割り当てられた別の契約者たちを
// 1 つの接続元にまとめてしまい、1 人が接続元ごとの上限（20 回）を使うと同じ /48 の他の人までコメントを受け取れなくなる。
// 普通の利用者を巻き込むより、/48 を持つ 1 契約が全体の予算を使い切れることのほうを受け入れる。
//
// 全体の予算切れ（Durable Object が 'global' を返した）は、短い間（GLOBAL_EXHAUSTED_TTL_MS、同じ UTC の日のうちだけ）
// isolate のメモリに覚え、その間は Durable Object を呼ばずに 429 を返す（予算切れの後も全員が 1 つのインスタンスに集まらないように）。
// 接続元ごとの上限（'client'）は他の接続元に関係ないので覚えない。記憶は worker/budget-cache.ts に置く。
// 上限のどちらかが 0（AI を呼ばない）なら、Durable Object を呼ばずに 429 を返す。
//
// Durable Object は理由付きの consume を呼ぶ。tryConsume（boolean）は旧版 Worker 向けに Durable Object に残している
// （段階的デプロイで旧版 Worker が新版の Durable Object を呼んでも、断りを「通す」と読み違えないように）。
// 逆向き（新版 Worker が consume の無い旧版の Durable Object に当たる）では、consume が「メソッドが無い」で失敗したときだけ
// 1 回 tryConsume に回す（true → 'ok'、false → 'client'。理由が分からないので 'global' としては覚えない）。
//
// 開発用のスタブ: var AI_STUB が "true" なら本物の AI を呼ばず、決まった文（STUB_COMMENT）を返す。
// npm run dev（vite dev）でだけ vite.config.ts が足す。本番の wrangler.jsonc には書かない。

import { ROUNDS_PER_SET, summarize } from '../src/logic'
import { type BudgetResult, parseClientDailyLimit, parseDailyLimit, utcDay } from './budget'
import { isBudgetExhausted, markBudgetExhausted } from './budget-cache'

// wrangler が Durable Object のクラスを見つけられるよう、入口から export する（wrangler.jsonc の durable_objects）
export { AiBudget } from './ai-budget'

export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
export const MAX_TIME_MS = 10_000
export const AI_TIMEOUT_MS = 3_000
export const MAX_COMMENT_LENGTH = 80
/** 正しい本文は 100 バイト程度。これを超えるものは読まずに断る。 */
export const MAX_BODY_BYTES = 1_024
/** AI_STUB="true"（開発用）のときに返す文。本物の AI は呼ばない */
export const STUB_COMMENT = '開発用のスタブです。本物の AI は呼んでいません。'

const COMMENT_PATH = '/api/comment'
/** 日次の予算を数える Durable Object の名前。常に同じ 1 インスタンスを使う */
export const AI_BUDGET_NAME = 'global'
/** IPv6 はこの数の 16 ビット区切り（= /64）までを回数制限のキーにする */
const IPV6_PREFIX_GROUPS = 4
const IPV6_GROUPS = 8

const SYSTEM_PROMPT =
  'あなたは反応速度ゲームの結果に、ひとことコメントを返すアシスタントです。日本語で1〜2文、80文字以内で、前向きに励ますコメントだけを返してください。前置き・記号・絵文字・英語は使わないでください。'

/** wrangler.jsonc のバインディング。テストで差し替えやすいよう、使う部分だけを型にしている。 */
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

/** AiBudget（worker/ai-budget.ts）のスタブのうち、この Worker が使う部分。RPC なので戻り値は必ず Promise */
export interface AiBudgetStub {
  /**
   * clientKey は rateLimitKey() の値。全体と接続元ごとの日次上限を両方確かめて 1 回分を使う。
   * 使えたら 'ok'、断るときは全体の予算切れなら 'global'、この接続元の分だけなら 'client'
   */
  consume(clientKey: string): Promise<BudgetResult>
  /**
   * 旧版の口（boolean）。段階的デプロイ中に consume の無い旧版の Durable Object に当たったときだけ呼ぶ。
   * 削除時期は 03_STRUCTURE.md の worker/ai-budget.ts の行を参照
   */
  tryConsume(clientKey: string): Promise<boolean>
}

/** workerd が RPC の相手に無いメソッドを呼んだときの例外の文言（wrangler dev で実測。型は TypeError） */
const MISSING_CONSUME_MESSAGE = 'The RPC receiver does not implement the method "consume".'

/** 相手の Durable Object に consume が無い（旧版）ための失敗か */
function isMissingConsume(err: unknown): boolean {
  return err instanceof Error && err.name === 'TypeError' && err.message === MISSING_CONSUME_MESSAGE
}

/**
 * 予算から 1 回分を使う。consume の無い旧版の Durable Object なら 1 回だけ tryConsume に回す。
 * tryConsume は理由を返さないので、断りは 'client'（全体の予算切れとして覚えない）。他の失敗はそのまま投げる
 */
async function consumeBudget(stub: AiBudgetStub, clientKey: string): Promise<BudgetResult> {
  try {
    return await stub.consume(clientKey)
  } catch (err) {
    if (!isMissingConsume(err)) throw err
    return (await stub.tryConsume(clientKey)) === true ? 'ok' : 'client'
  }
}

/** AiBudget の Durable Object 名前空間のうち、使う部分 */
interface AiBudgetNamespace {
  idFromName(name: string): unknown
  get(id: unknown): AiBudgetStub
}

export interface Env {
  AI: { run(model: string, input: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<unknown> }
  /** 接続元ごとの回数制限（IPv4 はアドレス、IPv6 は /64 単位） */
  COMMENT_LIMITER: RateLimiter
  /** AI を呼ぶ回数の日次予算（UTC で区切る）。名前 AI_BUDGET_NAME の 1 インスタンスで全体と接続元ごとを数える */
  AI_BUDGET: AiBudgetNamespace
  ASSETS: { fetch(request: Request): Promise<Response> }
  AI_MODEL?: string
  /** 停止スイッチ。"true" のときだけ AI を呼ぶ。それ以外（未設定を含む）は 204 を返して何もしない */
  AI_ENABLED?: string
  /** 1 日（UTC）に AI を呼んでよい回数（全体）。0 なら呼ばない。数えるのは Durable Object。0 のときだけ Worker でも読み、Durable Object を呼ばずに断る（parseDailyLimit） */
  AI_DAILY_LIMIT?: string
  /** 1 つの接続元が 1 日（UTC）に AI を呼んでよい回数。0 なら呼ばない。数えるのは Durable Object。0 のときだけ Worker でも読み、Durable Object を呼ばずに断る（parseClientDailyLimit） */
  AI_DAILY_LIMIT_PER_CLIENT?: string
  /** 開発用。"true" のときだけ本物の AI を呼ばず STUB_COMMENT を返す。vite dev でだけ vite.config.ts が足す */
  AI_STUB?: string
}

type ErrorCode =
  | 'bad_request'
  | 'forbidden'
  | 'unsupported_media_type'
  | 'rate_limited'
  | 'ai_unavailable'
  | 'method_not_allowed'
  | 'not_found'

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

function error(code: ErrorCode, status: number, headers?: Record<string, string>): Response {
  return json({ error: code }, status, headers)
}

/** 本文から times を取り出す。仕様どおりでなければ null。 */
export function parseTimes(body: unknown): number[] | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const times = (body as { times?: unknown }).times
  if (!Array.isArray(times) || times.length !== ROUNDS_PER_SET) return null
  const valid = times.every((t) => Number.isInteger(t) && t >= 0 && t <= MAX_TIME_MS)
  return valid ? (times as number[]) : null
}

/**
 * 本文を最大 MAX_BODY_BYTES バイトまで読む。超えた時点で読むのをやめて null。
 * Content-Length は申告にすぎない（無い・数でない・偽り）ので、実際に届いたバイト数で判断する。
 * 申告が上限を超えているときだけは、読まずに断る（早道）。
 */
async function readBodyText(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null
  if (request.body === null) return ''

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } catch {
    // 送信元が途中で切ったなど。読めなかった本文は不正として扱う
    return null
  }

  const bytes = new Uint8Array(received)
  chunks.reduce((offset, chunk) => {
    bytes.set(chunk, offset)
    return offset + chunk.byteLength
  }, 0)
  return new TextDecoder().decode(bytes)
}

async function readTimes(request: Request): Promise<number[] | null> {
  const text = await readBodyText(request)
  if (text === null) return null
  try {
    return parseTimes(JSON.parse(text))
  } catch {
    return null
  }
}

/** ブラウザは POST に必ず Origin を付ける。同一オリジン以外（欠落・null を含む）は断る */
function isSameOrigin(request: Request): boolean {
  return request.headers.get('Origin') === new URL(request.url).origin
}

/**
 * application/json だけを受け付ける。他サイトの no-cors リクエストは text/plain などしか送れず、
 * application/json にすると CORS の事前確認が要る。この Worker は事前確認に応じないので、他サイトからは通らない。
 */
function isJsonContentType(request: Request): boolean {
  const mediaType = (request.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase()
  return mediaType === 'application/json'
}

/** 点区切りの IPv4 を 4 つの数に分ける。0〜255 の 10 進数（先頭 0 なし）が 4 つでなければ null */
function parseIpv4(address: string): number[] | null {
  const octets = address.split('.')
  if (octets.length !== 4 || !octets.every((o) => /^(0|[1-9]\d{0,2})$/.test(o))) return null
  const values = octets.map(Number)
  return values.every((v) => v <= 255) ? values : null
}

/** 末尾が IPv4 表記なら 2 個の 16 ビット区切りに置き換えた新しい配列を返す。IPv4 表記が崩れていれば null */
function expandIpv4Tail(groups: readonly string[]): string[] | null {
  const last = groups.at(-1)
  if (last === undefined || !last.includes('.')) return [...groups]
  const ipv4 = parseIpv4(last)
  if (ipv4 === null) return null
  const [a, b, c, d] = ipv4 as [number, number, number, number]
  return [...groups.slice(0, -1), ((a << 8) | b).toString(16), ((c << 8) | d).toString(16)]
}

/** IPv6 を 8 個の 16 ビットの数に展開する。末尾の IPv4 表記（::ffff:192.0.2.1 など）は 2 区切りに直す。形が崩れていれば null */
function expandIpv6(address: string): number[] | null {
  const halves = address.split('::')
  if (halves.length > 2) return null
  const toGroups = (part: string | undefined): string[] => (part ? part.split(':') : [])
  // IPv4 表記はアドレスの最後にだけ書ける（:: があればその後ろ、無ければ全体の最後）
  const head = halves.length === 1 ? expandIpv4Tail(toGroups(halves[0])) : toGroups(halves[0])
  const tail = expandIpv4Tail(toGroups(halves[1]))
  if (head === null || tail === null) return null
  const written = head.length + tail.length
  if (halves.length === 1 ? written !== IPV6_GROUPS : written >= IPV6_GROUPS) return null
  const groups = [...head, ...Array<string>(IPV6_GROUPS - written).fill('0'), ...tail]
  return groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? groups.map((g) => parseInt(g, 16)) : null
}

/** IPv4-mapped（::ffff:0:0/96）なら中の IPv4 アドレスを返す。違えば null */
function mappedIpv4(groups: readonly number[]): string | null {
  const isMapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff
  if (!isMapped) return null
  const [high, low] = [groups[6]!, groups[7]!]
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
}

/**
 * 回数制限・接続元ごとの日次上限のキー。IPv4 はアドレスそのもの、IPv6 は /64 の接頭辞。
 * IPv6 では 1 契約に /64 以上が割り当てられることが多く、その中でアドレスを替えれば制限をすり抜けられるため。
 * IPv4-mapped（::ffff:a.b.c.d、::ffff:XXXX:XXXX）は IPv4 の利用者なので、中の IPv4 アドレスをキーにする
 * （/64 にすると、その形で届く IPv4 の利用者全員が 1 つのキーを共有してしまう）。
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(':')) return ip
  const groups = expandIpv6(ip.split('%')[0]!)
  if (groups === null) return ip
  const ipv4 = mappedIpv4(groups)
  if (ipv4 !== null) return ipv4
  const prefix = groups.slice(0, IPV6_PREFIX_GROUPS).map((g) => g.toString(16))
  return `${prefix.join(':')}::/64`
}

/** 回数制限を確かめる。通せるなら null、断るなら応答を返す */
async function checkLimit(limiter: RateLimiter, key: string, label: string): Promise<Response | null> {
  try {
    const { success } = await limiter.limit({ key })
    return success ? null : error('rate_limited', 429)
  } catch (err) {
    console.error(`comment: ${label} rate limiter failed:`, errorName(err))
    return error('ai_unavailable', 502)
  }
}

/**
 * 日次の予算（全体と接続元ごと）から 1 回分を使う。通せるなら null、断るなら応答を返す。
 * 上限のどちらかが 0（AI を呼ばない）なら、Durable Object を呼ばずに 429（0 のときに全員が 1 つのインスタンスに集まらないように）。
 * 全体の予算切れを覚えている間（GLOBAL_EXHAUSTED_TTL_MS）も、Durable Object を呼ばずに 429。失敗したら AI を呼ばずに 502
 */
async function checkBudget(env: Env, clientKey: string): Promise<Response | null> {
  if (parseDailyLimit(env.AI_DAILY_LIMIT) === 0 || parseClientDailyLimit(env.AI_DAILY_LIMIT_PER_CLIENT) === 0) {
    return error('rate_limited', 429)
  }
  const nowMs = Date.now()
  const today = utcDay(new Date(nowMs))
  if (isBudgetExhausted(today, nowMs)) return error('rate_limited', 429)
  try {
    const budget = env.AI_BUDGET
    const result = await consumeBudget(budget.get(budget.idFromName(AI_BUDGET_NAME)), clientKey)
    if (result === 'ok') return null
    if (result === 'global') markBudgetExhausted(today, nowMs)
    return error('rate_limited', 429)
  } catch (err) {
    console.error('comment: daily budget failed:', errorName(err))
    return error('ai_unavailable', 502)
  }
}

function userPrompt(times: readonly number[]): string {
  const { average, fastest } = summarize(times)
  return `5回の記録: ${times.join(', ')} ms。平均 ${average} ms、最速 ${fastest} ms。`
}

/** ms 以内に終わらなければ controller を中断し、待つのもやめる */
function withTimeout<T>(promise: Promise<T>, ms: number, controller: AbortController): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error(`AI timed out after ${ms}ms`))
    }, ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/** モデルの応答から本文を取り出す。途中で切れた・空・想定外の形なら null。 */
export function extractComment(output: unknown): string | null {
  const choice = (output as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null)
    ?.choices?.[0]
  const content = choice?.message?.content
  if (typeof content !== 'string' || choice?.finish_reason !== 'stop') return null
  const trimmed = content.trim()
  if (trimmed === '') return null
  // サロゲートペア（絵文字など）を途中で切らないよう、コードポイント単位で数える
  return Array.from(trimmed).slice(0, MAX_COMMENT_LENGTH).join('')
}

async function generateComment(env: Env, times: readonly number[]): Promise<string | null> {
  const model = env.AI_MODEL?.trim() || DEFAULT_MODEL
  // 打ち切ったときに AI 側の処理も止められるよう signal を渡す
  const controller = new AbortController()
  const output = await withTimeout(
    env.AI.run(
      model,
      {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt(times) },
        ],
        max_tokens: 120,
        temperature: 0.7,
        // gemma-4 は推論を切らないと本文が空になる（notes/ai-model-selection.md）
        chat_template_kwargs: { enable_thinking: false },
      },
      { signal: controller.signal },
    ),
    AI_TIMEOUT_MS,
    controller,
  )
  return extractComment(output)
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function handleComment(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return error('method_not_allowed', 405, { Allow: 'POST' })
  if (!isSameOrigin(request)) return error('forbidden', 403)
  if (!isJsonContentType(request)) return error('unsupported_media_type', 415)

  const times = await readTimes(request)
  if (times === null) return error('bad_request', 400)

  // 止めているときは回数制限を数えず、AI も呼ばない。画面側は 204 を「コメントなし」として扱う
  if (env.AI_ENABLED !== 'true') return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })

  // Cloudflare 経由なら必ず付く。無いものを 1 つの共通キーで数えると、全員の枠を 1 人で使えてしまうので断る
  const ip = request.headers.get('CF-Connecting-IP')?.trim()
  if (!ip) return error('bad_request', 400)
  const clientKey = rateLimitKey(ip)
  const limited =
    (await checkLimit(env.COMMENT_LIMITER, clientKey, 'per-IP')) ?? (await checkBudget(env, clientKey))
  if (limited !== null) return limited

  // AI の呼び出しが失敗しても（502）、使った 1 回分は予算に返さない。
  // 理由: 失敗する前に Workers AI 側で Neurons を使っている場合がある（タイムアウト・途中で切れた応答など）。
  // また返すと、わざと失敗させる呼び出し（例: 3 秒で打ち切られる重い要求）を繰り返して上限を超えて AI を呼べてしまう。
  // 返さないことで、AI を呼んだ回数が必ず上限以下に収まる
  try {
    const comment = env.AI_STUB === 'true' ? STUB_COMMENT : await generateComment(env, times)
    if (comment === null) {
      console.error('comment: AI returned no usable text')
      return error('ai_unavailable', 502)
    }
    return json({ comment }, 200)
  } catch (err) {
    console.error('comment: AI call failed:', errorName(err))
    return error('ai_unavailable', 502)
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === COMMENT_PATH) return handleComment(request, env)
    if (pathname.startsWith('/api/')) return error('not_found', 404)
    return env.ASSETS.fetch(request)
  },
}
