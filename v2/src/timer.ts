// 待機時間の決定と、合図（色が変わる瞬間）の時刻取得。
// v1 の timer.js（feat/timer, d43eff0）の約束を TypeScript に移したもの。
// 関数名・引数・戻り値の形は 4 人の約束。変えるときは全員に相談する。

export const MIN_DELAY_MS = 1000
export const MAX_DELAY_MS = 4000

/**
 * 待機時間をランダムに決める。
 * @param random 0 以上 1 未満を返す関数。省略時は Math.random（テストで差し替える）
 * @returns MIN_DELAY_MS 以上 MAX_DELAY_MS 未満のミリ秒
 */
export function randomDelay(random: () => number = Math.random): number {
  return MIN_DELAY_MS + random() * (MAX_DELAY_MS - MIN_DELAY_MS)
}

/**
 * randomDelay(random) ミリ秒待ち、その次のフレームで onGo(at) を 1 回だけ呼ぶ。
 * at は requestAnimationFrame のコールバック引数（performance.now と同じ時間軸のミリ秒）。
 * @param random randomDelay に渡す乱数。省略時は Math.random（テストで差し替える）
 * @returns 取り消し関数。待機中のタイマーとフレームの両方を止める。何回呼んでも安全。
 */
export function scheduleGo(onGo: (at: number) => void, random: () => number = Math.random): () => void {
  let cancelled = false
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let frameId: number | null = null

  const cancel = (): void => {
    cancelled = true
    if (timeoutId !== null) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
    if (frameId !== null) {
      cancelAnimationFrame(frameId)
      frameId = null
    }
  }

  timeoutId = setTimeout(() => {
    timeoutId = null
    frameId = requestAnimationFrame((at) => {
      frameId = null
      // cancelAnimationFrame が間に合わなかった場合の保険
      if (!cancelled) onGo(at)
    })
  }, randomDelay(random))

  return cancel
}
