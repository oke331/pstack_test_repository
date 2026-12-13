// テスト用の Durable Object の保存領域（ctx.storage）。本物の SQLite（node:sqlite）で SQL を実行し、
// 本番と同じ SQL 文がそのまま動くことを確かめる。exec は 1 文ずつ、transactionSync は BEGIN/COMMIT で包む。
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { DurableObjectState, DurableObjectStorage, SqlStorageCursor, SqlStorageValue } from 'cloudflare:workers'

export interface FakeStorage extends DurableObjectStorage {
  /** テストから直接中身を読み書きするための口 */
  readonly db: DatabaseSync
}

function cursor<T>(rows: T[]): SqlStorageCursor<T> {
  return {
    toArray: () => rows,
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected exactly one row, got ${rows.length}`)
      return rows[0]!
    },
  }
}

export function makeSqlStorage(): FakeStorage {
  const db = new DatabaseSync(':memory:')
  return {
    db,
    sql: {
      exec<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SqlStorageValue[]) {
        const statement = db.prepare(query)
        const params = bindings as SQLInputValue[]
        if (/^\s*select\b/i.test(query)) return cursor(statement.all(...params) as T[])
        statement.run(...params)
        return cursor<T>([])
      },
    },
    transactionSync<T>(closure: () => T): T {
      db.exec('BEGIN')
      try {
        const result = closure()
        db.exec('COMMIT')
        return result
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
  }
}

/**
 * テスト用の ctx（DurableObjectState）。blockConcurrencyWhile は callback をすぐ呼ぶ
 * （本物も、callback の同期部分はコンストラクタの中で実行される）
 */
export function makeState(storage: FakeStorage = makeSqlStorage()): DurableObjectState & { readonly storage: FakeStorage } {
  return { storage, blockConcurrencyWhile: (callback) => callback() }
}
