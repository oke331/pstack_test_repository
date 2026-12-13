# ストラクチャ構造（v2）

- 対象: 反応速度ゲーム v2
- 作成日: 2026-12-12
- 前提文書: `01_REQUIREMENTS.md` / `02_SPECIFICATION.md`

## 1. ディレクトリ構成

```
v2/
├── 01_REQUIREMENTS.md
├── 02_SPECIFICATION.md
├── 03_STRUCTURE.md
├── README.md
├── .npmrc                         # ignore-scripts=true / audit-level=high / save-exact=true
├── .gitignore                     # .dev.vars・dist を除外する。lockfile は除外しない
├── .github/
│   ├── workflows/ci.yml           # npm ci → typecheck → test → build → audit
│   └── dependabot.yml             # npm、weekly、ディレクトリ /
├── package.json
├── package-lock.json              # コミットする
├── tsconfig.json                  # strict
├── vite.config.ts                 # React と @cloudflare/vite-plugin。vite dev でだけ AI_STUB を足す
├── vitest.config.ts
├── playwright.config.ts
├── wrangler.jsonc                 # Workers の設定（静的アセット dist、AI・ratelimits 2 つ・Durable Object 2 つ・migrations、var）
├── .dev.vars.example              # 項目名のみ（var 7 つと開発用の AI_STUB。コメントで書く）
├── index.html                     # Vite のエントリ
├── statechart/                    # v1 の feat/logic から流用（TLA+ 仕様と chart.mmd）
├── src/
│   ├── main.tsx                   # エントリ。MantineProvider
│   ├── App.tsx                    # 入力の配線と画面の切り替え
│   ├── logic.ts                   # 状態遷移と集計（v1 logic.js の流用）
│   ├── timer.ts                   # 待機と計測（v1 timer.js の流用）
│   ├── storage.ts                 # ベスト記録の保存（v1 storage.js の流用）
│   ├── ranking.ts                 # 【任意】全体順位の純粋関数（受け付ける範囲・返事の形・上位 %）。Worker と共有
│   ├── comment-labels.ts          # 【任意】AI コメントの 3 行のラベル（良い点・課題・次の一手）。Worker と共有
│   ├── hooks/
│   │   ├── useGame.ts             # useReducer + 待機タイマー + 保存
│   │   ├── useOncePerSet.ts       # 【任意】終わったセットごとに 1 回だけ取りに行く共通部分（StrictMode・中断）
│   │   ├── useAiComment.ts        # 【任意】AI のひとことの状態
│   │   └── useRanking.ts          # 【任意】全体順位の状態
│   ├── components/
│   │   ├── Stage.tsx              # 状態ごとの背景と大きな文字
│   │   ├── ResultPanel.tsx        # 5回の記録・平均・最速・ベスト
│   │   ├── AiComment.tsx          # 【任意】一言コメント（読み込み中・本文・なしの 3 状態、仕様 9.1）
│   │   └── Ranking.tsx            # 【任意】全体順位の 1 行（読み込み中・順位・なしの 3 状態、仕様 12.1）
│   ├── api/
│   │   ├── abort.ts               # 呼び出し側の中断とタイムアウトをまとめる部品（2 つの fetch で共有）
│   │   ├── comment.ts             # 画面側の fetch（タイムアウト付き）
│   │   └── score.ts               # 【任意】POST /api/score（タイムアウト付き、例外を投げない）
├── worker/                        # 【任意】Cloudflare Workers のコード
│   ├── index.ts                   # 入口。/api/comment（検査・回数制限・Workers AI）と /api/score の振り分け
│   ├── analysis.ts                # 【任意】AI コメント用に記録の特徴と観点を出す（純粋関数、仕様 9.2）
│   ├── prompt.ts                  # 【任意】AI コメントのプロンプトと観点ごとの助言の候補（仕様 9.2）
│   ├── comment-text.ts            # 【任意】AI の応答から 3 行のコメントを取り出して整える（仕様 9.2）
│   ├── request.ts                 # 2 つの API が共有する検査の部品（メソッド・Origin・Content-Type・本文・IP のキー・回数制限）
│   ├── score.ts                   # 【任意】POST /api/score（検査・回数制限・Leaderboard）
│   ├── leaderboard.ts             # 【任意】全体順位を数える Durable Object（SQLite 版、表 3 つ、1 日の上限）
│   ├── fenwick.ts                 # 【任意】平均ごとの数を持つ Fenwick tree（順位を O(log n) で出す）
│   ├── ai-budget.ts               # 日次予算を数える Durable Object（SQLite 版）
│   ├── budget.ts                  # 日次予算の計算（純粋関数）
│   └── cloudflare-workers.d.ts    # `cloudflare:workers` のうち使う部分だけの型
├── tests/
│   ├── logic.test.ts              # v1 tests/logic.test.js の移植
│   ├── timer.test.ts
│   ├── storage.test.ts
│   ├── useGame.test.tsx           # フェイクタイマーで V-10 を確かめる
│   ├── comment.test.ts            # 【任意】Worker の検査・回数制限・失敗時の挙動（AI は差し替える）
│   ├── ai-budget.test.ts          # 【任意】日次予算（AiBudget・budget.ts）
│   ├── api-comment.test.ts        # 【任意】画面側の fetchComment
│   ├── vite-config.test.ts        # 【任意】vite dev でだけ AI_STUB を足すこと
│   ├── AiComment.test.tsx         # 【任意】AiComment の表示（3 行・ラベルの太字）と aria-live
│   ├── analysis.test.ts           # 【任意】記録の特徴・目安・観点の選び方（境界値）
│   ├── prompt.test.ts             # 【任意】プロンプトの中身と観点ごとの候補
│   ├── comment-text.test.ts       # 【任意】応答の整え方（記号・ラベル・形に従わないとき・長さ）
│   ├── ranking.test.ts            # 【任意】受け付ける範囲・返事の形・上位 %
│   ├── leaderboard.test.ts        # 【任意】Leaderboard（順位の数え方・全件集計との一致・1 日の上限・トランザクション・表の形）
│   ├── fenwick.test.ts            # 【任意】Fenwick tree（素直に数えた答えとの一致）
│   ├── ranking-budget.test.ts     # 【任意】全体順位の 1 日の上限の読み方と、上限切れの記憶（AI コメントと別）
│   ├── score.test.ts              # 【任意】/api/score の検査・順番・停止スイッチ・回数制限・失敗時
│   ├── api-score.test.ts          # 【任意】画面側の submitScore
│   ├── useRanking.test.tsx        # 【任意】useRanking（1 セット 1 回、StrictMode、中断）
│   ├── Ranking.test.tsx           # 【任意】Ranking の文言と aria-live
│   └── stubs/                     # vitest 用の `cloudflare:workers`・SQLite の差し替え
└── e2e/
    ├── fixtures.ts                # 共通部品。/api/comment と /api/score をすべてのテストで差し替える
    ├── *.spec.ts                  # V-1〜V-12
    └── ranking.spec.ts            # 【任意】V-13（全体順位）
```

