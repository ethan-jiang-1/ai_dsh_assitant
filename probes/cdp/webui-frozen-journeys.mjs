#!/usr/bin/env node
/**
 * Keyless frozen-replay CDP Web journey harness (`TE-S3` / `AC-06`).
 *
 * Boots a 100% isolated temporary `DSH_HOME` under `runtime/tmp/cdp/frozen/`
 * with `@deepseek-ai/dsh-llm-replay` mounted via `--patch` (zero live API keys)
 * and plain `compression: 'none'` JSONL logging, drives headless Chrome through 5
 * end-to-end Desktop Cabinet journeys via CDP, and verifies BOTH browser DOM state
 * and persisted disk/session logs (`consoleProblems=0`, `exceptions=0`).
 *
 * Usage:
 *   node probes/cdp/webui-frozen-journeys.mjs [--json] [--keep-tmp]
 *
 * Exit codes:
 *   0 — all 5 journeys passed (DOM + disk + session ledger green)
 *   1 — assertion or runtime failure
 *   2 — BLOCKED (Chrome binary missing or dev profile not set up)
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'
import { findChromeBinary } from './cdp-driver.mjs'
import { startProbeService, stopStaleProbeServices } from './probe-service.mjs'
import {
  buildFrozenReplayPatch,
  buildProjectedChildSessionJsonl,
  buildReplayTextChunks,
  buildReplayToolCallChunks,
  delay,
  launchFrozenCdpPage,
  prepareIsolatedProbeHome,
  verifyFrozenJourneyDiskAndLogs,
} from './frozen-journeys-core.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const argv = process.argv.slice(2)
const wantJson = argv.includes('--json')
const keepTmp = argv.includes('--keep-tmp')

const MATTER_TITLE = 'Q4预算复盘'
const MEMORY_BULLET = '季度汇报偏好：先给差异矩阵再列风险原因'
const PROPOSAL_ID = 'prop-frozen-1'
const ROUTINE_ID = 'morning-brief'
const DELIV_DIR_NAME = 'q4-budget-audit'

const chromeBin = findChromeBinary()
if (chromeBin === undefined) {
  console.error('webui-frozen-journeys: BLOCKED — no Chrome binary found (set DSH_PROBE_CHROME or CHROME_BIN)')
  process.exit(2)
}

const probeHome = mkTmpDir('cdp/frozen', 'home-')
const fixtureDir = join(probeHome, 'fixtures')
mkdirSync(fixtureDir, { recursive: true })

const seededRoutines = [
  {
    id: ROUTINE_ID,
    title: '每日财务简报',
    seatId: 'finance',
    trigger: 'manual',
    prompt: '请输出今日预算差异与重点关注事项简报。',
    enabled: false,
    description: '冻结回放验证用定时流程',
  },
]

const seededProposals = [
  {
    id: PROPOSAL_ID,
    targetFile: 'USER.md',
    bullet: MEMORY_BULLET,
    origin: 'reflection',
    untrustedContext: true,
    status: 'pending',
    createdAt: '2026-11-29T09:00:00.000Z',
    sessionId: 'seed-session-1',
  },
]

const deliverableSeed = {
  dirName: DELIV_DIR_NAME,
  inboxCsvName: 'q4-budget-ledger.csv',
  inboxCsvText: [
    'item,budget,actual,variance',
    'cloud_infra,30000,31280,1280',
    'ops_vendor,10000,10000,0',
    '',
  ].join('\n'),
  readmeMd: '# Q4 预算复盘交付包\n\n见 `report.md`。\n',
  reportMd: [
    '## 事实',
    '- **Q4 云基础设施支出偏差** 1,280 万元 (`inbox/q4-budget-ledger.csv:L2-L3`)',
    '## 建议',
    '- 复核云资源预留实例折扣与外采配额',
    '',
  ].join('\n'),
  verifyJson: {
    summary: 'Q4 预算机械核验通过',
    authorSeatId: 'finance',
    authorLabel: '财务核验专席',
    checks: [
      { id: 'variance', label: '偏差率复核', result: '4.2%', ok: true },
    ],
  },
}

const prepared = prepareIsolatedProbeHome({
  repoRoot,
  probeHome,
  routines: seededRoutines,
  memoryProposals: seededProposals,
  deliverable: deliverableSeed,
})

if (!prepared.ok) {
  console.error(`webui-frozen-journeys: BLOCKED — ${prepared.blockedReason}`)
  if (!keepTmp) rmSync(probeHome, { recursive: true, force: true })
  process.exit(2)
}

// Replay scripts in exact deterministic bind order:
//   Script #0 (primary): chief lobby turn -> tool call `cabinet_open_matter` -> reply
//   Script #1 (child #0): matter root session initial handoff turn
//   Script #2 (child #1): finance specialist manual routine run
const primaryScriptPath = join(fixtureDir, 'primary.override.json')
writeFileSync(primaryScriptPath, JSON.stringify([
  {
    kind: 'chunks',
    chunks: buildReplayToolCallChunks('cdp-call-open-matter-1', 'cabinet_open_matter', {
      title: MATTER_TITLE,
      brief: '梳理 Q4 云基础设施预算偏差并汇总核验要点。',
    }),
  },
  {
    kind: 'chunks',
    chunks: buildReplayTextChunks(`已单开「${MATTER_TITLE}」独立专事卡片，点击卡片即可进入隔离窗口跟进。`),
  },
], null, 2), 'utf8')

const childMatterPath = join(fixtureDir, 'child-1-matter.v4.jsonl')
writeFileSync(childMatterPath, buildProjectedChildSessionJsonl({
  id: 'matter-1',
  createdAt: 1_783_953_000_001,
  calls: [
    buildReplayTextChunks(`已接手「${MATTER_TITLE}」独立专事，后续核验与结论将严格留存本专事窗口内。`),
  ],
}), 'utf8')

const childRoutinePath = join(fixtureDir, 'child-2-finance-routine.v4.jsonl')
writeFileSync(childRoutinePath, buildProjectedChildSessionJsonl({
  id: 'finance-routine-1',
  createdAt: 1_783_953_000_002,
  calls: [
    buildReplayTextChunks('已完成今日财务简报核对：云基础设施预算偏差 1,280 万元（4.2%），其余科目正常。'),
  ],
}), 'utf8')

const patchPath = join(fixtureDir, 'frozen-replay.patch.json')
writeFileSync(patchPath, JSON.stringify(buildFrozenReplayPatch({
  probeHome,
  primaryScriptPath,
  childFiles: [childMatterPath, childRoutinePath],
}), null, 2), 'utf8')

stopStaleProbeServices(probeHome, ['cdp-frozen-journeys.pid'])

/** @type {Awaited<ReturnType<typeof startProbeService>> | undefined} */
let booted
/** @type {Awaited<ReturnType<typeof launchFrozenCdpPage>> | undefined} */
let page
/** @type {Array<{ id: string, title: string, ok: boolean, detail: string }>} */
const journeyResults = []

