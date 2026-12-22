/**
 * Round-5 S3 BUG-882: a pending knowledge proposal created with `supersedeOld:false` forgot that
 * creation-time choice; confirming it without edits still archived the old stem sibling.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { resolveKnowledgeIngestTarget, type SeatSpec } from 'cabinet-core'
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

async function setup(): Promise<{
  harness: RealCabinetHarness
  seat: SeatSpec
  dir: string
  oldPath: string
  src: string
}> {
  const harness = await boot()
  const seat = primarySeat(harness)
  const target = resolveKnowledgeIngestTarget({ dataDir: harness.dataDir, scope: 'shared' })
  if (!target.ok) throw new Error(target.error)
  const dir = target.target.dir
  mkdirSync(dir, { recursive: true })
  const oldPath = join(dir, 'quarterly-report.md')
  writeFileSync(oldPath, '# Q1 report\n\nOLD_VERSION_1111\n', 'utf8')
  const inbox = join(harness.deskDir, 'inbox')
  mkdirSync(inbox, { recursive: true })
  const src = join(inbox, 'quarterly-report-v2.md')
  writeFileSync(src, '# Q1 report v2\n\nNEW_VERSION_2222\n', 'utf8')
  return { harness, seat, dir, oldPath, src }
}

describe('Round-5 S3 BUG-882 pending knowledge supersedeOld option', () => {
  it('BUG-882 值域: 创建期 supersedeOld:false 在确认后仍保留旧版', async () => {
    const { harness, seat, oldPath, src } = await setup()
    const growth = harness.ctx.cabinetGrowth!
    const ingested = await growth.ingestKnowledgeFile({
      sourceAbsPath: src,
      fileName: 'quarterly-report-v2.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/quarterly-report-v2.md',
      callerSeat: seat,
      scope: 'shared',
      classification: 'internal',
      confirm: false,
      supersedeOld: false,
    })
    expect(ingested.ok).toBe(true)
    if (!ingested.ok) return
    expect(existsSync(oldPath)).toBe(true)
    const confirmed = await growth.resolveProposal(ingested.proposal.id, 'confirm', undefined, { confirmUntrusted: true })
    expect(confirmed.ok).toBe(true)
    expect(existsSync(oldPath)).toBe(true)
  })

  it('BUG-882 表示: 创建期 false 可被确认 edits.supersedeOld:true 覆盖', async () => {
    const { harness, seat, oldPath, src } = await setup()
    const growth = harness.ctx.cabinetGrowth!
    const ingested = await growth.ingestKnowledgeFile({
      sourceAbsPath: src,
      fileName: 'quarterly-report-v2.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/quarterly-report-v2.md',
      callerSeat: seat,
      scope: 'shared',
      classification: 'internal',
      confirm: false,
      supersedeOld: false,
    })
    expect(ingested.ok).toBe(true)
    if (!ingested.ok) return
    const confirmed = await growth.resolveProposal(ingested.proposal.id, 'confirm', { supersedeOld: true }, { confirmUntrusted: true })
    expect(confirmed.ok).toBe(true)
    expect(existsSync(oldPath)).toBe(false)
  })

  it('BUG-882 时序: 未给 supersedeOld 时确认仍按默认归档旧版', async () => {
    const { harness, seat, oldPath, src } = await setup()
    const growth = harness.ctx.cabinetGrowth!
    const ingested = await growth.ingestKnowledgeFile({
      sourceAbsPath: src,
      fileName: 'quarterly-report-v2.md',
      sourceKind: 'inbox',
      sourceRef: 'inbox/quarterly-report-v2.md',
      callerSeat: seat,
      scope: 'shared',
      classification: 'internal',
      confirm: false,
    })
    expect(ingested.ok).toBe(true)
    if (!ingested.ok) return
    const confirmed = await growth.resolveProposal(ingested.proposal.id, 'confirm', undefined, { confirmUntrusted: true })
    expect(confirmed.ok).toBe(true)
    expect(existsSync(oldPath)).toBe(false)
  })
})
