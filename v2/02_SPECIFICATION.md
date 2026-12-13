# 仕様書（v2）

- 対象: 反応速度ゲーム v2（Vite + React 19 + TypeScript + Mantine + Cloudflare Workers（静的アセット付き））
- 作成日: 2026-12-12
- 前提文書: `01_REQUIREMENTS.md`
- 土台: v1（このリポジトリの直下）の `02_SPECIFICATION.md`、`feat/logic` ブランチの `logic.js`・`tests/logic.test.js`・`statechart/`

## 1. アーキテクチャ

画面（React）と、ゲームの中身（純粋な TypeScript）を分ける。v1 の3層をそのまま引き継ぐ。

| 層 | ファイル | 責務 | v1 からの変化 |
|---|---|---|---|
| 状態遷移 | `src/logic.ts` | 現在の状態と、入力に応じた次の状態を決める（純粋関数）。1セットの記録を集計する | `logic.js` に型を付け、`export` に変える。ロジックは変えない |
| 計測・タイマー | `src/timer.ts` | 待機時間の決定と、合図の時刻取得 | `timer.js` に型を付ける。取り消し関数は何度呼んでも安全のまま |
| 保存 | `src/storage.ts` | ベスト記録の読み込み・更新・保存。失敗しても例外を投げない | `storage.js` に型を付ける |
| 画面 | `src/App.tsx`、`src/components/*`、`src/hooks/useGame.ts` | 状態を描画し、入力を状態遷移に流す | 新規（v1 の `app.js`・`index.html`・`style.css` の置き換え） |
| AI コメント（任意） | `worker/index.ts` | Cloudflare Workers。`POST /api/comment` を受け、Workers AI（`env.AI`）に問い合わせる | 新規 |
| 全体順位（任意） | `worker/score.ts`、`worker/leaderboard.ts`、`src/ranking.ts` | `POST /api/score` を受け、Durable Object `Leaderboard` で全セットの平均を数えて順位を返す（12章） | 新規 |

- ES モジュール（`import` / `export`）を使う。v1 の `module.exports` の分岐と、グローバルへの配置は廃止する。
- `logic.ts` は DOM・タイマー・`localStorage` に触らない。`timer.ts` の乱数と `storage.ts` の保存先は、テストで差し替えられるよう引数で受け取る（v1 と同じ）。
- 関数名・引数・戻り値は v1 の JSDoc の約束を守る（`initialState`、`next`、`summarize`、`randomDelay`、`scheduleGo`、`loadBest`、`updateBest`、`saveBest`）。

## 2. 状態遷移（FR-1〜FR-6, FR-8）

v1 の表と同じ。`statechart/` で検証済みの遷移を変えない。

| 状態 | 画面 | 入力 | 次の状態 |
|---|---|---|---|
| `idle` | 「反応速度ゲーム」、遊び方、「スタート」ボタン | START | `waiting` |
| `waiting` | 待機色（赤）「まだ待って…」 | GO（タイマー満了） | `go` |
| `waiting` | 同上 | PRESS | `foul` |
| `go` | 合図色（緑）「今押して！」 | PRESS | `roundResult`（5回目なら `finished`） |
| `roundResult` | 今回のミリ秒と「n / 5」 | PRESS | `waiting` |
| `foul` | 「フライング！」と、やり直しの案内 | PRESS | `waiting`（同じ回をやり直す） |
| `finished` | 5回の記録・平均・最速・ベスト記録 | START | `waiting`（新しいセット） |

- 表にない組み合わせでは、状態をそのまま返す。
- 状態は `phase` の1つの値で持ち、真偽値フラグを並べない。
- `next` は新しいオブジェクトを返し、引数を書き換えない。

### 2.1 検証済みのルール

`statechart/Reaction.tla` を TLC で検査し、次の5つが成り立っている。v2 でも、この表と実装がこのルールを破らないことを、テストで確かめる。

| ルール | 内容 |
|---|---|
| `CountInRange` | 記録の件数は 0〜5 件 |
| `FinishedExactlyAtFive` | 結果画面になるのは、ちょうど5件そろったときだけ |
| `NoTimerOutsideWaiting` | 待機中以外で、待機タイマーが動いていない |
| `FoulKeepsCount` | フライングしても回数は進まない |
| `NoDeadlock` | どの画面からも次に進める |

`NoTimerOutsideWaiting` は、「フライングしたら待機タイマーを取り消す」ことを前提に成り立つ。v2 では、タイマーの取り消しを React の `useEffect` のクリーンアップに置く（4.2 参照）。

## 3. データ構造

```ts
// logic.ts
export type Phase = 'idle' | 'waiting' | 'go' | 'roundResult' | 'foul' | 'finished';

export interface GameState {
  readonly phase: Phase;
  readonly times: readonly number[]; // 今セットの計測値（ms、整数）。最大5件
  readonly goAt: number | null;      // 合図色を描画したフレームの時刻（performance.now 基準）
  readonly lastMs: number | null;    // 直前の計測値
}

export type GameEvent =
  | { type: 'START' }
  | { type: 'GO'; at: number }
  | { type: 'PRESS'; at: number };

export interface Summary {
  readonly average: number; // 四捨五入した整数
  readonly fastest: number;
}

// storage.ts（localStorage キー: 'reaction-game:best'）
export interface Best {
  readonly bestAverage: number | null;
  readonly bestSingle: number | null;
}
```

## 4. 計測仕様（FR-3, NFR-1）

v1 と同じ。

1. 待機時間は `MIN_DELAY_MS + random() * (MAX_DELAY_MS - MIN_DELAY_MS)` で決める（1000〜4000ms）。
2. タイマー満了時に `requestAnimationFrame` を呼び、そのコールバック内で `GO` を送る。コールバック引数の時刻を `goAt` とする。
3. 入力は `pointerdown` で受ける。押した時刻は `event.timeStamp` を使う。
4. 反応時間は `Math.max(0, Math.round(event.timeStamp - goAt))`。
5. `Date.now()` は使わない。

### 4.1 定数

| 名前 | 値 | 置き場所 |
|---|---|---|
| `ROUNDS_PER_SET` | 5 | `logic.ts` |
| `MIN_DELAY_MS` | 1000 | `timer.ts` |
| `MAX_DELAY_MS` | 4000 | `timer.ts` |
| `STORAGE_KEY` | `'reaction-game:best'` | `storage.ts` |

### 4.2 React での扱い

- `useGame` フック（`src/hooks/useGame.ts`）が、`useReducer(next, initialState())` を持つ。`dispatch` するのは `GameEvent` だけ。
- `phase === 'waiting'` の間だけ、`useEffect` で `scheduleGo(at => dispatch({ type: 'GO', at }))` を呼び、クリーンアップで取り消し関数を呼ぶ。依存配列は `[phase]`。これにより、フライング・画面遷移・アンマウントのどの場合でも、古いタイマーが残らない。
- React の StrictMode（開発時にエフェクトを2回実行する）でも二重に鳴らないよう、`scheduleGo` の取り消しは何度呼んでも安全であること（v1 の約束）に依存する。
- 描画のたびに `performance.now()` を読まない。時刻は `GO` と `PRESS` のイベントで運ぶ。

## 5. 入力インターフェース

| 入力 | 動作 |
|---|---|
| 画面全体への `pointerdown` | `waiting`・`go`・`roundResult`・`foul` なら PRESS。`idle`・`finished` では何もしない。左ボタン（`event.button === 0`。タッチ・ペンの主接触も 0）の主ポインター（`event.isPrimary`）だけを受け、右・中クリックは無視する |
| Space / Enter キー | `idle`・`finished` なら START、それ以外は PRESS。`event.repeat` は無視する（NFR-8）。Ctrl / Alt / Meta を押しながらのキーは無視し、ブラウザ・OS のショートカットに任せる（`preventDefault` もしない）。Shift は受け付ける |
| 「スタート」「もう一度」ボタン | START（`click` で受ける。ブラウザは左ボタン以外で `click` を出さない） |

