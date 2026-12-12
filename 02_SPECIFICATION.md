# 仕様書

- 対象: 反応速度ゲーム（`index.html` ほか6ファイル、担当4人で分割）
- 作成日: 2026-12-12
- 更新: 2026-12-12（4ファイル分割に対応）
- 前提文書: `01_REQUIREMENTS.md`

## 1. アーキテクチャ

表示（HTML/CSS）とロジック（JavaScript）を、担当ごとのファイルに分けて置く。ロジックは次の3層に分ける。

| 層 | 担当ファイル | 責務 |
|---|---|---|
| 状態遷移 | `logic.js` | 現在の状態と、入力に応じた次の状態を決める（純粋関数）。1セットの記録を集計する |
| 計測・タイマー | `timer.js` | 待機タイマーの開始・取消と、時刻の取得 |
| 表示・保存 | `app.js`・`index.html`・`style.css`（表示）、`storage.js`（保存） | 状態を画面に描画し、ベスト記録を `localStorage` に読み書きする |

- `index.html` が `<script src>` で `logic.js` → `timer.js` → `storage.js` → `app.js` の順に読み込む。この順番は変えない。
- ES モジュール（`import` / `export`）にしない。`index.html` を `file://` で直接開いても動かすため。各ファイルの関数・定数はグローバルに置き、`app.js` から呼ぶ。
- 読み込んだファイルはトップレベルの名前を共有する。同じ名前の `const` や関数をファイル間で重ねない（後から読んだファイルが読み込みエラーになる）。
- 各ファイルの関数名・引数・戻り値・定数名は、ファイル内の JSDoc を4人の約束とする。変えるときは全員に相談する。
- `logic.js`・`timer.js`・`storage.js` は、末尾で `module.exports` に公開する（`typeof module !== 'undefined'` のときだけ）。テストは `tests/<ファイル名>.test.js` に置き、`node --test tests/*.test.js` で実行する。
- `logic.js` は DOM・タイマー・`localStorage` に触らない。`timer.js` の `randomDelay(random)` と `storage.js` の `loadBest(storage)`・`saveBest(best, storage)` は、テストで差し替えられるよう乱数関数・保存先を引数で受け取る（省略時は `Math.random`・`window.localStorage`）。

## 2. 状態遷移（FR-1〜FR-6, FR-8）

| 状態 | 画面 | 入力 | 次の状態 |
|---|---|---|---|
| `idle` | 説明と「スタート」ボタン | スタート | `waiting` |
| `waiting` | 待機色（赤）「待って…」 | タイマー満了 | `go` |
| `waiting` | 同上 | クリック | `foul` |
| `go` | 合図色（緑）「今！」 | クリック | `roundResult`（5回目なら `finished`） |
| `roundResult` | 今回のミリ秒と「n / 5」 | クリック | `waiting` |
| `foul` | 「フライング！この回はやり直し」 | クリック | `waiting`（同じ回をやり直す） |
| `finished` | 5回の記録・平均・最速・ベスト記録 | 「もう一度」 | `waiting`（新しいセット） |

- 状態は1つの値で持ち、真偽値フラグを複数並べない。
- 状態が変わるたびに新しい状態オブジェクトを作り、既存のオブジェクトを書き換えない。

## 3. データ構造

```js
// ゲーム状態（遷移のたびに新しいオブジェクトを作る）
{
  phase: 'idle' | 'waiting' | 'go' | 'roundResult' | 'foul' | 'finished',
  times: number[],      // 今セットの計測値（ms、整数）。最大5件
  goAt: number | null,  // 合図色を描画したフレームの時刻（performance.now 基準）
  lastMs: number | null // 直前の計測値
}

// 保存データ（localStorage キー: 'reaction-game:best'）
{
  bestAverage: number | null, // セット平均の最小値（ms）
  bestSingle: number | null   // 1回の最速（ms）
}
```

## 4. 定数

| 名前 | 値 | 用途 |
|---|---|---|
| `ROUNDS_PER_SET` | 5 | 1セットの回数（FR-5） |
| `MIN_DELAY_MS` | 1000 | 待機時間の下限（FR-2） |
| `MAX_DELAY_MS` | 4000 | 待機時間の上限（FR-2） |
| `STORAGE_KEY` | `'reaction-game:best'` | 保存キー（FR-7） |

## 5. 計測仕様（FR-3, NFR-2）

1. 待機時間は `MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS)` で決める。
2. タイマー満了時に `requestAnimationFrame` を呼び、そのコールバック内で合図色を描画する。コールバック引数の時刻を `goAt` とする。
3. 入力は `pointerdown` で受ける（`click` より押した瞬間に近い）。押した時刻は `event.timeStamp` を使う。
4. 反応時間は `Math.round(event.timeStamp - goAt)` とする。
5. `Date.now()` は使わない（ミリ秒未満の精度がなく、時計補正の影響を受ける）。

## 6. 入力インターフェース

| 入力 | 動作 |
|---|---|
| 画面全体への `pointerdown` | 現在の状態に応じた「クリック」入力 |
| Space / Enter キー | 同上。押しっぱなしの連続入力（`event.repeat`）は無視する |
| 「スタート」「もう一度」ボタン | 新しいセットを始める |

## 7. フライングの扱い（FR-4）

- `waiting` 中の入力で待機タイマーを取り消し、`foul` に移る。
- フライングした回は記録に入れず、同じ回をやり直す（回数は進まない）。

## 8. 保存仕様（FR-7, NFR-3）

- セット終了時（`finished` に入るとき）に、平均と最速を保存値と比べ、小さいほうを保存する。
- 読み込み・書き込みは `try/catch` で囲む。失敗したらベスト記録の表示だけを省き、ゲームは続ける。
- 読み込んだ値が数値でない場合は、`null` として扱う。

## 9. 配置先

すべて `~/dev/reaction-game/` に置く。`index.html` をブラウザで直接開けば動く（サーバー不要）。

| ファイル | 中身 | 担当 |
|---|---|---|
| `index.html` | 画面の骨格、スクリプトの読み込み順 | OKE |
| `style.css` | 状態ごとの色 | OKE |
| `logic.js` | 状態遷移と集計 | SHINODA |
| `timer.js` | 待機時間の決定と合図の時刻取得 | NOBU |
| `storage.js` | ベスト記録の読み込み・更新・保存 | HORIUCHI |
| `app.js` | 描画と入力の配線、3ファイルの統合 | OKE |
| `tests/<ファイル名>.test.js` | `logic.js`・`timer.js`・`storage.js` の単体テスト | 各ファイルの担当者 |

## 10. 検証仕様

| ID | 手順 | 期待結果 | 対応 |
|---|---|---|---|
| V-1 | スタートから色変化までの時間を5回計る | すべて 1000〜4000ms | AC-1 |
| V-2 | 色変化後にクリック | 正の整数ミリ秒が表示される | AC-2 |
| V-3 | 待機中にクリック | 「フライング」表示、回数が進まない | AC-3 |
| V-4 | 5回計測 | 平均（四捨五入）と最速が記録と一致 | AC-4 |
| V-5 | セット終了後にリロード | ベスト記録が表示される | AC-5 |
| V-6 | 「もう一度」を押す | 回数が 1 / 5 に戻る | AC-6 |
| V-7 | `localStorage` を使えない状態で開く | ゲームが最後まで動く | NFR-3 |
