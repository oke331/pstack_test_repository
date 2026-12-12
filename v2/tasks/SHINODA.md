# SHINODA さんの担当（v2）: 状態遷移・AI コメント・公開

## 担当

| 段階 | ファイル | ブランチ |
|---|---|---|
| 1 | `src/logic.ts`・`tests/logic.test.ts`・`statechart/`（v1 から移植） | `feat/v2-logic` |
| 3 | `worker/index.ts`・`src/api/comment.ts`・`src/components/AiComment.tsx`・`tests/comment.test.ts`・`wrangler.jsonc`・`.dev.vars.example` | `feat/v2-ai` |
| 4 | Cloudflare Workers（静的アセット付き） への公開（SHINODA の Cloudflare アカウント） | — |

## やること

1. 段階1は、OKE さんの雛形（段階0）が main に入ってから始めます。v1 の `logic.js` を `03_STRUCTURE.md` 3章のとおり TypeScript にします。関数の本体と約束は変えません。
2. 段階3の AI コメントは、ゲーム本体（段階2）が main に入ってから始めます。設計は `02_SPECIFICATION.md` 9章と Issue #5 のとおりです。
   - モデルは `@cf/google/gemma-4-26b-a4b-it` に決まりました。`enable_thinking: false` を必ず付けます（`notes/ai-model-selection.md`）。
   - 回数制限は `ratelimits` バインディングで付けてから公開します。自作しません。AI が失敗してもゲームは動くことを、テストで確かめます。
3. 段階4は `03_STRUCTURE.md` 6.1 のとおり、Preview で確かめてから本番に出します。

## 完了条件

- 段階1: `npm test` で logic のテストが通る
- 段階3: V-11 が通る
- 段階4: 本番の URL で V-1〜V-9 を確かめる

## おすすめの pstack スキル

`/pstack:tdd`（移植）、`/pstack:interrogate`（AI の回数制限と入力検査を壊しに行く）
