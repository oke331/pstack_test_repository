import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 静的アセットの応答ヘッダー（Workers Static Assets の _headers）。
// frame-ancestors は meta の CSP では効かないため、応答ヘッダーで付ける（仕様 10 章）。
const headersFile = new URL('../public/_headers', import.meta.url)

/** _headers を「パス → ヘッダー行」に分ける（空行・コメントは捨てる） */
function parseHeaders(text: string): ReadonlyMap<string, readonly string[]> {
  const rules = new Map<string, string[]>()
  let current: string[] | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd()
    if (line.trim() === '' || line.trim().startsWith('#')) continue
    if (!/^\s/.test(line)) {
      current = []
      rules.set(line.trim(), current)
    } else if (current !== null) {
      current.push(line.trim())
    }
  }
  return rules
}

describe('public/_headers', () => {
  const rules = parseHeaders(readFileSync(headersFile, 'utf8'))
  const all = rules.get('/*') ?? []

  it('すべてのパスで、ほかのサイトへの埋め込みを禁じる CSP ヘッダーを付ける', () => {
    expect(all).toContain("Content-Security-Policy: frame-ancestors 'none'")
  })

  it('frame-ancestors を知らない古いブラウザ向けに X-Frame-Options: DENY も付ける', () => {
    expect(all).toContain('X-Frame-Options: DENY')
  })

  it('ヘッダーの CSP は frame-ancestors だけにする（ほかの指令は index.html の meta が正本）', () => {
    const csp = all.filter((h) => h.startsWith('Content-Security-Policy:'))
    expect(csp).toEqual(["Content-Security-Policy: frame-ancestors 'none'"])
  })
})