try {
  booted = await startProbeService({
    repoRoot,
    home: probeHome,
    pidName: 'cdp-frozen-journeys.pid',
    patch: patchPath,
  })
  const bootUrl = `${booted.url}${booted.url.includes('?') ? '&' : '?'}replay=1`
  const chromeUserDir = join(probeHome, 'chrome-user-data')
  page = await launchFrozenCdpPage({
    chromeBin,
    url: bootUrl,
    userDataDir: chromeUserDir,
    lang: 'zh-CN',
  })

  // Dismiss first-run preview notice modal ("预览版说明" -> "继续") if present so composer & buttons are interactive
  await delay(300)
  const dismissedPreview = await page.evaluate(`(() => {
    const btns = [...document.querySelectorAll('button')]
    const cont = btns.find(b => {
      const txt = (b.textContent ?? '').trim()
      return (txt === '继续' || txt === 'Continue') && b.closest('[role="dialog"], dialog, [aria-modal="true"]') !== null
    }) ?? btns.find(b => {
      const txt = (b.textContent ?? '').trim()
      return txt === '继续' && (document.body?.innerText ?? '').includes('预览版说明')
    })
    if (cont) {
      cont.click()
      return true
    }
    return false
  })()`, false)
  if (dismissedPreview) await delay(300)

  // Ensure Desktop Cabinet client slots mounted cleanly (either lobby seat opener or active composer)
  await page.waitFor(`
    return Boolean(
      document.querySelector('[data-testid="dsha-hero-cabinet-btn"]') ||
      document.querySelector('[data-testid="dsha-seat-open-chief"]') ||
      document.querySelector('[data-testid="dsha-cabinet-panel"]')
    )
  `, 'cabinet client mount', 20_000)

  const composerPresent = await page.evaluate(`Boolean(document.querySelector('[data-composer-input][contenteditable="true"]'))`, false)
  if (!composerPresent) {
    const hasHeroCab = await page.evaluate(`Boolean(document.querySelector('[data-testid="dsha-seat-open-chief"]'))`, false)
    if (hasHeroCab) await page.click('[data-testid="dsha-seat-open-chief"]')
  }

  // J1: Multi-matter Lobby -> cabinet_open_matter replay -> UI Matter Card -> switch into Matter thread
  {
    await page.submitComposerPrompt('[data-composer-input][contenteditable="true"]', '请单独开一个 Q4预算复盘 专事跟进偏差原因。')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid^="dsha-turn-matter-open-"]'))`, 'J1 Matter turn card button', 20_000)
    await page.click('[data-testid^="dsha-turn-matter-open-"]', 'J1 open matter button')
    await page.waitFor(`
      const bodyText = document.body?.innerText ?? ''
      const tag = document.querySelector('[data-testid="dsha-header-matter-tag"]')
      return Boolean(tag && bodyText.includes(${JSON.stringify(MATTER_TITLE)}) && bodyText.includes('已接手「${MATTER_TITLE}」独立专事'))
    `, 'J1 Matter session header + replay reply', 20_000)
    const switchedTab = await page.evaluate(`(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find(el => {
        const t = (el.textContent ?? '').trim()
        return t.includes('进展与成果') || t.includes('Progress')
      })
      if (!tab) return false
      tab.click()
      return true
    })()`, false)
    if (!switchedTab) throw new Error('J1 failed to find 进展与成果 tab in right pane')
    await page.waitFor(`
      const scope = document.querySelector('[data-testid="dsha-view-matter-scope"]')
      return Boolean(scope && scope.textContent?.includes(${JSON.stringify(MATTER_TITLE)}))
    `, 'J1 Matter scope card inside right-pane Progress tab', 15_000)
    journeyResults.push({ id: 'J1', title: 'Lobby -> cabinet_open_matter -> Matter view & session switch', ok: true, detail: `matter=${MATTER_TITLE}` })
  }

  // Return to Primary Lobby before opening deliverables inspect
  await page.click('[data-testid="dsha-header-back-primary"], [data-testid="dsha-hero-back-primary"]', 'back to primary')
  await delay(250)

  // J2: Deliverable inspect in right-sidebar SourceLinkedReader + source line citation click
  {
    await page.click('button[aria-label="我的幕僚"], button[aria-label="My Team"], [data-testid="dsha-header-cabinet-btn"], [data-testid="dsha-hero-cabinet-btn"]', 'J2 open My Team panel')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-cabinet-panel"]'))`, 'J2 cabinet panel')
    await page.evaluate(`(() => {
      const adv = document.querySelector('[data-testid="dsha-desk-advanced"]')
      if (adv) adv.setAttribute('open', '')
      return Boolean(adv)
    })()`, false)
    await page.click('[data-testid="dsha-desk-advanced"] [data-testid="dsha-cab-tab-deliverables"]', 'J2 switch to deliverables tab')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid^="dsha-deliv-"] button'))`, 'J2 seeded deliverable card')
    await page.click('[data-testid^="dsha-deliv-"] button', 'J2 inspect deliverable in right reader')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-source-linked-reader"]'))`, 'J2 right-sidebar SourceLinkedReader', 15_000)
    await page.click('[data-testid^="dsha-reader-fact-"]', 'J2 select cited fact row')
    await page.waitFor(`
      const code = document.querySelector('[data-testid="dsha-reader-src-code"]')
      return Boolean(code && code.textContent?.includes('cloud_infra,30000,31280,1280'))
    `, 'J2 highlighted source excerpt lines', 15_000)
    journeyResults.push({ id: 'J2', title: 'Deliverable Reader open & source line highlight', ok: true, detail: DELIV_DIR_NAME })
  }

  // J3: AmbientDock pending memory proposal confirmation -> banner clears & USER.md updates on disk
  {
    if (await page.evaluate(`Boolean(document.querySelector('[data-testid="dsha-header-back-primary"]'))`, false)) {
      await page.click('[data-testid="dsha-header-back-primary"]', 'J3 back to Lobby session')
      await delay(200)
    }
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-dock-mem-confirm"]'))`, 'J3 AmbientDock confirm proposal button', 15_000)
    await page.click('[data-testid="dsha-dock-mem-confirm"]', 'J3 confirm pending memory proposal')
    await page.waitFor(`return !document.querySelector('[data-testid="dsha-dock-mem-confirm"]')`, 'J3 pending proposal banner dismissed', 15_000)
    journeyResults.push({ id: 'J3', title: 'AmbientDock memory proposal confirm', ok: true, detail: PROPOSAL_ID })
  }

  // J4: Routines panel toggle ON -> badge appears -> manual ▶ 立即试跑 -> specialist reply in DOM
  {
    await page.click('button[aria-label="流程规则"], button[aria-label="Flow rules"]', 'J4 open Routines sidebar panel')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-routine-card-${ROUTINE_ID}"]'))`, 'J4 routine card visible', 15_000)
    await page.click(`[data-testid="dsha-routine-toggle-${ROUTINE_ID}"] [role="switch"], [role="switch"][data-testid="dsha-routine-toggle-${ROUTINE_ID}"]`, 'J4 enable routine toggle')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-nav-routines-badge"]'))`, 'J4 routines active badge', 15_000)
    await page.click(`[data-testid="dsha-routine-run-${ROUTINE_ID}"]`, 'J4 manual run routine')
    await page.waitFor(`
      const bodyText = document.body?.innerText ?? ''
      return bodyText.includes('已完成今日财务简报核对')
    `, 'J4 finance routine replay response rendered', 20_000)
    journeyResults.push({ id: 'J4', title: 'Routines toggle + run + finance replay turn', ok: true, detail: ROUTINE_ID })
  }

  // J5: Return to Lobby -> open Progress tab -> click board Close or open Matter & Close & Archive
  {
    await page.click('[data-testid="dsha-header-back-primary"], [data-testid="dsha-hero-back-primary"]', 'J5 return to Lobby')
    await delay(250)
    await page.evaluate(`(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find(el => {
        const t = (el.textContent ?? '').trim()
        return t.includes('进展与成果') || t.includes('Progress')
      })
      if (tab) tab.click()
      return Boolean(tab)
    })()`, false)
    await page.waitFor(`return Boolean(document.querySelector('[data-testid^="dsha-board-open-"]'))`, 'J5 active matter board entry', 15_000)
    await page.click('[data-testid^="dsha-board-open-"]', 'J5 enter active matter')
    await delay(250)
    await page.evaluate(`(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find(el => {
        const t = (el.textContent ?? '').trim()
        return t.includes('进展与成果') || t.includes('Progress')
      })
      if (tab) tab.click()
      return Boolean(tab)
    })()`, false)
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-header-archive-matter"]'))`, 'J5 Close & Archive header button', 15_000)
    await page.click('[data-testid="dsha-header-archive-matter"]', 'J5 close and archive matter')
    await page.waitFor(`
      return !document.querySelector('[data-testid="dsha-view-matter-scope"]') &&
        !document.querySelector('[data-testid^="dsha-board-matter-"]')
    `, 'J5 redirected to Lobby with archived matter cleared from active board', 15_000)
    journeyResults.push({ id: 'J5', title: 'Matter close & archive -> UI transition', ok: true, detail: MATTER_TITLE })
  }

  // Let Host flush persistence queues cleanly
  await delay(600)

  const consoleProblems = [...page.consoleProblems]
  const exceptions = [...page.exceptions]
  await page.settle()
  page = undefined

  booted.service.kill('SIGTERM')
  await delay(400)
  booted = undefined

  const diskAudit = verifyFrozenJourneyDiskAndLogs({
    probeHome,
    expectedMatterTitle: MATTER_TITLE,
    expectedMatterStatus: 'archived',
    expectedMemoryBullet: MEMORY_BULLET,
    expectedProposalId: PROPOSAL_ID,
    expectedRoutineId: ROUTINE_ID,
    expectedDeliverableDirName: DELIV_DIR_NAME,
    expectedExactAssistantCalls: 4, // primary (2) + matter (1) + finance routine (1)
    expectedMinSessions: 3, // primary chief + matter + finance routine
  })

  const problems = [...diskAudit.problems]
  if (consoleProblems.length > 0) problems.push(`browser consoleProblems (${consoleProblems.length}): ${consoleProblems.join(' | ')}`)
  if (exceptions.length > 0) problems.push(`browser exceptions (${exceptions.length}): ${exceptions.join(' | ')}`)

  const report = {
    ok: problems.length === 0,
    journeys: journeyResults,
    consoleProblems: consoleProblems.length,
    exceptions: exceptions.length,
    disk: diskAudit.summary,
    problems,
  }

  if (wantJson) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    for (const j of journeyResults) console.log(`  ok   [${j.id}] ${j.title} (${j.detail})`)
    console.log(`  ..   consoleProblems=${report.consoleProblems}, exceptions=${report.exceptions}, assistantCalls=${diskAudit.summary.totalAssistantCalls}, activeSessions=${diskAudit.summary.activeSessions}`)
    if (problems.length > 0) {
      for (const p of problems) console.error(`  FAIL ${p}`)
    } else {
      console.log('frozen-cdp-journeys: ALL 5 JOURNEYS GREEN (UI + disk + session ledger)')
    }
  }

  if (problems.length > 0) process.exitCode = 1
} catch (err) {
  console.error(`webui-frozen-journeys: FAIL — ${err instanceof Error ? err.stack ?? err.message : String(err)}`)
  if (page !== undefined) {
    try {
      const domDiag = await page.evaluate(`JSON.stringify({
        title: document.title,
        text: (document.body?.innerText ?? '').slice(0, 1200),
        hasComposer: Boolean(document.querySelector('[data-composer-input][contenteditable="true"]')),
        testids: [...document.querySelectorAll('[data-testid]')].slice(0, 30).map(e => e.getAttribute('data-testid')),
      })`, false)
      console.error(`dom diag: ${String(domDiag)}`)
    } catch {}
    if (page.consoleProblems.length > 0) console.error(`consoleProblems: ${page.consoleProblems.join(' | ')}`)
    if (page.exceptions.length > 0) console.error(`exceptions: ${page.exceptions.join(' | ')}`)
  }
  if (booted !== undefined && existsSync(booted.logPath)) {
    const tail = readFileSync(booted.logPath, 'utf8').split(/\r?\n/u).slice(-35).join('\n')
    console.error(`service log tail (${booted.logPath}):\n${tail}`)
  }
  process.exitCode = 1
} finally {
  if (page !== undefined) {
    try { await page.settle() } catch {}
  }
  if (booted !== undefined) {
    try { booted.service.kill('SIGKILL') } catch {}
  }
  if (!keepTmp && process.exitCode !== 1) {
    try { rmSync(probeHome, { recursive: true, force: true }) } catch {}
  } else if (keepTmp || process.exitCode === 1) {
    console.error(`probeHome retained for inspection: ${probeHome}`)
  }
}
