/**
 * Deterministic `getBoundingClientRect()` geometric invariant evaluators for real Chrome CDP walks.
 *
 * Pure ESM (zero external deps, zero VLM/screenshot heuristics):
 *   1. Header title width > 24px (`BUG-210`: crushed title in narrow / split headers)
 *   2. Zero pairwise overlap among visible sibling controls in header / action bars (`BUG-210`/`BUG-230`)
 *   3. `.dsha-nav-badge` does not occlude its parent icon's center point (`BUG-213`)
 *   4. Collapsed narrow-rail items (including `+N` overflow) have zero vertical collision with
 *      `.dsha-footer-utils.rail` (`BUG-221`)
 *
 * @module probes/cdp/geometry-invariants
 */

/**
 * @typedef {{ left: number, top: number, right: number, bottom: number, width: number, height: number }} GeometryRect
 * @typedef {{ label: string, rect: GeometryRect }} LabeledRect
 * @typedef {{ label: string, badgeRect: GeometryRect, iconRect: GeometryRect }} BadgeIconPair
 * @typedef {{
 *   viewport: { width: number, height: number, label?: string },
 *   headerTitles?: readonly LabeledRect[],
 *   headerControls?: readonly LabeledRect[],
 *   badgePairs?: readonly BadgeIconPair[],
 *   narrowRail?: {
 *     railVisible: boolean,
 *     railItems: readonly LabeledRect[],
 *     footerRect: GeometryRect | null,
 *   },
 * }} PageGeometrySnapshot
 */

/** Standard 4-viewport matrix covering wide desktop, mainstream laptop, split-pane right reader, and short narrow rail. */
export const DEFAULT_VIEWPORT_MATRIX = Object.freeze([
  '1440x900',
  '1280x800',
  '1024x768',
  '1024x560',
])

/**
 * Parse a `WxH` viewport string (e.g. `1024x768`) into positive integer dimensions.
 * @param {string} spec
 * @returns {{ width: number, height: number, label: string }}
 */
export function parseViewportSize(spec) {
  const m = /^(\d+)x(\d+)$/u.exec(String(spec ?? '').trim())
  if (m === null) throw new Error(`invalid viewport spec "${String(spec)}" (expected WxH, e.g. 1280x800)`)
  const width = Number(m[1])
  const height = Number(m[2])
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 320 || height < 320) {
    throw new Error(`viewport out of sane bounds: ${width}x${height}`)
  }
  return { width, height, label: `${width}x${height}` }
}

/**
 * Parse a comma-separated `--viewports` flag value or fall back to {@link DEFAULT_VIEWPORT_MATRIX}.
 * @param {string | undefined} raw
 * @returns {Array<{ width: number, height: number, label: string }>}
 */
export function parseViewportMatrix(raw) {
  const specs = typeof raw === 'string' && raw.trim() !== ''
    ? raw.split(',').map(s => s.trim()).filter(Boolean)
    : [...DEFAULT_VIEWPORT_MATRIX]
  return specs.map(parseViewportSize)
}

/**
 * Return true iff two rectangles overlap by more than `tolerancePx` on BOTH X and Y axes.
 * @param {GeometryRect} a
 * @param {GeometryRect} b
 * @param {number} [tolerancePx]
 * @returns {boolean}
 */
export function rectsOverlap(a, b, tolerancePx = 1) {
  const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return overlapX > tolerancePx && overlapY > tolerancePx
}

/**
 * Return true iff point `(x, y)` lies inside `rect` (inclusive).
 * @param {number} x
 * @param {number} y
 * @param {GeometryRect} rect
 * @returns {boolean}
 */
export function pointInsideRect(x, y, rect) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * Invariant 1 (`BUG-210`): Every visible header title retains readable horizontal space (`width > minWidthPx`).
 * @param {readonly LabeledRect[]} titles
 * @param {number} [minWidthPx]
 * @returns {{ ok: boolean, checked: number, crushed: Array<{ label: string, width: number, height: number }> }}
 */
