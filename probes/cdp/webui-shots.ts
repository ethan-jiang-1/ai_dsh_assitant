#!/usr/bin/env node
/**
 * Screenshot a running dsh web UI with headless Chrome over the DevTools protocol —
 * the "seeing" half of the evidence pipeline (the "parsing" half is webui-preflight.ts).
 *
 * Why this exists (2026-09-26): the S5 density slice and every visual judgment were
 * blocked on "no real screenshot" — the method discipline (no visual conclusion without
 * a real render) was right, but nobody in this repo could produce the render. The dev
 * machine has Chrome, and a headless capture of the served page IS a real render. This
 * turns "waiting for a human to bring a screenshot" into "produce the evidence yourself".
 *
 * Two outputs per viewport, because the two readers differ:
 *   <name>-<WxH>.png      the render itself — for humans, reviews, and image-capable models.
 *   <name>-<WxH>.dom.txt  JSON: visible text outline with pixel heights, interactive
 *                         controls, boot diagnostics, console errors, failed requests.
 *                         This is what a text-only model (and a grep) can check.
 *
 * Why CDP instead of `--screenshot=<file>`: the web client keeps an SSE connection open,
 * so the page never fires `load` and one-shot capture flags hang forever (observed
 * 2026-09-26 with both `--virtual-time-budget` and `--timeout`). Driving the protocol
 * ourselves means we decide when to capture: after `load` OR after a wall-clock budget,
 * whichever comes first, plus a settle delay for async boot/hydration.
 *
 * What it proves: what the served UI actually renders at capture time. What it does NOT
 * prove: arbitrary interaction states. `--eval` can synthesize the specific click/menu a
 * snippet names, but only the state that snippet reaches; it is not a general UI driver.
 *
 * Usage:
 *   node probes/cdp/webui-shots.ts 'http://127.0.0.1:<port>/?token=<token>' \
 *     [--out <dir>] [--name <base>] [--size <WxH>]... [--budget <ms>] [--settle <ms>]
 *     [--dom] [--lang <bcp47>] [--scheme <light|dark>]
 *
 *   --out     target directory (default <repo>/runtime/tmp/cdp/shots via tools/dev/tmp.ts, created if missing).
 *             One-off captures stay under runtime/tmp/; notes/ holds decisions, not screenshot folders.
 *   --name    file base name (default shot-<unix-ms>); one pair per --size.
 *   --size    viewport, repeatable (default 1600x1000). Use a narrow one (e.g. 420x900)
 *             to approximate the right-sidebar pane width when a desk tab is open.
 *   --budget  max wall-clock ms to wait for the page's `load` event before capturing
 *             anyway (default 20000; the SSE connection can keep `load` from firing).
 *   --settle  extra wall-clock ms after load-or-budget before capture, letting async
 *             boot (combo fetch, React hydration) finish painting (default 4000).
 *   --dom     also write the JSON evidence file described above.
 *   --plain   screenshot only, via Chrome's own `--screenshot` flag (no DevTools protocol).
 *             Use it when the page's main thread is busy: a wedged renderer answers no
 *             protocol call while the compositor still has a frame to capture, so the PNG
 *             survives and the DOM evidence does not (observed 2026-09-26 on the dsh web
 *             client under Chrome 153.0.8010.54).
 *   --eval    run a page-context JS snippet after load+settle, then settle again before
 *             capturing; repeatable, run in order. This is how interaction states are
 *             reached (e.g. dismiss a notice, open the command menu) — a scripted click
 *             is weaker evidence than a human click, but enough to answer "does this
 *             surface contain X", which is what the UI slices need.
 *   --require-eval <text>
 *             the LAST --eval result must contain <text>, else exit non-zero before any
 *             screenshot is written. Scene harnesses pass `ready: <token>` so a readiness
 *             wait that timed out cannot silently capture (and refresh) the wrong state.
 *   --timeout watchdog override in ms (default: budget + settle + 1.5s per --eval + 30s);
 *             raise it when an awaited promise eval waits longer than that.
 *   --lang    browser locale (default zh-CN): the first-mile experience being reviewed
 *             is the Chinese one, and a fresh headless profile would otherwise render
 *             en-US. Sets both the Chrome UI language and the page's locale override.
 *   --scheme  emulate the browser's `prefers-color-scheme` over CDP (light|dark). A dark
 *             capture is how a theme slice proves the palette follows a dark browser: the
 *             theme service listens to the media query, so the switch lands after load even
 *             though the first paint used the host's scheme.
 *
 * Chrome resolution: the shared resolver in cdp-driver.ts ($DSH_PROBE_CHROME, then the
 * legacy alias $CHROME_BIN, then Google Chrome, then Edge — macOS app paths). This script
 * kept its own resolver (and its own env name) before 2026-10-14; a user who set only
 * CHROME_BIN kept working through the alias.
 * No npm dependency — child process + Node's built-in fetch/WebSocket.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpDir } from '../../tools/dev/tmp.ts'
import { findChromeBinary, type CdpSendResponse } from './cdp-driver.ts'
import { asRecord, option, sleep } from './probe-utils.ts'

interface CdpEvent {
  readonly id?: number
  readonly method?: string
  readonly params?: Record<string, unknown>
}

const args = process.argv.slice(2)
const targetUrl = args.find(a => !a.startsWith('--'))
if (targetUrl === undefined) {
  console.error(
    'usage: node probes/cdp/webui-shots.ts <url-with-token> [--out <dir>] [--name <base>] [--size <WxH>]... '
    + '[--budget <ms>] [--settle <ms>] [--dom] [--plain] [--eval <js>]... [--require-eval <text>] [--lang <bcp47>]',
  )
  process.exit(1)
}

const sizes = args.flatMap((a, i) => (a === '--size' && i + 1 < args.length ? [args[i + 1] ?? ''] : [])).filter(Boolean)
const evals = args.flatMap((a, i) => (a === '--eval' && i + 1 < args.length ? [args[i + 1] ?? ''] : [])).filter(Boolean)
// 261019 (BUG-021): a readiness wait that times out used to be indistinguishable from success —
// the run captured whatever was on screen and `--refresh` committed it. With this flag the LAST
// eval's return value must contain the text, so a scene's readiness token becomes a real gate.
const requireEval = option(args, 'require-eval', undefined)

const outDir = option(args, 'out', tmpDir('cdp/shots')) ?? tmpDir('cdp/shots')
const name = option(args, 'name', `shot-${Date.now()}`) ?? `shot-${Date.now()}`
const budget = Number(option(args, 'budget', '20000'))
const settle = Number(option(args, 'settle', '4000'))
const lang = option(args, 'lang', 'zh-CN') ?? 'zh-CN'
const scheme = option(args, 'scheme', undefined)
if (scheme !== undefined && scheme !== 'light' && scheme !== 'dark') {
  console.error('webui-shots: --scheme takes light or dark')
  process.exit(1)
}
const wantDom = args.includes('--dom')
const plain = args.includes('--plain')
const viewports = sizes.length > 0 ? sizes : ['1600x1000']

const chrome = findChromeBinary()
if (chrome === undefined) {
  console.error('webui-shots: BLOCKED — no Chrome/Edge binary (set DSH_PROBE_CHROME or CHROME_BIN)')
  process.exit(2)
}

/** Resolve once Chrome prints its DevTools endpoint on stderr; fail after 20s. */
function waitForDevToolsUrl(proc: ChildProcess): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    let buffer = ''
    const timer = setTimeout(() =>{  rejectPromise(new Error('chrome never printed a DevTools endpoint')) }, 20000)
    proc.stderr?.on('data', (chunk) => {
      buffer += String(chunk)
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer)
      if (match?.[1] !== undefined) {
        clearTimeout(timer)
        resolvePromise(match[1])
      }
    })
    proc.on('exit', (code) => {
      clearTimeout(timer)
      rejectPromise(new Error(`chrome exited before exposing DevTools (exit ${String(code)})`))
    })
  })
}

