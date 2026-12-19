/**
 * Two-layer proxy-compatible SSRF guard helpers for `web_fetch` (DSH 0.2.2+ security boundary).
 *
 * Layer 1 (`checkWebUrlSsrfSync`, synchronous pure-core):
 * - Mounted in BOTH `tools/pre-execute` front AND irrevocable `ctx.tools.guard(...)` backstop.
 * - Rejects non-http(s), embedded credentials (`user:pass@`), local/internal/single-label hostnames,
 *   and loopback/private/CGNAT/link-local/cloud-metadata/multicast/reserved IPv4 & IPv6 literals
 *   (including IPv4-mapped IPv6 `::ffff:...` and decimal/hex/octal IPv4 normalized by WHATWG `URL`).
 *
 * Layer 2 (host async `tools/pre-execute` when the URL is NOT actually routed through an accepted
 * HTTP(S) proxy):
 * - Resolves domain hostnames via `dns.lookup(..., { all: true })` and validates every returned IP
 *   against `isPrivateOrReservedIp(...)`, closing DNS rebinding without breaking Clash/Surge
 *   fake-IP proxy setups. `isUrlCoveredByOutboundProxy` mirrors the upstream
 *   `@deepseek-ai/dsh-http-proxy` scheme / `NO_PROXY` / SOCKS-rejection semantics (BUG-674).
 *
 * @module src/core/ifc/ssrf
 */

const URL_INVISIBLE_CHARS_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\u2060\uFEFF]/gu

const LOCAL_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
] as const

function parseIpv4Octets(raw: string): readonly [number, number, number, number] | undefined {
  const parts = raw.split('.')
  if (parts.length !== 4) return undefined
  const nums: number[] = []
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) return undefined
    const n = Number(part)
    if (!Number.isInteger(n) || n < 0 || n > 255) return undefined
    nums.push(n)
  }
  const [n0, n1, n2, n3] = nums
  if (n0 === undefined || n1 === undefined || n2 === undefined || n3 === undefined) return undefined
  return [n0, n1, n2, n3]
}

function isPrivateOrReservedIpv4(octets: readonly [number, number, number, number]): boolean {
  const [a, b, c] = octets
  if (a === 0) return true // 0.0.0.0/8 ("this network")
  if (a === 10) return true // 10.0.0.0/8 (RFC 1918)
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 (RFC 6598 CGNAT)
  if (a === 127) return true // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true // 169.254.0.0/16 (link-local + cloud metadata 169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12 (RFC 1918)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true // 192.0.0.0/24 (IETF) & 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true // 192.168.0.0/16 (RFC 1918)
  if (a === 198 && (b === 18 || b === 19)) return true // 198.18.0.0/15 (RFC 2544 benchmarking / Fake-IP literal, BUG-449)
  if (a === 198 && b === 51 && c === 100) return true // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true // 224.0.0.0/4 (multicast) & 240.0.0.0/4 (reserved/broadcast)
  return false
}

function parseIpv6Groups(rawInput: string): readonly number[] | undefined {
  let raw = rawInput.trim().toLowerCase()
  if (raw.startsWith('[') && raw.endsWith(']')) {
    raw = raw.slice(1, -1)
  }
  const zoneIdx = raw.indexOf('%')
  if (zoneIdx >= 0) raw = raw.slice(0, zoneIdx)
  if (raw === '' || !raw.includes(':')) return undefined

  // Convert trailing dotted-quad IPv4 suffix (e.g. `::ffff:127.0.0.1`) to two 16-bit hex groups.
  const lastColon = raw.lastIndexOf(':')
  const tail = raw.slice(lastColon + 1)
  if (tail.includes('.')) {
    const octets = parseIpv4Octets(tail)
    if (octets === undefined) return undefined
    const hi = ((octets[0] << 8) | octets[1]).toString(16)
    const lo = ((octets[2] << 8) | octets[3]).toString(16)
    raw = `${raw.slice(0, lastColon + 1)}${hi}:${lo}`
  }

  const halves = raw.split('::')
  if (halves.length > 2) return undefined
  const parseSide = (side: string): number[] | undefined => {
    if (side === '') return []
    const segs = side.split(':')
    const out: number[] = []
    for (const seg of segs) {
      if (!/^[0-9a-f]{1,4}$/u.test(seg)) return undefined
      out.push(Number.parseInt(seg, 16))
    }
    return out
  }

  if (halves.length === 1) {
    const [single] = halves
    if (single === undefined) return undefined
    const groups = parseSide(single)
    return groups !== undefined && groups.length === 8 ? groups : undefined
  }

  const [leftHalf, rightHalf] = halves
  if (leftHalf === undefined || rightHalf === undefined) return undefined
  const left = parseSide(leftHalf)
  const right = parseSide(rightHalf)
  if (left === undefined || right === undefined) return undefined
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return undefined
  return [...left, ...Array<number>(missing).fill(0), ...right]
}

