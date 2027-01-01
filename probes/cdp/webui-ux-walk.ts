#!/usr/bin/env node
/**
 * Walk the running web UI the way the principal does, and report what the screen actually does.
 *
 * Why this exists (2026-12-01): `pnpm shots` captures one first screen and `cdp:journeys` asserts a
 * frozen replay. Neither clicks through the product's own navigation, so a whole class of defects
 * shipped green — a companion tab that opened pinned to the bottom (BUG-126), provenance rendered
 * as `来源会话 session-` (BUG-127), seven `dsha-*` classes with no CSS rule (BUG-127), companion
 * content hidden under the floating composer (BUG-131), a 4-into-3 hero grid (BUG-130).
 *
 * What it proves: the served UI, in a real browser, reaches each first-level surface and stays
 * inside the health envelope below. What it does NOT prove: anything about the assistant's answers.
 *
 * Health envelope (per step, every failure names the surface):
 *   - `scrollTop === 0` after switching a companion tab;
 *   - every rendered `dsha-*` class resolves to a rule in the installed stylesheets;
 *   - no visible text truncates a session id to a bare `session-`;
 *   - no visible text leaks raw HTML metadata comments (`<!--` / `-->`, BUG-152);
 *   - visible `.dsha-dock-pill.warn` / `.err` pills render with an opaque background (BUG-175);
 *   - the last card in a scrolled-out view is hit-testable (nothing floats on top of it);
 *   - no console error, uncaught exception or failed request appears while the step runs.
 *
 * Dirty-seed mode (`--dirty-seed`):
 *   Spins up an isolated `dsh web` home under `runtime/e2e/runs/` seeded with
 *   overdue/cancelled commitments, a chat-originated routine, an untrusted memory conflict, a
 *   pending memory proposal, a `pending_confirm` matter with pending items, and a deliverable with
 *   inequalities & JS `on*` identifiers — then runs interactive UI↔disk reconciliation tripwires
 *   (BUG-151/152/153/169/170/171/174/175) before tearing down the service and scratch home.
 *
 * Usage:
 *   node probes/cdp/webui-ux-walk.ts 'http://127.0.0.1:<port>/?token=<token>' \
 *     [--out <dir>] [--size <WxH>] [--settle <ms>] [--json]
 *   node probes/cdp/webui-ux-walk.ts --dirty-seed \
 *     [--out <dir>] [--size <WxH>] [--settle <ms>] [--json] [--keep-tmp]
 *
 * Outputs land in `<repo>/runtime/tmp/cdp/ux-walk/run-<unique>/` (screenshots + report.json) unless
 * `--out` says otherwise. URL mode is strictly read-only; `--dirty-seed` mutates only its own
 * throwaway scratch home under `runtime/tmp/`.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchCdpBrowser, type CdpBrowserHandle } from './cdp-driver.ts'
import { waitForAppInteractive } from './app-ready.ts'
import { asRecord, waitForCondition } from './probe-utils.ts'
import { registerProbeTeardown, startProbeService, stopStaleProbeServices, type StartedProbeService } from './probe-service.ts'
import {
  DIRTY_SEED_IDS,
  evaluateDockPillOpacity,
  evaluateRawHtmlCommentLeak,
  evaluateReaderFidelity,
  prepareDirtyWalkHome,
  type DockPillMetric,
  type SeededDirtyCabinetHome,
} from './ux-walk-dirty-seed.ts'
import {
  MOBILE_VIEWPORT_SPEC,
  evaluateCrossPanelConsistency,
  evaluateLocaleTextPurity,
  parseViewportMatrix,
  parseViewportSize,
  walkStepCoverageProblems,
} from './geometry-invariants.ts'
import { auditCurrentPage } from './explore-kit.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import { createE2eRunHome } from '../../tools/dev/e2e-world.ts'
import { lowerProcessPriority } from '../../checks/test/cpu-budget.ts'

interface WalkStepCheck {
  readonly name: string
  readonly ok: boolean
  readonly detail: Record<string, unknown>
}

interface WalkStep {
  readonly title: string
  readonly optional: boolean
  readonly checks: WalkStepCheck[]
  readonly screenshots: string[]
  pageErrors: string[]
  warnings: string[]
}

function asDockPillList(value: unknown): DockPillMetric[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): DockPillMetric[] => {
    const rec = asRecord(item)
    if (rec === undefined) return []
    return [{
      ...(typeof rec.testId === 'string' ? { testId: rec.testId } : {}),
      ...(typeof rec.isDockPill === 'boolean' ? { isDockPill: rec.isDockPill } : {}),
      ...(typeof rec.tone === 'string' ? { tone: rec.tone } : {}),
      className: typeof rec.className === 'string' ? rec.className : '',
      backgroundColor: typeof rec.backgroundColor === 'string' ? rec.backgroundColor : '',
    }]
  })
}

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '..', '..')

const argv = process.argv.slice(2)
const dirtySeed = argv.includes('--dirty-seed')
const keepTmp = argv.includes('--keep-tmp')
const printJson = argv.includes('--json')
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`)
  return i === -1 ? undefined : argv[i + 1]
}
const valueFlags = new Set(['--out', '--size', '--settle', '--viewports', '--lang', '--scheme'])
let positionalUrl: string | undefined
for (let i = 0; i < argv.length; i += 1) {
  const token = argv[i]
  if (token === undefined) continue
  if (valueFlags.has(token)) { i += 1; continue }
  if (token.startsWith('--')) continue
  positionalUrl = token
  break
}

if ((!dirtySeed && positionalUrl === undefined) || argv.includes('--help') || argv.includes('-h')) {
  console.error("usage: node probes/cdp/webui-ux-walk.ts '<url>' [--out <dir>] [--size <WxH>] [--viewports <W1xH1,W2xH2>] [--lang <zh|en>] [--scheme <light|dark>] [--settle <ms>] [--json]")
  console.error('   or: node probes/cdp/webui-ux-walk.ts --dirty-seed [--out <dir>] [--size <WxH>] [--viewports <W1xH1,...>] [--lang <zh|en>] [--scheme <light|dark>] [--settle <ms>] [--json] [--keep-tmp]')
  process.exit(2)
}
lowerProcessPriority()

const outDir = flag('out') ?? mkTmpDir(dirtySeed ? 'cdp/ux-walk-dirty-out' : 'cdp/ux-walk', 'run-')
const size = flag('size') ?? '1600x1000'
const walkLang = flag('lang') === 'en' ? 'en' : 'zh'
const walkSchemeRaw = flag('scheme') ?? 'light'
const walkScheme = walkSchemeRaw === 'dark' ? 'dark' : 'light'
const viewportsFlag = flag('viewports')
const geometryViewports = dirtySeed || viewportsFlag !== undefined ? parseViewportMatrix(viewportsFlag) : []
const settleTimeoutMs = Math.max(1200, Number(flag('settle') ?? '1200') * 3)
mkdirSync(outDir, { recursive: true })

/** Page-side helpers injected into async evaluations: animation-frame settle & condition polling. */
const PAGE_WAIT_HELPERS = `
  const waitFrames = (n = 2) => new Promise(res => {
    const step = k => (k <= 0 ? res() : requestAnimationFrame(() => step(k - 1)))
    step(n)
  })
  const waitUntil = async (fn, timeoutMs = ${settleTimeoutMs}, intervalMs = 50) => {
    const deadline = Date.now() + timeoutMs
    let val = fn()
    while (!val && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, intervalMs))
      val = fn()
    }
    return val
  }
`

async function waitForFrames(frames = 2): Promise<void> {
  await activeBrowser().evaluate(`new Promise(res => {
    const step = k => (k <= 0 ? res(true) : requestAnimationFrame(() => step(k - 1)))
    step(${frames})
  })`)
}

async function waitForDom(expression: string, timeoutMs = settleTimeoutMs): Promise<boolean> {
  return waitForCondition(
    async () => Boolean(await activeBrowser().evaluate(`Boolean(${expression})`)),
    { timeoutMs, intervalMs: 60 },
  )
}

/**
 * Wait until CSS transitions/animations finish and `selector`'s bounding box stops shifting
 * across consecutive animation frames (deterministic replacement for fixed animation sleeps).
 */
async function waitForLayoutStable(selector: string, timeoutMs = settleTimeoutMs): Promise<void> {
  await activeBrowser().evaluate(`(async () => {
    const deadline = Date.now() + ${timeoutMs}
    const rectKey = () => {
      const el = document.querySelector(${JSON.stringify(selector)})
      if (el === null) return null
      const r = el.getBoundingClientRect()
      return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(',')
    }
    const nextFrame = () => new Promise(res => requestAnimationFrame(() => res()))
    let prev = rectKey()
    let stable = 0
    while (Date.now() < deadline && stable < 4) {
      await nextFrame()
      const anims = typeof document.getAnimations === 'function'
        ? document.getAnimations().filter(a => a.playState === 'running').length
        : 0
      const cur = rectKey()
      if (cur !== null && cur === prev && anims === 0) stable += 1
      else stable = 0
      prev = cur
    }
  })()`)
}

/** Screens the walk must reach for the product to be navigable at all. */
const steps: WalkStep[] = []
const stepBeforeCursor = new WeakMap<WalkStep, { readonly problems: number; readonly exceptions: number; readonly failed: number }>()
const failures: string[] = []
let shotIndex = 0

function record(step: WalkStep, checkItem: { readonly name: string; readonly ok?: boolean; [key: string]: unknown }): void {
  step.checks.push({ name: checkItem.name, ok: checkItem.ok === true, detail: checkItem })
  if (checkItem.ok !== true) {
    failures.push(`${step.title}: ${checkItem.name} — ${JSON.stringify(checkItem).slice(0, 400)}`)
  }
}

/* ---------- page-side probes (self-contained expressions) ---------- */

const VISIBLE = '(el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== \'hidden\' })'

const scrollAncestor = (selector: string): string => `(() => {
  const visible = ${VISIBLE}
  const root = document.querySelector(${JSON.stringify(selector)})
  if (root === null) return { ok: false, reason: 'surface missing' }
  let el = root, box = null
  while (el !== null && el !== document.body) {
    const s = getComputedStyle(el)
    if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 4) { box = el; break }
    el = el.parentElement
  }
  if (box === null) return { ok: true, scrollTop: 0, max: 0, note: 'no scroll box' }
  return { ok: box.scrollTop === 0, scrollTop: Math.round(box.scrollTop), max: Math.round(box.scrollHeight - box.clientHeight), box: String(box.className).slice(0, 80) }
})()`

const classesProbe = `(() => {
  const defined = new Set()
  const collect = rules => {
    for (const rule of rules) {
      if (rule.selectorText !== undefined) for (const m of rule.selectorText.matchAll(/\\.(dsha-[\\w-]+)/g)) defined.add(m[1])
      if (rule.cssRules !== undefined) collect(rule.cssRules)
    }
  }
  for (const sheet of document.styleSheets) {
    try { collect(sheet.cssRules) } catch { /* cross-origin sheet: not our theme */ }
  }
  const used = new Set()
  for (const el of document.querySelectorAll('[class]')) for (const name of el.classList) if (name.startsWith('dsha-')) used.add(name)
  const missing = [...used].filter(name => !defined.has(name)).sort()
  return { ok: missing.length === 0, used: used.size, defined: defined.size, missing }
})()`

const truncationProbe = `(() => {
  const text = document.body.innerText || ''
  const samples = []
  const re = /session-(?=\\s|$|[^\\w-])/gi
  let m
  while ((m = re.exec(text)) !== null && samples.length < 3) samples.push(text.slice(Math.max(0, m.index - 24), m.index + 32).replace(/\\n/g, ' '))
  return { ok: samples.length === 0, samples }
})()`

const visibleTextProbe = '(() => document.body.innerText || \'\')()'

