/// <reference types="node" />
// E2E（02_SPECIFICATION.md 11章 V-1〜V-12）。本番ビルドを vite preview で配信して試す。
// CF_PLUGIN=off: Cloudflare の Vite プラグインは認証情報を要るため外す。/api/comment はテスト側で差し替える。
// 環境変数は webServer.env で渡す（コマンドに `VAR=値` と書くと POSIX シェル前提になり、Windows の cmd で動かない）。
import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
const BASE_URL = `http://localhost:${PORT}`
const isCI = process.env.CI !== undefined && process.env.CI !== ''

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit-iphone', use: { ...devices['iPhone 15'] } },
    { name: 'pixel', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    env: { CF_PLUGIN: 'off' },
    url: BASE_URL,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
})