## 2. ファイルごとの責務

| ファイル | 責務 | 公開するもの | 対応する仕様 |
|---|---|---|---|
| `src/logic.ts` | 状態遷移と集計。DOM・タイマー・`localStorage` に触らない純粋関数だけ | `ROUNDS_PER_SET`、`Phase`、`GameState`、`GameEvent`、`Summary`、`initialState()`、`next(state, event)`、`summarize(times)` | 2章, 3章 |
| `src/timer.ts` | 待機時間の決定と、合図の時刻取得 | `MIN_DELAY_MS`、`MAX_DELAY_MS`、`randomDelay(random?)`、`scheduleGo(onGo)` | 4章 |
| `src/storage.ts` | ベスト記録の読み込み・更新・保存。例外を投げない | `STORAGE_KEY`、`Best`、`loadBest(storage?)`、`updateBest(best, summary)`、`saveBest(best, storage?)` | 3章, 8章 |
| `src/hooks/useGame.ts` | `useReducer(next)`、`waiting` の間のタイマー、`finished` での保存を束ねる | `useGame()`（状態、`press`、`start`、ベスト記録を返す） | 4.2, 7章, 8章 |
| `src/App.tsx` | `pointerdown`・`keydown` を `useGame` に流し、`Stage` と `ResultPanel` を切り替える | なし | 5章 |
| `src/components/*` | 表示のみ。状態を持たない | 各コンポーネント | 6章 |
| `worker/analysis.ts` | 【任意】AI コメント用に、1 セットの記録の特徴（平均・最速・最遅・差・標準偏差・前後半の差・目安）と観点を出す。純粋関数 | `analyzeSet`、`levelOf`、`SetFeatures`、`Level`、`Focus`、閾値の定数（`STEADY_SPREAD_MS` を含む） | 9.2 |
| `worker/prompt.ts` | 【任意】AI コメントのシステムプロンプトと、特徴から作る本文 | `SYSTEM_PROMPT`、`FOCUS_TIPS`、`pickTip`、`buildUserPrompt`、`NEXT_TARGET_STEP_MS`、`TOKENS_PER_CHAR`・`MAX_INPUT_CHARS`（日次予算の見積もりの前提） | 9.2 |
| `worker/comment-text.ts` | 【任意】AI の応答から本文を取り出し、記号を除いて 3 行に整える。形に従わなくても中身があれば返す | `MAX_COMMENT_LENGTH`、`normalizeComment`、`extractComment` | 9.2 |
| `src/comment-labels.ts` | 【任意】3 行のラベル。Worker と画面で共有 | `COMMENT_LABELS`、`splitLabel` | 9.1, 9.2 |
| `worker/index.ts` | 【任意】`POST /api/comment` の検査、回数制限、Workers AI（`env.AI`）の呼び出し。`/api/score` は `worker/score.ts` へ振り分ける | `fetch`（`/api/comment`・`/api/score` を振り分け）、`AiBudget`・`Leaderboard`（再 export。wrangler がクラスを見つけるため）、`MAX_BODY_BYTES`・`rateLimitKey`（`request.ts` から再 export） | 9章, 12章 |
| `worker/request.ts` | 【任意】2 つの API が共有する検査と応答の部品 | `MAX_BODY_BYTES`、`RateLimiter`、`ErrorCode`、`json`、`error`、`noContent`、`errorName`、`readBodyText`、`readJsonBody`、`isSameOrigin`、`isJsonContentType`、`rateLimitKey`、`checkRequestHeaders`、`clientKeyOf`、`checkLimit` | 9章, 12章 |
| `worker/score.ts` | 【任意】`POST /api/score`。検査、停止スイッチ、回数制限（`SCORE_LIMITER`）、平均の計算（`summarize`）、`Leaderboard` の呼び出し | `SCORE_PATH`、`LEADERBOARD_NAME`、`ScoreEnv`、`LeaderboardStub`、`parseScoreTimes`、`handleScore` | 12章 |
| `worker/leaderboard.ts` | 【任意】全体順位を数える Durable Object（SQLite 版）。表 `score_counts`・`submissions_total`・`submissions_by_client` の 3 つだけを持ち、起動後に受け付けた最初の送信で `score_counts` を Fenwick tree に読み込む。形を変えるときは利用者の承認を取る | `Leaderboard.submit(scoreMs, clientKey)`（`{ ok: true, rank, total }` か `{ ok: false, reason }`）、`SubmitResult`、`LeaderboardEnv` | 12章 |
| `worker/fenwick.ts` | 【任意】位置ごとの数と先頭からの合計（Fenwick tree）。保存しない | `FenwickTree`（`add`、`prefixSum`、`total`） | 12章 |
| `src/ranking.ts` | 【任意】全体順位の純粋関数。画面と Worker が共有する | `MIN_PLAUSIBLE_MS`、`MAX_PLAUSIBLE_MS`、`RankResult`、`isPlausibleTime`、`isPlausibleSet`、`isRankResult`、`topPercent` | 12章 |
| `src/api/score.ts`・`src/hooks/useRanking.ts`・`src/components/Ranking.tsx` | 【任意】画面側の送信、状態、表示（`useOncePerSet` を AI コメントと共有） | `submitScore`、`SCORE_TIMEOUT_MS`、`useRanking`、`RankingState`、`Ranking`、`formatRanking`、`RANKING_LOADING_TEXT` | 12.1 |
| `worker/ai-budget.ts` | 【任意】AI を呼ぶ回数の日次予算を数える Durable Object（SQLite 版） | `AiBudget.consume()`（`'ok' \| 'client' \| 'global'` を返す）、`AiBudget.tryConsume()`（旧版向け。boolean。消してよいのは、すべての Worker が `consume` を呼ぶ版になり、その後 1 回リリースして旧版の Worker と Durable Object が残っていないとき。Worker 側の `consumeBudget` の回し先も同時に消す） | 9章 |
| `worker/budget-cache.ts` | 【任意】上限切れを isolate のメモリに短い間（全体は 60 秒、同じ UTC の日のうち）だけ覚える。AI コメントと全体順位で別々に覚える。全体順位は接続元ごとの上限切れも覚える（10 分、最大 1,000 件） | `GLOBAL_EXHAUSTED_TTL_MS`、`CLIENT_EXHAUSTED_TTL_MS`、`createExhaustionCache`、`ExhaustionCache`、`rankingBudgetCache`、`CLIENT_EXHAUSTED_MAX_ENTRIES`、`createClientExhaustionCache`、`ClientExhaustionCache`、`rankingClientCache`、`isBudgetExhausted`、`markBudgetExhausted`、`resetBudgetCacheForTesting`（テスト用） | 9章, 12章 |
| `worker/budget.ts` | 【任意】日次予算・1 日の上限の計算（純粋関数） | `DEFAULT_AI_DAILY_LIMIT`、`DEFAULT_AI_DAILY_LIMIT_PER_CLIENT`、`DEFAULT_RANKING_DAILY_LIMIT`、`DEFAULT_RANKING_DAILY_LIMIT_PER_CLIENT`、`parseDailyLimit`、`parseClientDailyLimit`、`parseRankingDailyLimit`、`parseRankingClientDailyLimit`、`utcDay`、`judgeUsage`、`BudgetResult`、`isValidClientKey` | 9章, 12章 |

