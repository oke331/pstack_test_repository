# AI コメントのモデル選定（未決 1）

`01_REQUIREMENTS.md` 10章の未決 1（Workers AI のモデル名）を決めるための比較メモです。調べて試した日は 2026-12-12 です。

> 2026-12-13 追記: このメモの Neurons・応答時間は、1〜2 文の励ましを頼んでいたときの値です。コメントを「良い点・課題・次の一手」の 3 行に変えてからの実測（1 回平均約 5.5 Neurons、p95 2.7 秒）とプロンプトは `02_SPECIFICATION.md` 9.2 にあります。

## 結論

`@cf/google/gemma-4-26b-a4b-it` をおすすめします。推論（考える処理）を切る指定 `chat_template_kwargs: { enable_thinking: false }` を必ず付けます。

4モデルに同じ入力を3回ずつ送って比べました。gemma-4 は、記録が縮んでいる流れを読んだ自然な日本語を返しました。1回あたり約 1.7 Neurons で4モデル中もっとも安く、応答は 1.6〜1.8 秒でした。

回数制限は自作しません。構成を Pages から Workers（静的アセット付き）に切り替えることに決めたので、Rate Limiting バインディングで利用者ごとに制限し、1日の総量は無料枠で止めます（6章）。

---

## 1. 候補の選び方

Cloudflare 公式のモデル一覧（Text Generation）には 42 モデルあります。次の条件で4つに絞りました。

1. オープンウェイト（重みが公開されている）モデルであること。仕様書 9章の前提です。
2. 無料プラン（Workers Free）で呼べること。kimi・glm-5.x・deepseek-v4 系などは有料プラン専用なので外しました。
3. 非推論モデル、または推論を切れること。仕様書 9章のタイムアウトは 3 秒なので、長く考えるモデルは向きません。
4. 多言語に対応していること。

| モデル ID | 開発元 | 日本語対応の公表 | 実測の応答時間 | 料金（入力 / 出力、100万トークンあたり） | 実測の Neurons / 回 | 無料枠で呼べる回数 / 日（目安） |
|---|---|---|---|---|---|---|
| `@cf/google/gemma-4-26b-a4b-it` | Google | 140以上の言語に対応。日本語の明記はない | 1.6〜1.8 秒 | $0.10 / $0.30（9,091 / 27,273 Neurons） | 約 1.7 | 約 5,800 |
| `@cf/qwen/qwen3.8-27b` | Alibaba（Qwen） | モデルカードに言語の記載なし | 1.0〜7.1 秒 | $0.45 / $3.20（40,909 / 290,909 Neurons） | 約 12〜14 | 約 750 |
| `@cf/mistralai/mistral-small-3.1-24b-instruct` | Mistral AI | 対応言語に日本語を明記 | 0.6〜1.3 秒 | $0.351 / $0.555（31,876 / 50,488 Neurons） | 約 5 | 約 1,900 |
| `@cf/meta/llama-4-scout-17b-16e-instruct` | Meta | 公式の対応 12 言語に日本語は入っていない | 0.6〜0.9 秒 | $0.27 / $0.85（24,545 / 77,273 Neurons） | 約 3.9 | 約 2,500 |

- 応答時間は、手元の `wrangler dev` から Workers AI を呼んで返るまでの時間です。本番の Pages Functions からの時間とは少しずれます。
- Neurons は、Workers AI の応答の `usage.neurons` に入っていた実測値です。gemma-4 と qwen3.8 は推論を切ったときの値です。
- 無料枠は 1日 10,000 Neurons です（00:00 UTC にリセット）。超えた分は Workers Paid プランで 1,000 Neurons あたり $0.011 です。
- テキスト生成の回数制限は、アカウント単位で 1分あたり 300 回です（有料プラン専用モデルは除く）。`wrangler dev` からの呼び出しも、無料枠と回数制限に数えられます。
- 外したモデルの例: `@cf/qwen/qwen3-30b-a3b-fp8` は 2026-11-20 で非推奨になっています。`@cf/openai/gpt-oss-20b` などの gpt-oss 系は推論モデルで、3 秒に収まりにくいので外しました。`@cf/zai-org/glm-4.7-flash`（100以上の言語に対応、$0.06 / $0.40）は予備の候補です。

出典:

- モデル一覧: https://developers.cloudflare.com/workers-ai/models/
- 料金: https://developers.cloudflare.com/workers-ai/platform/pricing/
- 回数制限: https://developers.cloudflare.com/workers-ai/platform/limits/
- 各モデルのカード（Hugging Face）: google/gemma-4-26B-A4B-it、Qwen/Qwen3.8-27B、mistralai/Mistral-Small-3.1-24B-Instruct-2503、meta-llama/Llama-4-Scout-17B-16E-Instruct

