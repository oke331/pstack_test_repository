import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

// vite.config.ts は関数（vite dev かどうかで設定を変える）なので、同じ env で呼んでから重ねる
export default defineConfig((env) =>
  mergeConfig(
    viteConfig(env),
    defineConfig({
      resolve: {
        // workerd が実行時に用意するモジュール。node では読めないので、テスト用の代わりに差し替える
        alias: { 'cloudflare:workers': fileURLToPath(new URL('./tests/stubs/cloudflare-workers.ts', import.meta.url)) },
      },
      test: {
        include: ['tests/**/*.test.{ts,tsx}'],
        coverage: {
          enabled: true,
          provider: 'v8',
          include: ['src/**/*.{ts,tsx}', 'worker/**/*.ts'],
          exclude: ['src/main.tsx'],
          thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
        },
      },
    }),
  ),
)
