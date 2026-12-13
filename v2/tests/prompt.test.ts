import { describe, expect, it } from 'vitest'
import { COMMENT_LABELS } from '../src/comment-labels'
import { analyzeSet, type Focus } from '../worker/analysis'
import { buildUserPrompt, FOCUS_TIPS, SYSTEM_PROMPT } from '../worker/prompt'

const FOCUSES: Focus[] = ['立ち上がり', '後半の集中', 'ばらつき', '構え方', '維持と次の目標']

describe('SYSTEM_PROMPT', () => {
  it('3 つのラベルで始まる 3 行を求める', () => {
    for (const label of COMMENT_LABELS) expect(SYSTEM_PROMPT).toContain(label)
    expect(SYSTEM_PROMPT).toContain('3行')
  })

  it('実際の数字（何回目・何 ms）を入れること、記号・絵文字・英語を使わないことを求める', () => {
    expect(SYSTEM_PROMPT).toMatch(/何回目/)
    expect(SYSTEM_PROMPT).toMatch(/ms/)
    expect(SYSTEM_PROMPT).toMatch(/絵文字/)
    expect(SYSTEM_PROMPT).toMatch(/英語/)
    expect(SYSTEM_PROMPT).toMatch(/記号/)
  })
})

describe('FOCUS_TIPS', () => {
  it.each(FOCUSES)('「%s」には具体的な助言の候補が 2〜4 個ある', (focus) => {
    const tips = FOCUS_TIPS[focus]
    expect(tips.length).toBeGreaterThanOrEqual(2)
    expect(tips.length).toBeLessThanOrEqual(4)
    for (const tip of tips) {
      expect(tip.trim()).not.toBe('')
      // 候補を区切る「／」を候補の中に使わない
      expect(tip).not.toContain('／')
    }
  })
})

describe('buildUserPrompt', () => {
  it('各回の記録・平均と目安・最速と最遅の回・差・標準偏差・前後半の差・観点・候補を入れる', () => {
    const prompt = buildUserPrompt(analyzeSet([312, 287, 265, 251, 240]))
    expect(prompt).toContain('1回目 312 ms、2回目 287 ms、3回目 265 ms、4回目 251 ms、5回目 240 ms')
    expect(prompt).toContain('平均 271 ms（目安: ふつう）')
    expect(prompt).toContain('最速 240 ms（5回目）')
    expect(prompt).toContain('最遅 312 ms（1回目）')
    expect(prompt).toContain('最速と最遅の差 72 ms')
    expect(prompt).toContain('標準偏差 26 ms')
    expect(prompt).toContain('前半（1・2回目の平均）と後半（4・5回目の平均）では後半が 54 ms 速い')
    expect(prompt).toContain('平均と最速の差 31 ms')
    expect(prompt).toContain('観点: 維持と次の目標')
    for (const tip of FOCUS_TIPS['維持と次の目標']) expect(prompt).toContain(tip)
    expect(prompt).toContain(`助言の候補: ${FOCUS_TIPS['維持と次の目標'].join('／')}`)
  })

  it('後半のほうが遅いときは「遅い」と書く', () => {
    const prompt = buildUserPrompt(analyzeSet([230, 240, 260, 320, 360]))
    expect(prompt).toContain('では後半が 105 ms 遅い')
    expect(prompt).toContain('観点: 後半の集中')
  })

  it('前後半が同じなら「同じ」と書く', () => {
    expect(buildUserPrompt(analyzeSet([250, 250, 250, 250, 250]))).toContain('前半（1・2回目の平均）と後半（4・5回目の平均）は同じ')
  })

  it.each<[Focus, number[]]>([
    ['立ち上がり', [420, 260, 250, 255, 248]],
    ['後半の集中', [230, 240, 260, 320, 360]],
    ['ばらつき', [250, 240, 520, 245, 255]],
    ['構え方', [420, 410, 430, 415, 425]],
    ['維持と次の目標', [210, 205, 215, 208, 212]],
  ])('観点「%s」の候補だけを入れ、他の観点の候補は入れない', (focus, times) => {
    const prompt = buildUserPrompt(analyzeSet(times))
    expect(prompt).toContain(`観点: ${focus}`)
    for (const tip of FOCUS_TIPS[focus]) expect(prompt).toContain(tip)
    for (const other of FOCUSES.filter((f) => f !== focus)) {
      for (const tip of FOCUS_TIPS[other].filter((t) => !FOCUS_TIPS[focus].includes(t))) {
        expect(prompt).not.toContain(tip)
      }
    }
  })
})