- 依存の向きは、`App` → `hooks` → `logic`・`timer`・`storage` の一方向。`logic`・`timer`・`storage` は互いを呼ばない（v1 と同じ）。
- `components/*` は `logic`・`timer`・`storage` を直接呼ばない。`useGame` の返り値だけを受け取る。

## 3. v1 からの流用計画

v1 の `feat/logic` ブランチ（コミット `25a8f58`）にある実装を土台にする。

| v1 | v2 | 変更点 |
|---|---|---|
| `logic.js` | `src/logic.ts` | JSDoc の `@typedef` を `type` / `interface` に置き換える。`module.exports` の分岐を `export` に変える。`next`・`summarize` の本体は変えない。`times` は `readonly number[]` にする |
| `timer.js` | `src/timer.ts` | `module.exports` を `export` に。引数と戻り値に型を付ける。`requestAnimationFrame` が無いテスト環境では差し替える |
| `storage.js` | `src/storage.ts` | `module.exports` を `export` に。`Storage` の型を使う |
| `tests/logic.test.js`（node:test） | `tests/logic.test.ts`（vitest） | `test` / `assert` を `it` / `expect` に置き換える。「凍らせた state を渡して書き換えないことを確かめる」`deepFreeze` の方式は残す |
| `statechart/` | `statechart/` | そのまま持ち込む。仕様を変えたときだけ、TLA+ を更新して再検査する |
| `app.js`・`index.html`・`style.css` | `App.tsx`・`components/*`・Mantine のテーマ | 作り直す |

