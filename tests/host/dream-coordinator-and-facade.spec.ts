/**
 * Slice D3 host & fault-injection test matrix:
 * 1. 8-breakpoint crash recovery (enqueue / gather / model / staging resume / publish idempotency /
 *    clear-pending / 3-branch apply recovery / needs_attention dual terminal exits)
 * 2. Corrupt `shared/dream/state.json` quarantine & `rebuild-index`
 * 3. Long-horizon arbitrary-order line-level Undo + `needs_attention` non-clobber escalation
 * 4. 3-tier model fallback (`live -> modelProfile -> agentDefaultModel`) + low reasoning & `maxTokens >= 2048`
 * 5. Input isolation negative controls (`cabinet-sealed` primary, specialist private `MEMORY.md`, untrusted, `hits` non-self-trigger)
 * 6. Dual-bucket isolation (10 DREAM cycles supersede `optional` without evicting `decision` or active `applied` provenance)
 * 7. HMR `dispose()` AbortSignal & stale UUID lease fencing
 * 8. Authenticated HTTP routes (`/api/cabinet.dream`, `/api/cabinet.memory-item`, `/api/cabinet.state` budget/status)
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  loadConflicts,
  loadDreamRun,
  loadGrowthProposals,
  loadDreamStaging,
  loadDreamState,
  loadMemoryApply,
  loadMemoryProposals,
  recordGrowthHit,
  recordGrowthNegativeFeedback,
  saveConflicts,
  saveDreamRun,
  saveDreamStaging,
  saveDreamState,
  saveMemoryApply,
  saveMemoryProposals,
  sha256TextHex,
  writeDreamSnapshot,
  type DreamRunRecord,
  type DreamStagingPlan,
  type MemoryApplyRecord,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { DreamCoordinator, type DreamCoordinatorOptions } from '../../packages/dsh-smart-assistant/src/host/dream-coordinator.ts'
import { MemoryWriteFacade } from '../../packages/dsh-smart-assistant/src/host/memory-write-facade.ts'
import { handleConflict, handleMemoryItem, handleMemoryProposal } from '../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'
import { handleDream } from '../../packages/dsh-smart-assistant/src/host/routes/dream-routes.ts'
import { handleGetState } from '../../packages/dsh-smart-assistant/src/host/routes/state-route.ts'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/host/service.ts'
import { textStreamChunks } from './helpers/real-cabinet-harness.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/dream-d3', import.meta.url))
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

interface MockLlmCall {
  readonly provider: string
  readonly model: string
  readonly maxTokens?: number
  readonly reasoningEffort?: string
  readonly systemText: string
  readonly userText: string
}

async function createMinimalDreamContext(opts: {
  readonly rootDir?: string
  readonly llmOutput?: string | ((callIdx: number, signal: AbortSignal) => Promise<string> | string)
  readonly llmFail?: boolean
  readonly defaultModel?: { readonly provider: string; readonly model: string }
  readonly dreamOptions?: DreamCoordinatorOptions
} = {}) {
  const root = opts.rootDir ?? makeTempDir('dream-host-')
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = dshHome

  const ctx = new Context()
  const llmCalls: MockLlmCall[] = []
  let callCounter = 0

  mkdirSync(deskDir, { recursive: true })
  await ctx.plugin(FsLocal, { cwd: deskDir })
  await mountAgentLoopTestDependencies(ctx, {
    tools: { mode: 'native' },
    workingDirectory: true,
    systemPrompt: { personaPrefix: '', includeRuntimeContext: false },
  })
  if (opts.defaultModel !== undefined) {
    const admKey: string = 'agentDefaultModel'
    ctx.provide(admKey, {
      currentSelection: () => opts.defaultModel,
    })
  }

  class MockDreamAdapter extends LlmAdapter {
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
      llmCalls.push({
        provider: options.provider,
        model: options.model,
        ...(typeof options.maxTokens === 'number' ? { maxTokens: options.maxTokens } : {}),
        ...(typeof options.reasoningEffort === 'string' ? { reasoningEffort: options.reasoningEffort } : {}),
        systemText: options.system ?? '',
        userText: usrContent,
      })
      if (opts.llmFail === true) {
        throw new Error('simulated LLM failure')
      }
      const raw = typeof opts.llmOutput === 'function'
        ? await opts.llmOutput(callCounter, options.signal ?? new AbortController().signal)
        : (opts.llmOutput ?? JSON.stringify({ operations: [] }))
      for (const chunk of textStreamChunks(raw)) yield chunk
    }
  }

  ctx.llm.registerAdapter(['mock', 'deepseek-official'], new MockDreamAdapter())

  const host = new CabinetHostService(ctx, { dataDir, deskDir })
  const facade = new MemoryWriteFacade(host)
  ctx.provide('cabinetMemoryWrites', facade)
  const dream = new DreamCoordinator(ctx, host, facade, {
    idleDebounceMs: 10,
    ...opts.dreamOptions,
  })
  ctx.provide('cabinetDream', dream)

  disposers.push(async () => {
    dream.dispose()
    await ctx.fiber.dispose().catch(() => undefined)
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
  })

  return { root, dshHome, dataDir, deskDir, ctx, host, facade, dream, llmCalls }
}

function makeFakeRoster() {
  return {
    getActiveDispatches: () => [],
    getDispatches: () => [],
    getDispatchesError: () => undefined,
    getInboxArrivals: () => [],
    getIgnoredInboxFiles: () => [],
    getReconcileError: () => undefined,
    getRoutines: () => [],
  }
}

describe('Slice D3: MemoryWriteFacade & DreamCoordinator fault-tolerant host orchestration', () => {
  it('recovers across all 8 crash breakpoints, skips LLM on staging resume, and runs 3-branch apply recovery', async () => {
    const root = makeTempDir('d3-8bp-')
    const dshHome = join(root, 'dsh-home')
    const dataDir = join(dshHome, 'cabinet')

    // Phase A: seed initial files and create crash artifacts for enqueue / gather / model / apply 3 branches
    {
      const h1 = await createMinimalDreamContext({
        rootDir: root,
        defaultModel: { provider: 'mock', model: 'mock-low' },
      })
      await h1.facade.whenReady()
      writeFileSync(join(dataDir, 'USER.md'), '# Principal\n- **语言偏好**：始终用中文\n', 'utf8')
      writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), '# Shared\n- **汇报格式**：先给结论\n', 'utf8')

      // Breakpoint 1 (enqueue) + Breakpoint 2/3 (gather / model running runs interrupted)
      saveDreamState(dataDir, {
        version: 1,
        generation: 1,
        updatedAt: '2026-12-15T00:00:00.000Z',
        activeRunId: 'drm-crashed-model',
        pendingRequest: {
          requestId: 'req-enqueue-bp',
          requestedAt: '2026-12-15T00:00:00.000Z',
          trigger: 'manual',
          reason: 'crash-bp-enqueue',
        },
      })
      saveDreamRun(dataDir, {
        version: 1,
        runId: 'drm-crashed-gather',
        trigger: 'idle',
        status: 'running',
        stage: 'gather',
        createdAt: '2026-12-15T00:00:00.000Z',
        updatedAt: '2026-12-15T00:00:00.000Z',
        attempts: { model: 0, restart: 0 },
        lease: { owner: 'dead-fiber-1', generation: 1, expiresAt: '2026-12-15T01:00:00.000Z' },
        sourceFingerprint: 'fp-1',
      })
      saveDreamRun(dataDir, {
        version: 1,
        runId: 'drm-crashed-model',
        trigger: 'manual',
        status: 'running',
        stage: 'model',
        createdAt: '2026-12-15T00:01:00.000Z',
        updatedAt: '2026-12-15T00:01:00.000Z',
        attempts: { model: 1, restart: 0 },
        lease: { owner: 'dead-fiber-1', generation: 1, expiresAt: '2026-12-15T01:00:00.000Z' },
        sourceFingerprint: 'fp-2',
      })

      // Breakpoint 7 (apply 3-branch crash recovery):
      const userBefore = '# Principal\n- **语言偏好**：始终用中文\n'
      const userSnap = writeDreamSnapshot(dataDir, userBefore)
      const userIntended = '# Principal\n- **语言偏好**：始终用中文\n- **沟通节奏**：先看结论\n'

      // Branch 1: currentHash === beforeHash -> disk never written -> aborted/reverted
      saveMemoryApply(dataDir, {
        version: 1,
        opId: 'op-bp-before',
        sourceKind: 'manual_edit',
        targetFile: 'USER.md',
        status: 'intent',
        beforeHash: sha256TextHex(userBefore),
        afterHash: sha256TextHex(userIntended),
        beforeSnapshot: userSnap.relPath,
        linePatch: { insertedLines: ['- **沟通节奏**：先看结论'], removedLines: [] },
        createdAt: '2026-12-15T00:02:00.000Z',
        updatedAt: '2026-12-15T00:02:00.000Z',
      })

      // Branch 2: currentHash === afterHash -> disk written before crash -> committed + finalize linked proposal
      const sharedBefore = '# Shared\n- **汇报格式**：先给结论\n'
      const sharedSnap = writeDreamSnapshot(dataDir, sharedBefore)
      const sharedIntended = '# Shared\n- **汇报格式**：先给结论\n- **核算口径**：扣非口径\n'
      writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), sharedIntended, 'utf8')
      const linkedProp = createMemoryProposal({
        targetFile: 'shared/MEMORY.md',
        bullet: '**核算口径**：扣非口径',
        origin: 'user-explicit',
        untrustedContext: false,
        status: 'pending',
        sessionId: 'sess-bp',
      })
      saveMemoryProposals(dataDir, [linkedProp])
      saveMemoryApply(dataDir, {
        version: 1,
        opId: 'op-bp-after',
        proposalId: linkedProp.id,
        sourceKind: 'manual_edit',
        targetFile: 'shared/MEMORY.md',
        status: 'intent',
        beforeHash: sha256TextHex(sharedBefore),
        afterHash: sha256TextHex(sharedIntended),
        beforeSnapshot: sharedSnap.relPath,
        linePatch: { insertedLines: ['- **核算口径**：扣非口径'], removedLines: [] },
        createdAt: '2026-12-15T00:03:00.000Z',
        updatedAt: '2026-12-15T00:03:00.000Z',
      })

      // Branch 3: currentHash matches neither beforeHash nor afterHash -> needs_attention
      const driftBefore = '# Drift\n- 原始条目\n'
      const driftSnap = writeDreamSnapshot(dataDir, driftBefore)
      const driftIntended = '# Drift\n- 原始条目\n- DREAM 建议条目\n'
      const driftCurrent = '# Drift\n- 原始条目\n- 人工同时修改条目\n'
      writeFileSync(join(dataDir, 'advisors', 'chief', 'MEMORY.md'), driftCurrent, 'utf8')
      saveMemoryApply(dataDir, {
        version: 1,
        opId: 'op-bp-drift',
        sourceKind: 'dream_apply',
        targetFile: 'advisors/chief/MEMORY.md',
        status: 'intent',
        beforeHash: sha256TextHex(driftBefore),
        afterHash: sha256TextHex(driftIntended),
        beforeSnapshot: driftSnap.relPath,
        linePatch: { insertedLines: ['- DREAM 建议条目'], removedLines: [] },
        createdAt: '2026-12-15T00:04:00.000Z',
        updatedAt: '2026-12-15T00:04:00.000Z',
      })
    }

    // Phase B: Restart -> verify boot recovery & both terminal exits for needs_attention
    {
      const h2 = await createMinimalDreamContext({
        rootDir: root,
        defaultModel: { provider: 'mock', model: 'mock-low' },
        llmOutput: JSON.stringify({
          operations: [{
            targetFile: 'USER.md',
            operation: 'append',
            bullet: '**沟通风格**：结论先行，附带依据',
            evidence: ['始终用中文'],
            reason: 'Clarify primary preference',
          }],
        }),
      })
      await h2.facade.whenReady()

      // Verify gather/model crashed runs became `interrupted`
      const rGather = loadDreamRun(dataDir, 'drm-crashed-gather')
      const rModel = loadDreamRun(dataDir, 'drm-crashed-model')
      expect(rGather.kind === 'ok' && rGather.value.status).toBe('interrupted')
      expect(rModel.kind === 'ok' && rModel.value.status).toBe('interrupted')

      // Verify 3-branch apply recovery
      const aBefore = loadMemoryApply(dataDir, 'op-bp-before')
      const aAfter = loadMemoryApply(dataDir, 'op-bp-after')
      const aDrift = loadMemoryApply(dataDir, 'op-bp-drift')
      expect(aBefore.kind === 'ok' && aBefore.value.status).toBe('reverted')
      expect(aAfter.kind === 'ok' && aAfter.value.status).toBe('committed')
      expect(aDrift.kind === 'ok' && aDrift.value.status).toBe('needs_attention')

      // Linked proposal finalized when afterHash matched
      const propsAfterBoot = loadMemoryProposals(dataDir)
      expect(propsAfterBoot.kind === 'ok' && propsAfterBoot.value[0]?.status).toBe('applied')

      // Resolve needs_attention terminal exit 1: resolved_reapplied
      const resolved = await h2.facade.resolveNeedsAttention('op-bp-drift', 'resolved_reapplied')
      expect(resolved.ok).toBe(true)
      const chiefDisk = readFileSync(join(dataDir, 'advisors', 'chief', 'MEMORY.md'), 'utf8')
      expect(chiefDisk).toContain('人工同时修改条目')
      expect(chiefDisk).toContain('DREAM 建议条目')

      // Enqueued `req-enqueue-bp` picked up on requestDream('startup')
      const reqOutcome = await h2.dream.requestDream('startup')
      expect(reqOutcome.started).toBe(true)
      const doneRun = await reqOutcome.runPromise
      expect(doneRun?.requestId).toBe('req-enqueue-bp')
      expect(doneRun?.status).toBe('completed')

      // Clear-pending breakpoint verified: pendingRequest cleared
      const postState = loadDreamState(dataDir)
      expect(postState.kind === 'ok' && postState.value.pendingRequest).toBeUndefined()
    }

    // Phase C: Breakpoint 4 (staging crash) & Breakpoint 5 (partial publish idempotency)
    {
      let crashedAtStaging = false
      let capturedStaging: { readonly run: DreamRunRecord; readonly plan: DreamStagingPlan } | undefined
      const h3 = await createMinimalDreamContext({
        rootDir: root,
        defaultModel: { provider: 'mock', model: 'mock-low' },
        llmOutput: JSON.stringify({
          operations: [{
            targetFile: 'USER.md',
            operation: 'append',
            bullet: '**断点恢复**：支持 staging 免重调',
            evidence: ['始终用中文'],
            reason: 'Test staging resume',
          }],
        }),
        dreamOptions: {
          onStageCheckpoint: (stage, run) => {
            if (stage === 'publish' && !crashedAtStaging) {
              crashedAtStaging = true
              const staged = loadDreamStaging(dataDir, run.runId)
              if (staged.kind === 'ok') capturedStaging = { run, plan: staged.value }
              throw new Error('simulated process crash at staging')
            }
          },
        },
      })
      const req = await h3.dream.requestDream('manual', { force: true })
      await req.runPromise
      expect(h3.llmCalls.length).toBe(1)

      // The in-process error handler marks the run failed and clears its staging; replay the
      // on-disk state a real process death (before that handler could run) would leave behind:
      // run still `running`, staging immutable plan still present.
      expect(capturedStaging).toBeDefined()
      if (capturedStaging === undefined) return
      saveDreamStaging(dataDir, capturedStaging.plan)
      saveDreamRun(dataDir, { ...capturedStaging.run, status: 'running' })
      const stagedRun = listDreamRuns(dataDir).find(r => r.runId === capturedStaging?.run.runId)!
      expect(loadDreamStaging(dataDir, stagedRun.runId).kind).toBe('ok')
      // Simulate mid-publish partial write: pre-write one matching opKey proposal into memory-proposals.json
      const plan = (loadDreamStaging(dataDir, stagedRun.runId) as { readonly kind: 'ok'; readonly value: DreamStagingPlan }).value
      const existingProps = loadMemoryProposals(dataDir)
      const op = plan.memoryOps[0]!
      saveMemoryProposals(dataDir, [
        ...(existingProps.kind === 'ok' ? existingProps.value : []),
        createMemoryProposal({
          targetFile: op.targetFile,
          bullet: op.bullet,
          origin: 'reflection',
          untrustedContext: false,
          status: 'pending',
          sessionId: stagedRun.runId,
          attention: 'optional',
          dreamRunId: stagedRun.runId,
          opKey: op.opKey,
        }),
      ])
      // Mark run interrupted as boot recovery would do
      saveDreamRun(dataDir, { ...stagedRun, status: 'interrupted', stage: 'publish', checkpoint: 'staging_ready' })

      // Phase D: Restart and resume -> MUST skip LLM (0 LLM calls) and NOT duplicate the already-published proposal!
      const h4 = await createMinimalDreamContext({
        rootDir: root,
        defaultModel: { provider: 'mock', model: 'mock-low' },
      })
      const resumed = await h4.dream.requestDream('startup')
      expect(resumed.ok).toBe(true)
      if (!resumed.ok) return
      expect(resumed.reason).toBe('resumed_from_staging')
      const finished = await resumed.runPromise
      expect(finished?.status).toBe('completed')
      expect(h4.llmCalls.length).toBe(0)
      expect(loadDreamStaging(dataDir, stagedRun.runId).kind).toBe('absent')

      const propsAfterResume = loadMemoryProposals(dataDir)
      const matchingOpProps = propsAfterResume.kind === 'ok'
        ? propsAfterResume.value.filter(p => p.dreamRunId === stagedRun.runId && p.opKey === op.opKey)
        : []
      expect(matchingOpProps).toHaveLength(1)
    }
  })

  it('quarantines corrupt state.json, blocks DREAM runs with INDEX_CORRUPT, and rebuilds cleanly via rebuild-index', async () => {
    const root = makeTempDir('d3-corrupt-')
    const dataDir = join(root, 'dsh-home', 'cabinet')
    mkdirSync(join(dataDir, 'shared', 'dream'), { recursive: true })
    writeFileSync(join(dataDir, 'shared', 'dream', 'state.json'), '{not-valid-json', 'utf8')
    saveDreamRun(dataDir, {
      version: 1,
      runId: 'drm-prev-ok',
      trigger: 'manual',
      status: 'completed',
      stage: 'done',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:05:00.000Z',
      completedAt: '2026-12-10T00:05:00.000Z',
      attempts: { model: 1, restart: 0 },
      lease: { owner: 'prev', generation: 4, expiresAt: '2026-12-10T01:00:00.000Z' },
      sourceFingerprint: 'fp-prev',
    })

    const h = await createMinimalDreamContext({ rootDir: root })
    await h.facade.whenReady()
    expect(h.facade.getIndexCorruption().corrupt).toBe(true)

    const blocked = await h.dream.requestDream('manual', { force: true })
    expect(blocked.ok).toBe(false)
    expect(!blocked.ok ? blocked.errorCode : undefined).toBe('INDEX_CORRUPT')

    const runRes = await handleDream(h.ctx, h.host, new Request('http://local/api/cabinet.dream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'run' }),
    }))
    expect(runRes.status).toBe(409)

    const rebuildRes = await handleDream(h.ctx, h.host, new Request('http://local/api/cabinet.dream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'rebuild-index' }),
    }))
    expect(rebuildRes.status).toBe(200)
    const body = await rebuildRes.json() as {
      readonly status: { readonly indexCorrupt: boolean }
      readonly state: { readonly generation: number; readonly lastSourceFingerprint?: string }
    }
    expect(body.status.indexCorrupt).toBe(false)
    expect(body.state.generation).toBe(5)
    expect(body.state.lastSourceFingerprint).toBe('fp-prev')
  })

  it('supports long-horizon arbitrary-order line-level Undo and escalates external line drift to needs_attention without clobbering', async () => {
    const h = await createMinimalDreamContext()
    await h.facade.whenReady()
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n', 'utf8')

    const a1 = await h.facade.applyOperation({ canonicalKey: 'USER.md', sourceKind: 'manual_edit', operation: 'append', bullet: '规则一：先结论' })
    const a2 = await h.facade.applyOperation({ canonicalKey: 'USER.md', sourceKind: 'manual_edit', operation: 'append', bullet: '规则二：给数据' })
    const a3 = await h.facade.applyOperation({ canonicalKey: 'USER.md', sourceKind: 'manual_edit', operation: 'append', bullet: '规则三：少寒暄' })
    expect(a1.ok && a2.ok && a3.ok).toBe(true)

    // Append 2 unrelated lines at EOF
    const cur = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')
    writeFileSync(join(h.dataDir, 'USER.md'), `${cur}- 无关后续一\n- 无关后续二\n`, 'utf8')

    // Arbitrary-order undo: #1 then #2, keeping #3 + 2 appended lines intact
    const u1 = await h.facade.undoApply((a1 as { readonly ok: true; readonly record: MemoryApplyRecord }).record.opId)
    expect(u1.ok).toBe(true)
    const u2 = await h.facade.undoApply((a2 as { readonly ok: true; readonly record: MemoryApplyRecord }).record.opId)
    expect(u2.ok).toBe(true)

    const afterTwoUndos = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')
    expect(afterTwoUndos).not.toContain('规则一')
    expect(afterTwoUndos).not.toContain('规则二')
    expect(afterTwoUndos).toContain('规则三：少寒暄')
    expect(afterTwoUndos).toContain('无关后续一')
    expect(afterTwoUndos).toContain('无关后续二')

    // External drift on target line #3 -> undo escalates to needs_attention without overwriting
    const drifted = afterTwoUndos.replace('规则三：少寒暄', '规则三：人工改写版本')
    writeFileSync(join(h.dataDir, 'USER.md'), drifted, 'utf8')
    const op3Id = (a3 as { readonly ok: true; readonly record: MemoryApplyRecord }).record.opId
    const u3 = await h.facade.undoApply(op3Id)
    expect(u3.ok).toBe(false)
    if (!u3.ok) {
      expect(u3.status).toBe(409)
      expect(u3.errorCode).toBe('needs_attention')
    }
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('规则三：人工改写版本')
    expect(h.facade.getNeedsAttentionViews().some(v => v.record.opId === op3Id)).toBe(true)

    // Terminal exit 2: resolved_keep_current
    const keepRes = await h.facade.resolveNeedsAttention(op3Id, 'resolved_keep_current')
    expect(keepRes.ok).toBe(true)
    expect(h.facade.getNeedsAttentionViews()).toHaveLength(0)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('规则三：人工改写版本')
  })

  it('uses 3-tier model fallback (agentDefaultModel when cold, modelProfile hint when configured) with lowest reasoning effort & >= 2048 maxTokens', async () => {
    // Tier 3: cold start (agents.list() === []) -> agentDefaultModel
    const hCold = await createMinimalDreamContext({
      defaultModel: { provider: 'deepseek-official', model: 'deepseek-reasoner' },
      llmOutput: JSON.stringify({ operations: [] }),
    })
    const reqCold = await hCold.dream.requestDream('manual', { force: true })
    await reqCold.runPromise
    expect(hCold.llmCalls).toHaveLength(1)
    expect(hCold.llmCalls[0]!.provider).toBe('deepseek-official')
    expect(hCold.llmCalls[0]!.model).toBe('deepseek-reasoner')
    expect(hCold.llmCalls[0]!.reasoningEffort).toBe('low')
    expect(hCold.llmCalls[0]!.maxTokens).toBeGreaterThanOrEqual(2048)

    // Tier 2: primary seat modelProfile.modelHint overrides agentDefaultModel when no live agent exists
    const hTier2 = await createMinimalDreamContext({
      defaultModel: { provider: 'deepseek-official', model: 'fallback-model' },
      llmOutput: JSON.stringify({ operations: [] }),
    })
    const manifest = hTier2.host.getManifest()
    hTier2.host.commitManifest({
      ...manifest,
      seats: manifest.seats.map(s => (s.primary === true
        ? { ...s, capabilities: { ...s.capabilities, modelProfile: { modelHint: 'mock/tier2-fast', maxTokens: 2560 } } }
        : s)),
    }, manifest.revision)
    const reqTier2 = await hTier2.dream.requestDream('manual', { force: true })
    await reqTier2.runPromise
    expect(hTier2.llmCalls[0]!.provider).toBe('mock')
    expect(hTier2.llmCalls[0]!.model).toBe('tier2-fast')
    expect(hTier2.llmCalls[0]!.maxTokens).toBe(2560)
  })

  it('enforces input isolation negative controls (sealed primary, non-primary specialist, untrusted, hits non-self-trigger, auto-clean post-fingerprint)', async () => {
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({ operations: [] }),
    })
    await h.facade.whenReady()

    // Seed secret markers into excluded files & proposals
    const manifest = h.host.getManifest()
    const primary = manifest.seats.find(s => s.primary === true)!
    const nonPrimary = manifest.seats.find(s => s.primary !== true)!
    mkdirSync(join(h.dataDir, 'advisors', primary.id), { recursive: true })
    mkdirSync(join(h.dataDir, 'advisors', nonPrimary.id), { recursive: true })
    writeFileSync(join(h.dataDir, 'advisors', primary.id, 'MEMORY.md'), '- SEALED_PRIMARY_SECRET_991\n', 'utf8')
    writeFileSync(join(h.dataDir, 'advisors', nonPrimary.id, 'MEMORY.md'), '- SPECIALIST_PRIVATE_SECRET_882\n', 'utf8')
    saveMemoryProposals(h.dataDir, [
      createMemoryProposal({
        targetFile: 'USER.md',
        bullet: 'UNTRUSTED_WEB_SECRET_773',
        origin: 'reflection',
        untrustedContext: true,
        status: 'pending',
        sessionId: 'sess-web',
      }),
    ])
    // Mark primary seat confidential (valid cabinet-general primary) so its private MEMORY.md is excluded
    h.host.commitManifest({
      ...manifest,
      seats: manifest.seats.map(s => (s.id === primary.id
        ? { ...s, clearance: 'confidential' }
        : s)),
    }, manifest.revision)

    // Also include duplicate line in USER.md to exercise deterministic auto-clean post-fingerprint
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n- **沟通偏好**：简明扼要\n- **沟通偏好**：简明扼要\n', 'utf8')

    const r1 = await h.dream.requestDream('manual')
    await r1.runPromise
    expect(h.llmCalls).toHaveLength(1)
    expect(h.llmCalls[0]!.userText).not.toContain('SEALED_PRIMARY_SECRET_991')
    expect(h.llmCalls[0]!.userText).not.toContain('SPECIALIST_PRIVATE_SECRET_882')
    expect(h.llmCalls[0]!.userText).not.toContain('UNTRUSTED_WEB_SECRET_773')

    // Auto-clean deduped USER.md cleanly and recorded reversible apply
    const cleanedUser = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')
    expect(cleanedUser.match(/简明扼要/gu)).toHaveLength(1)

    // Recording read-only hits MUST NOT self-trigger DREAM!
    recordGrowthHit(h.dataDir, 'skills', 'work-delivery')
    recordGrowthHit(h.dataDir, 'knowledge', 'kb-doc-1')
    const r2 = await h.dream.requestDream('idle')
    expect(r2.skipped).toBe(true)
    expect(r2.ok ? r2.reason : undefined).toBe('fingerprint_unchanged')
  })

  it('isolates decision proposals and live applied provenance across 10 consecutive DREAM cycles (dual-bucket)', async () => {
    let cycle = 0
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: () => {
        cycle += 1
        return JSON.stringify({
          operations: [{
            targetFile: 'USER.md',
            operation: 'append',
            bullet: `**周期建议_${cycle}**：保持固定复盘节奏_${cycle}`,
            evidence: ['始终用中文'],
            reason: `Cycle ${cycle} optional suggestion`,
          }],
        })
      },
    })
    await h.facade.whenReady()
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n- **语言偏好**：始终用中文\n- **常驻规则**：重大决定先核验\n', 'utf8')

    const decisionPending = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: '**待裁决偏好**：外发需二次确认',
      origin: 'user-explicit',
      untrustedContext: true,
      attention: 'decision',
      status: 'pending',
      sessionId: 'sess-web-1',
    })
    const liveApplied = createMemoryProposal({
      targetFile: 'USER.md',
      bullet: '**常驻规则**：重大决定先核验',
      origin: 'user-explicit',
      untrustedContext: false,
      attention: 'decision',
      status: 'applied',
      sessionId: 'sess-clean-1',
      sourceQuote: '重大决定先核验',
    })
    saveMemoryProposals(h.dataDir, [decisionPending, liveApplied])

    for (let i = 0; i < 10; i += 1) {
      const res = await h.dream.requestDream('manual', { force: true })
      await res.runPromise
    }

    const loaded = loadMemoryProposals(h.dataDir)
    expect(loaded.kind).toBe('ok')
    const all = loaded.kind === 'ok' ? loaded.value : []
    expect(all.find(p => p.id === decisionPending.id)?.status).toBe('pending')
    expect(all.find(p => p.id === liveApplied.id)?.status).toBe('applied')
    const pendingOptional = all.filter(p => p.status === 'pending' && p.attention === 'optional')
    const supersededOptional = all.filter(p => p.status === 'superseded' && p.attention === 'optional')
    expect(pendingOptional).toHaveLength(1)
    expect(supersededOptional).toHaveLength(9)
  })

  it('aborts in-flight LLM call on HMR dispose() and rejects stale UUID leases', async () => {
    let observedAbort = false
    const root = makeTempDir('d3-hmr-')
    const h = await createMinimalDreamContext({
      rootDir: root,
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: (_n, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          observedAbort = true
          reject(new Error('aborted'))
        }, { once: true })
      }),
    })
    await h.facade.whenReady()
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n- **偏好**：中文\n', 'utf8')

    const req = await h.dream.requestDream('manual', { force: true })
    // Wait until llm call has started
    await new Promise(r => setTimeout(r, 20))
    h.dream.dispose()
    await req.runPromise
    expect(observedAbort).toBe(true)

    expect(req.started).toBe(true)
    if (!req.ok || !req.started) return
    const run = loadDreamRun(h.dataDir, req.runId)
    expect(run.kind === 'ok' && run.value.status).toBe('interrupted')

    // Stale lease check: hijack lease.owner mid-run and assert run refuses publish
    const h2 = await createMinimalDreamContext({
      rootDir: root,
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({
        operations: [{
          targetFile: 'USER.md',
          operation: 'append',
          bullet: '**不该落盘**：租约已丢失',
          evidence: ['中文'],
          reason: 'Lease test',
        }],
      }),
      dreamOptions: {
        onStageCheckpoint: (stage, rec) => {
          if (stage === 'validate') {
            saveDreamRun(h2.dataDir, {
              ...rec,
              lease: { ...rec.lease, owner: 'newer-hmr-fiber' },
            })
          }
        },
      },
    })
    const req2 = await h2.dream.requestDream('manual', { force: true })
    await req2.runPromise
    const props = loadMemoryProposals(h2.dataDir)
    expect(props.kind === 'ok' && props.value.some(p => p.bullet.includes('不该落盘'))).toBe(false)
  })

  it('serves /api/cabinet.dream, /api/cabinet.memory-item (with 409/undo/manual_edit provenance), and /api/cabinet.state metrics', async () => {
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({
        operations: [{
          targetFile: 'USER.md',
          operation: 'append',
          bullet: '**每周节奏**：周五下午复盘',
          evidence: ['偏好中文'],
          reason: 'Promote recurring schedule preference',
        }],
      }),
    })
    await h.facade.whenReady()
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n- 偏好中文\n', 'utf8')

    // 1. memory-item add + stale-sha 409 + edit (updates manual_edit provenance) + delete + undo
    const addRes = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'add', targetFile: 'USER.md', bullet: '**称呼偏好**：叫我陈总' }),
    }))
    expect(addRes.status).toBe(200)
    const addJson = await addRes.json() as { readonly sha256: string; readonly record: MemoryApplyRecord }
    expect(addJson.record.sourceKind).toBe('manual_edit')

    // Same-heading conflict rejected cleanly with 409
    const conflictAdd = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'add', targetFile: 'USER.md', bullet: '**称呼偏好**：叫我陈博士' }),
    }))
    expect(conflictAdd.status).toBe(409)

    // SOUL.md blocked from memory-item
    const soulBlocked = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'add', targetFile: 'advisors/chief/SOUL.md', bullet: 'bad' }),
    }))
    expect(soulBlocked.status).toBe(403)

    // Stale expectedSha256 returns 409 file_modified
    const staleRes = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'edit',
        targetFile: 'USER.md',
        targetLine: '- **称呼偏好**：叫我陈总',
        bullet: '**称呼偏好**：请直接叫我老陈',
        expectedSha256: 'stale-sha-000',
      }),
    }))
    expect(staleRes.status).toBe(409)
    expect((await staleRes.json() as { errorCode: string }).errorCode).toBe('file_modified')

    // Valid edit refreshes manual_edit provenance with editedAt
    const editRes = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'edit',
        targetFile: 'USER.md',
        targetLine: '- **称呼偏好**：叫我陈总',
        bullet: '**称呼偏好**：请直接叫我老陈',
        expectedSha256: addJson.sha256,
      }),
    }))
    expect(editRes.status).toBe(200)
    const editJson = await editRes.json() as {
      readonly record: MemoryApplyRecord
      readonly memoryProposalHistory: ReadonlyArray<{ readonly bullet: string; readonly sourceKind?: string; readonly editedAt?: string }>
    }
    const editedProv = editJson.memoryProposalHistory.find(p => p.bullet.includes('请直接叫我老陈'))
    expect(editedProv?.sourceKind).toBe('manual_edit')
    expect(typeof editedProv?.editedAt).toBe('string')

    // Undo edit restores old bullet
    const undoRes = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'undo', opId: editJson.record.opId }),
    }))
    expect(undoRes.status).toBe(200)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('叫我陈总')

    // 2. DREAM HTTP routes: run -> GET details -> dismiss-run (90d suppress)
    const dreamRunRes = await handleDream(h.ctx, h.host, new Request('http://local/api/cabinet.dream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'run', force: true }),
    }))
    expect(dreamRunRes.status).toBe(200)
    await h.dream.waitForIdle()

    const dreamGetRes = await handleDream(h.ctx, h.host, new Request('http://local/api/cabinet.dream'))
    expect(dreamGetRes.status).toBe(200)
    const details = await dreamGetRes.json() as {
      readonly runs: readonly DreamRunRecord[]
      readonly status: { readonly optionalMemoryCount: number }
    }
    expect(details.runs.length).toBeGreaterThanOrEqual(1)
    expect(details.status.optionalMemoryCount).toBe(1)

    const latestRunId = details.runs[0]!.runId
    // Confirm the optional DREAM proposal via handleMemoryProposal, then revert via handleMemoryProposal
    const pendingOpt = loadMemoryProposals(h.dataDir)
    const optProp = pendingOpt.kind === 'ok' ? pendingOpt.value.find(p => p.dreamRunId === latestRunId && p.status === 'pending') : undefined
    expect(optProp).toBeDefined()
    const confirmOptRes = await handleMemoryProposal(h.ctx, h.host, new Request('http://local/api/cabinet.memory-proposal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: optProp!.id, action: 'confirm' }),
    }))
    expect(confirmOptRes.status).toBe(200)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toContain('周五下午复盘')
    const revertOptRes = await handleMemoryProposal(h.ctx, h.host, new Request('http://local/api/cabinet.memory-proposal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: optProp!.id, action: 'revert' }),
    }))
    expect(revertOptRes.status).toBe(200)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).not.toContain('周五下午复盘')

    // Re-running DREAM immediately skips suppressed opKey (revert suppressed opKey for 90d)
    const dreamRun2 = await handleDream(h.ctx, h.host, new Request('http://local/api/cabinet.dream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'run', force: true }),
    }))
    expect(dreamRun2.status).toBe(200)
    await h.dream.waitForIdle()
    expect(h.dream.getStatusSummary().optionalMemoryCount).toBe(0)

    const dismissRes = await handleDream(h.ctx, h.host, new Request('http://local/api/cabinet.dream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dismiss-run', runId: latestRunId }),
    }))
    expect(dismissRes.status).toBe(200)

    // 4. Conflict & Proposal confirmation routes integrate cleanly with MemoryWriteFacade
    const cflQueue = [{
      id: 'cfl-d3-1',
      targetFile: 'USER.md',
      existingClaim: '**称呼偏好**：叫我陈总',
      proposedClaim: '**称呼偏好**：叫我陈老师',
      sourceSessionId: 'sess-cfl',
      untrusted: false,
      detectedAt: '2026-12-15T01:00:00.000Z',
      status: 'pending' as const,
    }]
    saveConflicts(h.dataDir, cflQueue)
    const cflRes = await handleConflict(h.ctx, h.host, new Request('http://local/api/cabinet.conflict', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'cfl-d3-1', resolution: 'accept_proposed' }),
    }))
    expect(cflRes.status).toBe(200)
    const cflJson = await cflRes.json() as { readonly applyRecord?: MemoryApplyRecord }
    expect(cflJson.applyRecord?.sourceKind).toBe('conflict_resolve')

    // Undoing conflict apply restores conflict back to pending
    const undoCfl = await h.facade.undoApply(cflJson.applyRecord!.opId)
    expect(undoCfl.ok).toBe(true)
    const reloadedCfl = loadConflicts(h.dataDir)
    expect(reloadedCfl.kind === 'ok' && reloadedCfl.value[0]?.status).toBe('pending')

    // 5. handleGetState exposes memoryBudget, dreamStatus, and recentMemoryApplies
    const stateRes = await handleGetState(h.ctx, h.host, makeFakeRoster())
    expect(stateRes.status).toBe(200)
    const stateJson = await stateRes.json() as {
      readonly memoryBudget?: { readonly user: { readonly limitChars: number } }
      readonly dreamStatus?: { readonly indexCorrupt: boolean }
      readonly recentMemoryApplies?: readonly MemoryApplyRecord[]
    }
    expect(stateJson.memoryBudget?.user.limitChars).toBe(2500)
    expect(stateJson.dreamStatus?.indexCorrupt).toBe(false)
    expect((stateJson.recentMemoryApplies ?? []).length).toBeGreaterThan(0)
  })

  it('stays quiet on fresh Day-0 startup when under budget and < 7d old, while running on 75% budget pressure', async () => {
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({ operations: [] }),
    })
    await h.facade.whenReady()
    const beforeUser = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')

    // Brand-new Day-0 startup skips cleanly without touching USER.md or calling LLM
    const day0Res = await h.dream.requestDream('startup')
    expect(day0Res.skipped).toBe(true)
    expect(day0Res.ok ? day0Res.reason : undefined).toBe('not_yet_due')
    expect(h.llmCalls).toHaveLength(0)
    expect(readFileSync(join(h.dataDir, 'USER.md'), 'utf8')).toBe(beforeUser)

    // Pushing USER.md >= 1,875 chars (75% carry budget pressure) triggers startup DREAM cleanly
    writeFileSync(join(h.dataDir, 'USER.md'), `# Principal\n- **背景**：${'甲'.repeat(1_900)}\n`, 'utf8')
    const pressureRes = await h.dream.requestDream('startup')
    expect(pressureRes.started).toBe(true)
    expect(pressureRes.ok ? pressureRes.reason : undefined).toBe('budget_pressure_75pct')
    await pressureRes.runPromise
    expect(h.llmCalls).toHaveLength(1)
  })

  it('DREAM input excludes cabinet-sealed private SKILL.md bodies from its skills set', async () => {
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({ operations: [] }),
    })
    await h.facade.whenReady()
    const manifest = h.host.getManifest()
    const sealed = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const sealedSkillDir = join(h.dataDir, 'advisors', sealed.id, 'skills', 'sealed-playbook')
    mkdirSync(sealedSkillDir, { recursive: true })
    writeFileSync(join(sealedSkillDir, 'SKILL.md'), [
      '---', 'name: sealed-playbook', 'description: sealed private playbook', '---', 'SEALED_SKILL_BODY_681',
    ].join('\n'), 'utf8')
    // Two negative feedbacks would normally make sleep synthesis emit a `sleep-patch` growth proposal
    // carrying `skillBody` — the sealed body must never become such a proposal.
    recordGrowthNegativeFeedback(h.dataDir, 'skills', 'sealed-playbook', 'sealed note')
    recordGrowthNegativeFeedback(h.dataDir, 'skills', 'sealed-playbook', 'sealed note')

    const res = await h.dream.requestDream('manual')
    await res.runPromise
    const proposals = JSON.stringify(loadGrowthProposals(h.dataDir))
    expect(proposals).not.toContain('SEALED_SKILL_BODY_681')
    expect(proposals).not.toContain('sealed-playbook')
  })

  it('resolved_force_reverted restores the beforeSnapshot instead of replaying the patch forward', async () => {
    const h = await createMinimalDreamContext({ defaultModel: { provider: 'mock', model: 'mock-low' } })
    await h.facade.whenReady()
    const userPath = join(h.dataDir, 'USER.md')
    writeFileSync(userPath, '# Principal\n\n- 原标题\n', 'utf8')
    const before = readFileSync(userPath, 'utf8')
    const applied = await h.facade.applyOperation({
      canonicalKey: 'USER.md', sourceKind: 'manual_edit', operation: 'append', bullet: '新条目',
    })
    expect(applied.ok).toBe(true)
    if (!applied.ok) return
    const opId = applied.record?.opId
    expect(opId).toBeDefined()
    // Simulate external drift on the inserted line -> undo escalates to needs_attention.
    writeFileSync(userPath, readFileSync(userPath, 'utf8').replace('新条目', '外部改动'), 'utf8')
    const undo = await h.facade.undoApply(opId!)
    expect(undo.ok).toBe(false)
    if (!undo.ok) expect(undo.errorCode).toBe('needs_attention')

    const resolved = await h.facade.resolveNeedsAttention(opId!, 'resolved_force_reverted')
    expect(resolved.ok).toBe(true)
    expect(readFileSync(userPath, 'utf8')).toBe(before)
  })

  it('a cancelled run clears its staging checkpoint, ABORTED runs do not resume, and the lease fence checks generation', async () => {
    const hRef: { current?: Awaited<ReturnType<typeof createMinimalDreamContext>> } = {}
    let cancelRequested = false
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({ operations: [{ targetFile: 'USER.md', operation: 'append', bullet: 'BUG697_APPEND', evidence: ['x'], reason: 't' }] }),
      dreamOptions: {
        onStageCheckpoint: (stage) => {
          if (stage === 'publish' && !cancelRequested && hRef.current !== undefined) {
            cancelRequested = true
            void hRef.current.dream.cancelQueued()
          }
        },
      },
    })
    hRef.current = h
    await h.facade.whenReady()
    const req = await h.dream.requestDream('manual', { force: true })
    expect(req.started).toBe(true)
    if (!req.ok || !req.started) return
    await req.runPromise
    const runId = req.runId
    expect(runId).toBeDefined()
    const run = loadDreamRun(h.dataDir, runId)
    expect(run.kind === 'ok' && run.value.status).toBe('interrupted')
    expect(run.kind === 'ok' && run.value.error?.code).toBe('ABORTED')
    expect(loadDreamStaging(h.dataDir, runId).kind).toBe('absent')

    // Seed a crash-interrupted staging and prove the generation fence stops a stale writer.
    let tampered = false
    const h2 = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({ operations: [] }),
      dreamOptions: {
        onStageCheckpoint: (stage) => {
          if (stage === 'publish' && !tampered) {
            tampered = true
            const st = loadDreamState(h2.dataDir)
            if (st.kind === 'ok') saveDreamState(h2.dataDir, { ...st.value, generation: st.value.generation + 1 })
          }
        },
      },
    })
    const req2 = await h2.dream.requestDream('manual', { force: true })
    expect(req2.started).toBe(true)
    if (!req2.ok || !req2.started) return
    await req2.runPromise
    const run2 = loadDreamRun(h2.dataDir, req2.runId)
    expect(run2.kind === 'ok' && run2.value.error?.code).toBe('LEASE_LOST')
  })

  it('forgetting an applied edit proposal deletes the current line and marks it reverted without restoring previousLine (BUG-1098)', async () => {
    const h = await createMinimalDreamContext({
      defaultModel: { provider: 'mock', model: 'mock-low' },
      llmOutput: JSON.stringify({ operations: [] }),
    })
    await h.facade.whenReady()
    writeFileSync(join(h.dataDir, 'USER.md'), '# Principal\n- 沟通偏好：旧文案\n', 'utf8')
    const editRes = await handleMemoryItem(h.ctx, h.host, new Request('http://local/api/cabinet.memory-item', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'edit', targetFile: 'USER.md',
        targetLine: '- 沟通偏好：旧文案', bullet: '沟通偏好：新文案',
      }),
    }))
    expect(editRes.status).toBe(200)
    const editJson = await editRes.json() as {
      readonly record: MemoryApplyRecord
      readonly memoryProposalHistory: ReadonlyArray<{ readonly id: string; readonly bullet: string }>
    }
    const proposal = editJson.memoryProposalHistory.find(p => p.bullet.includes('新文案'))
    expect(proposal).toBeDefined()
    const res = await handleMemoryProposal(h.ctx, h.host, new Request('http://local/api/cabinet.memory-proposal', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: proposal!.id, action: 'forget' }),
    }))
    expect(res.status).toBe(200)
    const text = readFileSync(join(h.dataDir, 'USER.md'), 'utf8')
    expect(text).not.toContain('新文案')
    expect(text).not.toContain('旧文案')
    const loaded = loadMemoryProposals(h.dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') expect(loaded.value.find(p => p.id === proposal!.id)?.status).toBe('reverted')
    const apply = loadMemoryApply(h.dataDir, editJson.record.opId)
    expect(apply.kind).toBe('ok')
    if (apply.kind === 'ok') expect(apply.value.status).toBe('reverted')
  }, 30_000)
})
