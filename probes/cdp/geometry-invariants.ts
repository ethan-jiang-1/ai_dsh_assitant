/**
 * Deterministic `getBoundingClientRect()` & `elementFromPoint()` geometric invariant evaluators for
 * real Chrome CDP walks.
 *
 * Pure TypeScript (zero external deps, zero VLM/screenshot heuristics):
 *   1. Header title width > 24px (`BUG-210`: crushed title in narrow / split headers)
 *   2. Zero pairwise overlap among visible sibling controls in header / action bars (`BUG-210`/`BUG-230`)
 *   3. `.dsha-nav-badge` does not occlude its parent icon's center point (`BUG-213`)
 *   4. Collapsed narrow-rail items (including `+N` overflow) have zero vertical collision with
 *      `.dsha-footer-utils.rail` (`BUG-221` / `BUG-431`)
 *   5. Universal layout physics across every Cabinet surface:
 *      - Zero unintended horizontal overflow (`scrollWidth <= clientWidth + 2`)
 *      - Interactive controls non-crushed (`>= 12px`) and center-point hit-testable (`BUG-403`/`404`/`433`)
 *      - Table column min-width (`>= 44px`, `BUG-082`/`438`), grid card min-width (`>= 120px`, `BUG-405`),
 *        and icon-only button aspect sanity (`BUG-402`)
 *      - Locale text purity (zero raw ISO UTC timestamps `BUG-430`; zero CJK when `allowCjk === false`, `BUG-407`)
 *
 * @module probes/cdp/geometry-invariants
 */

export interface GeometryRect {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly width: number
  readonly height: number
}

export interface LabeledRect {
  readonly label: string
  readonly rect: GeometryRect
}

export interface BadgeIconPair {
  readonly label: string
  readonly badgeRect: GeometryRect
  readonly iconRect: GeometryRect
}

export interface OverflowMetric {
  readonly label: string
  readonly scrollWidth: number
  readonly clientWidth: number
}

export interface InteractiveControlMetric {
  readonly label: string
  readonly rect: GeometryRect
  readonly hitOk: boolean
  readonly hitTag?: string
}

export interface WidthMetric {
  readonly label: string
  readonly width: number
}

export interface BoxMetric {
  readonly label: string
  readonly width: number
  readonly height: number
}

export interface DragRegionMetric {
  readonly label: string
  readonly ownRegion: string
  readonly hitsDrag: number
}

export interface NarrowRailSnapshot {
  readonly railVisible: boolean
  readonly railItems: readonly LabeledRect[]
  readonly footerRect: GeometryRect | null
}

export interface FocusRingClipSnapshot {
  readonly selector?: string
  readonly label: string
  readonly clippedBy: readonly string[]
}

export interface PageGeometrySnapshot {
  readonly viewport: { readonly width: number; readonly height: number; readonly label?: string }
  readonly headerTitles?: readonly LabeledRect[]
  readonly headerControls?: readonly LabeledRect[]
  readonly badgePairs?: readonly BadgeIconPair[]
  readonly narrowRail?: NarrowRailSnapshot
  readonly overflowContainers?: readonly OverflowMetric[]
  readonly interactiveControls?: readonly InteractiveControlMetric[]
  readonly tableColumns?: readonly WidthMetric[]
  readonly gridCards?: readonly WidthMetric[]
  readonly iconButtons?: readonly BoxMetric[]
  readonly heroBrandTopClip?: { readonly brandTop: number; readonly scrollerTop: number; readonly clippedAtTop: boolean } | null
  readonly focusRingClip?: FocusRingClipSnapshot | null
  readonly mobileInputs?: readonly WidthMetric[]
  readonly dragRegions?: readonly DragRegionMetric[]
}

export interface ViewportGeometryReport {
  readonly ok: boolean
  readonly viewport: string
  readonly checks: {
    readonly headerTitle: ReturnType<typeof evaluateHeaderTitleGeometry>
    readonly headerOverlap: ReturnType<typeof evaluateSiblingNoOverlap>
    readonly badgeOcclusion: ReturnType<typeof evaluateBadgeGeometry>
    readonly narrowRail: ReturnType<typeof evaluateNarrowRailGeometry>
    readonly horizontalOverflow: ReturnType<typeof evaluateHorizontalOverflow>
    readonly interactiveVisibility: ReturnType<typeof evaluateInteractiveVisibility>
    readonly tableAndGrid: ReturnType<typeof evaluateTableAndGridGeometry>
    readonly focusRingClipping: ReturnType<typeof evaluateFocusRingClipping>
    readonly mobileInputCrushing: ReturnType<typeof evaluateMobileInputCrushing>
    readonly dragRegions: ReturnType<typeof evaluateWindowDragRegions>
  }
  readonly violations: string[]
}

/** Standard 5-viewport matrix covering wide desktop, laptop, split reader, short narrow rail, and 200%-zoom equivalent (`720x450`). */
export const DEFAULT_VIEWPORT_MATRIX = Object.freeze([
  '1440x900',
  '1280x800',
  '1024x768',
  '1024x560',
  '720x450',
])

/** Mobile drawer viewport used to catch DSH 0.2.2 `< 768px` input crushing and horizontal overflow (`BUG-476`). */
export const MOBILE_VIEWPORT_SPEC = '390x844'

/** Interactive Cabinet targets swept by active keyboard focus checks (`BUG-471`). */
export const FOCUS_RING_SWEEP_SELECTORS = Object.freeze([
  '[data-dsha-board-item]',
  '[data-dsha-board-srch-btn]',
  '[data-dsha-reader-tab]',
  '[data-dsha-quick-bar] input',
  '[data-dsha-footer-btn]',
])

