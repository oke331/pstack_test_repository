# ストラクチャ構造

- 対象: 反応速度ゲーム（`index.html` ほか6ファイル、担当4人で分割）
- 作成日: 2026-12-12
- 更新: 2026-12-12（4ファイル分割に対応）
- 前提文書: `01_REQUIREMENTS.md` / `02_SPECIFICATION.md`

## 1. ディレクトリ構成

```
reaction-game/
├── 01_REQUIREMENTS.md
├── 02_SPECIFICATION.md
├── 03_STRUCTURE.md
├── 04_PROCEDURE.md     # 作業手順
├── README.md
├── tasks/              # 4人の指示書
│   ├── SHINODA.md
│   ├── NOBU.md
│   ├── HORIUCHI.md
│   └── OKE.md
├── index.html          # 画面の骨格とスクリプトの読み込み順（OKE）
├── style.css           # 状態ごとの色（OKE）
├── logic.js            # 状態遷移と集計（SHINODA）
├── timer.js            # 待機と計測（NOBU）
├── storage.js          # ベスト記録の保存（HORIUCHI）
├── app.js              # 描画・入力の配線と統合（OKE）
└── tests/
    ├── logic.test.js   # SHINODA
    ├── timer.test.js   # NOBU
    └── storage.test.js # HORIUCHI
```

## 2. ファイルごとの責務

| ファイル | 担当 | 責務 | 公開する関数・定数 | 対応する仕様 |
|---|---|---|---|---|
| `logic.js` | SHINODA | 状態遷移と集計。DOM・タイマー・`localStorage` に触らない純粋関数だけを置く | `ROUNDS_PER_SET`、`initialState()`、`next(state, event)`、`summarize(times)` | 2章, 3章, 4章, 7章 |
| `timer.js` | NOBU | 待機時間の決定と、合図（色が変わる瞬間）の時刻取得 | `MIN_DELAY_MS`、`MAX_DELAY_MS`、`randomDelay(random)`、`scheduleGo(onGo)` | 4章, 5章, 7章 |
| `storage.js` | HORIUCHI | ベスト記録の読み込み・更新・保存。失敗しても例外を投げない | `STORAGE_KEY`、`loadBest(storage)`、`updateBest(best, summary)`、`saveBest(best, storage)` | 3章, 4章, 8章 |
| `app.js` | OKE | 状態から画面を描画し、`pointerdown` と `keydown` を状態遷移に流す。ほかの3ファイルの関数を組み合わせる | なし（ほかのファイルから呼ばれない） | 2章, 5章, 6章 |
| `index.html` | OKE | 画面全体の入力領域 `<main id="stage">`。`<script src>` の読み込み順 | — | 1章, 6章 |
| `style.css` | OKE | 状態ごとの背景色（`body[data-phase="..."]` で切り替え）、大きな文字 | — | 2章 |

- 関数の引数・戻り値の詳しい形は、各ファイルの JSDoc を正とする。
- `next` が受け取るイベントは `{ type: 'START' }`・`{ type: 'GO', at }`・`{ type: 'PRESS', at }` の3種類とする。
- `scheduleGo(onGo)` は取り消し関数を返す。フライング時は `app.js` がこれを呼んで待機タイマーを止める。
- `app.js` だけがほかのファイルを呼ぶ。`logic.js`・`timer.js`・`storage.js` は互いを呼ばない。

## 3. 実装の進め方（35分の目安）

4人が別々のブランチで並列に実装し、最後に OKE が統合する。触るファイルが重ならないため、コンフリクトは起きない。時間配分は `README.md` の「35分の時間配分」に揃える。

| 時間 | SHINODA | NOBU | HORIUCHI | OKE |
|---|---|---|---|---|
| 0〜5分 | 準備（pstack の導入・clone・`feat/logic` の作成） | 準備（`feat/timer` の作成） | 準備（`feat/storage` の作成） | 準備（`feat/ui` の作成） |
| 5〜25分 | `tests/logic.test.js` を先に書き、`logic.js` を実装する。`node --test tests/*.test.js` を通し、PR を出す | `tests/timer.test.js` を書き、`timer.js` を実装する。`node --test tests/*.test.js` を通し、PR を出す | `tests/storage.test.js` を先に書き、`storage.js` を実装する。`node --test tests/*.test.js` を通し、PR を出す | `index.html`・`style.css`・`app.js` を実装し、PR を出す |
| 25〜32分 | 統合の確認に加わる | 同左 | 同左 | 4つの PR を main にマージし、`index.html` を開いて V-1〜V-7 を全員で確かめる |
| 32〜35分 | 1人1分で振り返る | 同左 | 同左 | 同左 |

- PR のマージ順は問わない。
- `app.js` は、ほかの3ファイルがマージされるまで画面で動かせない（未実装の関数はエラーを投げる）。画面の確認は 25〜32分 にまとめて行う。
- 時間が足りないときは、キー操作（Space / Enter）→ ベスト記録の表示の順に削る。状態遷移・計測・フライング・5回1セットは必須とする。

## 4. 対応表（相互チェック）

| 要件 | 仕様 | 構造 |
|---|---|---|
| FR-1, FR-2 | 2章, 4章, 5章 | `timer.js`、`logic.js` |
| FR-3 | 5章 | `timer.js`、`app.js` |
| FR-4 | 7章 | `logic.js` |
| FR-5, FR-6 | 2章, 3章 | `logic.js` |
| FR-7 | 8章 | `storage.js` |
| FR-8 | 2章, 6章 | `logic.js`、`app.js` |
| NFR-1 | 1章 | `index.html`（`<script src>` で読み込み、ES モジュールにしない） |
| NFR-2 | 5章 | `timer.js` |
| NFR-3 | 8章 | `storage.js` |
| NFR-4 | — | 3章（実装の進め方） |
