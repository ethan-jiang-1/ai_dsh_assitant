import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VIEWPORT_MATRIX,
  FOCUS_RING_SWEEP_SELECTORS,
  MOBILE_VIEWPORT_SPEC,
  PAGE_GEOMETRY_COLLECTOR_JS,
  evaluateBadgeGeometry,
  evaluateCrossPanelConsistency,
  evaluateDanglingAriaRefs,
  evaluateFocusRingClipping,
  evaluateFocusRingSweep,
  evaluateHeaderTitleGeometry,
  evaluateHorizontalOverflow,
  evaluateInteractiveVisibility,
  evaluateLocaleTextPurity,
  evaluateMobileInputCrushing,
  evaluateNarrowRailGeometry,
  evaluateSiblingNoOverlap,
  evaluateTableAndGridGeometry,
  evaluateViewportGeometry,
  evaluateWindowDragRegions,
  parseViewportMatrix,
  parseViewportSize,
  rectsOverlap,
  walkStepCoverageProblems,
} from '../../probes/cdp/geometry-invariants.ts'
import { withPageStyle } from '../../probes/cdp/explore-kit.ts'

function rect(left: number, top: number, width: number, height: number) {
  return { left, top, right: left + width, bottom: top + height, width, height }
}

describe('probes/cdp/geometry-invariants (deterministic bounding-rect checks)', () => {
  it('parses the default 5-viewport matrix (incl. 720x450 200%-zoom equiv) and rejects malformed specs', () => {
    expect(DEFAULT_VIEWPORT_MATRIX).toEqual(['1440x900', '1280x800', '1024x768', '1024x560', '720x450'])
    expect(parseViewportMatrix(undefined).map((v: { label: string }) => v.label)).toEqual(['1440x900', '1280x800', '1024x768', '1024x560', '720x450'])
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

  it('NEGATIVE CONTROL: a non-optional walk step with zero checks fails instead of printing ok', () => {
    expect(walkStepCoverageProblems([{ title: 'matter view', optional: false, checks: [] }])).toEqual([
      'step "matter view" has zero assertions — add a check or mark it optional',
    ])
    expect(walkStepCoverageProblems([{ title: 'matter view', optional: true, checks: [] }])).toEqual([])
    expect(walkStepCoverageProblems([{ title: 'matter view', optional: false, checks: [{ ok: true }] }])).toEqual([])
  })

  it('wiring: the walk runner enforces the zero-check invariant at closeStep and final report', () => {
    const walkSource = readFileSync(new URL('../../probes/cdp/webui-ux-walk.ts', import.meta.url), 'utf8')
    expect(walkSource).toContain('const coverage = walkStepCoverageProblems([step])')
    expect(walkSource).toContain("record(step, { name: 'step-has-assertions', ok: false, detail: coverage[0] })")
    expect(walkSource).toContain('for (const problem of walkStepCoverageProblems(steps)) failures.push(problem)')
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
    expect(full.violations.some((v: string) => v.startsWith('header-title-crushed'))).toBe(true)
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

  it('NEGATIVE CONTROLS (BUG-082/402/403/404/405/407/430/433/438): catches universal layout physics & text purity violations', () => {
    expect(evaluateHorizontalOverflow([{ label: 'dsha-page-content', scrollWidth: 960, clientWidth: 960 }]).ok).toBe(true)
    expect(evaluateHorizontalOverflow([{ label: 'dsha-page-content', scrollWidth: 1120, clientWidth: 960 }]).ok).toBe(false)

    expect(evaluateInteractiveVisibility([{ label: 'save', rect: rect(10, 10, 64, 28), hitOk: true }]).ok).toBe(true)
    expect(evaluateInteractiveVisibility([{ label: 'clipped-tab', rect: rect(10, 10, 8, 28), hitOk: true }]).ok).toBe(false)
    expect(evaluateInteractiveVisibility([{ label: 'occluded-undo', rect: rect(10, 10, 64, 28), hitOk: false, hitTag: 'toast-2' }]).ok).toBe(false)

    expect(evaluateTableAndGridGeometry({
      tableColumns: [{ label: 'Detail', width: 180 }],
      gridCards: [{ label: 'card-1', width: 280 }],
      iconButtons: [{ label: 'Clear search', width: 28, height: 28 }],
    }).ok).toBe(true)
    const badTable = evaluateTableAndGridGeometry({
      tableColumns: [{ label: 'Detail', width: 22 }],
      gridCards: [{ label: 'starter-1', width: 85 }],
      iconButtons: [{ label: 'Clear search', width: 260, height: 28 }],
    })
    expect(badTable.ok).toBe(false)
    expect(badTable.collapsedColumns).toHaveLength(1)
    expect(badTable.crushedCards).toHaveLength(1)
    expect(badTable.stretchedIcons).toHaveLength(1)

    expect(evaluateLocaleTextPurity('Last: 2026-12-04 09:30', { allowCjk: false }).ok).toBe(true)
    expect(evaluateLocaleTextPurity('Last: 2026-12-04T09:30:00.000Z', { allowCjk: true }).ok).toBe(false)
    expect(evaluateLocaleTextPurity('Last: 新建规则', { allowCjk: false }).hasCjk).toBe(true)

    // BUG-457: hero brand pushed above scrollport top at scrollTop=0 must fail viewport geometry
    const clippedHero = evaluateViewportGeometry({
      viewport: { width: 720, height: 450 },
      heroBrandTopClip: { brandTop: 23, scrollerTop: 40, clippedAtTop: true },
    })
    expect(clippedHero.ok).toBe(false)
    expect(clippedHero.violations.some((v: string) => v.startsWith('hero-brand-clipped-at-top'))).toBe(true)
    expect(evaluateViewportGeometry({
      viewport: { width: 720, height: 450 },
      heroBrandTopClip: { brandTop: 52, scrollerTop: 40, clippedAtTop: false },
    }).ok).toBe(true)

    // Invariant 9 (DSH focus-rings ringCutBy): clipped focus ring must fail viewport geometry
    expect(evaluateFocusRingClipping(null).ok).toBe(true)
    expect(evaluateFocusRingClipping({ label: 'btn-save', clippedBy: [] }).ok).toBe(true)
    const clippedFocus = evaluateViewportGeometry({
      viewport: { width: 1280, height: 800 },
      focusRingClip: { label: 'dsha-card-action', clippedBy: ['dsha-card-shell'] },
    })
    expect(clippedFocus.ok).toBe(false)
    expect(clippedFocus.violations.some((v: string) => v.startsWith('focus-ring-clipped'))).toBe(true)

    // BUG-471: active multi-target focus ring sweep catches clipped board items & reader tabs
    expect(FOCUS_RING_SWEEP_SELECTORS).toContain('[data-dsha-board-item]')

    // Wave 4 ratchet: dangling aria-controls / aria-labelledby references fail page audit (F-05/F-22/F-23)
    expect(evaluateDanglingAriaRefs([]).ok).toBe(true)
    const badAria = evaluateDanglingAriaRefs([{ attr: 'aria-controls', refId: 'missing-id', target: 'dsha-board-toggle-matters' }])
    expect(badAria.ok).toBe(false)
    expect(badAria.dangling).toHaveLength(1)
    expect(FOCUS_RING_SWEEP_SELECTORS).toContain('[data-dsha-reader-tab]')
    expect(evaluateFocusRingSweep([
      { selector: '.dsha-board-item', label: 'dsha-board-item-1', clippedBy: [] },
      { selector: '.dsha-reader-tab', label: 'dsha-reader-tab-summary', clippedBy: [] },
    ]).ok).toBe(true)
    const badSweep = evaluateFocusRingSweep([
      { selector: '.dsha-board-item', label: 'dsha-board-item-1', clippedBy: ['dsha-board-scroll'] },
      { selector: '.dsha-reader-tab', label: 'dsha-reader-tab-summary', clippedBy: ['dsha-reader-tabs'] },
    ])
    expect(badSweep.ok).toBe(false)
    expect(badSweep.clipped).toHaveLength(2)

    // BUG-476: mobile (< 560px) input crushing guard catches 64px/128px crushed quick-remember bar
    expect(parseViewportSize(MOBILE_VIEWPORT_SPEC)).toEqual({ width: 390, height: 844, label: '390x844' })
    expect(evaluateMobileInputCrushing([{ label: 'dsha-memhub-quick-input', width: 96 }], { viewportWidth: 1280 }).active).toBe(false)
    expect(evaluateMobileInputCrushing([{ label: 'dsha-memhub-quick-input', width: 292 }], { viewportWidth: 390 }).ok).toBe(true)
    const crushedMobile = evaluateViewportGeometry({
      viewport: { width: 390, height: 844, label: '390x844' },
      mobileInputs: [
        { label: 'dsha-memhub-quick-input', width: 128 },
        { label: 'dsha-memhub-kb-input', width: 158 },
        { label: 'dsha-routine-title', width: 175 },
      ],
    })
    expect(crushedMobile.ok).toBe(false)
    expect(crushedMobile.checks.mobileInputCrushing.crushed).toHaveLength(3)
    expect(crushedMobile.violations.some((v: string) => v.startsWith('mobile-input-crushed'))).toBe(true)

    // BUG-483 & BUG-488: collector covers KB/routine mobile inputs and ignores children inside closed <details>
    expect(PAGE_GEOMETRY_COLLECTOR_JS).toContain('[data-dsha-kb-search] input')
    expect(PAGE_GEOMETRY_COLLECTOR_JS).toContain('[data-testid="dsha-routine-title"]')
    expect(PAGE_GEOMETRY_COLLECTOR_JS).toContain('details:not([open])')
    expect(PAGE_GEOMETRY_COLLECTOR_JS).toContain('-webkit-app-region')
    expect(PAGE_GEOMETRY_COLLECTOR_JS).toContain('data-conversation-scroll')
    expect(PAGE_GEOMETRY_COLLECTOR_JS).toContain('data-composer-seat')
  })

  it('NEGATIVE CONTROLS: catches -webkit-app-region drag occlusion, cross-panel count drift, and restores withPageStyle', async () => {
    expect(evaluateWindowDragRegions([
      { label: 'dsha-header-back-primary', ownRegion: 'no-drag', hitsDrag: 0 },
    ]).ok).toBe(true)

    const badDrag = evaluateViewportGeometry({
      viewport: { width: 1280, height: 800 },
      dragRegions: [
        { label: 'dsha-header-back-primary', ownRegion: 'drag', hitsDrag: 5 },
      ],
    })
    expect(badDrag.ok).toBe(false)
    expect(badDrag.violations.some((v: string) => v.startsWith('window-drag-swallows-control'))).toBe(true)

    expect(evaluateCrossPanelConsistency({
      activeMatters: 2,
      boardMatterCount: 2,
      pendingProposals: 1,
      openConflicts: 1,
      pendingGrowthProposals: 0,
      memoryBadgeCount: 2,
      deadEndErrors: [],
    }).ok).toBe(true)

    const badPanel = evaluateCrossPanelConsistency({
      activeMatters: 2,
      boardMatterCount: 1,
      pendingProposals: 1,
      openConflicts: 1,
      pendingGrowthProposals: 1,
      memoryBadgeCount: 1,
      deadEndErrors: ['500 Internal Error'],
    })
    expect(badPanel.ok).toBe(false)
    expect(badPanel.problems).toHaveLength(3)

    // Prove-it-Red withPageStyle negative control: injected style breaks measurement, finally strips it
    const activeStyles = new Map<string, string>()
    const fakeBrowser = {
      evaluate: async (expr: string) => {
        if (expr.includes('document.head.appendChild(style)')) {
          activeStyles.set('neg-control-drag', '* { -webkit-app-region: drag !important; }')
          return true
        }
        if (expr.includes('?.remove()')) {
          activeStyles.delete('neg-control-drag')
          return true
        }
        return activeStyles.has('neg-control-drag') ? 'drag' : 'no-drag'
      },
    }
    expect(await fakeBrowser.evaluate('probe')).toBe('no-drag')
    await expect(withPageStyle(fakeBrowser, 'neg-control-drag', '* { -webkit-app-region: drag !important; }', async () => {
      const mutated = await fakeBrowser.evaluate('probe')
      expect(mutated).toBe('drag')
      throw new Error('forced negative control failure')
    })).rejects.toThrow('forced negative control failure')
    expect(activeStyles.has('neg-control-drag')).toBe(false)
    expect(await fakeBrowser.evaluate('probe')).toBe('no-drag')
  })
})