## 2. 試し方

本番と同じ `env.AI.run()` を使う小さな Worker を作り、`wrangler dev` から Workers AI を呼びました。バインディングに `remote: true` を付けたので、手元から実際の Workers AI が動き、料金も実際に数えられます。アカウントは SHINODA さんの Cloudflare アカウントです。

`wrangler.jsonc`:

```jsonc
{
  "name": "ai-model-probe",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "ai": { "binding": "AI", "remote": true }
}
```

`src/index.ts`:

```ts
const SYSTEM =
  "あなたは反応速度ゲームの結果に、ひとことコメントを返すアシスタントです。日本語で1〜2文、80文字以内で、前向きに励ますコメントだけを返してください。前置き・記号・絵文字・英語は使わないでください。";
const USER = "5回の記録: 312, 287, 265, 251, 240 ms。平均 271 ms、最速 240 ms。";

export default {
  async fetch(req: Request, env: { AI: Ai }): Promise<Response> {
    const url = new URL(req.url);
    const model = url.searchParams.get("model");
    const extra = JSON.parse(url.searchParams.get("opts") ?? "{}");
    if (!model) return new Response("model required", { status: 400 });
    const t0 = Date.now();
    const out = await env.AI.run(model as keyof AiModels, {
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: USER },
      ],
      max_tokens: 120,
      temperature: 0.7,
      ...extra,
    } as never);
    return Response.json({ model, ms: Date.now() - t0, out });
  },
};
```

実行:

```bash
npx wrangler login
npx wrangler dev
curl -G "http://localhost:8787/" --data-urlencode "model=@cf/google/gemma-4-26b-a4b-it" --data-urlencode 'opts={"chat_template_kwargs":{"enable_thinking":false}}'
```

各モデル 3 回までにしました。4モデル・12回で使った Neurons は合計約 103 です（1日の無料枠の約 1%）。

## 3. 実際の出力

入力はどのモデルも同じです（5回の記録 312, 287, 265, 251, 240 ms、平均 271 ms、最速 240 ms）。設定は `max_tokens: 120`、`temperature: 0.7` です。

### gemma-4-26b-a4b-it

| 回 | 推論 | 出力 | 文字数 | 時間 | Neurons |
|---|---|---|---|---|---|
| 1 | オン（既定） | （本文なし。120 トークンを英語の推論だけで使い切った） | 0 | 3.7 秒 | 4.35 |
| 2 | オフ | 徐々にタイムが縮まっていて素晴らしいです。この調子で練習を続ければもっと速くなります。 | 43 | 1.8 秒 | 1.72 |
| 3 | オフ | 徐々にタイムが縮まっていて素晴らしいです。この調子で練習を続ければもっと速くなれます。 | 43 | 1.6 秒 | 1.75 |

- 推論を切ると、記録が縮んでいる流れを読んだ自然な日本語になりました。
- 2回目と3回目はほぼ同じ文です。同じ記録なら同じようなコメントになります。

### qwen3.8-27b

| 回 | 推論 | 出力 | 文字数 | 時間 | Neurons |
|---|---|---|---|---|---|
| 1 | オン（既定） | （本文なし。120 トークンを英語の推論だけで使い切った） | 0 | 11.9 秒 | 41.25 |
| 2 | オフ | 記録が着実に改善しています。240ミリ秒という好成績は、集中力の高さを示しています。 | 42 | 7.1 秒 | 12.14 |
| 3 | オフ | 反応がどんどん速くなり、240ミリ秒の最速記録は素晴らしいです。この調子で、さらなるベストタイムに挑戦してみてください。 | 60 | 1.0 秒 | 14.47 |

- 数値を拾った具体的なコメントで、内容はいちばん良いです。
- ただし応答時間のばらつきが大きく、7.1 秒の回は 3 秒のタイムアウトに収まりません。1回あたりの料金も gemma-4 の約 8 倍です。

### mistral-small-3.1-24b-instruct

| 回 | 出力 | 文字数 | 時間 | Neurons |
|---|---|---|---|---|
| 1 | 改善が続くので頑張り続けましょう。今の調子でさらに速くなってください | 34 | 0.7 秒 | 5.25 |
| 2 | 最高の記録240ミリ秒は素晴らしいです。もう少しで全体の平均もこのペースになります。 | 42 | 1.3 秒 | 5.50 |
| 3 | 頑張っているね どんどん速くなっていくよ！ | 21 | 0.6 秒 | 4.80 |

