// CSP（index.html の meta、#33）。本番ビルドで効いていて、遊んでも違反が出ないことを確かめる。
// 違反が無いことはどのテストでも fixtures の cspViolations が確かめる。ここではその検出器自体が働くことも確かめる。
import { expect, expectPhase, fixRandom, playSet, test } from './fixtures'

/** 安全のために外せない指令。値を変えるときは仕様と index.html の説明も見直す */
const REQUIRED_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "connect-src 'self'",
]

test('本番ビルドのページに CSP の meta があり、インラインのスクリプトを許していない', async ({ page }) => {
  await page.goto('/')
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  const directives = (policy ?? '').split(';').map((directive) => directive.trim())
  for (const directive of REQUIRED_DIRECTIVES) expect(directives).toContain(directive)
})

test('違反の検出器が働く: インラインのスクリプトは止められ、違反として記録される', async ({ page, cspViolations }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const script = document.createElement('script')
    script.textContent = 'window.__inlineRan = true'
    document.head.append(script)
  })
  await expect.poll(() => cspViolations.length).toBeGreaterThan(0)
  expect(cspViolations[0]).toMatch(/^script-src/)
  expect(await page.evaluate(() => (window as unknown as { __inlineRan?: boolean }).__inlineRan)).toBeUndefined()
  // この試験で起こした違反は、終わりの「違反なし」の確認から外す
  cspViolations.length = 0
})

test('1 セット遊び AI コメントが出るまで、CSP 違反が出ない', async ({ page, playArea, press, hasTouch, cspViolations }) => {
  await fixRandom(page, 0)
  await page.goto('/')
  await playSet(page, playArea, press, hasTouch)
  await expect(page.getByTestId('ai-comment')).toBeVisible()
  await expectPhase(playArea, 'finished')
  expect(cspViolations).toEqual([])
})
