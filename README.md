# 反応速度ゲーム

画面の色が変わったら、すぐに押す反応速度ゲームです。画面が赤く「まだ待って…」と出ているあいだは押さずに待ち、緑に変わって「今押して！」と出たら、すぐに画面をタップします（PC はクリックか Space / Enter）。5 回で 1 セットで、平均・最速と、これまでのベスト記録をブラウザに残します。緑になる前に押すとフライングで、その回はやり直しです。セットが終わると、そのセットがこれまでに遊ばれた全セットの中で何位かを出し、AI が記録を見て「良い点・課題・次の一手」の 3 行でコメントします。

公開中: https://reaction-game-v2.sinoda.workers.dev （スマートフォンでも PC でも遊べます）

<p align="center">
  <img src="docs/images/play.gif" width="320" alt="2 回分の流れ。まだ待って… の赤い画面から、今押して！ の緑の画面に変わり、押すとミリ秒が出る">
  <br>
  <sub>2 回分の流れ: 「まだ待って…」→「今押して！」→ 反応時間（ms）</sub>
</p>

## 遊び方

1. 「スタート」を押すと、画面が赤くなります。
2. 赤のあいだは押さずに待ちます（1〜4 秒のランダムな時間です。押すとフライング）。
3. 緑になったら、すぐに画面をタップします（PC はクリックか Space / Enter）。
4. 5 回の平均と最速を記録します。結果画面の「もう一度」で、次のセットを始めます。

| 操作 | できること |
|---|---|
| 画面のタップ・クリック | 計測（緑で押す）、次の回へ進む、フライング後のやり直し |
| Space / Enter | 上と同じ。スタート画面と結果画面では、新しいセットを始めます |
| 「スタート」「もう一度」ボタン | 新しいセットを始めます |

| | | |
|---|---|---|
| <img src="docs/images/idle.png" width="240" alt="スタート画面。遊び方の一覧とスタートボタン"><br><sub>スタート画面と遊び方</sub> | <img src="docs/images/waiting.png" width="240" alt="赤い画面に、まだ待って… の文字"><br><sub>まだ待って…</sub> | <img src="docs/images/go.png" width="240" alt="緑の画面に、今押して！ の文字"><br><sub>今押して！</sub> |
| <img src="docs/images/foul.png" width="240" alt="橙の画面に、フライング！ の文字"><br><sub>フライング！</sub> | <img src="docs/images/result.png" width="240" alt="結果画面。平均・最速・全体順位の下に、良い点・課題・次の一手の 3 行で書かれた AI からのひとこと のカード"><br><sub>結果画面と AI からのひとこと</sub> | |

## できること

- 反応時間をミリ秒（整数）で測ります。合図を描いたフレームの時刻と、押したときの `event.timeStamp` の差で測り、`Date.now()` は使いません。
- 5 回で 1 セットです。結果画面に 5 回の記録・平均（四捨五入）・最速を出します。
- ベスト記録（ベスト平均・ベスト最速）をブラウザの `localStorage` に保存し、リロード後も表示します。保存できない環境（プライベートモードなど）でも、ゲームは最後まで遊べます。
- フライングした回は記録に入れず、回数を進めずにやり直します。
- 結果画面に全体順位を出します（例: 「全体順位 123 位 / 4,567 セット（上位 3%）」）。誰が遊んだセットもすべて 1 つの集計に入れ、5 回の平均で順位を決めます。名前は聞かず、人ごとの記録も持ちません。競争ではなく、「今どれぐらいの位置か」の目安です。止まっている・失敗したときは何も出さず、ゲームはそのまま動きます。
- 結果画面に「AI からのひとこと」のカードを出します。中身は「良い点：」「課題：」「次の一手：」の 3 行で、何回目が何 ms だったかなど、そのセットの数字を挙げて書きます。どこを見るか（1 回目の出遅れ・後半の失速・ばらつきなど）は Worker が記録から決め、次の一手は体を痛めない決まった助言の中から選ばせます。返事を待つあいだは「AI がコメントを考えています…」のカードを出します。AI が止まっている・失敗したときはカードを出さず、ゲームと結果表示はそのまま動きます。
- 画面の配色は、OS の設定に合わせてライト・ダークを自動で切り替えます。
- スマートフォンを主に考えた画面です。幅 375px でも横スクロールが出ず、ダブルタップの拡大・長押しのメニュー・文字選択・引っ張って更新が起きません。
- 誤操作を防ぎます。受け付けるのは左ボタンと 1 本目の指だけで、Ctrl / Alt / Meta を押しながらのキーは無視します。結果画面に入ってから 500ms のあいだは、新しいセットを始める操作を無視します（最終回の連打で結果がすぐ消えないように）。
- キーボード（Space / Enter）だけでも最後まで遊べます。状態の変化は画面の読み上げにも伝わります（`aria-live`）。