const dockPillsProbe = `(() => {
  const visible = ${VISIBLE}
  return [...document.querySelectorAll('[data-dsha-dock-pill]')]
    .filter(visible)
    .map(el => ({
      testId: el.getAttribute('data-testid') || '',
      isDockPill: true,
      tone: el.getAttribute('data-dsha-tone') || '',
      className: String(el.className || ''),
      backgroundColor: getComputedStyle(el).backgroundColor || '',
    }))
})()`

const occlusionProbe = (selector: string): string => `(() => {
  const visible = ${VISIBLE}
  const root = document.querySelector(${JSON.stringify(selector)})
  if (root === null) return { ok: false, reason: 'surface missing' }
  // The surface itself may host the scroller (a first-level panel) or sit inside the host's
  // conversation scroller (a companion tab). Take whichever actually overflows.
  const scrollers = []
  for (let el = root; el !== null && el !== document.body; el = el.parentElement) scrollers.push(el)
  scrollers.push(...root.querySelectorAll('*'))
  let box = null
  for (const el of scrollers) {
    const s = getComputedStyle(el)
    if (!/(auto|scroll)/.test(s.overflowY)) continue
    if (el.scrollHeight <= el.clientHeight + 4) continue
    if (box === null || el.scrollHeight - el.clientHeight > box.scrollHeight - box.clientHeight) box = el
  }
  if (box !== null) box.scrollTop = box.scrollHeight
  const cards = [...root.querySelectorAll('[data-dsha-cab-card], [data-dsha-section], [data-dsha-view-item], [data-dsha-file-card]')].filter(visible)
  if (cards.length === 0) return { ok: true, note: 'no cards to occlude' }
  const last = cards.reduce((acc, cur) => cur.getBoundingClientRect().bottom > acc.getBoundingClientRect().bottom ? cur : acc)
  const r = last.getBoundingClientRect()
  if (r.bottom > innerHeight + 1) return { ok: false, reason: 'last card sits below the viewport after scrolling to bottom', bottom: Math.round(r.bottom), viewport: innerHeight }
  // Hit-test the card's LAST RENDERED TEXT LINE, not its padding edge: the floating composer
  // overlaps text long before it reaches a card's bottom boundary.
  const walker = document.createTreeWalker(last, NodeFilter.SHOW_TEXT)
  let line = null
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.textContent || '').trim() === '') continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const rects = [...range.getClientRects()].filter(x => x.width > 0 && x.height > 0)
    if (rects.length > 0) line = rects[rects.length - 1]
  }
  if (line === null) return { ok: true, note: 'last card has no text line' }
  const probes = [[line.left + Math.min(12, line.width / 2), line.top + line.height / 2], [line.left + line.width / 2, line.top + line.height / 2]]
  const hits = probes.map(([x, y]) => {
    const hit = document.elementFromPoint(x, y)
    return {
      ok: hit !== null && (last.contains(hit) || hit.contains(last)),
      hit: hit === null ? 'none' : String(hit.className || hit.tagName).slice(0, 70),
    }
  })
  return { ok: hits.every(h => h.ok), textLine: { top: Math.round(line.top), bottom: Math.round(line.bottom) }, hits }
})()`

const composerClearanceProbe = (selector: string): string => `(() => {
  const root = document.querySelector(${JSON.stringify(selector)})
  if (root === null) return { ok: false, reason: 'surface missing' }
  const scrollers = []
  for (let el = root; el !== null && el !== document.body; el = el.parentElement) scrollers.push(el)
  scrollers.push(...root.querySelectorAll('*'))
  let box = null
  for (const el of scrollers) {
    const s = getComputedStyle(el)
    if (!/(auto|scroll)/.test(s.overflowY) || el.scrollHeight <= el.clientHeight + 4) continue
    if (box === null || el.scrollHeight - el.clientHeight > box.scrollHeight - box.clientHeight) box = el
  }
  if (box !== null) box.scrollTop = box.scrollHeight
  const input = [...document.querySelectorAll('[contenteditable="true"], textarea, [role="textbox"]')]
    .find(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 })
  if (input === undefined) return { ok: true, note: 'no visible composer input on this screen' }
  // Climb from the editable to the floating composer card: the first ancestor whose bottom is
  // pinned to the viewport and that is still a card, not the whole conversation column.
  let card = input
  for (let i = 0; i < 6 && card.parentElement !== null; i += 1) {
    const r = card.parentElement.getBoundingClientRect()
    if (r.bottom > innerHeight - 2 && r.height < innerHeight * 0.6 && r.top > innerHeight * 0.35) card = card.parentElement
    else break
  }
  const clearance = Math.round(card.getBoundingClientRect().top - root.getBoundingClientRect().bottom)
  return { ok: clearance >= 0, clearance, composerTop: Math.round(card.getBoundingClientRect().top), contentBottom: Math.round(root.getBoundingClientRect().bottom) }
})()`

const heroProbe = `(() => {
  const grid = document.querySelector('[data-testid="dsha-specialist-onboarding"]')
  if (grid === null) return { ok: true, note: 'seat already has history (no blank onboarding)' }
  const onboard = grid
  const starters = [...grid.querySelectorAll('[data-dsha-hero-starter]')]
  const intro = onboard.querySelector('[data-testid="dsha-specialist-intro"]')
  const row = onboard.previousElementSibling
  const rowHeight = row === null ? null : Math.round(row.getBoundingClientRect().height)
  const text = document.body.innerText || ''
  const spansFull = intro !== null && getComputedStyle(intro).gridColumnEnd === '-1'
  return {
    ok: starters.length === 3 && spansFull && !/。。/.test(text) && (rowHeight === null || rowHeight < 52),
    starters: starters.length,
    introSpansFull: spansFull,
    heroRowHeight: rowHeight,
    doublePeriod: /。。/.test(text),
  }
})()`

const clickText = (text: string, selector: string, exact: boolean): string => `(() => {
  const visible = ${VISIBLE}
  const norm = el => (el.textContent ?? '').replace(/\\s+/g, ' ').trim()
  const aria = el => (el.getAttribute('aria-label') ?? '').replace(/\\s+/g, ' ').trim()
  const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(visible)
  const hit = all.find(el => ${!exact ? `(norm(el).includes(${JSON.stringify(text)}) || aria(el).includes(${JSON.stringify(text)}))` : `(norm(el) === ${JSON.stringify(text)} || aria(el) === ${JSON.stringify(text)})`})
  if (hit === undefined) return { ok: false, candidates: all.map(el => norm(el) || aria(el)).slice(0, 12) }
  hit.click()
  return { ok: true, clicked: (norm(hit) || aria(hit)).slice(0, 60) }
})()`

const clickTestIdPrefix = (prefix: string): string => `(() => {
  const visible = ${VISIBLE}
  const el = [...document.querySelectorAll('[data-testid^=' + ${JSON.stringify(JSON.stringify(prefix))} + ']')].find(visible)
  if (el === undefined) return { ok: false }
  const target = el.querySelector('button[data-dsha-file-hit], [data-dsha-file-hit]') ?? el
  target.click()
  return { ok: true, testId: el.getAttribute('data-testid') }
})()`

const clickExactTestId = (testId: string): string => `(() => {
  const visible = ${VISIBLE}
  const el = [...document.querySelectorAll('[data-testid=' + ${JSON.stringify(JSON.stringify(testId))} + ']')].find(visible)
  if (el === undefined) return { ok: false, testId: ${JSON.stringify(testId)} }
  const target = el.querySelector('button[data-dsha-file-hit], [data-dsha-file-hit]') ?? el
  target.click()
  return { ok: true, testId: ${JSON.stringify(testId)} }
})()`

const NAV = '[class*="panelRow"], [data-testid="dsha-footer-utils"] button, [data-testid="dsha-home-anchor"]'
const TAB = '[role="tab"], button'

/* ---------- optional self-hosted dirty-seed lifecycle ---------- */

let probeHome: string | undefined
let seeded: SeededDirtyCabinetHome | undefined
let serviceHandle: StartedProbeService | undefined
let teardownService: (() => void) | undefined
let browser: CdpBrowserHandle | undefined
let url = positionalUrl

if (dirtySeed) {
  probeHome = createE2eRunHome('ux-walk-dirty')
  const prep = prepareDirtyWalkHome({ repoRoot, probeHome })
  if (!prep.ok) {
    console.error(`walk (--dirty-seed): blocked — ${prep.blockedReason}`)
    if (!keepTmp) rmSync(probeHome, { recursive: true, force: true })
    process.exit(2)
  }
  seeded = prep.seeded
  stopStaleProbeServices(probeHome)
  serviceHandle = await startProbeService({
    repoRoot,
    home: probeHome,
    pidName: '.cabinet-probe-service.pid',
    ...(prep.patchPath !== undefined ? { patch: prep.patchPath } : {}),
  })
  teardownService = registerProbeTeardown({
    service: serviceHandle.service,
    pidFile: serviceHandle.pidFile,
    getBrowser: () => browser,
    keepService: false,
  })
  url = serviceHandle.url
}

function activeBrowser(): CdpBrowserHandle {
  if (browser === undefined) throw new Error('browser handle not initialized')
  return browser
}

function newStep(title: string, { optional = false }: { readonly optional?: boolean } = {}): WalkStep {
  const b = activeBrowser()
  const step: WalkStep = { title, optional, checks: [], screenshots: [], pageErrors: [], warnings: [] }
  stepBeforeCursor.set(step, {
    problems: b.consoleProblems.length,
    exceptions: b.exceptions.length,
    failed: b.failedRequests.length,
  })
  steps.push(step)
  return step
}

async function shot(step: WalkStep, slug: string): Promise<string> {
  shotIndex += 1
  const name = `${String(shotIndex).padStart(2, '0')}-${slug}.png`
  const png = await activeBrowser().captureScreenshot()
  writeFileSync(join(outDir, name), png)
  step.screenshots.push(name)
  return name
}

async function check(step: WalkStep, name: string, expression: string): Promise<void> {
  const value = await activeBrowser().evaluate(expression)
  const rec = asRecord(value)
  const result = rec ?? { ok: false, value }
  record(step, { name, ...result })
}

async function checkNoHtmlCommentLeak(step: WalkStep): Promise<void> {
  const text = await activeBrowser().evaluate(visibleTextProbe)
  const evaluated = evaluateRawHtmlCommentLeak(typeof text === 'string' ? text : '')
  record(step, { name: 'no-raw-html-comments', ...evaluated })
}

async function checkSurfacePhysics(
  step: WalkStep,
  { includeFocusSweep = false }: { readonly includeFocusSweep?: boolean } = {},
): Promise<void> {
  const audited = await auditCurrentPage(activeBrowser(), { allowCjk: walkLang !== 'en', includeFocusSweep })
  record(step, {
    name: 'layout-physics',
    ok: audited.geometry.ok,
    viewport: audited.viewport,
    violations: audited.geometry.violations,
  })
  record(step, { name: 'no-raw-utc-timestamp', ...(audited.textPurity ?? { ok: true, rawUtcSamples: [], hasCjk: false }) })
  if (includeFocusSweep && audited.focusSweep !== null) {
    record(step, { name: 'focus-ring-sweep', ...audited.focusSweep })
  }
}

async function checkDockPillOpacity(
  step: WalkStep,
  { requireWarnPill = false }: { readonly requireWarnPill?: boolean } = {},
): Promise<void> {
  const pills = await activeBrowser().evaluate(dockPillsProbe)
  const evaluated = evaluateDockPillOpacity(asDockPillList(pills))
  const ok = evaluated.ok && (!requireWarnPill || evaluated.checked >= 1)
  record(step, { name: 'no-translucent-dock-warn-pill', ...evaluated, requireWarnPill, ok })
}

async function clickAndWait(target: string, readyExpr?: string): Promise<Record<string, unknown> | undefined> {
  const res = asRecord(await activeBrowser().evaluate(target))
  if (res === undefined || res.ok !== true) return res
  if (readyExpr !== undefined) await waitForDom(readyExpr, settleTimeoutMs)
  await waitForFrames(3)
  return res
}

