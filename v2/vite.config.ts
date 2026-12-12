/// <reference types="node" />
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// cloudflare(): Vite の開発サーバーとビルドで worker/index.ts と静的アセットを一緒に扱う（wrangler.jsonc を読む）。
// vitest では Worker の実行環境を起動しない（テストは env を差し替えて node で動かす）。
const isVitest = process.env.VITEST !== undefined

export default defineConfig({
  plugins: isVitest ? [react()] : [react(), cloudflare()],
})
