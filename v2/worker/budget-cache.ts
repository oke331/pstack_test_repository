// 全体の予算切れを覚える isolate のメモリ。仕様は 02_SPECIFICATION.md 9章「予算切れの記憶」。
// Worker の入口（index.ts）からテスト用の関数を export しないよう、ここに分けている。

/**
 * 全体の予算切れを覚えておく長さ（ミリ秒）。この間は Durable Object を呼ばずに 429 を返す。
 * 日付の区切りは Worker と Durable Object の時計で別々に決まるので、UTC 0 時の前後で時計がずれると
 * 前日の予算切れを翌日分として覚えることがある。短く区切って、間違えても 1 分で Durable Object に聞き直す
 */
export const GLOBAL_EXHAUSTED_TTL_MS = 60_000

/**
 * 全体の予算切れを覚えた UTC の日（YYYY-MM-DD）と時刻（Date.now() のミリ秒）。isolate のメモリにだけ置き、保存はしない。
 * isolate ごとに別々なので、各 isolate が 1 回ずつ Durable Object に聞いて覚える
 */
let exhausted: { readonly day: string; readonly markedAtMs: number } | null = null

/**
 * 覚えている全体の予算切れが、今（day と nowMs）も有効か。
 * 日付が違う、覚えてから GLOBAL_EXHAUSTED_TTL_MS 以上たった、時計が覚えた時刻より前に戻った、のどれかなら無効
 */
export function isBudgetExhausted(day: string, nowMs: number): boolean {
  if (exhausted === null || exhausted.day !== day) return false
  const elapsedMs = nowMs - exhausted.markedAtMs
  return elapsedMs >= 0 && elapsedMs < GLOBAL_EXHAUSTED_TTL_MS
}

/** day（YYYY-MM-DD）の全体の予算切れを、nowMs（Date.now() のミリ秒）の時点で覚える */
export function markBudgetExhausted(day: string, nowMs: number): void {
  exhausted = { day, markedAtMs: nowMs }
}

/** テスト用。覚えている全体の予算切れを忘れる */
export function resetBudgetCacheForTesting(): void {
  exhausted = null
}
