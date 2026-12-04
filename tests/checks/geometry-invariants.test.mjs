import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VIEWPORT_MATRIX,
  evaluateBadgeGeometry,
  evaluateHeaderTitleGeometry,
  evaluateNarrowRailGeometry,
  evaluateSiblingNoOverlap,
  evaluateViewportGeometry,
  parseViewportMatrix,
  parseViewportSize,
  rectsOverlap,
} from '../../probes/cdp/geometry-invariants.mjs'

/**
 * @param {number} left
 * @param {number} top
 * @param {number} width
 * @param {number} height
 */
function rect(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height }
}

describe('probes/cdp/geometry-invariants (deterministic bounding-rect checks)', () => {
  it('parses the default 4-viewport matrix and rejects malformed viewport specs', () => {
    expect(DEFAULT_VIEWPORT_MATRIX).toEqual(['1440x900', '1280x800', '1024x768', '1024x560'])
    expect(parseViewportMatrix(undefined).map(v => v.label)).toEqual(['1440x900', '1280x800', '1024x768', '1024x560'])
    expect(parseViewportMatrix('1280x800, 1024x560')).toEqual([
      { width: 1280, height: 800, label: '1280x800' },
      { width: 1024, height: 560, label: '1024x560' },
    ])
    expect(() => parseViewportSize('wide')).toThrow(/invalid viewport spec/)
    expect(() => parseViewportSize('100x100')).toThrow(/out of sane bounds/)
  })

  it('passes when all 4 invariants hold cleanly', () => {
    const res = evaluateViewportGeometry({
      viewport: { width: 1024, height: 560, label: '1024x560' },
      headerTitles: [{ label: 'Q4预算复盘', rect: rect(64, 12, 180, 22) }],
      headerControls: [
        { label: 'dsha-header-back-primary', rect: rect(260, 8, 96, 28) },
        { label: 'dsha-header-matter-tag', rect: rect(364, 10, 72, 24) },
        { label: 'dsha-header-archive-matter', rect: rect(444, 8, 84, 28) },
      ],
      badgePairs: [
        { label: 'dsha-nav-routines-badge', iconRect: rect(14, 480, 18, 18), badgeRect: rect(26, 474, 14, 14) },
      ],
      narrowRail: {
        railVisible: true,
        railItems: [
          { label: 'dsha-home-anchor', rect: rect(8, 56, 36, 36) },
          { label: 'dsha-rail-overflow', rect: rect(8, 320, 36, 28) },
        ],
        footerRect: rect(8, 410, 36, 128),
      },
    }, { requireNarrowRail: true })
    expect(res.ok).toBe(true)
    expect(res.violations).toEqual([])
  })

  it('NEGATIVE CONTROL (BUG-210): fails when header title is crushed to <= 24px width', () => {
    const titleCheck = evaluateHeaderTitleGeometry([
      { label: 'Q4预算复盘', rect: rect(64, 12, 8, 22) },
    ])
    expect(titleCheck.ok).toBe(false)
    expect(titleCheck.crushed).toHaveLength(1)
    expect(titleCheck.crushed[0]?.width).toBe(8)

    const full = evaluateViewportGeometry({
      viewport: { width: 1024, height: 768 },
      headerTitles: [{ label: 'Q4预算复盘', rect: rect(64, 12, 0, 22) }],
    })
    expect(full.ok).toBe(false)
    expect(full.violations.some(v => v.startsWith('header-title-crushed'))).toBe(true)
  })

  it('NEGATIVE CONTROL (BUG-210/230): fails when two header controls overlap by > 1px', () => {
    // Touching edges (0px overlap) or 1px hairline border is allowed
    expect(rectsOverlap(rect(100, 10, 80, 28), rect(180, 10, 80, 28))).toBe(false)
    expect(rectsOverlap(rect(100, 10, 80, 28), rect(179, 10, 80, 28))).toBe(false)
    // 12px collision must fail
    const res = evaluateSiblingNoOverlap([
      { label: 'dsha-header-matter-tag', rect: rect(360, 10, 90, 26) },
      { label: 'dsha-header-archive-matter', rect: rect(438, 10, 84, 26) },
    ])
    expect(res.ok).toBe(false)
    expect(res.collisions).toEqual([
      { a: 'dsha-header-matter-tag', b: 'dsha-header-archive-matter', overlapX: 12, overlapY: 26 },
    ])
  })

  it('NEGATIVE CONTROL (BUG-213): fails when .dsha-nav-badge covers its icon center point', () => {
    const bad = evaluateBadgeGeometry([
      { label: 'dsha-nav-memory-badge', iconRect: rect(20, 480, 16, 16), badgeRect: rect(22, 482, 14, 14) },
    ])
    expect(bad.ok).toBe(false)
    expect(bad.occluded).toHaveLength(1)
    expect(bad.occluded[0]?.iconCenter).toEqual({ x: 28, y: 488 })
  })

  it('NEGATIVE CONTROL (BUG-221): fails when collapsed rail overflow collides with .dsha-footer-utils.rail', () => {
    const bad = evaluateNarrowRailGeometry({
      railVisible: true,
      railItems: [
        { label: 'dsha-home-anchor', rect: rect(8, 56, 36, 36) },
        { label: 'dsha-rail-overflow', rect: rect(8, 396, 36, 32) },
      ],
      footerRect: rect(8, 412, 36, 132),
    })
    expect(bad.ok).toBe(false)
    expect(bad.collisions).toEqual([
      { label: 'dsha-rail-overflow', itemBottom: 428, footerTop: 412 },
    ])

    const missingRail = evaluateViewportGeometry({
      viewport: { width: 1024, height: 560 },
      narrowRail: { railVisible: false, railItems: [], footerRect: null },
    }, { requireNarrowRail: true })
    expect(missingRail.ok).toBe(false)
    expect(missingRail.violations).toContain('narrow-rail-expected-visible-but-not-active')
  })
})