- 速いですが、文の質が回ごとにばらつきます。1回目は文末の「。」が抜けています。3回目はくだけた口調で、指示で禁じた記号「！」が入っています。2回目の「もう少しで全体の平均もこのペースになります」は意味が通りにくいです。

### llama-4-scout-17b-16e-instruct

| 回 | 出力 | 文字数 | 時間 | Neurons |
|---|---|---|---|---|
| 1 | とても速いタイムを出していますね。まだまだ速くなりそうですよ。 | 31 | 0.9 秒 | 3.94 |
| 2 | とても速いタイムを出していますね。まだまだ速くなりそうですよ。 | 31 | 0.8 秒 | 3.94 |
| 3 | とても速いタイムを出していますね。まだまだ速くなりそうです。 | 30 | 0.6 秒 | 3.87 |

- いちばん速く、日本語も自然です。
- ただし記録の中身（縮んでいる流れや最速の値）に触れない、どの記録にも使える一般的な文です。3回ともほぼ同じでした。公式の対応言語に日本語が入っていない点も不安です。

## 4. おすすめ

**`@cf/google/gemma-4-26b-a4b-it`（推論オフ）をおすすめします。** 理由は次の4つです。

1. **日本語が自然で、記録の流れを読んでいます。** 「徐々にタイムが縮まっていて」と、5回の記録が縮んでいることを踏まえた一言になりました。llama-4-scout のような、どの記録にも使える文ではありません。
2. **いちばん安いです。** 1回あたり約 1.7 Neurons で、無料枠だけで1日約 5,800 回呼べます。未決 2（回数制限の値）を決めるときの余裕が大きくなります。
3. **3 秒のタイムアウトに収まります。** 推論オフで 1.6〜1.8 秒でした。
4. **文の形が安定しています。** 3回中2回（推論オフ）とも、指示どおりの2文・80文字以内・記号なしでした。

注意点:

- **推論オフの指定は必須です。** 指定しないと、120 トークンを英語の推論だけで使い切り、本文が空になりました（3.7 秒）。`functions/api/comment.ts` で `chat_template_kwargs: { enable_thinking: false }` を必ず渡します。
- **この指定はモデルごとに違います。** `AI_MODEL` で別のモデルに替えるときは、この指定が効くか、または害がないかを1回試してから替えます。
- **3 秒に対する余裕は約 1.2 秒です。** 混んでいる時間帯に超えることがありえます。超えた場合は、仕様どおりコメント欄を出さないだけなので、ゲームには影響しません。
- **次点は llama-4-scout です。** gemma-4 が遅い・使えないときの差し替え先にします。速くて安定していますが、コメントの中身は薄くなります。
- 試した入力は1パターン（記録が毎回縮む例）だけです。記録が悪くなる例やばらつく例は試していません。

## 5. `02_SPECIFICATION.md` 9章に書くプロンプト案

「プロンプト」の行を、次の内容に置き換える案です。

| 項目 | 内容 |
|---|---|
| system | `あなたは反応速度ゲームの結果に、ひとことコメントを返すアシスタントです。日本語で1〜2文、80文字以内で、前向きに励ますコメントだけを返してください。前置き・記号・絵文字・英語は使わないでください。` |
| user | `5回の記録: {t1}, {t2}, {t3}, {t4}, {t5} ms。平均 {average} ms、最速 {fastest} ms。` の固定文に、Functions 側で検査・再計算した数値だけを入れる。利用者の入力文は含めない |
| パラメータ | `max_tokens: 120`、`temperature: 0.7`、`chat_template_kwargs: { enable_thinking: false }`（gemma-4 用。推論を切らないと本文が空になる） |
| 取り出し | `choices[0].message.content` を使う。空のとき、または `finish_reason` が `stop` でないときは失敗として扱い、コメント欄を出さない |
| 既定のモデル | `AI_MODEL` の既定値は `@cf/google/gemma-4-26b-a4b-it` |

`env.AI.run()` に渡す形の例です。

```ts
const out = await env.AI.run(env.AI_MODEL, {
  messages: [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: `5回の記録: ${times.join(", ")} ms。平均 ${average} ms、最速 ${fastest} ms。`,
    },
  ],
  max_tokens: 120,
  temperature: 0.7,
  chat_template_kwargs: { enable_thinking: false },
});
```

## 6. 使える既製品（車輪の再発明をしない）

