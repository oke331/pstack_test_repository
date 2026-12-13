// E2E の共通部品。どのテストでも /api/comment と /api/score を差し替え、ページ内の例外があれば失敗にする。
// 時計（page.clock）は performance.now と requestAnimationFrame を偽装するが event.timeStamp は偽装しない。
// そのため時計は待機時間の検証（V-1・V-3・V-10）だけに使い、計測するテストは Math.random を固定して実時間で待つ。
// 本体の定数は src から import する（値を書き写すと、本体を変えたときにずれる）。
import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { RESULT_INPUT_GUARD_MS } from '../src/input'
import { ROUNDS_PER_SET, type Phase } from '../src/logic'
import { STORAGE_KEY } from '../src/storage'
import { MAX_DELAY_MS, MIN_DELAY_MS } from '../src/timer'

export { RESULT_INPUT_GUARD_MS, ROUNDS_PER_SET, STORAGE_KEY }
/** 待機タイマーの後、合図までに挟む requestAnimationFrame（偽の時計では 16ms ごと）の余裕 */
const FRAME_MARGIN_MS = 100
/** MIN_DELAY_MS の直前。ここまで進めても合図は出ない */
export const JUST_BEFORE_MIN_MS = MIN_DELAY_MS - 1
/** JUST_BEFORE_MIN_MS からここまで進めれば、最長の待機と次のフレームを越える（計 4100ms） */
export const PAST_MAX_MS = MAX_DELAY_MS + FRAME_MARGIN_MS - JUST_BEFORE_MIN_MS

/** 本物と同じ 3 行の形（仕様 9.2） */
export const STUB_COMMENT = [
  '良い点：5回目の240 msが最速です。',
  '課題：1回目が312 msと遅めです。',
  '次の一手：構えを早めに作る。',
].join('\n')
/** /api/score の既定の差し替え（全体順位）。順位を見るテストは e2e/ranking.spec.ts で差し替え直す */
export const STUB_RANKING = { rank: 123, total: 4567 } as const

/** 結果画面の余白など、ボタンでない場所（play-area の左上寄り） */
const BACKGROUND_POINT = { x: 8, y: 8 }

/** CSP 違反をページから受け取る関数の名前（page.exposeFunction） */
const CSP_REPORT_BINDING = '__reportCspViolation'

interface Fixtures {
  /** 画面のボタンでない場所を押す。タッチ端末では tap、それ以外は click */
  press: () => Promise<void>
  playArea: Locator
  pageErrors: Error[]
  /** CSP 違反（securitypolicyviolation）。どのテストでも、終わりに空であることを確かめる */
  cspViolations: string[]
}

export const test = base.extend<Fixtures>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: Error[] = []
      page.on('pageerror', (error) => errors.push(error))
      await use(errors)
      expect(errors.map(String), 'ページ内で例外が起きていない').toEqual([])
    },
    { auto: true },
  ],
  cspViolations: [
    async ({ page }, use) => {
      const violations: string[] = []
      await page.exposeFunction(CSP_REPORT_BINDING, (violation: string) => violations.push(violation))
      await page.addInitScript((binding) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const report = (window as unknown as Record<string, (violation: string) => void>)[binding]
          report?.(`${event.effectiveDirective} ${event.blockedURI}`)
        })
      }, CSP_REPORT_BINDING)
      await use(violations)
      expect(violations, 'CSP 違反が起きていない').toEqual([])
    },
    { auto: true },
  ],
  page: async ({ page }, use) => {
    await page.route('**/api/comment', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ comment: STUB_COMMENT }) }),
    )
    await page.route('**/api/score', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(STUB_RANKING) }),
    )
    await use(page)
  },
  playArea: async ({ page }, use) => {
    await use(page.getByTestId('play-area'))
  },
  press: async ({ playArea, hasTouch }, use) => {
    await use(async () => {
      if (hasTouch) await playArea.tap({ position: BACKGROUND_POINT })
      else await playArea.click({ position: BACKGROUND_POINT })
    })
  },
})

export { expect }

