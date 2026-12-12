# HORIUCHI さんの担当（v2）: 保存・テスト基盤・CI

## 担当

| 段階 | ファイル | ブランチ |
|---|---|---|
| 1 | `src/storage.ts`・`tests/storage.test.ts`（v1 から移植） | `feat/v2-storage` |
| 1 | `vitest.config.ts`（カバレッジ 80% 以上） | `feat/v2-storage` に含めてよい |
| 1 | `.github/workflows/ci.yml`・`.github/dependabot.yml` | `feat/v2-ci` |

## やること

1. 段階1は、OKE さんの雛形（段階0）が main に入ってから始めます。v1 の `storage.js` を `03_STRUCTURE.md` 3章のとおり TypeScript にします。v1 の `feat/storage` が先に main へ入っている必要があります。
2. CI は `03_STRUCTURE.md` 6章の順にします: `npm ci` → `tsc --noEmit` → `npm test` → `npm run build` → `npm audit --audit-level=high`。**`npm install` ではなく `npm ci` を使います。**
   - E2E のジョブは、NOBU さんの `e2e/` が入ってから足します。
3. Dependabot は npm・weekly・ディレクトリ `/` にします。

## 完了条件

- `npm test` で storage のテストが通る
- PR で CI が緑になる

## おすすめの pstack スキル

`/pstack:tdd`（移植）、`/pstack:blast-radius`（CI の変更で何が壊れうるかを確かめる）
