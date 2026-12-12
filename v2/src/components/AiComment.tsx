// 担当: SHINODA（AI コメント）。表示だけを受け持ち、状態は持たない。仕様は 02_SPECIFICATION.md 9.1。

import { Group, Loader, Paper, Stack, Text } from '@mantine/core'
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
 * aria-live の領域は結果画面の最初から置き、カードはその中に出し入れする。
 * 本文と同時に領域を差し込むと、スクリーンリーダーが変化に気づかず読み上げないため。
 * 読み込み中の文言は最初に 1 回だけ読まれる（Loader は aria-hidden で、動いても DOM は変わらない）。
 * 本文が届くと、同じ領域の中身が「ラベル＋本文」に替わって読まれる。
 * data-testid="ai-comment" は本文だけを持つ要素に付ける。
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
              <Text data-testid="ai-comment" size="lg" style={{ overflowWrap: 'anywhere' }}>
                {comment.text}
              </Text>
            </Stack>
          )}
        </Paper>
      )}
    </div>
  )
}
