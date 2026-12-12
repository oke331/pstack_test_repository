// 担当: SHINODA（AI コメント）。表示だけを受け持ち、状態は持たない。
// 結果画面（ResultPanel）への組み込みと、fetchComment を呼ぶ場所は OKE さんに任せる。

import { Text } from '@mantine/core'

export interface AiCommentProps {
  /** fetchComment の戻り値。null・空ならコメント欄ごと出さない */
  comment: string | null
}

export function AiComment({ comment }: AiCommentProps) {
  if (comment === null || comment.trim() === '') return null
  return (
    <Text data-testid="ai-comment" size="sm" c="dimmed" ta="center" aria-live="polite">
      {comment}
    </Text>
  )
}
