// `cloudflare:workers` のうち、この Worker が使う部分だけの型。
// @cloudflare/workers-types を丸ごと読むと DOM の型とぶつかるため、使う範囲だけを宣言する
// （本物は workerd が実行時に用意する。vitest では tests/stubs/cloudflare-workers.ts に差し替える）。
declare module 'cloudflare:workers' {
  /** SQLite 版 Durable Object の同期 KV（ctx.storage.kv）。書き込みは呼び出しの中で確定する */
  export interface SyncKvStorage {
    get(key: string): unknown
    put(key: string, value: unknown): void
  }

  export interface DurableObjectState {
    readonly storage: { readonly kv: SyncKvStorage }
  }

  export abstract class DurableObject<Env = unknown> {
    protected ctx: DurableObjectState
    protected env: Env
    constructor(ctx: DurableObjectState, env: Env)
  }
}
