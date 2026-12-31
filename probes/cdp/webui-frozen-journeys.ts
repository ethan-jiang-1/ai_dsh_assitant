#!/usr/bin/env node
/**
 * Keyless frozen-replay CDP Web journey harness (`TE-S3` / `AC-06`).
 *
 * Boots a 100% isolated temporary `DSH_HOME` under `runtime/e2e/runs/`
 * with `@deepseek-ai/dsh-llm-replay` mounted via `--patch` (zero live API keys)
 * and plain `compression: 'none'` JSONL logging, drives headless Chrome behind `/dsh/`
 * `prefix-proxy.ts` through 12 end-to-end Desktop Cabinet journeys (J1–J12, including V6
 * KB FTS5 search, Skills hub, and 3× WS drop recovery + cold-boot RPC budget) via CDP,
 * and verifies BOTH browser DOM state and persisted disk/session logs
 * (`consoleProblems=0`, `exceptions=0`, `failedRequests=0`, zero native `approval/asked`).
 *
 * Usage:
 *   node probes/cdp/webui-frozen-journeys.ts [--json] [--keep-tmp]
 *
 * Exit codes:
 *   0 — all 12 journeys passed (DOM + disk + session ledger green)
 *   1 — assertion or runtime failure
 *   2 — BLOCKED (Chrome binary missing or dev profile not set up)
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createE2eRunHome } from '../../tools/dev/e2e-world.ts'
import { lowerProcessPriority } from '../../checks/test/cpu-budget.ts'
import { findChromeBinary } from './cdp-driver.ts'
import { startPrefixProxy, type PrefixProxyHandle } from './prefix-proxy.ts'
import { asRecord, asRecordList } from './probe-utils.ts'
import { registerProbeTeardown, startProbeService, stopStaleProbeServices, type StartedProbeService } from './probe-service.ts'
import {
  acknowledgeReloadConnectionLoss,
  buildFrozenReplayPatch,
  buildProjectedChildSessionJsonl,
  buildReplayTextChunks,
  buildReplayToolCallChunks,
  delay,
  dismissFirstRunNotice,
  filterUnexpectedFailedRequests,
  launchFrozenCdpPage,
  prepareIsolatedProbeHome,
  verifyFrozenJourneyDiskAndLogs,
  writeFrozenJourneyFailureEvidence,
  type FrozenCdpPage,
} from './frozen-journeys-core.ts'

interface JourneyResult {
  readonly id: string
  readonly title: string
  readonly ok: boolean
  readonly detail: string
}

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
lowerProcessPriority()

const probeHome = createE2eRunHome('cdp-journeys')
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

async function waitForDiskCondition<T>(
  label: string,
  probe: () => T | undefined,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const value = probe()
      if (value !== undefined) return value
    } catch {
      // Transient partial-read or parse race while atomic rename is in flight; retry until deadline.
    }
    await delay(100)
  }
  throw new Error(`Timed out waiting for disk persistence: ${label}`)
}

const dataDir = prepared.dataDir
const readJsonSafe = (filePath: string): unknown => (
  existsSync(filePath) ? JSON.parse(readFileSync(filePath, 'utf8')) : undefined
)
const readMattersDisk = (): Record<string, unknown>[] => {
  const parsed = readJsonSafe(join(dataDir, 'shared', 'matters.json'))
  if (Array.isArray(parsed)) return asRecordList(parsed)
  return asRecordList(asRecord(parsed)?.matters)
}
const readProposalsDisk = (): Record<string, unknown>[] => asRecordList(readJsonSafe(join(dataDir, 'shared', 'memory-proposals.json')))
const readRoutinesDisk = (): Record<string, unknown>[] => asRecordList(readJsonSafe(join(dataDir, 'shared', 'routines.json')))
const readUserMdDisk = (): string => {
  const p = join(dataDir, 'USER.md')
  return existsSync(p) ? readFileSync(p, 'utf8') : ''
}
const findMatterOnDisk = (status: string): Record<string, unknown> | undefined => (
  readMattersDisk().find(m => m.title === MATTER_TITLE && m.status === status)
)
const findOpenMatterOnDisk = (): Record<string, unknown> | undefined => (
  readMattersDisk().find(m => m.title === MATTER_TITLE && typeof m.status === 'string' && m.status !== 'archived')
)
async function assertApiCabinetState(
  cdpPage: FrozenCdpPage,
  label: string,
  predicateJs: string,
): Promise<void> {
  const ok = await cdpPage.evaluate(`(async () => {
    const st = await fetch('api/cabinet.state').then(r => r.json())
    return Boolean((() => { ${predicateJs} })())
  })()`, true)
  if (ok !== true) throw new Error(`API state mismatch (${label})`)
}

// Replay scripts in exact deterministic bind order:
//   Script #0 (primary): chief lobby turn 1 -> tool call `cabinet_open_matter` -> reply
//   Script #1 (child #0): matter root session -> timed `ask_user_question` (1s -> continued) -> reply -> post-decision reply
//   Script #2 (child #1): finance specialist manual routine run
//   Script #3 (child #2): J5 close-and-archive ephemeral memory consolidation LLM call
//   Script #4 (child #3): research specialist 1v1 first turn (Hero unmount surface persistence)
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
    buildReplayToolCallChunks('cdp-call-uq-1', 'ask_user_question', {
      questions: [
        {
          id: 'q-scope',
          header: '口径确认',
          question: '本次 Q4 预算复盘优先按哪套口径核对？',
          options: [
            { label: '合并云资源与外采全口径 (推荐)', description: '口径最全，适合管理层复盘' },
            { label: '仅看云资源科目', description: '聚焦最大偏差项' },
          ],
        },
      ],
      timeout: 1,
    }),
    buildReplayTextChunks(`已接手「${MATTER_TITLE}」独立专事，后续核验与结论将严格留存本专事窗口内，请先拍板核验口径。`),
    buildReplayTextChunks('收到口径确认，将按「合并云资源与外采全口径」完成 Q4 预算复盘核验。'),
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

const childConsolidatePath = join(fixtureDir, 'child-3-consolidate.v4.jsonl')
writeFileSync(childConsolidatePath, buildProjectedChildSessionJsonl({
  id: 'consolidate-1',
  createdAt: 1_783_953_000_003,
  calls: [
    buildReplayTextChunks(JSON.stringify({ updates: [], commitments: [], decisions: [] })),
  ],
}), 'utf8')

const childSpecialistPath = join(fixtureDir, 'child-4-specialist-surface.v4.jsonl')
writeFileSync(childSpecialistPath, buildProjectedChildSessionJsonl({
  id: 'research-surface-1',
  createdAt: 1_783_953_000_004,
  calls: [
    buildReplayTextChunks('情报调研专席已收到你的 1 对 1 专项委托，后续公开资料检索结论将留存本专席。'),
  ],
}), 'utf8')

const patchPath = join(fixtureDir, 'frozen-replay.patch.json')
writeFileSync(patchPath, JSON.stringify(buildFrozenReplayPatch({
  probeHome,
  primaryScriptPath,
  childFiles: [childMatterPath, childRoutinePath, childConsolidatePath, childSpecialistPath],
}), null, 2), 'utf8')

stopStaleProbeServices(probeHome, ['cdp-frozen-journeys.pid'])

let booted: StartedProbeService | undefined
let proxy: PrefixProxyHandle | undefined
let page: FrozenCdpPage | undefined
const journeyResults: JourneyResult[] = []

try {
  booted = await startProbeService({
    repoRoot,
    home: probeHome,
    pidName: 'cdp-frozen-journeys.pid',
    patch: patchPath,
  })
  registerProbeTeardown({
    service: booted.service,
    pidFile: booted.pidFile,
    getBrowser: () => page,
  })
  const upstreamUrl = new URL(booted.url)
  const upstreamPort = Number(upstreamUrl.port)
  proxy = await startPrefixProxy({ prefix: '/dsh/', targetPort: upstreamPort })
  const bootSearch = upstreamUrl.search ? `${upstreamUrl.search}&replay=1` : '?replay=1'
  const bootUrl = `http://127.0.0.1:${proxy.port}/dsh/${bootSearch}`
  const chromeUserDir = join(probeHome, 'chrome-user-data')
  page = await launchFrozenCdpPage({
    chromeBin,
    url: bootUrl,
    userDataDir: chromeUserDir,
    lang: 'zh-CN',
    pinnedClockEpochMs: Date.parse('2026-11-29T10:00:00.000Z'),
  })

  // Ensure Desktop Cabinet client slots mounted cleanly (either lobby seat opener or active composer)
  await page.waitFor(`
    return Boolean(
      document.querySelector('[data-testid="dsha-hero-cabinet-btn"]') ||
      document.querySelector('[data-testid="dsha-seat-open-chief"]') ||
      document.querySelector('[data-testid="dsha-cabinet-panel"]')
    )
  `, 'cabinet client mount', 20_000)

  // Cold-boot RPC & /dsh/ sub-path mounting budget (DSH startup-rpc-budget & public-mount pattern)
  {
    const cabinetStateCalls = page.requests.filter(r => r.url.includes('/api/cabinet.state')).length
    const settingsDescribeCalls = page.requests.filter(r => r.url.includes('/api/settings/describe')).length
    const bootFailures = filterUnexpectedFailedRequests(page.failedRequests)
    if (cabinetStateCalls < 1 || cabinetStateCalls > 8) {
      throw new Error(`Cold-boot RPC budget violation: /api/cabinet.state called ${cabinetStateCalls} times (expected 1..8)`)
    }
    if (settingsDescribeCalls > 8) {
      throw new Error(`Cold-boot RPC budget violation: /api/settings/describe called ${settingsDescribeCalls} times (expected <= 8)`)
    }
    if (bootFailures.length > 0) {
      throw new Error(`Cold-boot failedRequests behind /dsh/ proxy: ${bootFailures.join(' | ')}`)
    }
  }

  // Dismiss the first-run preview notice and wait until #root leaves its onboarding inert
  // (BUG-1085: the exit fade keeps the composer inert; a programmatic click would open then
  // immediately close the native delegate menu).
  await dismissFirstRunNotice(page)

  const composerPresent = await page.evaluate('Boolean(document.querySelector(\'[data-composer-input][contenteditable="true"]\'))', false)
  if (!composerPresent) {
    const hasHeroCab = await page.evaluate('Boolean(document.querySelector(\'[data-testid="dsha-seat-open-chief"]\'))', false)
    if (hasHeroCab) await page.click('[data-testid="dsha-seat-open-chief"]')
  }

  // J6 (part 1 — BUG-392): Toggle Deep thinking + pick delegate specialist BEFORE Step 1 on Turn 1
  {
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-input-depth-deep"]\') && document.querySelector(\'[data-testid="dsha-input-delegate-select"]\'))', 'J6 composer depth & delegate controls', 15_000)
    await page.click('[data-testid="dsha-input-depth-deep"]', 'J6 toggle deep thinking')
    await page.waitFor(`
      const toggle = document.querySelector('[data-testid="dsha-input-depth-toggle"]')
      const delBtn = document.querySelector('[data-testid="dsha-input-delegate-select"]')
      return toggle?.getAttribute('data-depth') === 'deep' && delBtn !== null && !delBtn.hasAttribute('disabled')
    `, 'J6 depth=deep active & delegate button ready', 10_000)
    await delay(300)
    await page.click('[data-testid="dsha-input-delegate-select"]', 'J6 open specialist delegate menu')
    // Do not probe-and-reclick after a short fixed delay: the anchor toggles the menu, so a
    // second click before the first open has rendered closes the menu that was about to appear.
    // Wait for the menu state itself instead; a real click loss is a product defect, not a retry case.
    await page.waitFor(`
      const items = [...document.querySelectorAll('[role="menuitem"], [role="option"]')]
      return items.some(el => (el.textContent || '').includes('财务') || (el.textContent || '').toLowerCase().includes('finance'))
    `, 'J6 specialist menu populated', 10_000)
    const pickedFinance = await page.evaluate(`(() => {
      const items = [...document.querySelectorAll('[role="menuitem"], [role="option"]')]
      const target = items.find(el => (el.textContent || '').includes('财务') || (el.textContent || '').toLowerCase().includes('finance'))
      if (!(target instanceof HTMLElement)) return false
      target.click()
      return true
    })()`, false)
    if (!pickedFinance) throw new Error('J6 failed to select finance specialist from delegate menu')
    await page.waitFor(`
      const txt = document.querySelector('[data-testid="dsha-input-delegate-select"]')?.textContent || ''
      return txt.includes('财务') || txt.toLowerCase().includes('finance')
    `, 'J6 delegate button reflects finance selection', 10_000)
  }

  // J1 + J6 (part 2) + J7:
  //   - Submit Lobby Turn 1 -> cabinet_open_matter replay -> verify delegateSeatId cleared (J6)
  //   - Wait for native timed ask_user_question chips on Lobby Matter Card -> verify (推荐) pre-highlighted -> submit inline (J7)
  //   - Open Matter thread -> verify both initial & post-decision replay replies + Progress tab (J1)
  {
    await page.submitComposerPrompt('[data-composer-input][contenteditable="true"]', '请单独开一个 Q4预算复盘 专事跟进偏差原因。')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid^="dsha-turn-matter-open-"]\'))', 'J1 Matter turn card button', 35_000)

    // J6 (part 2): One-shot delegateSeatId must clear back to Auto after Turn 1 starts/finishes
    await page.waitFor(`
      const txt = document.querySelector('[data-testid="dsha-input-delegate-select"]')?.textContent || ''
      return txt.includes('自动') || txt.toLowerCase().includes('auto')
    `, 'J6 delegateSeatId cleared back to Auto after Turn 1', 15_000)
    journeyResults.push({ id: 'J6', title: 'Step-1 deep + delegate turn-intent guidance & UI clear (BUG-392)', ok: true, detail: 'depth=deep,delegate=finance->auto' })

    // J7 (BUG-393/385): Native timed ask_user_question renders inline chips on Lobby Matter Card with (推荐) pre-highlighted
    await page.waitFor(`
      const block = document.querySelector('[data-testid^="dsha-turn-matter-uq-"]')
      const confirmBtn = document.querySelector('[data-testid^="dsha-turn-matter-uq-confirm-"]')
      return Boolean(block && confirmBtn)
    `, 'J7 native timed ask_user_question inline chips on Lobby Matter Card', 20_000)
    const preHighlight = asRecord(await page.evaluate(`(() => {
      const selectedChip = document.querySelector('[data-testid="dsha-turn-matter-uq-opt-q-scope"][data-dsha-uq-selected="true"]')
      const recBadge = selectedChip?.querySelector('[data-dsha-uq-rec]')
      return {
        ok: Boolean(selectedChip && recBadge && (selectedChip.textContent || '').includes('合并云资源与外采全口径')),
        text: (selectedChip?.textContent || '').trim(),
      }
    })()`, false))
    if (preHighlight?.ok !== true) {
      throw new Error(`J7 expected (推荐) chip pre-highlighted, got ${JSON.stringify(preHighlight)}`)
    }
    await page.click('[data-testid^="dsha-turn-matter-uq-confirm-"]', 'J7 confirm native timed decision')
    await page.waitFor('return !document.querySelector(\'[data-testid^="dsha-turn-matter-uq-confirm-"]\')', 'J7 inline question block dismissed after submit', 15_000)
    await waitForDiskCondition('J7 matters.json persisted (non-archived)', () => findOpenMatterOnDisk())
    journeyResults.push({ id: 'J7', title: 'Native timed ask_user_question chip pre-highlight & inline confirm (BUG-393/385)', ok: true, detail: 'q-scope=合并云资源与外采全口径' })

    // J1: Open Matter thread & confirm post-decision replay reply + right-pane Progress tab
    await page.click('[data-testid^="dsha-turn-matter-open-"]', 'J1 open matter button')
    await page.waitFor(`
      const bodyText = document.body?.innerText ?? ''
      const tag = document.querySelector('[data-testid="dsha-header-matter-tag"]')
      return Boolean(
        tag &&
        bodyText.includes(${JSON.stringify(MATTER_TITLE)}) &&
        bodyText.includes('收到口径确认，将按「合并云资源与外采全口径」完成')
      )
    `, 'J1 Matter session header + post-decision replay reply', 20_000)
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
    await waitForDiskCondition('J1 matters.json non-archived with sessionId', () => {
      const m = findOpenMatterOnDisk()
      return m !== undefined && typeof m.sessionId === 'string' && m.sessionId.length > 0 ? m : undefined
    })
    await assertApiCabinetState(page, 'J1 matter non-archived', `
      const m = (st.matters || []).find(item => item.title === ${JSON.stringify(MATTER_TITLE)})
      return Boolean(m && typeof m.status === 'string' && m.status !== 'archived' && typeof m.sessionId === 'string' && m.sessionId.length > 0)
    `)
    journeyResults.push({ id: 'J1', title: 'Lobby -> cabinet_open_matter -> Matter view & session switch', ok: true, detail: `matter=${MATTER_TITLE}` })
    // F-10 ratchet: composer dock must never leak native tok/s or cache-hit metrics after a reply
    const perfLeak = await page.evaluate(`(() => {
      const dock = document.querySelector('[data-composer-dock]');
      const visibleText = [...(dock?.querySelectorAll('[data-composer-stat]') ?? [])]
        .filter(el => {
          const s = getComputedStyle(el);
          return s.display !== 'none' && s.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
        })
        .map(el => (el.textContent || '').trim())
        .filter(Boolean);
      return visibleText;
    })()`)
    if (Array.isArray(perfLeak) && perfLeak.length > 0) {
      throw new Error(`F-10 regression: composer dock leaked visible performance meters: ${perfLeak.join(' | ')}`)
    }
  }

  // Return to Primary Lobby before opening deliverables inspect
  await page.click('[data-testid="dsha-header-back-primary"], [data-testid="dsha-hero-back-primary"]', 'back to primary')
  await delay(250)

  // J2: Deliverable inspect in right-sidebar SourceLinkedReader + source line citation click (from Lobby Progress tab)
  {
    const switchedJ2 = await page.evaluate(`(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find(el => {
        const t = (el.textContent ?? '').trim()
        return t.includes('进展与成果') || t.includes('Progress')
      })
      if (!tab) return false
      tab.click()
      return true
    })()`, false)
    if (!switchedJ2) throw new Error('J2 failed to find 进展与成果 tab on Lobby')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid^="dsha-view-deliv-"] button, [data-testid^="dsha-board-deliv-"] button\'))', 'J2 seeded deliverable card', 10_000)
    await page.click('[data-testid^="dsha-view-deliv-"] button, [data-testid^="dsha-board-deliv-"] button', 'J2 inspect deliverable in right reader')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-source-linked-reader"]\'))', 'J2 right-sidebar SourceLinkedReader', 15_000)
    await page.click('[data-testid^="dsha-reader-fact-"]', 'J2 select cited fact row')
    await page.waitFor(`
      const code = document.querySelector('[data-testid="dsha-reader-src-code"]')
      return Boolean(code && code.textContent?.includes('cloud_infra,30000,31280,1280'))
    `, 'J2 highlighted source excerpt lines', 15_000)
    journeyResults.push({ id: 'J2', title: 'Deliverable Reader open & source line highlight', ok: true, detail: DELIV_DIR_NAME })
  }

  // J3: AmbientDock pending memory proposal confirmation -> banner clears & USER.md updates on disk
  {
    if (await page.evaluate('Boolean(document.querySelector(\'[data-testid="dsha-header-back-primary"]\'))', false)) {
      await page.click('[data-testid="dsha-header-back-primary"]', 'J3 back to Lobby session')
      await delay(200)
    }
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-dock-mem-confirm"]\'))', 'J3 AmbientDock review proposal button', 15_000)
    await page.click('[data-testid="dsha-dock-mem-confirm"]', 'J3 route untrusted memory proposal to Memory Hub')
    // BUG-936: untrusted proposals never double-click-write from the truncated 32-char AmbientDock pill;
    // they open Memory Hub with full text and require explicit NRiskConfirm acknowledgement.
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-memhub-proposals"] button[aria-label^="核对并记住"]\'))', 'J3 Memory Hub full proposal confirm button', 15_000)
    await page.click('[data-testid="dsha-memhub-proposals"] button[aria-label^="核对并记住"]', 'J3 open NRiskConfirm modal for untrusted memory proposal')
    await page.waitFor('return Boolean(document.querySelector(\'[role="dialog"] input[type="checkbox"], input[type="checkbox"]\'))', 'J3 NRiskConfirm acknowledgement checkbox', 10_000)
    await page.click('input[type="checkbox"]', 'J3 acknowledge untrusted memory risk')
    await page.waitFor(`
      const modalBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '确认记住' && b.closest('[role="dialog"]'))
        || [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '确认记住' && !b.hasAttribute('aria-label') && !b.disabled)
      return Boolean(modalBtn && !modalBtn.disabled)
    `, 'J3 enabled modal confirm button', 10_000)
    await page.evaluate(`(() => {
      const btn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '确认记住' && b.closest('[role="dialog"]') && !b.disabled)
        || [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim() === '确认记住' && !b.hasAttribute('aria-label') && !b.disabled)
      if (!btn) throw new Error('J3 modal confirm button missing')
      btn.click()
      return true
    })()`, false)
    await waitForDiskCondition('J3 USER.md + memory-proposals.json applied', () => {
      const hasBullet = readUserMdDisk().includes(MEMORY_BULLET)
      const applied = readProposalsDisk().find(p => p.id === PROPOSAL_ID && p.status === 'applied')
      return hasBullet && applied !== undefined ? applied : undefined
    })
    await page.click('[data-testid="dsha-memhub-back-primary"]', 'J3 return to Lobby session')
    await page.waitFor('return !document.querySelector(\'[data-testid="dsha-dock-mem-confirm"]\')', 'J3 pending proposal banner dismissed', 15_000)
    await assertApiCabinetState(page, 'J3 proposal no longer pending', `
      return (st.memoryProposals || []).every(p => !(p.id === ${JSON.stringify(PROPOSAL_ID)} && p.status === 'pending'))
    `)
    journeyResults.push({ id: 'J3', title: 'AmbientDock memory proposal confirm', ok: true, detail: PROPOSAL_ID })
  }

  // J4: Routines panel toggle ON -> switch checked -> manual ▶ 立即试跑 -> specialist reply in DOM
  {
    await page.click('[data-testid="dsha-footer-routines"], button[aria-label="例行事务"], button[aria-label="Routines"]', 'J4 open Routines sidebar panel')
    await page.waitFor(`return Boolean(document.querySelector('[data-testid="dsha-routine-card-${ROUTINE_ID}"]'))`, 'J4 routine card visible', 15_000)
    await page.click(`[data-testid="dsha-routine-toggle-${ROUTINE_ID}"] [role="switch"], [role="switch"][data-testid="dsha-routine-toggle-${ROUTINE_ID}"]`, 'J4 enable routine toggle')
    await waitForDiskCondition('J4 routines.json enabled=true after toggle', () => {
      const r = readRoutinesDisk().find(item => item.id === ROUTINE_ID && item.enabled === true)
      return r
    })
    await assertApiCabinetState(page, 'J4 routine enabled=true', `
      const r = (st.routines || []).find(item => item.id === ${JSON.stringify(ROUTINE_ID)})
      return Boolean(r && r.enabled === true)
    `)
    await delay(200)
    await page.click(`[data-testid="dsha-routine-run-${ROUTINE_ID}"]`, 'J4 manual run routine')
    await page.waitFor(`
      const bodyText = document.body?.innerText ?? ''
      return bodyText.includes('已完成今日财务简报核对')
    `, 'J4 finance routine replay response rendered', 20_000)
    await waitForDiskCondition('J4 routines.json lastStatus=ok + lastRunAt', () => {
      const r = readRoutinesDisk().find(item => item.id === ROUTINE_ID)
      return r !== undefined && r.lastStatus === 'ok' && typeof r.lastRunAt === 'string' && r.lastRunAt.length > 0 ? r : undefined
    })
    await assertApiCabinetState(page, 'J4 routine lastStatus=ok', `
      const r = (st.routines || []).find(item => item.id === ${JSON.stringify(ROUTINE_ID)})
      return Boolean(r && r.lastStatus === 'ok' && typeof r.lastRunAt === 'string' && r.lastRunAt.length > 0)
    `)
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
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid^="dsha-board-open-"]\'))', 'J5 active matter board entry', 15_000)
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
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-header-archive-matter"]\'))', 'J5 Close & Archive header button', 15_000)
    await page.click('[data-testid="dsha-header-archive-matter"]', 'J5 close and archive matter')
    await page.waitFor(`
      return !document.querySelector('[data-testid="dsha-view-matter-scope"]') &&
        !document.querySelector('[data-testid^="dsha-board-matter-"]')
    `, 'J5 redirected to Lobby with archived matter cleared from active board', 15_000)
    await waitForDiskCondition('J5 matters.json archived', () => findMatterOnDisk('archived'))
    await assertApiCabinetState(page, 'J5 matter archived', `
      const m = (st.matters || []).find(item => item.title === ${JSON.stringify(MATTER_TITLE)})
      return Boolean(m && m.status === 'archived')
    `)
    journeyResults.push({ id: 'J5', title: 'Matter close & archive -> UI transition', ok: true, detail: MATTER_TITLE })
  }

  // J8 (BUG-211/212/220/224/387):
  //   - Reopen archived matter from collapsed 已归档
  //   - Archive via native Alt+Meta+A shortcut and confirm bidirectional matters.json sync
  //   - Press Alt+Meta+N from Team panel -> returns to primary Lobby with ZERO orphan sessions
  //   - Press Alt+Meta+K -> focuses Action Board search input
  //   - Open blank 1v1 specialist seat -> reload keeps 'specialist' -> send Turn 1 -> Hero unmounts -> stays 'specialist'
  {
    // 8a. Reopen archived matter from collapsed 已归档 section
    await page.click('[data-testid="dsha-board-arch-toggle"]', 'J8 expand archived matters')
    await page.waitFor('return Boolean(document.querySelector(\'[data-dsha-board-arch-list] [data-testid^="dsha-board-item-"]\'))', 'J8 archived matter row visible', 10_000)
    await page.click('[data-dsha-board-arch-list] [data-testid^="dsha-board-item-"]', 'J8 reopen archived matter')
    await page.waitFor(`
      return Boolean(document.querySelector('[data-testid="dsha-header-matter-tag"]')) &&
        document.documentElement.dataset.dshaSurface === 'matter'
    `, 'J8 reopened matter active with matter surface', 15_000)
    await waitForDiskCondition('J8a matters.json non-archived after reopen', () => findOpenMatterOnDisk())
    await assertApiCabinetState(page, 'J8a matter non-archived after reopen', `
      const m = (st.matters || []).find(item => item.title === ${JSON.stringify(MATTER_TITLE)})
      return Boolean(m && typeof m.status === 'string' && m.status !== 'archived')
    `)

    // 8b. Archive via native Alt+Meta+A (Ctrl+Alt+A on non-mac) shortcut & verify matters.json sync
    await page.pressShortcut({ code: 'KeyA', key: 'a', primary: true, alt: true })
    await page.waitFor(`
      const archivedBtn = document.querySelector('[data-testid="dsha-board-arch-toggle"]')
      return Boolean(archivedBtn && !document.querySelector('[data-testid="dsha-header-matter-tag"]'))
    `, 'J8 Alt+Meta+A archived matter and left matter view', 15_000)
    await waitForDiskCondition('J8b matters.json archived after shortcut', () => findMatterOnDisk('archived'))
    const matterStateAfterShortcut = await page.evaluate(`(async () => {
      const st = await fetch('api/cabinet.state').then(r => r.json())
      const m = (st.matters || []).find(item => item.title === ${JSON.stringify(MATTER_TITLE)})
      return m ? m.status : null
    })()`, true)
    if (matterStateAfterShortcut !== 'archived') {
      throw new Error(`J8 expected Alt+Meta+A to sync matter status=archived, got ${String(matterStateAfterShortcut)}`)
    }

    // 8c. Alt+Meta+N from My Team panel returns to primary Lobby with ZERO orphan topic/session
    await page.click('[data-testid="dsha-footer-team"]', 'J8 navigate to My Team panel')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-cabinet-panel"]\'))', 'J8 My Team panel mounted', 10_000)
    const topicsBeforeNew = Number(await page.evaluate(`(async () => {
      const st = await fetch('api/cabinet.state').then(r => r.json())
      return (st.primaryTopicSessionIds || []).length
    })()`, true))
    await page.pressShortcut({ code: 'KeyN', key: 'n', primary: true, alt: true })
    await page.waitFor(`
      return document.documentElement.dataset.dshaSurface === 'lobby' &&
        Boolean(document.querySelector('[data-composer-input][contenteditable="true"]'))
    `, 'J8 Alt+Meta+N returned to primary Lobby composer', 10_000)
    await delay(250)
    const topicsAfterNew = Number(await page.evaluate(`(async () => {
      const st = await fetch('api/cabinet.state').then(r => r.json())
      return (st.primaryTopicSessionIds || []).length
    })()`, true))
    if (topicsAfterNew !== topicsBeforeNew) {
      throw new Error(`J8 Alt+Meta+N created orphan topic session (${topicsBeforeNew} -> ${topicsAfterNew})`)
    }

    // 8d. Alt+Meta+K opens & focuses Action Board search input
    await page.pressShortcut({ code: 'KeyK', key: 'k', primary: true, alt: true })
    await page.waitFor(`
      const input = document.querySelector('[data-testid="dsha-board-search"]')
      return Boolean(input && document.activeElement === input)
    `, 'J8 Alt+Meta+K opened and focused board search input', 10_000)
    await page.pressShortcut({ code: 'Escape', key: 'Escape', primary: false, alt: false })
    await page.waitFor('return !document.querySelector(\'[data-testid="dsha-board-search"]\')', 'J8 Escape closed board search input', 10_000)

    // 8e. 1v1 specialist blank -> Turn 1 -> Hero unmounts -> dataset.dshaSurface remains 'specialist' (BUG-387)
    await page.click('[data-testid="dsha-footer-team"]', 'J8 open My Team for specialist check')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-seat-open-research"]\'))', 'J8 research specialist button visible', 10_000)
    await page.click('[data-testid="dsha-seat-open-research"]', 'J8 open 1v1 research specialist')
    await page.waitFor(`
      return document.documentElement.dataset.dshaSurface === 'specialist' &&
        Boolean(document.querySelector('[data-testid="dsha-specialist-onboarding"]'))
    `, 'J8 blank specialist onboarding & specialist surface mounted', 15_000)
    await page.reload()
    await page.waitFor(`
      return document.documentElement.dataset.dshaSurface === 'specialist' &&
        Boolean(document.querySelector('[data-testid="dsha-specialist-onboarding"]'))
    `, 'J8 blank specialist reload keeps the specialist surface', 15_000)
    await page.submitComposerPrompt('[data-composer-input][contenteditable="true"]', '请帮我查证一下行业云基础设施成本走势。')
    await page.waitFor(`
      const bodyText = document.body?.innerText ?? ''
      return bodyText.includes('情报调研专席已收到你的 1 对 1 专项委托') &&
        !document.querySelector('[data-testid="dsha-specialist-onboarding"]')
    `, 'J8 specialist Turn 1 settled and Hero unmounted', 20_000)
    const surfaceAfterHeroUnmount = await page.evaluate('document.documentElement.dataset.dshaSurface || \'\'', false)
    if (surfaceAfterHeroUnmount !== 'specialist') {
      throw new Error(`J8 BUG-387 regression: expected dshaSurface="specialist" after Hero unmount, got "${String(surfaceAfterHeroUnmount)}"`)
    }
    journeyResults.push({ id: 'J8', title: 'Shortcuts (A/N/K), archive/reopen sync & specialist surface persistence (BUG-211..387)', ok: true, detail: 'reopen->Alt+Meta+A->Alt+Meta+N->Alt+Meta+K->specialist-blank->reload->specialist' })
  }

  // J9 (BUG-397/410/413/432):
  //   - Return to Lobby -> open deliverable in right-sidebar Reader -> click cited fact -> verify highlight scroll
  //   - Execute real `Page.reload()` -> verify surface & hydration do not strand on blank topic, and Reader re-opens cleanly
  {
    await page.click('[data-testid="dsha-home-anchor"]', 'J9 return to primary Lobby')
    await page.waitFor('return document.documentElement.dataset.dshaSurface === \'lobby\'', 'J9 Lobby active', 15_000)
    const switchedJ9 = await page.evaluate(`(() => {
      const tab = [...document.querySelectorAll('[role="tab"]')].find(el => {
        const t = (el.textContent ?? '').trim()
        return t.includes('进展与成果') || t.includes('Progress')
      })
      if (!tab) return false
      tab.click()
      return true
    })()`, false)
    if (!switchedJ9) throw new Error('J9 failed to find 进展与成果 tab on Lobby')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid^="dsha-view-deliv-"] button, [data-testid^="dsha-board-deliv-"] button\'))', 'J9 deliverable card', 10_000)
    await page.click('[data-testid^="dsha-view-deliv-"] button, [data-testid^="dsha-board-deliv-"] button', 'J9 open deliverable in Reader')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-source-linked-reader"]\'))', 'J9 SourceLinkedReader open', 15_000)
    // BUG-615: only a fact that carries a citation renders as a <button> that issues the
    // `cabinet.source` read; a citation-less fact is a non-interactive <div>. Matching the bare
    // `[data-testid^="dsha-reader-fact-"]` selector could click a <div> (no-op) and then time out
    // with no source panel at all. Select the interactive form and fail loudly if the fixture
    // stops producing one.
    const j9CitingFact = 'button[data-testid^="dsha-reader-fact-"]'
    // BUG-665: wait explicitly for the interactive citing fact. The previous immediate
    // existence check silently skipped the whole citation assertion when the reader was still
    // rendering, which turned a missing assertion into a green journey.
    await page.waitFor(
      `return Boolean(document.querySelector(${JSON.stringify(j9CitingFact)}))`,
      'J9 citing fact button',
      15_000,
    )
    await page.click(j9CitingFact, 'J9 click citation')
    await page.waitFor(`
      const code = document.querySelector('[data-testid="dsha-reader-src-code"]')
      const hl = code?.querySelector('[data-dsha-src-hl="true"], [data-highlighted="true"]')
      return Boolean(code && code.textContent?.includes('cloud_infra,30000,31280,1280') && (hl || code.textContent?.includes('L2')))
    `, 'J9 citation source highlighted', 30_000)
    await page.reload()
    await page.waitFor(`
      return Boolean(document.querySelector('[data-testid="dsha-home-anchor"]')) &&
        Boolean(document.documentElement.dataset.dshaSurface) &&
        Boolean(document.querySelector('[data-composer-input][contenteditable="true"]') || document.querySelector('[data-testid="dsha-cabinet-panel"]'))
    `, 'J9 hydrated after real Page.reload()', 20_000)
    const afterReloadSurface = await page.evaluate('document.documentElement.dataset.dshaSurface || \'\'', false)
    if (!['lobby', 'matter', 'specialist'].includes(String(afterReloadSurface))) {
      throw new Error(`J9 expected valid dshaSurface after reload, got "${String(afterReloadSurface)}"`)
    }
    journeyResults.push({ id: 'J9', title: 'Reader citation scroll + Page.reload() hydration survival (BUG-397/410/413)', ok: true, detail: `surface=${String(afterReloadSurface)}` })
  }

  // J10 (BUG-395/396/398):
  //   - Brand click from My Team returns to primary Lobby with zero orphan topics
  //   - Alt+Meta+A on primary Lobby refuses to archive primary seat
  //   - Memory Hub panel keeps background `/api/cabinet.state` polling alive
  {
    await page.click('[data-testid="dsha-footer-team"]', 'J10 open My Team')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-cabinet-panel"]\'))', 'J10 My Team open', 10_000)
    const topicsBeforeBrand = Number(await page.evaluate(`(async () => {
      const st = await fetch('api/cabinet.state').then(r => r.json())
      return (st.primaryTopicSessionIds || []).length
    })()`, true))
    await page.click('[data-testid="dsha-brand-name"]', 'J10 click Brand anchor')
    await page.waitFor(`
      return document.documentElement.dataset.dshaSurface === 'lobby' &&
        Boolean(document.querySelector('[data-composer-input][contenteditable="true"]'))
    `, 'J10 Brand click returned to primary Lobby', 15_000)
    await delay(250)
    const topicsAfterBrand = Number(await page.evaluate(`(async () => {
      const st = await fetch('api/cabinet.state').then(r => r.json())
      return (st.primaryTopicSessionIds || []).length
    })()`, true))
    if (topicsAfterBrand !== topicsBeforeBrand) {
      throw new Error(`J10 Brand click spawned orphan topic session (${topicsBeforeBrand} -> ${topicsAfterBrand})`)
    }

    await page.pressShortcut({ code: 'KeyA', key: 'a', primary: true, alt: true })
    await delay(300)
    const primaryIntact = await page.evaluate(`(async () => {
      const st = await fetch('api/cabinet.state').then(r => r.json())
      const p = (st.manifest?.seats || []).find(s => s.primary === true)
      return Boolean(p && !p.disabled && p.currentSessionId && document.documentElement.dataset.dshaSurface === 'lobby')
    })()`, true)
    if (primaryIntact !== true) {
      throw new Error('J10 BUG-396 regression: Alt+Meta+A modified or left primary seat session')
    }

    await page.evaluate(`(() => {
      if (window.__dshaPollCount === undefined) {
        window.__dshaPollCount = 0
        const origFetch = window.fetch.bind(window)
        window.fetch = function(input, init) {
          if (String(input).includes('api/cabinet.state')) window.__dshaPollCount += 1
          return origFetch(input, init)
        }
      }
      window.__dshaPollCount = 0
    })()`, false)
    await page.click('[data-testid="dsha-footer-memory"]', 'J10 navigate to Memory Hub panel')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-memory-hub-panel"]\'))', 'J10 Memory Hub open', 10_000)
    await page.waitFor('return (window.__dshaPollCount || 0) >= 1', 'J10 background /api/cabinet.state polling active on panel', 12_000)
    journeyResults.push({ id: 'J10', title: 'Brand guard, primary Alt+Meta+A protection & panel background polling (BUG-395/396/398)', ok: true, detail: 'brand+lockout+polling' })
  }

  // J11 (Dual-Lens Memory Hub & DREAM Organize): Playbooks lens (FTS5 KB + Skills export) & Organize subview
  {
    await page.click('[data-testid="dsha-memhub-tab-playbooks"]', 'J11 open Memory Hub Playbooks & Knowledge lens')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-memhub-kb-input"]\'))', 'J11 KB search input visible', 10_000)
    await page.evaluate(`(() => {
      const inp = document.querySelector('[data-testid="dsha-memhub-kb-input"]')
      if (!(inp instanceof HTMLInputElement)) return false
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(inp, '口径')
      inp.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`, false)
    await delay(100)
    await page.click('[data-testid="dsha-memhub-kb-search"]', 'J11 run local FTS5 KB search')
    await page.waitFor('return (document.querySelector(\'[data-testid="dsha-memhub-kb-hits"]\')?.textContent || \'\').trim().length > 0', 'J11 KB FTS5 hits rendered', 10_000)

    await page.waitFor('return document.querySelectorAll(\'[data-testid^="dsha-memhub-skill-"]\').length >= 1', 'J11 bundled/learned skill cards rendered', 10_000)
    const skillCount = Number(await page.evaluate('document.querySelectorAll(\'[data-testid^="dsha-memhub-skill-"]\').length', false))
    await page.click('[data-testid="dsha-memhub-skills-export"]', 'J11 trigger desensitized skills export')
    await page.waitFor('return ((document.querySelector(\'[data-testid="dsha-memhub-skills-export-box"] textarea\')?.value) || \'\').includes(\'Exported Cabinet Skills\')', 'J11 desensitized skills export rendered', 10_000)

    await page.click('[data-testid="dsha-memhub-open-dream"]', 'J11 open Background Organize & Recovery view')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-memhub-dream-view"]\'))', 'J11 DREAM view mounted', 10_000)
    await page.click('[data-testid="dsha-memhub-dream-back"]', 'J11 return to Remembered lens')
    await page.waitFor('return Boolean(document.querySelector(\'[data-testid="dsha-memhub-remembered"]\'))', 'J11 Remembered lens mounted', 10_000)
    journeyResults.push({ id: 'J11', title: 'Dual-lens Memory Hub (Playbooks FTS5+Skills & Organize view)', ok: true, detail: `kb=fts5,skills=${skillCount}` })
  }

  // J12 (DSH public-mount + connection-recovery + concurrent double-click single-flight):
  //   - Return to primary Lobby under `/dsh/` sub-path proxy & type an unsent draft
  //   - Forcibly sever /api/remote.mux WebSockets 3 times via `proxy.dropWebSockets()`
  //   - Verify app recovers in-place (`isConnected === true`, `navigations === 0`, unsent draft kept)
  //   - Trigger concurrent double-click on safe Cabinet UI controls & assert zero 409 / unexpected HTTP failures
  {
    await page.click('[data-testid="dsha-home-anchor"]', 'J12 return to Lobby')
    await page.waitFor(`
      return location.pathname.startsWith('/dsh/') &&
        new URL('api/cabinet.state', document.baseURI).pathname === '/dsh/api/cabinet.state' &&
        document.documentElement.dataset.dshaSurface === 'lobby'
    `, 'J12 /dsh/ Lobby active', 15_000)

    // BUG-614: a read-only companion lens owns the bottom band, so a session parked on
    // one comes back without a composer. A user's way back is that lens' footer; the
    // journey takes it, and then demands a composer that is actually PAINTED (the old
    // check only proved the element existed, which a hidden seat would still satisfy).
    await page.evaluate(`(() => {
      const back = document.querySelector('[data-testid="dsha-view-footer-back"] button')
      if (back instanceof HTMLElement) back.click()
      return true
    })()`, false)
    await page.waitFor(`
      const inp = document.querySelector('[data-composer-input][contenteditable="true"]')
      return inp instanceof HTMLElement && inp.getBoundingClientRect().height > 0
    `, 'J12 /dsh/ Lobby composer ready (painted)', 15_000)

    const draftText = 'ws-recovery-unsent-draft-keep'
    const setupDraft = asRecord(await page.evaluate(`(() => {
      const root = document.querySelector('[data-slot="root"]') ?? document.querySelector('#root')?.firstElementChild
      if (!root) return { ok: false, reason: 'missing root element' }
      window.__dshaJ12Root = root
      const inp = document.querySelector('[data-composer-input][contenteditable="true"]')
      if (!(inp instanceof HTMLElement)) return { ok: false, reason: 'missing composer input' }
      inp.focus()
      document.execCommand('selectAll', false)
      document.execCommand('delete', false)
      return { ok: true }
    })()`, false))
    if (setupDraft !== undefined && setupDraft.ok !== true) {
      throw new Error(`J12 draft setup failed: ${JSON.stringify(setupDraft)}`)
    }
    await page.send('Input.insertText', { text: draftText })
    await delay(200)
    await page.waitFor(`
      const inp = document.querySelector('[data-composer-input][contenteditable="true"]')
      return (inp?.innerText || '').includes(${JSON.stringify(draftText)})
    `, 'J12 draft inserted in composer', 8_000)

    page.resetNavigations()
    let upgradesSeen = 0
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const warnStart = page.consoleProblems.length
      const prevUpgrades = proxy.wsUpgradeCount()
      const dropped = proxy.dropWebSockets()
      if (dropped < 1) {
        throw new Error(`J12 attempt ${attempt}: expected at least 1 active proxied WebSocket to drop, got ${dropped}`)
      }
      const wsDeadline = Date.now() + 15_000
      while (proxy.wsUpgradeCount() <= prevUpgrades) {
        if (Date.now() >= wsDeadline) {
          throw new Error(`J12 attempt ${attempt}: WebSocket did not reconnect within 15s (upgrades=${proxy.wsUpgradeCount()})`)
        }
        await delay(150)
      }
      upgradesSeen += 1
      await delay(200)
      const recoveryOk = await page.evaluate(`(async () => {
        await new Promise(r => setTimeout(r, 80))
        const stateRes = await fetch('api/cabinet.state')
        const inp = document.querySelector('[data-composer-input][contenteditable="true"]')
        return {
          connected: Boolean(window.__dshaJ12Root?.isConnected),
          stateOk: stateRes.ok,
          hasDraft: (inp?.innerText || '').includes(${JSON.stringify(draftText)}),
        }
      })()`, true)
      acknowledgeReloadConnectionLoss(page.consoleProblems, warnStart)
      const rec = asRecord(recoveryOk)
      if (rec?.connected !== true || rec.stateOk !== true || rec.hasDraft !== true) {
        throw new Error(`J12 attempt ${attempt} recovery check failed: ${JSON.stringify(recoveryOk)}`)
      }
      if (page.getNavigations() !== 0) {
        throw new Error(`J12 attempt ${attempt} caused unexpected full-page navigation (navigations=${page.getNavigations()})`)
      }
    }

    // Clear the unsent draft; the double-click single-flight claim now lives in the client spec
    // (BUG-1089) — this step only checks that two synchronous depth clicks do not break the surface.
    await page.evaluate(`(() => {
      const inp = document.querySelector('[data-composer-input][contenteditable="true"]')
      if (inp instanceof HTMLElement) {
        inp.focus()
        document.execCommand('selectAll', false)
        document.execCommand('delete', false)
      }
      const toggle = document.querySelector('[data-testid="dsha-input-depth-quick"]')
      if (toggle instanceof HTMLElement) { toggle.click(); toggle.click() }
      return true
    })()`, false)
    await delay(250)
    journeyResults.push({ id: 'J12', title: 'Sub-path /dsh/ + 3× WS drop recovery', ok: true, detail: `prefix=/dsh/,drops=3,reconnects=${upgradesSeen},nav=0` })
  }

  // Let Host flush persistence queues cleanly
  await delay(600)

  const consoleProblems = [...page.consoleProblems]
  const exceptions = [...page.exceptions]
  const failedRequests = filterUnexpectedFailedRequests(page.failedRequests)
  const capturedRequests = [...page.requests]
  let preSettleScreenshot: Buffer | undefined
  if (consoleProblems.length > 0 || exceptions.length > 0 || failedRequests.length > 0) {
    try {
      preSettleScreenshot = await page.captureScreenshot()
    } catch { /* best-effort failure screenshot */ }
  }
  await page.settle()
  page = undefined
  await proxy.close()
  proxy = undefined

  booted.service.kill('SIGTERM')
  await delay(400)
  if (booted.service.exitCode === null && booted.service.signalCode === null) {
    booted.service.kill('SIGKILL')
  }
  booted = undefined

  const diskAudit = verifyFrozenJourneyDiskAndLogs({
    probeHome,
    expectedMatterTitle: MATTER_TITLE,
    expectedMatterStatus: 'archived',
    expectedMemoryBullet: MEMORY_BULLET,
    expectedProposalId: PROPOSAL_ID,
    expectedRoutineId: ROUTINE_ID,
    expectedDeliverableDirName: DELIV_DIR_NAME,
    expectedExactAssistantCalls: 7, // primary (2) + matter (3: timed UQ + handoff + post-decision) + finance routine (1) + intel 1v1 (1)
    expectedMinSessions: 4, // primary chief + matter + finance routine + intel specialist
    requireTurnIntentGuidanceOnStep1: true,
    requireAnswerToPendingQuestion: true,
  })

  const problems = [...diskAudit.problems]
  if (consoleProblems.length > 0) problems.push(`browser consoleProblems (${consoleProblems.length}): ${consoleProblems.join(' | ')}`)
  if (exceptions.length > 0) problems.push(`browser exceptions (${exceptions.length}): ${exceptions.join(' | ')}`)
  if (failedRequests.length > 0) problems.push(`browser failedRequests (${failedRequests.length}): ${failedRequests.join(' | ')}`)

  const report = {
    ok: problems.length === 0,
    journeys: journeyResults,
    consoleProblems: consoleProblems.length,
    exceptions: exceptions.length,
    failedRequests: failedRequests.length,
    disk: diskAudit.summary,
    problems,
  }

  if (problems.length > 0) {
    try {
      const evidence = writeFrozenJourneyFailureEvidence({
        probeHome,
        journeys: journeyResults,
        problems,
        consoleProblems,
        exceptions,
        failedRequests,
        requests: capturedRequests,
        diskSummary: diskAudit.summary,
        ...(preSettleScreenshot !== undefined ? { screenshotPng: preSettleScreenshot } : {}),
      })
      console.error(`failure evidence saved: ${evidence.dir}`)
    } catch { /* never mask the primary verdict */ }
  }

  if (wantJson) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    for (const j of journeyResults) console.log(`  ok   [${j.id}] ${j.title} (${j.detail})`)
    console.log(`  ..   consoleProblems=${report.consoleProblems}, exceptions=${report.exceptions}, failedRequests=${report.failedRequests}, assistantCalls=${String(diskAudit.summary.totalAssistantCalls)}, activeSessions=${String(diskAudit.summary.activeSessions)}, approvalAsks=${String(diskAudit.summary.approvalAsks)}`)
    if (problems.length > 0) {
      for (const p of problems) console.error(`  FAIL ${p}`)
    } else {
      console.log(`frozen-cdp-journeys: ALL ${journeyResults.length} JOURNEYS GREEN (UI + disk + session ledger)`)
    }
  }

  if (problems.length > 0) process.exitCode = 1
} catch (err) {
  const errText = err instanceof Error ? err.stack ?? err.message : String(err)
  console.error(`webui-frozen-journeys: FAIL — ${errText}`)
  if (page !== undefined) {
    let domDiag: string | undefined
    let screenshotPng: Buffer | undefined
    try {
      const evaluated = await page.evaluate(`JSON.stringify({
        title: document.title,
        text: (document.body?.innerText ?? '').slice(0, 1200),
        hasComposer: Boolean(document.querySelector('[data-composer-input][contenteditable="true"]')),
        delegateBtn: document.querySelector('[data-testid="dsha-input-delegate-select"]')?.outerHTML ?? null,
        menuItems: [...document.querySelectorAll('[role="menuitem"], [role="option"]')].map(e => e.textContent),
        testids: [...document.querySelectorAll('[data-testid]')].slice(0, 30).map(e => e.getAttribute('data-testid')),
      })`, false)
      domDiag = typeof evaluated === 'string' ? evaluated : String(evaluated)
      console.error(`dom diag: ${domDiag}`)
    } catch {}
    try {
      screenshotPng = await page.captureScreenshot()
    } catch { /* best-effort failure screenshot */ }
    try {
      const evidence = writeFrozenJourneyFailureEvidence({
        probeHome,
        error: errText,
        journeys: journeyResults,
        consoleProblems: [...page.consoleProblems],
        exceptions: [...page.exceptions],
        failedRequests: [...page.failedRequests],
        requests: [...page.requests],
        ...(domDiag !== undefined ? { domDiag } : {}),
        ...(screenshotPng !== undefined ? { screenshotPng } : {}),
      })
      console.error(`failure evidence saved: ${evidence.dir}`)
    } catch { /* never mask the primary error */ }
    if (page.consoleProblems.length > 0) console.error(`consoleProblems: ${page.consoleProblems.join(' | ')}`)
    if (page.exceptions.length > 0) console.error(`exceptions: ${page.exceptions.join(' | ')}`)
    if (page.failedRequests.length > 0) console.error(`failedRequests: ${page.failedRequests.join(' | ')}`)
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
  if (proxy !== undefined) {
    try { await proxy.close() } catch {}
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

// BUG-670: CDP/Chrome helper handles can outlive the deterministic cleanup above, and this
// entrypoint used to rely on the event loop draining by itself. Keep the harness CLI's exit
// deterministic (like webui-ux-walk.ts): if the loop is still alive 3s after cleanup, exit with
// the verdict; a clean loop still exits immediately because the watchdog is unref'd.
const exitCode = process.exitCode === 1 ? 1 : 0
const exitWatchdog = setTimeout(() => { process.exit(exitCode) }, 3000)
exitWatchdog.unref()
