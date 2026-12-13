// AI コメントの日次予算を数える Durable Object。仕様は 02_SPECIFICATION.md 9章。
// Worker は idFromName("global") で常に同じ 1 インスタンスを呼ぶ。1 インスタンスは世界で 1 か所でしか動かず、
// 呼び出しを 1 つずつ処理するので、拠点ごとに数える ratelimits バインディングと違って合計を正確に数えられる。
// 全体の上限に加えて、接続元ごとの 1 日の上限もここで数える（1 つの接続元が全体の予算を使い切れないように）。

import { DurableObject, type DurableObjectState } from 'cloudflare:workers'
import { type BudgetResult, isValidClientKey, judgeUsage, parseClientDailyLimit, parseDailyLimit, utcDay } from './budget'

export interface AiBudgetEnv {
  /** 1 日（UTC）に AI を呼んでよい回数（全体）。0 なら呼ばない。0 以上の整数でなければ既定値 2000 */
  AI_DAILY_LIMIT?: string
  /** 1 つの接続元が 1 日（UTC）に AI を呼んでよい回数。0 なら呼ばない。0 以上の整数でなければ既定値 20 */
  AI_DAILY_LIMIT_PER_CLIENT?: string
}

// 保存するのは今日の回数（client は IP から作るキー）。日付が変わった後の最初の呼び出しで前日までの行を消す。
// 呼び出しが届かない間（AI を止めている、上限が "0" など）は、前日までの行も次の呼び出しまで残る。
// 日付は YYYY-MM-DD なので文字列の大小が日付の前後と一致し、day < ? は主キーの範囲で引ける
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS usage_total (day TEXT PRIMARY KEY, count INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS usage_by_client (day TEXT NOT NULL, client TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, client))',
] as const

type CountRow = { count: number }

export class AiBudget extends DurableObject<AiBudgetEnv> {
  constructor(ctx: DurableObjectState, env: AiBudgetEnv) {
    super(ctx, env)
    for (const statement of SCHEMA) ctx.storage.sql.exec(statement)
  }

  /**
   * 今日の枠から 1 回分を使う。全体と clientKey の分の両方を 1 増やせたら 'ok'。
   * どちらかが上限に達していたら、どちらの上限か（'global' か 'client'）を返し、どちらも増やさない。
   * 同期の SQL だけを 1 つのトランザクションで実行するので、途中に他の呼び出しが割り込まず、片方だけ増えることもない。
   * 新版の Worker はこちらを呼ぶ。保存する表（SCHEMA）は tryConsume と共通で、形は変えていない。
   */
  async consume(clientKey: string): Promise<BudgetResult> {
    return this.#consumeSync(clientKey)
  }

  /**
   * 旧版 Worker 向けの口。使えたときだけ true、断るときは false（consume と同じ数を使う）。
   * 段階的デプロイの間、旧版 Worker は新版のこの Durable Object を呼んで戻り値を真偽で読むので、
   * ここで文字列（'client' / 'global'）を返すと真とみなされて予算を無視される。だから boolean のまま残す。
   * 新版 Worker も、consume の無い旧版のこの Durable Object に当たったときだけ呼ぶ（index.ts の consumeBudget）。
   * 消してよいのは、すべての Worker が consume を呼ぶ版になってから 1 回リリースした後（03_STRUCTURE.md）
   */
  async tryConsume(clientKey: string): Promise<boolean> {
    return this.#consumeSync(clientKey) === 'ok'
  }

  // RPC で外から呼べないよう、TypeScript の private ではなく # で隠す
  #consumeSync(clientKey: string): BudgetResult {
    // 不正なキーは、その接続元の問題として断る（全体の予算切れとして Worker に覚えさせない）
    if (!isValidClientKey(clientKey)) return 'client'
    const limits = {
      total: parseDailyLimit(this.env.AI_DAILY_LIMIT),
      client: parseClientDailyLimit(this.env.AI_DAILY_LIMIT_PER_CLIENT),
    }
    const today = utcDay(new Date())
    const { sql } = this.ctx.storage

    return this.ctx.storage.transactionSync(() => {
      sql.exec('DELETE FROM usage_total WHERE day < ?', today)
      sql.exec('DELETE FROM usage_by_client WHERE day < ?', today)

      const total = sql.exec<CountRow>('SELECT count FROM usage_total WHERE day = ?', today).toArray()[0]?.count ?? 0
      const client =
        sql
          .exec<CountRow>('SELECT count FROM usage_by_client WHERE day = ? AND client = ?', today, clientKey)
          .toArray()[0]?.count ?? 0
      const result = judgeUsage({ total, client }, limits)
      if (result !== 'ok') return result

      sql.exec(
        'INSERT INTO usage_total (day, count) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1',
        today,
      )
      sql.exec(
        'INSERT INTO usage_by_client (day, client, count) VALUES (?, ?, 1) ON CONFLICT (day, client) DO UPDATE SET count = count + 1',
        today,
        clientKey,
      )
      return 'ok'
    })
  }
}