/**
 * Native announcements that outlive their turn (a change summary captured before a Host restart)
 * answer 404 by design; the review tab is simply unavailable. They stay visible as warnings so a
 * real failure cannot hide among them.
 */
const isKnownNativeAnnouncement = (line: string): boolean => /^http 404: .*\/api\/changes\.summary\?/.test(line)

function closeStep(step: WalkStep): void {
  const b = activeBrowser()
  const coverage = walkStepCoverageProblems([step])
  if (coverage.length > 0) {
    record(step, { name: 'step-has-assertions', ok: false, detail: coverage[0] })
  }
  const before = stepBeforeCursor.get(step) ?? { problems: 0, exceptions: 0, failed: 0 }
  const after = {
    problems: b.consoleProblems.slice(before.problems),
    exceptions: b.exceptions.slice(before.exceptions),
    failed: b.failedRequests.slice(before.failed),
  }
  const errors = [...after.problems, ...after.exceptions, ...after.failed]
  step.pageErrors = errors.filter(line => !isKnownNativeAnnouncement(line))
  step.warnings = errors.filter(line => isKnownNativeAnnouncement(line))
  if (step.pageErrors.length > 0 && !step.optional) {
    record(step, { ok: false, name: 'no-console-or-network-errors', detail: step.pageErrors.slice(0, 5) })
  }
}

/* ---------- the walk ---------- */