const RAW_ISO_UTC_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/gu
const CJK_CHAR_RE = /[\u4e00-\u9fff]/u

/**
 * Parse a `WxH` viewport string (e.g. `1024x768`) into positive integer dimensions.
 */
export function parseViewportSize(spec: string): { readonly width: number; readonly height: number; readonly label: string } {
  const m = /^(\d+)x(\d+)$/u.exec(spec.trim())
  if (m === null) throw new Error(`invalid viewport spec "${spec}" (expected WxH, e.g. 1280x800)`)
  const width = Number(m[1])
  const height = Number(m[2])
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 320) {
    throw new Error(`viewport out of sane bounds: ${width}x${height}`)
  }
  return { width, height, label: `${width}x${height}` }
}

/**
 * Parse a comma-separated `--viewports` flag value or fall back to {@link DEFAULT_VIEWPORT_MATRIX}.
 */
export function parseViewportMatrix(raw?: string): { readonly width: number; readonly height: number; readonly label: string }[] {
  const specs = typeof raw === 'string' && raw.trim() !== ''
    ? raw.split(',').map(s => s.trim()).filter(Boolean)
    : [...DEFAULT_VIEWPORT_MATRIX]
  return specs.map(parseViewportSize)
}

/**
 * Return true iff two rectangles overlap by more than `tolerancePx` on BOTH X and Y axes.
 */
export function rectsOverlap(a: GeometryRect, b: GeometryRect, tolerancePx = 1): boolean {
  const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return overlapX > tolerancePx && overlapY > tolerancePx
}

/**
 * Return true iff point `(x, y)` lies inside `rect` (inclusive).
 */
export function pointInsideRect(x: number, y: number, rect: GeometryRect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * Invariant 1 (`BUG-210`): Every visible header title retains readable horizontal space (`width > minWidthPx`).
 */
export function evaluateHeaderTitleGeometry(titles: readonly LabeledRect[], minWidthPx = 24): {
  readonly ok: boolean
  readonly checked: number
  readonly crushed: { readonly label: string; readonly width: number; readonly height: number }[]
} {
  const crushed: { readonly label: string; readonly width: number; readonly height: number }[] = []
  for (const item of titles) {
    if (item.rect.width <= minWidthPx || item.rect.height < 10) {
      crushed.push({
        label: item.label,
        width: Math.round(item.rect.width),
        height: Math.round(item.rect.height),
      })
    }
  }
  return { ok: crushed.length === 0, checked: titles.length, crushed }
}

/**
 * Invariant 2 (`BUG-210` / `BUG-230`): Visible sibling controls in header / action bar have zero intersection.
 */
export function evaluateSiblingNoOverlap(controls: readonly LabeledRect[], tolerancePx = 1): {
  readonly ok: boolean
  readonly checked: number
  readonly collisions: { readonly a: string; readonly b: string; readonly overlapX: number; readonly overlapY: number }[]
} {
  const collisions: { readonly a: string; readonly b: string; readonly overlapX: number; readonly overlapY: number }[] = []
  for (let i = 0; i < controls.length; i += 1) {
    for (let j = i + 1; j < controls.length; j += 1) {
      const a = controls[i]
      const b = controls[j]
      if (a === undefined || b === undefined) continue
      if (rectsOverlap(a.rect, b.rect, tolerancePx)) {
        collisions.push({
          a: a.label,
          b: b.label,
          overlapX: Math.round(Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left)),
          overlapY: Math.round(Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top)),
        })
      }
    }
  }
  return { ok: collisions.length === 0, checked: controls.length, collisions }
}

/**
 * Invariant 3 (`BUG-213`): Corner status badges must not occlude their parent icon's center point.
 */
interface OccludedBadgeEntry {
  readonly label: string
  readonly iconCenter: { readonly x: number; readonly y: number }
  readonly badgeRect: GeometryRect
}

export function evaluateBadgeGeometry(pairs: readonly BadgeIconPair[]): {
  readonly ok: boolean
  readonly checked: number
  readonly occluded: OccludedBadgeEntry[]
} {
  const occluded: OccludedBadgeEntry[] = []
  for (const pair of pairs) {
    const cx = pair.iconRect.left + pair.iconRect.width / 2
    const cy = pair.iconRect.top + pair.iconRect.height / 2
    if (pointInsideRect(cx, cy, pair.badgeRect)) {
      occluded.push({
        label: pair.label,
        iconCenter: { x: Math.round(cx), y: Math.round(cy) },
        badgeRect: pair.badgeRect,
      })
    }
  }
  return { ok: occluded.length === 0, checked: pairs.length, occluded }
}

/**
 * Invariant 4 (`BUG-221` / `BUG-431`): Collapsed narrow-rail items (including `+N` overflow) must not collide
 * vertically with the bottom `.dsha-footer-utils.rail` cluster.
 */