## 技術スタック

| 分類 | 使っているもの |
|---|---|
| 画面 | React 19.3.1、Mantine 9.9.1（`@mantine/core`・`@mantine/hooks`）、TypeScript 7.0.2（`strict`） |
| ビルド・開発サーバー | Vite 8.4.2、`@vitejs/plugin-react` 6.3.1、`@cloudflare/vite-plugin` 1.72.2 |
| 単体テスト | Vitest 5.1.2、Testing Library（`@testing-library/react` 16.3.3）、jsdom 31.0.1。カバレッジ 80% 未満で失敗します（行・関数・分岐・文） |
| E2E | Playwright 1.66.0。端末は `chromium`（Desktop Chrome）・`webkit-iphone`（iPhone 15）・`pixel`（Pixel 7）の 3 つ |
| 配信 | Cloudflare Workers（静的アセット付き）。Worker 名 `reaction-game-v2`、`compatibility_date` は `2026-12-01`、wrangler 4.173.1 |
| AI コメント | Workers AI の `@cf/google/gemma-4-26b-a4b-it`（バインディング `AI`。API キーは不要） |
| 回数制限 | Workers の Rate Limiting（`ratelimits` バインディング `COMMENT_LIMITER`・`SCORE_LIMITER`）と、1 日の予算を数える Durable Object（SQLite 版、`AiBudget`） |
| 全体順位 | Durable Object（SQLite 版、`Leaderboard`）。平均（整数 ms）ごとのセット数だけを数えます |
| CI | GitHub Actions（Node.js 24）。ジョブは `v1`・`build`・`e2e` の 3 つ（下の「開発」の章）。依存の更新は Dependabot（npm と GitHub Actions、毎週） |

## しくみ

1 つの Worker が、画面のファイル（`dist`）と `/api/comment`・`/api/score` を配信します。`/api/*` だけを Worker のコードで処理し、それ以外は静的アセットがそのまま返します。

```mermaid
flowchart LR
  B["ブラウザ<br>React + Mantine"]
  subgraph CF["Cloudflare Workers（reaction-game-v2）"]
    S["静的アセット<br>dist"]
    W["Worker<br>worker/index.ts"]
    R["回数制限<br>COMMENT_LIMITER"]
    D["日次予算<br>Durable Object AiBudget"]
    R2["回数制限<br>SCORE_LIMITER"]
    L["全体順位<br>Durable Object Leaderboard"]
  end
  AI["Workers AI<br>gemma-4"]
  B -- "ページ・JS・CSS" --> S
  B -- "POST /api/comment<br>5 回の記録だけ" --> W
  B -- "POST /api/score<br>5 回の記録だけ" --> W
  W --> R
  W --> D
  W --> AI
  W --> R2
  W --> L
```

`/api/comment` は、次の順に確かめてから AI を呼びます。どこかで止まっても、画面はコメントのカードを出さないだけで、ゲームは続きます。

1. メソッドが POST か、`Origin` が同じオリジンか、`Content-Type` が JSON か
2. 本文が 1,024 バイト以内で、5 回の記録（0〜10000 の整数）だけか。平均・最速は Worker が計算し直します
3. 停止スイッチ `AI_ENABLED` が `"true"` か（それ以外なら 204 を返し、AI を呼びません）
4. 接続元ごとの回数制限（`CF-Connecting-IP`。IPv6 は /64 単位）
5. 1 日の予算（Durable Object `AiBudget`。全体と接続元ごと）
6. Workers AI（3 秒で打ち切り。返事は日本語の 3 行、160 文字まで。プロンプトと整え方は [仕様 9.2](v2/02_SPECIFICATION.md)）

| 制限 | 値 | 設定 |
|---|---|---|
| 接続元ごと | 60 秒あたり 5 回 | `wrangler.jsonc` の `ratelimits` |
| 全体の 1 日（UTC） | 1000 回（1 回平均約 6 Neurons、最悪でも約 9,500 Neurons。無料枠の 1 日 10,000 Neurons に収まります） | var `AI_DAILY_LIMIT` |
| 接続元ごとの 1 日（UTC） | 20 回 | var `AI_DAILY_LIMIT_PER_CLIENT` |

