/**
 * Round-4 R3 knowledge-ingest host regressions (BUG-785, BUG-791).
 *
 * BUG-785: a pending `ingest-deliverable` proposal must carry its sourceCoordinate through confirm.
 * BUG-791: an internal-clearance `cabinet-general` seat must not ratchet its own library to
 *          confidential (validation already refuses that declaration; ingest did not).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cloneSeatSafe, resolveSeatKnowledgeCollections, type SeatSpec } from 'cabinet-core'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
})

async function boot(): Promise<RealCabinetHarness> {
  const harness = await createRealCabinetHarness({ reconcileRoster: true, baseGuards: false })
  harnesses.push(harness)
  return harness
}

function primarySeat(harness: RealCabinetHarness): SeatSpec {
  const manifest = harness.host.getManifest()
  const seat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]
  if (seat === undefined) throw new Error('harness manifest has no seats')
  return seat
}

function writeBundle(harness: RealCabinetHarness, name: string, fileName: string, content: string): string {
  const dir = join(harness.deskDir, 'deliverables', name)
  mkdirSync(dir, { recursive: true })
  const doc = join(dir, fileName)
  writeFileSync(doc, content, 'utf8')
  return doc
}

describe('Round-4 R3 BUG-785 pending ingest-deliverable sourceCoordinate', () => {
  it('value: pending ingest-deliverable keeps sourceCoordinate and two confirmations do not overwrite each other', async () => {
    const harness = await boot()
    const growth = harness.ctx.cabinetGrowth!
    const seat = primarySeat(harness)
    const alpha = writeBundle(harness, '2026-12-18-alpha', 'report.md', '# Alpha\n\nALPHA_785_PAYLOAD\n')
    const beta = writeBundle(harness, '2026-12-19-beta', 'report.md', '# Beta\n\nBETA_785_PAYLOAD\n')

    const pendingA = await growth.ingestKnowledgeFile({
      sourceAbsPath: alpha, fileName: 'report.md', sourceKind: 'deliverable',
      sourceRef: 'api/present.open?sessionId=sess-a&seq=11&index=0', sourceCoordinate: alpha,
      callerSeat: seat, scope: 'seat', confirm: false, principalInitiated: true,
    })
    const pendingB = await growth.ingestKnowledgeFile({
      sourceAbsPath: beta, fileName: 'report.md', sourceKind: 'deliverable',
      sourceRef: 'api/present.open?sessionId=sess-b&seq=22&index=0', sourceCoordinate: beta,
      callerSeat: seat, scope: 'seat', confirm: false, principalInitiated: true,
    })
    expect(pendingA.ok).toBe(true)
    expect(pendingB.ok).toBe(true)
    if (!pendingA.ok || !pendingB.ok) return
    expect(pendingA.status).toBe('pending')
    expect(pendingB.status).toBe('pending')
    expect(pendingA.proposal.sourceCoordinate).toBe(alpha)
    expect(pendingB.proposal.sourceCoordinate).toBe(beta)

    const confirmedA = await growth.resolveProposal(pendingA.proposal.id, 'confirm')
    const confirmedB = await growth.resolveProposal(pendingB.proposal.id, 'confirm')
    expect(confirmedA.ok).toBe(true)
    expect(confirmedB.ok).toBe(true)
    if (!confirmedA.ok || !confirmedB.ok) return
    expect(confirmedA.record.writtenRelPath).toBeTruthy()
    expect(confirmedB.record.writtenRelPath).toBeTruthy()
    expect(confirmedA.record.writtenRelPath).not.toBe(confirmedB.record.writtenRelPath)

    const pathA = join(harness.dataDir, String(confirmedA.record.writtenRelPath))
    const pathB = join(harness.dataDir, String(confirmedB.record.writtenRelPath))
    expect(existsSync(pathA)).toBe(true)
    expect(existsSync(pathB)).toBe(true)
    expect(readFileSync(pathA, 'utf8')).toContain('ALPHA_785_PAYLOAD')
    expect(readFileSync(pathB, 'utf8')).toContain('BETA_785_PAYLOAD')
    expect(confirmedB.record.kind).toBe('knowledge')
    expect(confirmedB.record.kind === 'knowledge' ? confirmedB.record.supersededRelPath : undefined).toBeUndefined()
  }, 60_000)

  it('timing: confirm after reload uses the stored sourceCoordinate and same-source v2 supersedes', async () => {
    const harness = await boot()
    const growth = harness.ctx.cabinetGrowth!
    const seat = primarySeat(harness)
    const doc = writeBundle(harness, '2026-12-20-alpha', 'report.md', '# Alpha\n\nALPHA_785_V1\n')
    const pending = await growth.ingestKnowledgeFile({
      sourceAbsPath: doc, fileName: 'report.md', sourceKind: 'deliverable',
      sourceRef: 'api/present.open?sessionId=sess-a&seq=1&index=0', sourceCoordinate: doc,
      callerSeat: seat, scope: 'seat', confirm: false, principalInitiated: true,
    })
    expect(pending.ok).toBe(true)
    if (!pending.ok) return

    // Simulate a restart: the persisted proposal (not the in-memory record) carries the coordinate.
    const persisted = JSON.parse(readFileSync(join(harness.dataDir, 'shared', 'growth-proposals.json'), 'utf8')) as Array<{
      id: string
      sourceCoordinate?: string
    }>
    expect(persisted.find(p => p.id === pending.proposal.id)?.sourceCoordinate).toBe(doc)

    const confirmed = await growth.resolveProposal(pending.proposal.id, 'confirm')
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return
    expect(confirmed.record.writtenRelPath).toBeTruthy()

    writeFileSync(doc, '# Alpha\n\nALPHA_785_V2\n', 'utf8')
    const pending2 = await growth.ingestKnowledgeFile({
      sourceAbsPath: doc, fileName: 'report.md', sourceKind: 'deliverable',
      sourceRef: 'api/present.open?sessionId=sess-a&seq=2&index=0', sourceCoordinate: doc,
      callerSeat: seat, scope: 'seat', confirm: false, principalInitiated: true,
    })
    expect(pending2.ok).toBe(true)
    if (!pending2.ok) return
    const confirmed2 = await growth.resolveProposal(pending2.proposal.id, 'confirm')
    expect(confirmed2.ok).toBe(true)
    if (!confirmed2.ok) return
    expect(confirmed2.record.writtenRelPath).toBe(confirmed.record.writtenRelPath)
    expect(confirmed2.record.kind === 'knowledge' ? confirmed2.record.supersededRelPath : undefined).toBe('report.md')
    expect(readFileSync(join(harness.dataDir, String(confirmed2.record.writtenRelPath)), 'utf8')).toContain('ALPHA_785_V2')
  }, 60_000)
})

describe('Round-4 R3 BUG-791 internal-clearance seat confidential ingest', () => {
  function addInternalGeneralSeat(harness: RealCabinetHarness): SeatSpec {
    const manifest = harness.host.getManifest()
    const template = manifest.seats.find(s => s.preset === 'cabinet-general' && s.clearance === 'confidential')
    if (template === undefined) throw new Error('no cabinet-general template seat')
    const cloned = cloneSeatSafe(template, { id: 'analyst', displayName: 'Analyst' })
    const analyst: SeatSpec = { ...cloned, clearance: 'internal' }
    harness.host.commitManifest({ ...manifest, seats: [...manifest.seats, analyst] }, manifest.revision)
    return analyst
  }

  function seedAnalystKb(harness: RealCabinetHarness): string {
    const kb = join(harness.dataDir, 'advisors', 'analyst', 'knowledge')
    mkdirSync(kb, { recursive: true })
    writeFileSync(join(kb, 'index.yaml'), 'id: analyst-knowledge\ntitle: Analyst KB\nclassification: internal\ntrust: curated\n', 'utf8')
    writeFileSync(join(kb, 'existing.md'), 'EXISTING_791_TOKEN\n', 'utf8')
    return kb
  }

  it('value: an internal-clearance cabinet-general seat is refused confidential ingest (no self-blind ratchet)', async () => {
    const harness = await boot()
    const analyst = addInternalGeneralSeat(harness)
    const kb = seedAnalystKb(harness)
    const growth = harness.ctx.cabinetGrowth!
    const src = writeBundle(harness, '2026-12-21-791', 'secret.md', 'SECRET_791_TOKEN\n')

    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: src, fileName: 'secret.md', sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-21-791/secret.md', sourceCoordinate: src,
      callerSeat: analyst, scope: 'seat', classification: 'confidential',
      confirm: true, principalInitiated: true,
    })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.statusCode).toBe(400)
    expect(existsSync(join(kb, 'secret.md'))).toBe(false)
    expect(readFileSync(join(kb, 'index.yaml'), 'utf8')).toContain('classification: internal')
    expect(resolveSeatKnowledgeCollections({ dataDir: harness.dataDir, seat: analyst }).some(c => c.id === 'analyst-knowledge')).toBe(true)
  }, 60_000)

  it('timing: confirm-time classification edit to confidential is refused for an internal-clearance seat', async () => {
    const harness = await boot()
    const analyst = addInternalGeneralSeat(harness)
    const kb = seedAnalystKb(harness)
    const growth = harness.ctx.cabinetGrowth!
    const src = writeBundle(harness, '2026-12-21-791b', 'secret.md', 'SECRET_791_CONFIRM_TOKEN\n')

    const pending = await growth.ingestKnowledgeFile({
      sourceAbsPath: src, fileName: 'secret.md', sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-21-791b/secret.md', sourceCoordinate: src,
      callerSeat: analyst, scope: 'seat', classification: 'internal',
      confirm: false, principalInitiated: true,
    })
    expect(pending.ok).toBe(true)
    if (!pending.ok) return
    expect(pending.status).toBe('pending')

    const confirm = await growth.resolveProposal(pending.proposal.id, 'confirm', { classification: 'confidential' })
    expect(confirm.ok).toBe(false)
    if (!confirm.ok) expect(confirm.statusCode).toBe(400)
    expect(existsSync(join(kb, 'secret.md'))).toBe(false)
    expect(readFileSync(join(kb, 'index.yaml'), 'utf8')).toContain('classification: internal')
  }, 60_000)

  it('representation: confidential-clearance seat still ingests confidential (no over-blocking)', async () => {
    const harness = await boot()
    const seat = primarySeat(harness)
    expect(seat.clearance).toBe('confidential')
    const growth = harness.ctx.cabinetGrowth!
    const src = writeBundle(harness, '2026-12-21-791c', 'confidential-ok.md', 'CONFIDENTIAL_OK_791\n')

    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: src, fileName: 'confidential-ok.md', sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-21-791c/confidential-ok.md', sourceCoordinate: src,
      callerSeat: seat, scope: 'seat', classification: 'confidential',
      confirm: true, principalInitiated: true,
    })
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.status).toBe('applied')
  }, 60_000)
})