export function evaluateNarrowRailGeometry(rail: NarrowRailSnapshot | undefined, tolerancePx = 1): {
  readonly ok: boolean
  readonly active: boolean
  readonly checked: number
  readonly collisions: { readonly label: string; readonly itemBottom: number; readonly footerTop: number }[]
} {
  if (rail === undefined || !rail.railVisible || rail.footerRect === null) {
    return { ok: true, active: false, checked: 0, collisions: [] }
  }
  const collisions: { readonly label: string; readonly itemBottom: number; readonly footerTop: number }[] = []
  for (const item of rail.railItems) {
    if (rectsOverlap(item.rect, rail.footerRect, tolerancePx) || item.rect.bottom > rail.footerRect.top + tolerancePx) {
      collisions.push({
        label: item.label,
        itemBottom: Math.round(item.rect.bottom),
        footerTop: Math.round(rail.footerRect.top),
      })
    }
  }
  return { ok: collisions.length === 0, active: true, checked: rail.railItems.length, collisions }
}

/**
 * Invariant 5: Non-scrolling Cabinet layout containers must not overflow horizontally.
 */
export function evaluateHorizontalOverflow(containers: readonly OverflowMetric[], tolerancePx = 2): {
  readonly ok: boolean
  readonly checked: number
  readonly overflows: { readonly label: string; readonly scrollWidth: number; readonly clientWidth: number }[]
} {
  const overflows: { readonly label: string; readonly scrollWidth: number; readonly clientWidth: number }[] = []
  for (const c of containers) {
    if (c.clientWidth > 0 && c.scrollWidth > c.clientWidth + tolerancePx) {
      overflows.push({
        label: c.label,
        scrollWidth: Math.round(c.scrollWidth),
        clientWidth: Math.round(c.clientWidth),
      })
    }
  }
  return { ok: overflows.length === 0, checked: containers.length, overflows }
}

/**
 * Invariant 6 (`BUG-403`/`BUG-404`/`BUG-433`): Visible interactive controls must retain hit-testable size
 * (`>= minSizePx`) and pass `elementFromPoint` center hit-testing without being occluded or clipped.
 */
interface BlockedControlEntry {
  readonly label: string
  readonly width: number
  readonly height: number
  readonly hitOk: boolean
  readonly hitTag?: string
}

export function evaluateInteractiveVisibility(controls: readonly InteractiveControlMetric[], minSizePx = 12): {
  readonly ok: boolean
  readonly checked: number
  readonly blocked: BlockedControlEntry[]
} {
  const blocked: BlockedControlEntry[] = []
  for (const ctrl of controls) {
    if (ctrl.rect.width < minSizePx || ctrl.rect.height < minSizePx || ! ctrl.hitOk) {
      blocked.push({
        label: ctrl.label,
        width: Math.round(ctrl.rect.width),
        height: Math.round(ctrl.rect.height),
        hitOk: ctrl.hitOk,
        ...(ctrl.hitTag !== undefined ? { hitTag: ctrl.hitTag } : {}),
      })
    }
  }
  return { ok: blocked.length === 0, checked: controls.length, blocked }
}

/**
 * Invariant 7 (`BUG-082`/`BUG-402`/`BUG-405`/`BUG-438`): Audit table columns must not collapse (`< 44px`),
 * grid cards must not crush (`< 120px`), and icon-only buttons must not stretch across rows.
 */
export function evaluateTableAndGridGeometry({
  tableColumns = [],
  gridCards = [],
  iconButtons = [],
}: {
  readonly tableColumns?: readonly WidthMetric[]
  readonly gridCards?: readonly WidthMetric[]
  readonly iconButtons?: readonly BoxMetric[]
}): {
  readonly ok: boolean
  readonly collapsedColumns: { readonly label: string; readonly width: number }[]
  readonly crushedCards: { readonly label: string; readonly width: number }[]
  readonly stretchedIcons: { readonly label: string; readonly width: number; readonly height: number }[]
} {
  const collapsedColumns: { readonly label: string; readonly width: number }[] = []
  for (const col of tableColumns) {
    if (col.width < 44) collapsedColumns.push({ label: col.label, width: Math.round(col.width) })
  }
  const crushedCards: { readonly label: string; readonly width: number }[] = []
  for (const card of gridCards) {
    if (card.width < 120) crushedCards.push({ label: card.label, width: Math.round(card.width) })
  }
  const stretchedIcons: { readonly label: string; readonly width: number; readonly height: number }[] = []
  for (const btn of iconButtons) {
    if (btn.width > 120 && btn.width / Math.max(1, btn.height) > 4) {
      stretchedIcons.push({ label: btn.label, width: Math.round(btn.width), height: Math.round(btn.height) })
    }
  }
  return {
    ok: collapsedColumns.length === 0 && crushedCards.length === 0 && stretchedIcons.length === 0,
    collapsedColumns,
    crushedCards,
    stretchedIcons,
  }
}

/**
 * Invariant 8 (`BUG-407`/`BUG-430`): Visible DOM text must never display raw ISO-8601 UTC instants,
 * and under English locale (`allowCjk = false`) must contain zero CJK characters.
 */
export function evaluateLocaleTextPurity(
  text: string,
  { allowCjk = true }: { readonly allowCjk?: boolean } = {},
): {
  readonly ok: boolean
  readonly rawUtcSamples: string[]
  readonly hasCjk: boolean
} {
  const str = text
  const rawUtcSamples = [...str.matchAll(RAW_ISO_UTC_RE)].slice(0, 4).map(m => m[0])
  const hasCjk = !allowCjk && CJK_CHAR_RE.test(str)
  return {
    ok: rawUtcSamples.length === 0 && !hasCjk,
    rawUtcSamples,
    hasCjk,
  }
}

/**
 * Invariant 9 (DSH `focus-rings.e2e.ts` `ringCutBy`): an active keyboard focus ring (`:focus-visible`
 * outline box = element rect expanded by `outlineWidth + outlineOffset`) must not be clipped by an
 * `overflow: hidden|clip|auto|scroll` ancestor.
 */
