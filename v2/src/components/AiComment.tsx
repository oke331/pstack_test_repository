// 担当: SHINODA（AI コメント）。表示だけを受け持ち、状態は持たない。仕様は 02_SPECIFICATION.md 9.1。

import { Group, Loader, Paper, Stack, Text } from '@mantine/core'
import { Fragment } from 'react'
import { splitLabel } from '../comment-labels'
import type { AiCommentState } from '../hooks/useAiComment'

export const AI_COMMENT_LABEL = 'AI からのひとこと'
export const AI_COMMENT_LOADING_TEXT = 'AI がコメントを考えています…'

export interface AiCommentProps {
  /** useAiComment の状態。none のときはカードを出さない */
  readonly comment: AiCommentState
}

/**
 * 結果の数値のすぐ下に、アクセント色のカードでコメントを出す。
 * 色は Mantine の blue の light 系の変数を使う（ライト・ダークのどちらでも背景と文字の差が出る値に切り替わる）。
 */
const CARD_STYLE = {
  backgroundColor: 'var(--mantine-color-blue-light)',
  borderColor: 'var(--mantine-color-blue-outline)',
  borderLeftWidth: 4,
} as const

const ACCENT_TEXT = 'var(--mantine-color-blue-light-color)'

/**
 * 本文の要素の見た目。改行（3 行のコメントの区切り）は pre-line で見せ、区切りの無い長い文は折り返す（V-9）
 */
const BODY_STYLE = { overflowWrap: 'anywhere', whiteSpace: 'pre-line' } as const

/**
 * コメントの各行を描く。行の先頭が「良い点：」などのラベルなら、そこだけ太字にする。
 * 行の間には改行の文字をそのまま置く（本文の要素の文字が届いた文と同じになり、読み上げも 1 続きになる）
 */
function CommentLines({ text }: { readonly text: string }) {
  return text.split('\n').map((line, i) => {
    const { label, body } = splitLabel(line)
    return (
      <Fragment key={i}>
        {i > 0 && '\n'}
        {label !== null && <strong>{label}</strong>}
        {body}
      </Fragment>
    )
  })
}

/**
 * aria-live の領域は結果画面の最初から置き、カードはその中に出し入れする。
 * 本文と同時に領域を差し込むと、スクリーンリーダーが変化に気づかず読み上げないため。
 * 読み込み中の文言は最初に 1 回だけ読まれる（Loader は aria-hidden で、動いても DOM は変わらない）。
 * 本文が届くと、同じ領域の中身が「ラベル＋本文」に替わって読まれる。
 * data-testid="ai-comment" は本文だけを持つ要素に付ける。
 * 本文は 3 行（良い点・課題・次の一手）で 1 行より長いので、文字は md にする（lg だと 375px で縦に長くなりすぎる）。
 */
export function AiComment({ comment }: AiCommentProps) {
  return (
    <div aria-live="polite">
      {comment.status !== 'none' && (
        <Paper data-testid="ai-comment-card" withBorder radius="md" px="md" py="sm" style={CARD_STYLE}>
          {comment.status === 'loading' ? (
            <Group data-testid="ai-comment-loading" gap="xs" wrap="nowrap">
              <span aria-hidden="true">
                <Loader size="xs" color="blue" />
              </span>
              <Text size="sm" c={ACCENT_TEXT}>
                {AI_COMMENT_LOADING_TEXT}
              </Text>
            </Group>
          ) : (
            <Stack gap={4}>
              <Text size="sm" fw={700} c={ACCENT_TEXT}>
                {AI_COMMENT_LABEL}
              </Text>
              <Text data-testid="ai-comment" size="md" lh={1.7} style={BODY_STYLE}>
                <CommentLines text={comment.text} />
              </Text>
            </Stack>
          )}
        </Paper>
      )}
    </div>
  )
}
