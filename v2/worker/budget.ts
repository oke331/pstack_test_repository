// AI コメントの日次予算の計算。Durable Object（ai-budget.ts）から使う。保存や時刻の取得はしない純粋な関数だけを置く。
// 仕様は 02_SPECIFICATION.md 9章。

/**
 * 1 日（UTC）に AI を呼んでよい回数（全体）の既定値。
 * gemma-4 の 1 回は約 1.7 Neurons なので、2000 回で約 3,400 Neurons。Workers AI の無料枠（1 日 10,000 Neurons、
 * UTC 0 時に戻る）に十分収まり、有料プランにしても請求が出ない。
 */
export const DEFAULT_AI_DAILY_LIMIT = 2000

/**
 * 1 つの接続元（IPv4 はアドレス、IPv6 は /64）が 1 日（UTC）に AI を呼んでよい回数の既定値。
 * 1 回遊ぶのは 5 回 1 セットで 1 回だけ呼ぶので、20 セット分。全体の 2000 回を使い切るには 100 個の接続元が要る
 * （IPv4 なら約 100 アドレス。IPv6 は /64 単位なので /48 を 1 つ持てば足りる。受け入れる理由は index.ts 冒頭）。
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

function parsePositiveInteger(raw: string | undefined, fallback: number): number {
  const text = raw?.trim() ?? ''
  if (!/^\d+$/.test(text)) return fallback
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

/** AI_DAILY_LIMIT を正の整数として読む。未設定・0 以下・小数・数字以外は既定値（2000）に戻す */
export function parseDailyLimit(raw: string | undefined): number {
  return parsePositiveInteger(raw, DEFAULT_AI_DAILY_LIMIT)
}

/** AI_DAILY_LIMIT_PER_CLIENT を正の整数として読む。未設定・0 以下・小数・数字以外は既定値（20）に戻す */
export function parseClientDailyLimit(raw: string | undefined): number {
  return parsePositiveInteger(raw, DEFAULT_AI_DAILY_LIMIT_PER_CLIENT)
}

/** Workers AI の無料枠と同じく UTC で日付を区切る */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10)
}

/** 全体と接続元の両方が上限の手前なら、1 回分を使ってよい */
export function canConsume(usage: DailyUsage, limits: DailyLimits): boolean {
  return usage.total < limits.total && usage.client < limits.client
}

/** RPC で受け取った接続元のキーを確かめる。空・長すぎる・文字列でないものは数えない */
export function isValidClientKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= MAX_CLIENT_KEY_LENGTH
}