function isPrivateOrReservedIpv6(groups: readonly number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups as [
    number, number, number, number, number, number, number, number,
  ]
  const firstSixZero = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0
  if (firstSixZero && g6 === 0 && (g7 === 0 || g7 === 1)) return true // :: (unspecified) and ::1 (loopback)
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    // IPv4-mapped IPv6 (`::ffff:a.b.c.d` / `::ffff:xxxx:yyyy`)
    return isPrivateOrReservedIpv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff])
  }
  if (firstSixZero) {
    // Deprecated IPv4-compatible IPv6 (`::a.b.c.d`)
    return isPrivateOrReservedIpv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff])
  }
  // BUG-449: IPv6 transition & special-purpose prefixes that can tunnel private/metadata IPv4 targets
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0xffff && g5 === 0) {
    // RFC 2765 SIIT IPv4-translated prefix (`::ffff:0:0:0/96`)
    return isPrivateOrReservedIpv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff])
  }
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    // RFC 6052 NAT64 well-known prefix (`64:ff9b::/96`)
    return isPrivateOrReservedIpv4([g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff])
  }
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0x0001) return true // RFC 8215 NAT64 local-use (`64:ff9b:1::/48`)
  if (g0 === 0x2002) {
    // RFC 3056 6to4 (`2002::/16`): embedded IPv4 sits in g1..g2; block private/reserved or entire transition prefix
    return isPrivateOrReservedIpv4([g1 >> 8, g1 & 0xff, g2 >> 8, g2 & 0xff])
  }
  if (g0 === 0x2001 && g1 === 0x0000) return true // RFC 4380 Teredo (`2001:0000::/32`)
  if (g0 === 0x2001 && g1 === 0x0db8) return true // RFC 3849 Documentation (`2001:db8::/32`)
  if ((g0 & 0xfe00) === 0xfc00) return true // fc00::/7 (Unique Local Address)
  if ((g0 & 0xffc0) === 0xfe80) return true // fe80::/10 (Link-Local)
  if ((g0 & 0xffc0) === 0xfec0) return true // fec0::/10 (Site-Local deprecated)
  if ((g0 & 0xff00) === 0xff00) return true // ff00::/8 (Multicast)
  return false
}

/**
 * Return `true` when `rawIp` is a loopback, private, CGNAT, link-local/cloud-metadata,
 * multicast, or reserved IPv4/IPv6 address (including IPv4-mapped IPv6).
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const trimmed = rawIp.trim()
  const v4 = parseIpv4Octets(trimmed)
  if (v4 !== undefined) return isPrivateOrReservedIpv4(v4)
  const v6 = parseIpv6Groups(trimmed)
  if (v6 !== undefined) return isPrivateOrReservedIpv6(v6)
  return false
}

/** One proxy environment slot, classified exactly as upstream `resolveProxyPolicy` does. */
type ProxyEnvCandidate =
  | { readonly kind: 'absent' }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'accepted'; readonly value: string }

const PROXY_LOOPBACK_NO_PROXY: readonly string[] = ['localhost', '127.0.0.1', '::1', '[::1]']

function readProxyEnvValue(
  env: Readonly<Record<string, string | undefined>>,
  lowerName: string,
): string | undefined {
  for (const name of [lowerName, lowerName.toUpperCase()]) {
    const value = env[name]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return undefined
}

function classifyProxyEnvValue(value: string | undefined): ProxyEnvCandidate {
  if (value === undefined) return { kind: 'absent' }
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return { kind: 'rejected' }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { kind: 'rejected' }
  return { kind: 'accepted', value }
}

function splitNoProxyHostPort(entry: string): { readonly host: string; readonly port?: string } {
  if (entry.startsWith('[')) {
    const close = entry.indexOf(']')
    if (close !== -1) {
      const rest = entry.slice(close + 1)
      const host = entry.slice(1, close)
      return rest.startsWith(':') ? { host, port: rest.slice(1) } : { host }
    }
  }
  const colon = entry.indexOf(':')
  if (colon !== -1 && entry.indexOf(':', colon + 1) === -1) {
    return { host: entry.slice(0, colon), port: entry.slice(colon + 1) }
  }
  return { host: entry }
}

function bypassesNoProxy(noProxy: string, url: URL): boolean {
  const host = url.hostname.replace(/^\[|\]$/gu, '').replace(/\.$/u, '').toLowerCase()
  const port = url.port !== '' ? url.port : url.protocol === 'https:' ? '443' : '80'
  for (const raw of noProxy.split(/[,\s]+/u)) {
    const entry = raw.trim().toLowerCase()
    if (entry === '') continue
    if (entry === '*') return true
    const split = splitNoProxyHostPort(entry)
    if (split.port !== undefined && split.port !== port) continue
    const candidate = split.host.replace(/^\*?\./u, '').replace(/\.$/u, '')
    if (candidate === '') continue
    if (host === candidate || host.endsWith(`.${candidate}`)) return true
  }
  return false
}

function isLoopbackProxyHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/gu, '').replace(/\.$/u, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  if (host === '::1' || host === '::' || host === '0.0.0.0') return true
  const mappedHigh = /^::ffff:([0-9a-f]{1,4}):[0-9a-f]{1,4}$/u.exec(host)?.[1]
  if (mappedHigh !== undefined) return Number.parseInt(mappedHigh, 16) >>> 8 === 127
  const octets = parseIpv4Octets(host.startsWith('::ffff:') ? host.slice('::ffff:'.length) : host)
  return octets !== undefined && octets[0] === 127
}

