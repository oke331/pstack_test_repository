// 担当: SHINODA（AI コメント）。表示だけを受け持ち、状態は持たない。
// 結果画面（ResultPanel）への組み込みと、fetchComment を呼ぶ場所は OKE さんに任せる。

import { Text } from '@mantine/core'

export interface AiCommentProps {
  /** fetchComment の戻り値。null・空なら本文を出さない（読み上げ用の空の領域だけ置く） */
  comment: string | null
}

/**
 * aria-live の領域は本文が無いときも空で置いておく。
 * 本文と同時に領域を差し込むと、スクリーンリーダーが変化に気づかず読み上げないため。
 * data-testid="ai-comment" は本文があるときだけ付く（無いときは本文の要素ごと出さない）。
 */
export function AiComment({ comment }: AiCommentProps) {
  const hasComment = comment !== null && comment.trim() !== ''
  return (
    <div aria-live="polite">
      {hasComment && (
        <Text data-testid="ai-comment" size="sm" c="dimmed" ta="center">
          {comment}
        </Text>
      )}
    </div>
  )
}
