# 反応速度ゲーム v2

画面の色が変わったらすぐ押す、反応速度ゲームです。勉強会（pstack を試す会）で作った v1（このリポジトリの直下）を、普段使う技術 stack で作り直します。

**状態: 文書のみ。コードはまだありません。** 初期化（`npm create`・`git init`・依存の導入）は、確認を取ってから行います。手順は [03_STRUCTURE.md](03_STRUCTURE.md) の5章です。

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
| [02_SPECIFICATION.md](02_SPECIFICATION.md) | 状態遷移、データ構造、計測、画面、AI コメント、検証項目 V-1〜V-11 |
| [03_STRUCTURE.md](03_STRUCTURE.md) | ディレクトリ、ファイルの責務、v1 からの流用計画、初期化の手順、CI |

## 技術 stack

- Vite + React 19 + TypeScript
- Mantine（`@mantine/core`、`@mantine/hooks`）
- Cloudflare Workers（静的アセット + Worker）、Workers AI（任意の一言コメント。API キー不要）
- vitest、Testing Library、Playwright
- GitHub Actions（`npm ci`、`npm audit --audit-level=high`）、Dependabot

## 未決事項

[01_REQUIREMENTS.md](01_REQUIREMENTS.md) の10章を参照してください。主なものは、Workers AI のモデル名（日本語の出力を試して決める）、回数制限の方式と値、デプロイの起動方法（手動か自動か）です。
