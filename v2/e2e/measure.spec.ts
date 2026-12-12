// 計測と1セットの流れ（V-2・V-4・V-5・V-6・V-11）。event.timeStamp を使うので偽の時計は入れず、
// Math.random を 0 に固定（待機 1000ms）して実時間で合図を待つ。
import {
  expect,
  expectPhase,
  fixRandom,
  parseMs,
  playSet,
  pressButton,
  readLabeledMs,
  ROUNDS_PER_SET,
  roundLabel,
  stageHeading,
  STORAGE_KEY,
  STUB_COMMENT,
  test,
} from './fixtures'

/** 状態が変わらないことを確かめるときの待ち時間 */
const SETTLE_MS = 300

test.beforeEach(async ({ page }) => {
  await fixRandom(page, 0)
})

test('V-2 合図の後に押すと正の整数ミリ秒が出る', async ({ page, playArea, press, hasTouch }) => {
  await page.goto('/')
  await expectPhase(playArea, 'idle')
  await pressButton(page, 'スタート', hasTouch)
  await expectPhase(playArea, 'waiting')
  await expectPhase(playArea, 'go')
  await press()
  await expectPhase(playArea, 'roundResult')
  const ms = parseMs(await stageHeading(page).innerText())
  expect(Number.isInteger(ms)).toBe(true)
  expect(ms).toBeGreaterThan(0)
  await expect(roundLabel(page, 1)).toBeVisible()
})

test('V-4 5 回計ると、平均（四捨五入）と最速が記録と一致する', async ({ page, playArea, press, hasTouch }) => {
  await page.goto('/')
  const { times } = await playSet(page, playArea, press, hasTouch)
  expect(times).toHaveLength(ROUNDS_PER_SET)
  for (const ms of times) expect(ms).toBeGreaterThan(0)
  const average = Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length)
  expect(await readLabeledMs(page, '平均')).toBe(average)
  expect(await readLabeledMs(page, '最速')).toBe(Math.min(...times))
})

test('V-5 セット終了後にリロードするとベスト記録が出る', async ({ page, playArea, press, hasTouch }) => {
  await page.goto('/')
  await expect(page.getByText(/^ベスト/)).toHaveCount(0)
  await playSet(page, playArea, press, hasTouch)
  const average = await readLabeledMs(page, '平均')
  const fastest = await readLabeledMs(page, '最速')
  // 初回なので、ベストは今回の記録そのもの
  expect(await readLabeledMs(page, 'ベスト平均')).toBe(average)
  expect(await readLabeledMs(page, 'ベスト最速')).toBe(fastest)
  const saved = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY)
  expect(JSON.parse(saved ?? 'null')).toEqual({ bestAverage: average, bestSingle: fastest })

  await page.reload()
  await expectPhase(playArea, 'idle')
  expect(await readLabeledMs(page, 'ベスト平均')).toBe(average)
  expect(await readLabeledMs(page, 'ベスト最速')).toBe(fastest)
})

test('V-5 保存済みより遅いセットではベストが変わらない', async ({ page, playArea, press, hasTouch }) => {
  await page.addInitScript((key) => {
    window.localStorage.setItem(key, JSON.stringify({ bestAverage: 1, bestSingle: 1 }))
  }, STORAGE_KEY)
  await page.goto('/')
  expect(await readLabeledMs(page, 'ベスト平均')).toBe(1)
  await playSet(page, playArea, press, hasTouch)
  expect(await readLabeledMs(page, 'ベスト平均')).toBe(1)
  expect(await readLabeledMs(page, 'ベスト最速')).toBe(1)
})

test('V-6「もう一度」で 1 / 5 に戻る', async ({ page, playArea, press, hasTouch }) => {
  await page.goto('/')
  await playSet(page, playArea, press, hasTouch)
  await expect(page.getByTestId('ai-comment')).toBeVisible()
  const again = page.getByRole('button', { name: 'もう一度' })
  if (hasTouch) await again.tap()
  else await again.click()
  await expectPhase(playArea, 'waiting')
  await expect(roundLabel(page, 1)).toBeVisible()
  await expect(page.getByTestId('ai-comment')).toHaveCount(0)
})

test('結果画面でボタン以外を押しても新しいセットは始まらず、「もう一度」で始まる', async ({ page, playArea, press, hasTouch }) => {
  await page.goto('/')
  await playSet(page, playArea, press, hasTouch)
  await press()
  await page.waitForTimeout(SETTLE_MS)
  await expectPhase(playArea, 'finished')
  await expect(page.getByRole('heading', { name: '結果' })).toBeVisible()
  await pressButton(page, 'もう一度', hasTouch)
  await expectPhase(playArea, 'waiting')
  await expect(roundLabel(page, 1)).toBeVisible()
})

test('AI コメントが届けば結果画面に出る（/api/comment は差し替え）', async ({ page, playArea, press, hasTouch }) => {
  const requests: unknown[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/comment')) requests.push(request.postDataJSON())
  })
  await page.goto('/')
  const { times } = await playSet(page, playArea, press, hasTouch)
  await expect(page.getByTestId('ai-comment')).toHaveText(STUB_COMMENT)
  // 1 セットにつき 1 回だけ、記録の数値だけを送る
  expect(requests).toHaveLength(1)
  expect(requests[0]).toEqual({
    times,
    average: await readLabeledMs(page, '平均'),
    fastest: await readLabeledMs(page, '最速'),
  })
})

test('V-11 AI の呼び出しが失敗しても結果画面は通常どおり', async ({ page, playArea, press, hasTouch }) => {
  await page.unroute('**/api/comment')
  await page.route('**/api/comment', (route) => route.abort('failed'))
  const failed = page.waitForEvent('requestfailed', (request) => request.url().endsWith('/api/comment'))
  await page.goto('/')
  await playSet(page, playArea, press, hasTouch)
  await failed
  await expect(page.getByRole('heading', { name: '結果' })).toBeVisible()
  await expect(page.getByText(/^平均: \d+ ms$/)).toBeVisible()
  await expect(page.getByText(/^最速: \d+ ms$/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'もう一度' })).toBeVisible()
  await expect(page.getByTestId('ai-comment')).toHaveCount(0)
  // 失敗したら「考えています」のカードも消え、カードは何も残らない
  await expect(page.getByTestId('ai-comment-loading')).toHaveCount(0)
  await expect(page.getByTestId('ai-comment-card')).toHaveCount(0)
})
