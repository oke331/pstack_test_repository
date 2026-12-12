import { Box, Button, List, Paper, Stack, Text, Title } from '@mantine/core'
import type { Summary } from '../logic'
import type { Best } from '../storage'
import { AiComment } from './AiComment'

interface ResultPanelProps {
  readonly times: readonly number[]
  readonly summary: Summary
  readonly best: Best
  /** AI のひとこと。null・空ならコメント欄を出さない */
  readonly comment: string | null
  /** at は click の event.timeStamp（結果画面に入った直後の連打を見分けるため） */
  readonly onRestart: (at: number) => void
}

export function ResultPanel({ times, summary, best, comment, onRestart }: ResultPanelProps) {
  const rows: readonly (readonly [string, number | null])[] = [
    ['平均', summary.average],
    ['最速', summary.fastest],
    ['ベスト平均', best.bestAverage],
    ['ベスト最速', best.bestSingle],
  ]
  return (
    <Box className="screen" style={{ justifyContent: 'center', alignItems: 'center' }}>
      <Paper withBorder shadow="sm" p="lg" w="100%" maw={420}>
        <Stack gap="md">
          <Title order={2}>結果</Title>
          <List type="ordered" spacing="xs">
            {times.map((ms, index) => (
              <List.Item key={index}>{ms} ms</List.Item>
            ))}
          </List>
          <Stack gap="xs">
            {rows.map(([label, value]) =>
              value === null ? null : (
                <Text key={label} fw={600}>
                  {label}: {value} ms
                </Text>
              ),
            )}
          </Stack>
          <AiComment comment={comment} />
          <Button size="lg" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => onRestart(event.timeStamp)}>
            もう一度
          </Button>
        </Stack>
      </Paper>
    </Box>
  )
}