- 制限に当たると 429 を返します。全体の予算を使い切った日は、Worker がそれをメモリに覚え、その日のうちは Durable Object に問い合わせずに 429 を返します。
- AI を止めるときは、var `AI_ENABLED` を `"true"` 以外（例: `"false"`）にして公開し直します。`AI_DAILY_LIMIT` か `AI_DAILY_LIMIT_PER_CLIENT` を `"0"` にしても、AI は呼ばれなくなります。
- AI に送るのは 5 回の記録の数値だけです。個人情報や、利用者が入力した文は送りません。

`/api/score`（全体順位）も、同じ考え方の順に確かめます。

1. メソッドが POST か、`Origin` が同じオリジンか、`Content-Type` が JSON か
2. 本文が 1,024 バイト以内で、5 回の記録だけか。各回は 100〜5000 ms の整数に限ります（人の反応の限界より速い回や、目を離していた回で集計を狂わせないため）。外れたら 400 で、何も数えません
3. 停止スイッチ `RANKING_ENABLED` が `"true"` か（それ以外なら 204 を返し、数えません）
4. 接続元ごとの回数制限（`SCORE_LIMITER`。60 秒あたり 5 回、キーは AI コメントと同じ）
5. Durable Object `Leaderboard` が 1 日の上限（全体と接続元ごと）を確かめてから平均を 1 セット分足し、順位と全セット数を返します（平均は Worker が計算し直します）。上限に当たると 429 で、何も数えません

| 全体順位 | 内容 |
|---|---|
| 保存するもの | 表は 3 つだけ。`score_counts(score_ms, count)`（平均の整数 ms ごとのセット数）と、送信回数 `submissions_total(day, count)`・`submissions_by_client(day, client, count)`（1 日の上限に使います）。名前・時刻・1 セットごとの記録は保存しません。**IP から作るキーは保存します**: `client` は回数制限と同じキー（IPv4 はアドレス、IPv6 は /64 の部分）で、その日の送信回数と一緒に持ちます。前日までの行は、UTC で次の日以降に最初の送信を受けたときに消します。送信が届かない間（停止中・上限 `"0"`・誰も遊ばない）は、次に届くまで残ります。作り直しで名前を切り替えた後は、前のインスタンスの行が残ります（消し方は [v2/03_STRUCTURE.md](v2/03_STRUCTURE.md) の 6.1.3） |
| 順位 | 自分より速い平均のセット数 + 1（同じ平均は同じ順位）。上位の割合は切り上げで、最小 1%。平均ごとの数をメモリの木（Fenwick tree）に持ち、送信のたびに表を全部読み直しません |
| 限界 | 誰でも範囲内のもっともらしい記録を作って送れます。回数制限と 1 日の上限で送れる量に天井を付けるだけで、偽の記録は完全には防げません。目安として受け入れています。止めるときは var `RANKING_ENABLED` を `"true"` 以外にして公開し直します。汚れた順位を作り直す手順は [v2/03_STRUCTURE.md](v2/03_STRUCTURE.md) の 6.1.3 にあります |

| 制限（全体順位） | 値 | 設定 |
|---|---|---|
| 接続元ごと | 60 秒あたり 5 回 | `wrangler.jsonc` の `ratelimits`（`SCORE_LIMITER`） |
| 全体の 1 日（UTC） | 5000 回 | var `RANKING_DAILY_LIMIT` |
| 接続元ごとの 1 日（UTC） | 30 回 | var `RANKING_DAILY_LIMIT_PER_CLIENT` |

- Durable Object の無料枠はアカウントで共有しているので、全体順位の送信で使い切ると AI コメントの日次予算も止まります。全体の 1 日の上限は、それを防ぐための天井です。全体の上限に当たった日は、AI コメントと同じく Worker がメモリに 60 秒覚え、その間は Durable Object に問い合わせずに 429 を返します。接続元ごとの上限に当たった接続元は 10 分覚えて、その接続元だけ問い合わせずに 429 を返します（覚えるのは最大 1,000 件。上限は 1 日単位なので長めに覚えます）。それでも多くの接続元から送り続けられると、Durable Object の要求数の無料枠を使い切られることがあり、そのときは UTC 0 時まで AI コメントと全体順位が止まります（ゲームは動きます。仕様 12 章の R9）。

## 開発

アプリ本体は `v2/` フォルダにあります（フォルダ名は作り直したときの名残です）。

