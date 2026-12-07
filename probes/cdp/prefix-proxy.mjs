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
import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'

const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer']

/**
 * Rewrite `Set-Cookie` `Path=/` attributes to `Path=<prefix>`.
 * @param {import('node:http').IncomingHttpHeaders} headers
 * @param {string} prefix
 * @returns {import('node:http').OutgoingHttpHeaders}
 */
export function rewriteProxyResponseHeaders(headers, prefix) {
  /** @type {import('node:http').OutgoingHttpHeaders} */
  const copy = { ...headers }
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
 * @param {{ prefix: string, targetPort?: number }} options
 * @returns {Promise<{ port: number, prefix: string, setTarget: (port: number) => void, dropWebSockets: () => number, wsUpgradeCount: () => number, close: () => Promise<void> }>}
 */
export async function startPrefixProxy({ prefix, targetPort: initialTargetPort }) {
  if (typeof prefix !== 'string' || !prefix.startsWith('/') || !prefix.endsWith('/') || prefix === '/') {
    throw new Error(`startPrefixProxy: prefix must start and end with "/" and not be "/", received ${JSON.stringify(prefix)}`)
  }
  const server = createHttpServer()
  /** @type {number | undefined} */
  let targetPort = initialTargetPort
  /** @type {Promise<void> | undefined} */
  let closing
  /** @type {Set<import('node:stream').Duplex>} */
  const sockets = new Set()
  /** @type {Set<{ client: import('node:stream').Duplex, upstream: import('node:stream').Duplex }>} */
  const wsPairs = new Set()
  let wsUpgrades = 0

  /** @param {import('node:stream').Duplex} socket */
  const track = (socket) => {
    sockets.add(socket)
    socket.once('close', () => { sockets.delete(socket) })
    if (closing !== undefined) socket.destroy()
  }

  /** @param {string} raw */
  const stripPrefix = (raw) => {
    const url = new URL(raw, 'http://dsh.invalid')
    if (!url.pathname.startsWith(prefix)) return undefined
    return `/${url.pathname.slice(prefix.length)}${url.search}`
  }

  /** @param {import('node:http').IncomingHttpHeaders} headers */
  const forwardHeaders = (headers) => {
    /** @type {import('node:http').OutgoingHttpHeaders} */
    const copy = { ...headers }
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
    const dropPair = () => { wsPairs.delete(pair) }
    clientSocket.once('close', dropPair)
    upstreamSocket.once('close', dropPair)
    upstreamSocket.once('connect', () => {
      wsUpgrades += 1
      const rawHeaders = []
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        rawHeaders.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`)
      }
      upstreamSocket.write(`${req.method ?? 'GET'} ${routed} HTTP/${req.httpVersion}\r\n${rawHeaders.join('\r\n')}\r\n\r\n`)
      if (head.length > 0) upstreamSocket.write(head)
      clientSocket.pipe(upstreamSocket)
      upstreamSocket.pipe(clientSocket)
    })
    const tearBoth = () => {
      clientSocket.destroy()
      upstreamSocket.destroy()
    }
    upstreamSocket.once('error', tearBoth)
    clientSocket.once('error', tearBoth)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve(undefined)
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
      closing = new Promise((resolve) => {
        for (const s of sockets) s.destroy()
        server.close(() => { resolve(undefined) })
      })
      return closing
    },
  }
}
