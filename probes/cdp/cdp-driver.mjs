/**
 * Generic CDP driver: launch a throwaway headless Chrome against a URL,
 * connect over the Chrome DevTools Protocol, and expose evaluate/click plus
 * the page's own console problems and uncaught exceptions.
 *
 * This module is project-agnostic — copy it into any repo that ships a web
 * UI and write a scenario against it (in the source repo `ai_dsh_loop_advisor`,
 * see its probes/cdp/cdp-driver.mjs for the loop-advisor scenario and its
 * docs/cdp-probe.md for the pattern and the environment gotchas this driver
 * already handles — those paths are that repo's, not this one's).
 *
 * Provenance: self-contained generic CDP driver kept here so ad-hoc browser probe
 * scripts (e.g. under `runtime/tmp/`) can reuse it without external dependencies.
 *
 * Hard-won rules encoded here (break them and the probe lies or hangs):
 * 1. `--remote-debugging-port=0` + read the real port from DevToolsActivePort
 *    in the profile dir. A fixed port collides with an orphaned previous
 *    probe's Chrome, and the probe then silently inspects that zombie's stale
 *    page instead of the fresh one it launched.
 * 2. `--no-sandbox` and the GPU/crashpad disable flags: restricted
 *    environments (CI, agent sandboxes) cannot initialize Chrome's internal
 *    sandbox, and the GPU process dies with "GPU process isn't usable".
 * 3. A desktop `--window-size`: headless defaults to 800x600, and responsive
 *    UIs present completely different layouts on narrow frames — the probe
 *    would test a product no real user sits on.
 * 4. Never use --virtual-time-budget on a page with a live websocket: page
 *    events keep resetting virtual time and the dump never happens. Use a
 *    real-time budget and poll.
 * 5. Every CDP evaluate races a timeout: a dropped socket must fail the call,
 *    not hang the probe forever.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mkTmpDir } from '../../tools/dev/tmp.mjs';

const CHROME_CANDIDATES = [
  process.env.DSH_PROBE_CHROME,
  // Legacy alias webui-shots documented before the shared resolver existed; both names work.
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(/** @returns {x is string} */ (x) => typeof x === 'string' && x.length > 0);

export function findChromeBinary() {
  return CHROME_CANDIDATES.find(candidate => fs.existsSync(candidate));
}

/**
 * Launch a throwaway headless Chrome and attach to its page target.
 * @param {object} options
 * @param {string} options.url - the page to load (include any auth token).
 * @param {string} [options.chromeBin] - browser binary; auto-detected when absent.
 * @param {string} [options.userDataDir] - explicit throwaway profile directory; defaults to a fresh slot under `runtime/tmp/cdp/`.
 * @param {string} [options.windowSize] - `--window-size` value; default `1600,1000`.
 * @param {string} [options.lang] - browser language / locale override (e.g. `zh-CN`, `en-US`).
 * @param {'light' | 'dark' | 'no-preference'} [options.scheme] - preferred color scheme emulated via CDP.
 * @param {string} [options.preloadScript] - JS source registered via `Page.addScriptToEvaluateOnNewDocument` before loading `url`.
 * @param {boolean} [options.noProxyServer] - pass `--no-proxy-server` (default `true` for loopback determinism).
 * @param {(type: string, text: string) => (string | null)} [options.consoleClassifier] - optional console filter returning formatted problem line or `null`.
 * @param {number} [options.bootTimeoutMs] - how long to wait for CDP + the page.
 * @param {number} [options.evaluateTimeoutMs] - timeout for evaluate calls.
 * @returns {Promise<object>} handle: { evaluate, click, consoleProblems, exceptions, failedRequests, requests, setViewport, setColorScheme, setNetworkOffline, reload, getNavigations, resetNavigations, close, settle, send }.
 */
