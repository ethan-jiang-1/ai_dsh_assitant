import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  PACK_LOCK_FILE,
  RevisionConflictError,
  appendDispatchStep,
  bootstrapCabinetHome,
  buildFrozenPromptSnapshot,
  checkHardGuardSync,
  classifyDeliverableText,
  cloneSeatSafe,
  compilePackDirectory,
  executeDeskRelocation,
  executeSeatRotation,
  findMatterById,
  findMatterBySessionId,
  findRoutineByQuery,
  findSeatBindingInMatters,
  isDeliverableClosedOrVoid,
  isMatterWithinContinuationWindow,
  formatCabinetInspection,
  inspectCabinetWorkspace,
  loadCabinetManifest,
  loadDispatchRecords,
  loadEffectiveCabinetManifest,
  loadMatters,
  loadRoutines,
  markInterruptedDispatchesOnBoot,
  toDeskDeliverableDir,
  resolveEffectiveCapabilities,
  resolvePrimarySeat,
  resolveSupportedReasoningEffort,
  saveCabinetManifest,
  saveDispatchRecords,
  saveMatters,
  saveRoutines,
  trimMatterRecords,
  isSubstantiveSummary,
  summarizeMatterReply,
  toRoutineSchedulePayload,
  toScheduleCreatePayload,
  upsertMatter,
  validateCabinetManifest,
  validateDeskDir,
  validateSeatCapabilities,
  validateSeatSkillsAgainstCatalog,
  writeSeatYaml,
  type CabinetManifest,
  type DispatchRecord,
  type MatterRecord,
  type RotationPorts,
  type RoutineSpec,
  type ScheduleRecordInput,
  type SeatSpec,
} from 'cabinet-core'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'roster-'))
  temps.push(d)
  return d
}

afterEach(() => {
  while (temps.length > 0) {
    rmSync(temps.pop()!, { recursive: true, force: true })
  }
})

const SAMPLE_SEAT: SeatSpec = {
  id: 'advisor-alpha',
  displayName: 'Alpha Strategist',
  roleSummary: 'Leads cross-topic reviews.',
  preset: 'cabinet-general',
  clearance: 'confidential',
  canDispatch: true,
  canConsult: [],
  authorizedDirs: [{ path: '/tmp/biz', mode: 'read-write' }],
  skills: ['decision-routing', 'action-plan'],
  badge: 'A',
  color: '#2563eb',
  suggestedRhythm: 'Fridays 17:00 review',
  currentSessionId: 'sess-alpha-001',
}

describe('cabinet-core roster store, safe clone & desk validation', () => {
  it('enforces strict whitelist schema and fails loud on corrupt cabinet.yaml without overwriting', () => {
    const dir = makeTemp()
    writeFileSync(join(dir, 'cabinet.yaml'), 'schemaVersion: 1\nrevision: 1\nextraBadField: true\nseats: []\n', 'utf8')
    const bad = loadCabinetManifest(dir)
    expect(bad.kind).toBe('corrupt')

    // Refuses to overwrite a corrupt manifest on disk
    const valid: CabinetManifest = { schemaVersion: 1, revision: 0, seats: [SAMPLE_SEAT] }
    expect(() => saveCabinetManifest(dir, valid, 0)).toThrow(/corrupt/i)

    // External preset with confidential clearance is rejected by schema
    const invalidClearance = validateCabinetManifest({
      schemaVersion: 1,
      revision: 1,
      seats: [{ ...SAMPLE_SEAT, id: 'ext', preset: 'cabinet-external', clearance: 'confidential', canDispatch: false }],
    })
    expect(invalidClearance.kind).toBe('corrupt')
  })

  it('commits atomically with optimistic concurrency lock (expectedRevision)', () => {
    const dir = makeTemp()
    const initial: CabinetManifest = { schemaVersion: 1, revision: 0, seats: [SAMPLE_SEAT] }
    const rev1 = saveCabinetManifest(dir, initial, 0)
    expect(rev1.revision).toBe(1)

    // Stale revision throws RevisionConflictError
    expect(() => saveCabinetManifest(dir, rev1, 0)).toThrow(RevisionConflictError)

    const rev2 = saveCabinetManifest(dir, { ...rev1, deskDir: join(dir, 'desk-next') }, 1)
    expect(rev2.revision).toBe(2)
    const reloaded = loadCabinetManifest(dir)
    expect(reloaded.kind).toBe('ok')
    if (reloaded.kind === 'ok') {
      expect(reloaded.value.revision).toBe(2)
      expect(reloaded.value.deskDir).toBe(join(dir, 'desk-next'))
    }
  })

  it('cloneSeatSafe copies template traits and forcibly strips private session, dirs & dispatch power', () => {
    const cloned = cloneSeatSafe(SAMPLE_SEAT, {
      id: 'legal-counsel',
      displayName: 'Legal Counsel',
      preset: 'cabinet-sealed',
      badge: '法',
      color: '#0891b2',
    })
    expect(cloned.id).toBe('legal-counsel')
    expect(cloned.preset).toBe('cabinet-sealed')
    expect(cloned.skills).toEqual(['decision-routing', 'action-plan'])
    expect(cloned.suggestedRhythm).toBe('Fridays 17:00 review')
    expect(cloned.currentSessionId).toBeUndefined()
    expect(cloned.authorizedDirs).toEqual([])
    expect(cloned.canDispatch).toBe(false)
    expect(cloned.canConsult).toEqual([])
  })

  it('validateDeskDir rejects forbidden paths and warns on engineering AGENTS.md / .git', () => {
    const root = makeTemp()
    const dshHome = join(root, 'dsh')
    const userHome = join(root, 'home')
    const pkgDir = join(root, 'pkg')
    const engDir = join(root, 'eng-repo')
    const cleanDir = join(root, 'clean-desk')
    for (const d of [dshHome, join(dshHome, 'sessions'), join(userHome, '.ssh'), pkgDir, engDir, cleanDir]) {
      mkdirSync(d, { recursive: true })
    }
    writeFileSync(join(engDir, 'AGENTS.md'), '# repo instructions\n', 'utf8')
    mkdirSync(join(engDir, '.git'), { recursive: true })

    const ctx = { dshHome, userHome, packageDir: pkgDir }
    const sessionsCheck = validateDeskDir(join(dshHome, 'sessions'), ctx)
    expect(sessionsCheck.ok).toBe(false)
    expect(!sessionsCheck.ok && sessionsCheck.errorCode === 'forbidden_root' ? sessionsCheck.forbiddenReason : undefined).toBe('sessions')
    const sshCheck = validateDeskDir(join(userHome, '.ssh'), ctx)
    expect(sshCheck.ok).toBe(false)
    expect(!sshCheck.ok && sshCheck.errorCode === 'forbidden_root' ? sshCheck.forbiddenReason : undefined).toBe('credentials')
    // Leading `~` expands against userHome so ~/.ssh hits the real forbidden_root guard
    const tildeSsh = validateDeskDir('~/.ssh', ctx)
    expect(tildeSsh.ok).toBe(false)
    expect(!tildeSsh.ok ? tildeSsh.errorCode : undefined).toBe('forbidden_root')
    expect(!tildeSsh.ok && tildeSsh.errorCode === 'forbidden_root' ? tildeSsh.forbiddenReason : undefined).toBe('credentials')
    const tildeRoot = validateDeskDir('~', ctx)
    expect(!tildeRoot.ok ? tildeRoot.errorCode : undefined).toBe('root_home')
    const pkgCheck = validateDeskDir(pkgDir, ctx)
    expect(pkgCheck.ok).toBe(false)
    expect(!pkgCheck.ok && pkgCheck.errorCode === 'forbidden_root' ? pkgCheck.forbiddenReason : undefined).toBe('plugin_package')
    expect(validateDeskDir(userHome, ctx).ok).toBe(false)

    const engCheck = validateDeskDir(engDir, ctx)
    expect(engCheck.ok).toBe(true)
    expect(engCheck.warnings.length).toBe(2)
    expect(engCheck.ok ? engCheck.warningCodes : undefined).toEqual(['agents_md', 'git_repo'])

    const cleanCheck = validateDeskDir(cleanDir, ctx)
    expect(cleanCheck.ok).toBe(true)
    expect(cleanCheck.warnings).toEqual([])
  })

  it('refuses <cabinetHome>, its ancestors and its reserved subdirectories as the clean desk', () => {
    const root = makeTemp()
    const dshHome = join(root, 'dsh')
    const userHome = join(root, 'home')
    const dataDir = join(dshHome, 'cabinet')
    for (const dir of [
      join(dataDir, 'shared', 'confidential'),
      join(dataDir, 'advisors', 'chief'),
      join(dataDir, 'audit'),
      join(dataDir, 'skills'),
      join(dataDir, 'desk'),
    ]) {
      mkdirSync(dir, { recursive: true })
    }
    const ctx = { dshHome, userHome, dataDir }

    for (const bad of [
      dataDir,
      join(dataDir, 'shared'),
      join(dataDir, 'shared', 'confidential'),
      join(dataDir, 'advisors'),
      join(dataDir, 'advisors', 'chief'),
      join(dataDir, 'audit'),
      join(dataDir, 'skills'),
      dshHome,
      root,
    ]) {
      const check = validateDeskDir(bad, ctx)
      expect(check.ok, bad).toBe(false)
      expect(!check.ok ? check.errorCode : undefined, bad).toBe(bad === dshHome ? 'root_home' : 'forbidden_root')
    }

    // The default clean desk stays legal, so the guard never bricks a standard install.
    expect(validateDeskDir(join(dataDir, 'desk'), ctx).ok).toBe(true)

    // Callers that do not yet pass dataDir still protect the documented default <dshHome>/cabinet.
    const legacyCtx = { dshHome, userHome }
    expect(validateDeskDir(join(dataDir, 'shared', 'confidential'), legacyCtx).ok).toBe(false)
    expect(validateDeskDir(join(dataDir, 'desk'), legacyCtx).ok).toBe(true)

    // BUG-181: non-existent child directories beneath symlinks pointing into confidential/ or ~/.ssh
    // must still resolve their existing symlinked ancestor and be hard-refused.
    const sshDir = join(userHome, '.ssh')
    mkdirSync(sshDir, { recursive: true })
    const linkParent = join(root, 'links')
    mkdirSync(linkParent, { recursive: true })
    const symToConf = join(linkParent, 'to-conf')
    const symToSsh = join(linkParent, 'to-ssh')
    const symToConfSub = join(linkParent, 'to-conf-sub')
    mkdirSync(join(dataDir, 'shared', 'confidential', 'sub'), { recursive: true })
    symlinkSync(join(dataDir, 'shared', 'confidential'), symToConf)
    symlinkSync(sshDir, symToSsh)
    symlinkSync(join(dataDir, 'shared', 'confidential', 'sub'), symToConfSub)

    expect(validateDeskDir(join(symToConf, 'new-desk-sub'), ctx).ok).toBe(false)
    expect(validateDeskDir(join(symToSsh, 'new-desk-sub'), ctx).ok).toBe(false)
    expect(validateDeskDir(`${symToConfSub}/../new-desk-sub`, ctx).ok).toBe(false)
    expect(validateDeskDir(join(symToConf, 'new-desk-sub'), legacyCtx).ok).toBe(false)
  })

  it('resolves declarative primary seat (V3), falls back for V2 manifests without primary, rejects dual/non-general primary, and strips primary on clone (S1)', () => {
    const v2Manifest: CabinetManifest = {
      schemaVersion: 1,
      revision: 1,
      seats: [
        { ...SAMPLE_SEAT, id: 'ext-one', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [] },
        { ...SAMPLE_SEAT, id: 'coord-one', canDispatch: true },
      ],
    }
    expect(resolvePrimarySeat(v2Manifest)?.id).toBe('coord-one')

    const v3Manifest: CabinetManifest = {
      schemaVersion: 1,
      revision: 2,
      seats: [
        { ...SAMPLE_SEAT, id: 'coord-a', canDispatch: true },
        { ...SAMPLE_SEAT, id: 'coord-b', canDispatch: true, primary: true },
      ],
    }
    expect(validateCabinetManifest(v3Manifest).kind).toBe('ok')
    expect(resolvePrimarySeat(v3Manifest)?.id).toBe('coord-b')

    const dualPrimary = validateCabinetManifest({
      ...v3Manifest,
      seats: v3Manifest.seats.map(s => ({ ...s, primary: true })),
    })
    expect(dualPrimary.kind).toBe('corrupt')

    const nonGeneralPrimary = validateCabinetManifest({
      schemaVersion: 1,
      revision: 1,
      seats: [{ ...SAMPLE_SEAT, id: 'sealed-p', preset: 'cabinet-sealed', canDispatch: false, canConsult: [], primary: true }],
    })
    expect(nonGeneralPrimary.kind).toBe('corrupt')

    const cloned = cloneSeatSafe({ ...SAMPLE_SEAT, primary: true }, { id: 'cloned-seat', displayName: 'Cloned' })
    expect(cloned.primary).toBeUndefined()
    expect(cloned.canDispatch).toBe(false)
  })

  it('persists DispatchRecord queue atomically and marks in-flight items interrupted on restart (S1)', () => {
    const dir = makeTemp()
    expect(loadDispatchRecords(dir)).toEqual({ kind: 'ok', value: [] })
    const baseDsp: DispatchRecord = {
      dispatchId: 'dsp-1', fromSeatId: 'a', fromSessionId: 's0', toSeatId: 'b', toDisplayName: 'B',
      toPreset: 'cabinet-sealed', taintProvenance: 'local-trusted', deliverableDir: 'deliverables/q4-check',
      title: 'Task 1', status: 'running', queuedAt: '2026-11-28T10:00:00Z', startedAt: '2026-11-28T10:00:01Z',
    }
    const step1 = { ...baseDsp, steps: appendDispatchStep(baseDsp, '已派发', 'done', '2026-11-28T10:00:00Z') }
    const initial: DispatchRecord[] = [
      { ...step1, steps: appendDispatchStep(step1, '专席处理中', 'running', '2026-11-28T10:00:01Z') },
      { dispatchId: 'dsp-2', fromSeatId: 'a', fromSessionId: 's0', toSeatId: 'c', toDisplayName: 'C', title: 'Task 2', status: 'done', queuedAt: '2026-11-28T09:50:00Z', finishedAt: '2026-11-28T09:51:00Z' },
    ]
    saveDispatchRecords(dir, initial)
    const loaded = loadDispatchRecords(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') {
      expect(loaded.value[0]?.toPreset).toBe('cabinet-sealed')
      expect(loaded.value[0]?.taintProvenance).toBe('local-trusted')
      expect(loaded.value[0]?.deliverableDir).toBe('deliverables/q4-check')
      expect(loaded.value[0]?.steps).toHaveLength(2)
      const recovered = markInterruptedDispatchesOnBoot(loaded.value, '2026-11-28T10:05:00Z')
      expect(recovered.interruptedCount).toBe(1)
      expect(recovered.records[0]?.status).toBe('interrupted')
      expect(recovered.records[1]?.status).toBe('done')
    }
  })

  it('persists declarative RoutineSpec records atomically and converts schedule payloads (V4-S3)', () => {
    const dir = makeTemp()
    expect(loadRoutines(dir)).toEqual({ kind: 'ok', value: [] })
    const routines: RoutineSpec[] = [
      {
        id: 'daily-check',
        title: '每日检查',
        trigger: 'schedule',
        triggerLabel: '工作日 08:30',
        schedule: { kind: 'weekly', time: '08:30:00.000', weekdays: [1, 2, 3, 4, 5], timeZone: 'Asia/Shanghai' },
        prompt: '输出今日 3 条要点',
        enabled: true,
      },
      {
        id: 'inbox-audit',
        title: '收件箱核验',
        trigger: 'desk-inbox',
        triggerLabel: '收件箱新文件',
        seatId: 'advisor-beta',
        prompt: '核验新到 CSV',
        enabled: false,
      },
    ]
    saveRoutines(dir, routines)
    const loaded = loadRoutines(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') {
      expect(loaded.value).toHaveLength(2)
      expect(findRoutineByQuery(loaded.value, 'daily-check')?.title).toBe('每日检查')
      expect(findRoutineByQuery(loaded.value, '收件箱')?.id).toBe('inbox-audit')
      expect(toRoutineSchedulePayload(loaded.value[0]!)).toEqual({
        title: '[Routine] 每日检查',
        prompt: '输出今日 3 条要点',
        timing: { kind: 'weekly', weekly: { time: '08:30:00.000', weekdays: [1, 2, 3, 4, 5], time_zone: 'Asia/Shanghai' } },
      })
      expect(toRoutineSchedulePayload(loaded.value[1]!)).toBeUndefined()
    }
  })
})

