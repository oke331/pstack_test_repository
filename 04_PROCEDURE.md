# 作業手順書（pstack 勉強会）

- 対象: 4人（NOBU・OKE・SHINODA・HORIUCHI）
- 作成日: 2026-12-12

上から順に進めてください。担当ごとの中身は `tasks/<名前>.md` にあります。

## 1. 準備（全員・開始前）

1. Node.js 20.4 以上が入っているか確認します。
   ```bash
   node --version
   ```
2. Claude Code に pstack を入れます。Claude Code の中で次の2行を打ちます。
   ```
   /plugin marketplace add cursor/plugins
   /plugin install pstack@cursor-plugins
   ```
   - このリポジトリの `.claude/settings.json` にも pstack を登録してあります。上の2行を打ち忘れても、clone したフォルダで `claude` を起動してフォルダを信頼すれば、入れるかどうか聞かれます。
3. Claude Code を再起動し、`/pstack:` と打って候補が出れば準備完了です。
   - 困ったら `/pstack:poteto-help 使い方を教えて` で聞けます。
4. リポジトリを手元に持ってきます。
   ```bash
   gh repo clone oke331/pstack_test_repository
   cd pstack_test_repository
   ```

## 2. ブランチを切る（全員）

自分のブランチ名で切ります（SHINODA は `feat/logic`、NOBU は `feat/timer`、HORIUCHI は `feat/storage`、OKE は `feat/ui`）。

```bash
git fetch origin
git switch -c feat/logic origin/main
```

## 3. pstack で実装する（5〜25分）

リポジトリのフォルダで `claude` を起動し、担当のコマンドを打ちます。

| 人 | 打つコマンド（順番どおり） |
|---|---|
| SHINODA | `/pstack:statechart 02_SPECIFICATION.md の2章の状態遷移を検証して` → `/pstack:tdd logic.js の JSDoc の約束どおりに next と summarize を実装して` |
| NOBU | `/pstack:arena timer.js の JSDoc の約束どおりに randomDelay と scheduleGo を実装し、tests/timer.test.js も書いて。評価軸は計測の正確さと取り消しの安全さ` |
| HORIUCHI | `/pstack:tdd storage.js の JSDoc の約束どおりに loadBest・updateBest・saveBest を実装して` → `/pstack:interrogate storage.js を壊して。保存できない環境、壊れた保存データ、初回プレイを重点的に` |
| OKE | `/pstack:poteto-mode app.js・index.html・style.css を作って。ほかの3ファイルの関数は JSDoc の約束どおりに使う。02_SPECIFICATION.md の2章・6章どおりに動かす` |

守ること:

- 自分の担当ファイル以外は触りません。エージェントが触ろうとしたら止めます。
- JSDoc の約束（関数名・引数・戻り値）は変えません。
- `arena` と `interrogate` は、名前を打ったときだけ動くスキルです。
- スキルが何をしたか、気づいたことをメモしておきます（振り返りで使います）。

## 4. テストして PR を出す（全員）

```bash
node --test tests/
git add <自分の担当ファイル> tests/<自分のテスト>
git commit -m "feat: <何を作ったか>"
git push -u origin feat/logic
gh pr create --fill
```

OKE はテストがないので、`node --test tests/` は省いてかまいません。

## 5. 統合する（OKE・25〜32分）

1. PR を確認して、順にマージします。マージ順は問いません。
   ```bash
   gh pr list
   gh pr merge <番号> --squash --delete-branch
   ```
2. 手元の main を最新にして、ゲームを開きます。
   ```bash
   git switch main && git pull
   node --test tests/
   open index.html
   ```
3. 全員で `02_SPECIFICATION.md` 10章の V-1〜V-7 を確かめます。
4. 時間があれば `/pstack:interrogate このゲーム全体を壊して。連打、フライング、キー操作、リロードを重点的に` を実行します。

## 6. 振り返り（全員・32〜35分）

1人1分で、次の3つを話します。

1. 使ったスキルが何をしてくれたか
2. 普通の Claude Code と比べて、良かった点・微妙だった点
3. 次に試したいスキル

## 7. 困ったとき

| 症状 | 対処 |
|---|---|
| `/pstack:statechart` が動かない（Java や TLC の導入に失敗） | `/pstack:architect` に切り替えます |
| 画面で「未実装」のエラーが出る | ほかの人のファイルがまだマージされていません。マージ後に確かめます |
| 約束を変えないと実装できない | 手を止めて全員に相談します |
| PR がコンフリクトした | 自分の担当ファイル以外を触っていないか確認します |
| 時間が足りない | キー操作 → ベスト記録の表示の順に削ります |
