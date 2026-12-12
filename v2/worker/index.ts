// 担当: SHINODA（AI コメント）。指示書は tasks/SHINODA.md、仕様は 02_SPECIFICATION.md 9章。
// POST /api/comment だけをここで処理し、それ以外は静的アセットへ渡す。
// 失敗の詳細は利用者に返さない（ログにだけ残す）。
//
// 課金される AI 呼び出しを守るため、次の順で確かめる（安いもの・回数を数えないものが先）:
//   メソッド → Origin → Content-Type → 本文の大きさ・読み込み → JSON の検査 → 停止スイッチ
//   → IP ごとの回数制限 → 日次の予算（Durable Object）→ AI
// 停止スイッチを回数制限より前に置くのは、止めている間に枠を消費させないため。
//
// 日次の予算は全利用者で 1 つを共有する。少数の IP から送るだけで使い切れる（IP ごとの制限 × 接続元の数）ので、
// 他の利用者がその日のコメントを受け取れなくなることは防げない。それでもよいとしている理由:
// 使い切られても困るのは AI コメントが出ないことだけで、ゲーム本体は変わらず動く（AC-9）。
// 一方で課金・無料枠の超過は、この予算で確実に止まる。

import { ROUNDS_PER_SET, summarize } from '../src/logic'

// wrangler が Durable Object のクラスを見つけられるよう、入口から export する（wrangler.jsonc の durable_objects）
export { AiBudget } from './ai-budget'

export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
export const MAX_TIME_MS = 10_000
export const AI_TIMEOUT_MS = 3_000
export const MAX_COMMENT_LENGTH = 80
/** 正しい本文は 100 バイト程度。これを超えるものは読まずに断る。 */
export const MAX_BODY_BYTES = 1_024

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

/** AiBudget（worker/ai-budget.ts）のスタブ。RPC なので戻り値は必ず Promise */
export interface AiBudgetStub {
  tryConsume(): Promise<boolean>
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
  /** AI を呼ぶ回数の日次予算（UTC で区切る）。名前 AI_BUDGET_NAME の 1 インスタンスで全体を数える */
  AI_BUDGET: AiBudgetNamespace
  ASSETS: { fetch(request: Request): Promise<Response> }
  AI_MODEL?: string
  /** 停止スイッチ。"true" のときだけ AI を呼ぶ。それ以外（未設定を含む）は 204 を返して何もしない */
  AI_ENABLED?: string
  /** 1 日（UTC）に AI を呼んでよい回数。Durable Object 側で読む（worker/budget.ts の parseDailyLimit） */
  AI_DAILY_LIMIT?: string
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

/** IPv6 を 8 個の 16 ビット区切りに展開する。形が崩れていれば null */
function expandIpv6(address: string): string[] | null {
  const halves = address.split('::')
  if (halves.length > 2) return null
  const toGroups = (part: string | undefined): string[] => (part ? part.split(':') : [])
  const head = toGroups(halves[0])
  const tail = toGroups(halves[1])
  // 末尾が IPv4 表記（::ffff:192.0.2.1 など）なら 2 区切り分として数える
  const last = tail.at(-1) ?? head.at(-1) ?? ''
  const ipv4Groups = last.includes('.') ? 1 : 0
  const written = head.length + tail.length + ipv4Groups
  if (halves.length === 1 ? written !== IPV6_GROUPS : written >= IPV6_GROUPS) return null
  const groups = [...head, ...Array<string>(IPV6_GROUPS - written).fill('0'), ...tail]
  const hexGroups = groups.slice(0, IPV6_PREFIX_GROUPS)
  return hexGroups.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? groups : null
}

/**
 * 回数制限のキー。IPv4 はアドレスそのもの、IPv6 は /64 の接頭辞。
 * IPv6 では 1 契約に /64 以上が割り当てられることが多く、その中でアドレスを替えれば制限をすり抜けられるため。
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(':')) return ip
  const groups = expandIpv6(ip.split('%')[0]!)
  if (groups === null) return ip
  const prefix = groups.slice(0, IPV6_PREFIX_GROUPS).map((g) => parseInt(g, 16).toString(16))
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

/** 日次の予算から 1 回分を使う。通せるなら null、断るなら応答を返す。失敗したら AI を呼ばずに 502 */
async function checkBudget(budget: AiBudgetNamespace): Promise<Response | null> {
  try {
    const allowed = await budget.get(budget.idFromName(AI_BUDGET_NAME)).tryConsume()
    return allowed ? null : error('rate_limited', 429)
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

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  const limited =
    (await checkLimit(env.COMMENT_LIMITER, rateLimitKey(ip), 'per-IP')) ??
    (await checkBudget(env.AI_BUDGET))
  if (limited !== null) return limited

  try {
    const comment = await generateComment(env, times)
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