export async function launchCdpBrowser({
  url,
  chromeBin,
  userDataDir,
  windowSize = '1600,1000',
  lang,
  scheme,
  preloadScript,
  noProxyServer = true,
  consoleClassifier,
  bootTimeoutMs = 20000,
  evaluateTimeoutMs = 20000,
}) {
  const bin = chromeBin ?? findChromeBinary();
  if (bin === undefined) throw new Error('no Chrome/Edge binary found (set DSH_PROBE_CHROME or CHROME_BIN)');
  const profileDir = userDataDir ?? mkTmpDir('cdp/chrome-profile', 'cdp-driver-');
  fs.mkdirSync(profileDir, { recursive: true });
  const hasLang = typeof lang === 'string' && lang.length > 0;
  const hasScheme = scheme === 'light' || scheme === 'dark' || scheme === 'no-preference';
  const needsPreBoot = preloadScript !== undefined || hasLang || hasScheme;
  const initialLaunchUrl = needsPreBoot ? 'about:blank' : url;
  const chromeArgs = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-software-rasterizer',
    '--disable-dev-shm-usage',
    '--disable-crash-reporter',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    ...(noProxyServer ? ['--no-proxy-server'] : []),
    ...(typeof lang === 'string' && lang.length > 0 ? [`--lang=${lang}`] : []),
    '--remote-allow-origins=*',
    `--crash-dumps-dir=${profileDir}`,
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    `--window-size=${windowSize}`,
    initialLaunchUrl,
  ];
  const chrome = spawn(bin, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  let chromeStderr = '';
  chrome.stderr?.on('data', (chunk) => {
    chromeStderr = (chromeStderr + String(chunk)).slice(-4000);
  });

  /** @param {NodeJS.Signals} [signal] */
  const killChromeGroup = (signal = 'SIGTERM') => {
    if (typeof chrome.pid === 'number' && chrome.pid > 0) {
      try { process.kill(-chrome.pid, signal); return } catch {}
    }
    try { chrome.kill(signal) } catch {}
  };

  let settled = false;
  const cleanupProfile = () => {
    if (settled) return;
    settled = true;
    try { fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 3 }) } catch {}
  };

  /** @param {number} ms */
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) });
  /** @type {string[]} */
  const problems = [];
  /** @type {string[]} */
  const exceptions = [];

  /** @type {WebSocket | undefined} */
  let ws = undefined;
  try {
    const deadline = Date.now() + Math.max(100, bootTimeoutMs);

    // Port 0: the OS picks the debugging port and Chrome writes it here.
    let cdpPort = null;
    while (cdpPort === null) {
      try {
        const parsed = Number(fs.readFileSync(path.join(profileDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
        if (Number.isInteger(parsed) && parsed > 0) cdpPort = parsed;
      } catch {}
      if (cdpPort !== null || Date.now() >= deadline) break;
      if (chrome.exitCode !== null) {
        throw new Error(`Chrome exited prematurely (${chrome.exitCode}): ${chromeStderr.slice(-300)}`);
      }
      await sleep(Math.min(250, Math.max(25, deadline - Date.now())));
    }
    if (cdpPort === null) throw new Error(`DevToolsActivePort never appeared${chromeStderr ? `: ${chromeStderr.slice(-300)}` : ''}`);

    let target = undefined;
    while (target === undefined) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
        target = list.find((/** @type {{ type?: string, webSocketDebuggerUrl?: string }} */ entry) => entry.type === 'page' && entry.webSocketDebuggerUrl !== undefined);
      } catch {}
      if (target !== undefined || Date.now() >= deadline) break;
      await sleep(Math.min(500, Math.max(25, deadline - Date.now())));
    }
    if (target === undefined) throw new Error('no CDP page target appeared');

    const socket = new WebSocket(target.webSocketDebuggerUrl);
    ws = socket;
    await new Promise((resolve, reject) => {
      const rem = Math.max(100, deadline - Date.now());
      const t = setTimeout(() => reject(new Error('CDP websocket timed out')), rem);
      socket.onopen = () => { clearTimeout(t); resolve(undefined); };
      socket.onerror = () => { clearTimeout(t); reject(new Error('CDP websocket failed')); };
    });
  } catch (err) {
    try { ws?.close(); } catch {}
    killChromeGroup('SIGKILL');
    cleanupProfile();
    throw err;
  }

  let seq = 0;
  /** @type {Map<number, { resolve: (msg: any) => void, timer: ReturnType<typeof setTimeout> }>} */
  const pending = new Map();
  /** HTTP ≥ 400 and transport failures, so a probe cannot call a broken boot healthy. */
  /** @type {string[]} */
  const failedRequests = [];
  /** Bounded HTTP/RPC request ledger for startup RPC budget assertions. */
  /** @type {Array<{ url: string, method: string, timestamp: number }>} */
  const requests = [];
  const requestsById = new Map();
  let navigations = 0;
  let initialNavSettled = false;

  ws.onclose = () => {
    for (const [id, entry] of pending) {
      clearTimeout(entry.timer);
      entry.resolve({
        result: { exceptionDetails: { text: 'CDP socket closed' } },
        error: { message: 'CDP socket closed' },
      });
      pending.delete(id);
    }
  };

  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id !== undefined && pending.has(message.id)) {
      const entry = pending.get(message.id);
      pending.delete(message.id);
      if (entry !== undefined) {
        clearTimeout(entry.timer);
        entry.resolve(message);
      }
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const msgType = String(message.params?.type ?? '');
      const text = (message.params?.args ?? []).map((/** @type {{ value?: unknown, description?: string }} */ arg) => arg.value ?? arg.description ?? '').join(' ');
      if (typeof consoleClassifier === 'function') {
        const formatted = consoleClassifier(msgType, text);
        if (typeof formatted === 'string' && formatted.length > 0) problems.push(formatted);
      } else if (['error', 'warning'].includes(msgType)) {
        problems.push(`console.${msgType}: ${text.slice(0, 300)}`);
      }
    }
    if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params.exceptionDetails;
      exceptions.push(`exception: ${(details.exception?.description ?? details.text).slice(0, 300)}`);
    }
    if (message.method === 'Page.frameNavigated' && initialNavSettled && !message.params?.frame?.parentId) {
      navigations += 1;
    }
    if (message.method === 'Network.requestWillBeSent') {
      const reqUrl = String(message.params.request?.url ?? '');
      const reqMethod = String(message.params.request?.method ?? 'GET');
      requestsById.set(message.params.requestId, reqUrl);
      if (requests.length < 2000) {
        requests.push({ url: reqUrl, method: reqMethod, timestamp: Date.now() });
      }
    }
    if (message.method === 'Network.responseReceived') {
      const { response } = message.params;
      if (typeof response?.status === 'number' && response.status >= 400) {
        failedRequests.push(`http ${String(response.status)}: ${String(response.url ?? requestsById.get(message.params.requestId) ?? '').slice(0, 300)}`);
      }
    }
    if (message.method === 'Network.loadingFailed') {
      const reqUrl = requestsById.get(message.params.requestId) ?? '';
      // A user navigation away aborts in-flight requests; that is not a product failure.
      if (message.params.errorText !== 'net::ERR_ABORTED') {
        failedRequests.push(`network ${String(message.params.errorText ?? 'failed')}: ${String(reqUrl).slice(0, 300)}`);
      }
    }
  };
  /**
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   * @returns {Promise<{ result?: { data?: string, result?: { value?: unknown }, exceptionDetails?: { text?: string, exception?: { description?: string } } }, [key: string]: any }>}
   */
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq;
    // A dropped CDP socket must fail the call, not hang the probe forever. Clear on reply and
    // unref so finished probe scripts exit immediately instead of waiting out 20s timers.
    const timer = setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        resolve({ result: { exceptionDetails: { text: `CDP evaluate timed out after ${evaluateTimeoutMs}ms: ${method}` } } });
      }
    }, evaluateTimeoutMs);
    timer.unref?.();
    pending.set(id, { resolve, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });

  /** @param {'light' | 'dark' | 'no-preference'} nextScheme */
  const setColorScheme = (nextScheme) => send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: nextScheme }],
  });

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  if (hasLang) {
    const primarySubtag = lang.split('-')[0];
    const langs = primarySubtag && primarySubtag !== lang ? [lang, primarySubtag] : [lang];
    const uaReply = await send('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true });
    const ua = typeof uaReply?.result?.result?.value === 'string' ? uaReply.result.result.value : undefined;
    await send('Emulation.setLocaleOverride', { locale: lang });
    if (ua !== undefined) {
      await send('Emulation.setUserAgentOverride', { userAgent: ua, acceptLanguage: `${langs.join(',')};q=0.9,en;q=0.8` });
    }
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        try {
          Object.defineProperty(Navigator.prototype, 'language', { get: () => ${JSON.stringify(lang)}, configurable: true });
          Object.defineProperty(Navigator.prototype, 'languages', { get: () => Object.freeze(${JSON.stringify(langs)}), configurable: true });
        } catch {}
      })()`,
    });
  }
  if (hasScheme) {
    await setColorScheme(scheme);
  }
  if (preloadScript !== undefined) {
    await send('Page.addScriptToEvaluateOnNewDocument', { source: preloadScript });
  }
  if (needsPreBoot) {
    await send('Page.navigate', { url });
  }
  initialNavSettled = true;

  /** @param {string} expression */
  const evaluate = async (expression) => {
    // `awaitPromise` is not optional: an async probe (`fetch(...).then(...)`) otherwise returns the
    // Promise shell serialized as `{}`, so the caller sees success and a value that means nothing
    // (BUG-133: `/api/cabinet.state` probes all logged `{}`).
    const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (reply.result?.exceptionDetails !== undefined) {
      return { error: reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text };
    }
    return reply.result?.result?.value;
  };
  /** @param {string} selector */
  const click = async (selector) => evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (el === null) return 'no-element';
    el.click();
    return 'clicked';
  })()`);
  const helpers = createDriverHelpers({
    evaluate,
    send,
    consoleProblems: problems,
    exceptions,
    failedRequests,
  });

  // Viewport emulation: the projection panel's narrow-pane layout is container-query driven,
  // so a real metrics override — not a CSS trick — is the honest resize.
  /** @param {number} width @param {number} height */
  const setViewport = (width, height) => send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile: false,
  });
  // Offline/online emulation for live Connection disconnect/recovery probes: the page's
  // fetch and event channel fail while offline and re-establish when back online.
  /** @param {boolean} offline */
  const setNetworkOffline = (offline) => send('Network.enable').then(() =>
    send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }));

  const clearPendingTimers = () => {
    for (const entry of pending.values()) clearTimeout(entry.timer);
    pending.clear();
  };

  process.once('exit', () => {
    clearPendingTimers();
    killChromeGroup('SIGKILL');
    cleanupProfile();
  });

  const handle = {
    evaluate,
    click,
    ...helpers,
    send,
    setViewport,
    setColorScheme,
    reload: (params = {}) => send('Page.reload', params),
    getNavigations: () => navigations,
    resetNavigations: () => { navigations = 0; },
    captureScreenshot: async () => {
      await send('Page.enable');
      const reply = await send('Page.captureScreenshot', { format: 'png' });
      if (typeof reply.result?.data !== 'string') throw new Error('CDP screenshot failed');
      return Buffer.from(reply.result.data, 'base64');
    },
    setNetworkOffline,
    consoleProblems: problems,
    exceptions,
    failedRequests,
    requests,
    profileDir,
    close: () => {
      clearPendingTimers();
      try { ws.close(); } catch {}
      killChromeGroup('SIGTERM');
      const timer = setTimeout(() => {
        killChromeGroup('SIGKILL');
        cleanupProfile();
      }, 500);
      timer.unref();
    },
    settle: async () => {
      clearPendingTimers();
      try { ws.close(); } catch {}
      killChromeGroup('SIGTERM');
      // Chrome releases the throwaway profile asynchronously; a plain settle —
      // an unref'd timer would let node drain the loop before this resolves.
      await new Promise((resolve) => { setTimeout(resolve, 1200) });
      killChromeGroup('SIGKILL');
      cleanupProfile();
    },
  };
  return handle;
}