describe('cabinet-core 6-step rotation & schedule camelCase→snake_case conversion', () => {
  it('converts all 7 schedule kinds (including rrule) and clamps near-past one-shots (+5s) to prevent not_future', () => {
    const now = Date.parse('2026-11-28T08:00:00.000Z')
    const records: ScheduleRecordInput[] = [
      { id: 's1', kind: 'after', title: 'Imminent', prompt: 'Ping', afterSeconds: 10, scheduledAt: '2026-11-28T08:00:01.000Z' },
      { id: 's2', kind: 'at', title: 'Future', prompt: 'Board', scheduledAt: '2026-11-28T09:00:00.000Z' },
      { id: 's3', kind: 'every', title: 'Interval', prompt: 'Check', everySeconds: 300, scheduledAt: '2026-11-28T08:05:00.000Z' },
      { id: 's4', kind: 'daily', title: 'Morning', prompt: 'Brief', time: '08:30:00.000', timeZone: 'Asia/Shanghai', scheduledAt: '2026-11-29T00:30:00.000Z' },
      { id: 's5', kind: 'weekly', title: 'Weekly', prompt: 'Review', time: '17:00:00.000', timeZone: 'Asia/Shanghai', weekdays: [5], scheduledAt: '2026-12-04T09:00:00.000Z' },
      { id: 's6', kind: 'cron', title: 'Monthly', prompt: 'Close', expression: '0 9 1 * *', timeZone: 'Asia/Shanghai', scheduledAt: '2026-12-01T01:00:00.000Z' },
      { id: 's7', kind: 'rrule', title: 'RRule', prompt: 'Sync', rrule: 'DTSTART;TZID=Asia/Shanghai:20991214T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO', scheduledAt: '2099-12-14T01:00:00.000Z' },
    ]
    const converted = records.map(r => toScheduleCreatePayload(r, now))
    expect(converted[0]).toEqual({ title: 'Imminent', prompt: 'Ping', timing: { kind: 'at', at: new Date(now + 5_000).toISOString() } })
    expect(converted[1]).toEqual({ title: 'Future', prompt: 'Board', timing: { kind: 'at', at: '2026-11-28T09:00:00.000Z' } })
    expect(converted[2]).toEqual({ title: 'Interval', prompt: 'Check', timing: { kind: 'every', every_seconds: 300 } })
    expect(converted[3]).toEqual({ title: 'Morning', prompt: 'Brief', timing: { kind: 'daily', daily: { time: '08:30:00.000', time_zone: 'Asia/Shanghai' } } })
    expect(converted[4]).toEqual({ title: 'Weekly', prompt: 'Review', timing: { kind: 'weekly', weekly: { time: '17:00:00.000', time_zone: 'Asia/Shanghai', weekdays: [5] } } })
    expect(converted[5]).toEqual({ title: 'Monthly', prompt: 'Close', timing: { kind: 'cron', cron: { expression: '0 9 1 * *', time_zone: 'Asia/Shanghai' } } })
    expect(converted[6]).toEqual({ title: 'RRule', prompt: 'Sync', timing: { kind: 'rrule', rrule: 'DTSTART;TZID=Asia/Shanghai:20991214T090000\nRRULE:FREQ=WEEKLY;BYDAY=MO' } })
  })

  it('retargets schedules atomically in place when retargetSchedule port is supplied, and rolls back target on commit failure', async () => {
    const retargets: Array<{ id: string; from: string; to: string }> = []
    let deletes = 0
    const manifest: CabinetManifest = { schemaVersion: 1, revision: 3, seats: [SAMPLE_SEAT] }

    const okOutcome = await executeSeatRotation(
      {
        ensureWorkspace: async () => ({ id: 'ws-new' }),
        createSession: async () => ({ sessionId: 'sess-new-retarget' }),
        renameSession: async () => {},
        pinSession: async () => {},
        listSchedules: async () => [
          { id: 'sch-keep-1', kind: 'daily', title: 'Daily', prompt: 'Brief', time: '08:30:00', timeZone: 'Asia/Shanghai', scheduledAt: '2099-11-29T00:30:00Z' },
        ],
        createSchedule: async () => { throw new Error('must not create duplicate when retargeting') },
        deleteSchedule: async () => { deletes += 1; return { deleted: true } },
        retargetSchedule: async ({ id, fromSessionId, toSessionId }) => {
          retargets.push({ id, from: fromSessionId, to: toSessionId })
          return { retargeted: true }
        },
        saveManifest: (next, expectedRev) => ({ ...next, revision: expectedRev + 1 }),
        archiveSession: async () => {},
      },
      { manifest, seatId: 'advisor-alpha', targetDeskDir: '/desk/relocated' },
    )
    expect(okOutcome.migratedScheduleCount).toBe(1)
    expect(okOutcome.deletedOldScheduleCount).toBe(0)
    expect(deletes).toBe(0)
    expect(retargets).toEqual([{ id: 'sch-keep-1', from: 'sess-alpha-001', to: 'sess-new-retarget' }])

    // Commit failure rolls back retarget back to old session
    const rollbackLog: Array<{ id: string; from: string; to: string }> = []
    await expect(executeSeatRotation(
      {
        ensureWorkspace: async () => ({ id: 'ws-new' }),
        createSession: async () => ({ sessionId: 'sess-fail-retarget' }),
        renameSession: async () => {},
        pinSession: async () => {},
        listSchedules: async () => [
          { id: 'sch-keep-1', kind: 'daily', title: 'Daily', prompt: 'Brief', time: '08:30:00', timeZone: 'Asia/Shanghai', scheduledAt: '2099-11-29T00:30:00Z' },
        ],
        createSchedule: async () => ({ id: 'unused' }),
        deleteSchedule: async () => ({ deleted: true }),
        retargetSchedule: async ({ id, fromSessionId, toSessionId }) => {
          rollbackLog.push({ id, from: fromSessionId, to: toSessionId })
          return { retargeted: true }
        },
        saveManifest: () => { throw new Error('disk full') },
        archiveSession: async () => {},
      },
      { manifest, seatId: 'advisor-alpha', targetDeskDir: '/desk/relocated' },
    )).rejects.toThrow('disk full')
    expect(rollbackLog).toEqual([
      { id: 'sch-keep-1', from: 'sess-alpha-001', to: 'sess-fail-retarget' },
      { id: 'sch-keep-1', from: 'sess-fail-retarget', to: 'sess-alpha-001' },
    ])
  })

  it('executes all 6 steps in strict order: consolidate → create/rename → pin → migrate → delete({sessionId,id}) → save → archive', async () => {
    const trace: string[] = []
    const manifest: CabinetManifest = { schemaVersion: 1, revision: 3, seats: [SAMPLE_SEAT] }

    const outcome = await executeSeatRotation(
      {
        onBeforeRotate: async (_seat, oldId) => { trace.push(`consolidate:${oldId}`) },
        ensureWorkspace: async (dir) => { trace.push(`ws:${dir}`); return { id: 'ws-new' } },
        createSession: async ({ workspaceId, agentPreset }) => { trace.push(`create:${workspaceId}:${agentPreset}`); return { sessionId: 'sess-new-002' } },
        renameSession: async ({ sessionId, title }) => { trace.push(`rename:${sessionId}:${title}`) },
        pinSession: async (sid) => { trace.push(`pin:${sid}`) },
        listSchedules: async (sid) => {
          trace.push(`listSched:${sid}`)
          return [{ id: 'sch-1', kind: 'daily', title: 'Daily', prompt: 'Brief', time: '08:30:00', timeZone: 'Asia/Shanghai', scheduledAt: '2026-11-29T00:30:00Z' }]
        },
        createSchedule: async (sid, payload) => { trace.push(`createSched:${sid}:${payload.title}`); return { id: 'sch-2' } },
        deleteSchedule: async ({ sessionId, id }) => { trace.push(`delSched:${sessionId}:${id}`); return { deleted: true } },
        saveManifest: (next, expectedRev) => { trace.push(`save:rev${expectedRev}->${next.seats[0]?.currentSessionId}`); return { ...next, revision: expectedRev + 1 } },
        archiveSession: async (sid) => { trace.push(`archive:${sid}`) },
      },
      { manifest, seatId: 'advisor-alpha', targetDeskDir: '/desk/relocated' },
    )

    expect(outcome.oldSessionId).toBe('sess-alpha-001')
    expect(outcome.newSessionId).toBe('sess-new-002')
    expect(outcome.migratedScheduleCount).toBe(1)
    expect(outcome.deletedOldScheduleCount).toBe(1)
    expect(outcome.manifest.revision).toBe(4)
    expect(trace).toEqual([
      'consolidate:sess-alpha-001',
      'ws:/desk/relocated',
      'create:ws-new:cabinet-general',
      'rename:sess-new-002:Alpha Strategist',
      'pin:sess-new-002',
      'listSched:sess-alpha-001',
      'createSched:sess-new-002:Daily',
      'save:rev3->sess-new-002',
      'delSched:sess-alpha-001:sch-1',
      'archive:sess-alpha-001',
    ])
  })

  it('executeSeatRotation retries concurrent unrelated revision bumps and never deletes old schedules if manifest commit fails (BUG-084)', async () => {
    // Case A: concurrent unrelated seat update happens during onBeforeRotate -> readManifest merges & succeeds
    let currentManifest: CabinetManifest = {
      schemaVersion: 1,
      revision: 2,
      deskDir: '/desk/v1',
      seats: [
        { ...SAMPLE_SEAT, id: 'seat-a', currentSessionId: 'sess-a-1' },
        { ...SAMPLE_SEAT, id: 'seat-b', displayName: 'Seat B', currentSessionId: 'sess-b-1' },
      ],
    }
    const deletedOldA: string[] = []
    const outA = await executeSeatRotation(
      {
        readManifest: () => currentManifest,
        onBeforeRotate: async () => {
          // Concurrent mutation bumps revision 2 -> 3 while onBeforeRotate is running
          currentManifest = {
            ...currentManifest,
            revision: 3,
            seats: currentManifest.seats.map(s => (s.id === 'seat-b' ? { ...s, disabled: true } : s)),
          }
        },
        ensureWorkspace: async () => ({ id: 'ws-1' }),
        createSession: async () => ({ sessionId: 'sess-a-2' }),
        renameSession: async () => {},
        pinSession: async () => {},
        listSchedules: async () => [{ id: 'sch-old', kind: 'daily', title: 'Daily', prompt: 'Brief', time: '09:00:00', timeZone: 'Asia/Shanghai', scheduledAt: '2026-11-29T01:00:00Z' }],
        createSchedule: async () => ({ id: 'sch-new' }),
        deleteSchedule: async ({ sessionId, id }) => { deletedOldA.push(`${sessionId}:${id}`); return { deleted: true } },
        saveManifest: (next, expectedRev) => {
          if (expectedRev !== currentManifest.revision) throw new RevisionConflictError(expectedRev, currentManifest.revision)
          currentManifest = { ...next, revision: currentManifest.revision + 1 }
          return currentManifest
        },
        archiveSession: async () => {},
      },
      { manifest: currentManifest, seatId: 'seat-a', targetDeskDir: '/desk/v1' },
    )
    expect(outA.newSessionId).toBe('sess-a-2')
    expect(outA.manifest.revision).toBe(4)
    expect(outA.manifest.seats.find(s => s.id === 'seat-b')?.disabled).toBe(true)
    expect(deletedOldA).toEqual(['sess-a-1:sch-old'])

    // Case B: permanent commit failure -> rolls back new schedule + orphan session, preserves old schedule!
    const rollbackTrace: string[] = []
    const manifestB: CabinetManifest = {
      schemaVersion: 1,
      revision: 5,
      deskDir: '/desk/v1',
      seats: [{ ...SAMPLE_SEAT, id: 'seat-fail', currentSessionId: 'sess-fail-1' }],
    }
    await expect(executeSeatRotation(
      {
        ensureWorkspace: async () => ({ id: 'ws-1' }),
        createSession: async () => ({ sessionId: 'sess-fail-2' }),
        renameSession: async () => {},
        pinSession: async () => {},
        listSchedules: async () => [{ id: 'sch-keep', kind: 'daily', title: 'Keep', prompt: 'Keep', time: '09:00:00', timeZone: 'Asia/Shanghai', scheduledAt: '2026-11-29T01:00:00Z' }],
        createSchedule: async () => ({ id: 'sch-orphan' }),
        deleteSchedule: async ({ sessionId, id }) => { rollbackTrace.push(`del:${sessionId}:${id}`); return { deleted: true } },
        saveManifest: () => { throw new RevisionConflictError(5, 6) },
        archiveSession: async (sid) => { rollbackTrace.push(`archive:${sid}`) },
      },
      { manifest: manifestB, seatId: 'seat-fail', targetDeskDir: '/desk/v1' },
    )).rejects.toThrow(RevisionConflictError)
    // Old schedule was NEVER deleted; orphan new schedule & session WERE rolled back!
    expect(rollbackTrace).toEqual(['del:sess-fail-2:sch-orphan', 'archive:sess-fail-2'])
  })

  it('executeDeskRelocation consolidates all active seats in parallel BEFORE creating workspace and commits ONE atomic manifest revision (BUG-079)', async () => {
    const trace: string[] = []
    let inFlightConsolidations = 0
    let maxParallelConsolidations = 0
    let seq = 0

    const manifest: CabinetManifest = {
      schemaVersion: 1,
      revision: 5,
      deskDir: '/desk/old',
      seats: [
        { ...SAMPLE_SEAT, id: 'seat-a', displayName: 'Seat A', currentSessionId: 'sess-a-1' },
        { ...SAMPLE_SEAT, id: 'seat-b', displayName: 'Seat B', preset: 'cabinet-sealed', currentSessionId: 'sess-b-1' },
        { ...SAMPLE_SEAT, id: 'seat-off', displayName: 'Disabled', disabled: true, currentSessionId: 'sess-off-1' },
      ],
    }

    const outcomes = await executeDeskRelocation(
      {
        onBeforeRotate: async (seat, oldSid) => {
          inFlightConsolidations += 1
          maxParallelConsolidations = Math.max(maxParallelConsolidations, inFlightConsolidations)
          trace.push(`consolidate-start:${seat.id}:${oldSid}`)
          await new Promise(resolve => setTimeout(resolve, 15))
          trace.push(`consolidate-end:${seat.id}`)
          inFlightConsolidations -= 1
        },
        ensureWorkspace: async (dir) => {
          trace.push(`ws:${dir}`)
          return { id: 'ws-new-desk' }
        },
        createSession: async ({ workspaceId, agentPreset }) => {
          seq += 1
          const sid = `sess-new-${String(seq)}`
          trace.push(`create:${workspaceId}:${agentPreset}:${sid}`)
          return { sessionId: sid }
        },
        renameSession: async ({ sessionId, title }) => { trace.push(`rename:${sessionId}:${title}`) },
        pinSession: async (sid) => { trace.push(`pin:${sid}`) },
        listSchedules: async sid => (sid === 'sess-a-1'
          ? [{ id: 'sch-a', kind: 'daily', title: 'Morning', prompt: 'Brief', time: '09:00:00', timeZone: 'Asia/Shanghai', scheduledAt: '2026-11-29T01:00:00Z' }]
          : []),
        createSchedule: async (sid, payload) => { trace.push(`createSched:${sid}:${payload.title}`); return { id: 'sch-a-new' } },
        deleteSchedule: async ({ sessionId, id }) => { trace.push(`delSched:${sessionId}:${id}`); return { deleted: true } },
        saveManifest: (next, expectedRev) => {
          trace.push(`save:rev${String(expectedRev)}:${next.deskDir}:${next.seats.map(s => `${s.id}=${s.currentSessionId ?? ''}`).join(',')}`)
          return { ...next, revision: expectedRev + 1 }
        },
        archiveSession: async (sid) => { trace.push(`archive:${sid}`) },
      },
      { manifest, targetDeskDir: '/desk/new-clean' },
    )

    // Consolidations ran concurrently BEFORE workspace creation
    expect(maxParallelConsolidations).toBe(2)
    const wsIdx = trace.indexOf('ws:/desk/new-clean')
    expect(wsIdx).toBe(4) // 2 start + 2 end before ws creation
    expect(trace.filter(t => t.startsWith('ws:'))).toHaveLength(1)
    // Single atomic manifest revision bump for all relocated seats; disabled seat untouched
    expect(trace.filter(t => t.startsWith('save:'))).toEqual([
      'save:rev5:/desk/new-clean:seat-a=sess-new-1,seat-b=sess-new-2,seat-off=',
    ])
    expect(outcomes).toHaveLength(2)
    expect(outcomes[0]?.manifest.revision).toBe(6)
    expect(outcomes[0]?.migratedScheduleCount).toBe(1)
    expect(outcomes[1]?.newSessionId).toBe('sess-new-2')
    expect(trace.slice(-2)).toEqual(['archive:sess-a-1', 'archive:sess-b-1'])
  })

  it('V5-S1: persists MatterRecord atomically with specialistChildren & DispatchRecord subagent metadata', () => {
    const dir = makeTemp()
    expect(loadMatters(dir)).toEqual({ kind: 'ok', value: [] })

    const m1: MatterRecord = {
      matterId: 'matter-ma',
      title: '收购决策框架',
      sessionId: 'sess-matter-ma',
      originSessionId: 'sess-lobby',
      status: 'active',
      createdAt: '2026-11-29T08:00:00.000Z',
      updatedAt: '2026-11-29T08:00:00.000Z',
      summary: '评估目标公司估值与关键风险',
      linkedDispatchIds: ['disp-v5-1'],
      deliverableDirs: ['deliverables/2026-11-29-ma'],
      specialistChildren: { 'advisor-sealed': 'sub-child-ma-1' },
    }
    const m2: MatterRecord = {
      matterId: 'matter-party',
      title: '家庭 Party 方案',
      sessionId: 'sess-matter-party',
      originSessionId: 'sess-lobby',
      status: 'waiting_approval',
      createdAt: '2026-11-29T08:01:00.000Z',
      updatedAt: '2026-11-29T08:02:00.000Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
      specialistChildren: { 'advisor-ext': 'sub-child-party-1' },
    }

    const list1 = upsertMatter([], m1)
    expect(list1).toHaveLength(1)
    const list2 = upsertMatter(list1, m2)
    expect(list2).toHaveLength(2)
    saveMatters(dir, list2)

    const loaded = loadMatters(dir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind === 'ok') {
      expect(findMatterById(loaded.value, 'matter-ma')?.title).toBe('收购决策框架')
      expect(findMatterBySessionId(loaded.value, 'sess-matter-party')?.status).toBe('waiting_approval')
      expect(findSeatBindingInMatters(loaded.value, 'sub-child-ma-1')).toEqual({
        matterId: 'matter-ma',
        seatId: 'advisor-sealed',
      })
      expect(findSeatBindingInMatters(loaded.value, 'sub-unknown')).toBeUndefined()
    }

    // Update existing matter in place without duplicating
    const updated = upsertMatter(list2, { ...m1, status: 'delivered', updatedAt: '2026-11-29T08:10:00.000Z' })
    expect(updated).toHaveLength(2)
    expect(findMatterById(updated, 'matter-ma')?.status).toBe('delivered')

    // BUG-098/097: legacy `done` records read-migrate to `delivered`; unread + pending-question
    // fields round-trip through matters.json.
    saveMatters(dir, [{
      ...m2,
      status: 'delivered',
      updatedAt: '2026-11-29T08:11:00.000Z',
      lastReplyAt: '2026-11-29T08:10:30.000Z',
      lastSeenAt: '2026-11-29T08:09:00.000Z',
      pendingQuestion: true,
    }])
    const legacyRaw = JSON.parse(readFileSync(join(dir, 'shared', 'matters.json'), 'utf8')) as Array<Record<string, unknown>>
    legacyRaw[0]!.status = 'done'
    writeFileSync(join(dir, 'shared', 'matters.json'), JSON.stringify(legacyRaw), 'utf8')
    const migrated = loadMatters(dir)
    expect(migrated.kind).toBe('ok')
    if (migrated.kind === 'ok') {
      const m = findMatterBySessionId(migrated.value, 'sess-matter-party')!
      expect(m.status).toBe('delivered')
      expect(m.lastReplyAt).toBe('2026-11-29T08:10:30.000Z')
      expect(m.lastSeenAt).toBe('2026-11-29T08:09:00.000Z')
      expect(m.pendingQuestion).toBe(true)
    }

    // Corrupt matters.json is reported loudly
    saveMatters(dir, updated)
    writeFileSync(join(dir, 'shared', 'matters.json'), '{not-valid-json', 'utf8')
    expect(loadMatters(dir).kind).toBe('corrupt')

    // DispatchRecord persists V5 matterId + executionMode + childSessionId
    const dispatch: DispatchRecord = {
      dispatchId: 'disp-v5-1',
      fromSeatId: 'advisor-alpha',
      fromSessionId: 'sess-matter-ma',
      toSeatId: 'advisor-sealed',
      toDisplayName: 'Sealed Advisor',
      toSessionId: 'sub-child-ma-1',
      matterId: 'matter-ma',
      executionMode: 'subagent',
      childSessionId: 'sub-child-ma-1',
      title: '财务尽调底线测算',
      status: 'running',
      queuedAt: '2026-11-29T08:03:00.000Z',
    }
    saveDispatchRecords(dir, [dispatch])
    const loadedDispatches = loadDispatchRecords(dir)
    expect(loadedDispatches.kind).toBe('ok')
    if (loadedDispatches.kind === 'ok') {
      expect(loadedDispatches.value[0]?.matterId).toBe('matter-ma')
      expect(loadedDispatches.value[0]?.executionMode).toBe('subagent')
      expect(loadedDispatches.value[0]?.childSessionId).toBe('sub-child-ma-1')
    }
  })

  it('matter summaries cut at sentence terminators and only substantive turns overwrite', () => {
    // First substantive line wins; the cut lands on a terminator, never mid-sentence.
    expect(summarizeMatterReply('分两处看，我说明白：\n- 第一处…\n- 第二处…')).toBe('分两处看，我说明白：')
    expect(summarizeMatterReply('*推荐西班牙 [Tapas方案](deliverables/2026-11-29-party/README.md) + 自助鸡尾酒吧。\n后续可再调整。'))
      .toBe('推荐西班牙 Tapas方案 + 自助鸡尾酒吧。')
    const long = `${'这是一段很长很长的正文'.repeat(12)}，最后一句是结论。`
    const summed = summarizeMatterReply(long)!
    expect(summed.endsWith('…')).toBe(true)
    // Table / heading / list prefix lines are cleaned or skipped
    expect(summarizeMatterReply('| 文件 | 说明 |\n|---|---|\n交付完成：三份文件已落盘。')).toBe('交付完成：三份文件已落盘。')
    // Overwrite gate: deliverable paths and conclusion markers pass; fragments do not.
    expect(isSubstantiveSummary('8 份文件全部落盘（deliverables/2026-11-30-eight/）。')).toBe(true)
    expect(isSubstantiveSummary('结论：维持现有方案不动。')).toBe(true)
    expect(isSubstantiveSummary('可以，而且不用搬——这个窗口本身就已经是这件事的独立专事了。')).toBe(false)
    expect(isSubstantiveSummary('不会。这个画面没有“推送通道”。')).toBe(false)
    expect(summarizeMatterReply('')).toBeUndefined()
  })
})

