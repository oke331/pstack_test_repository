// スマホ最適化（V-12）。タップだけで遊べること、2 本指・連打・長押し・拡大の対策を確かめる。
// タップの試験はタッチ端末のプロジェクト（webkit-iphone・pixel）だけで動かす。CSS の試験は全プロジェクトで動かす。
import { expect, expectPhase, fixRandom, playSet, roundLabel, ROUNDS_PER_SET, test } from './fixtures'

/** 状態が変わらないことを確かめるときの待ち時間 */
const SETTLE_MS = 300

test.describe('V-12 タップ操作', () => {
  test.beforeEach(async ({ page, hasTouch }) => {
    test.skip(!hasTouch, 'タッチ端末のプロジェクトだけで試す')
    await fixRandom(page, 0)
  })

  test('タップだけで 1 セット遊べ、もう一度も押せる', async ({ page, playArea, press, hasTouch }) => {
    await page.goto('/')
    const { times } = await playSet(page, playArea, press, hasTouch)
    expect(times).toHaveLength(ROUNDS_PER_SET)
    await page.getByRole('button', { name: 'もう一度' }).tap()
    await expectPhase(playArea, 'waiting')
    await expect(roundLabel(page, 1)).toBeVisible()
  })

  test('「スタート」のタップは 1 回の START になる（画面全体のハンドラーと二重にならない）', async ({ page, playArea }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'スタート' }).tap()
    await expectPhase(playArea, 'waiting')
    await expect(roundLabel(page, 1)).toBeVisible()
  })

  test('「遊び方」をタップしても始まらない（読む・スクロールするための操作）', async ({ page, playArea }) => {
    await page.goto('/')
    await expectPhase(playArea, 'idle')
    await page.getByRole('list').tap()
    await page.getByRole('heading', { level: 2, name: '遊び方' }).tap()
    await page.waitForTimeout(SETTLE_MS)
    await expectPhase(playArea, 'idle')
    // 対照: 遊び方の外（見出し）をタップすれば始まる
    await page.getByRole('heading', { level: 1 }).tap()
    await expectPhase(playArea, 'waiting')
  })

  test('合図での 1 タップは 1 回だけ計測する', async ({ page, playArea, press }) => {
    await page.goto('/')
    await press()
    await expectPhase(playArea, 'go')
    await press()
    await expectPhase(playArea, 'roundResult')
    await page.waitForTimeout(SETTLE_MS)
    await expectPhase(playArea, 'roundResult')
    await expect(roundLabel(page, 1)).toBeVisible()
  })

  test('合図での連打でも記録は 1 回分しか増えない', async ({ page, playArea, press }) => {
    await page.goto('/')
    await press()
    await expectPhase(playArea, 'go')
    // 1 打目で計測（roundResult）、2 打目で次の回の待機へ。1 打が 2 回分に数えられると 2 打目がフライングになる
    await press()
    await press()
    await expectPhase(playArea, 'waiting')
    await expect(roundLabel(page, 2)).toBeVisible()
  })

  test('2 本目の指（isPrimary: false）は無視する', async ({ page, playArea, press }) => {
    const secondFinger = async (): Promise<void> => {
      await playArea.dispatchEvent('pointerdown', { isPrimary: false, pointerType: 'touch', pointerId: 2 })
    }
    await page.goto('/')
    await secondFinger()
    await page.waitForTimeout(SETTLE_MS)
    await expectPhase(playArea, 'idle')

    await press()
    await expectPhase(playArea, 'waiting')
    // 待機中の 2 本目はフライングにならない
    await secondFinger()
    await expectPhase(playArea, 'go')
    // 合図の後の 2 本目は計測しない
    await secondFinger()
    await page.waitForTimeout(SETTLE_MS)
    await expectPhase(playArea, 'go')
    await press()
    await expectPhase(playArea, 'roundResult')
    await expect(roundLabel(page, 1)).toBeVisible()
    // 対照: 同じ方法で送った 1 本目（isPrimary: true）は受け付ける＝送り方自体は効いている
    await playArea.dispatchEvent('pointerdown', { isPrimary: true, pointerType: 'touch', pointerId: 1 })
    await expectPhase(playArea, 'waiting')
    await expect(roundLabel(page, 2)).toBeVisible()
  })
})

test.describe('V-12 拡大・長押し・文字選択の対策', () => {
  test('タップ領域に touch-action・user-select・touch-callout・overscroll-behavior が付いている', async ({ page, playArea }) => {
    await page.goto('/')
    await expectPhase(playArea, 'idle')
    const styles = await playArea.evaluate((element) => {
      const style = getComputedStyle(element)
      const userSelect = style.userSelect || style.getPropertyValue('-webkit-user-select')
      return {
        touchAction: style.touchAction,
        userSelect,
        overscrollBehavior: style.overscrollBehaviorY,
        calloutSupported: CSS.supports('-webkit-touch-callout', 'none'),
        touchCallout: style.getPropertyValue('-webkit-touch-callout'),
      }
    })
    expect(styles.touchAction).toBe('manipulation')
    expect(styles.userSelect).toBe('none')
    expect(styles.overscrollBehavior).toBe('none')
    // -webkit-touch-callout は WebKit（iOS）だけが解釈する
    if (styles.calloutSupported) expect(styles.touchCallout).toBe('none')
  })

  test('ピンチでの拡大は禁止しない（viewport に user-scalable=no・maximum-scale が無い）', async ({ page }) => {
    await page.goto('/')
    const content = (await page.locator('meta[name="viewport"]').getAttribute('content')) ?? ''
    expect(content).toContain('viewport-fit=cover')
    expect(content).not.toMatch(/user-scalable\s*=\s*(no|0)/)
    expect(content).not.toMatch(/maximum-scale/)
  })

  test('文字の上をダブルクリックしても選択されない', async ({ page, playArea }) => {
    await page.goto('/')
    await expectPhase(playArea, 'idle')
    // 単語選択の操作。押すたびにゲームは進む（START → フライング）が、ここでは選択範囲だけを見る
    await page.getByRole('heading', { level: 1 }).dblclick()
    const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selected).toBe('')
  })
})