- 持ち込む前に、v1 の `timer.js`・`storage.js` が各担当のブランチ（`feat/timer`・`feat/storage`）でマージされているかを確認する。v1 のマージ後は、`main` から持ち込む。
- v1 の約束（関数名・引数・戻り値）は変えない。変えるときは、`02_SPECIFICATION.md` と `statechart/` を先に直す。

## 4. 使う依存（最小）

| 依存 | 用途 | 区分 |
|---|---|---|
| `react` / `react-dom` | 画面 | 本番 |
| `@mantine/core` / `@mantine/hooks` | UI 部品とテーマ | 本番 |
| `vite` / `@vitejs/plugin-react` | ビルド・開発サーバー | 開発 |
| `@cloudflare/vite-plugin` | Vite の開発サーバーで Worker と静的アセットを一緒に動かす | 開発 |
| `typescript` | 型検査 | 開発 |
| `wrangler` | Workers へのデプロイ（`wrangler deploy`）とローカル確認（`wrangler dev`） | 開発 |
| `@cloudflare/workers-types` | Worker と `env.AI`・`ratelimits` の型 | 開発 |
| `vitest` / `@testing-library/react` / `jsdom`（または `happy-dom`） | 単体テスト | 開発 |
| `@playwright/test` | E2E | 開発 |

