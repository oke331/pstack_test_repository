import { describe, expect, it } from 'vitest'
import { COMMENT_LABELS, splitLabel } from '../src/comment-labels'
import { extractComment, MAX_COMMENT_LENGTH, normalizeComment } from '../worker/comment-text'

const GOOD = '良い点：最速は5回目の240 msで、速い水準です。'
const ISSUE = '課題：1回目は312 msで、最速との差が72 msあります。'
const NEXT = '次の一手：始める前に一度深く息を吐いてから押しましょう。'
const THREE = [GOOD, ISSUE, NEXT].join('\n')

function aiReply(content: unknown, finishReason: unknown = 'stop') {
  return { choices: [{ message: { content }, finish_reason: finishReason }] }
}

describe('COMMENT_LABELS / splitLabel', () => {
  it('3 つのラベルは「良い点：」「課題：」「次の一手：」（全角のコロン）', () => {
    expect(COMMENT_LABELS).toEqual(['良い点：', '課題：', '次の一手：'])
  })

  it.each([
    [GOOD, '良い点：', '最速は5回目の240 msで、速い水準です。'],
    ['次の一手：息を整える。', '次の一手：', '息を整える。'],
    ['課題は後半です。', null, '課題は後半です。'],
    ['いい反応です。', null, 'いい反応です。'],
  ])('%j をラベルと本文に分ける', (line, label, body) => {
    expect(splitLabel(line)).toEqual({ label, body })
  })
})

describe('normalizeComment: 3 行の形に従ったとき', () => {
  it('3 行をそのまま、改行でつないで返す', () => {
    expect(normalizeComment(THREE)).toBe(THREE)
  })

  it('前置き・まとめの行は落とし、ラベルの順（良い点 → 課題 → 次の一手）に並べる', () => {
    const raw = ['分析しました。', NEXT, '', GOOD, ISSUE, '応援しています！'].join('\n')
    expect(normalizeComment(raw)).toBe(THREE)
  })

  it('同じラベルが 2 回あれば最初の行を使う', () => {
    expect(normalizeComment([GOOD, '良い点：もう一つ。', ISSUE, NEXT].join('\n'))).toBe(THREE)
  })

  it.each([
    ['太字（**）', '**良い点：**最速は5回目の240 msで、速い水準です。'],
    ['太字のラベルだけ', '**良い点**：最速は5回目の240 msで、速い水準です。'],
    ['先頭の「-」', '- 良い点：最速は5回目の240 msで、速い水準です。'],
    ['先頭の「・」', '・良い点：最速は5回目の240 msで、速い水準です。'],
    ['先頭の「*」', '* 良い点：最速は5回目の240 msで、速い水準です。'],
    ['先頭の番号', '1. 良い点：最速は5回目の240 msで、速い水準です。'],
    ['見出しの「#」', '### 良い点：最速は5回目の240 msで、速い水準です。'],
    ['半角のコロン', '良い点: 最速は5回目の240 msで、速い水準です。'],
    ['【】で囲んだラベル', '【良い点】最速は5回目の240 msで、速い水準です。'],
    ['前後の空白', '   良い点：最速は5回目の240 msで、速い水準です。  '],
  ])('%s を取り除いてラベルの形にそろえる', (_label, goodLine) => {
    expect(normalizeComment([goodLine, ISSUE, NEXT].join('\r\n'))).toBe(THREE)
  })
})

describe('normalizeComment: 形に従わなかったとき（使える文は残す）', () => {
  it('ラベルの無い文は、記号を除いて行ごとに返す', () => {
    const raw = '- 1回目が遅めでした。\n\n**次は息を整えてから**始めてみましょう。'
    expect(normalizeComment(raw)).toBe('1回目が遅めでした。\n次は息を整えてから始めてみましょう。')
  })

  it('ラベルが 2 つしか無ければ、並べ替えず全部の行を残す', () => {
    const raw = `前置きです。\n${ISSUE}\n${GOOD}`
    expect(normalizeComment(raw)).toBe(raw)
  })

  it('ラベルだけで本文の無い行はラベルとして数えず、空の行として落とす', () => {
    const raw = `良い点：\n${ISSUE}\n${NEXT}`
    expect(normalizeComment(raw)).toBe(`${ISSUE}\n${NEXT}`)
  })

  it.each([[''], ['   '], ['\n\n'], ['**'], ['- \n・\n#']])('中身が無ければ null（%j）', (raw) => {
    expect(normalizeComment(raw)).toBeNull()
  })
})

describe('normalizeComment: 長さ', () => {
  it(`合計が ${MAX_COMMENT_LENGTH} 文字を超えるなら、入りきらない行を後ろから落とす（行の途中で切らない）`, () => {
    const long = `次の一手：${'あ'.repeat(MAX_COMMENT_LENGTH)}`
    expect(normalizeComment([GOOD, ISSUE, long].join('\n'))).toBe(`${GOOD}\n${ISSUE}`)
  })

  it('1 行目だけで長すぎるなら、その行をコードポイント単位で切り詰める（サロゲートペアを壊さない）', () => {
    const long = '😀'.repeat(MAX_COMMENT_LENGTH) + 'あ'.repeat(10)
    const result = normalizeComment(long)
    expect(Array.from(result ?? '')).toHaveLength(MAX_COMMENT_LENGTH)
    expect(result).toBe('😀'.repeat(MAX_COMMENT_LENGTH))
  })

  it('ちょうど上限の長さ（改行を 1 文字と数える）ならそのまま', () => {
    const third = `次の一手：${'あ'.repeat(MAX_COMMENT_LENGTH - Array.from(`${GOOD}\n${ISSUE}\n次の一手：`).length)}`
    const raw = [GOOD, ISSUE, third].join('\n')
    expect(Array.from(raw)).toHaveLength(MAX_COMMENT_LENGTH)
    expect(normalizeComment(raw)).toBe(raw)
    expect(normalizeComment(`${raw}あ`)).toBe(`${GOOD}\n${ISSUE}`)
  })
})

describe('extractComment', () => {
  it('finish_reason が stop の本文を整えて返す', () => {
    expect(extractComment(aiReply(`\n  ${THREE}\n`))).toBe(THREE)
  })

  it.each([
    ['途中で切れた（length）', aiReply(THREE, 'length')],
    ['本文が文字列でない', aiReply(42)],
    ['空の本文', aiReply('  \n ')],
    ['choices が無い', { response: THREE }],
    ['null', null],
  ])('%s なら null', (_label, output) => {
    expect(extractComment(output)).toBeNull()
  })
})
