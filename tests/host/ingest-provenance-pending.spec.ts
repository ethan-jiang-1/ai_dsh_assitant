/**
 * T7 (B3-P0-1 / B3-P0-2): deliverable provenance taint and pending-confirmation safety for
 * `ingest_knowledge`, even when the calling session and source path look clean.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { recordHostDeliverableProvenance } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
})

describe('T7 ingest_knowledge provenance taint and pending queue', () => {
  it('keeps a sealed-contributor deliverable pending with confidentialContext and never downgrades it', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const primary = manifest.seats.find(s => s.primary === true)!
    const sealed = manifest.seats.find(s => s.preset === 'cabinet-sealed')!
    const growth = harness.ctx.cabinetGrowth!

    const bundleDir = join(harness.deskDir, 'deliverables', '2026-12-30-sealed-source')
    mkdirSync(bundleDir, { recursive: true })
    const file = join(bundleDir, 'README.md')
    writeFileSync(file, '# Sealed bundle\n\nconfidential contribution\n', 'utf8')
    recordHostDeliverableProvenance(harness.dataDir, harness.deskDir, bundleDir, { seatId: sealed.id, role: 'verifier' })

    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: file,
      fileName: 'README.md',
      sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-30-sealed-source',
      callerSeat: primary,
      scope: 'shared',
      classification: 'internal',
      confirm: true,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.status).toBe('pending')
    expect(res.proposal.confidentialContext).toBe(true)
    expect(res.proposal.writtenRelPath).toBeUndefined()
    expect(res.proposal.archivedRelPath).toBeUndefined()

    // The pending proposal cannot be confirmed with an internal downgrade...
    const downgrade = await growth.resolveProposal(res.proposal.id, 'confirm', { classification: 'internal' }, { confirmConfidential: true })
    expect(downgrade.ok).toBe(false)
    // ...and a confidential confirmation requires the explicit flag.
    const missingFlag = await growth.resolveProposal(res.proposal.id, 'confirm', { classification: 'confidential' })
    expect(missingFlag.ok).toBe(false)
    if (!missingFlag.ok) expect(missingFlag.errorCode).toBe('confirm_confidential_required')
    const confirmed = await growth.resolveProposal(res.proposal.id, 'confirm', { classification: 'confidential' }, { confirmConfidential: true })
    expect(confirmed.ok).toBe(true)
    if (confirmed.ok) {
      expect(confirmed.record.writtenRelPath).toBeTruthy()
    }
  }, 30_000)

  it('forces a clean-session ingest of an external-authored deliverable into pending untrusted confirmation', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const primary = manifest.seats.find(s => s.primary === true)!
    const external = manifest.seats.find(s => s.preset === 'cabinet-external')!
    const growth = harness.ctx.cabinetGrowth!

    const bundleDir = join(harness.deskDir, 'deliverables', '2026-12-30-web-source')
    mkdirSync(bundleDir, { recursive: true })
    const file = join(bundleDir, 'README.md')
    writeFileSync(file, '# Web bundle\n\nscraped external claim\n', 'utf8')
    recordHostDeliverableProvenance(harness.dataDir, harness.deskDir, bundleDir, { seatId: external.id, role: 'author' })

    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: file,
      fileName: 'README.md',
      sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-30-web-source',
      callerSeat: primary,
      scope: 'shared',
      classification: 'internal',
      confirm: true,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.status).toBe('pending')
    expect(res.proposal.untrustedContext).toBe(true)
    expect(res.proposal.trust).toBe('external-untrusted')
    expect(res.proposal.writtenRelPath).toBeUndefined()

    // The explicit human confirmation flag is required before it may be applied.
    const missingFlag = await growth.resolveProposal(res.proposal.id, 'confirm')
    expect(missingFlag.ok).toBe(false)
    if (!missingFlag.ok) expect(missingFlag.errorCode).toBe('confirm_untrusted_required')
    const confirmed = await growth.resolveProposal(res.proposal.id, 'confirm', undefined, { confirmUntrusted: true })
    expect(confirmed.ok).toBe(true)
  }, 30_000)

  it('fails closed (pending confidential+untrusted) when the deliverable provenance ledger is corrupt', async () => {
    const harness = await createRealCabinetHarness({ reconcileRoster: true })
    harnesses.push(harness)
    const manifest = harness.host.getManifest()
    const primary = manifest.seats.find(s => s.primary === true)!
    const growth = harness.ctx.cabinetGrowth!
    const bundleDir = join(harness.deskDir, 'deliverables', '2026-12-30-corrupt-prov')
    mkdirSync(bundleDir, { recursive: true })
    const file = join(bundleDir, 'README.md')
    writeFileSync(file, '# Corrupt provenance\n\nbody\n', 'utf8')
    writeFileSync(join(harness.dataDir, 'shared', 'deliverable-provenance.json'), '{ corrupt', 'utf8')

    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: file,
      fileName: 'README.md',
      sourceKind: 'deliverable',
      sourceRef: 'deliverables/2026-12-30-corrupt-prov',
      callerSeat: primary,
      scope: 'shared',
      classification: 'internal',
      confirm: true,
      principalInitiated: true,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.status).toBe('pending')
    expect(res.proposal.confidentialContext).toBe(true)
    expect(res.proposal.untrustedContext).toBe(true)
    expect(res.proposal.writtenRelPath).toBeUndefined()
  }, 30_000)

})