- バージョンは、初期化の時点で その時点の安定版で揃える。互換性の地雷（Vite の主版と `@vitejs/plugin-react` の主版の組み合わせなど）は、初期化のときに実際に確かめて固定する。
- `@mantine/dates`・`dayjs` は使わない（日時入力がないため）。
- 役割の曖昧な依存は足さない。

## 5. 初期化の手順（ユーザーの確認後に行う）

この文書を書いた時点では、`npm create`・`npm install`・`git init` は実行していない。ユーザーの確認後に、次の順で行う。

| # | やること | 完了の目安 |
|---|---|---|
| 1 | `npm create cloudflare@latest -- --framework=react`（Workers + React + TypeScript）で雛形を作る | `npm run dev` で空の画面が出る |
| 2 | 先に `.npmrc` を置く: `ignore-scripts=true`、`audit-level=high`、`save-exact=true` | `.npmrc` がある状態で依存を入れる |
| 3 | `.gitignore` に lockfile が入っていないことを確かめる。`package-lock.json` をコミット対象にする | `git status` に lockfile が出る |
| 4 | 依存を入れる（4章）。ビルドスクリプトが要る依存は、`npm rebuild <pkg> --ignore-scripts=false --foreground-scripts` で個別に許可する | `npm run build` が通る |
| 5 | v1 から `logic`・`timer`・`storage`・`statechart/`・テストを持ち込み、TypeScript に直す | `npm test` が通る |
| 6 | `.github/workflows/ci.yml` を置く（6章） | CI が緑 |
| 7 | `.github/dependabot.yml` を置く（npm、weekly、`/`） | Dependabot が有効 |
| 8 | 画面（`App.tsx`・`components/*`・`useGame.ts`）を実装する | V-1〜V-9 が通る |
| 9 | 【任意】Worker と AI コメントを実装する（ゲーム本体の完成後） | V-11 が通る |
| 10 | SHINODA の Cloudflare アカウントの Cloudflare Workers（静的アセット付き） に公開する（6.1） | 本番の URL で V-1〜V-9 を確かめる |

- `husky` のように `prepare` で動く依存を入れる場合は、`npm rebuild` ではルートの `prepare` が動かないので、`npm run prepare` を実行する。CI のクリーン環境でも同じ工程が要る。
- Playwright のブラウザは、`npx playwright install` で別に入れる（`postinstall` には頼らない）。

## 6. CI とセキュリティ

