// 全体順位を数える Durable Object。仕様は 02_SPECIFICATION.md 12 章。
// Worker は idFromName(LEADERBOARD_NAME) で常に同じ 1 インスタンスを呼ぶ。1 インスタンスは呼び出しを 1 つずつ処理するので、
// 全世界の合計を正確に数えられる。
//
// 保存する表は利用者の承認済みの 3 つだけ（形を変えるときは承認を取る。テストが形を固定している）:
// - score_counts(score_ms, count): 平均（整数 ms）ごとのセット数。順位の正本
// - submissions_total(day, count): 今日（UTC）受け付けた回数（全体）。全体の 1 日の上限に使う
// - submissions_by_client(day, client, count): 今日受け付けた回数（接続元ごと）。client は回数制限と同じ、IP から作るキー
//   （IPv4 はアドレスそのもの、IPv6 は /64 の部分、IPv4-mapped は中の IPv4）
// 名前・時刻・1 セットごとの行は持たない。
//
// 送信回数の 2 つの表の前日までの行は、UTC で次の日以降の最初の submit が消す（上限で断るときも消す）。
// alarm は使わないので、submit が届かない間（RANKING_ENABLED が "true" 以外、上限が "0" で Worker が断る、誰も遊ばない）は、
// IP から作るキーとその日の回数が次の submit まで残る。LEADERBOARD_NAME を切り替えると、前のインスタンスには
// submit が届かなくなり、その行は残り続ける（消し方は 03_STRUCTURE.md 6.1.3）。
//
// 順位は毎回 score_counts を全部読まずに出す（読む行の数だけ Durable Object の無料枠を使い、アカウントで共有しているため）。
// 起動後に受け付けた最初の送信で score_counts を 1 回だけ読み、平均ごとの数を Fenwick tree（worker/fenwick.ts）として
// メモリに持つ（起動しただけ・上限で断るだけでは読まない。休眠のたびの全件読みを減らすため）。
// その後は送信のたびに表とメモリの両方を 1 増やし、順位は木から O(log n) で出す。読む行は今日の数とこの接続元の数の 2 行だけ。

import { DurableObject, type DurableObjectState } from 'cloudflare:workers'
import { MAX_PLAUSIBLE_MS, MIN_PLAUSIBLE_MS, isPlausibleTime } from '../src/ranking'
import { isValidClientKey, judgeUsage, parseRankingClientDailyLimit, parseRankingDailyLimit, utcDay } from './budget'
import { FenwickTree } from './fenwick'

export interface LeaderboardEnv {
  /** 1 日（UTC）に受け付ける回数（全体）。0 なら受け付けない。不正な値は既定値 5000 */
  RANKING_DAILY_LIMIT?: string
  /** 1 つの接続元が 1 日（UTC）に送れる回数。0 なら受け付けない。不正な値は既定値 30 */
  RANKING_DAILY_LIMIT_PER_CLIENT?: string
}

/** submit の結果。受け付けたら順位と全セット数。上限で断ったら、全体（global）か接続元ごと（client）か */
export type SubmitResult =
  | { readonly ok: true; readonly rank: number; readonly total: number }
  | { readonly ok: false; readonly reason: 'global' | 'client' }

// 形を変えるときは利用者の承認を取る（永続データの形）
const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS score_counts (score_ms INTEGER PRIMARY KEY, count INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS submissions_total (day TEXT PRIMARY KEY, count INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS submissions_by_client (day TEXT NOT NULL, client TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, client))',
] as const

/** 平均として取りうる値の数（100〜5000 の整数で 4,901）。木の大きさ */
const SCORE_SLOTS = MAX_PLAUSIBLE_MS - MIN_PLAUSIBLE_MS + 1

type ScoreRow = { score_ms: number; count: number }
type CountRow = { count: number }

const slotOf = (scoreMs: number): number => scoreMs - MIN_PLAUSIBLE_MS

