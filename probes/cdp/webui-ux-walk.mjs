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
 *   - the last card in a scrolled-out view is hit-testable (nothing floats on top of it);
 *   - no console error, uncaught exception or failed request appears while the step runs.
 *
 * Usage:
 *   node probes/cdp/webui-ux-walk.mjs 'http://127.0.0.1:<port>/?token=<token>' \
 *     [--out <dir>] [--size <WxH>] [--settle <ms>] [--json]
 *
 * The URL comes from `pnpm start`'s `URL:` handover line. Outputs land in
 * `<repo>/runtime/tmp/ux-walk/run-<unique>/` (screenshots + report.json) unless `--out` says
 * otherwise. Read-only: the probe never writes to the cabinet home, only clicks and captures.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launchCdpBrowser } from './cdp-driver.mjs'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'

const argv = process.argv.slice(2)
if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
  console.error("usage: node probes/cdp/webui-ux-walk.mjs '<url>' [--out <dir>] [--size <WxH>] [--settle <ms>] [--json]")
  process.exit(2)
}
const url = argv[0]
const flag = name => { const i = argv.indexOf(`--${name}`); return i === -1 ? undefined : argv[i + 1] }
const outDir = flag('out') ?? mkTmpDir('ux-walk', 'run-')
const size = flag('size') ?? '1600x1000'
const settleMs = Number(flag('settle') ?? '1200')
const printJson = argv.includes('--json')
mkdirSync(outDir, { recursive: true })

const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms) })

/** Screens the walk must reach for the product to be navigable at all. */
const steps = []
const failures = []
let shotIndex = 0

function record(step, check, detail) {
  step.checks.push({ name: check.name, ok: check.ok === true, detail: check })
  if (check.ok !== true) {
    failures.push(`${step.title}: ${check.name} — ${JSON.stringify(check).slice(0, 400)}`)
  }
}

/* ---------- page-side probes (self-contained expressions) ---------- */

const VISIBLE = `(el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' })`