function mergeLoopbackNoProxy(noProxy: string | undefined): string {
  const entries = (noProxy ?? '').split(/[,\s]+/u).map(entry => entry.trim()).filter(entry => entry !== '')
  if (entries.includes('*')) return '*'
  const present = new Set(entries.map(entry => entry.toLowerCase()))
  return [...entries, ...PROXY_LOOPBACK_NO_PROXY.filter(entry => !present.has(entry.toLowerCase()))].join(',')
}

/**
 * Parse one model-supplied URL after removing the same control characters the rest of the SSRF
 * guard strips (never re-parse a raw spelling that the URL parser would reject).
 *
 * @param rawUrl - Candidate URL string from a tool argument.
 * @returns Parsed URL, or undefined when malformed.
 */
export function parseSsrfUrl(rawUrl: string): URL | undefined {
  try {
    return new URL(rawUrl.replace(URL_INVISIBLE_CHARS_RE, '').trim())
  } catch {
    return undefined
  }
}

/**
 * Whether this URL will be sent through an accepted HTTP(S) proxy under the same policy that
 * upstream `@deepseek-ai/dsh-http-proxy` applies (scheme-specific slot, ALL_PROXY fallback,
 * http fallback for https only, NO_PROXY + loopback bypass, SOCKS/invalid rejected).
 *
 * Layer 2 DNS checking must be skipped only when this returns true: the proxy resolves the host.
 * Every other case (empty env, rejected SOCKS/invalid URL, wrong-scheme proxy, NO_PROXY hit)
 * stays direct and still needs the local DNS check (BUG-674).
 *
 * @param rawUrl - The URL a model-supplied tool argument carries.
 * @param env - Environment map (defaults to `process.env`).
 * @returns True when the URL is covered by an effective accepted proxy.
 */
export function isUrlCoveredByOutboundProxy(
  rawUrl: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  const url = parseSsrfUrl(rawUrl)
  if (url === undefined) return false
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false

  const all = classifyProxyEnvValue(readProxyEnvValue(env, 'all_proxy'))
  const allValue = all.kind === 'accepted' ? all.value : undefined
  const ownHttp = classifyProxyEnvValue(readProxyEnvValue(env, 'http_proxy'))
  const ownHttps = classifyProxyEnvValue(readProxyEnvValue(env, 'https_proxy'))
  const httpProxy = ownHttp.kind === 'accepted'
    ? ownHttp.value
    : ownHttp.kind === 'absent' ? allValue : undefined
  const httpsProxy = ownHttps.kind === 'accepted'
    ? ownHttps.value
    : ownHttps.kind === 'absent' ? (allValue ?? httpProxy) : undefined

  const chosen = url.protocol === 'https:' ? httpsProxy : httpProxy
  if (chosen === undefined) return false
  if (isLoopbackProxyHostname(url.hostname)) return false
  return !bypassesNoProxy(mergeLoopbackNoProxy(readProxyEnvValue(env, 'no_proxy')), url)
}

/**
 * Layer 1 pure synchronous SSRF check for a candidate `web_fetch` URL.
 * Returns a human-readable violation reason when blocked, or `undefined` when permitted.
 */
export function checkWebUrlSsrfSync(rawUrl: string): string | undefined {
  const cleaned = rawUrl.replace(URL_INVISIBLE_CHARS_RE, '').trim()
  let parsed: URL
  try {
    parsed = new URL(cleaned)
  } catch {
    return '目标 URL 格式无效'
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return `仅允许 http(s) 协议（当前为 ${parsed.protocol}）`
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return '禁止在 URL 中内嵌认证凭据（user:pass@）'
  }

  const host = parsed.hostname.toLowerCase()
  if (host === '') return '目标 URL 缺少主机名'

  if (host.startsWith('[') && host.endsWith(']')) {
    const groups = parseIpv6Groups(host)
    if (groups === undefined) return `无效 IPv6 地址（${host}）`
    if (isPrivateOrReservedIpv6(groups)) {
      return `禁止访问本机、内网、链路本地或保留 IPv6 地址（${host}）`
    }
    return undefined
  }

  const normalizedHost = host.replace(/\.+$/u, '')
  if (normalizedHost === '') return '目标 URL 缺少有效主机名'

  const v4 = parseIpv4Octets(normalizedHost)
  if (v4 !== undefined) {
    if (isPrivateOrReservedIpv4(v4)) {
      return `禁止访问本机、内网、元数据或保留 IPv4 地址（${normalizedHost}）`
    }
    return undefined
  }

  if (normalizedHost === 'localhost' || LOCAL_HOSTNAME_SUFFIXES.some(suffix => normalizedHost.endsWith(suffix))) {
    return `禁止访问本机或内网保留域名（${normalizedHost}）`
  }
  if (!normalizedHost.includes('.')) {
    return `禁止访问无后缀单段内网主机名（${normalizedHost}）`
  }
  return undefined
}