| 項目 | 内容 |
|---|---|
| 依存の導入 | CI では `npm install` ではなく **`npm ci`** を使う |
| 検査の順 | `npm ci` → 型検査（`tsc --noEmit`）→ `npm test`（カバレッジ 80% 以上）→ `npm run build` → `npm audit --audit-level=high` |
| E2E | `npm run test:e2e`。ブラウザは `npx playwright install --with-deps chromium` で入れる |
| チェック名 | 共通 CI の Reusable Workflow を使う場合は、`ci / build` と `ci / e2e` に揃える。使わない場合は、同じ内容を `ci.yml` に直接書く（初期化のときに決める） |
| Dependabot | `.github/dependabot.yml` に npm（ディレクトリ `/v2`）と github-actions（ディレクトリ `/`）、weekly。`@cloudflare/vite-plugin` のメジャー更新は除外する（2.x は `wrangler.jsonc` を読まないため） |
| secret | 秘密情報はない（Workers AI はバインディングで呼ぶ）。`.dev.vars` は `.gitignore` に入れ、リポジトリには `.dev.vars.example` を置く |
| 全体順位の回数制限 | `worker/score.ts` で `ratelimits` バインディング `SCORE_LIMITER` を使い、接続元ごとに 60 秒あたり 5 回（キーは AI コメントと同じ）。加えて `Leaderboard` が 1 日（UTC）の上限を数える（全体 `RANKING_DAILY_LIMIT` 既定 5000、接続元ごと `RANKING_DAILY_LIMIT_PER_CLIENT` 既定 30。`"0"` なら受け付けない）。全体の上限切れは isolate のメモリに 60 秒、接続元ごとの上限切れは接続元のキーごとに 10 分（最大 1,000 件）覚える（AI コメントとは別）。止める手段は var `RANKING_ENABLED`（`"true"` 以外なら 204）。誰でも範囲内の偽の記録を送れることは受け入れている（仕様 12章「悪用について」）。汚れたときの作り直しは 6.1.3 |
| AI の回数制限 | `worker/index.ts` で `ratelimits` バインディングを使って IP ごとに付ける（NFR-10）。接続元ごとに 60 秒あたり 5 回（IPv6 は /64 単位）。全体の上限は Durable Object `AiBudget` の日次予算（`AI_DAILY_LIMIT`、既定 900）で、接続元ごとの 1 日の上限も同じ `AiBudget`（`AI_DAILY_LIMIT_PER_CLIENT`、既定 20）で付ける。どちらも `"0"` なら AI を呼ばない。全体の予算切れは isolate のメモリに 60 秒（`GLOBAL_EXHAUSTED_TTL_MS`、同じ UTC の日のうち）だけ覚え、その間は Durable Object を呼ばずに 429。AI を止める主な手段は var `AI_ENABLED`（`"true"` 以外なら 204）。`npm run dev` は既定でスタブ（`AI_STUB`、仕様 10章） |
| Fallow | 継続運用するなら、`fallow audit` の GitHub Action を提案する（未使用コード・重複・循環依存・複雑度）。新規ルールは report-only から始める |
| ブランチ運用 | `main` へ直接 push せず、feature ブランチ + PR + squash マージ |

### 6.1 デプロイ

| 項目 | 内容 |
|---|---|
| デプロイ先 | Cloudflare Workers（静的アセット付き）。SHINODA の Cloudflare アカウントを使う。アカウント ID などの具体値は文書に書かない |
| 準備 | `wrangler login` で SHINODA のアカウントにログインしておく。Worker 名は初期化のときに決める |
| 構成 | 1つの Worker で、静的アセット（`dist`）と `worker/index.ts` を配信する。`wrangler.jsonc` に静的アセットの設定、AI バインディング（名前 `AI`）、`ratelimits` バインディング（`COMMENT_LIMITER`・`SCORE_LIMITER`）、Durable Object（`AI_BUDGET`・`LEADERBOARD`）と `migrations`（`v1`・`v2`）を書く |
| デプロイの起動 | **暫定で手動**。SHINODA が `main` のクリーンな checkout から公開する（6.1.1）。恒久策は Cloudflare Workers Builds（6.1.2） |
| 反映の確認 | 動作確認は、本番ではなく Preview URL で先に行う。本番に出した後は、本番の URL で V-1〜V-9 を確かめる |
| AI の注意 | Workers AI は、無料枠を超えると失敗または課金になる。回数制限を入れてから公開する。Cloudflare のプラン（無料か有料か）を確かめるまで、本番は `AI_ENABLED=false` で動かす |

#### 6.1.1 暫定の手順（手動）

手動の公開は、恒久策（6.1.2）に移るまでの暫定の運用とする。本番の状態を二重にしないため、公開するのは SHINODA だけにする。