/**
 * The Chrome flags both capture paths share. Kept in one place because the two used to
 * carry copies that drifted; the per-path flags (CDP endpoint vs `--screenshot`) stay at
 * their spawn site.
 */
function sharedChromeArgs({ userDataDir, viewport }: { readonly userDataDir: string; readonly viewport: string }): string[] {
  return [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    // Without this, headless Chrome consults the system proxy/PAC configuration and every
    // HTTP load hangs forever while `data:` URLs still work — the misleading symptom that
    // cost a long diagnosis on 2026-09-26 (requests were issued, no response ever landed,
    // the server answered curl in milliseconds).
    '--no-proxy-server',
    `--lang=${lang}`,
    `--user-data-dir=${userDataDir}`,
    // Crashpad must not write under ~/Library (denied in a sandboxed session), but do NOT
    // reach for that by overriding HOME: on Chrome 153.0.8010.54 an overridden HOME makes
    // the browser fail to produce any output at all (observed 2026-09-26, cost: a long
    // detour). The dedicated flag is the supported way.
    `--crash-dumps-dir=${userDataDir}`,
    `--window-size=${viewport.replace('x', ',')}`,
  ]
}

/** The browser-level diagnosis a wedged renderer leaves behind (it answers no evaluate). */
function diagnostics(cdp: Cdp): { readonly log: string[]; readonly requests: string[] } {
  const log = cdp.events
    .filter(e => e.method === 'Log.entryAdded' || e.method === 'Inspector.targetCrashed')
    .map((e) => {
      if (e.method === 'Inspector.targetCrashed') return 'TARGET CRASHED'
      const entry = asRecord(e.params?.entry)
      const level = typeof entry?.level === 'string' ? entry.level : 'log'
      const text = typeof entry?.text === 'string' ? entry.text : ''
      return `${level}: ${text}`
    })
    .slice(-10)
  const requests = cdp.events
    .filter(e => e.method === 'Network.requestWillBeSent')
    .map((e) => {
      const req = asRecord(e.params?.request)
      return typeof req?.url === 'string' ? req.url : ''
    })
    .filter(Boolean)
    .slice(-6)
  return { log, requests }
}