### 必要なもの

- Node.js 24（CI と同じ版です）
- Cloudflare のアカウントへのログイン（`npx wrangler login`）。AI バインディングは手元の開発でも実物の Workers AI につながる設定（`remote: true`）のためです

`v2/.npmrc` で `ignore-scripts=true` にしているため、依存の `postinstall` などのスクリプトは動きません。Playwright のブラウザは、下のとおり別に入れます。

### 動かす

```bash
cd v2
npm ci
npm run dev
```

- `npm run dev` のときは、AI は開発用のスタブになります（`vite.config.ts` が var `AI_STUB="true"` を足します）。本物の Workers AI は呼ばず、本物と同じ 3 行の形の決まった見本を返すので、料金はかかりません。回数制限と 1 日の予算は、本番と同じように動きます。
- 本物の AI を試すときは、`.dev.vars.example` を `.dev.vars` にコピーし、`AI_STUB=false` の行の `#` を外してから、開発サーバーを起動し直します。呼ぶたびに無料枠・料金に数えられます。`.dev.vars` はコミットしません。
- `npx wrangler dev` と `vite preview` にはスタブが入らないので、本物の AI を呼びます。
- 全体順位は、手元の Durable Object（`v2/.wrangler/state`）に数えます。本番の集計には混ざりません。

### 確かめる

```bash
npm run typecheck   # 型検査（tsc --noEmit）
npm test            # 単体テスト（Vitest。カバレッジ 80% 未満で失敗）
npm run build       # 型検査 + 本番ビルド（dist）

npx playwright install chromium webkit   # 初回だけ。E2E のブラウザ
npm run test:e2e    # E2E（Playwright。npx playwright test と同じ）
```

E2E は本番ビルドを `vite preview` で配信して試します。Cloudflare のプラグインは外し（`CF_PLUGIN=off`）、`/api/comment` と `/api/score` はテストの中で差し替えるので、Workers AI と Durable Object は呼びません。

CI（`.github/workflows/ci.yml`）は、PR と `main` への push のたびに次の 3 つを動かします。

| ジョブ | 中身 |
|---|---|
| `v1` | 勉強会で作った最初の版のテスト（`node --test tests/*.test.js`） |
| `build` | `npm ci` → `npm run typecheck` → `npm test` → `npm run build` → `npm audit --audit-level=high` |
| `e2e` | `npm ci` → Playwright のブラウザ（chromium・webkit）を入れる → `npm run test:e2e` |

## 公開（デプロイ）

いまは手動で公開しています。公開するのは SHINODA だけで、本番の状態が二重にならないようにしています。詳しい手順は [v2/03_STRUCTURE.md](v2/03_STRUCTURE.md) の 6.1 にあります。

1. `main` を最新にした、未コミットの変更がない checkout を用意します（`git status` が空）。
2. `cd v2 && npm ci && npm run build` でビルドします。
3. `npx wrangler versions upload` で新しい版を上げます。この時点では本番に出ず、Preview URL で動きを確かめます。
4. `npx wrangler versions deploy <版の ID>@100%` で、その版を本番に出します。本番の URL でも動きを確かめます。
5. 問題があれば、`npx wrangler versions deploy` で前の版に戻します。

- 初回の公開と、Durable Object の `migrations` を含む版は、`versions upload` では出せません。この 2 つは手順 3〜4 の代わりに `npx wrangler deploy` で出し、出した直後に本番の URL で確かめます。全体順位を入れる版は migration `v2`（`Leaderboard`）を含むので、`npx wrangler deploy` で出します。
- 公開の履歴は、Cloudflare のダッシュボードの Worker の画面か `npx wrangler deployments list` で見られます。
- 今後は Cloudflare Workers Builds（GitHub 連携）に移り、「`main` へのマージ = 本番」にする予定です。リポジトリ所有者の OKE さんの許可が要ります。

## リポジトリの構成

