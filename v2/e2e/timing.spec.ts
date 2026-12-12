// 待機時間の検証（V-1・V-3・V-10）。偽の時計で時間を進める。
// 偽の時計では event.timeStamp が実時間のままなので、ここでは反応時間の値を確かめない（measure.spec.ts で実時間で確かめる）。
import type { Page } from '@playwright/test'
import {
  expect,
  expectPhase,
  fixRandom,
  JUST_BEFORE_MIN_MS,
  PAST_MAX_MS,
  ROUNDS_PER_SET,
  roundLabel,
  stageHeading,
  test,
} from './fixtures'

const CLOCK_START = new Date('2026-01-01T09:00:00')
const CLOCK_PAUSE = new Date('2026-01-01T09:01:00')

/** 偽の時計を入れて開き、時計を止める。以降の時間は runFor でだけ進む */
async function openWithPausedClock(page: Page): Promise<void> {
  await page.clock.install({ time: CLOCK_START })
  await page.goto('/')
  await page.clock.pauseAt(CLOCK_PAUSE)
}

test.describe('V-1 スタートから合図まで 1000〜4000ms', () => {
  // 未固定（本物の乱数）と、待機時間の両端（0 → 1000ms、0.9999 → 3999.7ms）・中央
  const cases: readonly { readonly name: string; readonly random: number | null }[] = [
    { name: 'Math.random 未固定', random: null },
    { name: 'Math.random = 0（最短）', random: 0 },
    { name: 'Math.random = 0.5', random: 0.5 },
    { name: 'Math.random = 0.9999（最長）', random: 0.9999 },
  ]
  for (const { name, random } of cases) {
    test(`${name}: 5 回とも 999ms では待機中、4100ms までに合図`, async ({ page, playArea, press }) => {
      if (random !== null) await fixRandom(page, random)
      await openWithPausedClock(page)
      await page.getByRole('button', { name: 'スタート' }).click()
      for (let round = 1; round <= ROUNDS_PER_SET; round += 1) {
        await expectPhase(playArea, 'waiting')
        await expect(roundLabel(page, round)).toBeVisible()
        await page.clock.runFor(JUST_BEFORE_MIN_MS)
        await expectPhase(playArea, 'waiting')
        await page.clock.runFor(PAST_MAX_MS)
        await expectPhase(playArea, 'go')
        await press()
        if (round < ROUNDS_PER_SET) {
          await expectPhase(playArea, 'roundResult')
          await press()
        }
      }
      await expectPhase(playArea, 'finished')
    })
  }
})

test('V-3 待機中に押すとフライング、回数は進まずやり直し', async ({ page, playArea, press }) => {
  await fixRandom(page, 0)
  await openWithPausedClock(page)
  await page.getByRole('button', { name: 'スタート' }).click()
  await expectPhase(playArea, 'waiting')
  await page.clock.runFor(500)
  await press()
  await expectPhase(playArea, 'foul')
  await expect(stageHeading(page)).toContainText('フライング')
  await expect(roundLabel(page, 1)).toBeVisible()
  // やり直しても同じ回（1 / 5）のまま
  await press()
  await expectPhase(playArea, 'waiting')
  await expect(roundLabel(page, 1)).toBeVisible()
})

test('V-10 フライングの後に元の待機時間が過ぎても合図は出ない', async ({ page, playArea, press }) => {
  await fixRandom(page, 0)
  await openWithPausedClock(page)
  await page.getByRole('button', { name: 'スタート' }).click()
  await expectPhase(playArea, 'waiting')
  await page.clock.runFor(500)
  await press()
  await expectPhase(playArea, 'foul')
  // 元のタイマー（1000ms）も、最長の待機時間も越えて進める
  await page.clock.runFor(PAST_MAX_MS + JUST_BEFORE_MIN_MS)
  await expectPhase(playArea, 'foul')
  await expect(roundLabel(page, 1)).toBeVisible()
  // やり直した回は、新しいタイマーで改めて 1000ms 以上待つ
  await press()
  await expectPhase(playArea, 'waiting')
  await page.clock.runFor(JUST_BEFORE_MIN_MS)
  await expectPhase(playArea, 'waiting')
  await page.clock.runFor(PAST_MAX_MS)
  await expectPhase(playArea, 'go')
})