- 新しいセットを始める（START）のは、ボタンとキーだけ。`idle`・`finished` の画面は1画面に収まらないことがあり（横向き・文字の拡大）、スクロールを始めた指の `pointerdown` を START と区別できないため、画面へのタップでは始めない。
- 計測と進行（PRESS）は、反応時間を正しく取るため `pointerdown` の `event.timeStamp` のまま受ける。
- 結果画面の入力無視: `finished` に入ってから `RESULT_INPUT_GUARD_MS`（500ms、`src/input.ts`）のあいだは、キーと「もう一度」の START を無視する。最終回の連打（キーの押し直しや、出たばかりの「もう一度」に重なったタップ）で、結果画面がすぐ消えないようにするため。時間は、セットを終えた PRESS と START の `event.timeStamp` の差で測る。`idle` の START には設けない。
- `pointerdown` と `keydown` のハンドラーは、`App.tsx` の最上位の要素に1つずつ置く。
- ボタンの `pointerdown` が画面全体のハンドラーにも届かないよう、ボタン側で `stopPropagation` を呼ぶ。

## 6. 画面仕様（Mantine）

| 項目 | 内容 |
|---|---|
| ルート | `main.tsx` で `MantineProvider` を置き、`defaultColorScheme="auto"` で OS に追従する（FR-9） |
| 背景色 | 状態ごとに切り替える。待機=赤系、合図=緑系、フライング=橙系、それ以外=テーマの標準色。Mantine のテーマ色（`red`・`green`・`orange`）を使い、ライト・ダークの両方で文字のコントラストを保つ |
| 文字 | 大きな `Title` / `Text` で、状態・ミリ秒・「n / 5」を表示する |
| 結果画面 | `Paper` に、上から「結果」の見出し、平均・最速、全体順位（12.1）、AI コメント欄（9.1）、5回の記録の一覧、ベスト記録、「もう一度」ボタンの順に並べる |
| 幅 | 375px で横スクロールが出ない（NFR-3） |
| アクセシビリティ | 状態の変化を `aria-live="polite"` の領域で伝える。遊び方は変化ではないので、この領域の外に置く |

### 6.1 スマホ最適化（NFR-3）

| 項目 | 内容 |
|---|---|
| 設計の順番 | モバイルファースト。375px の縦画面で設計し、広い画面ではそれを中央に置く |
| 画面の高さ | タップ領域は画面全体にする。高さは `100dvh`（アドレスバーの出入りで崩れない単位）を使う |
| ノッチ・ホームバー | `index.html` の viewport に `viewport-fit=cover` を足し、文字とボタンは `env(safe-area-inset-*)` の内側に置く |
| 拡大の防止 | タップ領域に `touch-action: manipulation` を付け、ダブルタップの拡大と遅延を止める。ピンチでの拡大は禁止しない（アクセシビリティのため） |
| 長押し・文字選択 | タップ領域に `user-select: none` と `-webkit-touch-callout: none` を付け、長押しのメニューと文字選択を出さない |
| 引っ張って更新 | `overscroll-behavior: none` で、下に引っ張ったときの再読み込みとバウンドを止める |
| 2本指タップ | `pointerdown` は `event.isPrimary` が true のものだけ受け付ける。2本目の指は無視する |
| ボタンの大きさ | 「スタート」「もう一度」は高さ 48px 以上、親指で押しやすい画面下半分に置く |
| 文字の大きさ | ミリ秒の表示は画面幅に合わせて大きくする（`clamp()` などで 375px でも1行に収める） |
| 向き | 縦向きを基本にする。横向きでも崩れない |
| 振動（任意） | 対応端末では、合図とフライングで `navigator.vibrate` を短く鳴らす。非対応（iOS Safari など）では何もしない |
| 読み込み | 初回の読み込みを軽くする。画面側の JS は gzip 後 150KB 以内を目安にし、Mantine は使う部品だけを読み込む |

### 6.2 画面の文言（チュートリアル）

初めての人が説明なしで遊べるよう、各画面で「いま何をするか」と「どの色を待つか」を伝える。見出しは短く、補足は見出しの下に小さく出す。

| 状態 | 見出し | 補足（見出しの下） |
|---|---|---|
| `idle` | 反応速度ゲーム | 「遊び方」（番号付きの一覧、「スタート」ボタンの上）。保存済みのベスト記録もここに出す |
| `waiting` | まだ待って… | 緑になったら押してください（カウントダウンは出さない） |
| `go` | 今押して！（他の画面より大きく） | なし（一目で読めるように） |
| `roundResult` | 今回のミリ秒（例「280 ms」） | 画面をタップ（Space / Enter）で次の回へ |
| `foul` | フライング！ | 緑になる前に押しました。画面をタップ（Space / Enter）でやり直す |
| `finished` | （結果画面に切り替わる。6章の表「結果画面」） | — |

`idle` の遊び方:

1. 「スタート」を押すと、画面が赤くなります
2. 赤のあいだは押さずに待ちます（押すとフライング）
3. 緑になったら、すぐに画面をタップします（PC はクリックか Space / Enter）
4. 5 回の平均と最速を記録します

`waiting`・`go`・`roundResult`・`foul` では、見出しの下に「n / 5」も出す。

## 7. フライングの扱い（FR-4）

- `waiting` 中の PRESS で、`foul` に移る。待機タイマーは `useEffect` のクリーンアップで取り消される。
- フライングした回は記録に入れず、同じ回をやり直す（回数は進まない）。

## 8. 保存仕様（FR-7, NFR-2）

v1 と同じ。

- `finished` に入ったときに、`updateBest` で平均と最速を保存値と比べ、小さいほうを `saveBest` で保存する。保存の呼び出しは、`phase` が `finished` に変わったときの `useEffect` に置く（`next` の中では呼ばない。純粋関数を保つため）。
- 読み込み・書き込みは `try/catch` で囲む。失敗したらベスト記録の表示だけを省き、ゲームは続ける。
- 読み込んだ値が数値でない場合は `null` として扱う。

## 9. AI コメント（FR-10、任意）

ゲーム本体（計測・5回1セット・ベスト記録）の後に足す機能。本体は、この機能がなくても完結して動く。

