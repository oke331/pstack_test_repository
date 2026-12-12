import { Box, Button, List, Stack, Text, Title } from '@mantine/core'
import { useId, type PointerEvent } from 'react'
import { ROUNDS_PER_SET } from '../logic'
import type { GameState, Phase } from '../logic'
import type { Best } from '../storage'

interface PhaseView {
  readonly background: string
  readonly color: string
  readonly message: (state: GameState) => string
  readonly round: (state: GameState) => number | null
  readonly hint: string | null
  /** 見出しの文字の大きさ。合図（go）だけ大きくして、一目で読めるようにする */
  readonly headlineSize: string
}

const HEADLINE_SIZE = 'clamp(2rem, 10vw, 4rem)'
/** 375px 幅でも「今押して！」が1行に収まる大きさ（5文字 × 16vw = 80vw） */
const GO_HEADLINE_SIZE = 'clamp(3rem, 16vw, 6rem)'

/** idle の画面に出す遊び方。番号付きで、375px の縦画面でも読める短さにする */
const HOW_TO_PLAY: readonly string[] = [
  '「スタート」を押すと、画面が赤くなります',
  '赤のあいだは押さずに待ちます（押すとフライング）',
  '緑になったら、すぐに画面をタップします（PC はクリックか Space / Enter）',
  `${ROUNDS_PER_SET} 回の平均と最速を記録します`,
]

const NO_ROUND = () => null
const NEXT_ROUND = (state: GameState) => state.times.length + 1

const VIEWS: Record<Phase, PhaseView> = {
  idle: {
    background: 'var(--mantine-color-body)',
    color: 'var(--mantine-color-text)',
    message: () => '反応速度ゲーム',
    round: NO_ROUND,
    hint: null,
    headlineSize: HEADLINE_SIZE,
  },
  waiting: {
    background: 'var(--mantine-color-red-filled)',
    color: 'var(--mantine-color-white)',
    message: () => 'まだ待って…',
    round: NEXT_ROUND,
    hint: '緑になったら押してください',
    headlineSize: HEADLINE_SIZE,
  },
  go: {
    background: 'var(--mantine-color-green-filled)',
    color: 'var(--mantine-color-black)',
    message: () => '今押して！',
    round: NEXT_ROUND,
    hint: null,
    headlineSize: GO_HEADLINE_SIZE,
  },
  roundResult: {
    background: 'var(--mantine-color-body)',
    color: 'var(--mantine-color-text)',
    message: (state) => `${state.lastMs ?? 0} ms`,
    round: (state) => state.times.length,
    hint: '画面をタップ（Space / Enter）で次の回へ',
    headlineSize: HEADLINE_SIZE,
  },
  foul: {
    background: 'var(--mantine-color-orange-filled)',
    color: 'var(--mantine-color-black)',
    message: () => 'フライング！',
    round: NEXT_ROUND,
    hint: '緑になる前に押しました。画面をタップ（Space / Enter）でやり直す',
    headlineSize: HEADLINE_SIZE,
  },
  finished: {
    background: 'var(--mantine-color-body)',
    color: 'var(--mantine-color-text)',
    message: () => 'おつかれさま',
    round: NO_ROUND,
    hint: null,
    headlineSize: HEADLINE_SIZE,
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
      <Stack align="center" justify="center" gap="xs" flex={1}>
        {/* 読み上げるのは見出しと回数だけ。補足やベストは毎回読むと「今押して！」の読み上げを遅らせる */}
        <Stack align="center" gap="xs" aria-live="polite">
          <Title order={1} fz={view.headlineSize} style={{ overflowWrap: 'anywhere' }}>
            {view.message(state)}
          </Title>
          {round !== null && (
            <Text fz="clamp(1.25rem, 6vw, 2rem)">
              {round} / {ROUNDS_PER_SET}
            </Text>
          )}
        </Stack>
        {view.hint !== null && <Text fz="lg">{view.hint}</Text>}
        {bestRows.map(([label, value]) =>
          value === null ? null : (
            <Text key={label} fw={600}>
              {label}: {value} ms
            </Text>
          ),
        )}
      </Stack>
      {state.phase === 'idle' && <HowToPlay />}
      {state.phase === 'idle' && (
        <Button size="xl" fullWidth maw={360} mx="auto" onPointerDown={stopPress} onClick={onStart}>
          スタート
        </Button>
      )}
    </Box>
  )
}

/** 画面全体のタップ（App の onPointerDown）に届かせない。ボタンや読むための領域で使う */
const stopPress = (event: PointerEvent) => event.stopPropagation()

/**
 * 遊び方。状態が変わったときの読み上げに混ざらないよう、aria-live の領域の外に置く。
 * 読んだりスクロールしようとして触れただけで始まらないよう、pointerdown を画面全体に届かせない
 */
function HowToPlay() {
  const headingId = useId()
  return (
    <Box component="section" aria-labelledby={headingId} maw={360} w="100%" mx="auto" mb="md" ta="left" onPointerDown={stopPress}>
      <Title id={headingId} order={2} fz="lg" mb={4}>
        遊び方
      </Title>
      <List type="ordered" spacing={4} fz="md">
        {HOW_TO_PLAY.map((step) => (
          <List.Item key={step}>{step}</List.Item>
        ))}
      </List>
    </Box>
  )
}