export function evaluateFocusRingClipping(focusRingClip: FocusRingClipSnapshot | null | undefined): {
  readonly ok: boolean
  readonly active: boolean
  readonly label?: string
  readonly clippedBy: readonly string[]
} {
  if (focusRingClip === undefined || focusRingClip === null) {
    return { ok: true, active: false, clippedBy: [] }
  }
  const clippedBy = Array.isArray(focusRingClip.clippedBy) ? focusRingClip.clippedBy : []
  return {
    ok: clippedBy.length === 0,
    active: true,
    label: focusRingClip.label,
    clippedBy,
  }
}

/**
 * Evaluate an active multi-target keyboard focus-ring sweep (`BUG-471`).
 */
export function evaluateFocusRingSweep(entries: readonly FocusRingClipSnapshot[] | undefined): {
  readonly ok: boolean
  readonly checked: number
  readonly clipped: FocusRingClipSnapshot[]
} {
  const list = entries ?? []
  const clipped: FocusRingClipSnapshot[] = []
  for (const item of list) {
    const res = evaluateFocusRingClipping(item)
    if (!res.ok) {
      clipped.push({
        ...(item.selector ? { selector: item.selector } : {}),
        label: item.label,
        clippedBy: res.clippedBy,
      })
    }
  }
  return { ok: clipped.length === 0, checked: list.length, clipped }
}

/**
 * Invariant 10 (`BUG-476`): on narrow/mobile viewports (`width < 560px`), visible text/search inputs
 * inside Cabinet panels must retain usable typing width (`>= minWidthPx`, default `180px`).
 */
export function evaluateMobileInputCrushing(
  inputs: readonly WidthMetric[] | undefined,
  { viewportWidth, minWidthPx = 180 }: { readonly viewportWidth: number; readonly minWidthPx?: number },
): {
  readonly ok: boolean
  readonly active: boolean
  readonly checked: number
  readonly crushed: { readonly label: string; readonly width: number }[]
} {
  if (!Number.isFinite(viewportWidth) || viewportWidth >= 560) {
    return { ok: true, active: false, checked: 0, crushed: [] }
  }
  const list = inputs ?? []
  const crushed: { readonly label: string; readonly width: number }[] = []
  for (const item of list) {
    if (item.width < minWidthPx) {
      crushed.push({ label: item.label, width: Math.round(item.width) })
    }
  }
  return { ok: crushed.length === 0, active: true, checked: list.length, crushed }
}

/**
 * Invariant 11 (DSH `collectWindowSurface`): interactive Cabinet & header controls must never
 * carry `-webkit-app-region: drag` themselves or let hit points fall into an unshielded drag region.
 */
export function evaluateWindowDragRegions(entries: readonly DragRegionMetric[] | undefined): {
  readonly ok: boolean
  readonly checked: number
  readonly blocked: DragRegionMetric[]
} {
  const list = entries ?? []
  const blocked: DragRegionMetric[] = []
  for (const item of list) {
    if (item.ownRegion === 'drag' || item.hitsDrag > 0) {
      blocked.push({
        label: item.label,
        ownRegion: item.ownRegion,
        hitsDrag: item.hitsDrag,
      })
    }
  }
  return { ok: blocked.length === 0, checked: list.length, blocked }
}

/**
 * Cross-panel consistency evaluator: `/api/cabinet.state` pending proposal/conflict/growth and
 * active matter counts must agree with rendered badge/board counts when those surfaces are present.
 */
export function evaluateCrossPanelConsistency({
  activeMatters,
  boardMatterCount,
  pendingProposals,
  openConflicts,
  pendingGrowthProposals = 0,
  memoryBadgeCount = null,
  deadEndErrors = [],
}: {
  readonly activeMatters: number
  readonly boardMatterCount: number
  readonly pendingProposals: number
  readonly openConflicts: number
  readonly pendingGrowthProposals?: number
  readonly memoryBadgeCount?: number | null
  readonly deadEndErrors?: readonly string[]
}): {
  readonly ok: boolean
  readonly problems: string[]
  readonly summary: {
    readonly activeMatters: number
    readonly boardMatterCount: number
    readonly expectedPending: number
    readonly memoryBadgeCount: number | null
  }
} {
  const problems: string[] = []
  if (boardMatterCount !== activeMatters) {
    problems.push(`board active matter count=${boardMatterCount} disagrees with /api/cabinet.state activeMatters=${activeMatters}`)
  }
  const expectedPending = pendingProposals + openConflicts + pendingGrowthProposals
  if (memoryBadgeCount !== null && memoryBadgeCount !== expectedPending) {
    problems.push(
      `memory nav badge count=${memoryBadgeCount} disagrees with pendingProposals(${pendingProposals})+pendingConflicts(${openConflicts})+pendingGrowth(${pendingGrowthProposals})=${expectedPending}`,
    )
  }
  if (deadEndErrors.length > 0) {
    problems.push(`unexpected error/dead-end banner(s): ${deadEndErrors.join(' | ')}`)
  }
  return {
    ok: problems.length === 0,
    problems,
    summary: { activeMatters, boardMatterCount, expectedPending, memoryBadgeCount },
  }
}

/**
 * Evaluate all deterministic geometric invariants against a single page snapshot.
 */
