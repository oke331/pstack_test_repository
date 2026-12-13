// 位置ごとの数を持ち、「先頭から end の手前までの合計」を O(log n) で返す木（Fenwick tree / Binary Indexed Tree）。
// 全体順位（worker/leaderboard.ts）で、平均ごとのセット数から「自分より速いセットの数」を毎回数え直さずに出すために使う。
// 保存はしない（Durable Object のメモリだけ）。正本は SQLite の表 score_counts。

export class FenwickTree {
  readonly #tree: number[]
  #total = 0

  /** size: 位置の数（0〜size-1） */
  constructor(readonly size: number) {
    this.#tree = Array<number>(size + 1).fill(0)
  }

  /** 全位置の合計 */
  get total(): number {
    return this.#total
  }

  /** 位置 index（0〜size-1）に delta を足す */
  add(index: number, delta: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.size) throw new RangeError('index out of range')
    for (let i = index + 1; i <= this.size; i += i & -i) this.#tree[i]! += delta
    this.#total += delta
  }

  /** 位置 0〜end-1 の合計（end は 0〜size） */
  prefixSum(end: number): number {
    if (!Number.isInteger(end) || end < 0 || end > this.size) throw new RangeError('end out of range')
    let sum = 0
    for (let i = end; i > 0; i -= i & -i) sum += this.#tree[i]!
    return sum
  }
}
