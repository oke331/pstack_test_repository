// /api/comment と /api/score が共有する、リクエストの検査と応答の部品。仕様は 02_SPECIFICATION.md 9 章・12 章。
// 失敗の詳細は利用者に返さない（ログにだけ残す）。

/** 正しい本文は 100 バイト程度。これを超えるものは読まずに断る。 */
export const MAX_BODY_BYTES = 1_024

/** IPv6 はこの数の 16 ビット区切り（= /64）までを回数制限のキーにする */
const IPV6_PREFIX_GROUPS = 4
const IPV6_GROUPS = 8

/** ratelimits バインディング。テストで差し替えやすいよう、使う部分だけを型にしている */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export type ErrorCode =
  | 'bad_request'
  | 'forbidden'
  | 'unsupported_media_type'
  | 'rate_limited'
  | 'ai_unavailable'
  | 'ranking_unavailable'
  | 'method_not_allowed'
  | 'not_found'

const NO_STORE = { 'Cache-Control': 'no-store' } as const

export function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } })
}

export function error(code: ErrorCode, status: number, headers?: Record<string, string>): Response {
  return json({ error: code }, status, headers)
}

/** 停止スイッチで止めているときの応答。本文は無い。画面側は「出すものなし」として扱う */
export function noContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE })
}

export function errorName(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * 本文を最大 MAX_BODY_BYTES バイトまで読む。超えた時点で読むのをやめて null。
 * Content-Length は申告にすぎない（無い・数でない・偽り）ので、実際に届いたバイト数で判断する。
 * 申告が上限を超えているときだけは、読まずに断る（早道）。
 */
export async function readBodyText(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('Content-Length'))
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null
  if (request.body === null) return ''

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.byteLength
      if (received > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {})
        return null
      }
      chunks.push(value)
    }
  } catch {
    // 送信元が途中で切ったなど。読めなかった本文は不正として扱う
    return null
  }

  const bytes = new Uint8Array(received)
  chunks.reduce((offset, chunk) => {
    bytes.set(chunk, offset)
    return offset + chunk.byteLength
  }, 0)
  return new TextDecoder().decode(bytes)
}

