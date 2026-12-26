/**
 * Rung 2 — BUG-665: the ingest seam decides trust, provenance and destination from ONE set of inputs,
 * so every entry point must agree and no caller may launder any of the three.
 *
 * Three residuals of the BUG-657/661 family are frozen here:
 *   1. trust only honoured the author seat's tier for `sourceKind: 'deliverable'`, so the same bytes
 *      routed through `inbox/` (or an attachment) from a `cabinet-external` seat came back `curated`;
 *   2. provenance was classified from a substring of the caller-supplied spelling, so
 *      `deliverables/inbox/report.md` read as an inbox drop;
 *   3. a `targetSeatId` the caller could not use silently fell back to the caller's own library.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyIngestSourceKind, deriveIngestTrust, type SeatSpec } from 'cabinet-core'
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

function seatOfPreset(harness: RealCabinetHarness, preset: SeatSpec['preset']): SeatSpec {
  const seat = harness.host.getManifest().seats.find(s => s.preset === preset)
  if (seat === undefined) throw new Error(`no seat with preset ${preset}`)
  return seat
}

describe('trust derivation is author-tier driven for every source kind (BUG-665)', () => {
  it('never vouches for a cabinet-external author, whatever the source shape', () => {
    for (const sourceKind of ['deliverable', 'inbox', 'attachment', undefined] as const) {
      expect(
        deriveIngestTrust({
          sessionUntrusted: false,
          authorPreset: 'cabinet-external',
          ...(sourceKind === undefined ? {} : { sourceKind }),
        }),
        `sourceKind=${String(sourceKind)}`,
      ).toBe('external-untrusted')
    }
    // The principal's own clean ingest stays curated, and a tainted session still raises trust.
    expect(deriveIngestTrust({ sessionUntrusted: false, authorPreset: 'cabinet-general', sourceKind: 'deliverable' })).toBe('curated')
    expect(deriveIngestTrust({ sessionUntrusted: true, authorPreset: 'cabinet-sealed', sourceKind: 'inbox' })).toBe('external-untrusted')
    expect(deriveIngestTrust({ requested: 'external-untrusted', sessionUntrusted: false })).toBe('external-untrusted')
  })

  it('classifies provenance from the resolved coordinate, not from a spelled substring', () => {
    const desk = '/cabinet/desk'
    expect(classifyIngestSourceKind(desk, '/cabinet/desk/inbox/note.md')).toBe('inbox')
    expect(classifyIngestSourceKind(desk, '/cabinet/desk/inbox/nested/note.md')).toBe('inbox')
    expect(classifyIngestSourceKind(desk, '/cabinet/desk/deliverables/inbox/note.md')).toBe('deliverable')
    expect(classifyIngestSourceKind(desk, '/cabinet/desk/deliverables/d1/README.md')).toBe('deliverable')
    expect(classifyIngestSourceKind('/cabinet/desk', '/elsewhere/inbox/note.md')).toBe('deliverable')
  })

  it('refuses an unusable targetSeatId instead of silently writing into the caller library', async () => {
    const harness = await boot()
    const growth = harness.ctx.cabinetGrowth!
    const external = seatOfPreset(harness, 'cabinet-external')
    const sealed = seatOfPreset(harness, 'cabinet-sealed')
    const inboxFile = join(harness.deskDir, 'inbox', 'note.md')
    mkdirSync(join(harness.deskDir, 'inbox'), { recursive: true })
    writeFileSync(inboxFile, '# Note\n\nsome external finding\n', 'utf8')

    const unknown = await growth.ingestKnowledgeFile({
      sourceAbsPath: inboxFile,
      fileName: 'note.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/note.md',
      callerSeat: external,
      scope: 'seat',
      targetSeatId: 'no-such-seat',
      confirm: true,
    })
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.statusCode).toBe(404)

    // A non-primary caller may not target a DIFFERENT seat's library without the principal plane.
    const crossSeat = await growth.ingestKnowledgeFile({
      sourceAbsPath: inboxFile,
      fileName: 'note.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/note.md',
      callerSeat: external,
      scope: 'seat',
      targetSeatId: sealed.id,
      confirm: true,
    })
    expect(crossSeat.ok).toBe(false)
    if (!crossSeat.ok) expect(crossSeat.statusCode).toBe(403)
    // Zero writes: the sealed seat's library never received the file.
    const leaked = harness.host.resolveSeatKnowledge(sealed, true)
      .some(collection => existsSync(join(collection.rootPath, 'note.md')))
    expect(leaked).toBe(false)

    // Targeting your own seat stays a no-op success path.
    const self = await growth.ingestKnowledgeFile({
      sourceAbsPath: inboxFile,
      fileName: 'note.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/note.md',
      callerSeat: external,
      scope: 'seat',
      targetSeatId: external.id,
      confirm: true,
    })
    expect(self.ok).toBe(true)
    if (self.ok) expect(self.proposal.targetScope).toBe(external.id)
  })

  it('an external seat cannot launder web content into a curated document through the inbox', async () => {
    const harness = await boot()
    const growth = harness.ctx.cabinetGrowth!
    const external = seatOfPreset(harness, 'cabinet-external')
    const inboxFile = join(harness.deskDir, 'inbox', 'web-digest.md')
    mkdirSync(join(harness.deskDir, 'inbox'), { recursive: true })
    writeFileSync(inboxFile, '# Digest\n\nscraped from the open web\n', 'utf8')

    // No sessionId: a fresh, untainted session — the laundering window BUG-665 closes.
    const res = await growth.ingestKnowledgeFile({
      sourceAbsPath: inboxFile,
      fileName: 'web-digest.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/web-digest.md',
      callerSeat: external,
      scope: 'seat',
      confirm: true,
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.proposal.trust).toBe('external-untrusted')
    expect(res.proposal.untrustedContext).toBe(true)

    // The principal's own inbox drop is still vouched for.
    const primary = harness.host.getManifest().seats.find(s => s.primary === true)!
    const clean = await growth.ingestKnowledgeFile({
      sourceAbsPath: inboxFile,
      fileName: 'web-digest.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/web-digest.md',
      callerSeat: primary,
      scope: 'shared',
      principalInitiated: true,
      confirm: true,
    })
    expect(clean.ok).toBe(true)
    if (clean.ok) expect(clean.proposal.trust).toBe('curated')
  })
})
