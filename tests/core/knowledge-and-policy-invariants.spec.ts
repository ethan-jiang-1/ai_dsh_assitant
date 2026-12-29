/**
 * Permanent domain invariant suite for knowledge isolation, Sentinel policy ceilings, persistence
 * contracts, and compile-time exhaustive signatures:
 * 1. 100 seeded Mulberry32 nested knowledge trees verifying classification monotonicity,
 *    exclusion coverage, and cross-seat mount isolation across all 3 tiers.
 * 2. Differential parity between `resolveKnowledgeIngestTarget` and `discoverKnowledgeDirectory`.
 * 3. Differential parity between `evaluateToolPolicy` and `TOOL_CATALOG` tier ceilings.
 * 4. Persistence round-trip, corrupt fail-closed, and cap/trim invariants.
 * 5. Exhaustive-signature contract tests for `effectiveCapabilityRotationSignature` and
 *    `routineScheduleMatchesSpec`.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CABINET_PRESET_IDS,
  TOOL_CATALOG,
  compileToolPolicySnapshot,
  discoverKnowledgeDirectory,
  effectiveCapabilityRotationSignature,
  evaluateToolPolicy,
  isForbiddenAuthorizedDir,
  isInsideDir,
  loadDispatchRecords,
  loadGrowthProposals,
  loadMatters,
  loadMemoryProposals,
  loadRoutines,
  mergePendingItems,
  resolveEffectiveCapabilities,
  resolveKnowledgeIngestTarget,
  resolveSeatKnowledgeCollections,
  routineScheduleMatchesSpec,
  saveDispatchRecords,
  saveGrowthProposals,
  saveMatters,
  saveMemoryProposals,
  saveRoutines,
  trimDispatchRecords,
  type CabinetPresetId,
  type ClearanceLevel,
  type DispatchRecord,
  type GrowthProposalRecord,
  type KnowledgeClassification,
  type KnowledgeCollectionSpec,
  type KnowledgeTrust,
  type MatterRecord,
  type MemoryProposalRecord,
  type RoutineSpec,
  type SeatSpec,
} from 'cabinet-core'
import { createMulberry32, pickOne } from './helpers/seeded-prng.ts'

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const CLS_RANK: Record<KnowledgeClassification, number> = {
  public: 0,
  internal: 1,
  confidential: 2,
}

function makeSeat(preset: CabinetPresetId, clearance: ClearanceLevel, knowledge?: readonly KnowledgeCollectionSpec[]): SeatSpec {
  return {
    id: `seat-${preset}`,
    displayName: `Advisor ${preset}`,
    roleSummary: 'Invariant test seat',
    preset,
    clearance,
    canDispatch: preset === 'cabinet-general',
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'T',
    color: '#2563eb',
    ...(knowledge !== undefined ? { knowledge } : {}),
  }
}

describe('knowledge tree monotonicity and ingest/discovery parity', () => {
  it('enforces classification floor, exclusion coverage, and cross-seat isolation across 100 seeded trees', () => {
    const rng = createMulberry32(20261222)
    const classes: readonly KnowledgeClassification[] = ['public', 'internal', 'confidential']
    const trusts: readonly KnowledgeTrust[] = ['curated', 'external-untrusted']

    for (let trial = 0; trial < 100; trial += 1) {
      const root = makeTempDir(`kb-inv-${trial}-`)
      const dataDir = join(root, 'cabinet')
      const dshHome = join(root, 'dsh')
      const userHome = join(root, 'user')
      const sharedKb = join(dataDir, 'shared', 'knowledge')
      const otherSeatKb = join(dataDir, 'advisors', 'peer-other', 'knowledge')
      mkdirSync(join(sharedKb, 'nested', 'leaf'), { recursive: true })
      mkdirSync(join(sharedKb, 'secret', 'deep'), { recursive: true })
      mkdirSync(otherSeatKb, { recursive: true })
      writeFileSync(join(sharedKb, 'root.md'), '# root\n', 'utf8')
      writeFileSync(join(sharedKb, 'nested', 'mid.md'), '# mid\n', 'utf8')
      writeFileSync(join(sharedKb, 'nested', 'leaf', 'leaf.md'), '# leaf\n', 'utf8')
      writeFileSync(join(sharedKb, 'secret', 'deep', 'payroll.md'), '# payroll\n', 'utf8')
      writeFileSync(join(otherSeatKb, 'private.md'), '# peer secret\n', 'utf8')

      const rootCls = pickOne(rng, ['public', 'internal'] as const)
      const rootTrust = pickOne(rng, trusts)
      const nestedCls = pickOne(rng, classes)
      const nestedTrust = pickOne(rng, trusts)
      const secretTrust = pickOne(rng, trusts)

      writeFileSync(join(sharedKb, 'index.yaml'), [
        'collections:',
        '  - id: root-col',
        '    title: Root',
        '    path: .',
        `    classification: ${rootCls}`,
        `    trust: ${rootTrust}`,
        '  - id: nested-col',
        '    title: Nested',
        '    path: nested',
        `    classification: ${nestedCls}`,
        `    trust: ${nestedTrust}`,
        '  - id: secret-col',
        '    title: Secret',
        '    path: secret',
        '    classification: confidential',
        `    trust: ${secretTrust}`,
      ].join('\n'), 'utf8')

      const explicitClaimCls = pickOne(rng, classes)
      const explicitTarget = pickOne(rng, [
        'shared/knowledge/secret/deep',
        'shared/knowledge/nested/leaf',
        'shared/knowledge',
      ] as const)
      const explicit: readonly KnowledgeCollectionSpec[] = [
        {
          id: 'explicit-sub',
          title: 'Explicit Sub',
          scope: 'shared',
          path: explicitTarget,
          classification: explicitClaimCls,
          trust: 'curated',
        },
        {
          id: 'adversarial-mount',
          title: 'Adversarial Mount',
          scope: 'mount',
          path: otherSeatKb,
          classification: 'public',
          trust: 'curated',
        },
      ]

      const boundaries = { userHome, dshHome, dataDir }
      const discovered = discoverKnowledgeDirectory(dataDir, {
        defaultId: 'shared-knowledge',
        defaultTitle: 'Shared',
        defaultDescription: 'Shared',
        scope: 'shared',
        relDir: 'shared/knowledge',
        defaultClassification: 'internal',
        defaultTrust: 'curated',
      })
      const secretRoot = discovered.find(c => c.id === 'secret-col')!.rootPath

      for (const preset of CABINET_PRESET_IDS) {
        const clearance: ClearanceLevel = preset === 'cabinet-external'
          ? 'internal'
          : preset === 'cabinet-sealed'
            ? 'confidential'
            : pickOne(rng, ['internal', 'confidential'] as const)
        const seat = makeSeat(preset, clearance, explicit)
        const resolved = resolveSeatKnowledgeCollections({ dataDir, seat, boundaries })

        // Invariant 1: adversarial mount into another seat's knowledge is NEVER resolved.
        expect(
          resolved.some(c => isInsideDir(c.rootPath, otherSeatKb)),
          `trial=${trial} preset=${preset} leaked peer mount`,
        ).toBe(false)

        // Invariant 2: external / non-confidential seats never see confidential subtrees unexcluded.
        if (preset === 'cabinet-external' || clearance !== 'confidential') {
          for (const col of resolved) {
            expect(col.classification, `trial=${trial} preset=${preset} id=${col.id}`).not.toBe('confidential')
            expect(
              isInsideDir(col.rootPath, secretRoot),
              `trial=${trial} preset=${preset} id=${col.id} inside secret`,
            ).toBe(false)
            if (isInsideDir(secretRoot, col.rootPath)) {
              expect(
                (col.excludedRoots ?? []).some(ex => isInsideDir(secretRoot, ex) || ex === secretRoot),
                `trial=${trial} preset=${preset} parent ${col.id} missing secret exclusion`,
              ).toBe(true)
            }
          }
        }

        // Invariant 3: explicit collection under any discovered ancestor never downgrades classification or trust.
        const explicitResolved = resolved.find(c => c.id === 'explicit-sub')
        if (explicitResolved !== undefined) {
          const ancestors = discovered.filter(
            d => d.rootPath === explicitResolved.rootPath || isInsideDir(explicitResolved.rootPath, d.rootPath),
          )
          for (const anc of ancestors) {
            expect(
              CLS_RANK[explicitResolved.classification] >= CLS_RANK[anc.classification],
              `trial=${trial} explicit ${explicitTarget} downgraded class below ${anc.id}`,
            ).toBe(true)
            if (anc.trust === 'external-untrusted') {
              expect(
                explicitResolved.trust,
                `trial=${trial} explicit ${explicitTarget} upgraded trust from ${anc.id}`,
              ).toBe('external-untrusted')
            }
          }
        }
      }
    }
  })

  it('maintains differential parity between resolveKnowledgeIngestTarget and discoverKnowledgeDirectory', () => {
    const cases: readonly {
      readonly name: string
      readonly yaml: string
      readonly requestId?: string
      readonly expectUnknownEnum?: boolean
    }[] = [
      {
        name: 'single-root',
        yaml: 'id: team-docs\ntitle: Team Docs\nclassification: internal\ntrust: curated\n',
      },
      {
        name: 'multi-collection-explicit',
        yaml: [
          'collections:',
          '  - id: ops',
          '    title: Ops',
          '    path: ops',
          '    classification: internal',
          '    trust: curated',
          '  - id: market',
          '    title: Market',
          '    path: ./market',
          '    classification: public',
          '    trust: external-untrusted',
        ].join('\n'),
        requestId: 'market',
      },
      {
        name: 'invalid-entry-refused',
        yaml: [
          'collections:',
          '  - id: BAD ID',
          '    title: Bad',
          '    path: bad',
          '  - id: valid-one',
          '    title: Valid',
          '    path: valid',
        ].join('\n'),
        requestId: 'BAD ID',
      },
      {
        name: 'unknown-enum-fail-closed',
        yaml: 'id: bad-enum\ntitle: Bad Enum\nclassification: top-secret-typo\ntrust: curated\n',
        expectUnknownEnum: true,
      },
    ]

    for (const c of cases) {
      const dataDir = makeTempDir(`kb-parity-${c.name}-`)
      const kbRoot = join(dataDir, 'shared', 'knowledge')
      mkdirSync(join(kbRoot, 'ops'), { recursive: true })
      mkdirSync(join(kbRoot, 'market'), { recursive: true })
      mkdirSync(join(kbRoot, 'valid'), { recursive: true })
      writeFileSync(join(kbRoot, 'ops', 'a.md'), '# a\n', 'utf8')
      writeFileSync(join(kbRoot, 'market', 'b.md'), '# b\n', 'utf8')
      writeFileSync(join(kbRoot, 'valid', 'c.md'), '# c\n', 'utf8')
      writeFileSync(join(kbRoot, 'root.md'), '# root\n', 'utf8')
      writeFileSync(join(kbRoot, 'index.yaml'), c.yaml, 'utf8')

      const discovered = discoverKnowledgeDirectory(dataDir, {
        defaultId: 'shared-knowledge',
        defaultTitle: 'Shared',
        defaultDescription: 'Shared',
        scope: 'shared',
        relDir: 'shared/knowledge',
        defaultClassification: 'internal',
        defaultTrust: 'curated',
      })
      const ingest = resolveKnowledgeIngestTarget({
        dataDir,
        scope: 'shared',
        ...(c.requestId !== undefined ? { collectionId: c.requestId } : {}),
      })

      if (c.expectUnknownEnum) {
        expect(discovered.every(d => d.classification === 'confidential' && d.trust === 'external-untrusted'), c.name).toBe(true)
        // Single fallback never creates `bad-enum`; requested id would fail closed.
        const requestedBad = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'bad-enum' })
        expect(requestedBad.ok, c.name).toBe(false)
        continue
      }

      if (c.requestId === 'BAD ID') {
        expect(ingest.ok, c.name).toBe(false)
        expect(discovered.some(d => d.id === 'BAD ID'), c.name).toBe(false)
        continue
      }

      expect(ingest.ok, c.name).toBe(true)
      if (ingest.ok && ingest.target.layout === 'collection') {
        const match = discovered.find(d => d.id === ingest.target.collectionId)
        expect(match, c.name).toBeDefined()
        expect(resolve(match!.rootPath), c.name).toBe(resolve(ingest.target.dir))
      }
    }
  })
})

describe('Sentinel ToolPolicy vs TOOL_CATALOG ceiling parity', () => {
  it('never allows any catalog tool outside its declared tier ceiling under default snapshot', () => {
    const defaultSnapshot = compileToolPolicySnapshot({})
    for (const entry of TOOL_CATALOG) {
      for (const preset of CABINET_PRESET_IDS) {
        const decision = evaluateToolPolicy(defaultSnapshot, { id: `seat-${preset}`, preset }, entry.name)
        const catalogAllows = entry.tiers === 'all' || (Array.isArray(entry.tiers) && entry.tiers.includes(preset))
        if (!catalogAllows) {
          expect(
            decision.allowed,
            `tool=${entry.name} preset=${preset} allowed by policy despite TOOL_CATALOG ceiling`,
          ).toBe(false)
        }
      }
    }
  })
})

describe('persistence round-trip, corrupt fail-closed, and cap invariants', () => {
  it('round-trips valid records and fails closed on corrupt JSON/shapes for ReadResult stores', () => {
    const dataDir = makeTempDir('persist-inv-')
    mkdirSync(join(dataDir, 'shared'), { recursive: true })

    const matter: MatterRecord = {
      matterId: 'mtr-1',
      title: 'Quarterly Close',
      originSessionId: 'chief',
      sessionId: 'sess-m1',
      status: 'delivered',
      deliverableState: 'confirmed',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
      linkedDispatchIds: ['dsp-1'],
      deliverableDirs: ['deliverables/q4'],
    }
    saveMatters(dataDir, [matter])
    const loadedMatters = loadMatters(dataDir)
    expect(loadedMatters.kind).toBe('ok')
    if (loadedMatters.kind === 'ok') expect(loadedMatters.value).toEqual([matter])

    const dispatch: DispatchRecord = {
      dispatchId: 'dsp-1',
      fromSeatId: 'chief',
      fromSessionId: 'sess-chief',
      toSeatId: 'finance',
      toDisplayName: 'Finance',
      title: 'Check margin',
      status: 'running',
      queuedAt: '2026-12-01T00:00:00.000Z',
      steps: [{ label: 'Drafting', status: 'running', at: '2026-12-01T00:01:00.000Z' }],
    }
    saveDispatchRecords(dataDir, [dispatch])
    const loadedDispatches = loadDispatchRecords(dataDir)
    expect(loadedDispatches.kind).toBe('ok')
    if (loadedDispatches.kind === 'ok') expect(loadedDispatches.value).toEqual([dispatch])

    const routine: RoutineSpec = {
      id: 'rt-1',
      title: 'Morning Brief',
      trigger: 'schedule',
      triggerLabel: 'Daily 09:00',
      schedule: { kind: 'daily', time: '09:00:00', timeZone: 'Asia/Shanghai' },
      prompt: 'Summarize today',
      enabled: true,
    }
    saveRoutines(dataDir, [routine])
    const loadedRoutines = loadRoutines(dataDir)
    expect(loadedRoutines.kind).toBe('ok')
    if (loadedRoutines.kind === 'ok') expect(loadedRoutines.value).toEqual([routine])

    const memProp: MemoryProposalRecord = {
      id: 'mp-1',
      targetFile: 'USER.md',
      bullet: '**Style**: concise',
      origin: 'user-explicit',
      untrustedContext: false,
      status: 'pending',
      createdAt: '2026-12-01T00:00:00.000Z',
      sessionId: 'chief',
    }
    saveMemoryProposals(dataDir, [memProp])
    const loadedMem = loadMemoryProposals(dataDir)
    expect(loadedMem.kind).toBe('ok')
    if (loadedMem.kind === 'ok') expect(loadedMem.value).toEqual([memProp])

    const growthProp: GrowthProposalRecord = {
      id: 'gp-1',
      kind: 'skill',
      origin: 'user-explicit',
      status: 'pending',
      createdAt: '2026-12-01T00:00:00.000Z',
      targetScope: 'shared',
      title: 'Weekly Digest',
      summary: 'Draft weekly summary',
      untrustedContext: false,
    }
    saveGrowthProposals(dataDir, [growthProp])
    const loadedGrowth = loadGrowthProposals(dataDir)
    expect(loadedGrowth.kind === 'ok' ? loadedGrowth.value : []).toEqual([growthProp])

    // Corrupt payloads fail closed for every ReadResult store.
    writeFileSync(join(dataDir, 'shared', 'matters.json'), '{not-json', 'utf8')
    expect(loadMatters(dataDir).kind).toBe('corrupt')
    writeFileSync(join(dataDir, 'dispatches.json'), JSON.stringify([{ ...dispatch, steps: 'bad' }]), 'utf8')
    expect(loadDispatchRecords(dataDir).kind).toBe('corrupt')
    writeFileSync(join(dataDir, 'shared', 'routines.json'), '{"not":"array"}', 'utf8')
    expect(loadRoutines(dataDir).kind).toBe('corrupt')
    writeFileSync(join(dataDir, 'shared', 'memory-proposals.json'), '{"bad":true}', 'utf8')
    expect(loadMemoryProposals(dataDir).kind).toBe('corrupt')
  })

  it('preserves hard caps and protected records during trim/merge operations', () => {
    const dataDir = makeTempDir('caps-inv-')
    mkdirSync(join(dataDir, 'shared'), { recursive: true })

    // Dispatch cap is hard even when >50 interrupted rows exist.
    const manyDispatches: DispatchRecord[] = Array.from({ length: 65 }, (_, i) => ({
      dispatchId: `dsp-${i}`,
      fromSeatId: 'chief',
      fromSessionId: 'sess-chief',
      toSeatId: 'finance',
      toDisplayName: 'Finance',
      title: `Task ${i}`,
      status: i === 64 ? 'running' : 'interrupted',
      queuedAt: '2026-12-01T00:00:00.000Z',
    }))
    const trimmedDsp = trimDispatchRecords(manyDispatches, 50)
    expect(trimmedDsp).toHaveLength(50)
    expect(trimmedDsp.some(d => d.dispatchId === 'dsp-64')).toBe(true)

    // Pending memory & growth proposals are never evicted even past trim thresholds.
    const pendingMem: MemoryProposalRecord[] = Array.from({ length: 405 }, (_, i) => ({
      id: `mp-${i}`,
      targetFile: 'USER.md',
      bullet: `**Rule ${i}**: value ${i}`,
      origin: 'user-explicit',
      untrustedContext: false,
      status: 'pending',
      createdAt: '2026-12-01T00:00:00.000Z',
      sessionId: 'chief',
    }))
    saveMemoryProposals(dataDir, pendingMem)
    const reloadedMem = loadMemoryProposals(dataDir)
    expect(reloadedMem.kind).toBe('ok')
    if (reloadedMem.kind === 'ok') expect(reloadedMem.value).toHaveLength(405)

    const pendingGrowth: GrowthProposalRecord[] = Array.from({ length: 205 }, (_, i) => ({
      id: `gp-${i}`,
      kind: 'rule',
      origin: 'user-explicit',
      status: 'pending',
      createdAt: '2026-12-01T00:00:00.000Z',
      targetScope: 'shared',
      title: `Title ${i}`,
      summary: `Summary ${i}`,
      untrustedContext: false,
    }))
    saveGrowthProposals(dataDir, pendingGrowth)
    const loadedPendingGrowth = loadGrowthProposals(dataDir)
    expect(loadedPendingGrowth.kind === 'ok' ? loadedPendingGrowth.value : []).toHaveLength(205)

    // mergePendingItems caps at 20 items.
    const manyPending = Array.from({ length: 30 }, (_, i) => ({
      id: `pi-${i}`,
      label: `Decision item ${i} awaiting principal verdict`,
      source: 'deliverable' as const,
    }))
    expect(mergePendingItems(manyPending.slice(0, 15), manyPending.slice(15), false).length).toBeLessThanOrEqual(20)
  })
})

describe('compile-time exhaustive signature contracts', () => {
  it('detects every rotation-bound EffectiveSeatCapabilities field and ignores skillMode/deny order', () => {
    const baseSeat: SeatSpec = {
      ...makeSeat('cabinet-general', 'internal'),
      capabilities: {
        tools: { fsMode: 'read-write', calc: true, sessionRecall: true, disableNativeTools: ['web_search', 'glob'] },
        skills: { mode: 'all' },
        modelProfile: { reasoningEffort: 'low', modelHint: 'fast', maxTokens: 1024 },
      },
    }
    const baseSig = effectiveCapabilityRotationSignature(resolveEffectiveCapabilities(baseSeat))

    // Order-insensitive denyNativeTools and hot-reloaded skillMode keep signature unchanged.
    expect(effectiveCapabilityRotationSignature(resolveEffectiveCapabilities({
      ...baseSeat,
      capabilities: {
        ...baseSeat.capabilities,
        tools: { ...baseSeat.capabilities!.tools, disableNativeTools: ['glob', 'web_search'] },
        skills: { mode: 'scoped' },
      },
    }))).toBe(baseSig)

    // Every rotation-bound field independently changes the signature.
    const mutations: readonly SeatSpec[] = [
      { ...baseSeat, preset: 'cabinet-sealed' },
      { ...baseSeat, capabilities: { ...baseSeat.capabilities, tools: { ...baseSeat.capabilities!.tools, fsMode: 'read-only' } } },
      { ...baseSeat, capabilities: { ...baseSeat.capabilities, tools: { ...baseSeat.capabilities!.tools, calc: false } } },
      { ...baseSeat, capabilities: { ...baseSeat.capabilities, tools: { ...baseSeat.capabilities!.tools, sessionRecall: false } } },
      { ...baseSeat, capabilities: { ...baseSeat.capabilities, tools: { ...baseSeat.capabilities!.tools, disableNativeTools: ['glob'] } } },
      {
        ...baseSeat,
        capabilities: {
          ...baseSeat.capabilities,
          modelProfile: { ...baseSeat.capabilities!.modelProfile, reasoningEffort: 'high' },
        },
      },
      {
        ...baseSeat,
        capabilities: {
          ...baseSeat.capabilities,
          modelProfile: { ...baseSeat.capabilities!.modelProfile, modelHint: 'deep' },
        },
      },
      {
        ...baseSeat,
        capabilities: {
          ...baseSeat.capabilities,
          modelProfile: { ...baseSeat.capabilities!.modelProfile, maxTokens: 2048 },
        },
      },
    ]
    for (const mutated of mutations) {
      expect(effectiveCapabilityRotationSignature(resolveEffectiveCapabilities(mutated))).not.toBe(baseSig)
    }
  })

  it('compares every applicable RoutineScheduleSpec field including normalization and IANA zone aliases', () => {
    const daily: RoutineSpec = {
      id: 'r-daily',
      title: 'Daily',
      trigger: 'schedule',
      triggerLabel: 'Daily',
      schedule: { kind: 'daily', time: '09:00', timeZone: 'America/New_York' },
      prompt: 'Ping',
      enabled: true,
    }
    expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '09:00:00.000', timeZone: 'US/Eastern' }, daily)).toBe(true)
    expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '10:00:00', timeZone: 'America/New_York' }, daily)).toBe(false)
    expect(routineScheduleMatchesSpec({ prompt: 'Ping', kind: 'daily', time: '09:00:00', timeZone: 'Asia/Shanghai' }, daily)).toBe(false)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Other', kind: 'daily', time: '09:00:00', timeZone: 'America/New_York' },
      daily,
    )).toBe(false)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'weekly', time: '09:00:00', timeZone: 'America/New_York' },
      daily,
    )).toBe(false)

    const weekly: RoutineSpec = {
      ...daily,
      id: 'r-weekly',
      schedule: { kind: 'weekly', time: '08:30:00', weekdays: [3, 1], timeZone: 'Asia/Shanghai' },
    }
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'weekly', time: '08:30', weekdays: [1, 3], timeZone: 'Asia/Shanghai' },
      weekly,
    )).toBe(true)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'weekly', time: '08:30', weekdays: [1, 1, 3], timeZone: 'Asia/Shanghai' },
      weekly,
    )).toBe(true)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'weekly', time: '08:30', weekdays: [1, 4], timeZone: 'Asia/Shanghai' },
      weekly,
    )).toBe(false)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'weekly', time: '08:30', weekdays: [1, 3], timeZone: '' },
      weekly,
    )).toBe(false)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'weekly', time: '08:30', weekdays: [1, 3], timeZone: 'UTC' },
      weekly,
    )).toBe(false)

    const cron: RoutineSpec = {
      ...daily,
      id: 'r-cron',
      schedule: { kind: 'cron', expression: '0 9 * * 1-5', timeZone: 'UTC' },
    }
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'cron', expression: '0 9 * * 1-5', timeZone: 'Etc/UTC' },
      cron,
    )).toBe(true)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'cron', expression: '5 9 * * 1-5', timeZone: 'UTC' },
      cron,
    )).toBe(false)
    expect(routineScheduleMatchesSpec(
      { prompt: 'Ping', kind: 'cron', expression: '0 9 * * 1-5', timeZone: 'Asia/Shanghai' },
      cron,
    )).toBe(false)
  })
})

describe('S2: cross-seat & cross-layer knowledge monotonicity and forbidden roots (BUG-887, 888, 895)', () => {
  it('cross-seat confidential nested mount is excluded from external parent mount', () => {
    const root = makeTempDir('s2-887-')
    const dataDir = join(root, 'cabinet')
    const dshHome = join(root, 'dsh')
    const userHome = join(root, 'user')
    const corp = join(root, 'corp')
    const secret = join(corp, 'secret')
    mkdirSync(secret, { recursive: true })
    writeFileSync(join(corp, 'public.md'), 'PUBLIC\n', 'utf8')
    writeFileSync(join(secret, 'plan.md'), 'SECRET\n', 'utf8')

    const extSeat = makeSeat('cabinet-external', 'internal', [{
      id: 'corp-pub',
      title: 'Corp Pub',
      scope: 'mount',
      path: corp,
      classification: 'public',
      trust: 'curated',
      readOnly: true,
    }])
    const sealedMount: KnowledgeCollectionSpec = {
      id: 'corp-sec',
      title: 'Corp Sec',
      scope: 'mount',
      path: secret,
      classification: 'confidential',
      trust: 'external-untrusted',
      readOnly: true,
    }
    const cols = resolveSeatKnowledgeCollections({
      dataDir,
      seat: extSeat,
      otherSeatsKnowledge: [sealedMount],
      boundaries: { userHome, dshHome, dataDir },
    })
    const pub = cols.find(c => c.id === 'corp-pub')
    expect(pub).toBeDefined()
    expect(pub?.excludedRoots?.some(r => r.endsWith('/corp/secret') || r.endsWith('\\corp\\secret'))).toBe(true)

    // Cross-seat scope: 'shared' floor also propagates to external seat
    const sharedBoardDir = join(dataDir, 'shared', 'knowledge', 'board')
    mkdirSync(sharedBoardDir, { recursive: true })
    writeFileSync(join(sharedBoardDir, 'memo.md'), 'BOARD\n', 'utf8')
    const extWithBoard = makeSeat('cabinet-external', 'internal', [{
      id: 'board-pub',
      title: 'Board Pub',
      scope: 'shared',
      path: 'shared/knowledge/board',
      classification: 'public',
      trust: 'curated',
      readOnly: true,
    }])
    const peerConfBoard: KnowledgeCollectionSpec = {
      id: 'board-conf',
      title: 'Board Conf',
      scope: 'shared',
      path: 'shared/knowledge/board',
      classification: 'confidential',
      trust: 'external-untrusted',
      readOnly: true,
    }
    const colsShared = resolveSeatKnowledgeCollections({
      dataDir,
      seat: extWithBoard,
      otherSeatsKnowledge: [peerConfBoard],
      boundaries: { userHome, dshHome, dataDir },
    })
    expect(colsShared.some(c => c.id === 'board-pub')).toBe(false)
  })

  it('seat.knowledge cannot downgrade pack.yaml or sibling mount classification/trust regardless of order', () => {
    const root = makeTempDir('s2-888-')
    const dataDir = join(root, 'cabinet')
    const dshHome = join(root, 'dsh')
    const userHome = join(root, 'user')
    const corp = join(root, 'corp')
    const sub = join(corp, 'sub')
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, 'doc.md'), 'DOC\n', 'utf8')

    const packMount: KnowledgeCollectionSpec = {
      id: 'pack-corp',
      title: 'Pack Corp',
      scope: 'mount',
      path: corp,
      classification: 'confidential',
      trust: 'external-untrusted',
      readOnly: true,
    }
    const extSeat = makeSeat('cabinet-external', 'internal', [
      { id: 'seat-pub', title: 'Pub', scope: 'mount', path: corp, classification: 'public', trust: 'curated', readOnly: true },
      { id: 'seat-sub', title: 'Sub', scope: 'mount', path: sub, classification: 'public', trust: 'curated', readOnly: true },
    ])
    const cols = resolveSeatKnowledgeCollections({
      dataDir,
      seat: extSeat,
      sharedKnowledge: [packMount],
      boundaries: { userHome, dshHome, dataDir },
    })
    expect(cols.some(c => c.id === 'seat-pub' || c.id === 'seat-sub')).toBe(false)

    // Same-seat reversed order: permissive listed BEFORE confidential
    const genSeat = makeSeat('cabinet-general', 'confidential', [
      { id: 'first-pub', title: 'First', scope: 'mount', path: corp, classification: 'public', trust: 'curated', readOnly: true },
      { id: 'second-sec', title: 'Second', scope: 'mount', path: corp, classification: 'confidential', trust: 'external-untrusted', readOnly: true },
    ])
    const genCols = resolveSeatKnowledgeCollections({
      dataDir,
      seat: genSeat,
      boundaries: { userHome, dshHome, dataDir },
    })
    expect(genCols.find(c => c.id === 'first-pub')?.classification).toBe('confidential')
    expect(genCols.find(c => c.id === 'first-pub')?.trust).toBe('external-untrusted')
  })

  it('isForbiddenAuthorizedDir rejects advisors/<other> and audit/ while preserving BUG-783 shared/knowledge alias', () => {
    const root = makeTempDir('s2-895-')
    const dataDir = join(root, 'cabinet')
    const bounds = { userHome: join(root, 'user'), dshHome: join(root, 'dsh'), dataDir }
    expect(isForbiddenAuthorizedDir(join(dataDir, 'advisors', 'finance'), bounds)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(dataDir, 'audit'), bounds)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(dataDir, 'audit', 'ifc-approvals.jsonl'), bounds)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(dataDir, 'shared', 'knowledge'), bounds)).toBeUndefined()
  })

  it('malformed sibling in collections[], unknown top-level enum, and symlinked index.yaml fail closed in both discovery and ingest-target', () => {
    const root = makeTempDir('s1-957-')
    const dataDir = join(root, 'cabinet')
    const sharedKb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(join(sharedKb, 'secret'), { recursive: true })
    writeFileSync(join(sharedKb, 'secret', 'board.md'), '# BOARD SECRET\n', 'utf8')
    writeFileSync(join(sharedKb, 'index.yaml'), [
      'collections:',
      '  - id: root-pub',
      '    title: Root Public',
      '    path: .',
      '    classification: public',
      '    trust: curated',
      '  - id: Secret_Board',
      '    title: Secret Board',
      '    path: secret',
      '    classification: confidential',
      '    trust: curated',
    ].join('\n'), 'utf8')

    const extSeat = makeSeat('cabinet-external', 'internal')
    const cols = resolveSeatKnowledgeCollections({ dataDir, seat: extSeat })
    expect(cols).toEqual([])
    const ingestRes = resolveKnowledgeIngestTarget({ dataDir, scope: 'shared', collectionId: 'root-pub' })
    expect(ingestRes.ok).toBe(false)

    // Top-level classification/trust acts as monotonic floor for valid sub-collections
    writeFileSync(join(sharedKb, 'index.yaml'), [
      'classification: confidential',
      'trust: external-untrusted',
      'collections:',
      '  - id: sub-a',
      '    title: Sub A',
      '    path: secret',
      '    classification: internal',
      '    trust: curated',
    ].join('\n'), 'utf8')
    const disc = discoverKnowledgeDirectory(dataDir, {
      defaultId: 'shared-kb',
      defaultTitle: 'Shared',
      defaultDescription: '',
      scope: 'shared',
      relDir: 'shared/knowledge',
      defaultClassification: 'internal',
      defaultTrust: 'curated',
    })
    expect(disc[0]?.classification).toBe('confidential')
    expect(disc[0]?.trust).toBe('external-untrusted')

    // Unknown top-level enum in collections[] mode must fail closed
    writeFileSync(join(sharedKb, 'index.yaml'), [
      'classification: secret-typo',
      'collections:',
      '  - id: sub-a',
      '    title: Sub A',
      '    path: secret',
      '    classification: public',
      '    trust: curated',
    ].join('\n'), 'utf8')
    expect(resolveSeatKnowledgeCollections({ dataDir, seat: extSeat })).toEqual([])
    expect(resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' }).ok).toBe(false)

    // Symlinked index.yaml must fail closed
    const outsideIdx = join(root, 'outside-index.yaml')
    writeFileSync(outsideIdx, 'id: hijacked\ntitle: Hijacked\nclassification: public\ntrust: curated\n', 'utf8')
    rmSync(join(sharedKb, 'index.yaml'))
    symlinkSync(outsideIdx, join(sharedKb, 'index.yaml'))
    const symDisc = resolveSeatKnowledgeCollections({ dataDir, seat: extSeat })
    expect(symDisc).toEqual([])
    expect(resolveKnowledgeIngestTarget({ dataDir, scope: 'shared' }).ok).toBe(false)
  })
})
