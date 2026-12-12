// 動く環境の違い（V-7 localStorage なし・V-8 ダーク配色・V-9 375px 幅）。
import type { Page } from '@playwright/test'
import { expect, expectPhase, fixRandom, playSet, roundLabel, ROUNDS_PER_SET, test } from './fixtures'

test.describe('V-7 localStorage が使えない', () => {
  test.beforeEach(async ({ page }) => {
    await fixRandom(page, 0)
    // プライベートモードやストレージ禁止の設定を模す。参照した時点で例外を投げる
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('localStorage is disabled', 'SecurityError')
        },
      })
    })
  })

  test('ゲームが最後まで動き、もう一度も遊べる', async ({ page, playArea, press, hasTouch }) => {
    await page.goto('/')
    await expectPhase(playArea, 'idle')
    await expect(page.getByText(/^ベスト/)).toHaveCount(0)
    const { times } = await playSet(page, playArea, press, hasTouch)
    expect(times).toHaveLength(ROUNDS_PER_SET)
    await expect(page.getByText(/^平均: \d+ ms$/)).toBeVisible()
    await expect(page.getByText(/^最速: \d+ ms$/)).toBeVisible()
    await press()
    await expectPhase(playArea, 'waiting')
    await expect(roundLabel(page, 1)).toBeVisible()
  })
})

/** 相対輝度（0 = 黒、1 = 白）。getComputedStyle の rgb()/rgba() を読む */
async function luminanceOf(page: Page, selector: string, property: 'backgroundColor' | 'color'): Promise<number> {
  const value = await page.locator(selector).evaluate((element, prop) => getComputedStyle(element)[prop], property)
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value)
  if (match === null) throw new Error(`色を読めない: ${value}`)
  const [r, g, b] = match.slice(1, 4).map((channel) => {
    const c = Number(channel) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test.describe('V-8 OS の配色に追従する', () => {
  test.describe('ダーク', () => {
    test.use({ colorScheme: 'dark' })
    test('ダークの配色で開く', async ({ page, playArea }) => {
      await page.goto('/')
      await expectPhase(playArea, 'idle')
      await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark')
      expect(await luminanceOf(page, 'body', 'backgroundColor')).toBeLessThan(0.1)
      expect(await luminanceOf(page, 'body', 'color')).toBeGreaterThan(0.5)
    })
  })

  test.describe('ライト', () => {
    test.use({ colorScheme: 'light' })
    test('ライトの配色で開く', async ({ page, playArea }) => {
      await page.goto('/')
      await expectPhase(playArea, 'idle')
      await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light')
      expect(await luminanceOf(page, 'body', 'backgroundColor')).toBeGreaterThan(0.8)
      expect(await luminanceOf(page, 'body', 'color')).toBeLessThan(0.1)
    })
  })
})

test.describe('V-9 画面幅 375px', () => {
  test.use({ viewport: { width: 375, height: 667 } })

  async function expectNoHorizontalScroll(page: Page, where: string): Promise<void> {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(scrollWidth, `${where}: 横スクロールが出ない`).toBeLessThanOrEqual(clientWidth)
  }

  test('一通り遊んでも横スクロールが出ない', async ({ page, playArea, press, hasTouch }) => {
    await fixRandom(page, 0)
    await page.addInitScript(() => {
      // 長い数字でも崩れないことを確かめるため、桁の多いベスト記録を入れておく
      window.localStorage.setItem('reaction-game:best', JSON.stringify({ bestAverage: 123456789, bestSingle: 987654321 }))
    })
    await page.goto('/')
    await expectPhase(playArea, 'idle')
    await expectNoHorizontalScroll(page, 'idle')

    // フライング（待機は 1000ms。直後に押す）
    await page.getByRole('button', { name: 'スタート' }).click()
    await expectPhase(playArea, 'waiting')
    await expectNoHorizontalScroll(page, 'waiting')
    await press()
    await expectPhase(playArea, 'foul')
    await expectNoHorizontalScroll(page, 'foul')
    await press()
    await expectPhase(playArea, 'waiting')
    await expectPhase(playArea, 'go')
    await expectNoHorizontalScroll(page, 'go')
    await press()
    await expectPhase(playArea, 'roundResult')
    await expectNoHorizontalScroll(page, 'roundResult')

    // 新しいセットを最後まで（結果画面）
    await page.reload()
    await playSet(page, playArea, press, hasTouch)
    await expectNoHorizontalScroll(page, 'finished')
  })
})