| 順 | やること | 確かめること |
|---|---|---|
| 1 | `main` を最新にした、未コミットの変更がない checkout を用意する（`git status` が空） | 手元だけの変更が本番に混ざらない |
| 2 | `npm ci` → `npm run build` | ビルドが通る |
| 3 | `npx wrangler versions upload` で新しい版を上げ、Preview URL を得る（この時点では本番に出ない） | Preview URL で V-1〜V-9 が通る |
| 4 | `npx wrangler versions deploy` で、3 の版を本番に出す | 本番の URL で V-1〜V-9 が通る |
| 5 | 問題があれば `npx wrangler versions deploy` で前の版に戻す | 本番が前の版に戻る |

例外: Worker がまだ無いとき（初回）は `versions upload` が使えない（「Worker がまだ存在しない」で止まる）。Durable Object の migrations を含む版も `versions upload` では出せない（**全体順位を入れる版は migration `v2`（`Leaderboard`）を含むので、こちらに当たる**）。この 2 つは手順 3〜4 の代わりに `npx wrangler deploy` で出す。出す前に `npx wrangler deploy --dry-run` でバインディングを確かめ、出した直後に本番の URL で E2E（`/api/comment` は差し替え）を通す。初回の公開（2026-12-12）はこの方法で行い、本番 URL で E2E 76 件通過・5 件スキップを確かめた。

#### 6.1.2 Workers Builds への移行

| 順 | やること | 担当 |
|---|---|---|
| 1 | Cloudflare のダッシュボードで、Worker を GitHub リポジトリ `oke331/pstack_test_repository` につなぐ。リポジトリの所有者として、Cloudflare の GitHub App の導入を許可する | OKE |
| 2 | ルートディレクトリを `v2`、ビルドを `npm ci && npm run build`、デプロイを `npx wrangler deploy` にする | SHINODA |
| 3 | 「`main` へのマージ = 本番」「feature ブランチの push = Preview」に一本化する | SHINODA |
| 4 | 1回マージして、本番への反映を確かめる。以後、手動の公開（6.1.1）はやめる | SHINODA |

#### 6.1.3 全体順位を作り直す（汚されたとき）

偽の記録で全体順位が汚れたときは、新しい空の `Leaderboard` インスタンスに切り替える。管理用の公開エンドポイントは作らない（作ると、それ自体を守る仕組みが要る）。いつもの公開の手順だけで済み、前の記録は消さずに残るので、間違えても戻せる。

| 順 | やること | 確かめること |
|---|---|---|
| 1 | すぐ止めたいときは、var `RANKING_ENABLED` を `"false"` にして公開する（6.1.1）。画面に順位が出なくなる | `/api/score` が 204 を返す |
| 2 | feature ブランチで `worker/score.ts` の `LEADERBOARD_NAME` を新しい名前に変える（例: `'global'` → `'global-2026-12-20'`）。名前を固定している `tests/score.test.ts` の期待値も同じに直す | `npm test` が通る |
| 3 | PR → マージ → 公開する（6.1.1。migrations は変えないので `versions upload` で出せる）。**本番に出すのは UTC 0 時（日本時間 9 時）の近くにする**。日の途中で切り替えると、新しいインスタンスは 1 日の上限（全体・接続元ごと）を 0 から数えるので、その日だけ上限が実質 2 倍になる。止めていたなら同時に `RANKING_ENABLED` を `"true"` に戻す | 本番で 1 セット遊び、「全体順位 1 位（最初の記録です）」が出る |

- `idFromName` に別の名前を渡すと、別の空のインスタンスになる。表（3 つ）も送信回数もそこで最初から数え直す。
- 前のインスタンスと記録は残るが、どこからも呼ばれない（Durable Object は Worker の中からしか呼べない）。戻すときは `LEADERBOARD_NAME` を前の名前にして公開する。
- 名前を変えても、`wrangler.jsonc` の `migrations` は変えない（クラスは同じ `Leaderboard` のまま）。
- 前のインスタンスの `submissions_by_client` には、IP から作る接続元のキー（IPv4 はアドレス、IPv6 は /64）と、最後に送られた日の回数が残る（前日までの行は送信を受けたときにしか消えないため。仕様 12章「保存の形」）。記録とも時刻とも結び付かないので、既定ではこれを受け入れる。消したいときは、切り替えた次の日（UTC）以降に、短い間だけ `LEADERBOARD_NAME` を前の名前に戻して公開し、自分の端末で 1 セット遊ぶ。その送信が前日までの行を消し、残るのは自分の接続元の 1 行だけになる（そのセットは前の集計に 1 つ足される）。確かめたら新しい名前に戻して公開する。