| 項目 | 内容 |
|---|---|
| 構成 | 画面 → Cloudflare Workers（`worker/index.ts`）→ Workers AI バインディング（`env.AI`）。API キーは不要で、画面側のコードに秘密情報を置かない |
| 呼び出し | `finished` に入ったとき、画面から `POST /api/comment` を1回だけ呼ぶ |
| リクエスト | `{ "times": number[], "average": number, "fastest": number }`。5回の記録と平均・最速の数値だけを送る。個人情報は送らない（NFR-10） |
| 検査（Worker 側） | `times` は整数の配列で、長さが 5、各値が 0〜10000。範囲外は 400 を返す。`average`・`fastest` は `times` から再計算し、送られた値は使わない |
| モデル | Workers AI のオープンウェイトモデル。モデル名は環境変数 `AI_MODEL` で指定し、コードに固定しない。既定は `@cf/google/gemma-4-26b-a4b-it`。`chat_template_kwargs: { enable_thinking: false }` を必ず付ける（`notes/ai-model-selection.md`） |
| 出力 | 日本語で「良い点：」「課題：」「次の一手：」で始まる 3 行。160 文字（改行を含む）まで。整え方と形に従わなかったときの扱いは 9.2 |
| プロンプト | 記録から出した特徴（平均と目安、最速・最遅の回、差、標準偏差、前後半の差）と、Worker が選んだ観点 1 つ、その観点の決まった候補から記録で選んだ助言 1 つを渡す（9.2）。利用者の入力文を含めない |
| 停止スイッチ | var `AI_ENABLED`。AI を止めるときの主な手段。`"true"` 以外（未設定を含む）のとき、Worker は回数制限も数えず AI も呼ばずに 204 を返し、画面はコメント欄を出さない。Cloudflare のプラン（無料か有料か）を確かめるまで、本番は `"false"` で動かす |
| 回数制限（IP ごと） | 付ける（NFR-10）。`ratelimits` バインディング `COMMENT_LIMITER` で接続元ごとに **60 秒あたり 5 回**まで（`01_REQUIREMENTS.md` の未決 2、決定済み）。IPv4 はアドレス、IPv6 は /64 単位。IPv4-mapped の `::ffff:a.b.c.d`・`::ffff:XXXX:XXXX` は中の IPv4 アドレス。接続元は `CF-Connecting-IP` で決める。Cloudflare 経由なら必ず付くので、無い・空なら共通のキーで数えずに 400 を返す。`ratelimits` は Cloudflare の拠点ごとに数えるので、全体の上限には使わない |
| 日次の予算（全体） | 無料枠を超えると失敗または課金になるため、AI を呼ぶ回数を 1 日（UTC）単位で全体で数える。SQLite 版 Durable Object `AiBudget`（`worker/ai-budget.ts`、バインディング `AI_BUDGET`）の 1 インスタンスを `idFromName("global")` で呼び、`consume(clientKey)` で 1 回分を使う。上限は var `AI_DAILY_LIMIT`（既定 900）。`"0"` は「AI を呼ばない」として扱い、毎回 429 を返す（`AI_DAILY_LIMIT_PER_CLIENT` も同じ。どちらかが 0 なら Worker が Durable Object を呼ばずに 429 を返す）。0 以上の整数でない値（未設定・空・負・小数・数字以外）は 900 に戻す。3 行のコメントの gemma-4 は 1 回平均約 6 Neurons（最大 7.1、9.2 の実測）で、入力が長さの上限（約 600 トークン）・出力が上限の 160 トークンまで伸びても約 9.8 Neurons なので、900 回で最悪でも約 8,850 Neurons となり、無料枠（1 日 10,000 Neurons）に 1 割ほど余裕を残して収まる（9.2）。以前の 2000 回のままだと平均でも約 12,000 Neurons になり超えるので、2026-12-13 に 900 回に下げた（1000 回では最悪で約 9,850 Neurons と余裕がほぼ無い） |
| 日次の上限（接続元ごと） | 1 つの接続元が全体の予算を使い切れないよう、同じ `AiBudget` で接続元ごとの 1 日（UTC）の回数も数える。`clientKey` は回数制限と同じキー（IPv4 はアドレス、IPv6 は /64、IPv4-mapped は中の IPv4）。上限は var `AI_DAILY_LIMIT_PER_CLIENT`（既定 20）。`"0"` は「AI を呼ばない」、0 以上の整数でない値は 20 に戻す。`consume` は全体と接続元の両方が上限の手前のときだけ両方を 1 増やして `'ok'` を返し、どちらかが上限なら何も増やさず、全体の上限なら `'global'`、接続元の上限なら `'client'` を返す（両方なら `'global'`。1 つのトランザクションで行う）。段階的デプロイの間は新旧が両方向に混ざるので、両方を扱う。(1) 旧版 Worker → 新版 Durable Object: 旧版 Worker 向けに `tryConsume(clientKey)` を boolean のまま残す（`consume` と同じ数を使い、`'ok'` のときだけ `true`）。断りの文字列を「通す」と読み違えないようにするため。(2) 新版 Worker → 旧版 Durable Object（`consume` が無い）: `consume` が「メソッドが無い」で失敗したとき（workerd は `TypeError`、文言 `The RPC receiver does not implement the method "consume".` を投げる。wrangler dev で実測）だけ、そのリクエストで 1 回 `tryConsume` に回す。`true` なら `'ok'`、それ以外は `'client'` として 429（理由が分からないので全体の予算切れとしては覚えない）。`consume` で何も数えていないので二重には数えない。それ以外の失敗、`tryConsume` の失敗は 502。新版 Worker が `tryConsume` を呼ぶのはこの場合だけ。60 秒 5 回の制限だけでは 1 つの IP から 1 日 7,200 回送れて全体の予算（当時 2000 回、今は 900 回）を 1 つで使い切れたが、20 回にすると使い切るには 45 個の接続元が要る（IPv6 では 1 契約でそろう。「予算の使い切り」を参照） |
| 予算の保存 | `ctx.storage.sql` の 2 つの表に今日の回数を持つ。`usage_total(day, count)` と `usage_by_client(day, client, count)`（主キー `(day, client)`）。日付が変わった後の最初の呼び出しで前日までの行を消す。呼び出しが無い間（`AI_ENABLED` が `"true"` 以外、上限が `"0"` など）は、次の呼び出しまで前日までの行も残る（`client` は IP から作るキー。12章「保存の形」と同じ） |
| 予算切れの記憶 | `consume` が `'global'` を返したら、Worker はその UTC の日付と時刻（`Date.now()`）を isolate のメモリ（`worker/budget-cache.ts` のモジュールの変数）に覚え、`GLOBAL_EXHAUSTED_TTL_MS`（60 秒）の間は Durable Object を呼ばずに 429 を返す。予算切れの後も全リクエストが 1 つのインスタンスに集まらないようにするため。60 秒たつ、UTC の日付が変わる、時計が覚えた時刻より前に戻る、のどれかで覚えた値は使わず、また Durable Object に聞く。日付の区切りは Worker と Durable Object の時計で別々に決まるので、UTC 0 時の前後で時計がずれると前日の予算切れを翌日分として覚えることがある。短く区切るのは、そのときも 1 日中 429 を返し続けないようにするため。`'client'` は他の接続元に関係ないので覚えない。保存はしないので、isolate ごとに 1 回は Durable Object に聞く |
| 失敗時の予算 | AI の呼び出しが失敗しても（502）、使った 1 回分は返さない。失敗する前に Workers AI 側で Neurons を使っていることがある（タイムアウト・途中で切れた応答など）ため。返すと、わざと失敗させる呼び出しを繰り返して上限より多く AI を呼べてしまう。返さないので、AI を呼んだ回数は必ず上限以下に収まる |
| 検査の順番（Worker 側） | メソッド → Origin → Content-Type → 本文 → JSON → 停止スイッチ（`AI_ENABLED`）→ 接続元 IP（`CF-Connecting-IP`、無ければ 400）→ IP ごとの回数制限 → 日次の予算（全体と接続元ごと）→ AI。IP ごとの制限・日次の予算に当たったら 429（`{ "error": "rate_limited" }`）、どちらかの確認自体が失敗したら AI を呼ばずに 502 |
| 予算の使い切り | 全体の予算は全利用者で共有する。接続元ごとの上限（既定 20 回）があるので 1 つの接続元では使い切れない。IPv4 では当日分を使い切るのに約 45 個のアドレスが要る。一方 IPv6 は /64 単位で数えるので、/56・/48 を割り当てられた 1 契約は中の /64 を替えるだけで 45 個の接続元になれる（/48 が 1 つあれば足り、60 秒 5 回の制限の下でも数分で使い切れる）。それでも受け入れる。IPv6 を /48 で数えないのは、同じ通信会社から /48 の中の /56・/64 を割り当てられた別の契約者たちを 1 つの接続元にまとめてしまい、1 人が上限を使うと同じ /48 の他の人までコメントを受け取れなくなるため。使い切られても困るのは UTC 0 時まで AI コメントが出ないことだけで、ゲームと結果表示は変わらず動く（AC-9）。課金と無料枠の超過は予算で止まる。画面は 429 を受けたらコメント欄を出さない |
| タイムアウト | 3 秒で打ち切る（3 行にしてからの実測は中央値 1.7 秒・p95 2.7 秒・最大 2.7 秒で、3 秒に収まる。9.2）。画面側の `fetch` にも 5 秒のタイムアウトを付ける。呼び出し側の `signal` とまとめるのに `AbortSignal.any` は使わない（Safari 17.4 から。16.4〜17.3 では例外になる）。`AbortController` 1 つを、呼び出し側の abort と `setTimeout` のどちらでも abort し、終わったらタイマーと登録を外す |
| 失敗時 | 画面はコメント欄を出さない。エラーは画面に表示しない。ゲームと結果表示は変わらない（AC-9） |