function printBrowserDiagnostics(cdp: Cdp | undefined, chromeStderr?: string): void {
  if (cdp !== undefined) {
    const { log, requests } = diagnostics(cdp)
    if (log.length > 0) console.error(`       browser log: ${log.join(' | ')}`)
    if (requests.length > 0) console.error(`       last requests: ${requests.join(' | ')}`)
  }
  if (typeof chromeStderr === 'string' && chromeStderr.length > 0) {
    const tail = chromeStderr.trim().split('\n').filter(line => line.trim().length > 0).slice(-6)
    console.error(`       chrome stderr: ${tail.join(' | ')}`)
  }
}

/** A minimal CDP client over one page-target WebSocket. */
class Cdp {
  readonly socket: WebSocket
  private nextId = 0
  private readonly pending = new Map<number, (msg: CdpSendResponse) => void>()
  readonly events: CdpEvent[] = []

  constructor(socket: WebSocket) {
    this.socket = socket
    this.socket.addEventListener('message', (ev) => {
      const parsed: unknown = JSON.parse(String(ev.data))
      const msgRec = asRecord(parsed)
      if (msgRec === undefined) return
      const message = msgRec as CdpSendResponse
      if (typeof message.id === 'number') {
        this.pending.get(message.id)?.(message)
        this.pending.delete(message.id)
      } else {
        this.events.push(msgRec)
      }
    })
    // A dead target must fail the capture, not hang it: without this, every pending
    // response waits forever and the tool looks like a freeze (observed 2026-09-26).
    this.socket.addEventListener('close', () => {
      for (const resolvePromise of this.pending.values()) resolvePromise({ error: { message: 'DevTools socket closed' } })
      this.pending.clear()
    })
  }

