/// <reference types="node" />
import { cloudflare, type PluginConfig } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { type ConfigEnv, defineConfig } from 'vite'

// cloudflare(): Vite の開発サーバーとビルドで worker/index.ts と静的アセットを一緒に扱う（wrangler.jsonc を読む）。
// 次のときは使わない:
// - vitest: Worker の実行環境を起動しない（テストは env を差し替えて node で動かす）
// - CF_PLUGIN=off: E2E や CI で dev/preview を起こすとき。wrangler.jsonc の ai.remote: true は
//   Cloudflare の認証情報を要求するため。この場合 /api/comment は無く、画面にコメントは出ない
const isVitest = process.env.VITEST !== undefined
const isCloudflareOff = process.env.CF_PLUGIN === 'off'

/**
 * 開発サーバー（npm run dev = vite dev）でだけ足す var。本物の Workers AI を呼ばず（課金されない）、
 * Worker は決まった文を返す（worker/index.ts の AI_STUB）。ビルド（本番に出すもの）には入らない。
 * 本物の AI を試したいときは .dev.vars に AI_STUB=false を書く（.dev.vars は vars を上書きする）
 */
export const DEV_ONLY_VARS = { AI_STUB: 'true' } as const

/** cloudflare() に渡す設定。vite dev のときだけ var を足し、build・preview では何も変えない */
export function cloudflareOptions({ command, isPreview }: Pick<ConfigEnv, 'command' | 'isPreview'>): PluginConfig {
  if (command !== 'serve' || isPreview) return {}
  return { config: (worker) => ({ vars: { ...worker.vars, ...DEV_ONLY_VARS } }) }
}

export default defineConfig((env) => ({
  plugins: isVitest || isCloudflareOff ? [react()] : [react(), cloudflare(cloudflareOptions(env))],
}))