## 7. テスト

| 種類 | 対象 | 道具 | 方針 |
|---|---|---|---|
| 単体 | `logic`・`timer`・`storage` | vitest | v1 のテストを移植する。`next` が引数を書き換えないことを、凍らせた state で毎回確かめる |
| フック | `useGame` | vitest + `@testing-library/react` + フェイクタイマー | フライング後に古いタイマーが鳴らないこと（V-10）、`finished` で1回だけ保存すること |
| Functions | 入力の検査、回数制限、失敗時の挙動 | vitest（`env.AI` は差し替える） | 【任意】範囲外の入力が 400、制限超過・AI の失敗時にエラー本文を漏らさないこと |
| E2E | V-1〜V-9、V-11〜V-13 | Playwright | Cloudflare の Vite プラグインは `CF_PLUGIN=off` で外して動かし、`/api/comment` と `/api/score` はすべてのテストで差し替える（Workers AI・Durable Object を呼ばない。`e2e/fixtures.ts`）。全体順位は 100ms 未満の回を含むセットを送らないので、順位を見るテストは `playSet` の `reactionDelayMs` で合図から待って押す。時計を操作して待機時間を進める。`localStorage` を使えない状態、ダーク配色、375px 幅を試す。Playwright の端末プロジェクトに iPhone と Pixel（`hasTouch`）を足し、V-12 をタップで確かめる |
| 状態遷移の検証 | `statechart/` | TLC（`/pstack:statechart`） | 仕様の遷移を変えたときだけ再検査する |

## 8. 実装の進め方

| 段階 | やること | 完了の目安 |
|---|---|---|
| 1 | 5章の 1〜7（土台と CI） | CI が緑、空の画面が出る |
| 2 | 5章の 5（v1 の持ち込み） | 単体テストが通る |
| 3 | 画面（`useGame`、`Stage`、`ResultPanel`） | V-1〜V-6 が手元で通る |
| 4 | E2E と、V-7〜V-10 | `npm run test:e2e` が通る |
| 5 | 【任意】AI コメント | V-11 が通る |
| 6 | 公開 | 本番の URL で確かめる |

## 9. 対応表（相互チェック）

| 要件 | 仕様 | 構造 |
|---|---|---|
| FR-1, FR-2 | 2章, 4章 | `timer.ts`、`logic.ts`、`useGame.ts` |
| FR-3 | 4章 | `timer.ts`、`useGame.ts` |
| FR-4 | 2章, 7章 | `logic.ts`、`useGame.ts` |
| FR-5, FR-6 | 2章, 3章 | `logic.ts`、`ResultPanel.tsx` |
| FR-7 | 8章 | `storage.ts`、`useGame.ts` |
| FR-8 | 2章, 5章 | `logic.ts`、`App.tsx` |
| FR-9 | 6章 | `main.tsx`、`Stage.tsx` |
| FR-10 | 9章 | `worker/index.ts`、`AiComment.tsx`、`api/comment.ts` |
| 全体順位（追加） | 12章 | `worker/score.ts`、`worker/leaderboard.ts`、`src/ranking.ts`、`api/score.ts`、`useRanking.ts`、`Ranking.tsx` |
| NFR-1 | 4章 | `timer.ts` |
| NFR-2 | 8章 | `storage.ts` |
| NFR-3 | 6章 | `Stage.tsx`、`ResultPanel.tsx` |
| NFR-4〜6 | 6章, 7章 | `tsconfig.json`、`ci.yml`、`.npmrc`、`tests/*` |
| NFR-7, NFR-10 | 9章, 10章 | `wrangler.jsonc`、`worker/index.ts`、`.dev.vars.example` |
| NFR-8 | 5章 | `App.tsx` |
