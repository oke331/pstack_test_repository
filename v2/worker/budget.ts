// AI コメントの日次予算の計算。Durable Object（ai-budget.ts）から使う。保存や時刻の取得はしない純粋な関数だけを置く。
// 仕様は 02_SPECIFICATION.md 9章。

/**
 * 1 日（UTC）に AI を呼んでよい回数（全体）の既定値。
 * 3 行のコメント（仕様 9.2）にしてから、gemma-4 の 1 回は実測で平均約 6 Neurons（最大 7.1）。
 * 入力が長さの上限（prompt.ts の MAX_INPUT_CHARS、約 600 トークン）で、出力が上限（AI_MAX_TOKENS = 160）まで伸びても
 * 1 回約 9.8 Neurons なので、900 回なら最悪でも約 8,850 Neurons。Workers AI の無料枠（1 日 10,000 Neurons、UTC 0 時に戻る）に
 * 1 割ほど余裕を残して収まる（tests/prompt.test.ts で確かめる）。1000 回だと最悪で約 9,850 Neurons と余裕がほぼ無い。
 * 以前の 2000 回のままだと、平均でも約 12,000 Neurons になり無料枠を超える。
 */
export const DEFAULT_AI_DAILY_LIMIT = 900

/**
 * 1 つの接続元（IPv4 はアドレス、IPv6 は /64）が 1 日（UTC）に AI を呼んでよい回数の既定値。
 * 1 回遊ぶのは 5 回 1 セットで 1 回だけ呼ぶので、20 セット分。全体の 900 回を使い切るには 45 個の接続元が要る
 * （IPv4 なら約 45 アドレス。IPv6 は /64 単位なので /48 を 1 つ持てば足りる。受け入れる理由は index.ts 冒頭）。
 */
export const DEFAULT_AI_DAILY_LIMIT_PER_CLIENT = 20

/** 接続元のキーの長さの上限。IPv6 の /64 キー（最長 24 文字）より十分長く、保存する行の大きさを抑える */
export const MAX_CLIENT_KEY_LENGTH = 64

/** 今日の使用数 */
export interface DailyUsage {
  /** 全利用者の合計 */
  readonly total: number
  /** この接続元の分 */
  readonly client: number
}

/** 1 日の上限。DailyUsage と同じ区分 */
export type DailyLimits = DailyUsage

/**
 * 0 以上の整数として読む。0 は「AI を呼ばない」という意味で、そのまま 0 を返す。
 * 未設定・空・負・小数・数字以外・大きすぎる値は fallback（既定値）に戻す。
 * AI をすぐ止めたいときの主な手段は停止スイッチ AI_ENABLED（"true" 以外で 204）。0 は予算の側から止めるときに使う
 */
function parseNonNegativeInteger(raw: string | undefined, fallback: number): number {
  const text = raw?.trim() ?? ''
  if (!/^\d+$/.test(text)) return fallback
  const value = Number(text)
  return Number.isSafeInteger(value) ? value : fallback
}

/** AI_DAILY_LIMIT を 0 以上の整数として読む。0 なら AI を呼ばない。未設定・負・小数・数字以外は既定値（900）に戻す */
export function parseDailyLimit(raw: string | undefined): number {
  return parseNonNegativeInteger(raw, DEFAULT_AI_DAILY_LIMIT)
}

/** AI_DAILY_LIMIT_PER_CLIENT を 0 以上の整数として読む。0 なら AI を呼ばない。未設定・負・小数・数字以外は既定値（20）に戻す */
export function parseClientDailyLimit(raw: string | undefined): number {
  return parseNonNegativeInteger(raw, DEFAULT_AI_DAILY_LIMIT_PER_CLIENT)
}

/**
 * 全体順位（/api/score）を 1 日（UTC）に受け付ける回数（全体）の既定値。
 * 1 回の送信で Durable Object が読む行は数行（今日の数と、この接続元の数）なので、5000 回でも
 * アカウントで共有する Durable Object の無料枠には十分収まる。使い切ると UTC 0 時まで順位が出ないだけでゲームは動く
 */
export const DEFAULT_RANKING_DAILY_LIMIT = 5000

/**
 * 1 つの接続元（IPv4 はアドレス、IPv6 は /64）が 1 日（UTC）に送れる回数の既定値。
 * 普通に遊ぶ人には十分（30 セット）で、1 つの接続元が全体の 5000 回を使い切るには 167 個の接続元が要る
 */
export const DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT = 30

/** RANKING_DAILY_LIMIT を 0 以上の整数として読む。0 なら受け付けない。不正な値は既定値（5000）に戻す */
export function parseRankingDailyLimit(raw: string | undefined): number {
  return parseNonNegativeInteger(raw, DEFAULT_RANKING_DAILY_LIMIT)
}

/** RANKING_DAILY_LIMIT_PER_CLIENT を 0 以上の整数として読む。0 なら受け付けない。不正な値は既定値（30）に戻す */
export function parseRankingClientDailyLimit(raw: string | undefined): number {
  return parseNonNegativeInteger(raw, DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT)
}

/** Workers AI の無料枠と同じく UTC で日付を区切る */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10)
}

/**
 * 1 回分を使えるかの判定。使えるなら 'ok'。断るときはどちらの上限かを返す。
 * - 'global': 全体の予算切れ。その UTC の日のうちは誰が来ても断るので、Worker は isolate のメモリに覚えて
 *   Durable Object を呼ばなくなる（worker/index.ts）。両方とも上限のときもこちら
 * - 'client': この接続元の分だけが上限。他の接続元は通るので、Worker は覚えない
 */
export type BudgetResult = 'ok' | 'client' | 'global'

export function judgeUsage(usage: DailyUsage, limits: DailyLimits): BudgetResult {
  if (usage.total >= limits.total) return 'global'
  if (usage.client >= limits.client) return 'client'
  return 'ok'
}

/** RPC で受け取った接続元のキーを確かめる。空・長すぎる・文字列でないものは数えない */
export function isValidClientKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_CLIENT_KEY_LENGTH
}