export function evaluateViewportGeometry(
  snapshot: PageGeometrySnapshot,
  options: { readonly requireNarrowRail?: boolean } = {},
): ViewportGeometryReport {
  const headerTitle = evaluateHeaderTitleGeometry(snapshot.headerTitles ?? [])
  const headerOverlap = evaluateSiblingNoOverlap(snapshot.headerControls ?? [])
  const badgeOcclusion = evaluateBadgeGeometry(snapshot.badgePairs ?? [])
  const narrowRail = evaluateNarrowRailGeometry(snapshot.narrowRail)
  const horizontalOverflow = evaluateHorizontalOverflow(snapshot.overflowContainers ?? [])
  const interactiveVisibility = evaluateInteractiveVisibility(snapshot.interactiveControls ?? [])
  const tableAndGrid = evaluateTableAndGridGeometry({
    tableColumns: snapshot.tableColumns ?? [],
    gridCards: snapshot.gridCards ?? [],
    iconButtons: snapshot.iconButtons ?? [],
  })
  const focusRingClipping = evaluateFocusRingClipping(snapshot.focusRingClip)
  const mobileInputCrushing = evaluateMobileInputCrushing(snapshot.mobileInputs, {
    viewportWidth: snapshot.viewport.width,
  })
  const dragRegions = evaluateWindowDragRegions(snapshot.dragRegions)

  const violations: string[] = []
  if (!headerTitle.ok) {
    violations.push(`header-title-crushed: ${JSON.stringify(headerTitle.crushed)}`)
  }
  if (!headerOverlap.ok) {
    violations.push(`header-controls-overlap: ${JSON.stringify(headerOverlap.collisions)}`)
  }
  if (!badgeOcclusion.ok) {
    violations.push(`badge-occludes-icon-center: ${JSON.stringify(badgeOcclusion.occluded)}`)
  }
  if (!narrowRail.ok) {
    violations.push(`narrow-rail-footer-collision: ${JSON.stringify(narrowRail.collisions)}`)
  }
  if (options.requireNarrowRail === true && !narrowRail.active) {
    violations.push('narrow-rail-expected-visible-but-not-active')
  }
  if (!horizontalOverflow.ok) {
    violations.push(`horizontal-overflow: ${JSON.stringify(horizontalOverflow.overflows)}`)
  }
  if (!interactiveVisibility.ok) {
    violations.push(`interactive-clipped-or-occluded: ${JSON.stringify(interactiveVisibility.blocked.slice(0, 5))}`)
  }
  if (!tableAndGrid.ok) {
    violations.push(`table-or-grid-collapse: ${JSON.stringify(tableAndGrid)}`)
  }
  const heroBrandTopClip = snapshot.heroBrandTopClip
  if (heroBrandTopClip !== undefined && heroBrandTopClip !== null &&  heroBrandTopClip.clippedAtTop) {
    violations.push(`hero-brand-clipped-at-top: ${JSON.stringify(heroBrandTopClip)}`)
  }
  if (!focusRingClipping.ok) {
    violations.push(`focus-ring-clipped: ${JSON.stringify({ label: focusRingClipping.label, clippedBy: focusRingClipping.clippedBy })}`)
  }
  if (!mobileInputCrushing.ok) {
    violations.push(`mobile-input-crushed: ${JSON.stringify(mobileInputCrushing.crushed)}`)
  }
  if (!dragRegions.ok) {
    violations.push(`window-drag-swallows-control: ${JSON.stringify(dragRegions.blocked.slice(0, 5))}`)
  }

  return {
    ok: violations.length === 0,
    viewport: snapshot.viewport.label ?? `${snapshot.viewport.width}x${snapshot.viewport.height}`,
    checks: {
      headerTitle,
      headerOverlap,
      badgeOcclusion,
      narrowRail,
      horizontalOverflow,
      interactiveVisibility,
      tableAndGrid,
      focusRingClipping,
      mobileInputCrushing,
      dragRegions,
    },
    violations,
  }
}

/**
 * Self-contained browser-side collector expression that extracts `PageGeometrySnapshot`
 * using pure `getBoundingClientRect()` & `elementFromPoint()` (zero layout mutations).
 */
