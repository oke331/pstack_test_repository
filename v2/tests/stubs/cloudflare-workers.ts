// vitest（node）用の `cloudflare:workers` の代わり。vitest.config.ts の alias で差し替える。
// 本物の DurableObject と同じく、コンストラクタで ctx と env を受け取って持つだけ。
import type { DurableObjectState } from 'cloudflare:workers'

export abstract class DurableObject<Env = unknown> {
  protected ctx: DurableObjectState
  protected env: Env

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx
    this.env = env
  }
}
