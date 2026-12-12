export const STORAGE_KEY = 'reaction-game:best'

export interface Best {
  readonly bestAverage: number | null
  readonly bestSingle: number | null
}

/** logic.ts の `Summary` と同じ形。storage は logic に依存しないため、ここで書く。 */
interface SetSummary {
  readonly average: number
  readonly fastest: number
}

const EMPTY_BEST: Best = Object.freeze({ bestAverage: null, bestSingle: null })

/**
 * 保存済みのベスト記録を返す。
 * 保存なし・壊れた値・localStorage が使えない場合も例外を投げず、該当項目を null で返す。
 * @param storage 省略時は window.localStorage（テストで差し替える）
 */
export function loadBest(storage?: Pick<Storage, 'getItem'>): Best {
  try {
    const raw = (storage ?? window.localStorage).getItem(STORAGE_KEY)
    const saved: unknown = raw === null ? null : JSON.parse(raw)
    if (typeof saved !== 'object' || saved === null) return EMPTY_BEST
    const { bestAverage, bestSingle } = saved as Record<keyof Best, unknown>
    return { bestAverage: parseScore(bestAverage), bestSingle: parseScore(bestSingle) }
  } catch {
    return EMPTY_BEST
  }
}

/** 今までのベストと今回の集計を比べ、項目ごとに小さいほうを採った新しい Best を返す（純粋関数）。 */
export function updateBest(best: Best, summary: SetSummary): Best {
  return {
    bestAverage: pickBest(best.bestAverage, summary.average),
    bestSingle: pickBest(best.bestSingle, summary.fastest),
  }
}

/**
 * ベスト記録を保存する。失敗しても例外を投げない。
 * @param storage 省略時は window.localStorage（テストで差し替える）
 * @returns 保存できたら true
 */
export function saveBest(best: Best, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    const { bestAverage, bestSingle } = best
    ;(storage ?? window.localStorage).setItem(STORAGE_KEY, JSON.stringify({ bestAverage, bestSingle }))
    return true
  } catch {
    return false
  }
}

function parseScore(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function pickBest(saved: number | null, current: number): number {
  return saved === null ? current : Math.min(saved, current)
}