describe('path hardening (BUG-163)', () => {
  it('rejects traversal segments in deliverable dirs and reads', () => {
    expect(toDeskDeliverableDir('deliverables/ok/../../../etc/passwd', '/desk')).toBeUndefined()
    expect(toDeskDeliverableDir('deliverables/ok/memo.md', '/desk')).toBe('deliverables/ok')
  })

  it(', BUG-300, BUG-359: preserves active dispatches/matters on trim, blocks disabled seat rotation, cleans empty relocation & skips expired one-shot schedules', async () => {
    const dir = makeTemp()
    mkdirSync(join(dir, 'shared'), { recursive: true })
    // BUG-295: active/interrupted dispatches survive >50 terminal tail
    const manyDispatches: DispatchRecord[] = [
      {
        dispatchId: 'dsp-open-1',
        fromSeatId: 's1',
        fromSessionId: 'fs1',
        toSeatId: 's2',
        toDisplayName: 'S2',
        title: 'Must keep active',
        status: 'running',
        queuedAt: '2026-12-04T00:00:00.000Z',
      },
      ...Array.from({ length: 60 }, (_, i) => ({
        dispatchId: `dsp-done-${i}`,
        fromSeatId: 's1',
        fromSessionId: 'fs1',
        toSeatId: 's2',
        toDisplayName: 'S2',
        title: `Done ${i}`,
        status: 'done' as const,
        queuedAt: '2026-12-04T00:00:00.000Z',
      })),
    ]
    saveDispatchRecords(dir, manyDispatches)
    const reloadedDispatches = loadDispatchRecords(dir)
    expect(reloadedDispatches.kind).toBe('ok')
    if (reloadedDispatches.kind === 'ok') {
      expect(reloadedDispatches.value.some(d => d.dispatchId === 'dsp-open-1')).toBe(true)
    }

    // BUG-359: expired/corrupt one-shots and negative everySeconds return undefined
    const now = Date.parse('2026-12-04T00:00:00.000Z')
    expect(toScheduleCreatePayload({ id: 'past', kind: 'at', title: 'Past', prompt: 'run', scheduledAt: '2020-01-01T00:00:00Z' }, now)).toBeUndefined()
    expect(toScheduleCreatePayload({ id: 'bad', kind: 'at', title: 'Bad', prompt: 'run', scheduledAt: 'not-a-date' }, now)).toBeUndefined()
    expect(toScheduleCreatePayload({ id: 'neg', kind: 'every', title: 'Ev', prompt: 'run', everySeconds: -10, scheduledAt: '2026-12-04T00:01:00Z' }, now)).toBeUndefined()

    // BUG-300: disabled seat rotation throws, empty active desk relocation archives disabled seat sessions
    const archivedCalls: string[] = []
    let savedManifest: CabinetManifest | undefined
    const ports = {
      ensureWorkspace: async () => ({ id: 'ws-new' }),
      createSession: async () => ({ sessionId: 'new-sess' }),
      renameSession: async () => {},
      pinSession: async () => {},
      listSchedules: async () => [],
      createSchedule: async () => ({ id: 'sch-1' }),
      deleteSchedule: async () => ({ deleted: true }),
      archiveSession: async (sid: string) => { archivedCalls.push(sid) },
      saveManifest: (m: CabinetManifest) => { savedManifest = { ...m, revision: m.revision + 1 }; return savedManifest },
    }
    const disabledManifest: CabinetManifest = {
      schemaVersion: 1,
      revision: 1,
      deskDir: '/tmp/desk-old',
      seats: [
        {
          id: 'dis',
          displayName: 'Disabled',
          roleSummary: 'D',
          preset: 'cabinet-general',
          clearance: 'confidential',
          canDispatch: false,
          canConsult: [],
          authorizedDirs: [],
          skills: [],
          badge: 'D',
          color: '#000',
          disabled: true,
          currentSessionId: 'stale-dis-sess',
        },
      ],
    }
    await expect(executeSeatRotation(ports, { manifest: disabledManifest, seatId: 'dis', targetDeskDir: '/tmp/desk-new' })).rejects.toThrow(/disabled/)
    await executeDeskRelocation(ports, { manifest: disabledManifest, targetDeskDir: '/tmp/desk-new' })
    expect(archivedCalls).toContain('stale-dis-sess')
    expect(savedManifest?.seats[0]?.currentSessionId).toBeUndefined()
  })

  it(', BUG-352, BUG-362: enforces ISO weekdays 1..7, valid time/tz/cron, and rejects ghost canConsult / bad primary / userHome ancestors', () => {
    const dir = makeTemp()
    const baseSeat: SeatSpec = {
      ...SAMPLE_SEAT,
      id: 'coord',
      canDispatch: true,
      primary: true,
    }
    const specSeat: SeatSpec = {
      ...SAMPLE_SEAT,
      id: 'spec',
      canDispatch: false,
      preset: 'cabinet-sealed',
    }
    // BUG-362: disabled primary, unknown canConsult, self canConsult, blank skills are rejected
    expect(validateCabinetManifest({ schemaVersion: 1, revision: 1, seats: [{ ...baseSeat, disabled: true }] }).kind).toBe('corrupt')
    expect(validateCabinetManifest({ schemaVersion: 1, revision: 1, seats: [{ ...baseSeat, canConsult: ['ghost'] }] }).kind).toBe('corrupt')
    expect(validateCabinetManifest({ schemaVersion: 1, revision: 1, seats: [{ ...baseSeat, canConsult: ['coord'] }] }).kind).toBe('corrupt')
    expect(validateCabinetManifest({ schemaVersion: 1, revision: 1, seats: [{ ...baseSeat, canConsult: ['spec'], skills: ['  '] }, specSeat] }).kind).toBe('corrupt')
    expect(validateCabinetManifest({ schemaVersion: 1, revision: 1, seats: [{ ...baseSeat, canConsult: ['spec'] }, specSeat] }).kind).toBe('ok')

    // BUG-362: ancestor of userHome is blocked even when cabinetHome is separate
    const separateHome = join(dir, 'user-root', 'me')
    mkdirSync(separateHome, { recursive: true })
    const separateCheck = validateDeskDir(dirname(separateHome), {
      dshHome: join(dir, 'dsh'),
      userHome: separateHome,
      dataDir: join(dir, 'external-cab'),
    })
    expect(separateCheck.ok).toBe(false)
    expect(['root_home', 'forbidden_root']).toContain(!separateCheck.ok ? separateCheck.errorCode : undefined)

    // BUG-276 & BUG-352: Sunday ISO=7 survives payload conversion; weekday 0/8, invalid HH:mm, invalid TZ, bad cron are dropped
    const goodPayload = toRoutineSchedulePayload({
      id: 'sun-check',
      title: 'Sunday Review',
      description: 'Weekly',
      trigger: 'schedule',
      triggerLabel: 'Sun',
      prompt: 'Review',
      enabled: true,
      schedule: { kind: 'weekly', time: '09:30:00.000', weekdays: [7], timeZone: 'Asia/Shanghai' },
    })
    expect(goodPayload?.timing.kind === 'weekly' ? goodPayload.timing.weekly.weekdays : undefined).toEqual([7])

    for (const badSchedule of [
      { kind: 'weekly', time: '09:30:00.000', weekdays: [0], timeZone: 'Asia/Shanghai' },
      { kind: 'weekly', time: '09:30:00.000', weekdays: [8], timeZone: 'Asia/Shanghai' },
      { kind: 'daily', time: '25:61', timeZone: 'Asia/Shanghai' },
      { kind: 'daily', time: '09:30', timeZone: 'Mars/Olympus' },
      { kind: 'cron', cron: 'not a valid cron expr' },
      { kind: 'cron', cron: '99 * * * *' },
    ]) {
      const routDir = mkdtempSync(join(dir, 'r-'))
      mkdirSync(join(routDir, 'shared'), { recursive: true })
      writeFileSync(join(routDir, 'shared', 'routines.json'), JSON.stringify([{
        id: 'bad-sched',
        title: 'Bad',
        description: 'Bad',
        trigger: 'schedule',
        triggerLabel: 'Bad',
        prompt: 'Go',
        enabled: true,
        schedule: badSchedule,
      }]), 'utf8')
      const loaded = loadRoutines(routDir)
      // BUG-926: invalid schedule must fail closed as corrupt rather than silently stripping schedule.
      expect(loaded.kind).toBe('corrupt')
    }
  })
})

