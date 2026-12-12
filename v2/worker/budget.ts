// AI コメントの日次予算の計算。Durable Object（ai-budget.ts）から使う。保存や時刻の取得はしない純粋な関数だけを置く。
// 仕様は 02_SPECIFICATION.md 9章。

/**
 * 1 日（UTC）に AI を呼んでよい回数の既定値。
 * gemma-4 の 1 回は約 1.7 Neurons なので、2000 回で約 3,400 Neurons。Workers AI の無料枠（1 日 10,000 Neurons、
 * UTC 0 時に戻る）に十分収まり、有料プランにしても請求が出ない。
 */
export const DEFAULT_AI_DAILY_LIMIT = 2000

/** 1 日分の数。前日分は残さず、日付が変わったら上書きする */
export interface BudgetState {
  /** UTC の日付（YYYY-MM-DD） */
  readonly day: string
  /** その日に通した回数 */
  readonly count: number
}

export interface BudgetDecision {
  readonly allowed: boolean
  /** 保存し直す値。断ったときは元と同じ */
  readonly next: BudgetState
}

/** AI_DAILY_LIMIT を正の整数として読む。未設定・0 以下・小数・数字以外は既定値に戻す */
export function parseDailyLimit(raw: string | undefined): number {
  const text = raw?.trim() ?? ''
  if (!/^\d+$/.test(text)) return DEFAULT_AI_DAILY_LIMIT
  const value = Number(text)
  return Number.isSafeInteger(value) && value > 0 ? value : DEFAULT_AI_DAILY_LIMIT
}

/** Workers AI の無料枠と同じく UTC で日付を区切る */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10)
}

/** 1 回分を消費できるか決める。今日の数が limit に達していれば断る */
export function consumeBudget(state: BudgetState | undefined, today: string, limit: number): BudgetDecision {
  const count = state?.day === today ? state.count : 0
  if (count >= limit) return { allowed: false, next: { day: today, count } }
  return { allowed: true, next: { day: today, count: count + 1 } }
}