v2 の AI コメントで、自作せずに既製品で済ませられる部分を調べました。調べた日は 2026-12-12 です。

### 6.1 回数制限

先に結論を書きます。**Pages Functions のままだと、利用者ごとの回数制限に使える既製品がありません。** Cloudflare の Rate Limiting バインディングは Workers 専用で、Pages Functions からは使えないためです。

| 方式 | Pages Functions から使えるか | 単位 | 制限の細かさ | 注意点 |
|---|---|---|---|---|
| Rate Limiting バインディング（wrangler 設定の `ratelimits`） | **使えない**（Workers なら使える） | 利用者ごと（キーを自分で決める） | 10 秒か 60 秒の窓だけ | 拠点ごとに数える近似値。キーに IP を使うのは非推奨と公式に書かれている（同じ IP を多人数で共有することがあるため） |
| AI Gateway の回数制限 | 使える見込み（`env.AI.run()` の第3引数 `{ gateway: { id } }`）。Pages からは未検証 | ゲートウェイ全体（利用者ごとにはできない） | 固定窓か移動窓。上限の例は「60 秒に 100 回」 | 全員の合計に上限をかける用途。ログと利用状況のグラフも付く。全プランで使える |
| WAF の Rate Limiting ルール | 独自ドメインを Cloudflare に置いた場合だけ | IP ごと | 無料プランは 1 ルール・10 秒窓だけ | `*.pages.dev` のままでは使えない見込み |
| Workers AI の無料枠 | 使える（設定不要） | アカウント全体 | 1日 10,000 Neurons | 無料プラン（Workers Free）なら、使い切るとその日は失敗して止まる。有料プラン（Workers Paid）だと超えた分が課金される |

- Workers AI の支出に上限をかける公式の設定は見つかりませんでした。
- gemma-4 は1回あたり約 1.7 Neurons なので、無料プランなら1日約 5,800 回で自然に止まります。これがそのまま「1日の上限」になります。ただし、SHINODA さんのアカウントが無料プランか有料プランかは確かめていません。

出典:

- Rate Limiting バインディング: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- Pages Functions で使えるバインディング: https://developers.cloudflare.com/pages/functions/bindings/
- Pages と Workers の機能の比較表（Rate Limiting は Workers だけ）: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
- AI Gateway の回数制限: https://developers.cloudflare.com/ai-gateway/features/rate-limiting/
- AI Gateway をバインディングから使う方法: https://developers.cloudflare.com/ai-gateway/integrations/worker-binding-methods/
- WAF の Rate Limiting ルール: https://developers.cloudflare.com/waf/rate-limiting-rules/

**2. の Workers への切り替えに決めました（2026-12-12）。** 仕様書もこの方針に合わせて直してあります。比べた選択肢は次の2つです。

1. **Pages Functions のまま進める。** AI Gateway で全体の回数に上限をかけ、1日の上限は無料枠に任せます。利用者ごとの制限はかけません。自作するコードはありません。小さなゲームならこれで足りる見込みです。
2. **Workers（静的アセット付き）に切り替える。** Rate Limiting バインディングで利用者ごとの制限もかけられます。Cloudflare は、新しく作る React アプリには Pages ではなく Workers を勧めています（Pages の React ガイドは Workers のガイドへ案内しています）。v2 の雛形はまだ作られていないので、切り替えるなら今が一番安く済みます。

利用者ごとの制限を自作する方法（KV に IP ごとの回数を書く）は勧めません。数え方が近似になるうえ、KV は無料枠の書き込み回数が少ないため、コメントの回数より先に KV の上限に当たるおそれがあります。

### 6.2 呼び出しの土台にできる公式のサンプル

| 公式の資料 | 中身 | 使い方 |
|---|---|---|
| Workers AI の始め方 https://developers.cloudflare.com/workers-ai/get-started/workers-wrangler/ | `env.AI.run()` に `messages` を渡す例。gemma-4 と `chat_template_kwargs: { enable_thinking: false }` を使った例が載っている。応答は `choices[0].message.content` | AI を呼ぶ部分はこの例をそのまま使える |
| Pages Functions の TypeScript https://developers.cloudflare.com/pages/functions/typescript/ | `export const onRequestPost: PagesFunction<Env>` の書き方と、`npx wrangler types` で `Env` の型を作る方法 | Pages のまま進めるときの `functions/api/comment.ts` の骨組み |
| Pages Functions のバインディング https://developers.cloudflare.com/pages/functions/bindings/ | Pages から Workers AI を使う設定と、手元で試すコマンド `npx wrangler pages dev --ai=AI` | Pages のまま進めるときの設定 |
| React + Vite を Workers で動かすガイド https://developers.cloudflare.com/workers/framework-guides/web-apps/react/ | `npm create cloudflare@latest -- <名前> --framework=react` で、React + Vite + API 用の Worker（`worker/index.ts`）の雛形ができる。`/api/*` だけを Worker に通す設定も入っている | Workers に切り替えるときの雛形そのもの |
| Cloudflare 公式テンプレート集 https://github.com/cloudflare/templates （MIT） | `llm-chat-app-template`（Workers AI のチャット。返答を少しずつ流す方式）、`react-starter-template`（React + Worker） | 参考用。`vite-react-template` は更新停止と書かれているので使わない |

