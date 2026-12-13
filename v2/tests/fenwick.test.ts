import { describe, expect, it } from 'vitest'
import { FenwickTree } from '../worker/fenwick'

/** 素直に数えた答え（比べる相手） */
const naivePrefix = (counts: readonly number[], end: number): number =>
  counts.slice(0, end).reduce((sum, c) => sum + c, 0)

/** 決まった種から作る疑似乱数（テストを毎回同じにする） */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state / 2 ** 32
  }
}

describe('FenwickTree: 位置ごとの数と、先頭からの合計', () => {
  it('最初は全部 0', () => {
    const tree = new FenwickTree(10)
    expect(tree.prefixSum(10)).toBe(0)
    expect(tree.total).toBe(0)
  })

  it('prefixSum(end) は位置 0〜end-1 の合計（end = 0 は 0）', () => {
    const tree = new FenwickTree(5)
    tree.add(0, 2)
    tree.add(2, 3)
    tree.add(4, 1)
    expect([0, 1, 2, 3, 4, 5].map((end) => tree.prefixSum(end))).toEqual([0, 2, 2, 5, 5, 6])
    expect(tree.total).toBe(6)
  })

  it('乱数で足しても、素直に数えた答えと一致する', () => {
    const size = 4901
    const random = seededRandom(42)
    const tree = new FenwickTree(size)
    const counts = Array<number>(size).fill(0)
    for (let i = 0; i < 3000; i += 1) {
      const index = Math.floor(random() * size)
      const delta = 1 + Math.floor(random() * 3)
      tree.add(index, delta)
      counts[index]! += delta
    }
    for (const end of [0, 1, 2, 100, 2450, 4900, 4901]) expect(tree.prefixSum(end)).toBe(naivePrefix(counts, end))
    expect(tree.total).toBe(naivePrefix(counts, size))
  })

  it.each([-1, 10, 1.5, Number.NaN])('範囲外・整数でない位置 %j に足すと例外', (index) => {
    expect(() => new FenwickTree(10).add(index, 1)).toThrow(RangeError)
  })

  it.each([-1, 11, 0.5])('範囲外・整数でない end %j の合計は例外', (end) => {
    expect(() => new FenwickTree(10).prefixSum(end)).toThrow(RangeError)
  })
})
