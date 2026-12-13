import { Box, Button, List, Paper, Stack, Text, Title } from '@mantine/core'
import type { AiCommentState } from '../hooks/useAiComment'
import type { RankingState } from '../hooks/useRanking'
import type { Summary } from '../logic'
import type { Best } from '../storage'
import { AiComment } from './AiComment'
import { Ranking } from './Ranking'

const NO_RANKING: RankingState = { status: 'none' }

interface ResultPanelProps {
  readonly times: readonly number[]
  readonly summary: Summary
  readonly best: Best
  /** AI のひとことの状態。none ならコメント欄を出さない */
  readonly comment: AiCommentState
  /** 全体順位の状態（仕様 12.1）。省略・none なら出さない */
  readonly ranking?: RankingState
  /** at は click の event.timeStamp（結果画面に入った直後の連打を見分けるため） */
  readonly onRestart: (at: number) => void
}

export function ResultPanel({ times, summary, best, comment, ranking = NO_RANKING, onRestart }: ResultPanelProps) {
  const summaryRows: readonly (readonly [string, number])[] = [
    ['平均', summary.average],
    ['最速', summary.fastest],
  ]
  const bestRows: readonly (readonly [string, number | null])[] = [
    ['ベスト平均', best.bestAverage],
    ['ベスト最速', best.bestSingle],
  ]
  return (
    <Box className="screen" style={{ justifyContent: 'center', alignItems: 'center' }}>
      <Paper withBorder shadow="sm" p="lg" w="100%" maw={420}>
        <Stack gap="md">
          <Title order={2}>結果</Title>
          {/* 今回の平均・最速、全体順位（12.1）、AI のひとことを先に出す。コメントはボタンの直前ではなく、まず目に入る位置に置く（9.1） */}
          <Stack gap="xs">
            {summaryRows.map(([label, value]) => (
              <Text key={label} fw={600}>
                {label}: {value} ms
              </Text>
            ))}
            <Ranking ranking={ranking} />
          </Stack>
          <AiComment comment={comment} />
          <List type="ordered" spacing="xs">
            {times.map((ms, index) => (
              <List.Item key={index}>{ms} ms</List.Item>
            ))}
          </List>
          <Stack gap="xs">
            {bestRows.map(([label, value]) =>
              value === null ? null : (
                <Text key={label} fw={600}>
                  {label}: {value} ms
                </Text>
              ),
            )}
          </Stack>
          <Button size="lg" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => onRestart(event.timeStamp)}>
            もう一度
          </Button>
        </Stack>
      </Paper>
    </Box>
  )
}
