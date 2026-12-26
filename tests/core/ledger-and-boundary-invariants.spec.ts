/**
 * Permanent domain invariant suite for JSON ledger write safety and audit boundary validation:
 * - All 6 JSON ledger savers (`matters`, `routines`, `growth-proposals`, `dispatches`,
 *   `memory-proposals`, `conflicts`) succeed cleanly on a fresh non-existent `dataDir`, fail
 *   closed on `escaped` (symlink) and `unreadable` without quarantining or overwriting external
 *   targets, and quarantine genuinely `corrupt` JSON preserving raw bytes.
 * - `readIfcAuditEntries` and `appendIfcAuditEntry` enforce `SafeBoundaryFs` containment and
 *   validate every single field and enum domain instead of trusting a `kind`-only guard.
 */
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ABSENT,
  appendDreamJournal,
  appendIfcAuditEntry,
  assertLedgerWritableOrQuarantine,
  corrupt,
  escaped,
  loadConflicts,
  loadDispatchRecords,
  loadGrowthProposals,
  loadMatters,
  loadMemoryProposals,
  loadRoutines,
  ok,
  readDreamJournal,
  readGrowthTelemetry,
  readIfcAuditEntries,
  saveCommitments,
  saveConflicts,
  saveDispatchRecords,
  saveDreamRun,
  saveDreamStaging,
  saveDreamState,
  saveDreamSuppressions,
  saveGrowthProposals,
  saveMatters,
  saveMemoryApply,
  saveMemoryProposals,
  saveRoutines,
  TaintTracker,
  unreadable,
  writeDreamSnapshot,
  type IfcAuditEntry,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

const tempRoots: string[] = []

function makeRoot(prefix: string): string {
  const dir = mkTmpDir('vitest', prefix)
  tempRoots.push(dir)
  return dir
}

function restorePermissionsRecursively(dir: string): void {
  if (!existsSync(dir)) return
  try { chmodSync(dir, 0o755) } catch { /* ignore */ }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) restorePermissionsRecursively(abs)
    else {
      try { chmodSync(abs, 0o644) } catch { /* ignore */ }
    }
  }
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const root = tempRoots.pop()!
    restorePermissionsRecursively(root)
    rmSync(root, { recursive: true, force: true })
  }
})