/**
 * Serialize a JS function and JSON-safe arguments into a browser IIFE string so exploratory probes
 * never hand-escape nested template literals.
 * @param {(...args: any[]) => unknown} fn
 * @param {readonly unknown[]} args
 * @returns {string}
 */
export function buildEvalFnExpression(fn, args = []) {
  if (typeof fn !== 'function') throw new TypeError('evalFn requires a function')
  return `(${fn.toString()})(...${JSON.stringify(args)})`
}

/**
 * Serialize a React-controlled input/textarea/select fill expression (using the native prototype
 * value setter + `input`/`change` dispatch so controlled React state updates reliably).
 * @param {string} selector
 * @param {string} value
 * @returns {string}
 */
export function buildFillControlExpression(selector, value) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (el === null) return { ok: false, reason: 'no-element' };
    const next = ${JSON.stringify(String(value))};
    if (el instanceof HTMLSelectElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(el, next); else el.value = next;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, tag: 'SELECT', value: el.value };
    }
    if (el instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) setter.call(el, next); else el.value = next;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, tag: 'TEXTAREA', value: el.value };
    }
    if (el instanceof HTMLInputElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (setter) setter.call(el, next); else el.value = next;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, tag: 'INPUT', value: el.value };
    }
    if (el instanceof HTMLElement && el.isContentEditable) {
      el.focus();
      document.execCommand('selectAll', false);
      document.execCommand('insertText', false, next);
      return { ok: true, tag: 'CONTENTEDITABLE', value: el.textContent ?? '' };
    }
    return { ok: false, reason: 'unsupported-element', tag: el.tagName };
  })()`
}

/**
 * Convert modifier names into the CDP `Input.dispatchKeyEvent` bitmask (`Alt=1, Ctrl=2, Meta=4, Shift=8`).
 * @param {readonly string[]} [modifiers]
 * @returns {number}
 */
export function shortcutModifiersBitmask(modifiers = []) {
  let mask = 0
  for (const mod of modifiers) {
    const norm = String(mod).toLowerCase()
    if (norm === 'alt' || norm === 'option') mask |= 1
    else if (norm === 'ctrl' || norm === 'control') mask |= 2
    else if (norm === 'meta' || norm === 'cmd' || norm === 'command') mask |= 4
    else if (norm === 'shift') mask |= 8
  }
  return mask
}

/**
 * Create the 5 project-agnostic exploration helpers over any CDP `{ evaluate, send }` transport.
 * Exported for deterministic unit testing without launching Chrome.
 * @param {{
 *   evaluate: (expression: string) => Promise<any>,
 *   send: (method: string, params?: Record<string, unknown>) => Promise<any>,
 *   consoleProblems: string[],
 *   exceptions: string[],
 *   failedRequests: string[],
 * }} transport
 */
export function createDriverHelpers({ evaluate, send, consoleProblems, exceptions, failedRequests }) {
  let probCursor = 0
  let excCursor = 0
  let reqCursor = 0

  /** @param {(...args: any[]) => unknown} fn @param {...unknown} args */
  const evalFn = (fn, ...args) => evaluate(buildEvalFnExpression(fn, args))

  /**
   * Poll a browser predicate (function or JS expression) until it returns a truthy non-error value.
   * @param {((...args: any[]) => unknown) | string} predicate
   * @param {{ timeoutMs?: number, intervalMs?: number, args?: readonly unknown[], label?: string }} [options]
   */
  const waitFor = async (predicate, { timeoutMs = 10_000, intervalMs = 150, args = [], label = 'condition' } = {}) => {
    const expr = typeof predicate === 'function' ? buildEvalFnExpression(predicate, args) : String(predicate)
    const deadline = Date.now() + Math.max(10, timeoutMs)
    let lastValue
    while (true) {
      lastValue = await evaluate(expr)
      const isEvalError = lastValue !== null && typeof lastValue === 'object' && typeof lastValue.error === 'string'
      if (!isEvalError && Boolean(lastValue)) return lastValue
      if (Date.now() >= deadline) {
        throw new Error(`waitFor(${label}) timed out after ${timeoutMs}ms (last=${JSON.stringify(lastValue)})`)
      }
      await new Promise((resolve) => { setTimeout(resolve, Math.min(intervalMs, Math.max(10, deadline - Date.now()))) })
    }
  }

  /** @param {string} selector @param {string} value */
  const fillControl = (selector, value) => evaluate(buildFillControlExpression(selector, value))

  /**
   * Dispatch a real browser keyboard shortcut via CDP `Input.dispatchKeyEvent`.
   * @param {{ code: string, key?: string, modifiers?: readonly string[] }} spec
   */
  const pressShortcut = async ({ code, key, modifiers = [] }) => {
    const bitmask = shortcutModifiersBitmask(modifiers)
    const resolvedKey = key ?? (/^Key([A-Z])$/u.test(code) ? code.slice(3).toLowerCase() : code)
    const base = { code, key: resolvedKey, modifiers: bitmask }
    await send('Input.dispatchKeyEvent', { ...base, type: 'rawKeyDown' })
    await send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' })
    return { ok: true, code, key: resolvedKey, modifiers: bitmask }
  }

  /**
   * Return only diagnostics captured since the previous `drainDiagnostics()` call while leaving
   * the cumulative `consoleProblems` / `exceptions` / `failedRequests` arrays untouched.
   */
  const drainDiagnostics = () => {
    const out = {
      consoleProblems: consoleProblems.slice(probCursor),
      exceptions: exceptions.slice(excCursor),
      failedRequests: failedRequests.slice(reqCursor),
    }
    probCursor = consoleProblems.length
    excCursor = exceptions.length
    reqCursor = failedRequests.length
    return out
  }

  return { evalFn, waitFor, fillControl, pressShortcut, drainDiagnostics }
}
