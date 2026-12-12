// 全体の予算切れを覚える isolate のメモリ。仕様は 02_SPECIFICATION.md 9章「予算切れの記憶」。
// Worker の入口（index.ts）からテスト用の関数を export しないよう、ここに分けている。

/**
 * 全体の予算を使い切った UTC の日（YYYY-MM-DD）。isolate のメモリにだけ置き、保存はしない。
 * isolate ごとに別々なので、各 isolate が 1 回ずつ Durable Object に聞いて覚える。日付が変わると当たらなくなる
 */
let exhaustedDay: string | null = null

/** day（YYYY-MM-DD）が、覚えている全体の予算切れの日か */
export function isBudgetExhausted(day: string): boolean {
  return exhaustedDay === day
}

/** day（YYYY-MM-DD）を全体の予算切れの日として覚える */
export function markBudgetExhausted(day: string): void {
  exhaustedDay = day
}

/** テスト用。覚えている「全体の予算切れの日」を忘れる */
export function resetBudgetCacheForTesting(): void {
  exhaustedDay = null
}
