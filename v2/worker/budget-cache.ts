// 全体の上限切れを覚える isolate のメモリ。仕様は 02_SPECIFICATION.md 9章「予算切れの記憶」・12章。
// AI コメントの日次予算と、全体順位の 1 日の上限で、別々に覚える（片方が切れても、もう片方は止めない）。
// Worker の入口（index.ts）からテスト用の関数を export しないよう、ここに分けている。

/**
 * 全体の上限切れを覚えておく長さ（ミリ秒）。この間は Durable Object を呼ばずに 429 を返す。
 * 日付の区切りは Worker と Durable Object の時計で別々に決まるので、UTC 0 時の前後で時計がずれると
 * 前日の上限切れを翌日分として覚えることがある。短く区切って、間違えても 1 分で Durable Object に聞き直す
 */
export const GLOBAL_EXHAUSTED_TTL_MS = 60_000

/** 全体の上限切れの記憶。isolate ごとに別々で、保存はしない */
export interface ExhaustionCache {
  /** 覚えている上限切れが、今（day と nowMs）も有効か。日付が違う・TTL を過ぎた・時計が戻ったなら無効 */
  isExhausted(day: string, nowMs: number): boolean
  /** day（YYYY-MM-DD）の上限切れを、nowMs（Date.now() のミリ秒）の時点で覚える */
  mark(day: string, nowMs: number): void
  /** テスト用。覚えている上限切れを忘れる */
  reset(): void
}

/** 上限切れを覚える入れ物を 1 つ作る。覚えるのは UTC の日（YYYY-MM-DD）と時刻だけ */
export function createExhaustionCache(ttlMs: number = GLOBAL_EXHAUSTED_TTL_MS): ExhaustionCache {
  let exhausted: { readonly day: string; readonly markedAtMs: number } | null = null
  return {
    isExhausted(day, nowMs) {
      if (exhausted === null || exhausted.day !== day) return false
      const elapsedMs = nowMs - exhausted.markedAtMs
      return elapsedMs >= 0 && elapsedMs < ttlMs
    },
    mark(day, nowMs) {
      exhausted = { day, markedAtMs: nowMs }
    },
    reset() {
      exhausted = null
    },
  }
}

/** AI コメントの日次予算（AiBudget の 'global'）の記憶 */
const aiBudgetCache = createExhaustionCache()

/** 全体順位の 1 日の上限（Leaderboard の 'global'）の記憶。worker/score.ts が使う */
export const rankingBudgetCache = createExhaustionCache()

/** AI コメントの予算切れを覚えているか（今までどおりの関数。worker/index.ts が使う） */
export function isBudgetExhausted(day: string, nowMs: number): boolean {
  return aiBudgetCache.isExhausted(day, nowMs)
}

/** AI コメントの予算切れを覚える */
export function markBudgetExhausted(day: string, nowMs: number): void {
  aiBudgetCache.mark(day, nowMs)
}

/** テスト用。AI コメントの予算切れを忘れる */
export function resetBudgetCacheForTesting(): void {
  aiBudgetCache.reset()
}