### 9.1 画面の表示（コメント欄）

コメント欄は 3 つの状態を持つ。状態は `useAiComment`（`src/hooks/useAiComment.ts`）が `{ status: 'loading' | 'ready' | 'none', text? }` で返し、`AiComment`（`src/components/AiComment.tsx`）が描く。

| 状態 | いつ | 表示 |
|---|---|---|
| `loading` | `finished` に入った最初の描画から、そのセットの返事が来るまで | カードに小さな `Loader` と「AI がコメントを考えています…」（`data-testid="ai-comment-loading"`） |
| `ready` | コメントの文が届いた | カードに小さな太字のラベル「AI からのひとこと」と、本文（`md`、行の高さ 1.7、薄い色にしない）。本文は改行を `white-space: pre-line` で見せ、行の先頭が「良い点：」「課題：」「次の一手：」ならそこだけ太字（`strong`）にする。3 行あるので `lg` だと 375px で縦に長くなりすぎるため `md` にした。本文だけを持つ要素に `data-testid="ai-comment"`（その文字は届いた文と同じで、改行を含む） |
| `none` | `finished` 以外、AI 停止中（204）、回数制限（429）、失敗、タイムアウト、中断（「もう一度」）、空の文 | カードを出さない（AC-9） |

| 項目 | 内容 |
|---|---|
| 置き場所 | 結果画面の平均・最速のすぐ下、5回の記録の一覧より上。375×812 の縦画面で、3 行のコメントのカード全体がスクロールせずに見える（E2E で `toBeInViewport({ ratio: 1 })`）。「もう一度」ボタンの直前には置かない |
| カード | Mantine の `Paper`（枠線あり、左の枠を太く）。背景は `--mantine-color-blue-light`、枠は `--mantine-color-blue-outline`、ラベルと読み込み中の文言は `--mantine-color-blue-light-color`。ライト・ダークのどちらでも、ラベルと本文は背景に対して 4.5:1 以上。`Alert` は `role="alert"`（割り込みの読み上げ）になるので使わない |
| 幅 | 区切りのない長い文でも `overflow-wrap: anywhere` で折り返し、375px で横スクロールを出さない（V-9）。横向き（667×375）でも崩れない |
| 読み上げ | `aria-live="polite"` の領域を結果画面の最初から 1 つだけ置き、カードはその中に出し入れする（本文と同時に領域を差し込むと読み上げられないため）。読み込み中の文言は最初に 1 回だけ読まれる（`Loader` は `aria-hidden`、回っても DOM は変わらない）。本文が届くと同じ領域の中身が「ラベル＋本文」に替わって読まれる |
| リクエスト | 1 セットにつき 1 回。StrictMode の二重実行でも重ねない。「もう一度」とアンマウントで中断し、遅れて届いた返事は使わない。例外は投げない |

### 9.2 コメントの中身（プロンプトと出力の形）

「前向きに励ます一言」だけを頼むと、どの記録にも「素晴らしい」「この調子」のような似た文が返った（`notes/ai-model-selection.md` の実測）。そこで、Worker が記録から特徴と観点を決めて渡し、AI には「良い点・課題・次の一手」の 3 行を、実際の数字を入れて書かせる。

**特徴（`worker/analysis.ts` の `analyzeSet`）**: 平均（四捨五入）、最速と最速の回、最遅と最遅の回（同じ値なら最初の回）、最速と最遅の差、母標準偏差（四捨五入）、前後半の差（4・5 回目の平均 − 1・2 回目の平均、四捨五入。正なら後半のほうが遅い。観点の判定も丸めた値で行い、プロンプトの数字と食い違わないようにする）、平均からの目安。

| 目安 | 平均 |
|---|---|
| とても速い | 200 ms 未満 |
| 速い | 200〜249 ms |
| ふつう | 250〜299 ms |
| ややゆっくり | 300〜349 ms |
| ゆっくり | 350 ms 以上 |

目安は大人が画面の色の変化に反応する時間のおおまかな区切りで、年齢・端末（画面の遅れ、タッチかキーか）で大きく変わる。点数や評価としては使わない。

**観点**: 上から順に見て、最初に当てはまったもの 1 つ。同じ記録なら必ず同じ観点になる（乱数を使わない）。

| 順 | 観点 | 条件 | 助言の候補（記録の合計を候補の数で割った余りの位置の 1 つだけを渡す。`pickTip`） |
|---|---|---|---|
| 1 | 立ち上がり | 1 回目 − 2〜5 回目の平均 ≥ 80 ms | 1 回目の前に指を軽く置いて構える／スタート前に一度ゆっくり息を吐く／1 回目から画面の中央を見て待つ |
| 2 | 後半の集中 | 前後半の差 ≥ 40 ms（後半が遅い） | 回の間に肩の力を抜いて息を吐く／4・5 回目の前に目線を中央に戻す／疲れたらセットの間に少し休む |
| 3 | ばらつき | 最速と最遅の差 ≥ 120 ms | 毎回同じ指を同じ位置に置く／合図を予想して先に動かない／毎回合図の前に息を整える |
| 4 | 構え方 | 平均 ≥ 350 ms | 指を置いたまま待ち浮かせない／画面の中央を見て色の変化に集中する／肩と腕の力を抜く |
| 5 | 維持と次の目標 | どれにも当てはまらない | 毎回同じ姿勢と指の位置で待つ今の構えを続ける／合図を予想せず見てから押すやり方を続ける／セットの間に少し休む |

候補の正確な文言は `worker/prompt.ts` の `FOCUS_TIPS`。体を痛めない・誰でもすぐ試せるものに限り、AI には候補の外の練習法を作らせない。候補を全部渡してモデルに選ばせると、記録が違っても同じ候補に偏った（維持と次の目標で 21 回中 14 回が同じ）ので、Worker が記録から 1 つ選んで渡す。同じ記録なら同じ助言になる。

**そろっているセット**: 最速と最遅の差が `STEADY_SPREAD_MS`（30 ms、`worker/analysis.ts`）未満なら「そろっている」（`isSteady`）とする。観点が維持と次の目標でそろっているときは、数 ms の差を「乱れ」「遅れ」と書かせず、数字つきの次の目標（平均を縮めて最速に近づける、または最速を約 `NEXT_TARGET_STEP_MS`（10 ms）縮めた値を目指す。0 ms は下回らない）を課題にさせる。そろっていなければ「安定」とは書かせず、平均と最速の差を縮めることを課題にさせる。

**プロンプト（`worker/prompt.ts`）**: システムには次を求める。

