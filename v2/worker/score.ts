// POST /api/score: 終わったセットを全体の集計に 1 つ足し、その順位と全セット数を返す。仕様は 02_SPECIFICATION.md 12章。
// 名前・時刻は保存しない。接続元 IP から作るキー（IPv4 はアドレス、IPv6 は /64）は、回数制限と 1 日の上限に使い、
// Durable Object がその日の送信回数と一緒に持つ（いつ消えるかは worker/leaderboard.ts の冒頭）。
//
// 検査の順番は /api/comment と同じ考え方（安いもの・数えないものが先）:
//   メソッド（405）→ Origin（403）→ Content-Type（415）→ 本文の大きさ・JSON・形と範囲（400）→ 停止スイッチ（204）
//   → 接続元 IP（CF-Connecting-IP、無ければ 400）→ IP ごとの回数制限（429、確認の失敗は 502）
//   → 1 日の上限（"0" なら・全体かこの接続元の上限切れを覚えている間は Durable Object を呼ばずに 429）
//   → Durable Object（上限の確認と記録を 1 つのトランザクションで。上限なら 429、失敗は 502）
// 停止スイッチを回数制限より前に置くのは、止めている間に枠を消費させないため。
//
// 1 日の上限は全体（RANKING_DAILY_LIMIT、既定 5000）と接続元ごと（RANKING_DAILY_LIMIT_PER_CLIENT、既定 30）。
// ratelimits は拠点ごとに数えるので全体の上限にならない。Durable Object の無料枠はアカウントで共有していて、
// 使い切ると AI コメントの日次予算（AiBudget）も止まるため、受け付ける回数そのものに天井を付ける。
// 上限切れは isolate のメモリに覚え、その間は Durable Object を呼ばずに 429 を返す
// （worker/budget-cache.ts。AI コメントの記憶とは別）。全体（'global'）は rankingBudgetCache に 60 秒、
// 接続元ごと（'client'）は rankingClientCache に接続元のキーで 10 分覚える（最大 1,000 件、古いものから捨てる）。
// 断られた接続元が送り続けても、Durable Object の要求（AI コメントと共有の無料枠）を使わせないため。
//
// 平均は送られた値を使わず、times から Worker が計算する（画面と同じ summarize の四捨五入）。
// 各回は MIN_PLAUSIBLE_MS〜MAX_PLAUSIBLE_MS の整数に限る（src/ranking.ts。人の反応の限界の外の値で集計を汚さない）。
//
// 悪用について: 誰でも範囲内のもっともらしい記録を作って送れる（本物のプレイかは確かめられない）。
// 回数制限（接続元ごとに 60 秒 5 回）と 1 日の上限（接続元ごと 30 回、全体 5000 回）で送れる量に天井を付けるだけで、
// 偽の記録を完全には防げない。汚れた順位を作り直す手順は 03_STRUCTURE.md 6.1.3。
// 全体順位は「今どのあたりか」の目安で、競争の記録ではないので、これを受け入れる。

import { summarize } from '../src/logic'
import { isPlausibleSet, isRankResult } from '../src/ranking'
import { parseRankingClientDailyLimit, parseRankingDailyLimit, utcDay } from './budget'
import { rankingBudgetCache, rankingClientCache } from './budget-cache'
import type { SubmitResult } from './leaderboard'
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

export const SCORE_PATH = '/api/score'
/** 全体順位を数える Durable Object の名前。常に同じ 1 インスタンスを使う */
export const LEADERBOARD_NAME = 'global'

/** Leaderboard（worker/leaderboard.ts）のスタブのうち、この Worker が使う部分。RPC なので戻り値は必ず Promise */
export interface LeaderboardStub {
  /** clientKey は rateLimitKey() の値。1 日の上限を確かめて 1 セット分を足す（worker/leaderboard.ts） */
  submit(scoreMs: number, clientKey: string): Promise<SubmitResult>
}

/** Leaderboard の Durable Object 名前空間のうち、使う部分 */
interface LeaderboardNamespace {
  idFromName(name: string): unknown
  get(id: unknown): LeaderboardStub
}