let fatal: string | undefined
try {
  if (typeof url !== 'string' || url === '') throw new Error('missing walk target URL')
  if (dirtySeed) {
    const pre = spawnSync(process.execPath, [join(__dirname, 'webui-preflight.ts'), url], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
    if (pre.status !== 0) {
      throw new Error(`webui-preflight failed (exit ${String(pre.status)}): ${(pre.stderr || pre.stdout || '').trim()}`)
    }
  }
  browser = await launchCdpBrowser({
    url,
    windowSize: size.replace('x', ','),
    lang: walkLang === 'en' ? 'en-US' : 'zh-CN',
    scheme: walkScheme,
    // A manual walk shares the host with other work; a Runtime.evaluate can starve past the
    // generic 20s driver default without the page being hung. Assertions stay strict.
    evaluateTimeoutMs: 60_000,
  })
  // Boot: the app is interactive when the sidebar nav rows and cabinet home/composer are mounted.
  await waitForDom('document.querySelectorAll(\'[class*="panelRow"]\').length > 0', 30_000)
  await waitForDom(
    'document.querySelector(\'[data-testid="dsha-home-anchor"], [data-composer-input][contenteditable="true"]\') !== null',
    10_000,
  )
  await waitForFrames(3)

  // Dismiss DSH's one-time first-run preview notice modal ("预览版说明" -> "继续") if shown on a
  // fresh Chrome profile, otherwise its full-viewport mask blocks hit-tests and modal checks.
  // The modal mounts asynchronously after the shell renders, so poll briefly until either the
  // notice appears and is dismissed or the home anchor is hit-testable unobstructed.
  await browser.evaluate(`(async () => {
    ${PAGE_WAIT_HELPERS}
    const findContinue = () => {
      const btns = [...document.querySelectorAll('button')]
      return btns.find(b => {
        const txt = (b.textContent ?? '').trim()
        return (txt === '继续' || txt === 'Continue') && b.closest('[role="dialog"], dialog, [aria-modal="true"]') !== null
      }) ?? btns.find(b => (b.textContent ?? '').trim() === '继续' && (document.body?.innerText ?? '').includes('预览版说明')) ?? null
    }
    const cont = await waitUntil(findContinue, 2000, 60)
    if (cont instanceof HTMLElement) {
      cont.click()
      await waitUntil(() => findContinue() === null && document.querySelector('[role="dialog"], dialog[open], [aria-modal="true"]') === null, 3000, 50)
      await waitFrames(2)
    }
  })()`)

  // Onboarding keeps #root inert through its exit fade; a CDP click on the composer while inert is
  // lost and the inserted text goes nowhere (BUG-1086). Wait for the shared readiness boundary.
  await waitForAppInteractive(activeBrowser())

  if (!dirtySeed) {
    // URL mode may reuse the interactive E2E home left on a specialist, matter, panel, or an open
    // right sidebar by the previous run. Normalize to the primary lobby before the first screen so
    // repeated walks measure the same surface instead of failing on yesterday's selection.
    await browser.evaluate(`(() => {
      const lobby = document.documentElement.dataset.dshaSurface === 'lobby' &&
        Boolean(document.querySelector('[data-composer-input][contenteditable="true"]'))
      if (!lobby) {
        const home = document.querySelector('[data-testid="dsha-home-anchor"]')
        if (home instanceof HTMLElement) home.click()
      }
      return !lobby
    })()`)
    await waitForDom(
      'document.documentElement.dataset.dshaSurface === \'lobby\' && Boolean(document.querySelector(\'[data-composer-input][contenteditable="true"]\'))',
      10_000,
    )
    await browser.evaluate(`(() => {
      const close = [...document.querySelectorAll('button')].find((el) => {
        if (!/收起右侧边栏|Close right sidebar/.test(el.getAttribute('aria-label') || '')) return false
        const r = el.getBoundingClientRect()
        const s = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
      })
      if (close instanceof HTMLElement) close.click()
      return Boolean(close)
    })()`)
    await waitForFrames(2)
  }

  const primaryNavName = await browser.evaluate(`(async () => {
    try {
      const state = await fetch('api/cabinet.state').then(r => r.json())
      const primary = (state.manifest?.seats ?? []).find(seat => seat.primary === true)
      return typeof primary?.displayName === 'string' && primary.displayName.trim() !== '' ? primary.displayName.trim() : '私人主理人'
    } catch { return '私人主理人' }
  })()`)

  // In --dirty-seed mode with keyless replay, send one instant turn if the primary session is still
  // blank so DSH activates the `conversation.view` companion tabs (`进展与成果` / `TA 记得的`).
  if (dirtySeed) {
    const hasProgressTab = await browser.evaluate('(() => [...document.querySelectorAll(\'[role="tab"], button\')].some(el => (el.textContent || \'\').trim() === \'进展与成果\'))()')
    if (hasProgressTab !== true) {
      const composerSel = '[data-composer-input][contenteditable="true"], [contenteditable="true"]'
      const prompt = '汇报当前待办'
      const tabReady = '[...document.querySelectorAll(\'[role="tab"], button\')].some(el => (el.textContent || \'\').trim() === \'进展与成果\')'
      const deadline = Date.now() + 15_000
      let landed = false
      while (Date.now() < deadline && !landed) {
        const rect = asRecord(await browser.evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(composerSel)})
          if (!(el instanceof HTMLElement)) return null
          const r = el.getBoundingClientRect()
          return { x: Math.round(r.left + Math.max(8, r.width / 2)), y: Math.round(r.top + Math.max(8, r.height / 2)) }
        })()`))
        if (rect !== undefined && typeof rect.x === 'number' && typeof rect.y === 'number') {
          await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
          await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 })
        }
        // BUG-1087 follow-up: a lost pointer focus drops Input.insertText; focus through the DOM and
        // verify the text landed before sending (same retry shape as the frozen journeys).
        await browser.evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(composerSel)})
          if (!(el instanceof HTMLElement)) return false
          el.focus()
          const sel = window.getSelection()
          if (sel) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); sel.removeAllRanges(); sel.addRange(r) }
          return document.activeElement === el
        })()`)
        await waitForFrames(2)
        await browser.evaluate(`(() => {
          const el = document.querySelector(${JSON.stringify(composerSel)})
          if (!el) return false
          el.focus(); document.execCommand('selectAll', false); document.execCommand('delete', false); return true
        })()`)
        await browser.send('Input.insertText', { text: prompt })
        await waitForFrames(2)
        landed = await browser.evaluate(`(document.querySelector(${JSON.stringify(composerSel)})?.innerText || '').includes(${JSON.stringify(prompt)})`) === true
        if (!landed) {
          await browser.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(composerSel)}); if (!el) return false; el.focus(); document.execCommand('insertText', false, ${JSON.stringify(prompt)}); return true })()`)
          await waitForFrames(2)
          landed = await browser.evaluate(`(document.querySelector(${JSON.stringify(composerSel)})?.innerText || '').includes(${JSON.stringify(prompt)})`) === true
        }
      }
      if (landed) {
        const clickedSend = await browser.evaluate(`(() => {
          const btn = document.querySelector('button[aria-label="发送消息"], button[aria-label="Send message"], button[aria-label="排队发送"], button[aria-label="Send"]')
          if (btn instanceof HTMLButtonElement && !btn.disabled) { btn.click(); return true }
          return false
        })()`)
        if (clickedSend !== true) {
          await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
          await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 })
        }
        await waitForDom(tabReady, 20_000)
        await waitForDom('document.querySelector(\'[data-dsha-dock-pill]\') !== null', 5_000)
        await waitForFrames(3)
      }
    }
  }

  const lobby = newStep('lobby · 首屏与工作区')
  await check(lobby, 'dsha-classes-defined', classesProbe)
  await check(lobby, 'session-id-not-truncated', truncationProbe)
  await checkNoHtmlCommentLeak(lobby)
  await checkDockPillOpacity(lobby, { requireWarnPill: dirtySeed })
  await checkSurfacePhysics(lobby)
  // BUG-128: the Home anchor in the Action Board carries the primary seat's displayName.
  await check(lobby, 'nav-entry-names-primary', `(async () => {
    const state = await fetch('api/cabinet.state').then(r => r.json())
    const primary = (state.manifest?.seats ?? []).find(seat => seat.primary === true)
    const nav = [...document.querySelectorAll('[data-testid="dsha-home-anchor"], [class*="panelRow"]')].map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
    if (primary === undefined) return { ok: true, note: 'no primary seat declared' }
    return { ok: nav.some(label => label.includes(primary.displayName)), nav, primary: primary.displayName }
  })()`)
  // BUG-129: the toggle must move the native effort row, not only a hidden intent.
  await check(lobby, 'depth-toggle-agrees-with-native', `(async () => {
    ${PAGE_WAIT_HELPERS}
    const labelOf = () => {
      const el = [...document.querySelectorAll('button')].find(node => /High|Low|Off|Max/.test(node.textContent || '') && /DeepSeek|Claude|GPT|Qwen|Kimi/i.test(node.textContent || ''))
      return el === undefined ? null : (el.textContent || '').replace(/\\s+/g, ' ').trim()
    }
    const deep = document.querySelector('[data-testid="dsha-input-depth-deep"]')
    const quick = document.querySelector('[data-testid="dsha-input-depth-quick"]')
    if (deep === null || quick === null || labelOf() === null) return { ok: true, note: 'no depth toggle / native model label on this screen' }
    const stateOf = () => ({ label: labelOf(), toggle: document.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth') ?? null })
    deep.click()
    await waitUntil(() => /High/i.test(labelOf() || ''), 4000)
    await waitFrames(2)
    const afterDeep = stateOf()
    quick.click()
    await waitUntil(() => /Low/i.test(labelOf() || '') && stateOf().toggle === 'quick', 4000)
    await waitFrames(2)
    const afterQuick = stateOf()
    const deepOk = /High/i.test(afterDeep.label || '') || (afterDeep.toggle === 'quick' && /Low/i.test(afterDeep.label || ''))
    const quickOk = /Low/i.test(afterQuick.label || '') && afterQuick.toggle === 'quick'
    return { ok: deepOk && quickOk, afterDeep, afterQuick }
  })()`)
  if (dirtySeed && seeded !== undefined) {
    // BUG-169 & BUG-473: clicking Review on an untrusted conflict in AmbientDock navigates to Memory & Vault
    // for 2-step risk confirmation instead of a dead-end error, and must never overwrite USER.md directly.
    const clickedConflict = await clickAndWait(
      clickExactTestId('dsha-dock-conflict-accept'),
      'document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\') !== null',
    )
    const landedInMemHub = await browser.evaluate('Boolean(document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\'))')
    const userAfterConflict = readFileSync(seeded.userMdPath, 'utf8')
    record(lobby, {
      name: 'untrusted-conflict-blocked-in-dock',
      ok: clickedConflict?.ok === true
        && landedInMemHub === true
        && !userAfterConflict.includes(DIRTY_SEED_IDS.untrustedProposedClaim),
      clickedConflict,
      landedInMemHub,
      userOverwritten: userAfterConflict.includes(DIRTY_SEED_IDS.untrustedProposedClaim),
    })
    await clickAndWait(
      clickExactTestId('dsha-memhub-back-primary'),
      'document.querySelector(\'[data-testid="dsha-dock-mem-confirm"], [data-composer-input][contenteditable="true"]\') !== null',
    )

    // BUG-171: 1-click proposal confirm in AmbientDock writes USER.md on disk (and must reflect in「TA 记得的」).
    const clickedConfirm = await clickAndWait(clickExactTestId('dsha-dock-mem-confirm'))
    await waitForCondition(
      () => readFileSync(seeded.userMdPath, 'utf8').includes(DIRTY_SEED_IDS.proposalBullet),
      { timeoutMs: settleTimeoutMs, intervalMs: 50 },
    )
    const userAfterConfirm = readFileSync(seeded.userMdPath, 'utf8')
    record(lobby, {
      name: 'proposal-confirm-writes-disk',
      ok: clickedConfirm?.ok === true && userAfterConfirm.includes(DIRTY_SEED_IDS.proposalBullet),
      clickedConfirm,
      diskContainsBullet: userAfterConfirm.includes(DIRTY_SEED_IDS.proposalBullet),
    })
  }
  await check(lobby, 'v55-composer-purified', `(() => {
    const visible = ${VISIBLE}
    const btns = [...document.querySelectorAll('button')].filter(visible)
    const leak = btns.find(b => /工作区内修改|自动审查|仅可查看|完全权限|综合协调档/.test(b.textContent || ''))
    const eff = document.querySelector('[data-composer-card] [class*="triggerEffort"]')
    const meter = document.querySelector('[data-composer-dock] > span')
    const effortHidden = eff === null || eff.getBoundingClientRect().width === 0
    const meterHidden = meter === null || meter.getBoundingClientRect().width === 0
    const quickBtn = document.querySelector('[data-testid="dsha-input-depth-quick"]')
    const deepBtn = document.querySelector('[data-testid="dsha-input-depth-deep"]')
    const depthOk = Boolean(quickBtn && (quickBtn.textContent || '').includes('日常快答') && deepBtn && (deepBtn.textContent || '').includes('深度研判'))
    return { ok: leak === undefined && effortHidden && meterHidden && depthOk, leak: leak?.textContent?.slice(0, 40) ?? null, effortHidden, meterHidden, depthOk }
  })()`)
  const slashScan = await browser.evaluate(`(async () => {
    ${PAGE_WAIT_HELPERS}
    const input = document.querySelector('[data-composer-input][contenteditable="true"]')
    if (!(input instanceof HTMLElement)) return { ok: false, reason: 'composer input missing', count: 0, bad: [] }
    input.focus()
    document.execCommand('insertText', false, '/')
    const readItems = () => [...document.querySelectorAll('[role="listbox"] [role="option"], [role="menu"] [role="menuitem"], [data-composer-card] [role="option"]')]
      .map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
    await waitUntil(() => readItems().length > 0, 2000)
    await waitFrames(2)
    const items = readItems()
    // BUG-447: DSH 0.2.2 slash menu renders command names without a leading \`/\` (e.g. "权限 permission ...");
    // match both leading-slash and bare command tokens so leaked commands can never false-green.
    const bad = items.filter(t => /(?:^|[\\s/])(goal|compact|permission|export|cabinet-diagnostics|feedback|skill)\\b|切换权限预设/i.test(t))
    return { ok: bad.length === 0 && items.length > 0, count: items.length, bad }
  })()`)
  await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
  await waitForFrames(2)
  for (let i = 0; i < 4; i += 1) {
    const remaining = await browser.evaluate(`(() => {
      const el = document.querySelector('[data-composer-input][contenteditable="true"]')
      if (!(el instanceof HTMLElement)) return ''
      el.focus()
      const sel = window.getSelection()
      if (sel !== null) {
        const range = document.createRange()
        range.selectNodeContents(el)
        range.collapse(false)
        sel.removeAllRanges()
        sel.addRange(range)
      }
      return (el.textContent || '').trim()
    })()`)
    if (remaining === '') break
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 })
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 })
    await waitForFrames(2)
  }
  const slashClearedExpr = `(() => {
    const el = document.querySelector('[data-composer-input][contenteditable="true"]')
    const empty = el instanceof HTMLElement && (el.textContent || '').trim() === ''
    const openPopup = [...document.querySelectorAll('[role="listbox"], [role="menu"]')].some(node => {
      if (node.closest('[inert], [hidden]') !== null) return false
      const r = node.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    return { empty, openPopup, cleared: empty && !openPopup }
  })()`
  await waitForDom(`(${slashClearedExpr}).cleared`, 2_000)
  const slashCleared = asRecord(await browser.evaluate(slashClearedExpr))
  const slashResult = asRecord(slashScan) ?? { ok: false, count: 0, bad: [] }
  const clearedOk = slashCleared?.cleared === true
  record(lobby, {
    name: 'v55-slash-menu-purified',
    ok: slashResult.ok === true && clearedOk,
    ...slashResult,
    cleared: clearedOk,
  })
  await shot(lobby, 'lobby')
  closeStep(lobby)

  const rightGuide = newStep('右栏 · 成果速览接管')
  const expandedRight = asRecord(await browser.evaluate(`(async () => {
    ${PAGE_WAIT_HELPERS}
    if (document.querySelector('[data-testid="dsha-right-guide"]')) return { ok: true, already: true }
    const btn = document.querySelector('button[aria-label="打开右侧边栏"], button[aria-label="Open right sidebar"]')
    if (!(btn instanceof HTMLElement)) return { ok: false, reason: 'expand right sidebar button missing' }
    btn.click()
    const mounted = await waitUntil(() => Boolean(document.querySelector('[data-testid="dsha-right-guide"]')), 3000)
    return mounted ? { ok: true } : { ok: false, reason: 'dsha-right-guide did not mount' }
  })()`))
  const guideStatus = asRecord(await browser.evaluate(`(async () => {
    ${PAGE_WAIT_HELPERS}
    const guide = document.querySelector('[data-testid="dsha-right-guide"]')
    const shipped = document.querySelector('[data-sidebar-right-guide]')
    const openFilesBtn = document.querySelector('[data-testid="dsha-guide-open-files"]')
    const hasGuide = guide !== null && guide.getBoundingClientRect().height > 0
    const compassGone = shipped === null
    let openedFiles = false
    if (openFilesBtn instanceof HTMLElement) {
      openFilesBtn.click()
      openedFiles = Boolean(await waitUntil(() => !document.querySelector('[data-testid="dsha-right-guide"]'), 2500))
    }
    const collapseBtn = document.querySelector('button[aria-label="收起右侧边栏"], button[aria-label="Close right sidebar"]')
    if (collapseBtn instanceof HTMLElement) {
      collapseBtn.click()
      await waitUntil(() => !document.querySelector('button[aria-label="收起右侧边栏"], button[aria-label="Close right sidebar"]'), 2000)
      await waitFrames(2)
    }
    return { ok: hasGuide && compassGone && openedFiles, hasGuide, compassGone, openedFiles }
  })()`))
  record(rightGuide, {
    name: 'v55-right-guide-takeover',
    ok: expandedRight?.ok === true && guideStatus?.ok === true,
    expandedRight,
    guideStatus,
  })
  closeStep(rightGuide)

  const progressTabPresent = await browser.evaluate(`(() => [...document.querySelectorAll('[role="tab"]')].some(el => {
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' &&
      /进展与成果|Progress/.test((el.textContent || '').trim())
  }))()`) === true
  const progress = newStep('lobby · 进展与成果', { optional: !progressTabPresent })
  if (!progressTabPresent) {
    record(progress, {
      name: 'progress-tab-absent-on-empty-lobby',
      ok: true,
      note: 'no conversation view tab exists before the first turn',
    })
  } else {
    await clickAndWait(clickText('进展与成果', TAB, true), 'document.querySelector(\'[data-testid^="dsha-view-"]\') !== null')
    await check(progress, 'tab-opens-at-top', scrollAncestor('[data-testid^="dsha-view-"]'))
    await check(progress, 'dsha-classes-defined', classesProbe)
    await check(progress, 'no-truncated-session-id', truncationProbe)
    await checkNoHtmlCommentLeak(progress)
    await checkSurfacePhysics(progress)
    if (dirtySeed) {
      await check(progress, 'dirty-seed-matter-open-and-deliverable-visible', `(() => {
        const open = document.querySelector('[data-testid="dsha-board-open-${DIRTY_SEED_IDS.matterId}"]')
        const deliverable = document.querySelector('[data-testid="dsha-board-deliv-${DIRTY_SEED_IDS.matterId}-${DIRTY_SEED_IDS.deliverableDir}"]')
        return { ok: open !== null && deliverable !== null, open: open !== null, deliverable: deliverable !== null }
      })()`)
      // BUG-174: controlled pending-item input on the Progress Board must echo keystrokes across React re-renders.
      await check(progress, 'board-pending-input-echoes-keystrokes', `(async () => {
        ${PAGE_WAIT_HELPERS}
        const selector = '[data-testid="dsha-board-matter-${DIRTY_SEED_IDS.matterId}"] [data-testid^="dsha-board-pending-input-"]'
        const input = document.querySelector(selector)
        if (!(input instanceof HTMLInputElement)) return { ok: false, reason: 'pending input missing', selector }
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        if (typeof setter !== 'function') return { ok: false, reason: 'native value setter missing' }
        const want = ${JSON.stringify(DIRTY_SEED_IDS.pendingInputText)}
        input.focus()
        setter.call(input, want)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await waitFrames(3)
        return { ok: input.value === want, testId: input.getAttribute('data-testid'), want, actual: input.value }
      })()`)
    }
    if (dirtySeed) {
      const viewText = await browser.evaluate('document.querySelector(\'[data-testid^="dsha-view-"]\')?.innerText || \'\'')
      const textStr = typeof viewText === 'string' ? viewText : ''
      // BUG-152: cancelled commitments must stay hidden in Progress view.
      record(progress, {
        name: 'cancelled-commitment-hidden',
        ok: !textStr.includes('已作废的旧供应商比价'),
      })
    }
    await check(progress, 'retired-memory-companion-tab-absent', `(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')]
      return { ok: !tabs.some(el => (el.textContent || '').includes('TA 记得的')) }
    })()`)
    await shot(progress, 'lobby-progress')
  }
  closeStep(progress)

  const memoryPanel = newStep('左栏 · 记忆')
  await clickAndWait(
    clickExactTestId('dsha-footer-memory'),
    'document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\') !== null',
  )
  await waitForDom(`(() => {
    const user = document.querySelector('[data-testid="dsha-memhub-user"]')
    return Boolean(user) &&
      !document.querySelector('[data-testid="dsha-memhub-user-loading"]') &&
      !/正在读取记忆|Loading memory/.test(user.textContent || '')
  })()`, 10_000)
  await check(memoryPanel, 'dsha-classes-defined', classesProbe)
  await check(memoryPanel, 'no-truncated-session-id', truncationProbe)
  await checkNoHtmlCommentLeak(memoryPanel)
  await check(memoryPanel, 'last-card-not-occluded', occlusionProbe('[data-testid="dsha-memory-hub-panel"]'))
  await check(memoryPanel, 'composer-clearance', composerClearanceProbe('[data-testid="dsha-memory-hub-panel"]'))
  await checkSurfacePhysics(memoryPanel)
  if (dirtySeed && seeded !== undefined) {
    // BUG-171: confirmed proposal from AmbientDock appears cleanly in `关于你` (`它记得的`) without page reload.
    await waitForDom(
      `(document.querySelector('[data-testid="dsha-memhub-user"]')?.innerText || '').includes(${JSON.stringify(DIRTY_SEED_IDS.proposalBullet)})`,
      settleTimeoutMs,
    )
    const hubText = await browser.evaluate('document.querySelector(\'[data-testid="dsha-memhub-user"]\')?.innerText || \'\'')
    const str = typeof hubText === 'string' ? hubText : ''
    record(memoryPanel, {
      name: 'proposal-confirmed-reflected-in-memory-tab',
      ok: str.includes(DIRTY_SEED_IDS.proposalBullet),
      bullet: DIRTY_SEED_IDS.proposalBullet,
    })

    // BUG-169: untrusted conflict Accept in Memory Hub must open NRiskConfirm dialog and NOT silently write USER.md.
    const riskRes = asRecord(await browser.evaluate(`(async () => {
      ${PAGE_WAIT_HELPERS}
      const acceptBtn = document.querySelector('[data-testid="dsha-memhub-conflict-accept-${DIRTY_SEED_IDS.untrustedConflictId}"]')
      if (!(acceptBtn instanceof HTMLElement)) return { ok: false, reason: 'conflict accept button missing' }
      acceptBtn.click()
      const dialog = await waitUntil(() => document.querySelector('[role="dialog"]'), 2500)
      const dialogVisible = dialog !== null
      const cancelBtn = dialog ? [...dialog.querySelectorAll('button')].find(b => /取消|Cancel/i.test(b.textContent || '')) : undefined
      cancelBtn?.click()
      const closed = Boolean(await waitUntil(() => document.querySelector('[role="dialog"]') === null, 2500))
      return { ok: dialogVisible, dialogVisible, closed }
    })()`))
    const userAfterMemhubClick = readFileSync(seeded.userMdPath, 'utf8')
    record(memoryPanel, {
      name: 'untrusted-conflict-opens-risk-dialog',
      ok: riskRes?.ok === true && !userAfterMemhubClick.includes(DIRTY_SEED_IDS.untrustedProposedClaim),
      riskRes,
      userOverwritten: userAfterMemhubClick.includes(DIRTY_SEED_IDS.untrustedProposedClaim),
    })
  }
  await check(memoryPanel, 'v55-memory-meta-hidden-by-default', `(() => {
    const rows = [...document.querySelectorAll('[data-dsha-mem-prov]')]
    const leaked = rows.map(el => el.textContent || '').filter(t => /作用域 |适用范围：|置信 |复审 /.test(t))
    return { ok: rows.length > 0 && leaked.length === 0, checked: rows.length, leaked }
  })()`)
  await checkSurfacePhysics(memoryPanel, { includeFocusSweep: true })
  await shot(memoryPanel, 'panel-memory')
  closeStep(memoryPanel)

  const routines = newStep('左栏 · 例行事务')
  const routinesReadyExpr = 'document.querySelector(\'[data-testid="dsha-routines-panel"]\') !== null'
  const openedRoutines = await clickAndWait(clickText('例行事务', NAV, false), routinesReadyExpr)
  if (openedRoutines?.ok !== true) await clickAndWait(clickExactTestId('dsha-footer-routines'), routinesReadyExpr)
  await check(routines, 'dsha-classes-defined', classesProbe)
  await check(routines, 'no-truncated-session-id', truncationProbe)
  await checkNoHtmlCommentLeak(routines)
  await checkSurfacePhysics(routines)
  if (dirtySeed) {
    if (seeded !== undefined) {
      // BUG-151: overdue commitment restate moved to Routines closes inline editor, persists to disk, and Undo reverts disk.
      const restateRes = asRecord(await browser.evaluate(`(async () => {
        ${PAGE_WAIT_HELPERS}
        // The commitments section is loaded asynchronously; wait for its real row instead of
        // racing the initial render (which now shows a loading state, not a false empty).
        const btn = await waitUntil(
          () => document.querySelector('[data-testid="dsha-overdue-restate-${DIRTY_SEED_IDS.overdueCommitId}"]'),
          10_000,
        )
        if (!(btn instanceof HTMLElement)) return { ok: false, reason: 'restate button missing' }
        btn.click()
        const cardSelector = '[data-testid="dsha-overdue-${DIRTY_SEED_IDS.overdueCommitId}"]'
        const ta = await waitUntil(() => document.querySelector(cardSelector)?.querySelector('textarea') ?? null, 2500)
        if (!(ta instanceof HTMLTextAreaElement)) return { ok: false, reason: 'inline editor textarea did not open' }
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
        const nextText = ${JSON.stringify(DIRTY_SEED_IDS.overdueCommitRestated)}
        ta.focus()
        setter?.call(ta, nextText)
        ta.dispatchEvent(new Event('input', { bubbles: true }))
        await waitFrames(2)
        ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
        const closed = Boolean(await waitUntil(() => document.querySelector(cardSelector)?.querySelector('textarea') === null, 3500))
        return { ok: closed, stillOpen: !closed }
      })()`))
      await waitForCondition(
        () => readFileSync(seeded.commitmentsPath, 'utf8').includes(DIRTY_SEED_IDS.overdueCommitRestated),
        { timeoutMs: settleTimeoutMs, intervalMs: 50 },
      )
      const commitmentsAfterRestate = readFileSync(seeded.commitmentsPath, 'utf8')
      const restatedOnDisk = commitmentsAfterRestate.includes(DIRTY_SEED_IDS.overdueCommitRestated)
      const undoClick = asRecord(await browser.evaluate(`(async () => {
        ${PAGE_WAIT_HELPERS}
        const btn = await waitUntil(
          () => [...document.querySelectorAll('button')].find(el => /^(撤销|Undo)$/i.test((el.textContent || '').trim())) ?? null,
          2500,
        )
        if (!(btn instanceof HTMLElement)) return { found: false }
        btn.click()
        await waitFrames(2)
        return { found: true }
      })()`))
      await waitForCondition(
        () => {
          const text = readFileSync(seeded.commitmentsPath, 'utf8')
          return text.includes(DIRTY_SEED_IDS.overdueCommitOriginal) && !text.includes(DIRTY_SEED_IDS.overdueCommitRestated)
        },
        { timeoutMs: settleTimeoutMs, intervalMs: 50 },
      )
      const commitmentsAfterUndo = readFileSync(seeded.commitmentsPath, 'utf8')
      const undoRevertedOnDisk = undoClick?.found === true
        && commitmentsAfterUndo.includes(DIRTY_SEED_IDS.overdueCommitOriginal)
        && !commitmentsAfterUndo.includes(DIRTY_SEED_IDS.overdueCommitRestated)
      record(routines, {
        name: 'overdue-restate-and-undo-disk-roundtrip',
        ok: restateRes?.ok === true && restatedOnDisk && undoRevertedOnDisk,
        restateRes,
        restatedOnDisk,
        undoFound: undoClick?.found === true,
        undoRevertedOnDisk,
      })
    }
    const routineText = await browser.evaluate(visibleTextProbe)
    const str = typeof routineText === 'string' ? routineText : ''
    // BUG-153: chat-originated routine displays real session suffix `99887766`, never bare `session-`.
    record(routines, {
      name: 'routine-source-session-readable',
      ok: str.includes('周一晨会进展汇编') && str.includes('99887766'),
      hasTitle: str.includes('周一晨会进展汇编'),
      hasSuffix: str.includes('99887766'),
    })
  }
  await check(routines, 'v55-routines-purified', `(async () => {
    ${PAGE_WAIT_HELPERS}
    const cards = [...document.querySelectorAll('[data-testid^="dsha-routine-card-"]')]
    const cliTag = cards.find(c => /\\/routine\\s+/i.test(c.textContent || ''))
    const hasSchedulesSection = document.querySelector('[data-testid="dsha-routines-schedules-section"]') !== null
    let advCollapsed = false
    const addBtn = document.querySelector('[data-testid="dsha-routine-add"]')
    if (addBtn instanceof HTMLElement) {
      addBtn.click()
      const adv = await waitUntil(() => document.querySelector('[data-testid="dsha-routine-form-advanced"]'), 2000)
      advCollapsed = adv instanceof HTMLDetailsElement && adv.open === false
      const cancel = [...document.querySelectorAll('[data-testid="dsha-routine-form"] button')].find(b => /取消|Cancel/.test(b.textContent || ''))
      if (cancel instanceof HTMLElement) {
        cancel.click()
        await waitUntil(() => document.querySelector('[data-testid="dsha-routine-form"]') === null, 2000)
      }
    }
    return { ok: cards.length > 0 && cliTag === undefined && hasSchedulesSection && advCollapsed, cards: cards.length, hasSchedulesSection, advCollapsed }
  })()`)
  await shot(routines, 'panel-routines')
  closeStep(routines)

  const schedules = newStep('例行内跳转 · 自动化任务')
  await check(schedules, 'top-panellist-hidden', `(() => {
    const nav = document.querySelector('nav[class*="panelList"]')
    return { ok: nav === null || nav.getBoundingClientRect().width === 0, hidden: nav === null || nav.getBoundingClientRect().width === 0 }
  })()`)
  await clickAndWait(
    clickExactTestId('dsha-routines-open-schedules'),
    'document.querySelector(\'[data-testid="dsha-routines-panel"]\') === null',
  )
  await check(schedules, 'dsha-classes-defined', classesProbe)
  await shot(schedules, 'panel-schedules')
  closeStep(schedules)

  const cabinet = newStep('左栏 · 我的幕僚')
  const cabinetReadyExpr = 'document.querySelector(\'[data-testid="dsha-cabinet-panel"]\') !== null'
  await clickAndWait(clickText('我的幕僚', NAV, false), cabinetReadyExpr)
  await check(cabinet, 'dsha-classes-defined', classesProbe)
  await checkNoHtmlCommentLeak(cabinet)
  await checkSurfacePhysics(cabinet)
  if (dirtySeed) {
    await browser.evaluate(`(() => {
      const adv = document.querySelector('[data-testid="dsha-desk-advanced"]')
      if (adv) adv.setAttribute('open', '')
      return Boolean(adv)
    })()`)
    await clickAndWait(clickExactTestId('dsha-cab-tab-audit'))
    await check(cabinet, 'f03-audit-table-no-overflow', `(() => {
      const wrap = document.querySelector('[data-testid="dsha-audit-wrap"]')
      if (!wrap) return { ok: true, note: 'empty audit log' }
      return { ok: wrap.scrollWidth <= wrap.clientWidth + 2, scrollWidth: wrap.scrollWidth, clientWidth: wrap.clientWidth }
    })()`)
    await checkSurfacePhysics(cabinet)
    await clickAndWait(clickExactTestId('dsha-cab-tab-seats'))
  }
  await check(cabinet, 'v55-cabinet-orthogonal-and-form', `(async () => {
    ${PAGE_WAIT_HELPERS}
    const dupDelivTab = document.querySelector('[data-testid="dsha-cab-tab-deliverables"]')
    let formCollapsed = false
    let emptyRoleBlocked = false
    let dirAriaInvalidScoped = false
    const setVal = (el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const addBtn = document.querySelector('[data-testid="dsha-seat-add"]')
    if (addBtn instanceof HTMLElement) {
      addBtn.click()
      const adv = await waitUntil(() => document.querySelector('[data-testid="dsha-seat-form-advanced"]'), 2000)
      formCollapsed = adv instanceof HTMLDetailsElement && adv.open === false
      const nameIn = document.querySelector('[data-testid="dsha-seat-display-name"]')
      const submitBtn = document.querySelector('[data-testid="dsha-seat-submit"]')
      if (nameIn instanceof HTMLInputElement && submitBtn instanceof HTMLElement) {
        setVal(nameIn, '临时探针席位')
        submitBtn.click()
        const roleInvalid = await waitUntil(() => document.querySelector('[data-testid="dsha-seat-role-summary"]')?.getAttribute('aria-invalid') === 'true', 1500)
        emptyRoleBlocked = Boolean(roleInvalid && document.querySelector('[data-testid="dsha-seat-form"]') !== null)
        const roleIn = document.querySelector('[data-testid="dsha-seat-role-summary"]')
        if (roleIn instanceof HTMLInputElement) setVal(roleIn, '验证职责简介')
        if (adv instanceof HTMLDetailsElement) adv.open = true
        const dirIn = await waitUntil(() => document.querySelector('[data-testid="dsha-seat-dir-path"]'), 1500)
        if (dirIn instanceof HTMLInputElement) {
          setVal(dirIn, 'relative/bad/path')
          submitBtn.click()
          const dirBad = await waitUntil(() => dirIn.getAttribute('aria-invalid') === 'true', 1500)
          dirAriaInvalidScoped = Boolean(dirBad && nameIn.getAttribute('aria-invalid') !== 'true')
        }
      }
      const cancel = [...document.querySelectorAll('[data-testid="dsha-seat-form"] button')].find(b => /取消|Cancel/.test(b.textContent || ''))
      if (cancel instanceof HTMLElement) {
        cancel.click()
        await waitUntil(() => document.querySelector('[data-testid="dsha-seat-form"]') === null, 2000)
      }
    }
    return {
      ok: dupDelivTab === null && formCollapsed && emptyRoleBlocked && dirAriaInvalidScoped,
      dupDelivRemoved: dupDelivTab === null,
      formCollapsed,
      emptyRoleBlocked,
      dirAriaInvalidScoped,
    }
  })()`)
  await shot(cabinet, 'panel-cabinet')
  closeStep(cabinet)

  const settingsStep = newStep('设置 · 消费级双栏净化')
  const settingsCheck = asRecord(await browser.evaluate(`(async () => {
    ${PAGE_WAIT_HELPERS}
    const visible = ${VISIBLE}
    const buttons = [...document.querySelectorAll('button')].filter(visible)
    const directTrigger = buttons.find(b =>
      b.getAttribute('aria-haspopup') === 'dialog' &&
      /^(设置|Settings)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()))
    if (directTrigger instanceof HTMLElement) {
      directTrigger.click()
    } else {
      const accountLauncher = buttons.find(b => b.getAttribute('aria-haspopup') === 'menu' && (b.hasAttribute('data-signed-out') || b.closest('[data-slot="settings.launcher"]')))
      if (!(accountLauncher instanceof HTMLElement)) return { ok: false, reason: 'settings launcher button missing' }
      accountLauncher.click()
      const settingsItem = await waitUntil(() =>
        [...document.querySelectorAll('[role="menuitem"]')].filter(visible).find(m => {
          const label = (m.querySelector('span[class*="itemLabel"]')?.textContent || m.textContent || '').trim()
          return /^(设置|Settings)/i.test(label)
        }) ?? null, 2500)
      if (!(settingsItem instanceof HTMLElement)) {
        return {
          ok: false,
          reason: 'settings menuitem missing',
          items: [...document.querySelectorAll('[role="menuitem"]')].map(m => (m.textContent || '').trim()),
        }
      }
      settingsItem.click()
    }
    const dialog = await waitUntil(() => document.querySelector('[data-shortcut-modal="settings"][role="dialog"]'), 2500)
    if (!dialog) return { ok: false, reason: 'settings dialog did not open' }
    await waitUntil(() => [...dialog.querySelectorAll('nav button')].filter(visible).length > 0, 2000)
    await waitFrames(2)
    const actChildren = [...dialog.querySelectorAll('[data-slot="settings.action"] > *, [data-slot="settings.action"] button')].filter(visible)
    const openDocBtn = [...dialog.querySelectorAll('button')].filter(visible).find(b => /打开配置文件|Open configuration file/i.test((b.textContent || '').trim()))
    const actHidden = actChildren.length === 0 && openDocBtn === undefined
    const devSwitch = dialog.querySelector('[role="switch"][aria-label="显示代码工作视图"], [role="switch"][aria-label="Show coding view"]')
    const devHidden = devSwitch === null || !visible(devSwitch)
    const navLabels = [...dialog.querySelectorAll('nav button')].filter(visible).map(b => (b.textContent || '').trim())
    const devTabs = navLabels.filter(t => /内置插件|Agent 预设|快捷键|Shell|Web 搜索|Subagent|Plugins|Shortcuts|Web Search/i.test(t))
    let models = { auxPresent: false, auxVisible: null, providerVisible: false, reason: 'models tab missing' }
    const modelsTab = [...dialog.querySelectorAll('nav button')].filter(visible).find(b => /^(模型|Models)$/i.test((b.textContent || '').trim()))
    if (modelsTab instanceof HTMLElement) {
      modelsTab.click()
      const loaded = await waitUntil(() => /DeepSeek API|添加模型提供商|Add model provider/.test(dialog.innerText || ''), 4000)
      if (loaded) {
        const auxSections = [...dialog.querySelectorAll('section[aria-busy][aria-label]:not([data-plugin-models])')]
        const auxPresent = auxSections.length > 0
        const auxVisible = auxSections.some(visible)
        const providerVisible = [...dialog.querySelectorAll('button')].filter(visible).some(b => /添加模型提供商|Add model provider/i.test(b.textContent || ''))
          || /DeepSeek API/.test(dialog.innerText || '')
        models = { auxPresent, auxVisible, providerVisible }
      } else {
        models = { auxPresent: false, auxVisible: null, providerVisible: false, reason: 'models page did not load' }
      }
    }
    let remote = { sectionVisible: false, qrPresent: false, qrVisible: true, reason: 'remote tab missing' }
    const remoteTab = [...dialog.querySelectorAll('nav button')].filter(visible).find(b => /^(远程连接|Remote connection)$/i.test((b.textContent || '').trim()))
    if (remoteTab instanceof HTMLElement) {
      remoteTab.click()
      const remoteSection = await waitUntil(() =>
        [...dialog.querySelectorAll('section[aria-label]')].find(el =>
          /^(远程连接|Remote connection)$/i.test(el.getAttribute('aria-label') || '') && visible(el)) ?? null, 4000)
      if (remoteSection !== null) {
        const qrSections = [...dialog.querySelectorAll('section[aria-label="二维码登录"], section[aria-label="QR code login"]')]
        const qrPresent = qrSections.length > 0
        const qrVisible = !qrPresent || qrSections.some(visible)
        remote = { sectionVisible: true, qrPresent, qrVisible }
      } else {
        remote = { sectionVisible: false, qrPresent: false, qrVisible: true, reason: 'remote section did not render' }
      }
    }
    const closeBtn = [...dialog.querySelectorAll('button')].find(b => /^(关闭|Close)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()))
    if (closeBtn instanceof HTMLElement) closeBtn.click()
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await waitUntil(() => !document.querySelector('[data-shortcut-modal="settings"]'), 2000)
    return { ok: actHidden && devHidden && navLabels.length > 0 && devTabs.length === 0, actHidden, devHidden, navLabels, devTabs, models, remote }
  })()`)) ?? { ok: false }
  record(settingsStep, { name: 'v55-settings-two-pane-purified', ...settingsCheck })
  const modelsCheck = asRecord(settingsCheck.models) ?? {}
  record(settingsStep, {
    name: 'v55-settings-models-aux-hidden',
    ok: modelsCheck.auxPresent === true && modelsCheck.auxVisible === false && modelsCheck.providerVisible === true,
    ...modelsCheck,
  })
  const remoteCheck = asRecord(settingsCheck.remote) ?? {}
  record(settingsStep, {
    name: 'v55-settings-remote-section-visible',
    ok: remoteCheck.sectionVisible === true && remoteCheck.qrVisible !== false,
    ...remoteCheck,
  })
  closeStep(settingsStep)

  // The blank-specialist first screen is data-dependent: walk the seat buttons until one lands on a
  // seat with no history (opening a bound seat is harmless; it only switches the conversation).
  const seat = newStep('专席 · 直接对话首屏', { optional: true })
  const seatIds = await browser.evaluate('(() => [...document.querySelectorAll(\'[data-testid^="dsha-seat-open-"]\')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).map(el => el.getAttribute(\'data-testid\')))()')
  for (const testId of Array.isArray(seatIds) ? seatIds.slice(0, 4) : []) {
    const opened = await clickAndWait(clickTestIdPrefix(String(testId)))
    if (opened?.ok !== true) continue
    // BUG-1087: switching sessions before the seat surface is actually loaded retires the native
    // Sidebar Session reference while its `ready` is still pending → console.error. Wait for the
    // specialist surface + hero before checking or switching again.
    await waitForDom('document.documentElement.dataset.dshaSurface === "specialist"', 10_000)
    await waitForDom('document.querySelector(\'[data-testid="dsha-hero-seat"], [data-testid="dsha-specialist-onboarding"]\') !== null', 10_000)
    await waitForFrames(2)
    if (await browser.evaluate('document.querySelector(\'[data-testid="dsha-specialist-onboarding"]\') !== null') === true) break
    await clickAndWait(clickText('我的幕僚', NAV, false))
    await waitForDom('document.querySelector(\'[data-testid="dsha-cabinet-panel"]\') !== null', 5_000)
  }
  if (await browser.evaluate('document.querySelector(\'[data-testid^="dsha-hero-seat"], [data-testid="dsha-hero-wrap"]\') !== null') === true) {
    await check(seat, 'hero-grid-single-row', heroProbe)
    await check(seat, 'dsha-classes-defined', classesProbe)
    await check(seat, 'v55-hero-workspace-chip-hidden', `(() => {
      const chipBtn = document.querySelector('[class*="heroWorkspaceRow"]:has([data-dsha-hero-wrap]) > button')
      const chipHidden = chipBtn === null || chipBtn.getBoundingClientRect().width === 0
      const comp = document.querySelector('[data-composer-input][contenteditable="true"]')
      const compReady = comp !== null && comp.getBoundingClientRect().width > 0
      return { ok: chipHidden && compReady, chipHidden, compReady }
    })()`)
    await check(seat, 'f12-f13-specialist-hero-and-effort-clean', `(() => {
      const heroSeat = document.querySelector('[data-testid^="dsha-hero-seat"]')
      const heroWrap = document.querySelector('[data-testid="dsha-hero-wrap"]')
      const heroNoClip = !heroSeat || !heroWrap || heroSeat.getBoundingClientRect().right <= heroWrap.getBoundingClientRect().right + 2
      const effortSpan = document.querySelector('[data-composer-card] button[aria-haspopup="menu"][aria-busy] > span + span')
      const effortHidden = !effortSpan || getComputedStyle(effortSpan).display === 'none' || effortSpan.getBoundingClientRect().width === 0
      return { ok: heroNoClip && effortHidden, heroNoClip, effortHidden }
    })()`)
    await shot(seat, 'seat-blank')
  }
  closeStep(seat)

  // Matter view: reachable when the home has at least one active matter.
  // BUG-1087: a click that returns without the primary lobby actually rendered used to leak the
  // specialist surface into the reader/geometry steps. Wait for the surface, fall back once, then
  // fail loud instead of cascading.
  const waitPrimaryLobby = (): Promise<boolean> => waitForDom('document.documentElement.dataset.dshaSurface === "lobby"', 10_000)
  const backPrimary = await clickAndWait(clickExactTestId('dsha-home-anchor'))
  let backPrimaryOk = await waitPrimaryLobby()
  if (!backPrimaryOk) {
    await clickAndWait(clickText(typeof primaryNavName === 'string' && primaryNavName !== '' ? primaryNavName : '私人主理人', NAV, false))
    backPrimaryOk = await waitPrimaryLobby()
  }
  if (!backPrimaryOk) {
    await clickAndWait(clickText('私人主理人', NAV, false))
    backPrimaryOk = await waitPrimaryLobby()
  }
  if (!backPrimaryOk) {
    throw new Error(`walk: could not return to the primary lobby after the seat loop (backPrimary=${JSON.stringify(backPrimary ?? null)})`)
  }
  const hasBoardMatter = await browser.evaluate('document.querySelector(\'[data-testid^="dsha-board-open-"]\') !== null') === true
  // Dirty-seed verifies the board & deliverable on the active Lobby session above; the dedicated
  // matter canvas is not reached in that mode. Keep the skip explicit instead of a zero-check pass.
  const matter = newStep('专事 · 进展与成果与交接轨', { optional: dirtySeed || !hasBoardMatter })
  await clickAndWait(clickText('进展与成果', TAB, true))
  const openedMatter = dirtySeed
    ? { ok: false, note: 'dirty-seed verifies board & deliverable directly on active Lobby session' }
    : await clickAndWait(clickTestIdPrefix('dsha-board-open-'))
  if (openedMatter?.ok === true) {
    await clickAndWait(clickText('进展与成果', TAB, true))
    await check(matter, 'tab-opens-at-top', scrollAncestor('[data-testid^="dsha-view-"]'))
    await check(matter, 'no-raw-markdown-in-rail', `(() => {
      const text = document.body.innerText || ''
      const raw = [/\\|\\s*---\\s*\\|/.test(text), /\\]\\(deliverabl/.test(text)]
      return { ok: !raw.some(Boolean), samples: text.split('\\n').filter(l => /\\|\\s*---\\s*\\||\\]\\(deliverabl/.test(l)).slice(0, 3) }
    })()`)
    await check(matter, 'last-card-not-occluded', occlusionProbe('[data-testid^="dsha-view-"]'))
    await check(matter, 'composer-clearance', composerClearanceProbe('[data-testid^="dsha-view-"]'))
    await checkNoHtmlCommentLeak(matter)
    await shot(matter, 'matter-progress')
  } else if (!dirtySeed && hasBoardMatter) {
    record(matter, { name: 'matter-board-open', ok: false, openedMatter })
  }
  closeStep(matter)

  const hasVisibleDeliverable = dirtySeed
    || await browser.evaluate('document.querySelector(\'[data-testid^="dsha-view-deliv-"], [data-testid^="dsha-board-deliv-"]\') !== null') === true
  const reader = newStep('右栏 · 溯源阅读器', { optional: !hasVisibleDeliverable })
  let openedReader = dirtySeed
    ? await clickAndWait(clickExactTestId(`dsha-board-deliv-${DIRTY_SEED_IDS.matterId}-${DIRTY_SEED_IDS.deliverableDir}`))
    : await clickAndWait(clickTestIdPrefix('dsha-view-deliv-'))
  if (!dirtySeed && openedReader?.ok !== true) {
    openedReader = await clickAndWait(clickTestIdPrefix('dsha-board-deliv-'))
  }
  if (dirtySeed && openedReader?.ok !== true) {
    openedReader = await clickAndWait(clickTestIdPrefix('dsha-view-deliv-'))
  }
  if (openedReader?.ok === true) {
    // Poll until async deliverable fetch + SourceLinkedReader mount and right-pane slide-in finish.
    await waitForDom(
      dirtySeed
        ? '(document.querySelector(\'[data-dsha-reader]\')?.innerText || \'\').includes(\'0 < margin\')'
        : 'document.querySelector(\'[data-dsha-reader]\') !== null',
      5_000,
    )
    await waitForLayoutStable('[data-dsha-reader]')
    await check(reader, 'dsha-classes-defined', classesProbe)
    await checkNoHtmlCommentLeak(reader)
    await checkSurfacePhysics(reader, { includeFocusSweep: true })
    await check(reader, 'deliverable-titles-not-clipped', `(() => {
      const grid = document.querySelector('[data-dsha-file-grid]')
      if (grid === null) return { ok: true, note: 'no deliverable grid on this screen' }
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length
      const clipped = [...grid.querySelectorAll('[data-dsha-file-name]')]
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => (el.textContent || '').slice(0, 40))
      return { ok: clipped.length === 0 && cols >= 1, cols, width: Math.round(grid.getBoundingClientRect().width), clipped: clipped.slice(0, 4) }
    })()`)
    if (dirtySeed) {
      const readerText = await browser.evaluate('document.querySelector(\'[data-dsha-reader]\')?.innerText || \'\'')
      const fidelity = evaluateReaderFidelity(typeof readerText === 'string' ? readerText : '')
      record(reader, { name: 'reader-markdown-fidelity', ...fidelity })
    }
    await shot(reader, 'right-reader')
  } else if (hasVisibleDeliverable) {
    record(reader, { name: 'seeded-deliverable-opened-in-reader', ok: false, openedReader })
  }
  closeStep(reader)

  if (geometryViewports.length > 0) {
    // Multi-viewport deterministic geometric invariants (BUG-210/213/221/230) in one browser session.
    // Keep the right-sidebar reader open across 1440x900 / 1280x800 / 1024x768; collapse the left
    // sidebar into the narrow rail on short desktop viewports (width >= 768 && height <= 600, e.g.
    // 1024x560). Below DSH 0.2.2's `SIDEBAR_DRAWER_BREAKPOINT` (768px, e.g. 720x450), the host
    // intentionally hides the rail and uses an overlay drawer.
    for (const vp of geometryViewports) {
      const wantNarrowRail = vp.height <= 600 && vp.width >= 768
      const geoStep = newStep(`视口几何 · ${vp.label}${wantNarrowRail ? ' (窄轨)' : vp.width < 768 ? ' (抽屉)' : ''}`)
      await browser.setViewport(vp.width, vp.height)
      await waitForDom(`window.innerWidth === ${vp.width} && window.innerHeight === ${vp.height}`, 3_000)
      await waitForFrames(3)

      if (wantNarrowRail) {
        const isCollapsed = await browser.evaluate('Boolean(document.querySelector(\'[data-testid="dsha-action-board-rail"]\'))')
        if (isCollapsed !== true) {
          await browser.evaluate(`(() => {
            const btn = document.querySelector('button[aria-label="收起侧边栏"], button[aria-label="Collapse sidebar"]')
            if (btn instanceof HTMLElement) { btn.click(); return true }
            return false
          })()`)
          await waitForDom('document.querySelector(\'[data-testid="dsha-action-board-rail"]\') !== null', 2_500)
          await waitForFrames(3)
        }
      } else {
        const isCollapsed = await browser.evaluate('Boolean(document.querySelector(\'[data-testid="dsha-action-board-rail"]\'))')
        if (isCollapsed === true) {
          await browser.evaluate(`(() => {
            const btn = document.querySelector('button[aria-label="打开侧边栏"], button[aria-label="Open sidebar"]')
            if (btn instanceof HTMLElement) { btn.click(); return true }
            return false
          })()`)
          await waitForDom('document.querySelector(\'[data-testid="dsha-action-board-rail"]\') === null', 2_500)
          await waitForFrames(3)
        }
      }

      const audited = await auditCurrentPage(browser, {
        allowCjk: true,
        requireNarrowRail: wantNarrowRail,
        checkTextPurity: false,
      })
      const evaluated = audited.geometry
      record(geoStep, {
        name: `geometry-invariants-${vp.label}`,
        ok: evaluated.ok,
        viewport: evaluated.viewport,
        violations: evaluated.violations,
        counts: {
          titles: evaluated.checks.headerTitle.checked,
          controls: evaluated.checks.headerOverlap.checked,
          badges: evaluated.checks.badgeOcclusion.checked,
          railItems: evaluated.checks.narrowRail.checked,
          railActive: evaluated.checks.narrowRail.active,
        },
      })
      await shot(geoStep, `viewport-${vp.label}`)
      closeStep(geoStep)
    }

    // Mobile 390x844 drawer + quick-remember input crushing check (BUG-476)
    const mobileVp = parseViewportSize(MOBILE_VIEWPORT_SPEC)
    const mobileStep = newStep(`视口几何 · ${mobileVp.label} (移动端记忆面板)`)
    await browser.setViewport(1280, 800)
    await waitForDom('window.innerWidth === 1280 && window.innerHeight === 800', 3_000)
    // Collapse the right-sidebar reader opened for desktop geometry steps so it cannot overlay 390x844.
    const closedRight = await browser.evaluate(`(() => {
      const btn = document.querySelector('button[aria-label="收起右侧边栏"], button[aria-label="Close right sidebar"]')
      if (btn instanceof HTMLElement) { btn.click(); return true }
      return false
    })()`)
    if (closedRight === true) {
      await waitForDom('document.querySelector(\'[data-dsha-reader]\') === null', 3_000)
      await waitForFrames(2)
    }
    await waitForDom(
      '(() => { const el = document.querySelector(\'[data-testid="dsha-footer-memory"]\'); return el !== null && el.getBoundingClientRect().width > 0 })()',
      3_000,
    )
    await clickAndWait(
      clickExactTestId('dsha-footer-memory'),
      'document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\') !== null',
    )
    await browser.setViewport(mobileVp.width, mobileVp.height)
    await waitForDom(`window.innerWidth === ${mobileVp.width} && window.innerHeight === ${mobileVp.height}`, 3_000)
    await waitForDom(
      '(() => [...document.querySelectorAll(\'[data-testid="dsha-memory-hub-panel"] input\')].some(el => el.getBoundingClientRect().width > 0))()',
      3_000,
    )
    await waitForLayoutStable('[data-testid="dsha-memory-hub-panel"]')
    const mobileAudit = await auditCurrentPage(browser, { allowCjk: true, includeFocusSweep: true })
    const mobileInputsChecked = mobileAudit.geometry.checks.mobileInputCrushing.checked
    record(mobileStep, {
      name: `geometry-invariants-${mobileVp.label}`,
      ok: mobileAudit.ok && mobileInputsChecked >= 1,
      viewport: mobileAudit.viewport,
      violations: mobileAudit.violations,
      mobileInputsChecked,
      focusSweepChecked: mobileAudit.focusSweep?.checked ?? 0,
    })
    await shot(mobileStep, `viewport-${mobileVp.label}`)
    // F-07 / F-08 ratchets: 390x844 Routines & Cabinet must pass horizontal overflow & dangling ARIA checks
    await clickAndWait(
      clickExactTestId('dsha-footer-routines'),
      'document.querySelector(\'[data-testid="dsha-routines-panel"]\') !== null',
    )
    await waitForLayoutStable('[data-testid="dsha-routines-panel"]')
    const mobileRoutinesAudit = await auditCurrentPage(browser, { allowCjk: true })
    record(mobileStep, {
      name: `geometry-invariants-${mobileVp.label}-routines`,
      ok: mobileRoutinesAudit.ok,
      violations: mobileRoutinesAudit.violations,
    })
    await clickAndWait(
      clickExactTestId('dsha-footer-team'),
      'document.querySelector(\'[data-testid="dsha-cabinet-panel"]\') !== null',
    )
    await waitForLayoutStable('[data-testid="dsha-cabinet-panel"]')
    const mobileCabinetAudit = await auditCurrentPage(browser, { allowCjk: true })
    record(mobileStep, {
      name: `geometry-invariants-${mobileVp.label}-cabinet`,
      ok: mobileCabinetAudit.ok,
      violations: mobileCabinetAudit.violations,
    })
    closeStep(mobileStep)
  }

  if (dirtySeed) {
    // Restore desktop viewport cleanly, switch to Lobby, and audit cross-panel counts + dark mode
    await browser.setViewport(1280, 800)
    await waitForDom('window.innerWidth === 1280 && window.innerHeight === 800', 3_000)
    await waitForDom(
      '(() => { const el = document.querySelector(\'[data-testid="dsha-home-anchor"]\'); return el !== null && el.getBoundingClientRect().width > 0 })()',
      3_000,
    )
    await clickAndWait(
      clickExactTestId('dsha-home-anchor'),
      'document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\') === null',
    )
    await waitForFrames(3)

    const crossStep = newStep('跨面板一致 · 角标对账与深色主题')
    const crossDataRec = asRecord(await browser.evaluate(`(async () => {
      const state = await fetch('api/cabinet.state').then(r => r.json())
      const activeMatters = (state.matters || []).filter(m => m.status !== 'archived').length
      const boardMatterCount = [...document.querySelectorAll('[data-testid^="dsha-board-item-"]')]
        .filter(el => el.closest('[data-dsha-board-arch-list]') === null).length
      const pendingProposals = (state.memoryProposals || []).filter(p => p.status === 'pending' && (p.attention ?? 'decision') === 'decision').length
      const openConflicts = (state.conflicts || []).filter(c => c.status === 'pending').length
      const pendingGrowthProposals = (state.growthProposals || []).filter(g => g.status === 'pending' && (g.attention ?? 'decision') === 'decision').length
      const badgeEl = document.querySelector('[data-testid="dsha-nav-memory-badge"]')
      const badgeRaw = badgeEl ? (badgeEl.textContent || '').trim() : ''
      const memoryBadgeCount = badgeRaw === '' ? 0 : (/^\\d+$/.test(badgeRaw) ? Number(badgeRaw) : null)
      const deadEndErrors = [...document.querySelectorAll('[data-dsha-err], [data-testid*="error"]')]
        .filter(el => el.getBoundingClientRect().height > 0)
        .map(el => (el.textContent || '').trim().slice(0, 80))
        .filter(Boolean)
      return { activeMatters, boardMatterCount, pendingProposals, openConflicts, pendingGrowthProposals, memoryBadgeCount, deadEndErrors }
    })()`))
    const consistency = crossDataRec !== undefined
      && typeof crossDataRec.activeMatters === 'number'
      && typeof crossDataRec.boardMatterCount === 'number'
      && typeof crossDataRec.pendingProposals === 'number'
      && typeof crossDataRec.openConflicts === 'number'
      ? evaluateCrossPanelConsistency({
        activeMatters: crossDataRec.activeMatters,
        boardMatterCount: crossDataRec.boardMatterCount,
        pendingProposals: crossDataRec.pendingProposals,
        openConflicts: crossDataRec.openConflicts,
        pendingGrowthProposals: typeof crossDataRec.pendingGrowthProposals === 'number' ? crossDataRec.pendingGrowthProposals : 0,
        memoryBadgeCount: typeof crossDataRec.memoryBadgeCount === 'number' ? crossDataRec.memoryBadgeCount : null,
        deadEndErrors: Array.isArray(crossDataRec.deadEndErrors)
          ? crossDataRec.deadEndErrors.filter((s): s is string => typeof s === 'string')
          : [],
      })
      : { ok: false, problems: [`failed to evaluate cross-panel counts: ${JSON.stringify(crossDataRec)}`] }
    record(crossStep, { name: 'cross-panel-badge-and-board-sync', ...consistency })

    await browser.setColorScheme('dark')
    await waitForDom('window.matchMedia("(prefers-color-scheme: dark)").matches', 3_000)
    await waitForFrames(3)
    await check(crossStep, 'dark-scheme-dsha-classes-defined', classesProbe)
    await checkDockPillOpacity(crossStep, { requireWarnPill: false })
    await checkSurfacePhysics(crossStep)
    await shot(crossStep, 'dark-lobby')
    closeStep(crossStep)

    // Switch live UI language to English via Settings -> General -> Language while keeping dark scheme
    const enStep = newStep('英文与暗色叠加 · Cabinet Chrome 零中文与物理一致')
    const switchedToEn = asRecord(await browser.evaluate(`(async () => {
      ${PAGE_WAIT_HELPERS}
      const visible = ${VISIBLE}
      const buttons = [...document.querySelectorAll('button')].filter(visible)
      const directTrigger = buttons.find(b =>
        b.getAttribute('aria-haspopup') === 'dialog' &&
        /^(设置|Settings)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()))
      if (directTrigger instanceof HTMLElement) {
        directTrigger.click()
      } else {
        const accountLauncher = buttons.find(b => b.getAttribute('aria-haspopup') === 'menu' && (b.hasAttribute('data-signed-out') || b.closest('[data-slot="settings.launcher"]')))
        if (!(accountLauncher instanceof HTMLElement)) return { ok: false, reason: 'settings launcher missing' }
        accountLauncher.click()
        const settingsItem = await waitUntil(() =>
          [...document.querySelectorAll('[role="menuitem"]')].filter(visible).find(m =>
            /^(设置|Settings)/i.test((m.querySelector('span[class*="itemLabel"]')?.textContent || m.textContent || '').trim()),
          ) ?? null, 2500)
        if (!(settingsItem instanceof HTMLElement)) return { ok: false, reason: 'settings menuitem missing' }
        settingsItem.click()
      }
      const dialog = await waitUntil(() => document.querySelector('[data-shortcut-modal="settings"][role="dialog"]'), 2500)
      if (!dialog) return { ok: false, reason: 'settings dialog did not open' }
      const langTrigger = await waitUntil(() =>
        [...dialog.querySelectorAll('button[aria-haspopup="menu"]')]
          .find(b => /简体中文|中文|Chinese/i.test((b.textContent || '').trim())) ?? null, 2500)
      if (!(langTrigger instanceof HTMLElement)) return { ok: false, reason: 'language selector button missing' }
      langTrigger.click()
      const enItem = await waitUntil(() =>
        [...document.querySelectorAll('[role="menuitem"]')]
          .find(m => /^English$/i.test((m.textContent || '').trim())) ?? null, 2500)
      if (!(enItem instanceof HTMLElement)) return { ok: false, reason: 'English menuitem missing' }
      enItem.click()
      await waitUntil(() => document.documentElement.lang === 'en', 3000)
      const closeBtn = [...dialog.querySelectorAll('button')].find(b => /^(关闭|Close)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()))
      if (closeBtn instanceof HTMLElement) closeBtn.click()
      else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await waitUntil(() => !document.querySelector('[data-shortcut-modal="settings"]'), 2000)
      return { ok: document.documentElement.lang === 'en', htmlLang: document.documentElement.lang }
    })()`))

    const chromeSelectors = [
      '[data-testid^="dsha-footer-"]',
      '[data-testid="dsha-input-depth-toggle"]',
      '[data-testid="dsha-input-delegate-select"]',
      '[data-testid="dsha-board-arch-toggle"]',
      '[data-dsha-board-sec]',
      '[data-dsha-board-ghd]',
      '[data-testid^="dsha-cab-tab-"]',
      '[data-testid^="dsha-memhub-tab-"]',
      '[data-testid^="dsha-reader-tab-"]',
      '[data-dsha-filter-tab]',
    ]
    const readChromeText = (b: CdpBrowserHandle): Promise<unknown> => b.evaluate(`(() => {
      const sels = ${JSON.stringify(chromeSelectors)}
      return sels.flatMap(s => [...document.querySelectorAll(s)])
        .filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0)
        .map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' | ')
    })()`)

    await clickAndWait(
      clickExactTestId('dsha-home-anchor'),
      'document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\') === null',
    )
    const lobbyChromeRaw = await readChromeText(browser)
    const lobbyChrome = typeof lobbyChromeRaw === 'string' ? lobbyChromeRaw : ''
    const lobbyAudit = await auditCurrentPage(browser, { allowCjk: false, checkTextPurity: false })
    await clickAndWait(
      clickExactTestId('dsha-footer-memory'),
      'document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\') !== null',
    )
    const memChromeRaw = await readChromeText(browser)
    const memChrome = typeof memChromeRaw === 'string' ? memChromeRaw : ''
    const memAudit = await auditCurrentPage(browser, { allowCjk: false, checkTextPurity: false })
    await clickAndWait(
      clickExactTestId('dsha-footer-team'),
      'document.querySelector(\'[data-testid="dsha-cabinet-panel"]\') !== null',
    )
    const teamChromeRaw = await readChromeText(browser)
    const teamChrome = typeof teamChromeRaw === 'string' ? teamChromeRaw : ''

    const combinedChrome = [lobbyChrome, memChrome, teamChrome].filter(Boolean).join(' | ')
    const cjkSamples = combinedChrome.split(' | ').filter(s => /[\u4e00-\u9fff]/.test(s)).slice(0, 6)
    const purity = evaluateLocaleTextPurity(combinedChrome, { allowCjk: false })
    const enLabelsRe = /Memory|Remembered|Playbooks|Routines|Advisors|Rules|Team|Quick|Deep|Matters|Working|Archived/i
    const hasEnglishChrome = enLabelsRe.test(combinedChrome)
    // F-26 ratchet: catch EN grammar/duplication/double-punctuation regressions
    const enCopyBad = /\b1 conflicts\b|Manual run \(Manual run\)|\. · |。 · /u.test(combinedChrome)
    record(enStep, {
      name: 'en-us-dark-chrome-zero-cjk',
      ok: switchedToEn?.ok === true
        && combinedChrome.length > 0
        && hasEnglishChrome
        && purity.ok
        && !enCopyBad
        && lobbyAudit.ok
        && memAudit.ok,
      switchedToEn,
      hasEnglishChrome,
      enCopyBad,
      combinedChrome: combinedChrome.slice(0, 240),
      cjkSamples,
      purity,
      lobbyViolations: lobbyAudit.violations,
      memViolations: memAudit.violations,
    })
    closeStep(enStep)
  }
} catch (error) {
  fatal = error instanceof Error ? (error.stack ?? error.message) : String(error)
} finally {
  if (browser !== undefined) await browser.settle()
  if (teardownService !== undefined) teardownService()
  for (const problem of walkStepCoverageProblems(steps)) failures.push(problem)
  const walkPassed = fatal === undefined && failures.length === 0
  if (probeHome !== undefined && !keepTmp && walkPassed) {
    try { rmSync(probeHome, { recursive: true, force: true, maxRetries: 3 }) } catch { /* best-effort cleanup */ }
  } else if (probeHome !== undefined) {
    console.error(`probeHome retained for inspection: ${probeHome}`)
  }
}

const report = {
  probe: 'webui-ux-walk',
  mode: dirtySeed ? 'dirty-seed' : 'url',
  lang: walkLang,
  scheme: walkScheme,
  url,
  windowSize: size,
  finishedAt: new Date().toISOString(),
  ok: fatal === undefined && failures.length === 0,
  failures,
  ...(fatal === undefined ? {} : { fatal }),
  warnings: steps.flatMap(s => s.warnings.map(line => `${s.title}: ${line}`)),
  steps: steps.map(s => ({
    title: s.title,
    optional: s.optional,
    checks: s.checks,
    screenshots: s.screenshots,
    pageErrors: s.pageErrors,
    warnings: s.warnings,
  })),
  outDir,
}
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 1))

if (printJson) {
  console.log(JSON.stringify(report, null, 1))
} else {
  for (const step of report.steps) {
    const bad = step.checks.filter(c => !c.ok).length
    console.log(`${bad === 0 ? 'ok  ' : 'FAIL'} ${step.title}${step.optional ? ' (optional)' : ''}`)
    for (const c of step.checks) console.log(`       ${c.ok ? '·' : '✗'} ${c.name}: ${JSON.stringify(c.detail).slice(0, 220)}`)
    for (const e of step.pageErrors) console.log(`       ✗ ${e.slice(0, 220)}`)
    for (const e of step.warnings) console.log(`       ! (native announcement) ${e.slice(0, 200)}`)
  }
  console.log(`report: ${join(outDir, 'report.json')}`)
  if (fatal !== undefined) console.error(`fatal: ${fatal}`)
  console.log(report.ok ? 'walk: green' : `walk: ${String(failures.length)} failure(s)`)
}
process.exit(report.ok ? 0 : 1)
