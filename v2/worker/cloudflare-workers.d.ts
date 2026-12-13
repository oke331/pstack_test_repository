// `cloudflare:workers` のうち、この Worker が使う部分だけの型。
// @cloudflare/workers-types を丸ごと読むと DOM の型とぶつかるため、使う範囲だけを宣言する
// （本物は workerd が実行時に用意する。vitest では tests/stubs/cloudflare-workers.ts に差し替える）。
declare module 'cloudflare:workers' {
  export type SqlStorageValue = ArrayBuffer | string | number | null

  /** sql.exec の結果。使う読み方だけを宣言する */
  export interface SqlStorageCursor<T> {
    toArray(): T[]
    one(): T
  }

  /** SQLite 版 Durable Object の SQL（ctx.storage.sql）。exec は同期で、呼び出しの中で確定する */
  export interface SqlStorage {
    exec<T extends Record<string, SqlStorageValue>>(query: string, ...bindings: SqlStorageValue[]): SqlStorageCursor<T>
  }

  export interface DurableObjectStorage {
    readonly sql: SqlStorage
    /** closure の中の SQL を 1 つのトランザクションで実行する。例外を投げたら全部取り消す */
    transactionSync<T>(closure: () => T): T
  }

  export interface DurableObjectState {
    readonly storage: DurableObjectStorage
    /** callback が終わるまで、このインスタンスに他のイベント（RPC など）を届けない。コンストラクタでの初期化に使う */
    blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>
  }

  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState
    protected env: Env
    constructor(ctx: DurableObjectState, env: Env)
  }
}