export interface ScoreEnv {
  /** 接続元ごとの回数制限（IPv4 はアドレス、IPv6 は /64 単位）。AI コメントの COMMENT_LIMITER とは別に数える */
  SCORE_LIMITER: RateLimiter
  /** 全体順位。名前 LEADERBOARD_NAME の 1 インスタンスで全セットを数える */
  LEADERBOARD: LeaderboardNamespace
  /** 停止スイッチ。"true" のときだけ数える。それ以外（未設定を含む）は 204 を返して何もしない */
  RANKING_ENABLED?: string
  /** 1 日（UTC）に受け付ける回数（全体）。数えるのは Durable Object。"0" のときだけ Worker でも読み、Durable Object を呼ばずに断る */
  RANKING_DAILY_LIMIT?: string
  /** 1 つの接続元が 1 日（UTC）に送れる回数。数えるのは Durable Object。"0" のときは Worker が Durable Object を呼ばずに断る */
  RANKING_DAILY_LIMIT_PER_CLIENT?: string
}

/** Durable Object の返事が SubmitResult の形か（RPC の相手は信用しすぎない） */
function isSubmitResult(value: unknown): value is SubmitResult {
  if (typeof value !== 'object' || value === null) return false
  const { ok, reason } = value as { ok?: unknown; reason?: unknown }
  if (ok === true) return isRankResult(value)
  return ok === false && (reason === 'global' || reason === 'client')
}

/** 本文から times を取り出す。ちょうど 1 セット分で、各回が受け付ける範囲の整数でなければ null */
export function parseScoreTimes(body: unknown): readonly number[] | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const times = (body as { times?: unknown }).times
  return Array.isArray(times) && isPlausibleSet(times) ? times : null
}

/**
 * Durable Object に 1 セット分を足して順位を受け取る。
 * 上限のどちらかが "0" なら、また全体かこの接続元の上限切れを覚えている間は、Durable Object を呼ばずに 429。
 * Durable Object が上限で断ったら 429（全体か接続元かを分けて覚える）。失敗・想定外の返事なら 502（覚えない）
 */
async function submitToLeaderboard(env: ScoreEnv, scoreMs: number, clientKey: string): Promise<Response> {
  if (parseRankingDailyLimit(env.RANKING_DAILY_LIMIT) === 0 || parseRankingClientDailyLimit(env.RANKING_DAILY_LIMIT_PER_CLIENT) === 0) {
    return error('rate_limited', 429)
  }
  const nowMs = Date.now()
  const today = utcDay(new Date(nowMs))
  if (rankingBudgetCache.isExhausted(today, nowMs) || rankingClientCache.isExhausted(today, clientKey, nowMs)) {
    return error('rate_limited', 429)
  }
  try {
    const leaderboard = env.LEADERBOARD
    const result: unknown = await leaderboard.get(leaderboard.idFromName(LEADERBOARD_NAME)).submit(scoreMs, clientKey)
    if (!isSubmitResult(result)) {
      console.error('score: leaderboard returned an unexpected value')
      return error('ranking_unavailable', 502)
    }
    if (!result.ok) {
      // 時刻は返事が届いた後で取り直す（await の間に別のリクエストが先に覚えることがあり、前の時刻で覚えると順番が前後する）
      const answeredAtMs = Date.now()
      const answeredDay = utcDay(new Date(answeredAtMs))
      // 待つ間に UTC の日付が変わったら覚えない（前の日の断りを新しい日の上限切れとして覚えてしまうため）
      if (answeredDay !== today) return error('rate_limited', 429)
      if (result.reason === 'global') rankingBudgetCache.mark(answeredDay, answeredAtMs)
      else rankingClientCache.mark(answeredDay, clientKey, answeredAtMs)
      return error('rate_limited', 429)
    }
    return json({ rank: result.rank, total: result.total }, 200)
  } catch (err) {
    console.error('score: leaderboard failed:', errorName(err))
    return error('ranking_unavailable', 502)
  }
}

export async function handleScore(request: Request, env: ScoreEnv): Promise<Response> {
  const rejected = checkRequestHeaders(request)
  if (rejected !== null) return rejected

  const times = parseScoreTimes(await readJsonBody(request))
  if (times === null) return error('bad_request', 400)

  // 止めているときは回数制限を数えず、Durable Object も呼ばない。画面側は 204 を「順位なし」として扱う
  if (env.RANKING_ENABLED !== 'true') return noContent()

  const clientKey = clientKeyOf(request)
  if (clientKey === null) return error('bad_request', 400)
  const limited = await checkLimit(env.SCORE_LIMITER, clientKey, 'score', 'ranking_unavailable')
  if (limited !== null) return limited

  return submitToLeaderboard(env, summarize(times).average, clientKey)
}
