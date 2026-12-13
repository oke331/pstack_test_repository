// AI の応答から、画面に出すコメントを取り出して整える。仕様は 02_SPECIFICATION.md 9.2。
// 求める形は「良い点：」「課題：」「次の一手：」で始まる 3 行。形に従わなかった応答も、
// 中身のある文なら捨てずに返す（コメントが出ないより、ラベルの無い助言でも出るほうが役に立つ）。

import { COMMENT_LABELS, splitLabel } from '../src/comment-labels'

/**
 * コメントの最大の長さ（コードポイント数、改行も 1 と数える）。
 * 3 行 × 40〜45 文字前後を求めているので、改行とラベルを含めて収まる長さにした（実測は 9.2）
 */
export const MAX_COMMENT_LENGTH = 160

const LABEL_NAMES = COMMENT_LABELS.map((label) => label.slice(0, -1))
const LABEL_PATTERN = new RegExp(`^(?:【(${LABEL_NAMES.join('|')})】\\s*[:：]?|(${LABEL_NAMES.join('|')})\\s*[:：])\\s*`)
/** 行頭の箇条書き・番号・見出しの記号 */
const LEADING_MARKER = /^(?:[-*+・•●◦]|#{1,6}|\d+[.)．、])\s*/
/** Markdown の強調・コード（AI が太字にしてくることがある） */
const INLINE_MARKUP = /\*\*|__|`/g

/** 1 行から記号を除き、ラベルを「名前＋全角コロン」にそろえる */
function cleanLine(line: string): string {
  const stripped = line.replace(INLINE_MARKUP, '').trim().replace(LEADING_MARKER, '').trim()
  return stripped.replace(LABEL_PATTERN, (_m, bracketed?: string, plain?: string) => `${bracketed ?? plain}：`).trim()
}

/** ラベル付きで本文のある行。本文の無いラベルだけの行は数えない */
function hasBody(line: string): boolean {
  const { label, body } = splitLabel(line)
  return label === null || body.trim() !== ''
}

/** 3 つのラベルがそろっていれば、その 3 行をラベルの順に返す。そろっていなければ null */
function pickLabeledLines(lines: readonly string[]): string[] | null {
  const picked = COMMENT_LABELS.map((label) => lines.find((line) => splitLabel(line).label === label))
  return picked.every((line): line is string => line !== undefined) ? picked : null
}

/** 上限に入る行だけを前から残す。1 行目だけで超えるなら、その行を切り詰める */
function fitLength(lines: readonly string[]): string {
  const kept: string[] = []
  let length = 0
  for (const line of lines) {
    const added = Array.from(line).length + (kept.length > 0 ? 1 : 0)
    if (length + added > MAX_COMMENT_LENGTH) break
    kept.push(line)
    length += added
  }
  if (kept.length > 0) return kept.join('\n')
  // サロゲートペア（絵文字など）を途中で切らないよう、コードポイント単位で数える
  return Array.from(lines[0] ?? '').slice(0, MAX_COMMENT_LENGTH).join('')
}

/** AI の本文を整える。中身が無ければ null */
export function normalizeComment(raw: string): string | null {
  const lines = raw.split(/\r?\n/).map(cleanLine).filter((line) => line !== '' && hasBody(line))
  if (lines.length === 0) return null
  return fitLength(pickLabeledLines(lines) ?? lines)
}

/** モデルの応答から本文を取り出す。途中で切れた・空・想定外の形なら null */
export function extractComment(output: unknown): string | null {
  const choice = (output as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null)
    ?.choices?.[0]
  const content = choice?.message?.content
  if (typeof content !== 'string' || choice?.finish_reason !== 'stop') return null
  return normalizeComment(content)
}
