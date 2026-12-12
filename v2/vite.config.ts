/// <reference types="node" />
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// cloudflare(): Vite の開発サーバーとビルドで worker/index.ts と静的アセットを一緒に扱う（wrangler.jsonc を読む）。
// 次のときは使わない:
// - vitest: Worker の実行環境を起動しない（テストは env を差し替えて node で動かす）
// - CF_PLUGIN=off: E2E や CI で dev/preview を起こすとき。wrangler.jsonc の ai.remote: true は
//   Cloudflare の認証情報を要求するため。この場合 /api/comment は無く、画面にコメントは出ない
const isVitest = process.env.VITEST !== undefined
const isCloudflareOff = process.env.CF_PLUGIN === 'off'

export default defineConfig({
  plugins: isVitest || isCloudflareOff ? [react()] : [react(), cloudflare()],
})
