// 結果画面の全体順位の 1 行。表示だけを受け持ち、状態は持たない。仕様は 02_SPECIFICATION.md 12.1。

import { Text } from '@mantine/core'
import type { RankingState } from '../hooks/useRanking'
import { topPercent } from '../ranking'

export const RANKING_LOADING_TEXT = '順位を計算中…'

const formatCount = (value: number): string => value.toLocaleString('ja-JP')

/** 「全体順位 123 位 / 4,567 セット（上位 3%）」。全体がこのセットだけなら「全体順位 1 位（最初の記録です）」 */
export function formatRanking(rank: number, total: number): string {
  if (total === 1) return `全体順位 ${formatCount(rank)} 位（最初の記録です）`
  return `全体順位 ${formatCount(rank)} 位 / ${formatCount(total)} セット（上位 ${topPercent(rank, total)}%）`
}

export interface RankingProps {
  /** useRanking の状態。none のときは何も出さない */
  readonly ranking: RankingState
}

/**
 * 文字の大きさ。375px 幅の結果パネルの中身は約 300px で、md（16px）だと「全体順位 123 位 / 4,567 セット（上位 3%）」が
 * 2 行に折り返し、届いたときに下が動く。sm（14px）なら 4 桁のセット数まで 1 行に収まる（Chromium 280px、WebKit 268px で実測）
 */
const SIZE = 'sm'

/** 大きな数でも区切りの無い列で横にはみ出さないよう折り返す */
const WRAP_STYLE = { overflowWrap: 'anywhere' } as const

/**
 * 平均・最速のすぐ下に、少し小さい 1 行で出す。読み込み中と順位は同じ大きさの 1 行なので、届いたときに下の行が動かない
 * （セット数が 5 桁を超えて 2 行に折り返すときだけ、1 行分動く）。
 * 読み上げ: 順位が届いたときに 1 回だけ polite で読む。aria-live の領域は loading のときから置き（届いてから領域ごと差し込むと読まれない）、
 * 読み込み中の文言は領域の外に置いて読ませない（AI のひとことの読み上げと重ねないため）。
 * AI のひとことの領域（AiComment）とは別の領域にし、入れ子にしない。
 */
export function Ranking({ ranking }: RankingProps) {
  if (ranking.status === 'none') return null
  return (
    <div>
      {ranking.status === 'loading' && (
        <Text data-testid="ranking-loading" size={SIZE}>
          {RANKING_LOADING_TEXT}
        </Text>
      )}
      <div aria-live="polite" aria-atomic="true">
        {ranking.status === 'ready' && (
          <Text data-testid="ranking" size={SIZE} fw={600} style={WRAP_STYLE}>
            {formatRanking(ranking.rank, ranking.total)}
          </Text>
        )}
      </div>
    </div>
  )
}
