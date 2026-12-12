import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { WorkerConfig } from '@cloudflare/vite-plugin'
import { cloudflareOptions, DEV_ONLY_VARS } from '../vite.config'

/** プラグインに渡す config が関数なら、wrangler.jsonc 相当の設定に当てた結果を返す */
function customize(options: ReturnType<typeof cloudflareOptions>, worker: Partial<WorkerConfig>) {
  const { config } = options
  if (typeof config !== 'function') return config
  return config(worker as WorkerConfig)
}

describe('vite.config.ts: npm run dev では本物の Workers AI を呼ばない', () => {
  it('開発サーバー（vite dev）では var AI_STUB="true" を足し、他の var は残す', () => {
    const vars = { AI_ENABLED: 'true', AI_DAILY_LIMIT: '2000' }
    const result = customize(cloudflareOptions({ command: 'serve', isPreview: false }), { vars })
    expect(result).toEqual({ vars: { ...vars, AI_STUB: 'true' } })
    expect(DEV_ONLY_VARS).toEqual({ AI_STUB: 'true' })
  })

  it('元の設定オブジェクトは書き換えない', () => {
    const vars = { AI_ENABLED: 'true' }
    customize(cloudflareOptions({ command: 'serve', isPreview: false }), { vars })
    expect(vars).toEqual({ AI_ENABLED: 'true' })
  })

  it.each([
    ['vite build（本番に出すもの）', { command: 'build', isPreview: false }],
    ['vite preview（ビルド結果を使う）', { command: 'serve', isPreview: true }],
  ] as const)('%s では何も足さない', (_label, env) => {
    expect(cloudflareOptions(env)).toEqual({})
  })

  it('本番の設定（wrangler.jsonc）には AI_STUB を書かない', () => {
    const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
    expect(wrangler).not.toMatch(/"AI_STUB"\s*:/)
    expect(wrangler).toMatch(/"AI_ENABLED"\s*:\s*"true"/)
  })
})