export const PAGE_GEOMETRY_COLLECTOR_JS = `(() => {
  const toRect = el => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
  }
  const isVisible = el => {
    if (!(el instanceof Element)) return false
    const closedDetails = el.closest('details:not([open])')
    if (closedDetails !== null && el.closest('summary')?.parentElement !== closedDetails) return false
    const s = getComputedStyle(el)
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const labelOf = el => {
    const tid = el.getAttribute('data-testid')
    if (tid) return tid
    const aria = (el.getAttribute('aria-label') || '').trim()
    if (aria) return aria.slice(0, 40)
    const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim()
    if (txt) return txt.slice(0, 40)
    return String(el.tagName || 'el').toLowerCase()
  }

  // 1. Header titles: visible session breadcrumb current titles inside the conversation header
  const headerTitles = [...document.querySelectorAll('[class*="crumbCurrent"]')]
    .filter(el => {
      const s = getComputedStyle(el)
      if (s.display === 'none' || s.visibility === 'hidden') return false
      const r = el.getBoundingClientRect()
      const parentRect = el.parentElement ? el.parentElement.getBoundingClientRect() : null
      return parentRect !== null && parentRect.width > 0 && parentRect.height > 0 && r.top >= -4 && r.top < 120
    })
    .map(el => ({ label: labelOf(el), rect: toRect(el) }))

  // 2. Visible interactive controls inside the conversation session header row (top < 84px)
  const headerRoot = document.querySelector('[data-conversation-header-corner]')?.parentElement
    ?? document.querySelector('[data-dsha-header-utils]')?.closest('header, [class*="header"]')
    ?? null
  const rawHeaderControls = headerRoot
    ? [...headerRoot.querySelectorAll('button, a, [role="button"], [data-dsha-header-matter-tag], [data-dsha-util-pill]')].filter(isVisible)
    : []
  const headerControls = rawHeaderControls
    .filter(el => !rawHeaderControls.some(other => other !== el && other.contains(el)))
    .filter(el => {
      const r = el.getBoundingClientRect()
      return r.top >= -4 && r.top < 100
    })
    .map(el => ({ label: labelOf(el), rect: toRect(el) }))

  // 3. Nav badges & their parent icon SVGs
  const badgePairs = []
  for (const badge of document.querySelectorAll('[data-dsha-nav-badge]')) {
    if (!isVisible(badge)) continue
    const wrap = badge.closest('[data-dsha-nav-icon-wrap], button')
    const svg = wrap ? wrap.querySelector('svg') : null
    if (svg !== null && isVisible(svg)) {
      badgePairs.push({
        label: labelOf(badge),
        badgeRect: toRect(badge),
        iconRect: toRect(svg),
      })
    }
  }

  // 4. Collapsed narrow rail vs bottom footer utility buttons
  const railRoot = document.querySelector('[data-testid="dsha-action-board-rail"]')
  const railFooter = document.querySelector('[data-dsha-footer-rail]')
  const railVisible = railRoot !== null && isVisible(railRoot)
  const railItems = railVisible
    ? [...railRoot.querySelectorAll('button, [data-dsha-rail-btn], [data-testid="dsha-rail-overflow"]')].filter(isVisible).map(el => ({ label: labelOf(el), rect: toRect(el) }))
    : []
  const footerRect = railFooter !== null && isVisible(railFooter) ? toRect(railFooter) : null

  // 5. Non-scrolling Cabinet layout containers must not overflow horizontally
  const overflowContainers = [...document.querySelectorAll('[data-dsha-page-content], [data-dsha-board], [data-dsha-view]')]
    .filter(isVisible)
    .filter(el => {
      const ox = getComputedStyle(el).overflowX
      return ox !== 'auto' && ox !== 'scroll'
    })
    .map(el => ({ label: labelOf(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }))

  // 6. Visible Cabinet interactive controls inside viewport & unclipped by scroll ancestors
  // Ignore closed [inert] DSH 0.2.2 narrow sidebar drawers that retain role="dialog" off-screen (BUG-453).
  const hasBlockingOverlay = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], [role="menu"]')].some(el =>
    el.closest('[inert], [hidden]') === null && (el.getAttribute('data-shortcut-modal') !== 'sidebar' || el.getAttribute('aria-modal') === 'true'))
  const interactiveControls = []
  if (!hasBlockingOverlay) {
    const visibleReader = [...document.querySelectorAll('[data-dsha-reader]')].find(isVisible)
    const isFullscreenReader = visibleReader !== undefined && visibleReader.getBoundingClientRect().width >= window.innerWidth * 0.8
    const surfaceRoots = isFullscreenReader
      ? [visibleReader]
      : [...document.querySelectorAll('[data-dsha-page], [data-dsha-reader], [data-dsha-view], [data-dsha-board], [data-dsha-footer-utils], [data-dsha-dock]')].filter(isVisible)
    const insideCabinetSurface = surfaceRoots
      .flatMap(root => [...root.querySelectorAll('button, [role="tab"], input')])
      .filter(isVisible)
    const uniqueCtrls = [...new Set(insideCabinetSurface)].filter(el => !el.hasAttribute('data-dsha-file-hit'))
    const viewFooter = [...document.querySelectorAll('[data-testid="dsha-view-footer"]')].find(isVisible)
    for (const el of uniqueCtrls) {
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      if (cx < 2 || cx > window.innerWidth - 2 || cy < 2 || cy > window.innerHeight - 2) continue
      let clippedOffScroll = false
      for (let p = el.parentElement; p !== null && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p)
        if (/(auto|scroll)/.test(ps.overflowY) || /(auto|scroll)/.test(ps.overflowX)) {
          const pr = p.getBoundingClientRect()
          let effBottom = pr.bottom
          if (p.hasAttribute('data-conversation-scroll') && el.closest('[data-composer-seat]') === null) {
            const seat = p.querySelector(':scope > [data-composer-seat]')
            if (seat !== null && isVisible(seat)) {
              effBottom = Math.min(effBottom, seat.getBoundingClientRect().top)
            }
          }
          // BUG-616: the read-only companion footer is a sticky in-flow band. While its scroll
          // container can still move, content under it is reachable by scrolling; only a control
          // still covered when the container is pinned to the floor is a real occlusion.
          if (viewFooter !== undefined && p.contains(viewFooter) && el.closest('[data-testid="dsha-view-footer"]') === null) {
            const canScrollMore = p.scrollTop < p.scrollHeight - p.clientHeight - 1
            if (canScrollMore) effBottom = Math.min(effBottom, viewFooter.getBoundingClientRect().top)
          }
          if (cx < pr.left + 1 || cx > pr.right - 1 || cy < pr.top + 1 || cy > effBottom - 1) {
            clippedOffScroll = true
            break
          }
        }
      }
      if (clippedOffScroll) continue
      const hit = document.elementFromPoint(cx, cy)
      const hitOk = hit !== null && (el.contains(hit) || hit.contains(el))
      interactiveControls.push({
        label: labelOf(el),
        rect: toRect(el),
        hitOk,
        ...(hitOk ? {} : { hitTag: hit ? (hit.getAttribute('data-testid') || String(hit.className || hit.tagName).slice(0, 40)) : 'none' }),
      })
    }
  }

  // 7. Audit table columns, Grid cards & Icon-only buttons
  const tableColumns = []
  const firstAuditRow = document.querySelector('[data-dsha-audit-tbl] thead tr') ?? document.querySelector('[data-dsha-audit-tbl] tbody tr')
  if (firstAuditRow !== null && isVisible(firstAuditRow)) {
    for (const cell of firstAuditRow.querySelectorAll('th, td')) {
      if (!isVisible(cell)) continue
      tableColumns.push({ label: labelOf(cell), width: cell.getBoundingClientRect().width })
    }
  }
  const gridCards = [...document.querySelectorAll('[data-dsha-cab-grid] > *, [data-dsha-file-grid] > *, [data-dsha-hero-starter]')]
    .filter(isVisible)
    .map(el => ({ label: labelOf(el), width: el.getBoundingClientRect().width }))
  const iconButtons = [...document.querySelectorAll('[data-dsha-page] button[aria-label], [data-dsha-board] button[aria-label], [data-dsha-reader] button[aria-label]')]
    .filter(isVisible)
    .filter(el => el.querySelector('svg') !== null && (el.textContent || '').trim() === '')
    .map(el => {
      const r = el.getBoundingClientRect()
      return { label: labelOf(el), width: r.width, height: r.height }
    })

  // 8. Lobby Hero brand must not be pushed above scrollTop === 0 on short viewports (BUG-457)
  let heroBrandTopClip = null
  const heroBrand = document.querySelector('[data-testid="dsha-hero-brand"]')
  if (heroBrand !== null && isVisible(heroBrand)) {
    let scroller = heroBrand.parentElement
    while (scroller !== null && scroller !== document.body) {
      const s = getComputedStyle(scroller)
      if (/(auto|scroll)/.test(s.overflowY)) break
      scroller = scroller.parentElement
    }
    if (scroller !== null && scroller !== document.body && scroller.scrollTop === 0) {
      const br = heroBrand.getBoundingClientRect()
      const sr = scroller.getBoundingClientRect()
      heroBrandTopClip = {
        brandTop: Math.round(br.top),
        scrollerTop: Math.round(sr.top),
        clippedAtTop: br.top < sr.top - 1,
      }
    }
  }

  // 9. Active :focus-visible outline must not be clipped by overflow ancestors (DSH focus-rings.e2e.ts ringCutBy)
  let focusRingClip = null
  const activeEl = document.activeElement
  if (activeEl instanceof Element && activeEl !== document.body && activeEl !== document.documentElement && isVisible(activeEl)) {
    let matchesFocusVisible = false
    try { matchesFocusVisible = activeEl.matches(':focus-visible') } catch {}
    if (matchesFocusVisible) {
      const style = getComputedStyle(activeEl)
      const width = Number.parseFloat(style.outlineWidth) || 0
      const offset = Number.parseFloat(style.outlineOffset) || 0
      if (style.outlineStyle !== 'none' && width > 0) {
        const box = activeEl.getBoundingClientRect()
        const ring = { left: box.left - width - offset, top: box.top - width - offset, right: box.right + width + offset, bottom: box.bottom + width + offset }
        const clippedBy = []
        for (let node = activeEl.parentElement; node !== null && node !== document.documentElement; node = node.parentElement) {
          const ov = getComputedStyle(node)
          if (ov.overflow === 'visible' && ov.overflowX === 'visible' && ov.overflowY === 'visible') continue
          const pr = node.getBoundingClientRect()
          if (ring.left < pr.left - 1 || ring.top < pr.top - 1 || ring.right > pr.right + 1 || ring.bottom > pr.bottom + 1) {
            clippedBy.push(labelOf(node))
          }
        }
        focusRingClip = { label: labelOf(activeEl), clippedBy }
      }
    }
  }

  // 10. Mobile text/search inputs inside Cabinet pages must retain usable typing width (BUG-476, BUG-483)
  const mobileInputs = [...document.querySelectorAll('[data-dsha-quick-bar] input, [data-dsha-search-box] input, [data-dsha-kb-search] input, [data-testid="dsha-routine-title"]')]
    .filter(isVisible)
    .map(el => ({ label: labelOf(el), width: el.getBoundingClientRect().width }))

  // 11. Window drag region exclusions: interactive controls must not resolve -webkit-app-region: drag
  const appRegionAtPoint = (x, y) => {
    const top = document.elementFromPoint(x, y)
    for (let node = top; node !== null && node !== document.documentElement; node = node.parentElement) {
      const region = (getComputedStyle(node).getPropertyValue('-webkit-app-region') || '').trim()
      if (region === 'drag' || region === 'no-drag') return region
    }
    return 'none'
  }
  const dragRegions = []
  if (!hasBlockingOverlay) {
    const dragTargets = [...document.querySelectorAll('[class*="header"] button, [class*="header"] a, [data-dsha-page] button, [data-dsha-page] a, [data-dsha-board] button, [data-dsha-reader] button, [data-dsha-footer-utils] button, [data-dsha-dock] button')]
      .filter(isVisible)
      .filter(el => !el.hasAttribute('data-dsha-file-hit'))
    for (const el of dragTargets) {
      const r = el.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      if (cx < 2 || cx > window.innerWidth - 2 || cy < 2 || cy > window.innerHeight - 2) continue
      const ownRegion = (getComputedStyle(el).getPropertyValue('-webkit-app-region') || 'none').trim() || 'none'
      const ix = Math.min(2, r.width / 4)
      const iy = Math.min(2, r.height / 4)
      const samples = [
        [cx, cy],
        [r.left + ix, r.top + iy],
        [r.right - ix, r.top + iy],
        [r.left + ix, r.bottom - iy],
        [r.right - ix, r.bottom - iy],
      ]
      let hitsDrag = 0
      for (const [sx, sy] of samples) {
        if (appRegionAtPoint(sx, sy) === 'drag') hitsDrag += 1
      }
      if (ownRegion === 'drag' || hitsDrag > 0) {
        dragRegions.push({ label: labelOf(el), ownRegion, hitsDrag })
      } else {
        dragRegions.push({ label: labelOf(el), ownRegion, hitsDrag: 0 })
      }
    }
  }

  return {
    viewport: { width: window.innerWidth, height: window.innerHeight, label: window.innerWidth + 'x' + window.innerHeight },
    headerTitles,
    headerControls,
    badgePairs,
    narrowRail: { railVisible, railItems, footerRect },
    overflowContainers,
    interactiveControls,
    tableColumns,
    gridCards,
    iconButtons,
    heroBrandTopClip,
    focusRingClip,
    mobileInputs,
    dragRegions,
  }
})()`

