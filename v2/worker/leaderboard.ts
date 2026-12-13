// 全体順位を数える Durable Object。仕様は 02_SPECIFICATION.md 12 章。
// Worker は idFromName("global") で常に同じ 1 インスタンスを呼ぶ。1 インスタンスは呼び出しを 1 つずつ処理するので、
// 全世界の合計を正確に数えられる。
//
// 保存するのは「平均（整数 ms）ごとのセット数」だけ（表 score_counts、利用者の承認済みの形）。
// 名前・IP・時刻・1 セットごとの行は持たない。誰の記録かは分からず、同じ人の記録を追うこともできない。
// 平均は MIN_PLAUSIBLE_MS〜MAX_PLAUSIBLE_MS の整数に限るので、行数は最大 4,901 行で止まる。

import { DurableObject, type DurableObjectState } from 'cloudflare:workers'
import { isPlausibleTime, type RankResult } from '../src/ranking'

/** この Durable Object は var を使わない */
export type LeaderboardEnv = Record<string, never>

// 形を変えるときは利用者の承認を取る（永続データの形）。テストが形を固定している
const SCHEMA = 'CREATE TABLE IF NOT EXISTS score_counts (score_ms INTEGER PRIMARY KEY, count INTEGER NOT NULL)'

type SumRow = { below: number; total: number }

export class Leaderboard extends DurableObject<LeaderboardEnv> {
  constructor(ctx: DurableObjectState, env: LeaderboardEnv) {
    super(ctx, env)
    ctx.storage.sql.exec(SCHEMA)
  }

  /**
   * 平均 scoreMs のセットを 1 つ数え、そのセットの順位と全セット数を返す。
   * 順位 = scoreMs より小さい平均のセット数 + 1（同じ平均は同じ順位）。全セット数はこのセットを含める。
   * Worker でも確かめているが、ここでも範囲（整数、MIN_PLAUSIBLE_MS〜MAX_PLAUSIBLE_MS）を確かめ、外れたら例外を投げる。
   * 同期の SQL だけを 1 つのトランザクションで実行するので、途中で失敗したら数えた分も取り消す
   */
  async submit(scoreMs: number): Promise<RankResult> {
    if (!isPlausibleTime(scoreMs)) throw new RangeError('score out of range')
    const { sql } = this.ctx.storage
    return this.ctx.storage.transactionSync(() => {
      sql.exec(
        'INSERT INTO score_counts (score_ms, count) VALUES (?, 1) ON CONFLICT (score_ms) DO UPDATE SET count = count + 1',
        scoreMs,
      )
      const { below, total } = sql
        .exec<SumRow>(
          'SELECT COALESCE(SUM(CASE WHEN score_ms < ? THEN count END), 0) AS below, COALESCE(SUM(count), 0) AS total FROM score_counts',
          scoreMs,
        )
        .one()
      return { rank: below + 1, total }
    })
  }
}
