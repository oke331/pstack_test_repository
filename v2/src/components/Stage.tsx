import { Box, Button, Stack, Text, Title } from '@mantine/core'
import { ROUNDS_PER_SET } from '../logic'
import type { GameState, Phase } from '../logic'
import type { Best } from '../storage'

interface PhaseView {
  readonly background: string
  readonly color: string
  readonly message: (state: GameState) => string
  readonly round: (state: GameState) => number | null
  readonly hint: string | null
}

const NO_ROUND = () => null
const NEXT_ROUND = (state: GameState) => state.times.length + 1

const VIEWS: Record<Phase, PhaseView> = {
  idle: {
    background: 'var(--mantine-color-body)',
    color: 'var(--mantine-color-text)',
    message: () => '色が変わったらすぐ押す',
    round: NO_ROUND,
    hint: null,
  },
  waiting: {
    background: 'var(--mantine-color-red-filled)',
    color: 'var(--mantine-color-white)',
    message: () => '待って…',
    round: NEXT_ROUND,
    hint: null,
  },
  go: {
    background: 'var(--mantine-color-green-filled)',
    color: 'var(--mantine-color-black)',
    message: () => '今！',
    round: NEXT_ROUND,
    hint: null,
  },
  roundResult: {
    background: 'var(--mantine-color-body)',
    color: 'var(--mantine-color-text)',
    message: (state) => `${state.lastMs ?? 0} ms`,
    round: (state) => state.times.length,
    hint: '画面をタップ（Space / Enter）で次へ',
  },
  foul: {
    background: 'var(--mantine-color-orange-filled)',
    color: 'var(--mantine-color-black)',
    message: () => 'フライング！この回はやり直し',
    round: NEXT_ROUND,
    hint: '画面をタップ（Space / Enter）でやり直す',
  },
  finished: {
    background: 'var(--mantine-color-body)',
    color: 'var(--mantine-color-text)',
    message: () => 'おつかれさま',
    round: NO_ROUND,
    hint: null,
  },
}

interface StageProps {
  readonly state: GameState
  /** 保存済みのベスト記録。idle の画面に出す（リロード後も見える、AC-5） */
  readonly best: Best
  readonly onStart: () => void
}

export function Stage({ state, best, onStart }: StageProps) {
  const view = VIEWS[state.phase]
  const round = view.round(state)
  const bestRows: readonly (readonly [string, number | null])[] =
    state.phase === 'idle'
      ? [
          ['ベスト平均', best.bestAverage],
          ['ベスト最速', best.bestSingle],
        ]
      : []
  return (
    <Box className="screen" ta="center" style={{ background: view.background, color: view.color }}>
      <Stack align="center" justify="center" gap="xs" flex={1} aria-live="polite">
        <Title order={1} fz="clamp(2rem, 10vw, 4rem)" style={{ overflowWrap: 'anywhere' }}>
          {view.message(state)}
        </Title>
        {round !== null && (
          <Text fz="clamp(1.25rem, 6vw, 2rem)">
            {round} / {ROUNDS_PER_SET}
          </Text>
        )}
        {view.hint !== null && <Text fz="lg">{view.hint}</Text>}
        {bestRows.map(([label, value]) =>
          value === null ? null : (
            <Text key={label} fw={600}>
              {label}: {value} ms
            </Text>
          ),
        )}
      </Stack>
      {state.phase === 'idle' && (
        <Button size="xl" fullWidth maw={360} mx="auto" onPointerDown={(event) => event.stopPropagation()} onClick={onStart}>
          スタート
        </Button>
      )}
    </Box>
  )
}