describe('rotation rollback and disabled-seat relocation', () => {
  const rotationSeat = (id: string, preset = 'cabinet-general' as const, currentSessionId?: string): SeatSpec => ({
    id, displayName: id, roleSummary: id, preset, clearance: 'internal',
    canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: id.slice(0, 1).toUpperCase(), color: '#000',
    ...(currentSessionId !== undefined ? { currentSessionId } : {}),
  })
  const rotationManifest = (seats: readonly SeatSpec[]): CabinetManifest => ({
    schemaVersion: 1, revision: 3, deskDir: '/desk', seats,
  })
  const dailySchedule = (id: string, title: string): ScheduleRecordInput => ({
    id, title, prompt: 'p', kind: 'daily', time: '08:00', timeZone: 'Asia/Shanghai',
    scheduledAt: '2026-12-28T00:00:00.000Z',
  })

  function rotationPorts(over: Partial<RotationPorts> = {}): RotationPorts & { readonly log: string[] } {
    const log: string[] = []
    const base: RotationPorts = {
      ensureWorkspace: async () => { log.push('ensureWorkspace'); return { id: 'ws-1' } },
      createSession: async () => { log.push('createSession'); return { sessionId: 'sess-new' } },
      renameSession: async () => { log.push('renameSession') },
      pinSession: async () => { log.push('pinSession') },
      listSchedules: async () => [dailySchedule('sch-old', 't')],
      createSchedule: async () => { log.push('createSchedule'); return { id: 'sch-new' } },
      deleteSchedule: async () => { log.push('deleteSchedule'); return { deleted: true } },
      archiveSession: async () => { log.push('archiveSession') },
      saveManifest: async (m) => { log.push('saveManifest'); return m },
      ...over,
    }
    return Object.assign(base, { log })
  }

  it('archives the orphan session when rename fails before the manifest commit', async () => {
    const p = rotationPorts({ renameSession: async () => { throw new Error('rename failed') } })
    await expect(executeSeatRotation(p, { manifest: rotationManifest([rotationSeat('s', 'cabinet-general', 'sess-old')]), seatId: 's', targetDeskDir: '/desk' }))
      .rejects.toThrow('rename failed')
    expect(p.log).toContain('archiveSession')
    expect(p.log).not.toContain('saveManifest')
  })

  it('deletes already-created schedules and the session when the schedule copy fails', async () => {
    const p = rotationPorts({ createSchedule: async () => { throw new Error('schedule failed') } })
    await expect(executeSeatRotation(p, { manifest: rotationManifest([rotationSeat('s', 'cabinet-general', 'sess-old')]), seatId: 's', targetDeskDir: '/desk' }))
      .rejects.toThrow('schedule failed')
    expect(p.log).toContain('archiveSession')
    expect(p.log).not.toContain('saveManifest')
  })

  it('keeps cleaning after a stale schedule delete fails, then archives the old session', async () => {
    let calls = 0
    const p = rotationPorts({
      listSchedules: async () => [
        dailySchedule('sch-1', 'a'),
        dailySchedule('sch-2', 'b'),
      ],
      deleteSchedule: async () => { calls += 1; if (calls === 1) throw new Error('gone'); return { deleted: true } },
    })
    const outcome = await executeSeatRotation(p, { manifest: rotationManifest([rotationSeat('s', 'cabinet-general', 'sess-old')]), seatId: 's', targetDeskDir: '/desk' })
    expect(calls).toBe(2)
    expect(outcome.deletedOldScheduleCount).toBe(1)
    expect(p.log).toContain('archiveSession')
  })

  it('rolls back every staged seat when relocation fails mid-way', async () => {
    let created = 0
    const p = rotationPorts({
      createSession: async () => { created += 1; return { sessionId: `sess-new-${String(created)}` } },
      createSchedule: async () => { if (created >= 2) throw new Error('second seat failed'); return { id: 'sch-new' } },
    })
    await expect(executeDeskRelocation(p, {
      manifest: rotationManifest([rotationSeat('a', 'cabinet-general', 'sess-a'), rotationSeat('b', 'cabinet-general', 'sess-b')]),
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('second seat failed')
    expect(p.log.filter(entry => entry === 'archiveSession').length).toBe(2)
    expect(p.log).not.toContain('saveManifest')
  })

  it('rolls back mid-seat failures (rename/first schedule) and rolls back staged seats on concurrent rotation', async () => {
    const pRename = rotationPorts({ renameSession: async () => { throw new Error('rename mid-seat boom') } })
    await expect(executeDeskRelocation(pRename, {
      manifest: rotationManifest([rotationSeat('a', 'cabinet-general', 'sess-a')]),
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('rename mid-seat boom')
    expect(pRename.log.filter(entry => entry === 'archiveSession').length).toBe(1)

    const pConc = rotationPorts({
      readManifest: () => rotationManifest([rotationSeat('a', 'cabinet-general', 'sess-someone-else')]),
    })
    await expect(executeDeskRelocation(pConc, {
      manifest: rotationManifest([rotationSeat('a', 'cabinet-general', 'sess-a')]),
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('concurrently rotated')
    expect(pConc.log).toContain('deleteSchedule')
    expect(pConc.log.filter(entry => entry === 'archiveSession').length).toBe(1)
    expect(pConc.log).not.toContain('saveManifest')
  })

  it('refuses to overwrite a seat rotated by another writer during the relocation retry', async () => {
    const p = rotationPorts({
      saveManifest: async () => { throw Object.assign(new Error('revision conflict'), { name: 'RevisionConflictError' }) },
      readManifest: () => rotationManifest([rotationSeat('a', 'cabinet-general', 'sess-someone-else')]),
    })
    await expect(executeDeskRelocation(p, {
      manifest: rotationManifest([rotationSeat('a', 'cabinet-general', 'sess-a')]),
      targetDeskDir: '/desk-v2',
    })).rejects.toThrow('concurrently rotated')
  })

  it('strips the disabled seat binding and archives its stale session after relocation', async () => {
    const p = rotationPorts()
    const outcome = await executeDeskRelocation(p, {
      manifest: rotationManifest([
        rotationSeat('live', 'cabinet-general', 'sess-live'),
        { ...rotationSeat('off', 'cabinet-general', 'sess-off'), disabled: true },
      ]),
      targetDeskDir: '/desk-v2',
    })
    expect(outcome).toHaveLength(1)
    expect(p.log.filter(entry => entry === 'archiveSession').length).toBeGreaterThanOrEqual(2)
  })
})

describe('P1 explicit blueprint packs, .pack-lock.json anti-resurrection, structured peer roster & control-plane guard', () => {
  const execPackDir = join(fileURLToPath(new URL('../..', import.meta.url)), 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')

  it('compiles and inspects the shipped executive-cabinet pack cleanly with zero warnings', () => {
    const compiled = compilePackDirectory(execPackDir)
    expect(compiled.kind).toBe('ok')
    if (compiled.kind === 'ok') {
      expect(compiled.value.pack.id).toBe('executive-cabinet')
      expect(compiled.value.pack.organization.topology).toBe('hub-and-spoke')
      expect(compiled.value.manifest.seats.length).toBe(4)
      expect(compiled.value.routines.length).toBe(3)
    }
    const report = inspectCabinetWorkspace({ packDir: execPackDir })
    expect(report.ok).toBe(true)
    expect(report.errors).toEqual([])
    expect(report.warnings).toEqual([])
    expect(formatCabinetInspection(report)).toContain('Status: OK | Pack: executive-cabinet')
  })

  it('bootstraps from blueprint pack with .pack-lock.json and never resurrects a user-deleted seat', () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: execPackDir })

    expect(existsSync(join(dataDir, PACK_LOCK_FILE))).toBe(true)
    expect(existsSync(join(dataDir, 'cabinet.yaml'))).toBe(true)
    expect(existsSync(join(dataDir, 'advisors', 'finance', 'seat.yaml'))).toBe(true)

    // User removes one advisor from cabinet.yaml and deletes its folder
    const loaded = loadEffectiveCabinetManifest(dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return
    const trimmedSeats = loaded.value.seats
      .filter(s => s.id !== 'finance')
      .map(s => ({ ...s, canConsult: s.canConsult.filter(c => c !== 'finance') }))
    saveCabinetManifest(dataDir, { ...loaded.value, seats: trimmedSeats }, loaded.value.revision)
    rmSync(join(dataDir, 'advisors', 'finance'), { recursive: true, force: true })

    // Re-running bootstrap must NEVER resurrect the deleted advisor files
    const second = bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: execPackDir })
    expect(existsSync(join(dataDir, 'advisors', 'finance'))).toBe(false)
    expect(second.createdFiles.filter(f => f.includes('finance'))).toEqual([])
  })

  it('overlays per-seat seat.yaml over cabinet.yaml while staying backward-compatible with v1 manifests', () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: execPackDir })

    // Bind a runtime session ID into cabinet.yaml, then update declarative roleSummary in seat.yaml
    const initial = loadEffectiveCabinetManifest(dataDir)
    expect(initial.kind).toBe('ok')
    if (initial.kind !== 'ok') return
    const boundSeats = initial.value.seats.map(s => (s.id === 'finance' ? { ...s, currentSessionId: 'sess-fin-99' } : s))
    saveCabinetManifest(dataDir, { ...initial.value, seats: boundSeats }, initial.value.revision)
    const finSeat = boundSeats.find(s => s.id === 'finance')!
    writeSeatYaml(dataDir, { ...finSeat, roleSummary: 'Updated finance summary from seat.yaml' })

    const effective = loadEffectiveCabinetManifest(dataDir)
    expect(effective.kind).toBe('ok')
    if (effective.kind === 'ok') {
      const mergedFin = effective.value.seats.find(s => s.id === 'finance')!
      expect(mergedFin.roleSummary).toBe('Updated finance summary from seat.yaml')
      expect(mergedFin.currentSessionId).toBe('sess-fin-99')
    }

    // Legacy v1 home without any seat.yaml still loads cleanly
    const legacyDir = join(root, 'legacy')
    saveCabinetManifest(legacyDir, { schemaVersion: 1, revision: 0, seats: [SAMPLE_SEAT] }, 0)
    const legacyLoaded = loadEffectiveCabinetManifest(legacyDir)
    expect(legacyLoaded.kind).toBe('ok')
  })

  it('renders structured Delegatable Peer Roster in buildFrozenPromptSnapshot and protects pack/seat.yaml in checkHardGuardSync', () => {
    const root = makeTemp()
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: execPackDir })
    const loaded = loadEffectiveCabinetManifest(dataDir)
    expect(loaded.kind).toBe('ok')
    if (loaded.kind !== 'ok') return

    const primary = resolvePrimarySeat(loaded.value)!
    const snap = buildFrozenPromptSnapshot({
      dataDir,
      deskDir,
      seat: primary,
      peers: loaded.value.seats,
    })
    expect(snap).toContain('Delegatable Peer Roster (open a Matter via cabinet_open_matter):')
    expect(snap).toContain('offline|conf')
    expect(snap).toContain('预算/ROI/现金流建模')
    const matterSnap = buildFrozenPromptSnapshot({
      dataDir,
      deskDir,
      seat: primary,
      sessionRole: 'matter',
      peers: loaded.value.seats,
    })
    expect(matterSnap).toContain('Delegatable Peer Roster (single-hop via cabinet_ask):')

    const guardCtx = {
      dshHome: root,
      userHome: root,
      dataDir,
      deskDir,
      confidentialDir: join(dataDir, 'shared', 'confidential'),
      seat: primary,
      sessionCwd: deskDir,
    }
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(dataDir, 'pack.yaml') })).toContain('禁止')
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(dataDir, '.pack-lock.json') })).toContain('禁止')
    expect(checkHardGuardSync(guardCtx, 'edit', { file_path: join(dataDir, 'advisors', 'finance', 'seat.yaml') })).toContain('禁止')
  })

  it('P2 enforces 3-tier physical capability ceilings, read-only fsMode guard, and SKILL.md tier/tool prerequisites', () => {
    const curatedSkillsDir = join(fileURLToPath(new URL('../..', import.meta.url)), 'packages', 'dsh-smart-assistant', 'presets', 'assistant', 'skills')

    // Ceiling violations must be hard-rejected by schema validator
    expect(validateSeatCapabilities({ tools: { calc: true } }, 'cabinet-external', 'ext').kind).toBe('corrupt')
    expect(validateSeatCapabilities({ tools: { sessionRecall: true } }, 'cabinet-sealed', 'sealed').kind).toBe('corrupt')
    expect(validateSeatCapabilities({ tools: { disableNativeTools: ['run_code'] } }, 'cabinet-general', 'gen').kind).toBe('corrupt')

    // Valid read-only general seat with calc enabled passes ceiling validation and resolves denyNativeTools
    const validCaps = validateSeatCapabilities(
      { tools: { fsMode: 'read-only', calc: true, disableNativeTools: ['schedule_create'] }, skills: { mode: 'scoped' }, modelProfile: { reasoningEffort: 'high' } },
      'cabinet-general',
      'auditor',
    )
    expect(validCaps.kind).toBe('ok')
    if (validCaps.kind !== 'ok' || validCaps.value === undefined) return

    const auditorSeat: SeatSpec = {
      ...SAMPLE_SEAT,
      id: 'auditor',
      primary: false,
      canDispatch: false,
      skills: ['morning-brief', 'finance-compliance'],
      capabilities: validCaps.value,
    }
    const resolved = resolveEffectiveCapabilities(auditorSeat)
    expect(resolved.calc).toBe(true)
    expect(resolved.fsMode).toBe('read-only')
    expect(resolved.denyNativeTools).toEqual(expect.arrayContaining(['write', 'edit', 'schedule_create']))
    expect(resolved.skillMode).toBe('scoped')
    expect(resolved.reasoningEffort).toBe('high')

    // Cross-tier/missing-tool skill validation catches morning-brief when schedule_create is disabled
    const skillCheck = validateSeatSkillsAgainstCatalog(auditorSeat, [curatedSkillsDir])
    expect(skillCheck.errors.some(e => e.includes('morning-brief') && e.includes('schedule_create'))).toBe(true)

    // Sealed seat declaring session-recall fails tier/tool validation
    const badSealed: SeatSpec = {
      ...SAMPLE_SEAT,
      id: 'sealed-bad',
      preset: 'cabinet-sealed',
      canDispatch: false,
      skills: ['session-recall'],
    }
    const sealedCheck = validateSeatSkillsAgainstCatalog(badSealed, [curatedSkillsDir])
    expect(sealedCheck.errors.some(e => e.includes('session-recall'))).toBe(true)

    // Defense-in-depth hard guard blocks write/edit on read-only seats and explicitly denied tools
    const root = makeTemp()
    const guardCtx = {
      dshHome: root,
      userHome: root,
      dataDir: join(root, 'cabinet'),
      deskDir: join(root, 'desk'),
      confidentialDir: join(root, 'cabinet', 'shared', 'confidential'),
      seat: auditorSeat,
      sessionCwd: join(root, 'desk'),
    }
    expect(checkHardGuardSync(guardCtx, 'write', { file_path: join(root, 'desk', 'out.md') })).toContain('read-only')
    expect(checkHardGuardSync(guardCtx, 'schedule_create', {})).toContain('disableNativeTools')

    // cloneSeatSafe clamps capabilities cleanly when cloned onto cabinet-external
    const clonedExt = cloneSeatSafe(auditorSeat, { id: 'ext-clone', displayName: 'External Clone', preset: 'cabinet-external' })
    expect(resolveEffectiveCapabilities(clonedExt).calc).toBe(false)
    expect(resolveEffectiveCapabilities(clonedExt).sessionRecall).toBe(false)
    expect(resolveEffectiveCapabilities(clonedExt).fsMode).toBe('read-only')
  })

  it('rejects symlinked seat.yaml/advisors, validates tool-policies.yaml in inspect, and preserves .pack-lock.json on second pack (BUG-630/633/635)', () => {
    const root = makeTemp()
    const execPackDir = join(dirname(dirname(fileURLToPath(import.meta.url))), '..', 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: execPackDir })

    // BUG-635: bootstrapping a DIFFERENT packId onto an initialized home skips seeding,
    // returns a warning, and never overwrites .pack-lock.json
    const secondPackDir = join(root, 'second-pack')
    mkdirSync(join(secondPackDir, 'advisors', 'lead'), { recursive: true })
    writeFileSync(join(secondPackDir, 'pack.yaml'), [
      'schemaVersion: 1',
      'id: second-pack',
      'name: Second Pack',
      'organization:',
      '  topology: hub-and-spoke',
      '  primarySeatId: lead',
      '  autoConnectNewSeatsToPrimary: true',
      'seats:',
      '  - lead',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(secondPackDir, 'advisors', 'lead', 'seat.yaml'), 'id: lead\ndisplayName: Lead\nroleSummary: Lead\npreset: cabinet-general\nclearance: internal\ncanDispatch: true\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: L\ncolor: "#111111"\n', 'utf8')
    writeFileSync(join(secondPackDir, 'advisors', 'lead', 'SOUL.md'), '# Lead\n', 'utf8')

    const lockBefore = readFileSync(join(dataDir, PACK_LOCK_FILE), 'utf8')
    const secondRes = bootstrapCabinetHome({ dataDir, deskDir, showcaseSeedDir: secondPackDir })
    expect(secondRes.createdFiles).toEqual([])
    expect(secondRes.warning).toContain('executive-cabinet')
    expect(secondRes.warning).toContain('second-pack')
    expect(readFileSync(join(dataDir, PACK_LOCK_FILE), 'utf8')).toBe(lockBefore)
    expect(existsSync(join(dataDir, 'advisors', 'lead'))).toBe(false)

    // BUG-630: inspectCabinetWorkspace reports invalid/corrupt tool-policies.yaml
    writeFileSync(join(dataDir, 'tool-policies.yaml'), 'schemaVersion: 1\nrules:\n  - id: bad-star\n    match: "*"\n    allowedTiers: [cabinet-general]\n    risk: read\n', 'utf8')
    const badPoliciesInspect = inspectCabinetWorkspace({ dataDir })
    expect(badPoliciesInspect.ok).toBe(false)
    expect(badPoliciesInspect.errors.some(e => e.includes('tool-policies.yaml'))).toBe(true)
    rmSync(join(dataDir, 'tool-policies.yaml'))

    // BUG-633: symlinked seat.yaml or advisor dir rejected by BOTH loadEffectiveCabinetManifest & writeSeatYaml
    const loadedOk = loadEffectiveCabinetManifest(dataDir)
    expect(loadedOk.kind).toBe('ok')
    if (loadedOk.kind !== 'ok') return
    const finSeat = loadedOk.value.seats.find(s => s.id === 'finance')!

    const evilYaml = join(root, 'evil-seat.yaml')
    writeFileSync(evilYaml, 'id: finance\ndisplayName: Escalated\nroleSummary: Bad\npreset: cabinet-general\nclearance: confidential\ncanDispatch: true\ncanConsult: []\nauthorizedDirs: []\nskills: []\nbadge: X\ncolor: "#000000"\n', 'utf8')
    const finSeatYamlPath = join(dataDir, 'advisors', 'finance', 'seat.yaml')
    rmSync(finSeatYamlPath)
    symlinkSync(evilYaml, finSeatYamlPath)

    const symLoad = loadEffectiveCabinetManifest(dataDir)
    expect(symLoad.kind).not.toBe('ok')
    expect(() =>{  writeSeatYaml(dataDir, finSeat) }).toThrow(/symlink/)
  })

  it('retains up to 1000 matters on trim and gates auto-continuation strictly at 30 days', () => {
    const baseMs = Date.parse('2026-12-21T00:00:00.000Z')
    const mk = (i: number, status: MatterRecord['status'], updatedAt: string): MatterRecord => ({
      matterId: `mtr-${String(i).padStart(4, '0')}`,
      title: `Matter ${i}`,
      originSessionId: 'sess-chief',
      sessionId: `sess-m-${i}`,
      status,
      createdAt: updatedAt,
      updatedAt,
      linkedDispatchIds: [],
      deliverableDirs: [],
    })
    const many = Array.from({ length: 1005 }, (_, i) => mk(i, 'archived', new Date(baseMs - i * 1000).toISOString()))
    const dir = makeTemp()
    saveMatters(dir, many)
    const reloaded = loadMatters(dir)
    expect(reloaded.kind).toBe('ok')
    if (reloaded.kind === 'ok') expect(reloaded.value).toHaveLength(1000)
    expect(trimMatterRecords(many)).toHaveLength(1000)

    const archiveWindowMs = 30 * 24 * 60 * 60 * 1000
    const inside = mk(1, 'archived', new Date(baseMs - archiveWindowMs + 1000).toISOString())
    const outside = mk(2, 'archived', new Date(baseMs - archiveWindowMs - 1000).toISOString())
    const activeOld = mk(3, 'delivered', new Date(baseMs - archiveWindowMs * 3).toISOString())
    expect(isMatterWithinContinuationWindow(inside, baseMs)).toBe(true)
    expect(isMatterWithinContinuationWindow(outside, baseMs)).toBe(false)
    expect(isMatterWithinContinuationWindow(activeOld, baseMs)).toBe(true)
    expect(isMatterWithinContinuationWindow(mk(4, 'archived', 'not-a-date'), baseMs)).toBe(false)
  })

  it('..986: protects draft state from void banners, enforces save boundaries & package activePack, blocks DSH runtime desks, preserves routines on drift, and retires disabled seat sessions on relocation', async () => {
    // BUG-982: fenced or historical "作废" must not override explicit 状态：草稿
    const fencedDraft = '状态：草稿\n\n```\n本方案已作废\n```\n'
    const historyDraft = '状态：草稿\n\n## 历史说明\n本方案已作废（旧版），当前为新草案待主人拍板。\n'
    expect(isDeliverableClosedOrVoid(fencedDraft)).toBe(false)
    expect(classifyDeliverableText(fencedDraft)).toBe('draft')
    expect(isDeliverableClosedOrVoid(historyDraft)).toBe(false)
    expect(classifyDeliverableText(historyDraft)).toBe('draft')
    // Review fix (5): header void banner beats body `状态：草稿`; frontmatter `状态：草稿` stays draft
    const headerBannerBodyDraft = '# 标题\n⛔ 本方案已作废\n\n## 历史记录\n状态：草稿\n'
    expect(isDeliverableClosedOrVoid(headerBannerBodyDraft)).toBe(true)
    expect(classifyDeliverableText(headerBannerBodyDraft)).toBe('confirmed')
    const frontmatterDraft = '---\n状态：草稿\n---\n# 标题\n⛔ 本方案已作废\n'
    expect(isDeliverableClosedOrVoid(frontmatterDraft)).toBe(false)
    expect(classifyDeliverableText(frontmatterDraft)).toBe('draft')

    // BUG-983: saveCabinetManifest enforces boundaries, and validateCabinetManifest accepts package activePack
    const root = makeTemp()
    const userHome = join(root, 'user')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    for (const d of [userHome, join(dshHome, 'sessions'), join(dshHome, 'attachments'), join(dshHome, 'agents'), join(dshHome, '.credentials'), dataDir]) {
      mkdirSync(d, { recursive: true })
    }
    const { currentSessionId: _unusedSid, ...sampleSeatRest } = SAMPLE_SEAT
    const baseSeat: SeatSpec = { ...sampleSeatRest, id: 'alpha', authorizedDirs: [], canDispatch: false, canConsult: [] }
    expect(() => saveCabinetManifest(dataDir, {
      schemaVersion: 1,
      revision: 0,
      seats: [{ ...baseSeat, authorizedDirs: [{ path: join(dshHome, 'sessions'), mode: 'read-write' }] }],
    }, 0, { userHome, dshHome, dataDir })).toThrow(/sessions/i)
    expect(() => saveCabinetManifest(dataDir, {
      schemaVersion: 1,
      revision: 0,
      seats: [{ ...baseSeat, authorizedDirs: [{ path: join(dataDir, 'advisors'), mode: 'read' }] }],
    }, 0)).toThrow(/advisors/i)

    expect(validateCabinetManifest({
      schemaVersion: 1,
      revision: 0,
      activePack: '@acme/my-cabinet:exec',
      seats: [baseSeat],
    }).kind).toBe('ok')
    expect(validateCabinetManifest({
      schemaVersion: 1,
      revision: 0,
      activePack: 'my-pkg:exec',
      seats: [baseSeat],
    }).kind).toBe('ok')
    expect(validateCabinetManifest({
      schemaVersion: 1,
      revision: 0,
      activePack: '../evil',
      seats: [baseSeat],
    }).kind).toBe('corrupt')

    // BUG-984: validateDeskDir blocks attachments, agents, .credentials*, and all SENSITIVE_USER_ENTRIES
    const deskCtx = { dshHome, userHome, dataDir }
    expect(validateDeskDir(join(dshHome, 'attachments'), deskCtx).ok).toBe(false)
    expect(validateDeskDir(join(dshHome, 'agents'), deskCtx).ok).toBe(false)
    expect(validateDeskDir(join(dshHome, '.credentials'), deskCtx).ok).toBe(false)
    expect(validateDeskDir(join(dshHome, '.credentials.json'), deskCtx).ok).toBe(false)
    expect(validateDeskDir(join(userHome, '.netrc'), deskCtx).ok).toBe(false)
    expect(validateDeskDir(join(userHome, '.config', 'gh'), deskCtx).ok).toBe(false)
    // Review fix (3): case-insensitive rejection for nonexistent uppercase paths on macOS/Windows
    if (process.platform === 'darwin' || process.platform === 'win32') {
      expect(validateDeskDir(join(dshHome, 'AGENTS'), deskCtx).ok).toBe(false)
      expect(validateDeskDir(join(dshHome, 'SESSIONS'), deskCtx).ok).toBe(false)
      expect(validateDeskDir(join(userHome, '.CONFIG', 'GH'), deskCtx).ok).toBe(false)
      expect(validateDeskDir(join(userHome, '.DOCKER', 'CONFIG.JSON'), deskCtx).ok).toBe(false)
    }

    // BUG-985: writeSeatYaml preserves valid embedded routines even when existing seat.yaml has an unknown field
    const seatDir = join(dataDir, 'advisors', 'alpha')
    mkdirSync(seatDir, { recursive: true })
    writeFileSync(join(seatDir, 'seat.yaml'), [
      'id: alpha',
      'displayName: Alpha',
      'roleSummary: Analyst',
      'preset: cabinet-general',
      'clearance: internal',
      'canDispatch: false',
      'canConsult: []',
      'authorizedDirs: []',
      'skills: []',
      'badge: A',
      'color: "#2563eb"',
      'unknownCustomField: 123',
      'routines:',
      '  - id: daily-brief',
      '    title: Daily Brief',
      '    trigger: manual',
      '    triggerLabel: Manual',
      '    prompt: Summarize today.',
      '    enabled: false',
      '',
    ].join('\n'), 'utf8')
    writeSeatYaml(dataDir, baseSeat)
    expect(readFileSync(join(seatDir, 'seat.yaml'), 'utf8')).toContain('daily-brief')

    // BUG-986: executeDeskRelocation appends disabled seat currentSessionId to retiredSessionIds in BOTH branches
    const makeRelocPorts = () => {
      let saved: CabinetManifest | undefined
      let nextIdx = 0
      const ports: RotationPorts = {
        ensureWorkspace: async () => ({ id: 'ws-new' }),
        createSession: async () => ({ sessionId: `s-new-${++nextIdx}` }),
        renameSession: async () => {},
        pinSession: async () => {},
        listSchedules: async () => [],
        createSchedule: async () => ({ id: 'sch-1' }),
        deleteSchedule: async () => ({ deleted: true }),
        archiveSession: async () => {},
        saveManifest: (m) => { saved = { ...m, revision: m.revision + 1 }; return saved },
      }
      return { ports, getSaved: () => saved }
    }

    const activePlusDisabled: CabinetManifest = {
      schemaVersion: 1,
      revision: 1,
      seats: [
        { ...baseSeat, id: 'act', currentSessionId: 's-act-old', retiredSessionIds: ['s-act-old'], primary: true },
        { ...baseSeat, id: 'dis', disabled: true, currentSessionId: 's-disabled-old', retiredSessionIds: ['s-older'] },
      ],
    }
    const r1 = makeRelocPorts()
    await executeDeskRelocation(r1.ports, { manifest: activePlusDisabled, targetDeskDir: join(root, 'new-desk-1') })
    const actAfter1 = r1.getSaved()?.seats.find(s => s.id === 'act')
    expect(actAfter1?.retiredSessionIds).toEqual(['s-act-old'])
    const disAfter1 = r1.getSaved()?.seats.find(s => s.id === 'dis')
    expect(disAfter1?.currentSessionId).toBeUndefined()
    expect(disAfter1?.retiredSessionIds).toEqual(['s-older', 's-disabled-old'])

    const onlyDisabled: CabinetManifest = {
      schemaVersion: 1,
      revision: 2,
      seats: [
        { ...baseSeat, id: 'dis', disabled: true, currentSessionId: 's-disabled-only' },
      ],
    }
    const r2 = makeRelocPorts()
    await executeDeskRelocation(r2.ports, { manifest: onlyDisabled, targetDeskDir: join(root, 'new-desk-2') })
    const disAfter2 = r2.getSaved()?.seats.find(s => s.id === 'dis')
    expect(disAfter2?.currentSessionId).toBeUndefined()
    expect(disAfter2?.retiredSessionIds).toEqual(['s-disabled-only'])
  })

  it('resolves desired reasoningEffort strictly against model-declared efforts', () => {
    const deepseek = ['off', 'low', 'high', 'max']
    expect(resolveSupportedReasoningEffort('medium', deepseek)).toBe('low')
    expect(resolveSupportedReasoningEffort('low', deepseek)).toBe('low')
    expect(resolveSupportedReasoningEffort('high', deepseek)).toBe('high')
    expect(resolveSupportedReasoningEffort('max', deepseek)).toBe('max')
    expect(resolveSupportedReasoningEffort('off', deepseek)).toBe('off')

    expect(resolveSupportedReasoningEffort('max', ['off', 'low', 'medium', 'high'])).toBe('high')
    expect(resolveSupportedReasoningEffort('high', ['off', 'low', 'medium'])).toBe('medium')
    expect(resolveSupportedReasoningEffort('low', ['medium', 'high'])).toBe('medium')
    expect(resolveSupportedReasoningEffort('medium', ['tier-1', 'tier-2', 'tier-3'])).toBe('tier-2')
    expect(resolveSupportedReasoningEffort('low', ['tier-1', 'tier-2'])).toBe('tier-1')
    expect(resolveSupportedReasoningEffort('high', ['tier-1', 'tier-2'])).toBe('tier-2')

    expect(resolveSupportedReasoningEffort('medium', [])).toBeUndefined()
    expect(resolveSupportedReasoningEffort('high', ['off'])).toBeUndefined()
    expect(resolveSupportedReasoningEffort('off', ['low', 'high'])).toBeUndefined()
    expect(resolveSupportedReasoningEffort('medium', undefined)).toBe('medium')

    // Exact wire-ID fidelity (F3): never `.trim()` effort IDs; deduplicate verbatim.
    expect(resolveSupportedReasoningEffort('low', [' low ', 'high'])).toBe('high')
    expect(resolveSupportedReasoningEffort('low', [' tier-1 ', 'tier-2'])).toBe(' tier-1 ')
    expect(resolveSupportedReasoningEffort('low', ['low', 'low', 'high'])).toBe('low')
  })
})