const scrollAncestor = selector => `(() => {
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

const occlusionProbe = selector => `(() => {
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
  const cards = [...root.querySelectorAll('.dsha-cab-card, .dsha-section, .dsha-view-item, .dsha-file-card')].filter(visible)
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

const composerClearanceProbe = selector => `(() => {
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
  const input = document.querySelector('[contenteditable="true"], textarea, [role="textbox"]')
  if (input === null) return { ok: true, note: 'no composer input on this screen' }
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
  const starters = [...grid.querySelectorAll('.dsha-hero-starter')]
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

const clickText = (text, selector, exact) => `(() => {
  const visible = ${VISIBLE}
  const norm = el => (el.textContent ?? '').replace(/\\s+/g, ' ').trim()
  const all = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(visible)
  const hit = all.find(el => ${exact === false ? `norm(el).includes(${JSON.stringify(text)})` : `norm(el) === ${JSON.stringify(text)}`})
  if (hit === undefined) return { ok: false, candidates: all.map(norm).slice(0, 12) }
  hit.click()
  return { ok: true, clicked: norm(hit).slice(0, 60) }
})()`

const clickTestIdPrefix = prefix => `(() => {
  const visible = ${VISIBLE}
  const el = [...document.querySelectorAll('[data-testid^=' + ${JSON.stringify(JSON.stringify(prefix))} + ']')].find(visible)
  if (el === undefined) return { ok: false }
  el.click()
  return { ok: true, testId: el.getAttribute('data-testid') }
})()`

const NAV = '[class*="panelRow"]'
const TAB = '[role="tab"], button'

async function newStep(title, { optional = false } = {}) {
  const step = { title, optional, checks: [], screenshots: [], pageErrors: [] }
  const before = { problems: browser.consoleProblems.length, exceptions: browser.exceptions.length, failed: browser.failedRequests.length }
  step.__before = before
  steps.push(step)
  return step
}

async function shot(step, slug) {
  shotIndex += 1
  const name = `${String(shotIndex).padStart(2, '0')}-${slug}.png`
  const png = await browser.captureScreenshot()
  writeFileSync(join(outDir, name), png)
  step.screenshots.push(name)
  return name
}

async function check(step, name, expression) {
  const value = await browser.evaluate(expression)
  const result = value !== null && typeof value === 'object' ? value : { ok: false, value }
  record(step, { name, ...result }, result)
}

async function clickAndWait(target) {
  const res = await browser.evaluate(target)
  if (res === null || typeof res !== 'object' || res.ok !== true) return res
  await sleep(settleMs)
  return res
}

/**
 * Native announcements that outlive their turn (a change summary captured before a Host restart)
 * answer 404 by design; the review tab is simply unavailable. They stay visible as warnings so a
 * real failure cannot hide among them.
 */
const isKnownNativeAnnouncement = line => /^http 404: .*\/api\/changes\.summary\?/.test(line)

function closeStep(step) {
  const after = {
    problems: browser.consoleProblems.slice(step.__before.problems),
    exceptions: browser.exceptions.slice(step.__before.exceptions),
    failed: browser.failedRequests.slice(step.__before.failed),
  }
  const errors = [...after.problems, ...after.exceptions, ...after.failed]
  step.pageErrors = errors.filter(line => !isKnownNativeAnnouncement(line))
  step.warnings = errors.filter(line => isKnownNativeAnnouncement(line))
  delete step.__before
  if (step.pageErrors.length > 0 && step.optional !== true) {
    record(step, { ok: false, name: 'no-console-or-network-errors', detail: step.pageErrors.slice(0, 5) })
  }
}

/* ---------- the walk ---------- */

const browser = await launchCdpBrowser({ url, windowSize: size.replace('x', ',') })
let fatal = undefined
try {
  // Boot: the app is interactive when the sidebar nav rows exist.
  for (let i = 0; i < 60; i += 1) {
    const rows = await browser.evaluate(`document.querySelectorAll('[class*="panelRow"]').length`)
    if (rows > 0) break
    await sleep(500)
  }
  await sleep(settleMs)

  const lobby = await newStep('lobby · 首屏与工作区')
  await check(lobby, 'dsha-classes-defined', classesProbe)
  await check(lobby, 'session-id-not-truncated', truncationProbe)
  // BUG-128: the rail entry and the pinned session row are the same thread — one name.
  await check(lobby, 'nav-entry-names-primary', `(async () => {
    const state = await fetch('/api/cabinet.state').then(r => r.json())
    const primary = (state.manifest?.seats ?? []).find(seat => seat.primary === true)
    const nav = [...document.querySelectorAll('[class*="panelRow"]')].map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
    if (primary === undefined) return { ok: true, note: 'no primary seat declared' }
    return { ok: nav.some(label => label.includes(primary.displayName)), nav, primary: primary.displayName }
  })()`)
  // BUG-129: the toggle must move the native effort row, not only a hidden intent.
  await check(lobby, 'depth-toggle-agrees-with-native', `(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
    const labelOf = () => {
      const el = [...document.querySelectorAll('button')].find(node => /High|Low|Off|Max/.test(node.textContent || '') && /DeepSeek|Claude|GPT|Qwen|Kimi/i.test(node.textContent || ''))
      return el === undefined ? null : (el.textContent || '').replace(/\\s+/g, ' ').trim()
    }
    const deep = document.querySelector('[data-testid="dsha-input-depth-deep"]')
    const quick = document.querySelector('[data-testid="dsha-input-depth-quick"]')
    if (deep === null || quick === null || labelOf() === null) return { ok: true, note: 'no depth toggle / native model label on this screen' }
    const stateOf = () => ({ label: labelOf(), toggle: document.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth') ?? null })
    deep.click(); await wait(1200)
    const afterDeep = stateOf()
    quick.click(); await wait(1200)
    const afterQuick = stateOf()
    // The invariant is "the two controls never disagree": either the native row moved, or the
    // toggle followed it (a not-yet-activated session cannot change the native tier).
    const deepOk = /High/i.test(afterDeep.label || '') || (afterDeep.toggle === 'quick' && /Low/i.test(afterDeep.label || ''))
    const quickOk = /Low/i.test(afterQuick.label || '') && afterQuick.toggle === 'quick'
    return { ok: deepOk && quickOk, afterDeep, afterQuick }
  })()`)
  await shot(lobby, 'lobby')
  closeStep(lobby)

  const progress = await newStep('lobby · 进展与成果')
  await clickAndWait(clickText('进展与成果', TAB, true))
  await check(progress, 'tab-opens-at-top', scrollAncestor('[data-testid^="dsha-view-"]'))
  await check(progress, 'dsha-classes-defined', classesProbe)
  await check(progress, 'no-truncated-session-id', truncationProbe)
  await shot(progress, 'lobby-progress')
  closeStep(progress)

  const memoryTab = await newStep('lobby · TA 记得的')
  await clickAndWait(clickText('TA 记得的', TAB, true))
  await check(memoryTab, 'tab-opens-at-top', scrollAncestor('[data-testid^="dsha-view-"]'))
  await check(memoryTab, 'dsha-classes-defined', classesProbe)
  await check(memoryTab, 'last-card-not-occluded', occlusionProbe('[data-testid^="dsha-view-"]'))
  await check(memoryTab, 'composer-clearance', composerClearanceProbe('[data-testid^="dsha-view-"]'))
  await check(memoryTab, 'no-truncated-session-id', truncationProbe)
  await shot(memoryTab, 'lobby-memory-tab')
  closeStep(memoryTab)

  const memoryPanel = await newStep('左栏 · 记忆与成果')
  await clickAndWait(clickText('记忆与成果', NAV, false))
  await check(memoryPanel, 'dsha-classes-defined', classesProbe)
  await check(memoryPanel, 'no-truncated-session-id', truncationProbe)
  await check(memoryPanel, 'last-card-not-occluded', occlusionProbe('[data-testid="dsha-memory-hub-panel"]'))
  await check(memoryPanel, 'composer-clearance', composerClearanceProbe('[data-testid="dsha-memory-hub-panel"]'))
  await shot(memoryPanel, 'panel-memory')
  closeStep(memoryPanel)

  const routines = await newStep('左栏 · 常规流程')
  await clickAndWait(clickText('常规流程', NAV, false))
  await check(routines, 'dsha-classes-defined', classesProbe)
  await shot(routines, 'panel-routines')
  closeStep(routines)

  const schedules = await newStep('左栏 · 自动化任务')
  await clickAndWait(clickText('自动化任务', NAV, false))
  await check(schedules, 'dsha-classes-defined', classesProbe)
  await shot(schedules, 'panel-schedules')
  closeStep(schedules)

  const cabinet = await newStep('左栏 · 我的幕僚')
  await clickAndWait(clickText('我的幕僚', NAV, false))
  await check(cabinet, 'dsha-classes-defined', classesProbe)
  await shot(cabinet, 'panel-cabinet')
  closeStep(cabinet)

  // The blank-specialist first screen is data-dependent: walk the seat buttons until one lands on a
  // seat with no history (opening a bound seat is harmless; it only switches the conversation).
  const seat = await newStep('专席 · 1v1 直连首屏', { optional: true })
  const seatIds = await browser.evaluate(`(() => [...document.querySelectorAll('[data-testid^="dsha-seat-open-"]')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).map(el => el.getAttribute('data-testid')))()`)
  for (const testId of Array.isArray(seatIds) ? seatIds.slice(0, 4) : []) {
    const opened = await clickAndWait(clickTestIdPrefix(String(testId)))
    if (opened === null || typeof opened !== 'object' || opened.ok !== true) continue
    if (await browser.evaluate(`document.querySelector('[data-testid="dsha-specialist-onboarding"]') !== null`)) break
    await clickAndWait(clickText('我的幕僚', NAV, false))
  }
  if (await browser.evaluate(`document.querySelector('[data-testid^="dsha-hero-seat"], [data-testid="dsha-hero-wrap"]') !== null`)) {
    await check(seat, 'hero-grid-single-row', heroProbe)
    await check(seat, 'dsha-classes-defined', classesProbe)
    await shot(seat, 'seat-blank')
  }
  closeStep(seat)

  // Matter view: reachable only when the home has at least one active matter.
  const matter = await newStep('专事 · 进展与成果与交接轨', { optional: true })
  await clickAndWait(clickText('私人助理', NAV, false))
  await clickAndWait(clickText('进展与成果', TAB, true))
  const openedMatter = await clickAndWait(clickTestIdPrefix('dsha-board-open-'))
  if (openedMatter !== null && typeof openedMatter === 'object' && openedMatter.ok === true) {
    await clickAndWait(clickText('进展与成果', TAB, true))
    await check(matter, 'tab-opens-at-top', scrollAncestor('[data-testid^="dsha-view-"]'))
    await check(matter, 'no-raw-markdown-in-rail', `(() => {
      const text = document.body.innerText || ''
      const raw = [/\\|\\s*---\\s*\\|/.test(text), /\\]\\(deliverabl/.test(text), /\\|\\s*---\\s*\\|/.test(text)]
      return { ok: !raw.some(Boolean), samples: text.split('\\n').filter(l => /\\|\\s*---\\s*\\||\\]\\(deliverabl/.test(l)).slice(0, 3) }
    })()`)
    await check(matter, 'last-card-not-occluded', occlusionProbe('[data-testid^="dsha-view-"]'))
    await check(matter, 'composer-clearance', composerClearanceProbe('[data-testid^="dsha-view-"]'))
    await shot(matter, 'matter-progress')
  }
  closeStep(matter)

  const reader = await newStep('右栏 · 溯源阅读器', { optional: true })
  const openedReader = await clickAndWait(clickTestIdPrefix('dsha-view-deliv-'))
  if (openedReader !== null && typeof openedReader === 'object' && openedReader.ok === true) {
    await check(reader, 'dsha-classes-defined', classesProbe)
    await check(reader, 'deliverable-titles-not-clipped', `(() => {
      const grid = document.querySelector('.dsha-file-grid')
      if (grid === null) return { ok: true, note: 'no deliverable grid on this screen' }
      const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length
      const clipped = [...grid.querySelectorAll('.dsha-file-name')]
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => (el.textContent || '').slice(0, 40))
      return { ok: clipped.length === 0 && cols >= 1, cols, width: Math.round(grid.getBoundingClientRect().width), clipped: clipped.slice(0, 4) }
    })()`)
    await shot(reader, 'right-reader')
  }
  closeStep(reader)
} catch (error) {
  fatal = String(error?.stack ?? error)
} finally {
  await browser.settle()
}

const report = {
  probe: 'webui-ux-walk',
  url,
  windowSize: size,
  finishedAt: new Date().toISOString(),
  ok: fatal === undefined && failures.length === 0,
  failures,
  ...(fatal === undefined ? {} : { fatal }),
  warnings: steps.flatMap(s => (s.warnings ?? []).map(line => `${s.title}: ${line}`)),
  steps: steps.map(s => ({ title: s.title, optional: s.optional, checks: s.checks, screenshots: s.screenshots, pageErrors: s.pageErrors, warnings: s.warnings ?? [] })),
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
    for (const e of step.warnings ?? []) console.log(`       ! (native announcement) ${e.slice(0, 200)}`)
  }
  console.log(`report: ${join(outDir, 'report.json')}`)
  if (fatal !== undefined) console.error(`fatal: ${fatal}`)
  console.log(report.ok ? 'walk: green' : `walk: ${String(failures.length)} failure(s)`)
}
process.exit(report.ok ? 0 : 1)
