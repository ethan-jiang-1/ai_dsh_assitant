import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context, type Exporter, type Message } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session'
import { pluginRecordOf, SessionStore } from '@deepseek-ai/dsh-session-store'
import { createLiveSession, MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import {
  formatCabinetDiagnostics,
  installDiagnosticsCommand,
} from '../../packages/dsh-smart-assistant/src/host/diagnostics-command.ts'
import {
  CABINET_HOST_LOG_REL,
  cabinetLogger,
  installCabinetHostLogger,
  readRecentHostLogFile,
  recordCabinetTrace,
  redactLogText,
} from '../../packages/dsh-smart-assistant/src/host/observability.ts'
import { CabinetHostService } from '../../packages/dsh-smart-assistant/src/index.ts'
import { createRealCabinetHarness, seedTestMatter } from './helpers/real-cabinet-harness.ts'

const tmpRoot = join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'obs-'))
  temps.push(d)
  return d
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('Host native observability & /cabinet-diagnostics (O1)', () => {
  it('negative-control: default Cordis exporter drops DEBUG(3) while installCabinetHostLogger captures WARN(1)/ERROR(0), redacts, rotates, handles circular errors, and disposes cleanly', async () => {
    const home = makeTemp()
    const ctx = new Context()

    // Negative control (Cordis 0.2.2 LoggerLevel: ERROR=0, WARN=1, INFO=2, DEBUG=3):
    // default exporter without explicit `levels` emits WARN(1)/INFO(2) and suppresses DEBUG(3).
    const defaultSeen: Message[] = []
    const defaultExporter: Exporter = {
      export(msg) { defaultSeen.push(msg) },
    }
    const offDefault = ctx.logger.exporter(defaultExporter)

    const hostLogger = installCabinetHostLogger(ctx, home, { maxBytes: 420, ringLimit: 10, deskDir: join(home, 'desk') })

    const warnLog = cabinetLogger(ctx, 'dispatch')
    ctx.logger('cabinet:dispatch').debug('debug noise must not enter default exporter or host ring')
    warnLog.warn('secret leak check http://127.0.0.1/?token=abc123XYZ Bearer mySecretToken999 sk-live1234567890 api_key=topsecret')

    expect(defaultSeen.some(m => m.type === 'debug')).toBe(false)
    expect(defaultSeen.some(m => m.type === 'warn')).toBe(true)
    expect(hostLogger.count()).toBe(1)
    const [entry] = hostLogger.recent(5)
    expect(entry?.level).toBe('warn')
    expect(entry?.name).toBe('cabinet:dispatch')
    expect(entry?.message).not.toContain('abc123XYZ')
    expect(entry?.message).not.toContain('mySecretToken999')
    expect(entry?.message).not.toContain('sk-live1234567890')
    expect(entry?.message).not.toContain('topsecret')
    expect(entry?.message).toContain('token=<redacted>')
    expect(entry?.message).toContain('Bearer <redacted>')
    expect(entry?.message).toContain('sk-<redacted>')

    // Unrelated subsystem noise is ignored
    ctx.logger('unrelated-plugin').warn('should not be copied')
    expect(hostLogger.count()).toBe(1)

    // Circular object + Error argument must not crash exporter
    const circular: Record<string, unknown> = { tag: 'loop' }
    circular.self = circular
    const err = new TypeError('boom-circular')
    warnLog.error('failed with %o and %O', err, circular)
    expect(hostLogger.count()).toBe(2)
    expect(hostLogger.recent(1)[0]?.message).toContain('TypeError: boom-circular')
    expect(hostLogger.recent(1)[0]?.message).toContain('[Circular]')

    // Write enough entries to trigger 256KiB-style rotation (configured to 420 bytes here)
    for (let i = 0; i < 6; i += 1) {
      warnLog.warn(`rotation-check-entry-${i} padding-text-for-size-threshold`)
    }
    const logPath = join(home, CABINET_HOST_LOG_REL)
    expect(existsSync(logPath)).toBe(true)
    expect(existsSync(`${logPath}.1`)).toBe(true)
    expect(readRecentHostLogFile(home, 3).length).toBeGreaterThan(0)

    // Dispose stops capturing further logs
    const beforeDispose = hostLogger.count()
    hostLogger.dispose()
    await offDefault()
    warnLog.warn('after-dispose-should-not-capture')
    expect(hostLogger.count()).toBe(beforeDispose)
    expect(redactLogText('?token=secret1&x=1')).toBe('?token=<redacted>&x=1')
  })

  it('replays buffered early-boot cabinet WARN/ERROR records on install while ignoring unrelated buffered logs', () => {
    const home = makeTemp()
    const ctx = new Context()
    // Emit before installCabinetHostLogger attaches
    ctx.logger('unrelated-early').warn('unrelated early warning must be ignored')
    ctx.logger('cabinet:boot').info('early info must not replay')
    ctx.logger('cabinet:boot').warn('early cabinet warning token=bootsecret123')
    ctx.logger('cabinet:boot').error('early cabinet error sk-earlysecret999')

    const hostLogger = installCabinetHostLogger(ctx, home, { ringLimit: 10 })
    try {
      expect(hostLogger.count()).toBe(2)
      const entries = hostLogger.recent(5)
      expect(entries[0]?.level).toBe('warn')
      expect(entries[0]?.message).toContain('token=<redacted>')
      expect(entries[0]?.message).not.toContain('bootsecret123')
      expect(entries[1]?.level).toBe('error')
      expect(entries[1]?.message).toContain('sk-<redacted>')
      expect(entries[1]?.message).not.toContain('earlysecret999')
    } finally {
      hostLogger.dispose()
    }
  })

  it('appends ignorable plugin:cabinet/* records on real Session without entering deriveMessages(), and safely defers on reentrant callbacks', async () => {
    const home = makeTemp()
    const ctx = new Context()
    new MemorySessionDataService(ctx)
    new SessionStore(ctx)
    const session = await createLiveSession(ctx, { id: SessionId('sess-observability-trace'), meta: { cwd: home } })

    const seq1 = recordCabinetTrace(session, 'plugin:cabinet/ifc-gate', {
      kind: 'ifc-transfer',
      outcome: 'allowed-clean-query',
      seatId: 'alpha',
      targetSeatId: 'beta',
      toolName: 'cabinet_ask',
      confidentialRead: false,
      untrustedInput: false,
    })
    const seq2 = recordCabinetTrace(session, 'plugin:cabinet/dispatch', {
      phase: 'enqueue',
      dispatchId: 'dsp-test1',
      fromSeatId: 'alpha',
      toSeatId: 'beta',
      toSessionId: 'sess-beta',
      mode: 'async',
    })
    const seq3 = recordCabinetTrace(session, 'plugin:cabinet/effort-override', {
      applied: true,
      seatId: 'alpha',
      from: 'high',
      to: 'low',
      reason: 'primary_default_low',
    })

    expect(seq1).toBeDefined()
    expect(seq2).toBeDefined()
    expect(seq3).toBeDefined()

    // Non-Session stub safely returns undefined without throwing
    expect(recordCabinetTrace({ id: 'fake' }, 'plugin:cabinet/verify', {
      tool: 'cabinet_calc',
      pass: true,
      seatId: 'alpha',
    })).toBeUndefined()

    // Simulate real reentrant `session/event` publication stack (both direct reentrant fallback & explicit defer: true)
    let deferredFired = false
    ctx.on('session/event', (evSession) => {
      if (evSession !== session || deferredFired) return
      deferredFired = true
      expect(() => recordCabinetTrace(session, 'plugin:cabinet/memory', {
        op: 'apply',
        targetFile: 'USER.md',
        rev: 1,
      })).not.toThrow()
      expect(() => recordCabinetTrace(session, 'plugin:cabinet/verify', {
        tool: 'verify_deliverable',
        pass: true,
        seatId: 'alpha',
        errorsCount: 0,
      }, { defer: true })).not.toThrow()
    })
    recordCabinetTrace(session, 'plugin:cabinet/lifecycle', {
      op: 'seat_lazy_wake',
      seatId: 'beta',
      sessionId: 'sess-beta',
    })
    recordCabinetTrace(session, 'plugin:cabinet/circuit-breaker', {
      stage: 'stage1_block',
      code: 'max-turn-steps',
      step: 23,
      reason: 'soft step wall probe',
    })
    // Wait for microtasks to flush deferred records
    await new Promise<void>((resolve) => { queueMicrotask(() => { queueMicrotask(resolve) }) })

    const records = session.ownEvents()
      .map(ev => pluginRecordOf(ev))
      .filter((r): r is NonNullable<typeof r> => r !== undefined)
    expect(records.map(r => r.type)).toEqual(expect.arrayContaining([
      'plugin:cabinet/ifc-gate',
      'plugin:cabinet/dispatch',
      'plugin:cabinet/effort-override',
      'plugin:cabinet/lifecycle',
      'plugin:cabinet/memory',
      'plugin:cabinet/verify',
      'plugin:cabinet/circuit-breaker',
    ]))
    for (const ev of session.ownEvents()) {
      expect(ev.ignorable).toBe(true)
    }
    // Zero model-visible context / KV-cache pollution!
    expect(session.deriveMessages()).toEqual([])

    // Permanent serialization error logs a warning cleanly instead of throwing or silently swallowing
    const traceWarns: string[] = []
    const badData: { readonly op: 'apply'; readonly rev: number } = { op: 'apply', rev: 1 }
    Reflect.set(badData, 'rev', 1n)
    expect(recordCabinetTrace(session, 'plugin:cabinet/memory', badData, {
      logger: { warn: (msg) => { traceWarns.push(msg) } },
    })).toBeUndefined()
    await new Promise<void>((resolve) => { queueMicrotask(() => { queueMicrotask(resolve) }) })
    expect(traceWarns.some(w => w.includes('failed to append plugin:cabinet/memory'))).toBe(true)
  })

  it('registers /cabinet-diagnostics via optional commands injection, reports live state & disk fallback logs, and stays non-pending without commands', async () => {
    const home = makeTemp()
    const prevHome = process.env.DSH_HOME
    process.env.DSH_HOME = home
    try {
      // 1. Headless mode without `commands` service: installs cleanly with zero error
      const headlessCtx = new Context()
      const headlessHost = new CabinetHostService(headlessCtx, { dataDir: join(home, 'cabinet') })
      expect(() =>{  installDiagnosticsCommand(headlessCtx, headlessHost) }).not.toThrow()
      const headlessStatus = formatCabinetDiagnostics(headlessCtx, headlessHost, undefined, '')
      expect(headlessStatus.kind).toBe('success')
      expect(headlessStatus.text).toContain('roster=inactive/headless')
      headlessHost.observability.dispose()

      // 2. Interactive mode with `commands` + mock `cabinetRoster`
      const registered: Array<{
        name: string
        handler: (inv: { agent: { id: string }; rawInput: string }) => { kind: string; text?: string }
      }> = []
      const ctx = new Context()
      const provideSvc = (key: string, value: unknown): void => { ctx.provide(key, value) }
      provideSvc('commands', {
        register(def: (typeof registered)[number]) {
          registered.push(def)
          return () => {}
        },
      })
      const host = new CabinetHostService(ctx, { dataDir: join(home, 'cabinet') })
      provideSvc('cabinetRoster', {
        getDispatches: () => [{
          dispatchId: 'dsp-99',
          fromSeatId: 'alpha',
          fromSessionId: 'sess-alpha',
          toSeatId: 'beta',
          toDisplayName: 'Beta',
          toSessionId: 'sess-beta',
          title: 'Check numbers',
          status: 'running',
          queuedAt: '2026-11-29T01:00:00Z',
        }],
        getActiveDispatches: () => [{
          dispatchId: 'dsp-99',
          fromSeatId: 'alpha',
          fromSessionId: 'sess-alpha',
          toSeatId: 'beta',
          toDisplayName: 'Beta',
          toSessionId: 'sess-beta',
          title: 'Check numbers',
          status: 'running',
          queuedAt: '2026-11-29T01:00:00Z',
        }],
        getInboxArrivals: () => [{ fileName: 'q4.csv', status: 'new' }],
        isInboxWatching: () => true,
        getReconcileError: () => undefined,
      })
      installDiagnosticsCommand(ctx, host)

      // Allow Cordis inject callback to run
      await new Promise<void>((resolve) =>{  queueMicrotask(resolve) })
      const cmd = registered.find(c => c.name === 'cabinet-diagnostics')
      expect(cmd).toBeDefined()

      host.taint.markConfidential('sess-alpha', 'shared/confidential/secret.csv')
      cabinetLogger(ctx, 'routes').warn('sample route warning for diagnostics')

      const statusRes = cmd!.handler({ agent: { id: 'sess-alpha' }, rawInput: 'status' })
      expect(statusRes.kind).toBe('success')
      expect(statusRes.text).toContain('roster=active')
      expect(statusRes.text).toContain('active=1')
      expect(statusRes.text).toContain('confidentialRead=true')
      expect(statusRes.text).toContain('sample route warning for diagnostics')

      const dispRes = cmd!.handler({ agent: { id: 'sess-alpha' }, rawInput: 'dispatches' })
      expect(dispRes.kind).toBe('success')
      expect(dispRes.text).toContain('dsp-99')

      const taintRes = cmd!.handler({ agent: { id: 'sess-alpha' }, rawInput: 'taint' })
      expect(taintRes.kind).toBe('success')
      expect(taintRes.text).toContain('confidentialRead=true')

      const logsRes = cmd!.handler({ agent: { id: 'sess-alpha' }, rawInput: 'logs 5' })
      expect(logsRes.kind).toBe('success')
      expect(logsRes.text).toContain('sample route warning for diagnostics')

      const badRes = cmd!.handler({ agent: { id: 'sess-alpha' }, rawInput: 'nonsense' })
      expect(badRes.kind).toBe('error')

      // Verify on-disk log file exists and has the entry, and a fresh host with empty ring buffer falls back to disk
      const diskLog = readFileSync(join(home, CABINET_HOST_LOG_REL), 'utf8')
      expect(diskLog).toContain('sample route warning for diagnostics')
      host.observability.dispose()

      const coldCtx = new Context()
      const coldHost = new CabinetHostService(coldCtx, { dataDir: join(home, 'cabinet') })
      expect(coldHost.observability.recent(10)).toEqual([])
      const fallbackLogs = formatCabinetDiagnostics(coldCtx, coldHost, undefined, 'logs 5')
      expect(fallbackLogs.kind).toBe('success')
      expect(fallbackLogs.text).toContain('sample route warning for diagnostics')

      // BUG-318: corrupt ledgers surface CORRUPT instead of 0, and matter/subagent taint is included
      seedTestMatter(coldHost, {
        matterId: 'm-evil',
        title: 'Evil Matter',
        status: 'active',
        sessionId: 'sess-matter-evil',
        originSessionId: 'sess-alpha',
        deliverableDirs: [],
        linkedDispatchIds: [],
        specialistChildren: { research: 'subagent-res-1' },
        createdAt: '2026-12-04T00:00:00.000Z',
        updatedAt: '2026-12-04T00:00:00.000Z',
      })
      coldHost.taint.markUntrusted('sess-matter-evil', 'web:search')
      const taintExtra = formatCabinetDiagnostics(coldCtx, coldHost, undefined, 'taint')
      expect(taintExtra.text).toContain('sess-matter-evil')
      expect(taintExtra.text).toContain('subagent-res-1')
      writeFileSync(join(home, 'cabinet', 'shared', 'conflicts.json'), '{broken json', 'utf8')
      writeFileSync(join(home, 'cabinet', 'shared', 'matters.json'), '{broken json', 'utf8')
      const badStatus = formatCabinetDiagnostics(coldCtx, coldHost, undefined, 'status')
      expect(badStatus.kind).toBe('success')
      expect(badStatus.text).toContain('CORRUPT')
      const activeRoster = (ctx.get as (k: string) => Parameters<typeof formatCabinetDiagnostics>[2])('cabinetRoster')
      const activeCorrupt = formatCabinetDiagnostics(ctx, host, activeRoster, 'status')
      expect(activeCorrupt.text).toContain('CORRUPT')
      coldHost.observability.dispose()
    } finally {
      if (prevHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevHome
    }
  })

  it('emits zero deprecated sessionProjections.stateOf warnings during enforceSeatPreset and matter answerPending', async () => {
    const harness = await createRealCabinetHarness({ mountRoster: true })
    const warnings: string[] = []
    const off = harness.ctx.logger.exporter({
      export(msg) {
        if (msg.type === 'warn' || msg.type === 'error') {
          const text = (Array.isArray(msg.args) ? msg.args.map(String) : []).join(' ')
          warnings.push(text)
        }
      },
    })
    try {
      await harness.roster!.reconcileSeats()
      const chiefSid = harness.host.getSeatById('chief')!.currentSessionId!
      // Resolve live agent -> triggers agent/created -> enforceSeatPreset
      const resolved = await harness.ctx.sessionController.resolveAgent(SessionId(chiefSid))
      if ('error' in resolved) throw new Error('failed to resolve chief')
      // Open a matter with a pending item and answer it -> triggers hasActiveQuestion
      const { matter } = await harness.roster!.openMatter({
        title: 'Zero deprecation check',
        brief: 'Verify zero deprecated sessionProjections.stateOf warnings',
        originSessionId: chiefSid,
      })
      const matterResolved = await harness.ctx.sessionController.resolveAgent(SessionId(matter.sessionId))
      if ('error' in matterResolved) throw new Error('failed to resolve matter')
      seedTestMatter(harness.host, {
        ...matter,
        pendingQuestion: true,
        pendingItems: [{
          id: 'pi-1',
          label: 'Confirm?',
          source: 'reply',
        }],
      })
      await harness.roster!.answerMatterPendingItems({ matterId: matter.matterId, itemId: 'pi-1', answer: 'Confirmed' })
      expect(warnings.filter(w => /sessionProjections\.stateOf.*deprecated/iu.test(w))).toEqual([])
    } finally {
      await off()
      await harness.dispose()
    }
  })

  it('surfaces launchEnvironment provenance for DSH_HOME and DEEPSEEK_BASE_URL without secrets and emits plugin:cabinet/lifecycle on seat rotate & desk relocate', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    try {
      const leKey: string = 'launchEnvironment'
      harness.ctx.provide(leKey, {
        get: (name: string) => {
          if (name === 'DSH_HOME') return { value: harness.dshHome, source: 'process' }
          if (name === 'DEEPSEEK_BASE_URL') return { value: 'https://api.deepseek.com/v1?token=secret-tok', source: 'dotenv', path: '/tmp/.env.local' }
          if (name === 'DEEPSEEK_API_KEY') return { value: 'sk-super-secret-value', source: 'dotenv' }
          return undefined
        },
        getFrom: () => undefined,
      })

      const diag = formatCabinetDiagnostics(harness.ctx, harness.host, undefined, 'status')
      expect(diag.kind).toBe('success')
      expect(diag.text).toContain('launchEnv: DSH_HOME=process, DEEPSEEK_BASE_URL=dotenv(https://api.deepseek.com/v1?token=<redacted>)')
      expect(diag.text).not.toContain('sk-super-secret-value')
      expect(diag.text).not.toContain('secret-tok')

      const rotateOutcome = await harness.roster!.rotateSeat('research')
      const rotatedAgent = harness.ctx.agents.get(SessionId(rotateOutcome.newSessionId))
      expect(rotatedAgent).toBeDefined()
      const rotateEvents = rotatedAgent!.session.snapshotEvents() as ReadonlyArray<{ readonly type: string; readonly data?: unknown }>
      const rotateLifecycle = rotateEvents.filter(e => e.type === 'plugin:cabinet/lifecycle')
      expect(rotateLifecycle.some(e => (e.data as { op?: string; seatId?: string })?.op === 'seat_rotate' && (e.data as { seatId?: string })?.seatId === 'research')).toBe(true)

      const movedDesk = join(harness.tempRoot, 'moved-desk')
      const relocateOutcomes = await harness.roster!.relocateDeskDir(movedDesk)
      const relocatedAgents = relocateOutcomes
        .map(o => harness.ctx.agents.get(SessionId(o.newSessionId)))
        .filter((a): a is NonNullable<typeof a> => a !== undefined)
      const relocateRecords = relocatedAgents.flatMap(a =>
        (a.session.snapshotEvents() as ReadonlyArray<{ readonly type: string; readonly data?: unknown }>)
          .filter(e => e.type === 'plugin:cabinet/lifecycle'),
      )
      expect(relocateRecords.some(e => (e.data as { op?: string })?.op === 'desk_relocate')).toBe(true)

      // BUG-631: /cabinet-diagnostics status exposes companion PackSource, DeliverableVerifier, and ToolPolicy seams
      const diagPackDir = join(harness.tempRoot, 'diag-pack-dir')
      mkdirSync(join(diagPackDir, 'advisors', 'lead'), { recursive: true })
      writeFileSync(join(diagPackDir, 'pack.yaml'), [
        'schemaVersion: 1',
        'id: diag-pack',
        'name: Diag Pack',
        'organization:',
        '  topology: hub-and-spoke',
        '  primarySeatId: lead',
        '  autoConnectNewSeatsToPrimary: true',
        'seats:',
        '  - lead',
        '',
      ].join('\n'), 'utf8')
      const disposePack = harness.host.registerPackSource({
        id: 'diag-pack',
        displayName: 'Diag Pack',
        packDir: diagPackDir,
      })
      const disposeVerifier = harness.host.registerDeliverableVerifier({ id: 'diag-verifier', priority: 55, verify: () => ({ issues: [] }) })
      const disposePolicy = harness.host.registerToolPolicy('diag-policy', [{
        id: 'diag-crm',
        match: 'mcp__crm__*',
        allowedTiers: ['cabinet-general'],
        risk: 'external-approval',
      }])
      try {
        const seamDiag = formatCabinetDiagnostics(harness.ctx, harness.host, undefined, '')
        expect(seamDiag.text).toContain('packSources (1): diag-pack')
        expect(seamDiag.text).toContain('deliverableVerifiers (')
        expect(seamDiag.text).toContain('diag-verifier@55')
        expect(seamDiag.text).toContain('companionToolPolicies (1): diag-policy(1)')
      } finally {
        disposePolicy()
        disposeVerifier()
        disposePack()
      }
    } finally {
      await harness.dispose()
    }
  })
})
