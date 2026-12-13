// 担当: SHINODA（AI コメント・全体順位）。指示書は tasks/SHINODA.md、仕様は 02_SPECIFICATION.md 9章・12章。
// POST /api/comment（AI コメント）と POST /api/score（全体順位、worker/score.ts）をここで振り分け、それ以外は静的アセットへ渡す。
// 失敗の詳細は利用者に返さない（ログにだけ残す）。検査の部品は worker/request.ts で 2 つの API が共有する。
//
// /api/comment では、課金される AI 呼び出しを守るため、次の順で確かめる（安いもの・回数を数えないものが先）:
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
import {
  checkLimit,
  checkRequestHeaders,
  clientKeyOf,
  error,
  errorName,
  json,
  noContent,
  type RateLimiter,
  readJsonBody,
} from './request'
import { handleScore, SCORE_PATH, type ScoreEnv } from './score'

// wrangler が Durable Object のクラスを見つけられるよう、入口から export する（wrangler.jsonc の durable_objects）
export { AiBudget } from './ai-budget'
export { Leaderboard } from './leaderboard'
// テスト・他のモジュールが今までどおり入口から読めるよう、移した定数と関数を出し直す
export { MAX_BODY_BYTES, rateLimitKey } from './request'

export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'
export const MAX_TIME_MS = 10_000
export const AI_TIMEOUT_MS = 3_000
export const MAX_COMMENT_LENGTH = 80
/** AI_STUB="true"（開発用）のときに返す文。本物の AI は呼ばない */
export const STUB_COMMENT = '開発用のスタブです。本物の AI は呼んでいません。'

const COMMENT_PATH = '/api/comment'
/** 日次の予算を数える Durable Object の名前。常に同じ 1 インスタンスを使う */
export const AI_BUDGET_NAME = 'global'

const SYSTEM_PROMPT =
  'あなたは反応速度ゲームの結果に、ひとことコメントを返すアシスタントです。日本語で1〜2文、80文字以内で、前向きに励ますコメントだけを返してください。前置き・記号・絵文字・英語は使わないでください。'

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

/** wrangler.jsonc のバインディングと var。/api/score の分（SCORE_LIMITER・LEADERBOARD・RANKING_ENABLED）は ScoreEnv */
export interface Env extends ScoreEnv {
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

/** 本文から times を取り出す。仕様どおりでなければ null。 */
export function parseTimes(body: unknown): number[] | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const times = (body as { times?: unknown }).times
  if (!Array.isArray(times) || times.length !== ROUNDS_PER_SET) return null
  const valid = times.every((t) => Number.isInteger(t) && t >= 0 && t <= MAX_TIME_MS)
  return valid ? (times as number[]) : null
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

async function handleComment(request: Request, env: Env): Promise<Response> {
  const rejected = checkRequestHeaders(request)
  if (rejected !== null) return rejected

  const times = parseTimes(await readJsonBody(request))
  if (times === null) return error('bad_request', 400)

  // 止めているときは回数制限を数えず、AI も呼ばない。画面側は 204 を「コメントなし」として扱う
  if (env.AI_ENABLED !== 'true') return noContent()

  // Cloudflare 経由なら必ず付く。無いものを 1 つの共通キーで数えると、全員の枠を 1 人で使えてしまうので断る
  const clientKey = clientKeyOf(request)
  if (clientKey === null) return error('bad_request', 400)
  const limited =
    (await checkLimit(env.COMMENT_LIMITER, clientKey, 'comment', 'ai_unavailable')) ??
    (await checkBudget(env, clientKey))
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
    if (pathname === SCORE_PATH) return handleScore(request, env)
    if (pathname.startsWith('/api/')) return error('not_found', 404)
    return env.ASSETS.fetch(request)
  },
}