公式テンプレートに「Pages Functions + Workers AI」の組み合わせはありませんでした。

### 6.3 既存の自作コード

手元の既存の自作コードに、Workers AI・Pages Functions・回数制限を動くコードとして書いたものはありませんでした。流用できるのは次の2つです。

- **Turnstile（人間かどうかの確認）を検証する Worker のテンプレート。** JSON で返す関数、リクエスト本文の読み取りとエラー時の 400 / 415、`CF-Connecting-IP` の取り出し、上流の呼び出しを時間で打ち切る関数、`env` を差し替えた単体テストの書き方が流用できます。Worker 用なので、Pages Functions では `onRequestPost` の形に直します。
- **Cloudflare 用の参考メモ。** `onRequestPost` / `PagesFunction<Env>` の骨組み、`env.AI.run()` の例、AI Gateway の指定方法が書いてあります。KV で IP ごとに数える例もありますが、6.1 の理由で使いません。

入力の検査ライブラリ（zod など）を使ったコードはありませんでした。`times` の検査（整数5個、0〜10000）は数行で書けるので、ライブラリは足さなくてよいです。

### 6.4 今回の試験用 Worker から流用できる部分

2章の試験用 Worker のうち、本実装に流用できるのは次の部分です。

- **AI を呼ぶ部分。** `messages`（system と user）の組み立て、`max_tokens: 120`・`temperature: 0.7`・`chat_template_kwargs: { enable_thinking: false }` の指定です。gemma-4 で動くことを確かめました。
- **応答の取り出し方。** `choices[0].message.content` から読みます。モデルによっては `response` という欄が無いので、そちらは使いません（gemma-4 の応答には `response` がありませんでした）。
- **使った量の記録。** 応答の `usage.neurons` に1回あたりの Neurons が入っています。ログに出せば、回数制限の値（未決 2）を決める材料になります。
- **設定。** wrangler 設定の `"ai": { "binding": "AI" }` です。

流用してはいけない部分もあります。

- URL からモデル名や追加の指定（`opts`）を受け取る部分。外から何でも渡せてしまいます。本実装では、モデルは `AI_MODEL`、指定はコードに固定します。
- 入力の検査とタイムアウトがない点。本実装では、仕様書 9章どおり `times` を検査し、3 秒で打ち切ります（`Promise.race` とタイマーで数行）。

### 6.5 自作するもの／既製品を使うもの

| 部分 | 自作 / 既製品 | 使うもの |
|---|---|---|
| AI モデル | 既製品 | Workers AI の `@cf/google/gemma-4-26b-a4b-it` |
| AI の呼び出し | 既製品（公式の例を写す） | `env.AI.run()` と `messages`。公式の始め方の例と、今回の試験用 Worker |
| 雛形・型 | 既製品 | `npm create cloudflare@latest -- --framework=react`（React + Vite + `worker/index.ts`）。型は `npx wrangler types` |
| 全体の回数制限 | 既製品（必要になったら） | AI Gateway の回数制限。まずは無料枠で止める形で足りる見込み |
| 利用者ごとの回数制限 | 既製品 | Rate Limiting バインディング（Workers に切り替えたので使える） |
| 1日の上限 | 既製品 | Workers AI の無料枠（無料プランの場合） |
| 呼び出しのログ・利用状況 | 既製品 | AI Gateway のログとグラフ |
| 入力の検査（`times` が整数5個、0〜10000） | 自作（数行） | なし。ライブラリは足さない |
| 平均・最速の再計算 | 自作（数行） | ゲーム本体の計算と同じもの |
| プロンプトの文面 | 自作 | 5章の案 |
| 3 秒のタイムアウト | 自作（数行） | `Promise.race` とタイマー |
| 80文字への切り詰め、失敗時にコメント欄を出さない処理 | 自作（数行） | なし |