/** Banned mixed-language tokens for the zh-CN view (BUG-762: the CDP walk had no zh purity check). */
const ZH_LEAK_PATTERNS: ReadonlyArray<readonly [string, RegExp]> = [
  ['1v1', /\b1v1\b/iu],
  ['Lite-IFC', /Lite-IFC/iu],
  ['SOUL.md', /SOUL\.md/iu],
  ['MEMORY.md', /MEMORY\.md/iu],
  ['write/edit', /write\/edit/iu],
  ['inbox', /\binbox\b/iu],
  // Upstream CodeToolbar (`vendor/dsh/.../CodeToolbar.tsx`) renders the lowercase syntax badge
  // `markdown` alone on its own line for `.md` DiffBlocks; still flag capitalized `Markdown`
  // anywhere and lowercase `markdown` whenever it appears inside prose.
  ['Markdown', /Markdown|[^\s]markdown|markdown[^\s]|[ \t]markdown|markdown[ \t]/u],
  ['UTC label', /（UTC）/u],
  ['raw scope enum', /作用域\s+preference/iu],
  ['legacy 记忆与成果', /记忆与成果/u],
  ['legacy 流程规则', /流程规则/u],
  ['legacy 机械复核', /机械复核/u],
  ['legacy 进修提案', /进修提案/u],
  ['legacy 标杆案例', /标杆案例/u],
  ['legacy 席位自报', /席位自报/u],
  ['raw ISO UTC instant', /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/u],
]