export function evaluateHeaderTitleGeometry(titles, minWidthPx = 24) {
  /** @type {Array<{ label: string, width: number, height: number }>} */
  const crushed = []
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
 * @param {readonly LabeledRect[]} controls
 * @param {number} [tolerancePx]
 * @returns {{ ok: boolean, checked: number, collisions: Array<{ a: string, b: string, overlapX: number, overlapY: number }> }}
 */
export function evaluateSiblingNoOverlap(controls, tolerancePx = 1) {
  /** @type {Array<{ a: string, b: string, overlapX: number, overlapY: number }>} */
  const collisions = []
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
 * @param {readonly BadgeIconPair[]} pairs
 * @returns {{ ok: boolean, checked: number, occluded: Array<{ label: string, iconCenter: { x: number, y: number }, badgeRect: GeometryRect }> }}
 */
export function evaluateBadgeGeometry(pairs) {
  /** @type {Array<{ label: string, iconCenter: { x: number, y: number }, badgeRect: GeometryRect }>} */
  const occluded = []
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
 * Invariant 4 (`BUG-221`): Collapsed narrow-rail items (including `+N` overflow) must not collide vertically
 * with the bottom `.dsha-footer-utils.rail` cluster.
 * @param {{ railVisible: boolean, railItems: readonly LabeledRect[], footerRect: GeometryRect | null } | undefined} rail
 * @param {number} [tolerancePx]
 * @returns {{ ok: boolean, active: boolean, checked: number, collisions: Array<{ label: string, itemBottom: number, footerTop: number }> }}
 */
export function evaluateNarrowRailGeometry(rail, tolerancePx = 1) {
  if (rail === undefined || !rail.railVisible || rail.footerRect === null) {
    return { ok: true, active: false, checked: 0, collisions: [] }
  }
  /** @type {Array<{ label: string, itemBottom: number, footerTop: number }>} */
  const collisions = []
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
 * Evaluate all 4 deterministic geometric invariants against a single page snapshot.
 * @param {PageGeometrySnapshot} snapshot
 * @param {{ requireNarrowRail?: boolean }} [options]
 * @returns {{
 *   ok: boolean,
 *   viewport: string,
 *   checks: {
 *     headerTitle: ReturnType<typeof evaluateHeaderTitleGeometry>,
 *     headerOverlap: ReturnType<typeof evaluateSiblingNoOverlap>,
 *     badgeOcclusion: ReturnType<typeof evaluateBadgeGeometry>,
 *     narrowRail: ReturnType<typeof evaluateNarrowRailGeometry>,
 *   },
 *   violations: string[],
 * }}
 */
export function evaluateViewportGeometry(snapshot, options = {}) {
  const headerTitle = evaluateHeaderTitleGeometry(snapshot.headerTitles ?? [])
  const headerOverlap = evaluateSiblingNoOverlap(snapshot.headerControls ?? [])
  const badgeOcclusion = evaluateBadgeGeometry(snapshot.badgePairs ?? [])
  const narrowRail = evaluateNarrowRailGeometry(snapshot.narrowRail)

  /** @type {string[]} */
  const violations = []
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

  return {
    ok: violations.length === 0,
    viewport: snapshot.viewport.label ?? `${snapshot.viewport.width}x${snapshot.viewport.height}`,
    checks: { headerTitle, headerOverlap, badgeOcclusion, narrowRail },
    violations,
  }
}

/**
 * Self-contained browser-side collector expression that extracts `PageGeometrySnapshot`
 * using pure `getBoundingClientRect()` (zero layout mutations).
 */
export const PAGE_GEOMETRY_COLLECTOR_JS = `(() => {
  const toRect = el => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
  }
  const isVisible = el => {
    if (!(el instanceof Element)) return false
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
      // Include even 0-width crushed titles if their parent header row is visible!
      const parentRect = el.parentElement ? el.parentElement.getBoundingClientRect() : null
      return parentRect !== null && parentRect.width > 0 && parentRect.height > 0 && r.top >= -4 && r.top < 120
    })
    .map(el => ({ label: labelOf(el), rect: toRect(el) }))

  // 2. Visible interactive controls inside the conversation session header row (top < 84px)
  const headerRoot = document.querySelector('[data-conversation-header-corner]')?.parentElement
    ?? document.querySelector('.dsha-header-utils')?.closest('header, [class*="header"]')
    ?? null
  const rawHeaderControls = headerRoot
    ? [...headerRoot.querySelectorAll('button, a, [role="button"], .dsha-header-matter-tag, .dsha-util-pill')].filter(isVisible)
    : []
  // Keep only non-nested controls (exclude inner spans/buttons wrapped by another collected control)
  const headerControls = rawHeaderControls
    .filter(el => !rawHeaderControls.some(other => other !== el && other.contains(el)))
    .filter(el => {
      const r = el.getBoundingClientRect()
      return r.top >= -4 && r.top < 100
    })
    .map(el => ({ label: labelOf(el), rect: toRect(el) }))

  // 3. Nav badges & their parent icon SVGs
  const badgePairs = []
  for (const badge of document.querySelectorAll('.dsha-nav-badge')) {
    if (!isVisible(badge)) continue
    const wrap = badge.closest('.dsha-nav-icon-wrap, button')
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
  const railFooter = document.querySelector('.dsha-footer-utils.rail')
  const railVisible = railRoot !== null && isVisible(railRoot)
  const railItems = railVisible
    ? [...railRoot.querySelectorAll('button, .dsha-rail-btn, [data-testid="dsha-rail-overflow"]')].filter(isVisible).map(el => ({ label: labelOf(el), rect: toRect(el) }))
    : []
  const footerRect = railFooter !== null && isVisible(railFooter) ? toRect(railFooter) : null

  return {
    viewport: { width: window.innerWidth, height: window.innerHeight, label: window.innerWidth + 'x' + window.innerHeight },
    headerTitles,
    headerControls,
    badgePairs,
    narrowRail: { railVisible, railItems, footerRect },
  }
})()`
