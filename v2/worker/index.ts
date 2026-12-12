// 担当: SHINODA（AI コメント）。指示書は tasks/SHINODA.md、仕様は 02_SPECIFICATION.md 9章。
// POST /api/comment だけをここで処理し、それ以外は静的アセットへ渡す。
// 失敗の詳細は利用者に返さない（ログにだけ残す）。

import { ROUNDS_PER_SET, summarize } from '../src/logic'

export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
export const MAX_TIME_MS = 10_000
export const AI_TIMEOUT_MS = 3_000
export const MAX_COMMENT_LENGTH = 80
/** 正しい本文は 100 バイト程度。これを超えるものは読まずに断る。 */
export const MAX_BODY_BYTES = 1_024

const COMMENT_PATH = '/api/comment'

const SYSTEM_PROMPT =
  'あなたは反応速度ゲームの結果に、ひとことコメントを返すアシスタントです。日本語で1〜2文、80文字以内で、前向きに励ますコメントだけを返してください。前置き・記号・絵文字・英語は使わないでください。'

/** wrangler.jsonc のバインディング。テストで差し替えやすいよう、使う部分だけを型にしている。 */
export interface Env {
  AI: { run(model: string, input: Record<string, unknown>): Promise<unknown> }
  COMMENT_LIMITER: { limit(options: { key: string }): Promise<{ success: boolean }> }
  ASSETS: { fetch(request: Request): Promise<Response> }
  AI_MODEL?: string
  /** 停止スイッチ。"true" のときだけ AI を呼ぶ。それ以外（未設定を含む）は 204 を返して何もしない */
  AI_ENABLED?: string
}

type ErrorCode = 'bad_request' | 'rate_limited' | 'ai_unavailable' | 'method_not_allowed' | 'not_found'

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

async function readTimes(request: Request): Promise<number[] | null> {
  const declared = Number(request.headers.get('Content-Length') ?? 0)
  if (declared > MAX_BODY_BYTES) return null
  const text = await request.text()
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return null
  try {
    return parseTimes(JSON.parse(text))
  } catch {
    return null
  }
}

function userPrompt(times: readonly number[]): string {
  const { average, fastest } = summarize(times)
  return `5回の記録: ${times.join(', ')} ms。平均 ${average} ms、最速 ${fastest} ms。`
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`AI timed out after ${ms}ms`)), ms)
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
  const output = await withTimeout(
    env.AI.run(model, {
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userPrompt(times) },
      ],
      max_tokens: 120,
      temperature: 0.7,
      // gemma-4 は推論を切らないと本文が空になる（notes/ai-model-selection.md）
      chat_template_kwargs: { enable_thinking: false },
    }),
    AI_TIMEOUT_MS,
  )
  return extractComment(output)
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

async function handleComment(request: Request, env: Env): Promise<Response> {
  // 止めているときは本文も読まず、回数制限も数えない。画面側は 204 を「コメントなし」として扱う
  if (env.AI_ENABLED !== 'true') return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
  if (request.method !== 'POST') return error('method_not_allowed', 405, { Allow: 'POST' })

  const times = await readTimes(request)
  if (times === null) return error('bad_request', 400)

  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  try {
    const { success } = await env.COMMENT_LIMITER.limit({ key: ip })
    if (!success) return error('rate_limited', 429)
  } catch (err) {
    console.error('comment: rate limiter failed:', errorName(err))
    return error('ai_unavailable', 502)
  }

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