/** Math.random を固定する。0 なら待機時間は MIN_DELAY_MS ちょうど（計測テストを速く・決定的にする） */
export async function fixRandom(page: Page, value: number): Promise<void> {
  await page.addInitScript((fixed) => {
    Math.random = () => fixed
  }, value)
}

export async function expectPhase(playArea: Locator, phase: Phase, timeout?: number): Promise<void> {
  await expect(playArea).toHaveAttribute('data-phase', phase, timeout === undefined ? undefined : { timeout })
}

/** 「n / 5」の表示 */
export function roundLabel(page: Page, round: number): Locator {
  return page.getByText(`${round} / ${ROUNDS_PER_SET}`, { exact: true })
}

/** 状態を伝える大きな見出し（Stage の Title） */
export function stageHeading(page: Page): Locator {
  return page.getByRole('heading', { level: 1 })
}

export function parseMs(text: string): number {
  const match = /^(\d+) ms$/.exec(text.trim())
  if (match === null) throw new Error(`「N ms」の形ではない: ${text}`)
  return Number(match[1])
}

export interface PlayedSet {
  /** 各回の記録。1〜4 回目は roundResult の画面、5 回目は結果画面の一覧から読む */
  readonly times: readonly number[]
}

/** ボタンを押す。タッチ端末では tap、それ以外は click。新しいセットはボタン（「スタート」「もう一度」）かキーでしか始まらない（仕様 5 章） */
export async function pressButton(page: Page, name: 'スタート' | 'もう一度', hasTouch: boolean): Promise<void> {
  const button = page.getByRole('button', { name })
  if (hasTouch) await button.tap()
  else await button.click()
}

/**
 * 実時間で 1 セット遊ぶ（Math.random を固定してから呼ぶこと）。結果画面で終わる。
 * スタートは「スタート」ボタン、以降は画面を押す。
 * reactionDelayMs: 合図から押すまで待つ長さ。全体順位は 100ms 未満の回を含むセットを送らない（src/ranking.ts）ので、
 * 順位を見るテストは MIN_PLAUSIBLE_MS より長く待つ。省略時は待たずにすぐ押す
 */
export async function playSet(
  page: Page,
  playArea: Locator,
  press: () => Promise<void>,
  hasTouch: boolean,
  reactionDelayMs = 0,
): Promise<PlayedSet> {
  await pressButton(page, 'スタート', hasTouch)
  const times: number[] = []
  for (let round = 1; round <= ROUNDS_PER_SET; round += 1) {
    await expectPhase(playArea, 'waiting')
    await expect(roundLabel(page, round)).toBeVisible()
    await expectPhase(playArea, 'go', MAX_DELAY_MS + 2000)
    if (reactionDelayMs > 0) await page.waitForTimeout(reactionDelayMs)
    await press()
    if (round === ROUNDS_PER_SET) break
    await expectPhase(playArea, 'roundResult')
    await expect(roundLabel(page, round)).toBeVisible()
    times.push(parseMs(await stageHeading(page).innerText()))
    await press()
  }
  await expectPhase(playArea, 'finished')
  await expect(page.getByRole('heading', { name: '結果' })).toBeVisible()
  const listed = (await page.getByRole('listitem').allInnerTexts()).map(parseMs)
  expect(listed.slice(0, ROUNDS_PER_SET - 1)).toEqual(times)
  // 結果画面に入った直後は「もう一度」とキーを受けない（仕様 5 章）。呼び出し側がすぐ押せるよう、その時間を待ってから返す
  await page.waitForTimeout(RESULT_INPUT_GUARD_MS)
  return { times: listed }
}

/** 結果画面の「ラベル: N ms」の値 */
export async function readLabeledMs(page: Page, label: string): Promise<number> {
  const text = await page.getByText(new RegExp(`^${label}: \\d+ ms$`)).innerText()
  return parseMs(text.slice(label.length + 2))
}

/** 相対輝度（0 = 黒、1 = 白） */
function luminance(rgb: string): number {
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb)
  if (match === null) throw new Error(`色を読めない: ${rgb}`)
  const [r, g, b] = match.slice(1, 4).map((channel) => {
    const c = Number(channel) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** 2 色のコントラスト比（WCAG）。1〜21 */
export const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
