# NOBU さんの担当（v2）: 計測・ゲームのフック・E2E

## 担当

| 段階 | ファイル | ブランチ |
|---|---|---|
| 1 | `src/timer.ts`・`tests/timer.test.ts`（v1 から移植） | `feat/v2-timer` |
| 2 | `src/hooks/useGame.ts`・`tests/useGame.test.tsx` | `feat/v2-hook` |
| 2 | `e2e/game.spec.ts`・`playwright.config.ts` | `feat/v2-e2e` |

## やること

1. 段階1は、OKE さんの雛形（段階0）が main に入ってから始めます。v1 の `timer.js` を `03_STRUCTURE.md` 3章のとおり TypeScript にします。v1 の `feat/timer` が先に main へ入っている必要があります。
2. `useGame` は、`logic`・`timer`・`storage` の3つが main に入ってから始めます。`useReducer(next)`、待機中だけ動くタイマー、`finished` での保存を束ねます。
   - **フライングしたら、`scheduleGo` の取り消し関数を必ず呼びます**（`useEffect` のクリーンアップ）。呼ばないと古いタイマーが次の回で鳴ります（V-10、`statechart/` の前提）。
3. E2E は、OKE さんの `App.tsx` が main に入ってから書きます。時計を操作して待機時間を進めます。
   - スマホ用に、Playwright の端末プロジェクト（iPhone・Pixel、`hasTouch`）を足し、V-12（タップだけで遊ぶ、連打・長押し・2本指タップ）を確かめます。

## 完了条件

- 段階1: `npm test` で timer のテストが通る
- 段階2: フェイクタイマーで V-10 が通る。`npm run test:e2e` で V-1〜V-9 が通る

## おすすめの pstack スキル

`/pstack:arena`（`useGame` の書き方を複数案で比べる）、`/pstack:statechart`（タイマーの取り消しを検証し直す）
