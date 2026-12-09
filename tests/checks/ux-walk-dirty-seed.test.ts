/**
 * Unit + negative-control tests for `probes/cdp/ux-walk-dirty-seed.ts`.
 *
 * Ensures the dirty-state seeder writes valid schema-compliant cabinet files under an isolated
 * scratch home and every DOM tripwire evaluator (BUG-152, BUG-170, BUG-175) fails red on known
 * regressions and passes green on healthy output.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DIRTY_SEED_IDS,
  evaluateDockPillOpacity,
  evaluateRawHtmlCommentLeak,
  evaluateReaderFidelity,
  parseCssAlpha,
  seedDirtyWalkCabinetHome,
} from '../../probes/cdp/ux-walk-dirty-seed.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'

describe('ux-walk-dirty-seed', () => {
  it('seeds schema-valid dirty cabinet artifacts under an isolated scratch home', () => {
    const tmpHome = mkTmpDir('vitest/test-ux-walk-dirty', 'home-')
    try {
      const seeded = seedDirtyWalkCabinetHome(tmpHome)
      expect(existsSync(seeded.userMdPath)).toBe(true)
      expect(existsSync(seeded.commitmentsPath)).toBe(true)
      expect(existsSync(seeded.conflictsPath)).toBe(true)
      expect(existsSync(seeded.proposalsPath)).toBe(true)
      expect(existsSync(seeded.mattersPath)).toBe(true)
      expect(existsSync(seeded.deliverablePath)).toBe(true)

      const commitments = readFileSync(seeded.commitmentsPath, 'utf8')
      expect(commitments).toContain(`- [ ] \`${DIRTY_SEED_IDS.overdueCommitId}\``)
      expect(commitments).toContain(`- [-] \`${DIRTY_SEED_IDS.cancelledCommitId}\``)
      expect(commitments).toContain(`- [x] \`${DIRTY_SEED_IDS.doneCommitId}\``)

      const conflicts = JSON.parse(readFileSync(seeded.conflictsPath, 'utf8')) as Array<{ readonly id: string; readonly untrusted: boolean }>
      expect(conflicts).toHaveLength(1)
      expect(conflicts[0]?.id).toBe(DIRTY_SEED_IDS.untrustedConflictId)
      expect(conflicts[0]?.untrusted).toBe(true)

      const proposals = JSON.parse(readFileSync(seeded.proposalsPath, 'utf8')) as Array<{ readonly id: string; readonly status: string }>
      expect(proposals).toHaveLength(1)
      expect(proposals[0]?.id).toBe(DIRTY_SEED_IDS.proposalId)
      expect(proposals[0]?.status).toBe('pending')

      const matters = JSON.parse(readFileSync(seeded.mattersPath, 'utf8')) as Array<{
        readonly status: string
        readonly pendingItems?: Array<{ readonly id: string }>
      }>
      expect(matters.map(m => m.status)).toEqual(['pending_confirm', 'delivered', 'archived'])
      expect(matters[0]?.pendingItems?.[0]?.id).toBe(DIRTY_SEED_IDS.pendingItemId)

      const readme = readFileSync(seeded.deliverablePath, 'utf8')
      expect(evaluateReaderFidelity(readme).ok).toBe(true)
    } finally {
      rmSync(tmpHome, { recursive: true, force: true })
    }
  })

  it('parses CSS alpha channels and flags translucent .dsha-dock-pill.warn/.err (BUG-175)', () => {
    expect(parseCssAlpha('rgb(255, 255, 255)')).toBe(1)
    expect(parseCssAlpha('rgba(245, 158, 11, 0.1)')).toBeCloseTo(0.1)
    expect(parseCssAlpha('rgb(20 20 25 / 100%)')).toBe(1)
    expect(parseCssAlpha('color(srgb 0.96 0.62 0.04 / 0.13)')).toBeCloseTo(0.13)
    expect(parseCssAlpha('transparent')).toBe(0)

    const green = evaluateDockPillOpacity([
      { testId: 'dsha-dock-matter', className: 'dsha-dock-pill warn', backgroundColor: 'rgb(255, 255, 255)' },
      { testId: 'dsha-dock-error', className: 'dsha-dock-pill err', backgroundColor: 'rgba(20, 20, 25, 1)' },
    ])
    expect(green.ok).toBe(true)
    expect(green.checked).toBe(2)

    // Negative control: BUG-175 translucent tint background MUST fail.
    const red = evaluateDockPillOpacity([
      { testId: 'dsha-dock-conflict', className: 'dsha-dock-pill warn', backgroundColor: 'rgba(245, 158, 11, 0.1)' },
    ])
    expect(red.ok).toBe(false)
    expect(red.translucent).toHaveLength(1)
    expect(red.translucent[0]?.testId).toBe('dsha-dock-conflict')
  })

  it('catches leaked raw HTML metadata comments (BUG-152) and corrupted MarkdownSafe tokens (BUG-170)', () => {
    expect(evaluateRawHtmlCommentLeak('周五前确认 Q4 预算上限 到期 2026-11-20').ok).toBe(true)
    const leak = evaluateRawHtmlCommentLeak('周五前确认 Q4 预算上限 <!-- session=abc | dedupe=123 -->')
    expect(leak.ok).toBe(false)
    expect(leak.samples.length).toBeGreaterThan(0)

    const goodReader = '护栏 0 < margin && margin > 0.15 抄送 <cfo@example.com> const one = 1 const online = true'
    expect(evaluateReaderFidelity(goodReader).ok).toBe(true)

    const eatenReader = '护栏 0  抄送  const = 1 const = true'
    const bad = evaluateReaderFidelity(eatenReader)
    expect(bad.ok).toBe(false)
    expect(bad.missing).toEqual([
      '0 < margin && margin > 0.15',
      '<cfo@example.com>',
      'const one = 1',
      'const online = true',
    ])
  })
})