```
.
├── README.md              # この文書
├── v2/                    # アプリ本体（フォルダ名は作り直したときの名残）
│   ├── src/               # 画面（App.tsx、components/、hooks/、logic.ts・timer.ts・storage.ts）
│   ├── worker/            # Worker（/api/comment、/api/score、日次予算と全体順位の Durable Object）
│   ├── tests/             # 単体テスト（Vitest）
│   ├── e2e/               # E2E（Playwright）
│   ├── statechart/        # 状態遷移の TLA+ 仕様と検証結果
│   ├── notes/             # AI モデルの選定メモ
│   ├── tasks/             # 作り直したときの担当ごとの指示書
│   ├── 01_REQUIREMENTS.md・02_SPECIFICATION.md・03_STRUCTURE.md
│   ├── wrangler.jsonc     # Workers の設定（静的アセット・AI・回数制限・Durable Object・var）
│   └── package.json       # npm のスクリプトと依存（版は固定）
├── docs/images/           # README の画像
├── index.html・style.css・app.js・logic.js・timer.js・storage.js   # 勉強会で作った最初の版
├── tests/                 # 最初の版のテスト（node --test）
├── statechart/            # 最初の版で行った状態遷移の検証
├── tasks/                 # 勉強会の担当ごとの指示書
├── 01_REQUIREMENTS.md〜04_PROCEDURE.md   # 勉強会の文書
└── .github/               # CI（workflows/ci.yml）と Dependabot
```

## このリポジトリの成り立ち

このゲームは、Claude Code のプラグイン pstack を 4 人で 35 分試す勉強会の題材として始まりました。1 人 1 ファイルを担当し（状態遷移・タイマー・保存・画面）、最後に 1 つのゲームに合体させました。そのときの版が、リポジトリ直下の `index.html` などのファイルです。ビルドなしの素の JavaScript で、`index.html` をブラウザで直接開けば遊べます。

その後、同じ 4 人で、React・TypeScript・Cloudflare Workers を使って公開できる形に作り直しました。状態遷移・計測のしかた・ベスト記録の保存は勉強会の版から引き継いでいます。勉強会の作業手順は [04_PROCEDURE.md](04_PROCEDURE.md)、担当ごとの指示書は [tasks/](tasks/)（勉強会）と [v2/tasks/](v2/tasks/)（作り直し）にあります。

### 35分の時間配分

| 時間 | やること |
|---|---|
| 0〜5分 | 準備（pstack の導入・clone・ブランチ作成） |
| 5〜25分 | 各自が担当ファイルを実装し、PR を出す |
| 25〜32分 | OKE さんが PR をマージし、全員で遊ぶ |
| 32〜35分 | 1人1分で「スキルが何をしてくれたか・何が微妙だったか」を共有する |

## 文書

| 文書 | 内容 |
|---|---|
| [v2/01_REQUIREMENTS.md](v2/01_REQUIREMENTS.md) | 要件、受け入れ条件、決定事項 |
| [v2/02_SPECIFICATION.md](v2/02_SPECIFICATION.md) | 状態遷移、計測、入力、画面、AI コメント、配信、検証項目 |
| [v2/03_STRUCTURE.md](v2/03_STRUCTURE.md) | ディレクトリ、ファイルの責務、CI、デプロイの手順、テストの方針 |
| [v2/notes/ai-model-selection.md](v2/notes/ai-model-selection.md) | Workers AI のモデルを 4 つ比べて選んだ記録 |
| [v2/statechart/README.md](v2/statechart/README.md) | 状態遷移を TLA+ で検証した結果 |
| [01_REQUIREMENTS.md](01_REQUIREMENTS.md)・[02_SPECIFICATION.md](02_SPECIFICATION.md)・[03_STRUCTURE.md](03_STRUCTURE.md) | 勉強会の版の要件・仕様・構造 |
| [04_PROCEDURE.md](04_PROCEDURE.md) | 勉強会の作業手順（準備〜振り返り） |

## チーム

| 人 | 勉強会（35分） | 作り直しの割り当て |
|---|---|---|
| NOBU | `timer.js`（`/pstack:arena`） | `timer.ts`、`useGame` フック、E2E（Playwright） |
| OKE | `app.js`・`index.html`・`style.css` と統合（`/pstack:poteto-mode`） | 土台（雛形・`.npmrc`・依存）、画面の部品、`App.tsx`、PR のマージ |
| SHINODA | `logic.js`（`/pstack:statechart` → `/pstack:tdd`） | `logic.ts`、AI コメント（Workers AI）、Cloudflare Workers への公開 |
| HORIUCHI | `storage.js`（`/pstack:tdd` → `/pstack:interrogate`） | `storage.ts`、Vitest の設定、CI と Dependabot |

作り直しの割り当ては [v2/tasks/](v2/tasks/) のとおりです。途中でほかの人が引き取った作業もあるため、実際に誰が作ったかは PR の履歴で確かめてください。リポジトリは `oke331/pstack_test_repository`（OKE さんが所有）です。
