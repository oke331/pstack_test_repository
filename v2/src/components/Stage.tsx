import { Box, Button, Stack, Text, Title } from '@mantine/core'
import { ROUNDS_PER_SET } from '../logic'
import type { GameState, Phase } from '../logic'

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
  readonly onStart: () => void
}

export function Stage({ state, onStart }: StageProps) {
  const view = VIEWS[state.phase]
  const round = view.round(state)
  return (
    <Box
      mih="100dvh"
      p="md"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        background: view.background,
        color: view.color,
      }}
    >
      <Stack align="center" gap="lg" maw="100%">
        <Stack align="center" gap="xs" aria-live="polite">
          <Title order={1} fz="clamp(2rem, 10vw, 4rem)" style={{ overflowWrap: 'anywhere' }}>
            {view.message(state)}
          </Title>
          {round !== null && (
            <Text fz="clamp(1.25rem, 6vw, 2rem)">
              {round} / {ROUNDS_PER_SET}
            </Text>
          )}
          {view.hint !== null && <Text fz="lg">{view.hint}</Text>}
        </Stack>
        {state.phase === 'idle' && (
          <Button size="xl" onPointerDown={(event) => event.stopPropagation()} onClick={onStart}>
            スタート
          </Button>
        )}
      </Stack>
    </Box>
  )
}
