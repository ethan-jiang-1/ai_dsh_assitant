/**
 * Round-4 R5 host regressions (BUG-806, BUG-807, BUG-808, BUG-809, BUG-810, BUG-811).
 *
 * Each `it()` id is referenced verbatim by the bug card's `## 修好定义` / `## 修复落地`.
 * Every test was observed RED on the pre-fix tree before the corresponding minimal fix.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import FsLocal from '@deepseek-ai/dsh-fs-local'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import {
  LlmAdapter,
  ReasoningEffortId,
  type GenerateOptions,
  type LlmResolvedModelInfo,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMemoryProposal,
  listDreamRuns,
  loadDreamState,
  readDreamJournal,
  loadGrowthProposals,
  loadMemoryProposals,
  recordGrowthNegativeFeedback,
  resolveKnowledgeIngestTarget,
  resolvePrimarySeat,
  saveDreamRun,
  saveDreamStaging,
  saveDreamState,
  saveGrowthProposals,
  saveMemoryProposals,
  type DreamRunRecord,
  type DreamStagingPlan,
  type GrowthProposalRecord,
  type MemoryProposalRecord,
} from 'cabinet-core'
import { DreamCoordinator } from '../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts'
import { CabinetGrowthCoordinator } from '../../packages/dsh-smart-assistant/src/host/growth-coordinator.ts'
import { MemoryWriteFacade } from '../../packages/dsh-smart-assistant/src/host/memory-write-facade.ts'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/host/service.ts'
import { textStreamChunks } from './helpers/real-cabinet-harness.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/round4-r5', import.meta.url))
const tempDirs: string[] = []
const disposers: Array<() => Promise<void> | void> = []

function makeTempDir(prefix: string): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const dir = mkdtempSync(join(TMP_BASE, prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (disposers.length > 0) {
    await disposers.pop()!()
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

const SECRET = 'CONFIDENTIAL_SALARY_FLOOR_7X'
const SEALED_SECRET = 'SEALED_PRIVATE_PLAYBOOK_BODY_9931'

interface R5Host {
  readonly root: string
  readonly dataDir: string
  readonly deskDir: string
  readonly ctx: Context
  readonly host: CabinetHostService
  readonly facade: MemoryWriteFacade
  readonly dream: DreamCoordinator
  readonly llmCalls: Array<{ readonly userText: string }>
}

async function createR5Host(opts: {
  readonly llmOutput?: string | ((callIdx: number, signal: AbortSignal | undefined) => Promise<string> | string)
  readonly idleDebounceMs?: number
} = {}): Promise<R5Host> {
  const root = makeTempDir('r5-host-')
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome
  mkdirSync(deskDir, { recursive: true })

  const ctx = new Context()
  const llmCalls: Array<{ readonly userText: string }> = []
  let callCounter = 0

  await ctx.plugin(FsLocal, { cwd: deskDir })
  await mountAgentLoopTestDependencies(ctx, {
    tools: { mode: 'native' },
    workingDirectory: true,
    systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
  })
  const admKey: string = 'agentDefaultModel'
  ctx.provide(admKey, {
    currentSelection: () => ({ provider: 'mock', model: 'mock-low' }),
  })

  class MockR5Adapter extends LlmAdapter {
    override async resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
      return Promise.resolve({
        provider,
        id: model,
        name: model,
        reasoning: {
          efforts: [
            { id: ReasoningEffortId('low'), name: 'Low' },
            { id: ReasoningEffortId('medium'), name: 'Medium' },
            { id: ReasoningEffortId('high'), name: 'High' },
          ],
        },
      })
    }

    override async *stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
      callCounter += 1
      const usr = options.messages.find(m => m.role === 'user')
      const usrContent = Array.isArray(usr?.content)
        ? (usr.content as ReadonlyArray<{ readonly text?: string }>).map(b => b.text ?? '').join('')
        : ''
      llmCalls.push({ userText: usrContent })
      const raw = typeof opts.llmOutput === 'function'
        ? await opts.llmOutput(callCounter, options.signal ?? undefined)
        : (opts.llmOutput ?? JSON.stringify({ operations: [] }))
      for (const chunk of textStreamChunks(raw)) yield chunk
    }
  }
  ctx.llm.registerAdapter(['mock'], new MockR5Adapter())

  const host = new CabinetHostService(ctx, { dataDir, deskDir })
  const facade = new MemoryWriteFacade(host)
  ctx.provide('cabinetMemoryWrites', facade)
  const dream = new DreamCoordinator(ctx, host, facade, { idleDebounceMs: opts.idleDebounceMs ?? 10 })
  ctx.provide('cabinetDream', dream)

  await facade.whenReady()
  writeFileSync(join(dataDir, 'USER.md'), '# Principal\n- **语言偏好**：始终用中文\n', 'utf8')
  writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), '# Shared\n- **汇报格式**：先给结论\n', 'utf8')

  disposers.push(async () => {
    dream.dispose()
    await ctx.fiber.dispose().catch(() => undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  })

  return { root, dataDir, deskDir, ctx, host, facade, dream, llmCalls }
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

function confidentialPending(): MemoryProposalRecord {
  return createMemoryProposal({
    targetFile: 'USER.md',
    bullet: `**薪酬底线**：${SECRET}`,
    origin: 'user-explicit',
    untrustedContext: false,
    confidentialContext: true,
    attention: 'decision',
    status: 'pending',
    sessionId: 'sess-confidential',
    sourceQuote: `${SECRET} 仅限保密会话`,
    nowIso: '2026-12-21T00:00:00.000Z',
  })
}

function escalationPair(): MemoryProposalRecord[] {
  const ruleA = '以后所有财务复核必须标注暂估税率与现金流口径'
  const ruleB = '今后所有财务复核必须标注暂估税率与现金流口径'
  return [
    createMemoryProposal({
      targetFile: 'USER.md',
      bullet: ruleA,
      origin: 'user-explicit',
      untrustedContext: false,
      confidentialContext: true,
      status: 'applied',
      sessionId: 'sess-conf-a',
      sourceQuote: ruleA,
      nowIso: '2026-12-21T00:00:00.000Z',
    }),
    createMemoryProposal({
      targetFile: 'USER.md',
      bullet: ruleB,
      origin: 'user-explicit',
      untrustedContext: false,
      confidentialContext: true,
      status: 'applied',
      sessionId: 'sess-conf-b',
      sourceQuote: ruleB,
      nowIso: '2026-12-21T00:00:00.000Z',
    }),
  ]
}

describe('Round-4 R5 host: DREAM confidentialContext isolation (BUG-806)', () => {
  it('timing: a host DREAM run keeps confidentialContext proposals out of the LLM prompt across pending → applied', async () => {
    const h = await createR5Host()
    saveMemoryProposals(h.dataDir, [confidentialPending()])

    const first = await h.dream.requestDream('manual', { force: true })
    await first.runPromise
    expect(h.llmCalls).toHaveLength(1)
    expect(h.llmCalls[0]?.userText).not.toContain(SECRET)

    const loaded = loadMemoryProposals(h.dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    saveMemoryProposals(h.dataDir, loaded.value.map(p => ({ ...p, status: 'applied' as const })))

    const second = await h.dream.requestDream('manual', { force: true })
    await second.runPromise
    expect(h.llmCalls).toHaveLength(2)
    expect(h.llmCalls[1]?.userText).not.toContain(SECRET)
  })
})

describe('Round-4 R5 host: sleep escalation confidentiality (BUG-807)', () => {
  it('timing: the host sleep cycle never turns applied confidential memory proposals into shared growth proposals', async () => {
    const h = await createR5Host()
    saveMemoryProposals(h.dataDir, escalationPair())
    const growth = new CabinetGrowthCoordinator(h.ctx, h.host)
    disposers.push(() => { growth.dispose() })

    const generated = await growth.runSleepCycle()
    expect(generated).toHaveLength(0)
    expect(JSON.stringify(loadGrowthProposals(h.dataDir))).not.toContain('财务复核必须标注暂估税率')
  })

  it('timing: a DREAM run does not persist a shared skill proposal from confidential applied memories', async () => {
    const h = await createR5Host()
    saveMemoryProposals(h.dataDir, escalationPair())

    const req = await h.dream.requestDream('manual', { force: true })
    await req.runPromise

    expect(h.llmCalls).toHaveLength(1)
    expect(h.llmCalls[0]?.userText).not.toContain('财务复核必须标注暂估税率')
    expect(JSON.stringify(loadGrowthProposals(h.dataDir))).not.toContain('财务复核必须标注暂估税率')
  })
})

describe('Round-4 R5 host: sleep never reads cabinet-sealed private skills (BUG-808)', () => {
  function writeSealedSkill(h: R5Host, seatId: string, slug: string, secret: string): void {
    const dir = join(h.dataDir, 'advisors', seatId, 'skills', slug)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'SKILL.md'), [
      '---',
      `name: ${slug}`,
      'description: Internal sealed workflow that must never leave the sealed seat.',
      '---',
      '',
      '# Sealed Playbook',
      '',
      `- ${secret}`,
      '',
    ].join('\n'), 'utf8')
  }

  it('value: runSleepCycle never feeds a cabinet-sealed private skill body into shared growth proposals', async () => {
    const h = await createR5Host()
    const sealed = h.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')
    expect(sealed).toBeDefined()
    if (sealed === undefined) return

    const slug = 'sealed-secret-playbook'
    writeSealedSkill(h, sealed.id, slug, SEALED_SECRET)
    recordGrowthNegativeFeedback(h.dataDir, 'skills', slug, 'sealed negative note 5512')
    recordGrowthNegativeFeedback(h.dataDir, 'skills', slug, 'sealed negative note 5512')

    const growth = new CabinetGrowthCoordinator(h.ctx, h.host)
    disposers.push(() => { growth.dispose() })

    // The management-panel listing still exposes it (unchanged contract) …
    expect(growth.listCabinetSkills().some(s => s.slug === slug && s.ownerSeatId === sealed.id)).toBe(true)
    // … but the sleep synthesizer must not read its body.
    const generated = await growth.runSleepCycle()
    expect(generated).toHaveLength(0)
    expect(JSON.stringify(loadGrowthProposals(h.dataDir))).not.toContain(SEALED_SECRET)
  })

  it('representation: a shared skill still yields a sleep patch while the sealed twin is excluded', async () => {
    const h = await createR5Host()
    const sealed = h.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')
    expect(sealed).toBeDefined()
    if (sealed === undefined) return

    const sharedSlug = 'shared-visible-playbook'
    const sharedDir = join(h.dataDir, 'skills', sharedSlug)
    mkdirSync(sharedDir, { recursive: true })
    writeFileSync(join(sharedDir, 'SKILL.md'), [
      '---',
      `name: ${sharedSlug}`,
      'description: Shared workflow visible to the whole cabinet.',
      '---',
      '',
      '# Shared Playbook',
      '',
      '- SHARED_VISIBLE_BODY_1234',
      '',
    ].join('\n'), 'utf8')
    recordGrowthNegativeFeedback(h.dataDir, 'skills', sharedSlug, 'shared negative note')
    recordGrowthNegativeFeedback(h.dataDir, 'skills', sharedSlug, 'shared negative note')

    const sealedSlug = 'sealed-hidden-playbook'
    writeSealedSkill(h, sealed.id, sealedSlug, SEALED_SECRET)
    recordGrowthNegativeFeedback(h.dataDir, 'skills', sealedSlug, 'sealed negative note')
    recordGrowthNegativeFeedback(h.dataDir, 'skills', sealedSlug, 'sealed negative note')

    const growth = new CabinetGrowthCoordinator(h.ctx, h.host)
    disposers.push(() => { growth.dispose() })
    const generated = await growth.runSleepCycle()
    expect(generated.map(g => (g.kind === 'skill' || g.kind === 'prune' ? g.skillSlug : undefined))).toEqual([sharedSlug])
    expect(JSON.stringify(generated)).not.toContain(SEALED_SECRET)
  })

  it('timing: repeated sleep cycles keep the sealed skill excluded while a newly shared skill becomes eligible', async () => {
    const h = await createR5Host()
    const sealed = h.host.getManifest().seats.find(s => s.preset === 'cabinet-sealed')
    expect(sealed).toBeDefined()
    if (sealed === undefined) return

    const slug = 'sealed-repeated-playbook'
    writeSealedSkill(h, sealed.id, slug, SEALED_SECRET)
    recordGrowthNegativeFeedback(h.dataDir, 'skills', slug, 'sealed negative note')
    recordGrowthNegativeFeedback(h.dataDir, 'skills', slug, 'sealed negative note')

    const growth = new CabinetGrowthCoordinator(h.ctx, h.host)
    disposers.push(() => { growth.dispose() })
    expect(await growth.runSleepCycle()).toHaveLength(0)
    expect(await growth.runSleepCycle()).toHaveLength(0)
    expect(JSON.stringify(loadGrowthProposals(h.dataDir))).not.toContain(SEALED_SECRET)

    // Moving the same playbook into the shared skill root makes it a legitimate sleep input.
    const sharedDir = join(h.dataDir, 'skills', slug)
    mkdirSync(sharedDir, { recursive: true })
    writeFileSync(join(sharedDir, 'SKILL.md'), [
      '---',
      `name: ${slug}`,
      'description: Shared workflow visible to the whole cabinet.',
      '---',
      '',
      '# Shared Playbook',
      '',
      '- SHARED_NOW_VISIBLE_5678',
      '',
    ].join('\n'), 'utf8')
    const generated = await growth.runSleepCycle()
    expect(generated.some(g => (g.kind === 'skill' || g.kind === 'prune') && g.skillSlug === slug)).toBe(true)
  })
})

describe('Round-4 R5 host: pending knowledge confirm keeps supersede (BUG-809)', () => {
  async function seedPendingSupersede(h: R5Host): Promise<{
    readonly growth: CabinetGrowthCoordinator
    readonly dir: string
    readonly id: string
  }> {
    const primary = resolvePrimarySeat(h.host.getManifest())
    expect(primary).toBeDefined()
    if (primary === undefined) throw new Error('no primary seat')
    const target = resolveKnowledgeIngestTarget({ dataDir: h.dataDir, scope: 'shared' })
    expect(target.ok).toBe(true)
    if (!target.ok) throw new Error(target.error)
    const dir = target.target.dir
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'quarterly-report.md'), '# Q1 report\nOLD_VERSION_1111\n', 'utf8')

    const srcDir = join(h.root, 'inbox')
    mkdirSync(srcDir, { recursive: true })
    const newSrc = join(srcDir, 'quarterly-report-v2.md')
    writeFileSync(newSrc, '# Q1 report v2\nNEW_VERSION_2222\n', 'utf8')

    const growth = new CabinetGrowthCoordinator(h.ctx, h.host)
    disposers.push(() => { growth.dispose() })
    const ingested = await growth.ingestKnowledgeFile({
      sourceAbsPath: newSrc,
      fileName: 'quarterly-report-v2.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/quarterly-report-v2.md',
      callerSeat: primary,
      scope: 'shared',
      classification: 'internal',
      confirm: false,
    })
    expect(ingested.ok).toBe(true)
    if (!ingested.ok) throw new Error(ingested.error)
    expect(ingested.status).toBe('pending')
    expect(ingested.proposal.supersededRelPath).toBe('quarterly-report.md')
    return { growth, dir, id: ingested.proposal.id }
  }

  it('value: confirming a pending knowledge proposal archives the superseded stem sibling', async () => {
    const h = await createR5Host()
    const { growth, dir, id } = await seedPendingSupersede(h)

    const confirmed = await growth.resolveProposal(id, 'confirm')
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return
    expect(confirmed.record.status).toBe('applied')
    expect(existsSync(join(dir, 'quarterly-report.md'))).toBe(false)
    expect(readdirSync(dir)).toContain('quarterly-report-v2.md')
    expect(existsSync(join(dir, '.archive'))).toBe(true)
    expect(confirmed.record.kind).toBe('knowledge')
    if (confirmed.record.kind !== 'knowledge') return
    expect(confirmed.record.supersededRelPath).toBe('quarterly-report.md')
    expect(confirmed.record.archivedRelPath).toBeDefined()
    expect(confirmed.record.archivedRelPath?.includes('.archive/')).toBe(true)
  })

  it('representation: confirm honors edits.supersedeOld=false and clears the stale supersede claim', async () => {
    const h = await createR5Host()
    const { growth, dir, id } = await seedPendingSupersede(h)

    const confirmed = await growth.resolveProposal(id, 'confirm', { supersedeOld: false })
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return
    expect(existsSync(join(dir, 'quarterly-report.md'))).toBe(true)
    expect(existsSync(join(dir, '.archive'))).toBe(false)
    expect(confirmed.record.kind).toBe('knowledge')
    if (confirmed.record.kind !== 'knowledge') return
    expect(confirmed.record.supersededRelPath).toBeUndefined()
    expect(confirmed.record.archivedRelPath).toBeUndefined()
  })

  it('timing: pending → confirm archives the old version exactly once and a second confirm is refused', async () => {
    const h = await createR5Host()
    const { growth, dir, id } = await seedPendingSupersede(h)

    const confirmed = await growth.resolveProposal(id, 'confirm')
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return
    const archiveEntries = readdirSync(join(dir, '.archive'))
    expect(archiveEntries).toHaveLength(1)

    const again = await growth.resolveProposal(id, 'confirm')
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.statusCode).toBe(409)
    expect(readdirSync(join(dir, '.archive'))).toHaveLength(1)
  })
})

describe('Round-4 R5 host: coalesced auto pending re-evaluates due gate (BUG-810)', () => {
  async function gatedHost(): Promise<{ readonly h: R5Host; readonly release: () => void }> {
    let release: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const h = await createR5Host({
      idleDebounceMs: 10,
      llmOutput: async (n) => {
        if (n === 1) await gate
        return JSON.stringify({ operations: [] })
      },
    })
    return { h, release: () => release?.() }
  }

  it('value: an idle request coalesced during an active run is re-evaluated and dropped (no second LLM call)', async () => {
    const { h, release } = await gatedHost()
    const r1 = await h.dream.requestDream('manual', { force: true })
    expect(r1.started).toBe(true)
    await waitFor(() => h.llmCalls.length === 1)

    const r2 = await h.dream.requestDream('idle')
    expect(r2.queued).toBe(true)
    release()
    await r1.runPromise
    await waitFor(() => {
      const s = loadDreamState(h.dataDir)
      return s.kind === 'ok' && s.value.pendingRequest === undefined
    })
    await new Promise(resolve => setTimeout(resolve, 40))

    expect(h.llmCalls).toHaveLength(1)
    expect(listDreamRuns(h.dataDir)).toHaveLength(1)
  })

  it('representation: a queued manual request survives a coalesced idle and still runs after the active run', async () => {
    const { h, release } = await gatedHost()
    const r1 = await h.dream.requestDream('manual', { force: true })
    expect(r1.started).toBe(true)
    await waitFor(() => h.llmCalls.length === 1)

    const queuedManual = await h.dream.requestDream('manual')
    expect(queuedManual.queued).toBe(true)
    const queuedIdle = await h.dream.requestDream('idle')
    expect(queuedIdle.queued).toBe(true)

    release()
    await r1.runPromise
    await waitFor(() => h.llmCalls.length === 2)
    await waitFor(() => loadDreamState(h.dataDir).kind === 'ok'
      && (loadDreamState(h.dataDir) as { kind: 'ok'; value: { activeRunId?: string } }).value.activeRunId === undefined)

    const runs = listDreamRuns(h.dataDir)
    expect(runs).toHaveLength(2)
    expect(runs.filter(r => r.trigger === 'manual')).toHaveLength(2)
  })

  it('timing: a persisted idle pendingRequest is re-evaluated against the due gate instead of short-circuiting it', async () => {
    const h = await createR5Host()
    const first = await h.dream.requestDream('manual', { force: true })
    await first.runPromise
    expect(h.llmCalls).toHaveLength(1)

    const st = loadDreamState(h.dataDir)
    expect(st.kind).toBe('ok')
    if (st.kind !== 'ok') return
    saveDreamState(h.dataDir, {
      ...st.value,
      pendingRequest: { requestId: 'req-idle-stale', requestedAt: new Date().toISOString(), trigger: 'idle' },
      updatedAt: new Date().toISOString(),
    })

    const r = await h.dream.requestDream('idle')
    expect(r.skipped).toBe(true)
    expect(r.ok ? r.reason : undefined).toBe('fingerprint_unchanged')
    expect(h.llmCalls).toHaveLength(1)
    const after = loadDreamState(h.dataDir)
    expect(after.kind).toBe('ok')
    if (after.kind === 'ok') expect(after.value.pendingRequest).toBeUndefined()
  })

  it('representation: an auto pendingRequest that is still due after re-evaluation runs', async () => {
    const h = await createR5Host()
    const first = await h.dream.requestDream('manual', { force: true })
    await first.runPromise
    expect(h.llmCalls).toHaveLength(1)

    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n- **语言偏好**：始终用中文\n- **新规则**：先给结论\n', 'utf8')
    const st = loadDreamState(h.dataDir)
    expect(st.kind).toBe('ok')
    if (st.kind !== 'ok') return
    saveDreamState(h.dataDir, {
      ...st.value,
      lastDeepRunAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
      pendingRequest: { requestId: 'req-idle-due', requestedAt: new Date().toISOString(), trigger: 'idle' },
      updatedAt: new Date().toISOString(),
    })

    const r = await h.dream.requestDream('idle')
    expect(r.started).toBe(true)
    await r.runPromise
    expect(h.llmCalls).toHaveLength(2)
  })

  it('timing: a manual force request queued during an active run still runs after the active run (BUG-1103)', async () => {
    const { h, release } = await gatedHost()
    const r1 = await h.dream.requestDream('manual', { force: true })
    expect(r1.started).toBe(true)
    await waitFor(() => h.llmCalls.length === 1)

    const queued = await h.dream.requestDream('manual', { force: true })
    expect(queued.queued).toBe(true)
    const pendingState = loadDreamState(h.dataDir)
    expect(pendingState.kind).toBe('ok')
    if (pendingState.kind === 'ok') expect(pendingState.value.pendingRequest?.force).toBe(true)

    release()
    await r1.runPromise
    await waitFor(() => h.llmCalls.length === 2)
    await waitFor(() => {
      const s = loadDreamState(h.dataDir)
      return s.kind === 'ok' && s.value.pendingRequest === undefined && s.value.activeRunId === undefined
    })
    expect(listDreamRuns(h.dataDir)).toHaveLength(2)
    const starts = readDreamJournal(h.dataDir).filter(e => e.kind === 'run_started').map(e => e.detail ?? '')
    expect(starts).toHaveLength(2)
    expect(starts[1]).toContain('reason=manual_requested')
  }, 30_000)
})

describe('DREAM optional growth supersede persistence (BUG-1102)', () => {
  it('a DREAM publish supersedes prior optional growth proposals even when no new growth is published (BUG-1102)', async () => {
    const h = await createR5Host()
    const old: GrowthProposalRecord = {
      id: 'gp-old-optional-1102',
      kind: 'rule',
      origin: 'sleep-align',
      status: 'pending',
      attention: 'optional',
      dreamRunId: 'old-run-1102',
      opKey: 'k-old-1102',
      createdAt: '2026-12-01T00:00:00.000Z',
      targetScope: 'shared',
      title: '旧可选提案',
      summary: '旧',
      untrustedContext: false,
      targetFile: 'shared/MEMORY.md',
      lineText: '旧内容',
    }
    const decision: GrowthProposalRecord = { ...old, id: 'gp-decision-1102', attention: 'decision', dreamRunId: 'old-decision-run', opKey: 'k-decision-1102' }
    const applied: GrowthProposalRecord = { ...old, id: 'gp-applied-1102', status: 'applied', attention: 'decision', dreamRunId: 'old-applied-run', opKey: 'k-applied-1102' }
    saveGrowthProposals(h.dataDir, [old, decision, applied])
    const req = await h.dream.requestDream('manual', { force: true })
    await req.runPromise
    const loaded = loadGrowthProposals(h.dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    expect(loaded.value.find(p => p.id === old.id)?.status).toBe('superseded')
    expect(loaded.value.find(p => p.id === decision.id)?.status).toBe('pending')
    expect(loaded.value.find(p => p.id === applied.id)?.status).toBe('applied')
  }, 30_000)
})

describe('Round-4 R5 host: invalid DREAM output does not advance the source watermark (BUG-811)', () => {
  it('value: invalid DREAM JSON does not advance lastSourceFingerprint and a manual retry without force runs again', async () => {
    let calls = 0
    const h = await createR5Host({
      llmOutput: () => (++calls === 1 ? 'this is not json at all' : JSON.stringify({ operations: [] })),
    })
    const r1 = await h.dream.requestDream('manual', { force: true })
    await r1.runPromise
    const s1 = loadDreamState(h.dataDir)
    expect(s1.kind).toBe('ok')
    if (s1.kind !== 'ok') return
    expect(s1.value.lastDeepRunAt).toBeDefined()
    expect(s1.value.lastSourceFingerprint).toBeUndefined()

    const r2 = await h.dream.requestDream('manual')
    expect(r2.started).toBe(true)
    await r2.runPromise
    expect(h.llmCalls).toHaveLength(2)

    const s2 = loadDreamState(h.dataDir)
    expect(s2.kind).toBe('ok')
    if (s2.kind !== 'ok') return
    expect(s2.value.lastSourceFingerprint).toBeDefined()

    const r3 = await h.dream.requestDream('manual')
    expect(r3.skipped).toBe(true)
    expect(r3.ok ? r3.reason : undefined).toBe('unchanged_since_last_run')
  })

  it('representation: empty, non-JSON and operations-less outputs all keep the watermark while valid JSON advances it', async () => {
    for (const bad of ['', 'not json', '{"ops":[]}', '[]', '{"operations":"nope"}']) {
      let calls = 0
      const h = await createR5Host({ llmOutput: () => (++calls === 1 ? bad : JSON.stringify({ operations: [] })) })
      const r = await h.dream.requestDream('manual', { force: true })
      await r.runPromise
      const s = loadDreamState(h.dataDir)
      expect(s.kind).toBe('ok')
      if (s.kind !== 'ok') continue
      expect(s.value.lastSourceFingerprint).toBeUndefined()
    }

    const valid = await createR5Host({ llmOutput: JSON.stringify({ operations: [] }) })
    const r = await valid.dream.requestDream('manual', { force: true })
    await r.runPromise
    const s = loadDreamState(valid.dataDir)
    expect(s.kind).toBe('ok')
    if (s.kind === 'ok') expect(s.value.lastSourceFingerprint).toBeDefined()
  })

  it('timing: invalid JSON keeps the cooldown anchor so idle says auto_cooldown_24h and becomes due after the interval', async () => {
    let calls = 0
    const h = await createR5Host({
      llmOutput: () => (++calls === 1 ? 'this is not json at all' : JSON.stringify({ operations: [] })),
    })
    const r1 = await h.dream.requestDream('manual', { force: true })
    await r1.runPromise

    const idle = await h.dream.requestDream('idle')
    expect(idle.skipped).toBe(true)
    expect(idle.ok ? idle.reason : undefined).toBe('auto_cooldown_24h')
    expect(h.llmCalls).toHaveLength(1)

    const st = loadDreamState(h.dataDir)
    expect(st.kind).toBe('ok')
    if (st.kind !== 'ok') return
    saveDreamState(h.dataDir, {
      ...st.value,
      lastDeepRunAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date().toISOString(),
    })
    const aged = await h.dream.requestDream('idle')
    expect(aged.started).toBe(true)
    await aged.runPromise
    expect(h.llmCalls).toHaveLength(2)
  })

  it('timing: a staging resume of an invalid-output plan still does not advance the source watermark', async () => {
    const h = await createR5Host()
    const nowIso = new Date().toISOString()
    const runId = 'drm-r5-811-resume'
    const run: DreamRunRecord = {
      version: 1,
      runId,
      trigger: 'manual',
      status: 'interrupted',
      stage: 'publish',
      createdAt: nowIso,
      updatedAt: nowIso,
      attempts: { model: 1, restart: 0 },
      lease: { owner: 'crashed-owner', generation: 1, expiresAt: nowIso },
      sourceFingerprint: 'fp-resume-invalid',
      checkpoint: 'staging_ready',
      error: { code: 'INTERNAL_ERROR', message: 'simulated crash at staging' },
    }
    const plan: DreamStagingPlan = {
      version: 1,
      runId,
      sourceFingerprint: 'fp-resume-invalid',
      createdAt: nowIso,
      degraded: true,
      modelOutputValid: false,
      memoryOps: [],
      growthProposals: [],
      conflicts: [],
      autoCleans: [],
    }
    saveDreamRun(h.dataDir, run)
    saveDreamStaging(h.dataDir, plan)

    const resumed = await h.dream.requestDream('manual', { force: true })
    expect(resumed.started).toBe(true)
    expect(resumed.ok ? resumed.reason : undefined).toBe('resumed_from_staging')
    await resumed.runPromise

    const s = loadDreamState(h.dataDir)
    expect(s.kind).toBe('ok')
    if (s.kind !== 'ok') return
    expect(s.value.lastSourceFingerprint).toBeUndefined()
    expect(h.llmCalls).toHaveLength(0)
  })
})

describe('Round-5 S8 BUG-880 timing: DREAM reports its published growth proposal ids', () => {
  it('a growth-only DREAM run reports the published growthProposalIds (no shadowed array)', async () => {
    const h = await createR5Host()
    saveMemoryProposals(h.dataDir, [
      createMemoryProposal({
        targetFile: 'USER.md',
        bullet: '今后所有周报必须先写三行结论再附风险表格',
        sourceQuote: '今后所有周报必须先写三行结论再附风险表格',
        origin: 'user-explicit', sourceKind: 'user_chat', status: 'applied', untrustedContext: false,
        sessionId: 'sess-sleep-a', nowIso: '2026-12-01T10:00:00Z',
      }),
      createMemoryProposal({
        targetFile: 'USER.md',
        bullet: '以后每次写周报必须先写三行结论再附风险表格',
        sourceQuote: '以后每次写周报必须先写三行结论再附风险表格',
        origin: 'user-explicit', sourceKind: 'user_chat', status: 'applied', untrustedContext: false,
        sessionId: 'sess-sleep-b', nowIso: '2026-12-05T10:00:00Z',
      }),
    ])
    const req = await h.dream.requestDream('manual', { force: true })
    await req.runPromise
    const runs = listDreamRuns(h.dataDir)
    expect(runs.some(r => (r.result?.growthProposalIds.length ?? 0) > 0)).toBe(true)
  })
})