describe('JSON ledger write-before-save fail-closed invariants', () => {
  it('assertLedgerWritableOrQuarantine distinguishes absent, ok, corrupt, escaped, and unreadable', () => {
    const root = makeRoot('ledger-guard-')
    const target = join(root, 'ledger.json')
    writeFileSync(target, '{broken', 'utf8')

    expect(() => { assertLedgerWritableOrQuarantine(ok([]), target, 'ledger.json') }).not.toThrow()
    expect(() => { assertLedgerWritableOrQuarantine(ABSENT, target, 'ledger.json') }).not.toThrow()
    expect(existsSync(target)).toBe(true)

    expect(() => { assertLedgerWritableOrQuarantine(escaped('home', 'ledger.json'), target, 'ledger.json') })
      .toThrow(/refusing to overwrite escaped ledger\.json/)
    expect(existsSync(target)).toBe(true)

    expect(() => { assertLedgerWritableOrQuarantine(unreadable('EACCES'), target, 'ledger.json') })
      .toThrow(/refusing to overwrite unreadable ledger\.json/)
    expect(existsSync(target)).toBe(true)

    assertLedgerWritableOrQuarantine(corrupt('bad json'), target, 'ledger.json')
    expect(existsSync(target)).toBe(false)
    const quarantined = readdirSync(root).find(n => n.startsWith('ledger.json.corrupt-'))
    expect(quarantined).toBeDefined()
    expect(readFileSync(join(root, quarantined!), 'utf8')).toBe('{broken')
  })

  it('initializes all six JSON ledgers cleanly when dataDir does not exist yet', () => {
    const base = makeRoot('ledger-fresh-root-')
    const freshCases: ReadonlyArray<{
      readonly name: string
      readonly save: (dir: string) => void
      readonly load: (dir: string) => unknown
    }> = [
      { name: 'matters', save: (d) => { saveMatters(d, []) }, load: loadMatters },
      { name: 'routines', save: (d) => { saveRoutines(d, []) }, load: loadRoutines },
      { name: 'growth-proposals', save: (d) => { saveGrowthProposals(d, []) }, load: loadGrowthProposals },
      { name: 'dispatches', save: (d) => { saveDispatchRecords(d, []) }, load: loadDispatchRecords },
      { name: 'memory-proposals', save: (d) => { saveMemoryProposals(d, []) }, load: loadMemoryProposals },
      { name: 'conflicts', save: (d) => { saveConflicts(d, []) }, load: loadConflicts },
    ]
    for (const tc of freshCases) {
      const freshDir = join(base, `fresh-${tc.name}`)
      expect(existsSync(freshDir)).toBe(false)
      expect(() => { tc.save(freshDir) }, `${tc.name}: fresh dataDir`).not.toThrow()
      expect(tc.load(freshDir), `${tc.name}: reload fresh`).toEqual(ok([]))
    }
  })

  it('refuses to overwrite escaped or unreadable ledgers across all six JSON ledger savers', () => {
    const cases: ReadonlyArray<{
      readonly name: string
      readonly relPath: string
      readonly save: (dataDir: string) => void
    }> = [
      { name: 'matters', relPath: 'shared/matters.json', save: (dir) => { saveMatters(dir, []) } },
      { name: 'routines', relPath: 'shared/routines.json', save: (dir) => { saveRoutines(dir, []) } },
      { name: 'growth-proposals', relPath: 'shared/growth-proposals.json', save: (dir) => { saveGrowthProposals(dir, []) } },
      { name: 'dispatches', relPath: 'dispatches.json', save: (dir) => { saveDispatchRecords(dir, []) } },
      { name: 'memory-proposals', relPath: 'shared/memory-proposals.json', save: (dir) => { saveMemoryProposals(dir, []) } },
      { name: 'conflicts', relPath: 'shared/conflicts.json', save: (dir) => { saveConflicts(dir, []) } },
    ]

    for (const tc of cases) {
      // 1. Leaf symlink escaping cabinet home
      const leafRoot = makeRoot(`ledger-sym-leaf-${tc.name}-`)
      const dataDir = join(leafRoot, 'cabinet')
      const outside = join(leafRoot, 'outside')
      mkdirSync(join(dataDir, 'shared'), { recursive: true })
      mkdirSync(outside, { recursive: true })
      const outsideFile = join(outside, 'secret.json')
      writeFileSync(outsideFile, '["keep-outside"]', 'utf8')
      const target = join(dataDir, tc.relPath)
      symlinkSync(outsideFile, target)

      expect(() => { tc.save(dataDir) }, `${tc.name}: leaf symlink`).toThrow(/refusing to overwrite escaped/)
      expect(lstatSync(target).isSymbolicLink(), `${tc.name}: symlink left intact`).toBe(true)
      expect(readFileSync(outsideFile, 'utf8'), `${tc.name}: outside file untouched`).toBe('["keep-outside"]')

      // 2. Unreadable file (chmod 000, skipped only if running as root where chmod 000 stays readable)
      if (process.getuid?.() !== 0) {
        const unreadRoot = makeRoot(`ledger-unreadable-${tc.name}-`)
        const unreadDir = join(unreadRoot, 'cabinet')
        mkdirSync(join(unreadDir, 'shared'), { recursive: true })
        const unreadTarget = join(unreadDir, tc.relPath)
        writeFileSync(unreadTarget, '[{"preserved":true}]', 'utf8')
        chmodSync(unreadTarget, 0o000)

        expect(() => { tc.save(unreadDir) }, `${tc.name}: unreadable`).toThrow(/refusing to overwrite unreadable/)
        chmodSync(unreadTarget, 0o644)
        expect(readFileSync(unreadTarget, 'utf8'), `${tc.name}: unreadable content untouched`).toBe('[{"preserved":true}]')
      }
    }

    // 3. Symlinked parent directory (`shared/`) for shared ledgers
    for (const tc of cases.filter(c => c.relPath.startsWith('shared/'))) {
      const parentRoot = makeRoot(`ledger-sym-parent-${tc.name}-`)
      const dataDir = join(parentRoot, 'cabinet')
      const outside = join(parentRoot, 'outside')
      mkdirSync(dataDir, { recursive: true })
      mkdirSync(outside, { recursive: true })
      const outsideTarget = join(outside, tc.relPath.slice('shared/'.length))
      writeFileSync(outsideTarget, '["parent-escape"]', 'utf8')
      symlinkSync(outside, join(dataDir, 'shared'))

      expect(() => { tc.save(dataDir) }, `${tc.name}: parent symlink`).toThrow(/refusing to overwrite escaped/)
      expect(readFileSync(outsideTarget, 'utf8')).toBe('["parent-escape"]')
    }
  })

  it('quarantines corrupt JSON without losing raw bytes before atomic save on dispatches, memory-proposals, and conflicts', () => {
    const dir = makeRoot('ledger-corrupt-')
    mkdirSync(join(dir, 'shared'), { recursive: true })

    writeFileSync(join(dir, 'dispatches.json'), '{not-json', 'utf8')
    saveDispatchRecords(dir, [])
    expect(loadDispatchRecords(dir)).toEqual(ok([]))
    const dispBackup = readdirSync(dir).find(n => n.startsWith('dispatches.json.corrupt-'))
    expect(dispBackup).toBeDefined()
    expect(readFileSync(join(dir, dispBackup!), 'utf8')).toBe('{not-json')

    writeFileSync(join(dir, 'shared', 'memory-proposals.json'), '[42]', 'utf8')
    saveMemoryProposals(dir, [])
    expect(loadMemoryProposals(dir)).toEqual(ok([]))
    const propBackup = readdirSync(join(dir, 'shared')).find(n => n.startsWith('memory-proposals.json.corrupt-'))
    expect(propBackup).toBeDefined()
    expect(readFileSync(join(dir, 'shared', propBackup!), 'utf8')).toBe('[42]')

    writeFileSync(join(dir, 'shared', 'conflicts.json'), '{"wrong":true}', 'utf8')
    saveConflicts(dir, [])
    expect(loadConflicts(dir)).toEqual(ok([]))
    const confBackup = readdirSync(join(dir, 'shared')).find(n => n.startsWith('conflicts.json.corrupt-'))
    expect(confBackup).toBeDefined()
    expect(readFileSync(join(dir, 'shared', confBackup!), 'utf8')).toBe('{"wrong":true}')
  })
})

