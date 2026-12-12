# 反応速度ゲーム v2

画面の色が変わったらすぐ押す、反応速度ゲームです。勉強会（pstack を試す会）で作った v1（このリポジトリの直下）を、普段使う技術 stack で作り直します。

**状態: 公開中。** https://reaction-game-v2.sinoda.workers.dev （2026-12-12 公開、AI コメント有効）。後回しの改善は Issue #30・#33 にまとめています。

## v1 との違い

| | v1（勉強会） | v2 |
|---|---|---|
| 目的 | pstack を35分で試す | 公開できる品質で作り直す |
| 言語 | 素の JavaScript | TypeScript（strict） |
| 画面 | HTML / CSS | React 19 + Mantine |
| ビルド | なし（`index.html` を直接開く） | Vite |
| 読み込み | `<script src>` | ES モジュール |
| テスト | `node --test` | vitest + Playwright |
| 配信 | ローカル | Cloudflare Workers（静的アセット付き。SHINODA の Cloudflare アカウント） |
| 分担 | 4人が1ファイルずつ | 1人 |
| 追加機能 | なし | ダーク配色、任意で AI の一言コメント（Workers AI） |

引き継ぐもの: 状態遷移（`logic`）、計測方式（`requestAnimationFrame` + `event.timeStamp`）、ベスト記録（`localStorage`）、TLA+ で検証した状態遷移（`statechart/`）。

## 役割分担

| 人 | 担当 | 指示書 |
|---|---|---|
| OKE | 土台（雛形・`.npmrc`・依存）→ 画面の部品 → `App.tsx`、PR のマージ | [tasks/OKE.md](tasks/OKE.md) |
| SHINODA | `logic.ts` の移植 → AI コメント（Workers AI）→ Cloudflare Workers（静的アセット付き） への公開 | [tasks/SHINODA.md](tasks/SHINODA.md) |
| NOBU | `timer.ts` の移植 → `useGame` フック → E2E（Playwright） | [tasks/NOBU.md](tasks/NOBU.md) |
| HORIUCHI | `storage.ts` の移植 → vitest の設定 → CI と Dependabot | [tasks/HORIUCHI.md](tasks/HORIUCHI.md) |

進める順番:

1. 段階0: OKE が雛形を main に入れる（ほかの3人はこれを待つ）
2. 段階1: 4人が並列に進める（移植・部品・CI）
3. 段階2: `useGame`（NOBU）→ `App.tsx`（OKE）→ E2E（NOBU）
4. 段階3〜4: AI コメントと公開（SHINODA）

## 文書

| 文書 | 内容 |
|---|---|
| [01_REQUIREMENTS.md](01_REQUIREMENTS.md) | 要件、受け入れ条件、未決事項 |
| [02_SPECIFICATION.md](02_SPECIFICATION.md) | 状態遷移、データ構造、計測、画面、AI コメント、検証項目 V-1〜V-12 |
| [03_STRUCTURE.md](03_STRUCTURE.md) | ディレクトリ、ファイルの責務、v1 からの流用計画、初期化の手順、CI |

## 技術 stack

- Vite + React 19 + TypeScript
- Mantine（`@mantine/core`、`@mantine/hooks`）
- Cloudflare Workers（静的アセット + Worker）、Workers AI（任意の一言コメント。API キー不要）
- vitest、Testing Library、Playwright
- GitHub Actions（`npm ci`、`npm audit --audit-level=high`）、Dependabot

## 公開と運用

| 項目 | 内容 |
|---|---|
| 公開の手順 | 当面は暫定で手動です。SHINODA が `main` のクリーンな checkout から `npx wrangler versions upload` で Preview URL を作って確かめ、`npx wrangler versions deploy` で本番に出します。初回と Durable Object の migrations を含む版は `npx wrangler deploy` で出します。詳しくは [03_STRUCTURE.md](03_STRUCTURE.md) の 6.1 |
| 今後 | Cloudflare Workers Builds（GitHub 連携）に移ります。リポジトリ所有者の OKE の許可が要ります |
| AI の停止 | var `AI_ENABLED` を `"false"` にすると、Worker は 204 を返し、画面は何も出しません。Cloudflare のプランを確かめるまで、本番は `"false"` で動かします |
| 回数制限 | IP ごとに 60 秒あたり 5 回（`ratelimits` バインディング）。1日の総量は Workers AI の無料枠で止まります |
| 確かめる場所 | Cloudflare のダッシュボードの Worker の画面（版の一覧・デプロイ履歴・ログ）、または `npx wrangler deployments list` |

## 未決事項

[01_REQUIREMENTS.md](01_REQUIREMENTS.md) の10章を参照してください。Workers AI のモデル名、回数制限の値、デプロイの起動方法は決定済みです。残りの項目の状態は、同じ表で確かめてください。