- 3 行だけ。各行は「良い点：」「課題：」「次の一手：」で始まる 1 文で、40 文字前後
- 良い点は、渡した数字の中で最速の回・ばらつきの小ささなど実際に良いところを 1 つ、何回目・何 ms を入れて書く
- 渡すのはこのセットの 5 回だけなので、「記録を更新」「自己ベスト」「前回より」など、過去のセットや自己記録と比べる言葉は使わない（以前は「記録を更新」のような言い過ぎが出た）
- 課題は観点と、その書き方（上の「そろっているセット」を含む）に従って、何回目・何 ms を入れて書く。観点の名前をそのまま書かない。観点と関係のない数 ms の差は取り上げない
- 次の一手は渡した助言 1 つを、次のセットで試す行動として書く
- 反応時間は ms が小さいほど速いので、改善の向きは「縮める」で書き、「引き上げる」「上げる」「伸ばす」「高める」は使わない（以前は「平均を 290 ms 付近まで引き上げましょう」のような逆向きの言い方が出た）。次の目標の例も「平均 X ms を縮めて最速 Y ms に近づける」と渡す
- 数字は渡された値だけを使う。「素晴らしい」「その調子」「頑張りましょう」のような中身のない褒め言葉、前置き・まとめ・絵文字・英語・記号は使わない

利用者側の本文は、各回の記録、平均と目安、最速・最遅とその回、差・標準偏差・平均と最速の差、前後半の比較（「前半（1・2回目の平均）と後半（4・5回目の平均）では後半が N ms 遅い」。「4〜5回目」と書くと「4 回目から 5 回目にかけて」と読み違えたため）、観点と課題の書き方、次の一手に使う助言の 7 行。

**呼び出しの設定（`worker/index.ts`）**: `max_tokens: 160`（`AI_MAX_TOKENS`）、`temperature: 0.9`（`AI_TEMPERATURE`）、`chat_template_kwargs: { enable_thinking: false }`。

**出力の整え方（`worker/comment-text.ts`）**:

- 途中で切れた応答（`finish_reason` が `stop` でない）・文字列でない・想定外の形は使わない（502）
- 行ごとに前後の空白、`**`・`__`・`` ` ``、行頭の `-`・`*`・`・`・`#`・番号を取り除き、空の行とラベルだけの行を落とす。「良い点:」（半角）・「【良い点】」は「良い点：」にそろえる
- 3 つのラベルがそろえば、その 3 行だけをラベルの順に返す（前置き・まとめの行は落とす。同じラベルが 2 回あれば最初の行）
- そろわなければ（形に従わなかったとき）、残った行をそのまま返す。ラベルの無い助言でも、出ないよりは役に立つため
- 160 文字（コードポイント数、改行も 1 と数える。`MAX_COMMENT_LENGTH`）に入る行だけを前から残す。1 行目だけで超えるときはその行を切り詰める
- 何も残らなければ null（502、画面はカードを出さない）

**実測（2026-12-13、`wrangler dev` から実物の Workers AI を 39 回。改善後にさらに 12 回）**: 速く安定・ゆっくり安定・上下にばらつく・後半ほど遅い・1 回目だけ遅い・1 回だけ飛び抜けて遅い・徐々に速くなる・ふつうで安定・とても速い・とても遅くばらつく、の 10 通りの記録で試した。

| 項目 | 結果 |
|---|---|
| 応答時間（`env.AI.run` の前後） | 中央値 1.7 秒、p95 2.7 秒、最大 2.7 秒（51 回）。3 秒の打ち切りはそのまま |
| 出力トークン | 中央値 66、最大 80（上限 160 はその 2 倍） |
| 入力トークン | 約 400〜490（改善後は最大 562。そろっているセットの目標の例の分） |
| Neurons / 回 | 平均 5.5、最大 6.4。改善後の 12 回は平均 6.0、最大 7.1（以前の 1 行のコメントは約 1.7） |
| 整えた後の長さ | 中央値 103 文字、最大 118 文字 |
| 3 行の形 | 39 回すべて従った |
| 禁止した褒め言葉 | 0 回。禁止の 1 行を外すと「非常に優れた」などの薄い強調が 3 回中 2 回、入れると 36 回中 3 回だったので入れている（回数が少ないので目安） |
| 改善後の 12 回 | 「更新」「自己ベスト」「前回」などの言い過ぎ 0 回、3 行の形 12 回。速く安定した 4 セットの課題はすべて数字つきの次の目標になった。次の一手は速く安定 4 セットで 3 種類、ゆっくり安定 4 セットで 3 種類 |
| temperature | 0.9 でも形は崩れず、同じ記録でも言い回しが変わった。0.8 との差は 1 回だけでは見えなかったので、言い回しが変わりやすい 0.9 にした |

実際の出力の例（どれも整えた後の文そのまま）:

- 1 回目だけ遅い（420, 260, 250, 255, 248）: 「良い点：5回目の248 msが最も速く、後半に向けて記録が向上しています。／課題：1回目が420 msで、2回目以降と比べて160 msの遅れがあります。／次の一手：1回目の前に指をキーか画面に軽く置いて構えておくことを試してください。」
- 後半ほど遅い（230, 240, 260, 320, 360）: 「良い点：1回目の230msが最も速く反応できています。／課題：後半の集中力が欠け4・5回目が前半より105ms遅くなっています。／次の一手：4回目と5回目の前に目線を画面の中央に戻します。」
- 速く安定（210, 205, 215, 208, 212、改善後）: 「良い点：2回目の205 msが最も速く反応できています。／課題：最速の205 msをさらに10 ms縮めて195 msを目指しましょう。／次の一手：毎回同じ姿勢と指の位置で待つ今の構えを続けてください。」
- 速く安定（195, 201, 190, 198, 204、改善後）: 「良い点：3回目に190 msを出せており、反応の速さが際立っています。／課題：平均198 msを最速の190 msに近づけることを目指してください。／次の一手：合図を予想せず色が変わるのを見てから押す今のやり方を継続してください。」

**無料枠の見積もり**: gemma-4 の料金は入力 100 万トークンあたり 9,091 Neurons、出力 27,273 Neurons。入力の長さはシステムと本文を合わせて 860 文字（`MAX_INPUT_CHARS`）以下で、どの記録でもこれを超えないことをテストで確かめる（極端な記録と 20,000 通りの疑似乱数の記録）。実測では 1 文字あたり 0.68〜0.69 トークンだったので、0.7（`TOKENS_PER_CHAR`）として入力は最大約 600 トークン（約 5.5 Neurons）、出力が上限の 160 トークン（約 4.4 Neurons）で 1 回最大約 9.8 Neurons。日次の予算 900 回で最悪でも約 8,850 Neurons、実測の平均（約 6 Neurons）なら約 5,400 Neurons で、無料枠の 1 日 10,000 Neurons に 1 割ほど余裕を残して収まる（この計算もテストで確かめる）。`AI_MODEL` を替えたら料金が変わるので、計算し直す。

## 10. 配信