describe('Lite-IFC audit JSONL boundary validation', () => {
  const validEntry: IfcAuditEntry = {
    timestamp: '2026-12-26T10:00:00.000Z',
    kind: 'hard-deny',
    seatId: 'chief',
    sessionId: 'sess-1',
    toolName: 'bash',
    outcome: 'denied',
    detail: 'blocked raw shell',
  }

  it('filters malformed IfcAuditEntry lines on every single required field and enum domain', () => {
    const dir = makeRoot('ifc-audit-boundary-')
    const validWithHash: IfcAuditEntry = {
      timestamp: '2026-12-26T10:01:00.000Z',
      kind: 'ifc-transfer',
      seatId: 'chief',
      sessionId: 'sess-1',
      toolName: 'cabinet_ask',
      outcome: 'allowed-once',
      payloadHash: 'abc123',
      detail: 'approved confidential transfer',
    }

    appendIfcAuditEntry(dir, validEntry)
    const auditPath = join(dir, 'audit', 'ifc-approvals.jsonl')
    const singleFieldOmissions = (['timestamp', 'kind', 'seatId', 'sessionId', 'toolName', 'outcome', 'detail'] as const)
      .map(field => JSON.stringify(Object.fromEntries(Object.entries(validEntry).filter(([k]) => k !== field))))
    const malformedLines = [
      ...singleFieldOmissions,
      JSON.stringify({ ...validEntry, kind: 'bogus-kind' }),
      JSON.stringify({ ...validEntry, outcome: 'invented' }),
      JSON.stringify({ ...validEntry, payloadHash: 123 }),
      '{"truncated":',
      'null',
      '[]',
    ]
    writeFileSync(auditPath, `${readFileSync(auditPath, 'utf8')}${malformedLines.join('\n')}\n`, 'utf8')
    appendIfcAuditEntry(dir, validWithHash)

    const entries = readIfcAuditEntries(dir, 50)
    expect(entries).toEqual([validEntry, validWithHash])
  })

  it('fails closed without following symlinks or crashing on non-regular/unreadable audit logs', () => {
    // 1. Leaf symlink escape
    const leafRoot = makeRoot('ifc-audit-sym-leaf-')
    const dataDir = join(leafRoot, 'cabinet')
    const outside = join(leafRoot, 'outside')
    mkdirSync(join(dataDir, 'audit'), { recursive: true })
    mkdirSync(outside, { recursive: true })
    const outsideLog = join(outside, 'external.jsonl')
    writeFileSync(outsideLog, `${JSON.stringify(validEntry)}\n`, 'utf8')
    symlinkSync(outsideLog, join(dataDir, 'audit', 'ifc-approvals.jsonl'))

    expect(readIfcAuditEntries(dataDir)).toEqual([])
    appendIfcAuditEntry(dataDir, { ...validEntry, detail: 'must-not-append-outside' })
    expect(readFileSync(outsideLog, 'utf8')).toBe(`${JSON.stringify(validEntry)}\n`)

    // 2. Parent symlink (`audit/`) escape
    const parentRoot = makeRoot('ifc-audit-sym-parent-')
    const parentDataDir = join(parentRoot, 'cabinet')
    const parentOutside = join(parentRoot, 'outside')
    mkdirSync(parentDataDir, { recursive: true })
    mkdirSync(parentOutside, { recursive: true })
    const parentOutsideLog = join(parentOutside, 'ifc-approvals.jsonl')
    writeFileSync(parentOutsideLog, `${JSON.stringify(validEntry)}\n`, 'utf8')
    symlinkSync(parentOutside, join(parentDataDir, 'audit'))

    expect(readIfcAuditEntries(parentDataDir)).toEqual([])
    appendIfcAuditEntry(parentDataDir, { ...validEntry, detail: 'must-not-append-parent' })
    expect(readFileSync(parentOutsideLog, 'utf8')).toBe(`${JSON.stringify(validEntry)}\n`)

    // 3. Directory instead of regular file (must return [], not throw EISDIR)
    const dirRoot = makeRoot('ifc-audit-eisdir-')
    mkdirSync(join(dirRoot, 'audit', 'ifc-approvals.jsonl'), { recursive: true })
    expect(readIfcAuditEntries(dirRoot)).toEqual([])
    expect(() => { appendIfcAuditEntry(dirRoot, validEntry) }).not.toThrow()

    // 4. Relative dataDir works symmetrically for append and read
    const relRoot = makeRoot('ifc-audit-relative-')
    const relDataDir = relative(process.cwd(), join(relRoot, 'cabinet'))
    appendIfcAuditEntry(relDataDir, validEntry)
    expect(readIfcAuditEntries(relDataDir)).toEqual([validEntry])

    // 5. Unreadable / unwritable audit log (chmod 000) fails closed without throwing EACCES
    if (process.getuid?.() !== 0) {
      const chmodRoot = makeRoot('ifc-audit-chmod-')
      appendIfcAuditEntry(chmodRoot, validEntry)
      const chmodLog = join(chmodRoot, 'audit', 'ifc-approvals.jsonl')
      chmodSync(chmodLog, 0o000)
      try {
        expect(readIfcAuditEntries(chmodRoot)).toEqual([])
        expect(() => { appendIfcAuditEntry(chmodRoot, { ...validEntry, detail: 'unwritable' }) }).not.toThrow()
      } finally {
        chmodSync(chmodLog, 0o644)
      }
      expect(readIfcAuditEntries(chmodRoot)).toEqual([validEntry])
    }
  })

  it('returns unreadable instead of throwing on ENOTDIR in loadGrowthProposals and readGrowthTelemetry', () => {
    const root = makeRoot('growth-enotdir-')
    const regularParent = join(root, 'not-a-dir')
    writeFileSync(regularParent, 'file', 'utf8')
    const impossibleDataDir = join(regularParent, 'cabinet')
    expect(loadGrowthProposals(impossibleDataDir).kind).toBe('unreadable')
    expect(readGrowthTelemetry(impossibleDataDir).kind).toBe('unreadable')
  })

  it('guards appendDreamJournal against symlink escapes and unwritable paths while supporting relative dataDir', () => {
    const entry = {
      timestamp: '2026-12-26T10:05:00.000Z',
      kind: 'index_corrupt' as const,
      detail: 'boot check',
    }

    // 1. Parent symlink (`shared/dream` -> outside) writes 0 bytes outside
    const parentRoot = makeRoot('dream-journal-parent-sym-')
    const parentDataDir = join(parentRoot, 'cabinet')
    const parentOutside = join(parentRoot, 'outside')
    mkdirSync(join(parentDataDir, 'shared'), { recursive: true })
    mkdirSync(parentOutside, { recursive: true })
    symlinkSync(parentOutside, join(parentDataDir, 'shared', 'dream'))

    expect(() => { appendDreamJournal(parentDataDir, entry) }).not.toThrow()
    expect(existsSync(join(parentOutside, 'journal.jsonl'))).toBe(false)

    // 2. Leaf symlink (`journal.jsonl` -> outside) writes 0 bytes outside
    const leafRoot = makeRoot('dream-journal-leaf-sym-')
    const leafDataDir = join(leafRoot, 'cabinet')
    const leafOutside = join(leafRoot, 'outside')
    mkdirSync(join(leafDataDir, 'shared', 'dream'), { recursive: true })
    mkdirSync(leafOutside, { recursive: true })
    const outsideJournal = join(leafOutside, 'external-journal.jsonl')
    writeFileSync(outsideJournal, 'sentinel\n', 'utf8')
    symlinkSync(outsideJournal, join(leafDataDir, 'shared', 'dream', 'journal.jsonl'))

    expect(() => { appendDreamJournal(leafDataDir, entry) }).not.toThrow()
    expect(readFileSync(outsideJournal, 'utf8')).toBe('sentinel\n')

    // 3. Normal & relative dataDir succeeds cleanly
    const okRoot = makeRoot('dream-journal-ok-')
    const relDir = relative(process.cwd(), join(okRoot, 'cabinet'))
    appendDreamJournal(relDir, entry)
    expect(readDreamJournal(relDir)).toEqual([entry])
  })

  it('fences saveCommitments, DREAM savers/readers, and TaintTracker against symlinks and prototype keys', () => {
    // 1. saveCommitments refuses symlinked shared/ or commitments.md
    const cmtRoot = makeRoot('commitments-sym-')
    const cmtData = join(cmtRoot, 'cabinet')
    const cmtOut = join(cmtRoot, 'outside')
    mkdirSync(cmtData, { recursive: true })
    mkdirSync(cmtOut, { recursive: true })
    const outsideCmt = join(cmtOut, 'commitments.md')
    writeFileSync(outsideCmt, 'sentinel-cmt\n', 'utf8')
    symlinkSync(cmtOut, join(cmtData, 'shared'))
    expect(() => { saveCommitments(cmtData, []) }).toThrow(/refusing to write/)
    expect(readFileSync(outsideCmt, 'utf8')).toBe('sentinel-cmt\n')

    // Leaf symlink on shared/commitments.md
    const cmtLeafRoot = makeRoot('commitments-leaf-sym-')
    const cmtLeafData = join(cmtLeafRoot, 'cabinet')
    const cmtLeafOut = join(cmtLeafRoot, 'outside')
    mkdirSync(join(cmtLeafData, 'shared'), { recursive: true })
    mkdirSync(cmtLeafOut, { recursive: true })
    const outLeafCmt = join(cmtLeafOut, 'commitments.md')
    writeFileSync(outLeafCmt, 'sentinel-leaf-cmt\n', 'utf8')
    symlinkSync(outLeafCmt, join(cmtLeafData, 'shared', 'commitments.md'))
    expect(() => { saveCommitments(cmtLeafData, []) }).toThrow(/refusing to write/)
    expect(readFileSync(outLeafCmt, 'utf8')).toBe('sentinel-leaf-cmt\n')

    // 2. DREAM savers & readDreamJournal refuse symlinked shared/dream
    const dreamRoot = makeRoot('dream-savers-sym-')
    const dreamData = join(dreamRoot, 'cabinet')
    const dreamOut = join(dreamRoot, 'outside')
    mkdirSync(join(dreamData, 'shared'), { recursive: true })
    mkdirSync(dreamOut, { recursive: true })
    writeFileSync(join(dreamOut, 'journal.jsonl'), `${JSON.stringify({ timestamp: '2026-12-26T00:00:00Z', kind: 'index_corrupt', detail: 'outside' })}\n`, 'utf8')
    symlinkSync(dreamOut, join(dreamData, 'shared', 'dream'))

    expect(readDreamJournal(dreamData)).toEqual([])
    expect(() => {
      saveDreamState(dreamData, { version: 1, generation: 1, updatedAt: '2026-12-26T00:00:00Z' })
    }).toThrow(/refusing to write/)
    expect(() => {
      saveDreamSuppressions(dreamData, [])
    }).toThrow(/refusing to write/)
    expect(() => {
      writeDreamSnapshot(dreamData, 'hello')
    }).toThrow(/refusing to write/)
    expect(() => {
      saveDreamRun(dreamData, {
        version: 1,
        runId: 'run-1',
        trigger: 'manual',
        status: 'completed',
        stage: 'done',
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
        attempts: { model: 1, restart: 0 },
        lease: { owner: 'owner-1', generation: 1, expiresAt: '2026-12-26T01:00:00Z' },
        sourceFingerprint: 'fp-1',
      })
    }).toThrow(/refusing to write/)
    expect(() => {
      saveDreamStaging(dreamData, {
        version: 1,
        runId: 'run-1',
        createdAt: '2026-12-26T00:00:00Z',
        sourceFingerprint: 'fp-1',
        degraded: false,
        memoryOps: [],
        growthProposals: [],
        conflicts: [],
        autoCleans: [],
      })
    }).toThrow(/refusing to write/)
    expect(() => {
      saveMemoryApply(dreamData, {
        version: 1,
        opId: 'op-1',
        sourceKind: 'manual_edit',
        targetFile: 'USER.md',
        status: 'committed',
        beforeHash: 'h1',
        afterHash: 'h2',
        beforeSnapshot: 'shared/dream/snapshots/h1.txt',
        linePatch: { insertedLines: ['- b'], removedLines: [] },
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
      })
    }).toThrow(/refusing to write/)
    expect(existsSync(join(dreamOut, 'state.json'))).toBe(false)

    // 3. TaintTracker fails closed on symlinked parent dir, symlinked leaf file (read + post-boot TOCTOU persist),
    //    and prototype/blank keys without evicting valid sessions or self-bricking
    const taintRoot = makeRoot('taint-boundary-')
    const taintOut = join(taintRoot, 'outside')
    mkdirSync(taintOut, { recursive: true })
    const outTaint = join(taintOut, 'taint-state.json')
    writeFileSync(outTaint, '{"version":1,"sessions":{}}\n', 'utf8')
    const symShared = join(taintRoot, 'shared-sym')
    symlinkSync(taintOut, symShared)
    const symParentTracker = new TaintTracker({ path: join(symShared, 'taint-state.json') })
    expect(symParentTracker.isStoreCorrupt).toBe(true)

    // Leaf symlink on read
    const leafTaintDir = join(taintRoot, 'leaf-read')
    mkdirSync(leafTaintDir, { recursive: true })
    symlinkSync(outTaint, join(leafTaintDir, 'taint-state.json'))
    expect(new TaintTracker({ path: join(leafTaintDir, 'taint-state.json') }).isStoreCorrupt).toBe(true)

    // Clean-boot TOCTOU: swap taint-state.json to symlink AFTER boot (isStoreCorrupt === false)
    // so persist() actually runs its write boundary check and refuses to overwrite outside target
    const toctouDir = join(taintRoot, 'toctou-leaf')
    mkdirSync(toctouDir, { recursive: true })
    const toctouPath = join(toctouDir, 'taint-state.json')
    const cleanBootTracker = new TaintTracker({ path: toctouPath })
    expect(cleanBootTracker.isStoreCorrupt).toBe(false)
    symlinkSync(outTaint, toctouPath)
    cleanBootTracker.markUntrusted('sess-toctou', 'external')
    expect(readFileSync(outTaint, 'utf8')).toBe('{"version":1,"sessions":{}}\n')

    const protoDir = join(taintRoot, 'proto')
    mkdirSync(protoDir, { recursive: true })
    const protoPath = join(protoDir, 'taint-state.json')
    writeFileSync(protoPath, '{"version":1,"sessions":{"__proto__":{"untrustedInput":true,"confidentialRead":false}}}\n', 'utf8')
    expect(new TaintTracker({ path: protoPath }).isStoreCorrupt).toBe(true)

    // Prototype/blank sessionIds neither self-brick reload nor consume maxSessions LRU slots
    const cleanPath = join(protoDir, 'clean-taint.json')
    const safeTracker = new TaintTracker({ path: cleanPath, maxSessions: 1 })
    safeTracker.markUntrusted('sess-ok', 'external')
    safeTracker.markUntrusted('__proto__', 'poison')
    safeTracker.markUntrusted('   ', 'blank')
    const reloaded = new TaintTracker({ path: cleanPath })
    expect(reloaded.isStoreCorrupt).toBe(false)
    expect(reloaded.effective('sess-ok').untrustedInput).toBe(true)
  })
})