/** 本文を読んで JSON として解釈する。大きすぎる・読めない・JSON でないときは undefined */
export async function readJsonBody(request: Request): Promise<unknown> {
  const text = await readBodyText(request)
  if (text === null) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

/** ブラウザは POST に必ず Origin を付ける。同一オリジン以外（欠落・null を含む）は断る */
export function isSameOrigin(request: Request): boolean {
  return request.headers.get('Origin') === new URL(request.url).origin
}

/**
 * application/json だけを受け付ける。他サイトの no-cors リクエストは text/plain などしか送れず、
 * application/json にすると CORS の事前確認が要る。この Worker は事前確認に応じないので、他サイトからは通らない。
 */
export function isJsonContentType(request: Request): boolean {
  const mediaType = (request.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase()
  return mediaType === 'application/json'
}

/** 点区切りの IPv4 を 4 つの数に分ける。0〜255 の 10 進数（先頭 0 なし）が 4 つでなければ null */
function parseIpv4(address: string): number[] | null {
  const octets = address.split('.')
  if (octets.length !== 4 || !octets.every((o) => /^(0|[1-9]\d{0,2})$/.test(o))) return null
  const values = octets.map(Number)
  return values.every((v) => v <= 255) ? values : null
}

/** 末尾が IPv4 表記なら 2 個の 16 ビット区切りに置き換えた新しい配列を返す。IPv4 表記が崩れていれば null */
function expandIpv4Tail(groups: readonly string[]): string[] | null {
  const last = groups.at(-1)
  if (last === undefined || !last.includes('.')) return [...groups]
  const ipv4 = parseIpv4(last)
  if (ipv4 === null) return null
  const [a, b, c, d] = ipv4 as [number, number, number, number]
  return [...groups.slice(0, -1), ((a << 8) | b).toString(16), ((c << 8) | d).toString(16)]
}

/** IPv6 を 8 個の 16 ビットの数に展開する。末尾の IPv4 表記（::ffff:192.0.2.1 など）は 2 区切りに直す。形が崩れていれば null */
function expandIpv6(address: string): number[] | null {
  const halves = address.split('::')
  if (halves.length > 2) return null
  const toGroups = (part: string | undefined): string[] => (part ? part.split(':') : [])
  // IPv4 表記はアドレスの最後にだけ書ける（:: があればその後ろ、無ければ全体の最後）
  const head = halves.length === 1 ? expandIpv4Tail(toGroups(halves[0])) : toGroups(halves[0])
  const tail = expandIpv4Tail(toGroups(halves[1]))
  if (head === null || tail === null) return null
  const written = head.length + tail.length
  if (halves.length === 1 ? written !== IPV6_GROUPS : written >= IPV6_GROUPS) return null
  const groups = [...head, ...Array<string>(IPV6_GROUPS - written).fill('0'), ...tail]
  return groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? groups.map((g) => parseInt(g, 16)) : null
}

/** IPv4-mapped（::ffff:0:0/96）なら中の IPv4 アドレスを返す。違えば null */
function mappedIpv4(groups: readonly number[]): string | null {
  const isMapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff
  if (!isMapped) return null
  const [high, low] = [groups[6]!, groups[7]!]
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.')
}

/**
 * 回数制限・接続元ごとの日次上限のキー。IPv4 はアドレスそのもの、IPv6 は /64 の接頭辞。
 * IPv6 では 1 契約に /64 以上が割り当てられることが多く、その中でアドレスを替えれば制限をすり抜けられるため。
 * IPv4-mapped（::ffff:a.b.c.d、::ffff:XXXX:XXXX）は IPv4 の利用者なので、中の IPv4 アドレスをキーにする
 * （/64 にすると、その形で届く IPv4 の利用者全員が 1 つのキーを共有してしまう）。
 */
export function rateLimitKey(ip: string): string {
  if (!ip.includes(':')) return ip
  const groups = expandIpv6(ip.split('%')[0]!)
  if (groups === null) return ip
  const ipv4 = mappedIpv4(groups)
  if (ipv4 !== null) return ipv4
  const prefix = groups.slice(0, IPV6_PREFIX_GROUPS).map((g) => g.toString(16))
  return `${prefix.join(':')}::/64`
}

/**
 * メソッド（POST だけ、405）→ Origin（同一オリジンだけ、403）→ Content-Type（application/json だけ、415）を順に確かめる。
 * 通せるなら null、断るなら応答を返す
 */
export function checkRequestHeaders(request: Request): Response | null {
  if (request.method !== 'POST') return error('method_not_allowed', 405, { Allow: 'POST' })
  if (!isSameOrigin(request)) return error('forbidden', 403)
  if (!isJsonContentType(request)) return error('unsupported_media_type', 415)
  return null
}

/**
 * 接続元 IP（CF-Connecting-IP）から回数制限のキーを作る。Cloudflare 経由なら必ず付く。
 * 無い・空なら null（共通のキーで数えると全員の枠を 1 人で使えてしまうので、呼び出し側は 400 で断る）
 */
export function clientKeyOf(request: Request): string | null {
  const ip = request.headers.get('CF-Connecting-IP')?.trim()
  return ip ? rateLimitKey(ip) : null
}

/**
 * 回数制限を確かめる。通せるなら null、制限に当たったら 429、確認自体が失敗したら 502（unavailable）。
 * context はログの先頭に付ける名前（どの API の制限か）
 */
export async function checkLimit(
  limiter: RateLimiter,
  key: string,
  context: string,
  unavailable: Extract<ErrorCode, 'ai_unavailable' | 'ranking_unavailable'>,
): Promise<Response | null> {
  try {
    const { success } = await limiter.limit({ key })
    return success ? null : error('rate_limited', 429)
  } catch (err) {
    console.error(`${context}: per-IP rate limiter failed:`, errorName(err))
    return error(unavailable, 502)
  }
}
