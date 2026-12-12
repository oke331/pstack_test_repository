# OKE さんの担当（v2）: 土台・画面・統合

## 担当

| 段階 | ファイル | ブランチ |
|---|---|---|
| 0（最初・単独） | 雛形一式: `package.json`・`package-lock.json`・`.npmrc`・`.gitignore`・`tsconfig.json`・`vite.config.ts`・`index.html`・`src/main.tsx`（`MantineProvider`） | `feat/v2-init` |
| 1 | `src/components/Stage.tsx`・`src/components/ResultPanel.tsx`、Mantine のテーマとダーク配色 | `feat/v2-ui` |
| 2 | `src/App.tsx`（`pointerdown`・`keydown` を `useGame` に流す） | `feat/v2-app` |

リポジトリ所有者として、PR のマージも担当します。

## やること

1. **段階0はほかの3人の前提です。最初に1人で終わらせて main に入れてください。**
   - 雛形は `npm create cloudflare@latest -- --framework=react` で作ります（Workers + React）。手順は `03_STRUCTURE.md` 5章の 1〜4。`.npmrc`（`ignore-scripts=true`・`audit-level=high`・`save-exact=true`）を依存より先に置きます。
   - `package-lock.json` はコミットします。依存は 4章の表のものだけを入れます。
2. 段階1の部品は表示だけにし、状態を持たせません。`logic.ts` の型（`GameState` など）を props で受け取ります。
3. 段階2は、NOBU さんの `useGame` が main に入ってから始めます。
4. **スマホ最適化**（`02_SPECIFICATION.md` 6.1）は段階1〜2で入れます。`index.html` の viewport に `viewport-fit=cover` を足す、タップ領域に `touch-action: manipulation`・`user-select: none`・`overscroll-behavior: none` を付ける、高さは `100dvh`、`pointerdown` は `isPrimary` だけ受け付ける、などです。

## 完了条件

- 段階0: `npm run dev` で空の画面が出て、`npm run build` が通る
- 段階1〜2: V-1〜V-6（`02_SPECIFICATION.md` 11章）が手元で通る

## おすすめの pstack スキル

`/pstack:poteto-mode`（画面）、統合後に `/pstack:interrogate`（全体を壊しに行く）
