import { describe, expect, it } from 'vitest'
import { COMMENT_LABELS } from '../src/comment-labels'
import { analyzeSet, STEADY_SPREAD_MS, type Focus } from '../worker/analysis'
import { AI_MAX_TOKENS } from '../worker/index'
import { DEFAULT_AI_DAILY_LIMIT } from '../worker/budget'
import {
  buildUserPrompt,
  FOCUS_TIPS,
  MAX_INPUT_CHARS,
  NEXT_TARGET_STEP_MS,
  pickTip,
  SYSTEM_PROMPT,
  TOKENS_PER_CHAR,
} from '../worker/prompt'

const FOCUSES: Focus[] = ['立ち上がり', '後半の集中', 'ばらつき', '構え方', '維持と次の目標']

describe('SYSTEM_PROMPT', () => {
  it('3 つのラベルで始まる 3 行を求める', () => {
    for (const label of COMMENT_LABELS) expect(SYSTEM_PROMPT).toContain(label)
    expect(SYSTEM_PROMPT).toContain('3行')
  })

  it('ms は小さいほど速いことと、改善を「縮める」向きで書き「引き上げる」などを使わないことを求める', () => {
    expect(SYSTEM_PROMPT).toMatch(/小さいほど速い/)
    expect(SYSTEM_PROMPT).toMatch(/縮める/)
    for (const word of ['引き上げる', '上げる', '伸ばす', '高める']) expect(SYSTEM_PROMPT).toContain(`「${word}」`)
  })

  it('次の目標の例は、平均を「縮めて」最速に近づける向きで渡す', () => {
    const guide = buildUserPrompt(analyzeSet([300, 310, 290, 305, 295]))
    expect(guide).toMatch(/平均 \d+ ms を縮めて最速 \d+ ms に近づける/)
  })

  it('実際の数字（何回目・何 ms）を入れること、記号・絵文字・英語を使わないことを求める', () => {
    expect(SYSTEM_PROMPT).toMatch(/何回目/)
    expect(SYSTEM_PROMPT).toMatch(/ms/)
    expect(SYSTEM_PROMPT).toMatch(/絵文字/)
    expect(SYSTEM_PROMPT).toMatch(/英語/)
    expect(SYSTEM_PROMPT).toMatch(/記号/)
  })

  it('記録の更新・自己ベスト・過去のセットとの比較を書かせない（このセットの 5 回しか渡さないため）', () => {
    expect(SYSTEM_PROMPT).toContain('更新')
    expect(SYSTEM_PROMPT).toContain('自己ベスト')
    expect(SYSTEM_PROMPT).toMatch(/過去のセット/)
    expect(SYSTEM_PROMPT).toMatch(/使わない/)
  })

  it('良い点は渡した数字の中の最速の回や実際の強みだけを書かせる', () => {
    expect(SYSTEM_PROMPT).toMatch(/良い点：渡された数字の中/)
  })

  it('次の一手は渡した 1 つの助言を使わせる', () => {
    expect(SYSTEM_PROMPT).toMatch(/次の一手：渡された助言/)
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

describe('pickTip: 次の一手に使う助言を記録から 1 つ選ぶ', () => {
  it.each(FOCUSES)('「%s」: 記録の合計を候補の数で割った余りの位置の候補を選ぶ', (focus) => {
    const tips = FOCUS_TIPS[focus]
    for (let extra = 0; extra < tips.length; extra += 1) {
      const times = [200, 200, 200, 200, 200 + extra]
      expect(pickTip(focus, times)).toBe(tips[(1000 + extra) % tips.length])
    }
  })

  it('同じ記録なら同じ助言、合計が 1 違えば別の助言（乱数は使わない）', () => {
    const a = [210, 205, 215, 208, 212]
    const b = [210, 205, 215, 208, 213]
    expect(pickTip('維持と次の目標', a)).toBe(pickTip('維持と次の目標', [...a]))
    expect(pickTip('維持と次の目標', a)).not.toBe(pickTip('維持と次の目標', b))
  })

  it('記録が違えば、同じ観点でも候補の全部が選ばれうる', () => {
    const picked = new Set([0, 1, 2, 3, 4, 5].map((d) => pickTip('維持と次の目標', [250, 250, 250, 250, 250 + d])))
    expect(picked.size).toBe(FOCUS_TIPS['維持と次の目標'].length)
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
    expect(prompt).toContain(`次の一手に使う助言: ${pickTip('維持と次の目標', [312, 287, 265, 251, 240])}`)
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
  ])('観点「%s」では選んだ助言 1 つだけを入れ、ほかの候補は入れない', (focus, times) => {
    const prompt = buildUserPrompt(analyzeSet(times))
    const picked = pickTip(focus, times)
    expect(prompt).toContain(`観点: ${focus}`)
    expect(prompt).toContain(`次の一手に使う助言: ${picked}`)
    for (const tip of Object.values(FOCUS_TIPS).flat().filter((t) => t !== picked)) {
      expect(prompt).not.toContain(tip)
    }
  })

  it(`維持と次の目標で差が ${STEADY_SPREAD_MS} ms 未満なら、乱れとして書かず次の目標（数字つき）を課題にさせる`, () => {
    // 最速 205 ms、平均 210 ms、差 10 ms
    const prompt = buildUserPrompt(analyzeSet([210, 205, 215, 208, 212]))
    expect(prompt).toContain(`最速と最遅の差 10 ms は ${STEADY_SPREAD_MS} ms 未満`)
    expect(prompt).toContain('乱れや遅れとして書かず')
    expect(prompt).toContain('平均 210 ms を縮めて最速 205 ms に近づける')
    expect(prompt).toContain(`最速を約 ${NEXT_TARGET_STEP_MS} ms 縮めて 195 ms を目指す`)
  })

  it(`維持と次の目標でも差が ${STEADY_SPREAD_MS} ms 以上なら、平均と最速の差を縮めることを課題にさせる`, () => {
    const prompt = buildUserPrompt(analyzeSet([312, 287, 265, 251, 240]))
    expect(prompt).toContain('平均と最速の差 31 ms を縮めること')
    expect(prompt).not.toContain('乱れや遅れとして書かず')
  })

  it('維持と次の目標でそろっていない（差 30〜119 ms）なら「安定」とは書かない', () => {
    // 平均 272、最速 220、差 110 ms: 立ち上がり・後半・ばらつき・構え方のどれにも当たらない
    const features = analyzeSet([250, 300, 220, 330, 260])
    expect(features.focus).toBe('維持と次の目標')
    expect(features.isSteady).toBe(false)
    const prompt = buildUserPrompt(features)
    expect(prompt).not.toContain('安定')
    expect(prompt).not.toContain('そろって')
    expect(prompt).toContain('平均と最速の差 52 ms を縮めること')
  })

  it('最速が目標の幅より小さくても、目標は 0 ms を下回らない', () => {
    const prompt = buildUserPrompt(analyzeSet([5, 6, 7, 8, 9]))
    expect(prompt).toContain('縮めて 0 ms を目指す')
  })

  it('ほかの観点では、差が小さくても次の目標の書き方にしない', () => {
    // ゆっくりで安定（差 20 ms）→ 構え方
    expect(buildUserPrompt(analyzeSet([420, 410, 430, 415, 425]))).not.toContain('乱れや遅れとして書かず')
  })
})

describe('入力の長さ（日次予算の見積もりの前提）', () => {
  /** 決まった種から作る疑似乱数（線形合同法）。テストを毎回同じにする */
  function* lcg(seed: number): Generator<number> {
    let x = seed
    for (;;) {
      x = (x * 1_103_515_245 + 12_345) % 2 ** 31
      yield x / 2 ** 31
    }
  }

  /** 観点ごとに長くなりやすい記録（桁の多い値・目標の例が入るそろったセット）と、広い範囲の疑似乱数の記録 */
  function candidateSets(): number[][] {
    const extremes = [
      [10_000, 10_000, 10_000, 10_000, 10_000],
      [10_000, 0, 0, 0, 0],
      [0, 0, 0, 10_000, 10_000],
      [0, 10_000, 0, 10_000, 0],
      [349, 340, 345, 330, 335],
      [349, 349, 349, 349, 349],
      [349, 460, 300, 345, 299],
    ]
    const random = lcg(42)
    const next = () => random.next().value as number
    const sampled = Array.from({ length: 20_000 }, (_, i) => {
      // 半分は 0〜10000 の全域、半分は観点「維持と次の目標」になりやすい 100〜470
      const [low, high] = i % 2 === 0 ? [0, 10_000] : [100, 470]
      return Array.from({ length: 5 }, () => Math.floor(low + next() * (high - low + 1)))
    })
    return [...extremes, ...sampled]
  }

  it(`システムと本文を合わせた長さは、どの記録でも MAX_INPUT_CHARS（${MAX_INPUT_CHARS} 文字）以下`, () => {
    const systemLength = Array.from(SYSTEM_PROMPT).length
    const longest = Math.max(...candidateSets().map((times) => Array.from(buildUserPrompt(analyzeSet(times))).length))
    expect(systemLength + longest).toBeLessThanOrEqual(MAX_INPUT_CHARS)
  })

  it('長さの上限から見積もった 1 回の最大 Neurons で、既定の日次予算が無料枠（10,000 Neurons）に収まる', () => {
    // Workers AI の gemma-4-26b-a4b-it の料金（100 万トークンあたり）。notes/ai-model-selection.md
    const INPUT_NEURONS_PER_MILLION = 9_091
    const OUTPUT_NEURONS_PER_MILLION = 27_273
    const FREE_NEURONS_PER_DAY = 10_000
    const inputTokens = Math.ceil(MAX_INPUT_CHARS * TOKENS_PER_CHAR)
    const perCall =
      (inputTokens * INPUT_NEURONS_PER_MILLION + AI_MAX_TOKENS * OUTPUT_NEURONS_PER_MILLION) / 1_000_000
    expect(perCall * DEFAULT_AI_DAILY_LIMIT).toBeLessThanOrEqual(FREE_NEURONS_PER_DAY * 0.9)
  })
})
