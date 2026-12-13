// 全体順位（仕様 12 章）。/api/score は差し替え、Worker・Durable Object は動かさない（CF_PLUGIN=off の vite preview）。
// 100ms 未満の回を含むセットは送らないので、合図から REACTION_DELAY_MS 待って押す。
import type { Page, Route } from '@playwright/test'
import { MIN_PLAUSIBLE_MS } from '../src/ranking'
import { contrast, expect, fixRandom, playSet, STUB_COMMENT, test } from './fixtures'

/** 合図から押すまで待つ長さ。MIN_PLAUSIBLE_MS より長くし、どの回も送れる記録にする */
const REACTION_DELAY_MS = MIN_PLAUSIBLE_MS + 100
const RANK_TEXT = '全体順位 123 位 / 4,567 セット（上位 3%）'

const ranking = (page: Page) => page.getByTestId('ranking')
const rankingLoading = (page: Page) => page.getByTestId('ranking-loading')
const commentText = (page: Page) => page.getByTestId('ai-comment')

/** /api/score の差し替えを、fixtures の既定から handler に替える */
async function routeScore(page: Page, handler: (route: Route) => Promise<void>): Promise<void> {
  await page.unroute('**/api/score')
  await page.route('**/api/score', handler)
}

const fulfillScore = (rank: number, total: number) => (route: Route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rank, total }) })

/** release() まで返事を止める */
async function holdScore(page: Page, respond: (route: Route) => Promise<void>): Promise<() => void> {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await routeScore(page, async (route) => {
    await gate
    await respond(route)
  })
  return release
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth, '横スクロールが出ない').toBeLessThanOrEqual(clientWidth)
}

/** 結果画面のほかの部分（見出し・平均・最速・記録・AI のひとこと・もう一度）が普段どおり出ている */
async function expectResultScreenIntact(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: '結果' })).toBeVisible()
  await expect(page.getByText(/^平均: \d+ ms$/)).toBeVisible()
  await expect(page.getByText(/^最速: \d+ ms$/)).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(5)
  await expect(commentText(page)).toHaveText(STUB_COMMENT)
  await expect(page.getByRole('button', { name: 'もう一度' })).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await fixRandom(page, 0)
})

test.describe('375×812（縦）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('セットが終わると 1 回だけ記録を送り、平均・最速のすぐ下に全体順位が出る', async ({ page, playArea, press, hasTouch }) => {
    const bodies: unknown[] = []
    await routeScore(page, async (route) => {
      bodies.push(route.request().postDataJSON())
      await fulfillScore(123, 4567)(route)
    })
    await page.goto('/')
    const { times } = await playSet(page, playArea, press, hasTouch, REACTION_DELAY_MS)

    await expect(ranking(page)).toHaveText(RANK_TEXT)
    await expect(ranking(page)).toBeInViewport()
    // 送るのは 5 回の記録だけ（名前・平均などは送らない）
    expect(bodies).toEqual([{ times }])
    const top = async (selector: ReturnType<Page['getByTestId']>) => (await selector.boundingBox())?.y ?? Number.NaN
    expect(await top(ranking(page))).toBeGreaterThan(await top(page.getByText(/^最速: \d+ ms$/)))
    expect(await top(ranking(page))).toBeLessThan(await top(page.getByTestId('ai-comment-card')))
    await expectResultScreenIntact(page)
    await expectNoHorizontalScroll(page)
  })

  test('返事を待つ間は「順位を計算中…」、届くと同じ場所に順位が出る（読み上げの領域は同じ要素）', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdScore(page, fulfillScore(123, 4567))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch, REACTION_DELAY_MS)

    await expect(rankingLoading(page)).toHaveText('順位を計算中…')
    await expect(ranking(page)).toHaveCount(0)
    const region = page.locator('[aria-live="polite"]', { has: rankingLoading(page) })
    await expect(region).toHaveCount(0) // 読み込み中の文言は読み上げの領域の外
    // 結果のパネルは縦の中央に置くので、AI のひとことが届くと全体が動く。届いてから測る
    await expect(commentText(page)).toBeVisible()
    const before = await rankingLoading(page).boundingBox()
    const cardBefore = await page.getByTestId('ai-comment-card').boundingBox()

    release()

    await expect(ranking(page)).toHaveText(RANK_TEXT)
    await expect(rankingLoading(page)).toHaveCount(0)
    const after = await ranking(page).boundingBox()
    // 届いても行の位置と高さは変わらず、下の AI のひとことも動かない
    expect(after?.y).toBe(before?.y)
    expect(after?.height).toBe(before?.height)
    expect((await page.getByTestId('ai-comment-card').boundingBox())?.y).toBe(cardBefore?.y)
    await expect(page.locator('[aria-live="polite"]', { has: ranking(page) })).toHaveCount(1)
  })

  test('大きな数でも 375px で横スクロールが出ない', async ({ page, playArea, press, hasTouch }) => {
    await routeScore(page, fulfillScore(123_456, 9_876_543))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch, REACTION_DELAY_MS)
    await expect(ranking(page)).toHaveText('全体順位 123,456 位 / 9,876,543 セット（上位 2%）')
    await expectNoHorizontalScroll(page)
  })

  test('全体で最初のセットなら「最初の記録です」', async ({ page, playArea, press, hasTouch }) => {
    await routeScore(page, fulfillScore(1, 1))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch, REACTION_DELAY_MS)
    await expect(ranking(page)).toHaveText('全体順位 1 位（最初の記録です）')
  })
})

const failures: [string, (route: Route) => Promise<void>][] = [
  ['204（順位を止めている）', (route) => route.fulfill({ status: 204 })],
  ['通信の失敗', (route) => route.abort('failed')],
  ['429（回数制限）', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: '{"error":"rate_limited"}' })],
]

for (const [label, respond] of failures) {
  test(`${label}: 順位は出ず（読み込み中も残らない）、結果画面のほかの部分は普段どおり`, async ({ page, playArea, press, hasTouch }) => {
    let calls = 0
    await routeScore(page, async (route) => {
      calls += 1
      await respond(route)
    })
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch, REACTION_DELAY_MS)

    await expect.poll(() => calls).toBe(1)
    await expect(rankingLoading(page)).toHaveCount(0)
    await expect(ranking(page)).toHaveCount(0)
    await expectResultScreenIntact(page)
  })
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`配色 ${colorScheme}`, () => {
    test.use({ colorScheme, viewport: { width: 375, height: 812 } })

    test('読み込み中の文言と順位は、結果のパネルの背景に対して読める濃さ（4.5:1 以上）', async ({ page, playArea, press, hasTouch }) => {
      const release = await holdScore(page, fulfillScore(123, 4567))
      await page.goto('/')
      await playSet(page, playArea, press, hasTouch, REACTION_DELAY_MS)
      const colorsOf = (locator: ReturnType<Page['getByTestId']>) =>
        locator.evaluate((element) => {
          const panel = element.closest('.mantine-Paper-root')
          return { text: getComputedStyle(element).color, panel: panel ? getComputedStyle(panel).backgroundColor : '' }
        })
      const loadingColors = await colorsOf(rankingLoading(page))
      expect(contrast(loadingColors.text, loadingColors.panel), '読み込み中の文言が読める').toBeGreaterThanOrEqual(4.5)
      release()
      await expect(ranking(page)).toBeVisible()
      const readyColors = await colorsOf(ranking(page))
      expect(contrast(readyColors.text, readyColors.panel), '順位が読める').toBeGreaterThanOrEqual(4.5)
    })
  })
}
