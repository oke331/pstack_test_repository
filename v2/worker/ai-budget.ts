// AI コメントの日次予算を数える Durable Object。仕様は 02_SPECIFICATION.md 9章。
// Worker は idFromName("global") で常に同じ 1 インスタンスを呼ぶ。1 インスタンスは世界で 1 か所でしか動かず、
// 呼び出しを 1 つずつ処理するので、拠点ごとに数える ratelimits バインディングと違って合計を正確に数えられる。

import { DurableObject } from 'cloudflare:workers'
import { type BudgetState, consumeBudget, parseDailyLimit, utcDay } from './budget'

/** 今日の数を保存するキー。1 日分だけを持ち、日付が変わったら上書きする */
export const BUDGET_STORAGE_KEY = 'daily'

export interface AiBudgetEnv {
  /** 1 日（UTC）に AI を呼んでよい回数。正の整数でなければ既定値 2000 */
  AI_DAILY_LIMIT?: string
}

function isBudgetState(value: unknown): value is BudgetState {
  if (typeof value !== 'object' || value === null) return false
  const { day, count } = value as { day?: unknown; count?: unknown }
  return typeof day === 'string' && Number.isSafeInteger(count) && (count as number) >= 0
}

export class AiBudget extends DurableObject<AiBudgetEnv> {
  /**
   * 今日の枠から 1 回分を使う。使えたら true、今日の上限に達していたら false。
   * 同期 KV だけで読み書きするので、途中に他の呼び出しが割り込まない。
   */
  async tryConsume(): Promise<boolean> {
    const kv = this.ctx.storage.kv
    const stored = kv.get(BUDGET_STORAGE_KEY)
    const { allowed, next } = consumeBudget(
      isBudgetState(stored) ? stored : undefined,
      utcDay(new Date()),
      parseDailyLimit(this.env.AI_DAILY_LIMIT),
    )
    if (allowed) kv.put(BUDGET_STORAGE_KEY, next)
    return allowed
  }
}
