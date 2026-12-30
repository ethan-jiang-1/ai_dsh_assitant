/**
 * Wave 3 T5 host regressions:
 * - B2-P1-4: dispatch spill leaves the shared desk and lands in host-owned classification buckets
 *   (confidential / untrusted / clean), with untrusted roots tainting and external access denied;
 * - B2-P1-3: `session_recall` honors caller clearance, fails closed on non-cabinet presets, and
 *   the durable taint sidecar records an LRU eviction watermark; protected session IDs cover
 *   retired sessions, reopenable archived matters, and live primary-topic sessions.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  resolveCanonicalSync,
  TaintTracker,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'
import { composeSettlementWakeupBatch } from '../../packages/dsh-smart-assistant/src/host/dispatch-settlement.ts'
import { createRealCabinetHarness, seedTestMatter, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'

const harnesses: RealCabinetHarness[] = []
const tempDirs: string[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'w3-spill-'))
  tempDirs.push(dir)
  return dir
}

interface SpillRecord {
  readonly dispatchId: string
  readonly fromSeatId: string
  readonly fromSessionId: string
  readonly toSeatId: string
  readonly toDisplayName: string
  readonly title: string
  readonly status: 'done' | 'error'
  readonly queuedAt: string
  readonly taintProvenance?: 'local-trusted' | 'web-tainted'
}

function spillRecord(dispatchId: string, toSeatId: string, status: 'done' | 'error' = 'done'): SpillRecord {
  return {
    dispatchId,
    fromSeatId: 'chief',
    fromSessionId: 'sess-chief',
    toSeatId,
    toDisplayName: 'Target',
    title: 'long task',
    status,
    queuedAt: '2026-12-20T00:00:00.000Z',
    taintProvenance: 'local-trusted',
  }
}

const LONG_REPLY = `SPILL_HEAD_${'Q'.repeat(4_600)}_SPILL_TAIL`

describe('Wave 3 T5 · B2-P1-4 dispatch spill relocation', () => {
  it('splits oversized replies into confidential / untrusted / clean buckets under <dataDir>/shared', () => {
    const dataDir = tempDataDir()
    const compose = (
      dispatchId: string,
      toSeatId: string,
      preset: 'cabinet-sealed' | 'cabinet-external' | 'cabinet-general',
      options: { readonly isConfidentialSeat?: (seatId: string) => boolean; readonly taint?: 'web-tainted' | 'local-trusted' } = {},
    ) => composeSettlementWakeupBatch({
      batch: [{
        record: { ...spillRecord(dispatchId, toSeatId), ...(options.taint !== undefined ? { taintProvenance: options.taint } : {}) },
        reply: LONG_REPLY,
        preset,
      }],
      liveRecordOf: (_id, fallback) => fallback,
      dataDir,
      ...(options.isConfidentialSeat !== undefined ? { isConfidentialSeat: options.isConfidentialSeat } : {}),
      warn: () => {},
    })

    const sealed = compose('dsp-sealed-w3', 'finance', 'cabinet-sealed')
    const sealedPath = join(dataDir, 'shared', 'confidential', 'dispatches', 'dsp-sealed-w3.md')
    expect(readFileSync(sealedPath, 'utf8')).toBe(LONG_REPLY)
    expect(sealed.envelope).toContain(sealedPath)

    const external = compose('dsp-external-w3', 'research', 'cabinet-external')
    const externalPath = join(dataDir, 'shared', 'dispatches', 'untrusted', 'dsp-external-w3.md')
    expect(readFileSync(externalPath, 'utf8')).toBe(LONG_REPLY)
    expect(external.envelope).toContain(externalPath)
    expect(external.envelope).toContain('<untrusted_external_data')

    const webTainted = compose('dsp-webtaint-w3', 'secretary', 'cabinet-general', { taint: 'web-tainted' })
    expect(readFileSync(join(dataDir, 'shared', 'dispatches', 'untrusted', 'dsp-webtaint-w3.md'), 'utf8')).toBe(LONG_REPLY)
    expect(webTainted.envelope).toContain('<untrusted_external_data')

    const confidentialSeat = compose('dsp-confseat-w3', 'chief', 'cabinet-general', {
      isConfidentialSeat: seatId => seatId === 'chief',
    })
    expect(readFileSync(join(dataDir, 'shared', 'confidential', 'dispatches', 'dsp-confseat-w3.md'), 'utf8')).toBe(LONG_REPLY)
    expect(confidentialSeat.envelope).toContain('shared/confidential/dispatches/')

    const clean = compose('dsp-clean-w3', 'secretary', 'cabinet-general')
    const cleanPath = join(dataDir, 'shared', 'dispatches', 'dsp-clean-w3.md')
    expect(readFileSync(cleanPath, 'utf8')).toBe(LONG_REPLY)
    expect(clean.envelope).toContain(cleanPath)
    expect(clean.envelope).not.toContain('<untrusted_external_data')
  })

  it('refuses a pre-planted symlink bucket instead of following it outside <dataDir>', () => {
    const dataDir = tempDataDir()
    const outside = tempDataDir()
    mkdirSync(join(dataDir, 'shared'), { recursive: true })
    symlinkSync(outside, join(dataDir, 'shared', 'dispatches'))
    const warnings: string[] = []
    const result = composeSettlementWakeupBatch({
      batch: [{ record: spillRecord('dsp-symlink-w3', 'secretary'), reply: LONG_REPLY, preset: 'cabinet-general' }],
      liveRecordOf: (_id, fallback) => fallback,
      dataDir,
      warn: (message) => { warnings.push(message) },
    })
    expect(warnings.join('\n')).toContain('failed to spill')
    expect(result.envelope).toContain('spill failed; in-memory bounded')
    expect(existsSync(join(outside, 'dsp-symlink-w3.md'))).toBe(false)
  })

  it('marks untrusted spill reads as tainted and blocks external/sealed surfaces in the hard guard', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const seats = h.host.getManifest().seats
    const chief = seats.find(s => s.primary)!
    const external = seats.find(s => s.preset === 'cabinet-external')!
    const cleanSpill = join(h.dataDir, 'shared', 'dispatches', 'clean-w3.md')
    const untrustedSpill = join(h.dataDir, 'shared', 'dispatches', 'untrusted', 'u-w3.md')
    const confidentialSpill = join(h.dataDir, 'shared', 'confidential', 'dispatches', 'c-w3.md')
    mkdirSync(join(h.dataDir, 'shared', 'dispatches', 'untrusted'), { recursive: true })
    mkdirSync(join(h.dataDir, 'shared', 'confidential', 'dispatches'), { recursive: true })
    for (const file of [cleanSpill, untrustedSpill, confidentialSpill]) writeFileSync(file, 'spill body\n', 'utf8')

    expect(h.host.isUntrustedReadTarget(untrustedSpill, h.deskDir, chief)).toBe(true)
    expect(h.host.isUntrustedReadTarget(cleanSpill, h.deskDir, chief)).toBe(false)
    expect(h.host.isConfidentialReadTarget(confidentialSpill, h.deskDir, chief.id)).toBe(true)
    expect(h.host.getUntrustedRootsForTaint(h.deskDir, chief)).toContain(
      resolveCanonicalSync(join(h.dataDir, 'shared', 'dispatches', 'untrusted'), h.deskDir),
    )

    const guardCtx = (seat: SeatSpec): HardGuardContext => ({
      dshHome: h.host.dshHome,
      userHome: h.host.userHome,
      dataDir: h.host.dataDir,
      deskDir: h.host.deskDir,
      confidentialDir: h.host.confidentialDir,
      seat,
      sessionCwd: h.host.deskDir,
      toolPolicy: compileToolPolicySnapshot(),
    })
    const chiefCtx = guardCtx(chief)
    const externalCtx = guardCtx(external)
    for (const spill of [cleanSpill, untrustedSpill, confidentialSpill]) {
      expect(checkHardGuardSync(chiefCtx, 'write', { file_path: spill, content: 'x' }), spill).toContain('宿主拥有')
    }
    // Confidential-clearance caller may read spill files, except writes are always refused.
    expect(checkHardGuardSync(chiefCtx, 'read', { file_path: cleanSpill })).toBeUndefined()
    expect(checkHardGuardSync(chiefCtx, 'read', { file_path: confidentialSpill })).toBeUndefined()
    // External tier can read none of the three spill buckets (nor recurse over them).
    for (const spill of [cleanSpill, untrustedSpill, confidentialSpill]) {
      expect(checkHardGuardSync(externalCtx, 'read', { file_path: spill }), spill).toBeDefined()
    }
    expect(checkHardGuardSync(externalCtx, 'glob', {
      pattern: '**/*', path: join(h.dataDir, 'shared', 'dispatches'),
    })).toBeDefined()
  })
})

