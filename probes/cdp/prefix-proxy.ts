/**
 * Zero-dependency HTTP/WebSocket sub-path reverse proxy fixture for verifying document-relative
 * client routes (`api/cabinet.*`, `plugins/...`) behind a non-root deployment mount such as `/dsh/`.
 *
 * Adapted from `vendor/dsh/apps/web/tests/prefix-proxy.ts`:
 * - Strips the configured mount prefix before forwarding upstream; returns 404 outside the prefix.
 * - Drops hop-by-hop headers, preserves Host, and rewrites upstream `Set-Cookie` `Path=/` to `Path=<prefix>`.
 * - Forwards WebSocket `upgrade` connections (including `/api/remote.mux`) cleanly and tracks sockets for quiescent close.
 *
 * @module probes/cdp/prefix-proxy
 */
import { createServer as createHttpServer, request as httpRequest, type IncomingHttpHeaders, type OutgoingHttpHeaders } from 'node:http'
import { connect as netConnect } from 'node:net'
import type { Duplex } from 'node:stream'

const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer']

export interface PrefixProxyHandle {
  readonly port: number
  readonly prefix: string
  setTarget(nextPort: number): void
  wsUpgradeCount(): number
  dropWebSockets(): number
  close(): Promise<void>
}

/**
 * Rewrite `Set-Cookie` `Path=/` attributes to `Path=<prefix>`.
 */
export function rewriteProxyResponseHeaders(headers: IncomingHttpHeaders, prefix: string): OutgoingHttpHeaders {
  const copy: OutgoingHttpHeaders = { ...headers }
  for (const name of HOP_BY_HOP) Reflect.deleteProperty(copy, name)
  const setCookie = copy['set-cookie']
  if (setCookie !== undefined) {
    const values = Array.isArray(setCookie) ? setCookie : [setCookie]
    copy['set-cookie'] = values.map(value => value.replace(/(^|;\s*)Path=\/(?=;|$)/iu, `$1Path=${prefix}`))
  }
  return copy
}

/**
 * Start a loopback reverse proxy mounted at `prefix` (must begin and end with `/`, e.g. `/dsh/`).
 */
export async function startPrefixProxy({
  prefix,
  targetPort: initialTargetPort,
}: {
  readonly prefix: string
  readonly targetPort?: number
}): Promise<PrefixProxyHandle> {
  if (!prefix.startsWith('/') || !prefix.endsWith('/') || prefix === '/') {
    throw new Error(`startPrefixProxy: prefix must start and end with "/" and not be "/", received ${JSON.stringify(prefix)}`)
  }
  const server = createHttpServer()
  let targetPort: number | undefined = initialTargetPort
  let closing: Promise<void> | undefined
  const sockets = new Set<Duplex>()
  const wsPairs = new Set<{ readonly client: Duplex; readonly upstream: Duplex }>()
  let wsUpgrades = 0

  const track = (socket: Duplex): void => {
    sockets.add(socket)
    socket.once('close', () => { sockets.delete(socket) })
    if (closing !== undefined) socket.destroy()
  }

  const stripPrefix = (raw: string): string | undefined => {
    const url = new URL(raw, 'http://dsh.invalid')
    if (!url.pathname.startsWith(prefix)) return undefined
    return `/${url.pathname.slice(prefix.length)}${url.search}`
  }

  const forwardHeaders = (headers: IncomingHttpHeaders): OutgoingHttpHeaders => {
    const copy: OutgoingHttpHeaders = { ...headers }
    for (const name of HOP_BY_HOP) Reflect.deleteProperty(copy, name)
    return copy
  }

  server.on('connection', track)

  server.on('request', (req, res) => {
    if (closing !== undefined) { res.destroy(); return }
    const routed = stripPrefix(req.url ?? '/')
    if (routed === undefined) {
      res.writeHead(404)
      res.end()
      return
    }
    if (targetPort === undefined) {
      res.writeHead(502)
      res.end()
      return
    }
    const upstream = httpRequest({
      host: '127.0.0.1',
      port: targetPort,
      method: req.method,
      path: routed,
      headers: forwardHeaders(req.headers),
      agent: false,
    }, (upRes) => {
      res.writeHead(upRes.statusCode ?? 502, upRes.statusMessage, rewriteProxyResponseHeaders(upRes.headers, prefix))
      upRes.pipe(res)
    })
    upstream.on('socket', track)
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    res.once('close', () => { upstream.destroy() })
    req.pipe(upstream)
  })

  server.on('upgrade', (req, clientSocket, head) => {
    track(clientSocket)
    if (closing !== undefined) { clientSocket.destroy(); return }
    const routed = stripPrefix(req.url ?? '/')
    if (routed === undefined || targetPort === undefined) {
      clientSocket.write(`HTTP/1.1 ${routed === undefined ? '404 Not Found' : '502 Bad Gateway'}\r\nConnection: close\r\n\r\n`)
      clientSocket.destroy()
      return
    }
    const upstreamSocket = netConnect({ host: '127.0.0.1', port: targetPort })
    track(upstreamSocket)
    const pair = { client: clientSocket, upstream: upstreamSocket }
    wsPairs.add(pair)
    const dropPair = (): void => { wsPairs.delete(pair) }
    clientSocket.once('close', dropPair)
    upstreamSocket.once('close', dropPair)
    upstreamSocket.once('connect', () => {
      wsUpgrades += 1
      const rawHeaders: string[] = []
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        rawHeaders.push(`${req.rawHeaders[i] ?? ''}: ${req.rawHeaders[i + 1] ?? ''}`)
      }
      upstreamSocket.write(`${req.method ?? 'GET'} ${routed} HTTP/${req.httpVersion}\r\n${rawHeaders.join('\r\n')}\r\n\r\n`)
      if (head.length > 0) upstreamSocket.write(head)
      clientSocket.pipe(upstreamSocket)
      upstreamSocket.pipe(clientSocket)
    })
    const tearBoth = (): void => {
      clientSocket.destroy()
      upstreamSocket.destroy()
    }
    upstreamSocket.once('error', tearBoth)
    clientSocket.once('error', tearBoth)
  })

  await new Promise<void>((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', rejectPromise)
      resolvePromise()
    })
  })
  const addr = server.address()
  const port = typeof addr === 'object' && addr !== null ? addr.port : 0

  return {
    port,
    prefix,
    setTarget(nextPort) { targetPort = nextPort },
    wsUpgradeCount() { return wsUpgrades },
    dropWebSockets() {
      const count = wsPairs.size
      for (const pair of wsPairs) {
        pair.client.destroy()
        pair.upstream.destroy()
      }
      wsPairs.clear()
      return count
    },
    close() {
      if (closing !== undefined) return closing
      closing = new Promise<void>((resolvePromise) => {
        for (const s of sockets) s.destroy()
        server.close(() => { resolvePromise() })
      })
      return closing
    },
  }
}
