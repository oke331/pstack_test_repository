// AI コメントの 3 行に付けるラベル。Worker（プロンプトと応答の整形）と画面（ラベルを太字にする）で同じものを使う。
// 仕様は 02_SPECIFICATION.md 9.2。

export const COMMENT_LABELS = ['良い点：', '課題：', '次の一手：'] as const

export type CommentLabel = (typeof COMMENT_LABELS)[number]

export interface LabeledLine {
  /** 行の先頭のラベル。無ければ null */
  readonly label: CommentLabel | null
  /** ラベルを除いた残り（ラベルが無ければ行そのもの） */
  readonly body: string
}

/** 1 行をラベルと本文に分ける。ラベルは全角コロンまで一致したときだけ認める */
export function splitLabel(line: string): LabeledLine {
  const label = COMMENT_LABELS.find((l) => line.startsWith(l)) ?? null
  return { label, body: label === null ? line : line.slice(label.length) }
}