| 環境 | 手段 |
|---|---|
| ローカル | `npm run dev`（Vite + `@cloudflare/vite-plugin`）。Worker・回数制限・Durable Object もローカルで動く。課金を避けるため、`vite dev` のときだけ `vite.config.ts` が var `AI_STUB="true"` を足し、Worker は本物の Workers AI を呼ばず決まった 3 行の見本（`STUB_COMMENT`、9.2 と同じ形）を返す（検査・回数制限・日次の予算はそのまま通す）。ビルド（本番に出すもの）・`vite preview`・`wrangler dev` には足さない。本物の AI を試すときは `.dev.vars` に `AI_STUB=false` を書いて開発サーバーを起動し直す（`.dev.vars` は vars を上書きする）。本番の `wrangler.jsonc` には `AI_STUB` を書かない |
| 本番 | Cloudflare Workers（静的アセット付き）。デプロイ先は SHINODA の Cloudflare アカウント。静的アセット（`dist`）と Worker（`worker/index.ts`）を1つの Worker で配信する。`/api/*` だけを Worker のコードで処理する |
| バインディング | `wrangler.jsonc` に AI バインディング（名前 `AI`）、`ratelimits` バインディング（`COMMENT_LIMITER`、`SCORE_LIMITER`）、Durable Object（`AI_BUDGET` → クラス `AiBudget`、`LEADERBOARD` → クラス `Leaderboard`。`migrations` の `new_sqlite_classes` で、`v1` が `AiBudget`、`v2` が `Leaderboard`）を宣言する。適用した `migrations` の tag は書き換えず、足すだけにする |
| 変数 | `AI_MODEL`・`AI_ENABLED`・`AI_DAILY_LIMIT`・`AI_DAILY_LIMIT_PER_CLIENT`・`RANKING_ENABLED`・`RANKING_DAILY_LIMIT`・`RANKING_DAILY_LIMIT_PER_CLIENT` は var。開発用の `AI_STUB` は `wrangler.jsonc` に書かない。`.dev.vars.example` に 8 つの項目名をコメントとして書く（`.dev.vars` に書いた値は vars を上書きするため）。秘密情報はない |
| CSP | `index.html` の `<meta http-equiv="Content-Security-Policy">` で付ける（AI の出力を表示するページの多層防御）。`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`。`style-src` の `'unsafe-inline'` は Mantine が実行時に入れる `<style>` のため。開発サーバーの React Refresh のインラインスクリプトは Vite がこの meta より前に入れるので、`npm run dev` もこのまま動く。E2E が本番ビルドで違反の無いことを確かめる |
| 埋め込みの禁止 | `frame-ancestors` は meta の CSP では効かないため、`public/_headers`（Workers Static Assets が読む）で静的アセットの応答ヘッダーとして付ける。`Content-Security-Policy: frame-ancestors 'none'` と、古いブラウザ向けの `X-Frame-Options: DENY`。ヘッダーの CSP は `frame-ancestors` だけで、ほかの指令は meta が正本（2 つの CSP は両方が効く） |
| デプロイの起動 | **暫定で手動**（`01_REQUIREMENTS.md` の未決 5、決定済み）。SHINODA が `main` のクリーンな checkout から、`wrangler versions upload` で Preview URL を作って確かめ、`wrangler versions deploy` で本番に出す。恒久策は Cloudflare Workers Builds（GitHub 連携。OKE の許可が要る）。手順は `03_STRUCTURE.md` の 6.1。Durable Object の `migrations` を足した版（全体順位を入れる版の `v2` など）は `versions upload` では出せないので、`npx wrangler deploy` で出す |

## 11. 検証仕様

v1 の V-1〜V-7 を引き継ぎ、v2 で加わるものを足す。

| ID | 手順 | 期待結果 | 対応 | 自動化 |
|---|---|---|---|---|
| V-1 | スタートから色変化までの時間を5回計る | すべて 1000〜4000ms | AC-1 | E2E（時計を操作） |
| V-2 | 色変化後にクリック | 正の整数ミリ秒が表示される | AC-2 | E2E |
| V-3 | 待機中にクリック | 「フライング」表示、回数が進まない | AC-3 | 単体 + E2E |
| V-4 | 5回計測 | 平均（四捨五入）と最速が記録と一致 | AC-4 | 単体 |
| V-5 | セット終了後にリロード | ベスト記録が表示される | AC-5 | E2E |
| V-6 | 「もう一度」を押す | 回数が 1 / 5 に戻る | AC-6 | E2E |
| V-7 | `localStorage` を使えない状態で開く | ゲームが最後まで動く | AC-8 | E2E |
| V-8 | OS をダークにして開く | ダークの配色になる | AC-7 | E2E（`colorScheme` エミュレーション） |
| V-9 | 画面幅 375px で一通り遊ぶ | 横スクロールが出ない | NFR-3 | E2E |
| V-10 | フライング直後に待機時間が過ぎるのを待つ | 古いタイマーで合図が出ない（`NoTimerOutsideWaiting`） | 2.1 | 単体（フェイクタイマー）+ E2E |
| V-12 | スマホのエミュレーション（iPhone・Android、`hasTouch`）で、タップだけで1セット遊ぶ（開始は「スタート」「もう一度」のタップ）。連打・長押し・2本指タップ、横向き（667×375）で `idle` のボタン以外に触れる操作も試す | 最後まで遊べ、拡大・長押しメニュー・文字選択・2重計測が起きない。ボタン以外に触れても新しいセットは始まらない | AC-11 | E2E（Playwright の端末エミュレーション） |
| V-11 | 【任意】AI の呼び出しを失敗させる（通信の失敗・204） | 結果画面が通常どおり表示され、コメント欄のカード（読み込み中を含む）は残らない。返事を遅らせると、待つ間は読み込み中のカード、届いたらラベル付きのカードが出る（9.1） | AC-9 | E2E（ネットワークを失敗・遅延させる） |
| V-13 | 【任意】1 セット遊び、`/api/score` の返事を遅らせる・204・通信の失敗・429 にする | 待つ間は「順位を計算中…」、届いたら平均・最速のすぐ下に「全体順位 N 位 / M セット（上位 P%）」。失敗・停止中は何も出さず（読み込み中も残らない）、結果画面のほかの部分は変わらない。375px で横スクロールが出ない。ライト・ダークで背景に対して 4.5:1 以上（12.1） | 12章 | 単体 + E2E（`/api/score` を差し替える） |

テストの方針は、`03_STRUCTURE.md` の「テスト」の章に書く。

## 12. 全体順位（任意）

ゲーム本体の後に足す機能。誰がいつ遊んだセットも、すべて 1 つの集計に入れ、結果画面に「今のセットが、これまでに遊ばれた全セットの中でどのあたりか」を出す。名前は聞かず、人ごとの記録も持たない。競争の記録ではなく、「自分が今どれぐらいの位置にいるか」を知るための目安とする。本体は、この機能がなくても完結して動く。