describe('Wave 3 T5 · B2-P1-3 session_recall clearance and LRU taint watermark', () => {
  it('non-confidential cabinet-general caller only recalls clean cabinet history; confidential caller keeps sealed recall', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const manifest = h.host.getManifest()
    const chief = manifest.seats.find(s => s.primary)!
    const finance = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const research = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const internalId = 'w3-internal-general'
    const internalSeat: SeatSpec = {
      id: internalId,
      displayName: 'Internal General',
      roleSummary: 'Wave3 non-confidential general seat',
      preset: 'cabinet-general',
      clearance: 'internal',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: 'I',
      color: '#64748b',
      retiredSessionIds: ['hist-tainted-retired', 'hist-clean-retired'],
    }
    const nextSeats = manifest.seats.map(s => (
      s.id === chief.id
        ? { ...s, retiredSessionIds: [...(s.retiredSessionIds ?? []), 'hist-chief-retired'] }
        : s.id === finance.id
          ? { ...s, retiredSessionIds: [...(s.retiredSessionIds ?? []), 'hist-sealed-retired'] }
          : s.id === research.id
            ? { ...s, retiredSessionIds: [...(s.retiredSessionIds ?? []), 'hist-external-retired'] }
            : s
    ))
    h.host.commitManifest({ ...manifest, seats: [...nextSeats, internalSeat] }, manifest.revision)
    h.host.taint.markConfidential('hist-tainted-retired', 'seed:confidential')
    const nowIso = new Date().toISOString()
    seedTestMatter(h.host, {
      matterId: 'mtr-w3-recall', title: 'Wave3 Matter', originSessionId: chief.currentSessionId ?? 'chief',
      sessionId: 'hist-matter-w3', status: 'active', createdAt: nowIso, updatedAt: nowIso,
      linkedDispatchIds: [], deliverableDirs: [],
    })

    const hit = (id: string, agentPreset: string | undefined) => ({
      header: { id, agentPreset, cwd: h.deskDir },
      bestMatch: { seq: 1, snippet: `snippet-for-${id}` },
    })
    const items = [
      hit('hist-sealed-retired', 'cabinet-sealed'),
      hit('hist-chief-retired', 'cabinet-general'),
      hit('hist-tainted-retired', 'cabinet-general'),
      hit('hist-clean-retired', 'cabinet-general'),
      hit('hist-external-retired', 'cabinet-external'),
      hit('hist-chat-w3', 'chat'),
      hit('hist-matter-w3', 'cabinet-general'),
    ]
    const sq = h.ctx.get('sessionQuery') as {
      searchSessions: unknown
      listSessions: unknown
      filterEvents: unknown
      readTitleSnapshots: unknown
    }
    sq.searchSessions = async () => ({ items })
    sq.listSessions = async () => []
    sq.filterEvents = async () => []
    sq.readTitleSnapshots = async () => []

    const internalCaller = await h.createAgent({
      sessionId: 'w3-internal-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: internalId,
    })
    const internalOut = await executeSingleTool(h.ctx, {
      callId: ToolCallId('w3-recall-internal'),
      name: 'session_recall',
      arguments: { query: 'snippet', limit: 20 },
      agent: internalCaller,
      signal: new AbortController().signal,
    })
    const internalValue = internalOut.value as { text: string; hitCount: number }
    expect(internalValue.text).toContain('hist-clean-retired')
    expect(internalValue.text).toContain('hist-external-retired')
    for (const forbidden of ['hist-sealed-retired', 'hist-chief-retired', 'hist-tainted-retired', 'hist-chat-w3', 'hist-matter-w3']) {
      expect(internalValue.text, `${forbidden} must be filtered for an internal-clearance caller`).not.toContain(forbidden)
    }
    expect(internalValue.hitCount).toBe(2)
    const internalTaint = h.host.effectiveSessionTaint('w3-internal-caller')
    expect(internalTaint.untrustedInput).toBe(true)
    expect(internalTaint.confidentialRead).toBe(false)

    // A confidential-clearance seat still recalls sealed/tainted history and gets both taints.
    const chiefCaller = await h.createAgent({
      sessionId: 'w3-chief-caller', cwd: h.deskDir, presetId: 'cabinet-general', seatId: chief.id,
    })
    const chiefOut = await executeSingleTool(h.ctx, {
      callId: ToolCallId('w3-recall-chief'),
      name: 'session_recall',
      arguments: { query: 'snippet', limit: 20 },
      agent: chiefCaller,
      signal: new AbortController().signal,
    })
    const chiefValue = chiefOut.value as { text: string; hitCount: number }
    expect(chiefValue.text).toContain('hist-sealed-retired')
    expect(chiefValue.text).toContain('hist-matter-w3')
    const chiefTaint = h.host.effectiveSessionTaint('w3-chief-caller')
    expect(chiefTaint.confidentialRead).toBe(true)
    expect(chiefTaint.untrustedInput).toBe(true)
  })

  it('records evictedBeforeIso and fails closed only for evicted history older than the watermark', async () => {
    const dataDir = tempDataDir()
    const statePath = join(dataDir, 'shared', 'session-taint.json')
    const protectedIds = new Set(['protected-session'])
    const tracker = new TaintTracker({ path: statePath, maxSessions: 2, protectedSessionIds: () => protectedIds })
    tracker.markUntrusted('evicted-a', 'seed:a')
    await new Promise<void>(resolve => setTimeout(resolve, 3))
    tracker.markUntrusted('kept-b', 'seed:b')
    await new Promise<void>(resolve => setTimeout(resolve, 3))
    tracker.markUntrusted('kept-c', 'seed:c')
    expect(tracker.evictedBefore).toBeDefined()
    const persisted = JSON.parse(readFileSync(statePath, 'utf8')) as {
      evictedBeforeIso?: string
      sessions: Record<string, unknown>
    }
    expect(persisted.evictedBeforeIso).toBe(tracker.evictedBefore)
    expect(Object.keys(persisted.sessions).sort()).toEqual(['kept-b', 'kept-c'])

    const reloaded = new TaintTracker({ path: statePath, maxSessions: 2, protectedSessionIds: () => protectedIds })
    const watermarkMs = Date.parse(reloaded.evictedBefore!)
    // With a creation timestamp older than the watermark, an evicted session fails closed as both-tainted.
    const evicted = reloaded.effective('evicted-a', [], watermarkMs - 1_000)
    expect(evicted.untrustedInput).toBe(true)
    expect(evicted.confidentialRead).toBe(true)
    // A session created after the watermark stays clean; protected and persisted sessions stay authoritative.
    expect(reloaded.effective('fresh-session', [], watermarkMs + 1_000)).toMatchObject({
      untrustedInput: false, confidentialRead: false,
    })
    expect(reloaded.effective('protected-session', [], watermarkMs - 1_000)).toMatchObject({
      untrustedInput: false, confidentialRead: false,
    })
    expect(reloaded.effective('kept-b', [], watermarkMs - 1_000).untrustedInput).toBe(true)
    // Without a timestamp the legacy call shape is unchanged (in-memory/persisted state only).
    expect(reloaded.effective('evicted-a').untrustedInput).toBe(false)

    // A malformed watermark is corrupt and fails the whole store closed.
    writeFileSync(statePath, JSON.stringify({ version: 1, evictedBeforeIso: 'not-a-date', sessions: {} }), 'utf8')
    expect(new TaintTracker({ path: statePath }).isStoreCorrupt).toBe(true)
  })

  it('protectedSessionIds includes retired seats, reopenable archived matters and live primary-topic sessions', async () => {
    const h = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(h)
    const manifest = h.host.getManifest()
    const chief = manifest.seats.find(s => s.primary)!
    const nextSeats = manifest.seats.map(s => (
      s.id === chief.id ? { ...s, retiredSessionIds: [...(s.retiredSessionIds ?? []), 'retired-w3'] } : s
    ))
    h.host.commitManifest({ ...manifest, seats: nextSeats }, manifest.revision)
    const now = Date.now()
    seedTestMatter(h.host, {
      matterId: 'mtr-w3-reopen', title: 'Reopenable', originSessionId: chief.currentSessionId ?? 'chief',
      sessionId: 'archived-reopenable-w3', status: 'archived',
      createdAt: new Date(now - 5 * 86_400_000).toISOString(),
      updatedAt: new Date(now - 2 * 86_400_000).toISOString(),
      linkedDispatchIds: [], deliverableDirs: [],
    })
    seedTestMatter(h.host, {
      matterId: 'mtr-w3-old', title: 'Old archived', originSessionId: chief.currentSessionId ?? 'chief',
      sessionId: 'archived-old-w3', status: 'archived',
      createdAt: new Date(now - 90 * 86_400_000).toISOString(),
      updatedAt: new Date(now - 60 * 86_400_000).toISOString(),
      linkedDispatchIds: [], deliverableDirs: [],
    })
    const primaryTopic = await h.createAgent({
      sessionId: 'w3-primary-topic', cwd: h.deskDir, presetId: 'cabinet-general',
    })
    expect(h.host.classifySessionRole(primaryTopic)).toBe('primary-topic')

    const getter = Reflect.get(h.host.taint, 'protectedSessionIds') as (() => ReadonlySet<string>) | undefined
    if (getter === undefined) throw new Error('protectedSessionIds callback missing on TaintTracker')
    const ids = getter()
    expect(ids.has('retired-w3')).toBe(true)
    expect(ids.has('archived-reopenable-w3')).toBe(true)
    expect(ids.has('archived-old-w3')).toBe(false)
    expect(ids.has('w3-primary-topic')).toBe(true)
  })
})
