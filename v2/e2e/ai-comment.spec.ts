// AI コメント欄の見え方（仕様 9.1）。/api/comment は差し替え、本物の AI は呼ばない。
// 返事を手元で止めておき、「考えています」のカード → コメントのカードの順に出ることを確かめる。
import type { Page, Route } from '@playwright/test'
import { COMMENT_LABELS } from '../src/comment-labels'
import { MAX_COMMENT_LENGTH } from '../worker/comment-text'
import { contrast, expect, fixRandom, playSet, test } from './fixtures'

/** 実測した長さに近い 3 行（仕様 9.2。実測の最大は 118 文字） */
const COMMENT = [
  '良い点：2回目の240 msが最速で、全体の中でいちばん速い反応でした。',
  '課題：3回目の520 msだけ遅く、最速との差が280 msまで開いています。',
  '次の一手：合図を予想して先に動かず、色が変わるのを見てから押しましょう。',
].join('\n')
/** 区切りのない長い文（上限の長さ）。375px でも横にはみ出さないこと */
const LONG_UNBROKEN_COMMENT = 'A'.repeat(MAX_COMMENT_LENGTH)

/** 返事を release() まで止める /api/comment の差し替え。fixtures の差し替えより後に登録するので、こちらが先に使われる */
async function holdComment(page: Page, respond: (route: Route) => Promise<void>): Promise<() => void> {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.unroute('**/api/comment')
  await page.route('**/api/comment', async (route) => {
    await gate
    await respond(route)
  })
  return release
}

const fulfillComment = (comment: string) => (route: Route) =>
  route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ comment }) })

const card = (page: Page) => page.getByTestId('ai-comment-card')
const loading = (page: Page) => page.getByTestId('ai-comment-loading')
const commentText = (page: Page) => page.getByTestId('ai-comment')

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(scrollWidth, '横スクロールが出ない').toBeLessThanOrEqual(clientWidth)
}

/** 要素の上端（ページ基準） */
async function topOf(page: Page, locator: ReturnType<Page['getByTestId']>): Promise<number> {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('要素が描画されていない')
  return box.y + (await page.evaluate(() => window.scrollY))
}

test.beforeEach(async ({ page }) => {
  await fixRandom(page, 0)
})

test.describe('375×812（縦）', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('返事を待つ間は「考えています」のカード、届いたらラベル付きのカードに替わる', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdComment(page, fulfillComment(COMMENT))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch)

    await expect(loading(page)).toBeVisible()
    await expect(loading(page)).toContainText('AI がコメントを考えています…')
    await expect(commentText(page)).toHaveCount(0)
    await expect(card(page)).toBeInViewport()
    await expectNoHorizontalScroll(page)

    release()

    await expect(commentText(page)).toHaveText(COMMENT)
    await expect(loading(page)).toHaveCount(0)
    await expect(card(page).getByText('AI からのひとこと', { exact: true })).toBeVisible()
    // 3 行は行ごとに改行して見せ、先頭のラベルは太字
    await expect(commentText(page).locator('strong')).toHaveText([...COMMENT_LABELS])
    expect(await commentText(page).evaluate((el) => el.textContent)).toBe(COMMENT)
    expect(await commentText(page).evaluate((el) => getComputedStyle(el).whiteSpace)).toBe('pre-line')
    // 3 行のカード全体が、スクロールしなくても見える位置（平均・最速のすぐ下、記録の一覧より上）にある
    await expect(card(page)).toBeInViewport({ ratio: 1 })
    expect(await topOf(page, card(page))).toBeGreaterThan(await topOf(page, page.getByText(/^最速: \d+ ms$/)))
    expect(await topOf(page, card(page))).toBeLessThan(await topOf(page, page.getByRole('listitem').first()))
    await expectNoHorizontalScroll(page)
  })

  test('読み上げの領域はひとつで、読み込み中から同じ領域に本文が入る', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdComment(page, fulfillComment(COMMENT))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch)
    await expect(loading(page)).toBeVisible()
    const region = page.locator('[aria-live="polite"]', { has: loading(page) })
    await expect(region).toHaveCount(1)
    await region.evaluate((element) => {
      ;(window as unknown as { __region: Element }).__region = element
    })

    release()

    await expect(commentText(page)).toHaveText(COMMENT)
    const same = await commentText(page).evaluate((element) => {
      const kept = (window as unknown as { __region: Element }).__region
      return kept.isConnected && kept.contains(element)
    })
    expect(same, '本文は最初からある同じ aria-live の領域に入る').toBe(true)
  })

  test('AI 停止中（204）なら、待ったあとにカードは何も残らない（AC-9）', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdComment(page, (route) => route.fulfill({ status: 204 }))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch)
    await expect(loading(page)).toBeVisible()

    release()

    await expect(card(page)).toHaveCount(0)
    await expect(commentText(page)).toHaveCount(0)
    await expect(page.getByText(/^平均: \d+ ms$/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'もう一度' })).toBeVisible()
  })

  test('通信が切れたら、カードは何も残らない（V-11）', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdComment(page, (route) => route.abort('failed'))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch)
    await expect(loading(page)).toBeVisible()

    release()

    await expect(card(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'もう一度' })).toBeVisible()
  })

  test('区切りのない長いコメントでも横スクロールが出ない（V-9）', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdComment(page, fulfillComment(LONG_UNBROKEN_COMMENT))
    release()
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch)
    await expect(commentText(page)).toHaveText(LONG_UNBROKEN_COMMENT)
    await expectNoHorizontalScroll(page)
  })
})

test.describe('横向き（667×375）', () => {
  test.use({ viewport: { width: 667, height: 375 } })

  test('コメントのカードが出て、横スクロールが出ない', async ({ page, playArea, press, hasTouch }) => {
    const release = await holdComment(page, fulfillComment(COMMENT))
    await page.goto('/')
    await playSet(page, playArea, press, hasTouch)
    await expect(loading(page)).toBeVisible()
    await expectNoHorizontalScroll(page)
    release()
    await expect(commentText(page)).toHaveText(COMMENT)
    await expectNoHorizontalScroll(page)
  })
})

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`配色 ${colorScheme}`, () => {
    test.use({ colorScheme, viewport: { width: 375, height: 812 } })

    test('カードは周りと違う色で、ラベルと本文は背景に対して読める濃さ（4.5:1 以上）', async ({ page, playArea, press, hasTouch }) => {
      await page.goto('/')
      await playSet(page, playArea, press, hasTouch)
      await expect(commentText(page)).toBeVisible()
      const colors = await card(page).evaluate((element) => {
        const label = element.querySelector('p')
        const text = element.querySelector('[data-testid="ai-comment"]')
        const panel = element.parentElement?.closest('.mantine-Paper-root')
        return {
          card: getComputedStyle(element).backgroundColor,
          panel: panel ? getComputedStyle(panel).backgroundColor : '',
          label: label ? getComputedStyle(label).color : '',
          text: text ? getComputedStyle(text).color : '',
        }
      })
      expect(contrast(colors.card, colors.panel), 'カードの背景が結果のパネルと区別できる').toBeGreaterThan(1.1)
      expect(contrast(colors.label, colors.card), 'ラベルが読める').toBeGreaterThanOrEqual(4.5)
      expect(contrast(colors.text, colors.card), '本文が読める').toBeGreaterThanOrEqual(4.5)
    })
  })
}