| 項目 | 内容 |
|---|---|
| 順位の基準 | 5 回の**平均**（`summarize` の四捨五入した整数 ms）。小さいほど上位 |
| 呼び出し | `finished` に入ったとき、画面から `POST /api/score` を 1 回だけ呼ぶ（`src/hooks/useRanking.ts`）。範囲外の回（下の「受け付ける範囲」）を含むセットは送らない |
| リクエスト | `{ "times": number[] }`。5 回の記録の数値だけを送る。名前・平均などは送らない（送られても使わない） |
| 受け付ける範囲 | 各回は `MIN_PLAUSIBLE_MS`（100）〜 `MAX_PLAUSIBLE_MS`（5000）の整数（両端を含む、`src/ranking.ts`）。外れた回を含むセットは 400 で、何も数えない。理由: 人が見てから押すまでには、どれだけ速くても 100ms 前後かかり、それより速いのは合図の前に押し始めたまぐれ。5 秒以上は画面から目を離していたなどで、反応速度の比較にならない。どちらも集計に入れると目安が狂う。ゲームの記録そのものには上限が無く、AI コメント（9章）は 0〜10000 を受け付けるが、順位はこの範囲に絞る。範囲を絞ると、表の行数も最大 4,901 行で止まる |
| 平均の計算 | Worker が `times` から `summarize`（`src/logic.ts`、画面と同じ関数）で計算する。式を二重に書かない |
| 応答 | 200 `{ "rank": number, "total": number }`。`rank` は 1 以上 `total` 以下、`total` はこのセットを含めた全セット数。`Cache-Control: no-store` |
| 検査の順番（Worker 側） | `/api/comment` と同じ考え方。メソッド（POST 以外は 405、`Allow: POST`）→ Origin（同一オリジン以外は 403）→ Content-Type（`application/json` 以外は 415）→ 本文（1,024 バイトまで。超える・読めない・JSON でない・形が違う・範囲外は 400）→ 停止スイッチ（`RANKING_ENABLED`）→ 接続元 IP（`CF-Connecting-IP`、無い・空なら 400）→ IP ごとの回数制限（429、確認自体の失敗は 502）→ 1 日の上限（どちらかが `"0"`、または全体かこの接続元の上限切れを覚えている間は Durable Object を呼ばずに 429）→ Durable Object（上限で断られたら 429、失敗・想定外の返事は 502）。エラーの本文は `{ "error": "bad_request" \| "forbidden" \| "unsupported_media_type" \| "rate_limited" \| "ranking_unavailable" \| "method_not_allowed" }` だけで、詳細はログにだけ残す |
| 停止スイッチ | var `RANKING_ENABLED`。`"true"` 以外（未設定を含む）のとき、Worker は回数制限も数えず Durable Object も呼ばずに 204 を返し、画面は順位を出さない。`AI_ENABLED` とは別 |
| 回数制限（IP ごと） | `ratelimits` バインディング `SCORE_LIMITER`（`/api/comment` の `COMMENT_LIMITER` とは別に数える）で、接続元ごとに **60 秒あたり 5 回**まで。キーは `/api/comment` と同じ `rateLimitKey`（IPv4 はアドレス、IPv6 は /64、IPv4-mapped は中の IPv4）。1 セットは最短でも 7 秒ほどかかるので、休まず続けて遊ぶと当たることがあり、そのときは順位が出ないだけ。IPv6 を /64 でまとめるのは `CF-Connecting-IP` に本当の IPv6 アドレスが入る前提。Cloudflare のゾーン設定「Pseudo IPv4」を「Overwrite Headers」にすると、IPv6 の接続元が 1 アドレスごとに別の IPv4 アドレス（240.0.0.0/4）に置き換わり、/64 にまとめられず接続元ごとの上限をすり抜けられる。この設定は使わない（今は有効にしていない） |
| 1 日の上限 | `ratelimits` は拠点ごとに数えるので全体の上限にならない。Durable Object の無料枠（読み書きした行の数）はアカウントで共有していて、使い切ると AI コメントの日次予算（`AiBudget`）も失敗するため、受け付ける回数そのものに 1 日（UTC）の天井を付ける。全体は var `RANKING_DAILY_LIMIT`（既定 5000）、接続元ごとは var `RANKING_DAILY_LIMIT_PER_CLIENT`（既定 30。キーは回数制限と同じ）。`"0"` は「受け付けない」で、Worker が Durable Object を呼ばずに 429 を返す。0 以上の整数でない値（未設定・空・負・小数・数字以外）は既定値に戻す（AI の上限と同じ読み方、`worker/budget.ts`）。使い切ると UTC 0 時まで順位が出ないだけで、ゲームと AI コメントは動く |
| 上限切れの記憶 | Durable Object が上限で断ったら、Worker は返事が届いた時刻（`Date.now()` を await の後で取り直す）とその UTC の日付を isolate のメモリに覚え、その間は Durable Object を呼ばずに 429 を返す（`worker/budget-cache.ts`）。全体の上限（`'global'`）は `rankingBudgetCache` に 1 つだけ、60 秒（`GLOBAL_EXHAUSTED_TTL_MS`）覚える（9章「予算切れの記憶」と同じ決まり）。接続元の上限（`'client'`）は `rankingClientCache` に接続元のキーごとに 10 分（`CLIENT_EXHAUSTED_TTL_MS`）覚え、その接続元だけを断る（ほかの接続元は Durable Object に聞く）。断られた接続元が送り続けても、Durable Object の要求（AI コメントと共有の無料枠）を使わせないため。接続元ごとの上限は 1 日単位で、断られた接続元はその日のうちは断られ続けるので、全体より長く覚える。接続元の記憶は最大 1,000 件（`CLIENT_EXHAUSTED_MAX_ENTRIES`）で、超えたらいちばん古く覚えたものから捨てる。UTC の日付が変わったら全部忘れる。接続元の記憶は時計の戻りを見ない（同じ isolate で重なったリクエストは前後した時刻で覚えるので、それを戻りと読むと全部を消してしまう。同じ日のうちなら長めに覚えても断る答えは変わらない）。どちらも AI コメントの記憶とは別に持ち、片方が切れても、もう片方は止めない。Durable Object の失敗は覚えない。保存はしない（isolate が終われば消える） |
| 集計（Durable Object） | SQLite 版 Durable Object `Leaderboard`（`worker/leaderboard.ts`、バインディング `LEADERBOARD`）の 1 インスタンスを `idFromName("global")`（`LEADERBOARD_NAME`）で呼び、RPC `submit(scoreMs, clientKey)` を呼ぶ。受け付けたら `{ ok: true, rank, total }`、上限で断ったら `{ ok: false, reason: 'global' \| 'client' }`（両方なら `'global'`）。`submit` は `ctx.storage.transactionSync` の 1 つのトランザクションで、(1) 前日までの送信回数の行を消し、(2) 今日の全体と接続元の送信回数を読んで上限を確かめ、(3) 上限の手前なら送信回数 2 つと `score_ms` の行を 1 増やす。上限なら何も保存しない。途中で失敗したら全部取り消す。`scoreMs` は Durable Object でも確かめ（範囲内の整数でなければ例外）、`clientKey` も `AiBudget` と同じく確かめる（空・64 文字超・文字列でなければ `'client'` で断る） |
| 順位の数え方 | 順位 = `scoreMs` より小さい平均のセット数の合計 + 1。同じ平均は同じ順位（同着）。全セット数 = 全行の `count` の合計。毎回 `score_counts` を全部読まない: 起動後に受け付けた最初の送信で、トランザクションが確定した後に `score_counts` を 1 回だけ読み、平均ごとの数を Fenwick tree（`worker/fenwick.ts`、大きさ 4,901）としてメモリに持つ（読んだ表には今のセットが入っているので、足さない）。起動しただけ・上限で断るだけでは読まない。表はコンストラクタの `ctx.blockConcurrencyWhile` の中で作る。その後はトランザクションが確定した後でだけ木を 1 増やし、順位と全セット数は木から O(log n) で出す。1 回の送信で読む行は、今日の全体と接続元の送信回数の 2 行だけ。正本は SQLite の表で、木は起動のたびに（その後の最初の受け付けで）表から作り直す |
| 保存の形 | 表は次の 3 つだけ（利用者の承認済み）。`score_counts(score_ms INTEGER PRIMARY KEY, count INTEGER NOT NULL)`（平均の整数 ms ごとのセット数）、`submissions_total(day TEXT PRIMARY KEY, count INTEGER NOT NULL)`（今日の送信回数、全体）、`submissions_by_client(day TEXT NOT NULL, client TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, client))`（今日の送信回数、接続元ごと）。`day` は UTC の `YYYY-MM-DD`。送信回数の 2 つは当日分だけを持ち、日付が変わった最初の送信で前日までの行を消す（`AiBudget` と同じ）。名前・時刻・1 セットごとの行は持たない。**IP から作るキーは持つ**: `submissions_by_client` の `client` は回数制限と同じキー（IPv4 はアドレスそのもの、IPv6 は /64 の部分、IPv4-mapped は中の IPv4）で、その日の送信回数と一緒に持つ。消すのは、UTC で次の日以降に最初の送信を受けたとき（その送信のトランザクションで前日までの行を消す。上限で断った送信でも消す）。送信が Durable Object に届かない間（`RANKING_ENABLED` が `"true"` 以外、上限が `"0"`、誰も遊ばない）は、次に届くまで前日までの行も残る。`LEADERBOARD_NAME` を切り替えたら、前のインスタンスの行はそのまま残る（消し方は `03_STRUCTURE.md` 6.1.3）。キーは記録（`score_counts`）とも時刻とも結び付かない。表はコンストラクタで `CREATE TABLE IF NOT EXISTS` で作るので、表を足しても `migrations` は `v2`（`new_sqlite_classes: ["Leaderboard"]`）のまま。**形を変えるときは利用者の承認を取る**（永続データの形。テストが形を固定している） |
| 無料枠の見積もり | Durable Object の無料枠（Workers Free）は 1 日に要求 100,000 回・読んだ行 5,000,000・書いた行 100,000 で、`AiBudget` と `Leaderboard` で共有する。**要求**: `/api/score` が Durable Object に届くと 1 回、`/api/comment` が `AiBudget` に届くと 1 回と、どちらも数える（断った呼び出しも数える）。受け付ける分は全体順位 5,000 回と AI コメント 900 回で合計 5,900 回。断る分は上限切れの記憶で減らす: 全体の上限切れの後は isolate ごとに 60 秒に 1 回、断られた接続元は isolate ごと・接続元ごとに 10 分に 1 回（1 日 144 回。記憶が無いと回数制限の上限の 1 日 7,200 回）しか届かない。断られた接続元が N 個あると、`Leaderboard` に届く要求は最大でおよそ N × 144 ×（その接続元の送信を受ける isolate の数）回になる。isolate が 1 つなら約 700 個の接続元で 1 日 100,000 回に届き、isolate が多いほど少ない接続元で届く。記憶の 1,000 件を超える接続元は、捨てられた分だけ多く届く（上限は N × 7,200 回）。`/api/comment` の接続元ごとの断り（`'client'`）は Worker で覚えない（9章）ので、`AiBudget` には 1 接続元から 1 日 7,200 回まで届き、約 14 個の接続元で 100,000 回に届く。使い切ったときの影響と受け入れる理由は下の R9。**行**: 受け付けた送信 1 回で読むのは 2 行、書くのは表 3 つの 1 行ずつ（索引の分を含めても数行）で、5,000 回なら書いた行は数万行に収まる。起動後の最初の受け付けで `score_counts` を全部読む分は下の「受け入れている危険」の R3 |
| 受け入れている危険 | 次の 4 つは設計として受け入れる。**R3（起動のたびの全件読み）**: Durable Object が起動した後、最初に受け付けた送信で `score_counts` を全部（最大 4,901 行）読む。上限で断るだけの送信では読まないので、読む回数は受け付けた送信の数（全体 5,000 回まで）と、起動の回数（休眠、つまりしばらく呼ばれないとメモリから外れることで決まる）の小さい方で抑えられる。表が埋まり、休眠の直後に毎回受け付けられる送信が来続ける最悪の場合、1 日に数百万行を読み、無料枠の 5,000,000 行に届きうる。届くと Durable Object が失敗し、その日は順位と AI コメントが出ない（ゲームは動く）。順位を毎回 O(log n) で出すための代わりで、行の数は平均の種類の数（最大 4,901）で頭打ちになる。**R6（偽の記録）**: もっともらしい偽の記録を送り続けると、全体順位を元に戻らない形でずらせる（`score_counts` に期限は無い）。回数制限と 1 日の上限で量を抑え、汚れたら `03_STRUCTURE.md` 6.1.3 の手順で作り直す。**R7（全体の上限の使い切り）**: 多くの接続元（IPv6 の /64 を替えるなど）から送ると、全体の 1 日の上限を早い時間に使い切れ、その日の残りは誰にも順位が出ない。ゲームと AI コメントは変わらず動き、UTC 0 時に戻る。**R9（Durable Object の要求数の使い切り）**: 多くの接続元（IPv6 の /64 を替えるなど）から、上限で断られた後も送り続けると、全体の上限に当たらないまま、`AiBudget` と共有の Durable Object の要求数（1 日 100,000 回）を使い切れる（上の「無料枠の見積もり」）。使い切られると、次の UTC 0 時まで AI コメントと全体順位が出ない。ゲームと結果表示は変わらず動く。接続元ごとの上限切れを 10 分覚えて減らし、続くときは `AI_ENABLED`・`RANKING_ENABLED` を `"true"` 以外にして止める |
| 悪用について | 誰でも範囲内のもっともらしい記録を作って送れる（本物のプレイかは確かめられない）。回数制限（60 秒 5 回）と 1 日の上限（接続元ごと 30 回、全体 5000 回）で送れる量に天井を付けるだけで、偽の記録は完全には防げない（IPv6 は /64 単位なので、/48 を持つ 1 契約は多くの接続元になれる。それでも 1 日に足せるのは全体の上限まで）。全体順位は目安で競争ではないので、これを受け入れる。止めたいときは `RANKING_ENABLED` を `"true"` 以外にする。汚れた順位を作り直す手順は `03_STRUCTURE.md` 6.1.3 |
| タイムアウト | 画面側の `fetch` に 5 秒（`SCORE_TIMEOUT_MS`）。中断の仕組みは 9章と同じ（`src/api/abort.ts` の `abortOnEither`、`AbortSignal.any` は使わない） |
| 失敗時 | 画面は順位を出さない。エラーは画面に表示しない。ゲームと結果表示、AI コメントは変わらない |

