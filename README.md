# 反応速度ゲームで pstack を試す会

4人で35分、Claude Code のプラグイン pstack（コマンドは `/pstack:<スキル名>`）を試す勉強会です。**作業手順は [04_PROCEDURE.md](04_PROCEDURE.md) を上から順に進めてください。**
題材は、画面の色が変わったらすぐ押す反応速度ゲームです。1人1ファイルを担当し、最後に1つのゲームとして合体させます。

## 担当表

| 人 | 担当ファイル | ブランチ | 試すスキル | 指示書 |
|---|---|---|---|---|
| SHINODA | `logic.js`、`tests/logic.test.js` | `feat/logic` | `statechart` → `tdd` | [tasks/SHINODA.md](tasks/SHINODA.md) |
| NOBU | `timer.js`、`tests/timer.test.js` | `feat/timer` | `arena` | [tasks/NOBU.md](tasks/NOBU.md) |
| HORIUCHI | `storage.js`、`tests/storage.test.js` | `feat/storage` | `tdd` → `interrogate` | [tasks/HORIUCHI.md](tasks/HORIUCHI.md) |
| OKE | `app.js`、`index.html`、`style.css`（画面と統合） | `feat/ui` | `poteto-mode` → `interrogate` | [tasks/OKE.md](tasks/OKE.md) |

リポジトリは `oke331/pstack_test_repository`（OKE さんが所有）です。

## 35分の時間配分

| 時間 | やること |
|---|---|
| 0〜5分 | 準備（pstack の導入・clone・ブランチ作成）。初回コミットは済んでいます |
| 5〜25分 | 各自が担当ファイルを実装し、PR を出す |
| 25〜32分 | OKE さんが PR をマージし、全員で遊ぶ |
| 32〜35分 | 1人1分で「スキルが何をしてくれたか・何が微妙だったか」を共有する |

## 共通ルール

1. 自分の担当ファイル以外は触りません。
2. 各ファイルの JSDoc に書かれた約束（関数名・引数・戻り値）は変えません。変えたいときは全員に相談します。
3. ブランチは `origin/main` から切ります（例: `git fetch origin && git switch -c feat/logic origin/main`）。
4. テストは `node --test tests/*.test.js` で実行します。
5. ゲームは `index.html` をブラウザで直接開いて遊びます（サーバーは不要です）。

## ファイル構成

```
reaction-game/
├── README.md              # この文書
├── 01_REQUIREMENTS.md     # 要件
├── 02_SPECIFICATION.md    # 仕様（状態遷移・画面・確認項目 V-1〜V-7）
├── 03_STRUCTURE.md        # 構造（ファイルの分け方と責務）
├── 04_PROCEDURE.md        # 作業手順（準備〜振り返り）
├── index.html             # 画面（OKE）
├── style.css              # 見た目（OKE）
├── app.js                 # 入力と描画の配線（OKE）
├── logic.js               # 状態遷移と集計（SHINODA）
├── timer.js               # 待機と計測（NOBU）
├── storage.js             # ベスト記録の保存（HORIUCHI）
├── tests/                 # 各自のテスト（*.test.js）
└── tasks/                 # 各自の指示書
    ├── SHINODA.md
    ├── NOBU.md
    ├── HORIUCHI.md
    └── OKE.md
```

## 次の版（v2）

React + Mantine + Cloudflare で作り直す計画は [v2/README.md](v2/README.md) にあります。進み具合は Issue #6 と #5 で追います。
