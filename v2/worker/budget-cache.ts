// 上限切れを覚える isolate のメモリ。仕様は 02_SPECIFICATION.md 9章「予算切れの記憶」・12章。
// AI コメントの日次予算と、全体順位の 1 日の上限で、別々に覚える（片方が切れても、もう片方は止めない）。
// 全体順位は、全体の上限切れに加えて、接続元ごとの上限切れも覚える（createClientExhaustionCache）。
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

/**
 * 接続元ごとの上限切れを覚えておく長さ（ミリ秒）。接続元ごとの上限は 1 日（UTC）単位で、断られた接続元は
 * その日のうちは断られ続けるので、全体の上限切れ（60 秒）より長く覚える。短いと、断られた多くの接続元が
 * 送り続けるだけで Durable Object の要求（AI コメントと共有の無料枠）を使い切れる（02_SPECIFICATION.md 12章）
 */
export const CLIENT_EXHAUSTED_TTL_MS = 10 * 60_000

/** 接続元ごとの上限切れを覚える件数の上限。超えたら古いものから捨てる（isolate のメモリを増やし続けない） */
export const CLIENT_EXHAUSTED_MAX_ENTRIES = 1000

/** 接続元ごとの上限切れの記憶。isolate ごとに別々で、保存はしない */
export interface ClientExhaustionCache {
  /** key（接続元のキー）の上限切れを覚えていて、今（day と nowMs）も有効か */
  isExhausted(day: string, key: string, nowMs: number): boolean
  /** day（YYYY-MM-DD）に key が上限で断られたことを、nowMs の時点で覚える */
  mark(day: string, key: string, nowMs: number): void
  /** 覚えている件数（テスト用） */
  size(): number
  /** テスト用。覚えている上限切れを全部忘れる */
  reset(): void
}

/**
 * 接続元ごとの上限切れを覚える入れ物を 1 つ作る。覚えるのは 1 つの UTC の日と、キーごとの時刻だけ。
 * 日付が変わったら全部忘れる。TTL を過ぎた記憶は使わずに消す。
 * 時計が戻ったかは見ない。重なったリクエストは前後した時刻で mark するので、それを「戻った」と読むと
 * 全部を消してしまう。上限は 1 日単位なので、同じ日のうちなら長めに覚えても断る答えは変わらない
 * （呼び出し側は、返事を待つ間に日付が変わったら覚えない。score.ts を参照）。
 * maxEntries を超えたら、いちばん古く覚えたものから捨てる（捨てた接続元は Durable Object に聞き直すだけ）
 */
export function createClientExhaustionCache(
  maxEntries: number = CLIENT_EXHAUSTED_MAX_ENTRIES,
  ttlMs: number = CLIENT_EXHAUSTED_TTL_MS,
): ClientExhaustionCache {
  if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new RangeError('maxEntries must be a positive integer')
  // Map は覚えた順に並ぶ。覚え直すときは消してから入れ直し、いちばん後ろに回す
  const markedAtMs = new Map<string, number>()
  let currentDay: string | null = null

  /** 日付が変わったら全部忘れる */
  function forgetIfOtherDay(day: string): void {
    if (currentDay === day) return
    markedAtMs.clear()
    currentDay = day
  }

  return {
    isExhausted(day, key, nowMs) {
      forgetIfOtherDay(day)
      const marked = markedAtMs.get(key)
      if (marked === undefined) return false
      if (nowMs - marked < ttlMs) return true
      markedAtMs.delete(key)
      return false
    },
    mark(day, key, nowMs) {
      forgetIfOtherDay(day)
      markedAtMs.delete(key)
      if (markedAtMs.size >= maxEntries) {
        const oldest = markedAtMs.keys().next().value
        if (oldest !== undefined) markedAtMs.delete(oldest)
      }
      markedAtMs.set(key, nowMs)
    },
    size() {
      return markedAtMs.size
    },
    reset() {
      markedAtMs.clear()
      currentDay = null
    },
  }
}

/** AI コメントの日次予算（AiBudget の 'global'）の記憶 */
const aiBudgetCache = createExhaustionCache()

/** 全体順位の 1 日の上限（Leaderboard の 'global'）の記憶。worker/score.ts が使う */
export const rankingBudgetCache = createExhaustionCache()

/** 全体順位の接続元ごとの 1 日の上限（Leaderboard の 'client'）の記憶。worker/score.ts が使う */
export const rankingClientCache = createClientExhaustionCache()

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
