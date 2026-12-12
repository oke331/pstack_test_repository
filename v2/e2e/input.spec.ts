// 入力の受け付け条件（仕様 5 章、#33）。右・中クリック、修飾キー付きのキー、結果画面に入った直後の連打を、
// 実際のブラウザのマウス・キーボードで試す。Math.random を 0 に固定（待機 1000ms）して実時間で合図を待つ。
import {
  expect,
  expectPhase,
  fixRandom,
  pressButton,
  RESULT_INPUT_GUARD_MS,
  ROUNDS_PER_SET,
  roundLabel,
  test,
} from './fixtures'

/** 状態が変わらないことを確かめるときの待ち時間 */
const SETTLE_MS = 300
/** play-area の中で、ボタンでない場所 */
const BACKGROUND_POINT = { x: 8, y: 8 }

test.beforeEach(async ({ page }) => {
  await fixRandom(page, 0)
})

test('右・中クリックは START にも PRESS にもならない（ボタンでも画面でも）', async ({ page, playArea, press, hasTouch }) => {
  await page.goto('/')
  const startButton = page.getByRole('button', { name: 'スタート' })
  // ブラウザは左ボタン以外で click を出さない（出すと START になる）
  await startButton.click({ button: 'right' })
  await startButton.click({ button: 'middle' })
  await page.waitForTimeout(SETTLE_MS)
  await expectPhase(playArea, 'idle')

  await pressButton(page, 'スタート', hasTouch)
  await expectPhase(playArea, 'go')
  await playArea.click({ button: 'right', position: BACKGROUND_POINT })
  await playArea.click({ button: 'middle', position: BACKGROUND_POINT })
  await page.waitForTimeout(SETTLE_MS)
  await expectPhase(playArea, 'go')

  // 対照: 同じ場所の左クリック・タップは計測する
  await press()
  await expectPhase(playArea, 'roundResult')
  await expect(roundLabel(page, 1)).toBeVisible()
})

test('Ctrl / Alt / Meta を押しながらの Space・Enter は入力にならず、Shift は受け付ける', async ({ page, playArea }) => {
  const shortcuts = ['Control+Space', 'Control+Enter', 'Alt+Space', 'Alt+Enter', 'Meta+Space', 'Meta+Enter']
  await page.goto('/')
  await expectPhase(playArea, 'idle')
  for (const keys of shortcuts) await page.keyboard.press(keys)
  await page.waitForTimeout(SETTLE_MS)
  await expectPhase(playArea, 'idle')

  await page.keyboard.press('Shift+Enter')
  await expectPhase(playArea, 'waiting')
  await expectPhase(playArea, 'go')
  for (const keys of shortcuts) await page.keyboard.press(keys)
  await page.waitForTimeout(SETTLE_MS)
  await expectPhase(playArea, 'go')

  await page.keyboard.press('Shift+Space')
  await expectPhase(playArea, 'roundResult')
})

test('最終回の後すぐ Space をもう一度押しても結果画面は消えず、少し待てば Space で始まる', async ({ page, playArea }) => {
  await page.goto('/')
  await page.keyboard.press('Space')
  for (let round = 1; round <= ROUNDS_PER_SET; round += 1) {
    await expectPhase(playArea, 'go')
    await page.keyboard.press('Space')
    if (round === ROUNDS_PER_SET) break
    await expectPhase(playArea, 'roundResult')
    await page.keyboard.press('Space')
  }
  // 最終回の連打: 計測した直後の 2 打目
  await page.keyboard.press('Space')
  await page.waitForTimeout(SETTLE_MS)
  await expectPhase(playArea, 'finished')
  await expect(page.getByRole('heading', { name: '結果' })).toBeVisible()

  await page.waitForTimeout(RESULT_INPUT_GUARD_MS)
  await page.keyboard.press('Space')
  await expectPhase(playArea, 'waiting')
  await expect(roundLabel(page, 1)).toBeVisible()
})