### 12.1 画面の表示（全体順位の行）

全体順位は 3 つの状態を持つ。状態は `useRanking`（`src/hooks/useRanking.ts`）が `{ status: 'loading' | 'ready' | 'none', rank?, total? }` で返し、`Ranking`（`src/components/Ranking.tsx`）が描く。1 セットに 1 回だけ送る仕組み（StrictMode の二重実行でも重ねない、「もう一度」とアンマウントで中断、遅れて届いた返事は使わない）は、AI コメントと共通の `useOncePerSet`（`src/hooks/useOncePerSet.ts`）が受け持つ。

| 状態 | いつ | 表示 |
|---|---|---|
| `loading` | `finished` に入った最初の描画から、そのセットの返事が来るまで | 「順位を計算中…」（`data-testid="ranking-loading"`） |
| `ready` | 順位が届いた | 「全体順位 123 位 / 4,567 セット（上位 3%）」（太字、`data-testid="ranking"`）。全体が 1 セットなら「全体順位 1 位（最初の記録です）」 |
| `none` | `finished` 以外、範囲外の回を含むセット、停止中（204）、回数制限（429）、失敗、タイムアウト、中断（「もう一度」） | 何も出さない |

| 項目 | 内容 |
|---|---|
| 置き場所 | 結果画面の平均・最速のすぐ下、AI コメント欄より上 |
| 文言 | 数は `toLocaleString('ja-JP')`（3 桁区切り）。上位の割合は `ceil(rank / total × 100)`、最小 1%（整数のまま割り、浮動小数点の誤差で 1 つ上がらないようにする。`topPercent`） |
| 大きさ | 読み込み中と順位は同じ大きさ（`sm`）の 1 行。届いたときに下の AI コメント欄が動かない。375px 幅の中身（約 300px）に、セット数 4 桁までは 1 行で収まる（Chromium 280px、WebKit 268px で実測）。それより大きい数は折り返し（`overflow-wrap: anywhere`）、横スクロールは出さない |
| 色 | 標準の文字色。ライト・ダークのどちらでも結果のパネルの背景に対して 4.5:1 以上 |
| 読み上げ | 順位が届いたときに 1 回だけ、控えめに読む。`aria-live="polite"`・`aria-atomic="true"` の領域を `loading` のときから置き、順位はその中に入れる（届いてから領域ごと差し込むと読まれないため）。「順位を計算中…」は領域の外に置いて読ませない（AI コメント欄の読み込み中の読み上げと重ねないため）。AI コメント欄の領域とは別の領域で、入れ子にしない |