export class Leaderboard extends DurableObject<LeaderboardEnv> {
  /** score_counts を写したメモリの木。起動後に受け付けた最初の送信で作る（それまでは null） */
  #scores: FenwickTree | null = null

  constructor(ctx: DurableObjectState, env: LeaderboardEnv) {
    super(ctx, env)
    // 表を作る。終わるまで RPC を受けない
    void ctx.blockConcurrencyWhile(async () => {
      for (const statement of SCHEMA) ctx.storage.sql.exec(statement)
    })
  }

  /** score_counts を全部読んで木を作る */
  #loadScores(): FenwickTree {
    const scores = new FenwickTree(SCORE_SLOTS)
    for (const row of this.ctx.storage.sql.exec<ScoreRow>('SELECT score_ms, count FROM score_counts').toArray()) {
      // 範囲は受け付けるときに確かめているので、表には範囲内の値しか無い。念のため外れた行は数えない
      if (isPlausibleTime(row.score_ms)) scores.add(slotOf(row.score_ms), row.count)
    }
    return scores
  }

  /**
   * 平均 scoreMs のセットを 1 つ数え、そのセットの順位と全セット数を返す。
   * clientKey は回数制限と同じ接続元のキー。全体と接続元ごとの 1 日の上限を確かめ、どちらかに当たったら何も保存せず理由を返す。
   * 上限の確認と 3 つの表の更新は 1 つのトランザクションで行う（途中で失敗したら全部取り消し、メモリの木も変えない）。
   * scoreMs が範囲内の整数でなければ例外（Worker でも確かめている）。clientKey が不正なら 'client' で断る（AiBudget と同じ）
   */
  async submit(scoreMs: number, clientKey: string): Promise<SubmitResult> {
    if (!isPlausibleTime(scoreMs)) throw new RangeError('score out of range')
    if (!isValidClientKey(clientKey)) return { ok: false, reason: 'client' }
    const limits = {
      total: parseRankingDailyLimit(this.env.RANKING_DAILY_LIMIT),
      client: parseRankingClientDailyLimit(this.env.RANKING_DAILY_LIMIT_PER_CLIENT),
    }
    const today = utcDay(new Date())
    const { sql } = this.ctx.storage

    const judged = this.ctx.storage.transactionSync(() => {
      sql.exec('DELETE FROM submissions_total WHERE day < ?', today)
      sql.exec('DELETE FROM submissions_by_client WHERE day < ?', today)
      const total = sql.exec<CountRow>('SELECT count FROM submissions_total WHERE day = ?', today).toArray()[0]?.count ?? 0
      const client =
        sql
          .exec<CountRow>('SELECT count FROM submissions_by_client WHERE day = ? AND client = ?', today, clientKey)
          .toArray()[0]?.count ?? 0
      const result = judgeUsage({ total, client }, limits)
      if (result !== 'ok') return result

      sql.exec(
        'INSERT INTO submissions_total (day, count) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1',
        today,
      )
      sql.exec(
        'INSERT INTO submissions_by_client (day, client, count) VALUES (?, ?, 1) ON CONFLICT (day, client) DO UPDATE SET count = count + 1',
        today,
        clientKey,
      )
      sql.exec(
        'INSERT INTO score_counts (score_ms, count) VALUES (?, 1) ON CONFLICT (score_ms) DO UPDATE SET count = count + 1',
        scoreMs,
      )
      return result
    })
    if (judged !== 'ok') return { ok: false, reason: judged }

    // 表に書けた（トランザクションが確定した）後でだけ、メモリの木を変える。
    // 木がまだ無ければ表から作る（今のセットは表に入っているので、足さない）。submit の中に await は無く、間に別の送信は入らない
    const slot = slotOf(scoreMs)
    if (this.#scores === null) this.#scores = this.#loadScores()
    else this.#scores.add(slot, 1)
    return { ok: true, rank: this.#scores.prefixSum(slot) + 1, total: this.#scores.total }
  }
}