/** Return the banned mixed-language tokens found in zh-CN visible text (BUG-762). */
export function findZhLeakTokens(text: string): readonly string[] {
  return ZH_LEAK_PATTERNS.filter(([, re]) => re.test(text)).map(([label]) => label)
}

export interface DanglingAriaRef {
  readonly attr: 'aria-controls' | 'aria-labelledby'
  readonly refId: string
  readonly target: string
}

/** Browser script collecting dangling `aria-controls` / `aria-labelledby` / `aria-describedby` references inside Cabinet-owned surfaces. */
export const DANGLING_ARIA_COLLECTOR_JS = `(() => {
  const roots = [...document.querySelectorAll('[data-dsha-board], [data-dsha-page], [data-dsha-view], [data-dsha-dock], [data-dsha-reader], [data-testid^="dsha-"]')];
  const seen = new Set();
  const out = [];
  const vis = el => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  for (const root of roots) {
    const candidates = [root, ...root.querySelectorAll('[aria-controls], [aria-labelledby], [aria-describedby]')];
    for (const el of candidates) {
      if (seen.has(el) || !vis(el)) continue;
      seen.add(el);
      for (const attr of ['aria-controls', 'aria-labelledby', 'aria-describedby']) {
        const raw = (el.getAttribute(attr) || '').trim();
        if (!raw) continue;
        for (const refId of raw.split(/\\s+/)) {
          if (refId && document.getElementById(refId) === null) {
            out.push({ attr, refId, target: el.getAttribute('data-testid') || el.tagName.toLowerCase() });
          }
        }
      }
    }
  }
  return out;
})()`

/** Evaluate dangling `aria-controls` / `aria-labelledby` references on visible Cabinet elements (F-05/F-22/F-23). */
export function evaluateDanglingAriaRefs(
  refs: readonly DanglingAriaRef[],
): { readonly ok: boolean; readonly dangling: readonly DanglingAriaRef[] } {
  return { ok: refs.length === 0, dangling: refs }
}

export interface WalkStepCoverage {
  readonly title: string
  readonly optional: boolean
  readonly checks: readonly unknown[]
}

/**
 * Non-optional walk steps must carry at least one assertion. A step with no checks used to print
 * `ok` and leave the whole surface uncovered (the dirty-seed matter step, 2026-12-30 audit).
 */
export function walkStepCoverageProblems(steps: readonly WalkStepCoverage[]): string[] {
  return steps
    .filter(step => !step.optional && step.checks.length === 0)
    .map(step => `step "${step.title}" has zero assertions — add a check or mark it optional`)
}