  static async open(webSocketDebuggerUrl: string): Promise<Cdp> {
    const socket = new WebSocket(webSocketDebuggerUrl)
    await new Promise<void>((resolvePromise, rejectPromise) => {
      socket.addEventListener('open', () => { resolvePromise() })
      socket.addEventListener('error', () =>{  rejectPromise(new Error(`cannot open DevTools socket ${webSocketDebuggerUrl}`)) })
    })
    return new Cdp(socket)
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<CdpSendResponse> {
    const id = ++this.nextId
    return new Promise((resolvePromise) => {
      this.pending.set(id, resolvePromise)
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  fired(method: string): boolean {
    return this.events.some(event => event.method === method)
  }
}

mkdirSync(outDir, { recursive: true })
let failures = 0
for (const viewport of viewports) {
  // A dedicated throwaway user-data-dir per capture: the default profile is owned by
  // any running Chrome instance ("Failed to create headless user data directory
  // container", 2026-09-26), and sharing across viewports would couple their state.
  const userDataDir = join(outDir, '.chrome-profile', `${name}-${viewport}`)
  mkdirSync(userDataDir, { recursive: true })
  const target = join(outDir, `${name}-${viewport}.png`)

  let watchdog: ReturnType<typeof setTimeout> | undefined
  let cdp: Cdp | undefined
  let chromeStderr = ''

  if (plain) {
    // Screenshot-only path: no protocol client, so a busy main thread cannot stall it.
    // Chrome writes the file when the first frame is ready and then idles; we poll for
    // the file and take the whole process group down afterwards.
    const plainProc = spawn(chrome, [
      ...sharedChromeArgs({ userDataDir, viewport }),
      `--screenshot=${target}`,
      targetUrl,
    ], { env: process.env, detached: true, stdio: 'ignore' })
    const plainDeadline = Date.now() + budget + settle + 20_000
    while ((!existsSync(target) || statSync(target).size === 0) && Date.now() < plainDeadline) await sleep(500)
    if (plainProc.pid !== undefined) try { process.kill(-plainProc.pid, 'SIGKILL') } catch { /* already gone */ }
    await sleep(500)
    try { rmSync(userDataDir, { recursive: true, force: true }) } catch { /* residue */ }
    if (existsSync(target) && statSync(target).size > 0) {
      console.log(`  ok   ${target} (${(statSync(target).size / 1024).toFixed(0)} KiB, viewport ${viewport}, plain)`)
    } else {
      failures += 1
      console.error(`  FAIL ${target}: --plain produced no screenshot`)
    }
    continue
  }

  // The CDP path only: --plain returns above, so it never spawns this browser.
  // --no-sandbox + a throwaway HOME: a capture process cannot initialize Chrome's own
  // sandbox under an outer file sandbox, and Crashpad insists on writing crash dumps
  // under $HOME/Library (both observed 2026-09-26). A process that renders one page and
  // exits has nothing worth sandboxing.
  const proc = spawn(chrome, [
    ...sharedChromeArgs({ userDataDir, viewport }),
    // Node's WebSocket sends no same-origin handshake Chrome accepts; without this flag
    // the DevTools socket is refused (local loopback, one-shot process: acceptable).
    '--remote-allow-origins=*',
    '--remote-debugging-port=0',
    // Start at the target URL, never about:blank + Page.navigate: on Chrome 153.0.8010.54
    // a protocol-initiated navigation issues no subresource request at all and the page
    // hangs (evaluate and screenshot both stall), while the same URL opened at launch
    // loads normally — isolated 2026-09-26 after a long "the server must be broken"
    // detour. The cost is that the locale override lands after the first document, so the
    // first paint follows the host's own locale settings.
    targetUrl,
  ], {
    env: process.env,
    // Own process group: Chrome's helper processes (network, gpu, renderers) outlive a
    // parent-only SIGTERM and accumulate across captures until new instances misbehave —
    // 26 leftovers were measured before a long "HTTP hangs" diagnosis on 2026-09-26.
    // Killing the group is what actually cleans up.
    detached: true,
  })

  // Chrome's stderr is the only place a dead network service reports itself; keep a
  // bounded tail (declared with the other capture state) so the watchdog can print it
  // instead of swallowing it (observed 2026-09-26: HTTP loads hung with no other symptom).
  proc.stderr?.on('data', (chunk) => { chromeStderr = (chromeStderr + String(chunk)).slice(-4000) })

  try {
    // Watchdog: a page that wedges Chrome would otherwise hang the whole capture with no
    // output (observed 2026-09-26). Killing the process closes the DevTools socket, which
    // rejects every pending response and lands the failure in the catch below.
    // `--timeout` exists because an awaited promise eval (a real wait for a timeout to expire,
    // a turn to settle) can legitimately outlive any formula over budget/settle/eval count.
    const watchdogMs = Number(option(args, 'timeout', String(budget + settle + evals.length * 1500 + 30_000)))
    watchdog = setTimeout(() => {
      console.error(`  !!   watchdog: no capture after ${watchdogMs}ms — killing chrome`)
      // A killed Chrome does not reliably close the DevTools socket, so a pending CDP
      // response may never settle; report what the browser-level channels saw and exit
      // rather than hanging the caller (observed 2026-09-26).
      printBrowserDiagnostics(cdp, chromeStderr)
      proc?.kill('SIGKILL')
      if (proc?.pid !== undefined) try { process.kill(-proc.pid, 'SIGKILL') } catch { /* already gone */ }
      setTimeout(() => process.exit(1), 1000)
    }, watchdogMs)

    const browserWs = await waitForDevToolsUrl(proc)
    const httpBase = browserWs.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '')
    const targetsRaw: unknown = await (await fetch(`${httpBase}/json/list`)).json()
    const targets = Array.isArray(targetsRaw) ? targetsRaw.map(asRecord).filter((t): t is Record<string, unknown> => t !== undefined) : []
    const page = targets.find(t => t.type === 'page')
    if (page === undefined || typeof page.webSocketDebuggerUrl !== 'string') throw new Error('chrome exposed no page target')

    cdp = await Cdp.open(page.webSocketDebuggerUrl)
    // Enable before navigate: boot-time console errors, uncaught exceptions, and failed
    // resource loads are the first diagnosis when the app does not mount.
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    await cdp.send('Network.enable')
    // Log + Inspector keep reporting when the renderer's main thread is wedged: a crashed
    // target or a browser-level complaint is the only evidence left in that state
    // (observed 2026-09-26, where evaluate and screenshot both hung with no output).
    await cdp.send('Log.enable')
    await cdp.send('Inspector.enable')
    const [width = 1600, height = 1000] = viewport.split('x').map(Number)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    // Best-effort locale: the first document is already loading (see the spawn comment),
    // so this reaches reloads and later documents. A capture that must read Chinese UI
    // needs the host's locale preference set instead of a browser override.
    await cdp.send('Emulation.setLocaleOverride', { locale: lang })
    const primaryLang = lang.split('-')[0] ?? lang
    await cdp.send('Emulation.setUserAgentOverride', { acceptLanguage: `${lang},${primaryLang};q=0.9,en;q=0.8` })
    if (scheme !== undefined) {
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] })
    }

    // The document started before we connected, so a captured load event is not reliable.
    // Ask the page instead; if it is still booting, give it the budget, then settle a beat
    // for async hydration before capturing.
    const ready = await cdp.send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })
    if (ready.result?.result?.value !== 'complete') {
      const deadline = Date.now() + budget
      while (!cdp.fired('Page.loadEventFired') && Date.now() < deadline) await sleep(250)
    }
    await sleep(settle)

    let lastEvalDetail = ''
    for (const snippet of evals) {
      // awaitPromise lets a snippet wait for real time (a tab to open, a turn to settle)
      // instead of the caller padding the run with throwaway evals.
      const outcome = await cdp.send('Runtime.evaluate', { expression: snippet, returnByValue: true, awaitPromise: true })
      if (outcome.result?.exceptionDetails !== undefined) {
        const details = outcome.result.exceptionDetails
        const reason = details.exception?.description ?? details.text ?? JSON.stringify(details)
        throw new Error(`--eval threw: ${reason.slice(0, 400)}`)
      }
      const rawDetail = outcome.result?.result?.value ?? 'ok'
      const detail = typeof rawDetail === 'string'
        ? rawDetail
        : typeof rawDetail === 'number' || typeof rawDetail === 'boolean'
          ? String(rawDetail)
          : JSON.stringify(rawDetail)
      lastEvalDetail = detail
      console.log(`  ..   eval → ${detail.slice(0, 120)}`)
      // Let React commit whatever the snippet triggered before the next snippet or capture.
      await sleep(1500)
    }
    if (requireEval !== undefined && !lastEvalDetail.includes(requireEval)) {
      throw new Error(`--require-eval: the last eval never reported "${requireEval}" (last: ${lastEvalDetail.slice(0, 160)})`)
    }

    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
    if (shot.error !== undefined) throw new Error(`capture rejected: ${JSON.stringify(shot.error)}`)
    const shotData = shot.result?.data
    if (typeof shotData !== 'string') throw new Error('capture returned no screenshot data')
    writeFileSync(target, Buffer.from(shotData, 'base64'))

    if (wantDom) {
      // The DOM evidence is the text-readable half of the pair. `visibleText` is what the
      // screen literally reads (the fastest way for a text model to "look"); the outline
      // adds per-block pixel heights, which is what density judgments need.
      const evaluation = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          // "Visible" deliberately does NOT require a layout box: the app container uses
          // display:contents, which has no box of its own but visible children. Requiring
          // a nonzero rect silently skipped the whole app subtree and produced an empty
          // outline for a fully rendered page (observed 2026-09-26).
          const visible = el => {
            const s = getComputedStyle(el)
            return s.display !== 'none' && s.visibility !== 'hidden'
          }
          const lines = []
          const controls = []
          const walk = (el, depth) => {
            // Depth cap is generous on purpose: a React app nests deep, and a shallow cap
            // silently yields an empty outline (observed 2026-09-26 — a rendered page read
            // as blank). The line cap, not the depth cap, is what bounds the output.
            if (!visible(el) || depth > 30 || lines.length > 500) return
            const r = el.getBoundingClientRect()
            const own = [...el.childNodes]
              .filter(n => n.nodeType === Node.TEXT_NODE)
              .map(n => n.textContent.trim()).filter(Boolean).join(' ')
            if (own) lines.push('  '.repeat(depth) + el.tagName.toLowerCase() + ' h=' + Math.round(r.height) + ': ' + own.slice(0, 120))
            if (el.tagName === 'BUTTON' || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'hidden')) {
              const label = (el.getAttribute('aria-label') || el.placeholder || el.innerText || '').trim()
              // The disabled attribute is part of the evidence: a frozen surface and a live one
              // differ only by it, so a control list without it cannot prove a gate opened.
              const state = el.disabled === true ? 'disabled ' : ''
              controls.push(state + el.tagName.toLowerCase() + ' h=' + Math.round(r.height) + ': ' + label.slice(0, 100))
            }
            for (const c of el.children) walk(c, depth + 1)
          }
          walk(document.body, 0)
          return JSON.stringify({
            title: document.title,
            href: location.href,
            lang: navigator.language,
            viewport: innerWidth + 'x' + innerHeight,
            pageHeight: document.body.scrollHeight,
            screens: Math.max(1, Math.round(document.body.scrollHeight / innerHeight * 10) / 10),
            readyState: document.readyState,
            bootEntries: (globalThis.__DSH_BOOT__ && globalThis.__DSH_BOOT__.entries ? globalThis.__DSH_BOOT__.entries.length : -1),
            elementCount: document.querySelectorAll('*').length,
            capturedAt: new Date().toISOString(),
            visibleText: (document.body.innerText || '').slice(0, 20000),
            textOutline: lines,
            controls,
          }, null, 1)
        })()`,
      })
      const domTarget = join(outDir, `${name}-${viewport}.dom.txt`)
      const outline = evaluation.result?.result?.value
      if (typeof outline !== 'string') {
        // Surface the raw response instead of crashing on undefined: an evaluate that
        // threw inside the page carries exceptionDetails, and anything else here is a
        // protocol surprise we want to read, not swallow.
        throw new Error(`DOM evidence evaluate returned no value: ${JSON.stringify(evaluation).slice(0, 500)}`)
      }
      // Console/traffic evidence lives on the Node side (CDP events), not in the page
      // expression — the page cannot see its own protocol session.
      const pageData = asRecord(JSON.parse(outline)) ?? {}
      pageData.consoleErrors = [
        ...cdp.events
          .filter((e) => {
            const pType = e.params?.type
            return e.method === 'Runtime.consoleAPICalled' && typeof pType === 'string' && ['error', 'warning'].includes(pType)
          })
          .map((e) => {
            const pType = typeof e.params?.type === 'string' ? e.params.type : 'log'
            const argsList = Array.isArray(e.params?.args) ? e.params.args : []
            const renderedArgs = argsList
              .map((rawArg) => {
                const arg = asRecord(rawArg)
                const v = arg?.value ?? arg?.description ?? arg?.type ?? ''
                return typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean' ? String(v) : '')
              })
              .join(' ')
              .slice(0, 200)
            return `${pType}: ${renderedArgs}`
          }),
        ...cdp.events
          .filter(e => e.method === 'Runtime.exceptionThrown')
          .map((e) => {
            const details = asRecord(e.params?.exceptionDetails)
            const exc = asRecord(details?.exception)
            const text = typeof details?.text === 'string' ? details.text : ''
            const desc = typeof exc?.description === 'string' ? exc.description : ''
            return `exception: ${`${text} ${desc}`.slice(0, 200)}`
          }),
      ].slice(0, 30)
      pageData.networkFailures = cdp.events
        .filter(e => e.method === 'Network.loadingFailed')
        .map((e) => {
          const errText = typeof e.params?.errorText === 'string' ? e.params.errorText : ''
          const blocked = typeof e.params?.blockedReason === 'string' ? e.params.blockedReason : ''
          return `${errText} ${blocked}`
        })
        .slice(0, 10)
      writeFileSync(domTarget, JSON.stringify(pageData, null, 1))
      console.log(`  ok   ${domTarget} (DOM evidence)`)
    }
    clearTimeout(watchdog)
    cdp.socket.close()
  } catch (error) {
    failures += 1
    console.error(`  FAIL ${target}: ${String(error)}`)
    // A wedged renderer answers no evaluate, so the browser-level channels are the only
    // diagnosis: surface whatever Log/Inspector reported before the watchdog fired.
    printBrowserDiagnostics(cdp)
  } finally {
    clearTimeout(watchdog)
    // Kill the whole group, then insist: a parent-only SIGTERM leaves Chrome's helpers
    // running (see the spawn comment). A profile that still refuses deletion is residue in
    // the out dir, not a failure of the capture — leave it rather than crashing the run.
    const killGroup = (signal: NodeJS.Signals): void => {
      if (proc?.pid !== undefined) try { process.kill(-proc.pid, signal) } catch { /* already gone */ }
    }
    killGroup('SIGTERM')
    await new Promise<void>((resolvePromise) => {
      const timer = setTimeout(() =>{  resolvePromise() }, 5000)
      proc?.once('exit', () => { clearTimeout(timer); resolvePromise() })
    })
    killGroup('SIGKILL')
    try {
      rmSync(userDataDir, { recursive: true, force: true })
    } catch { /* residue in the out dir; harmless */ }
  }

  if (existsSync(target) && statSync(target).size > 0) {
    console.log(`  ok   ${target} (${(statSync(target).size / 1024).toFixed(0)} KiB, viewport ${viewport})`)
  } else if (!failures) {
    failures += 1
    console.error(`  FAIL ${target}: no file written`)
  }
}

process.exit(failures === 0 ? 0 : 1)
