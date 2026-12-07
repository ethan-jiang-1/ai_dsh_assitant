/**
 * Thin Cabinet exploratory CDP kit built on top of the project-agnostic `cdp-driver.mjs` and
 * `geometry-invariants.mjs`.
 *
 * Provides three high-leverage helpers for both `webui-ux-walk.mjs` and ad-hoc exploratory probes:
 *   1. `safeClick(browser, selector, opts)` — refuses to blind-click OS-blocking native directory
 *      picker buttons (`dsha-seat-dir-pick`, `dsha-desk-pick`) unless `{ allowNativeDialog: true }`.
 *   2. `sweepFocusRingClips(browser, selectors)` — enters keyboard focus modality via CDP and sweeps
 *      visible interactive Cabinet targets with `ringCutBy` so focus-ring clipping is actively tested.
 *   3. `auditCurrentPage(browser, opts)` — single-call geometry + locale text purity + optional
 *      focus-ring sweep returning a unified pass/fail verdict.
 *
 * @module probes/cdp/explore-kit
 */
import {
  FOCUS_RING_SWEEP_SELECTORS,
  PAGE_GEOMETRY_COLLECTOR_JS,
  evaluateFocusRingSweep,
  evaluateLocaleTextPurity,
  evaluateViewportGeometry,
} from './geometry-invariants.mjs'

/** Buttons that trigger OS-native blocking directory dialogs (e.g. macOS NSOpenPanel) and freeze CDP. */
export const NATIVE_OS_MODAL_SELECTORS = Object.freeze([
  '[data-testid="dsha-seat-dir-pick"]',
  '[data-testid="dsha-desk-pick"]',
])

const NATIVE_OS_MODAL_TESTIDS = Object.freeze([
  'dsha-seat-dir-pick',
  'dsha-desk-pick',
])

/**
 * Return true when a CSS selector targets a button known to open an OS-native blocking file dialog.
 * @param {string} selector
 * @returns {boolean}
 */
export function isNativeOsModalSelector(selector) {
  const s = String(selector ?? '')
  return NATIVE_OS_MODAL_TESTIDS.some(id => s.includes(id))
}

/**
 * Click a selector safely during exploratory CDP walks without accidentally locking up headless
 * Chrome on an OS-native directory picker dialog.
 * @param {{ click: (selector: string) => Promise<unknown> }} browser
 * @param {string} selector
 * @param {{ allowNativeDialog?: boolean }} [options]
 * @returns {Promise<{ ok: boolean, selector: string, result?: unknown, skipped?: string, hint?: string }>}
 */
export async function safeClick(browser, selector, { allowNativeDialog = false } = {}) {
  if (!allowNativeDialog && isNativeOsModalSelector(selector)) {
    return {
      ok: false,
      selector,
      skipped: 'native-os-dialog',
      hint: 'Skipped OS-blocking native directory picker; use fillControl() on the path input or pass { allowNativeDialog: true }.',
    }
  }
  const result = await browser.click(selector)
  return { ok: result === 'clicked', selector, result }
}

/**
 * Build a browser-side focus-ring sweep script that focuses the first visible matching element per
 * selector, checks `ringCutBy` against clipping overflow ancestors, and restores previous focus.
 * @param {readonly string[]} selectors
 * @returns {string}
 */
export function buildFocusRingSweepExpression(selectors) {
  return `(() => {
    const sels = ${JSON.stringify([...selectors])};
    const isVisible = el => {
      if (!(el instanceof Element)) return false;
      const closedDetails = el.closest('details:not([open])');
      if (closedDetails !== null && el.closest('summary')?.parentElement !== closedDetails) return false;
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const labelOf = el => el.getAttribute('data-testid') || el.getAttribute('aria-label') || (typeof el.className === 'string' ? el.className.split(' ')[0] : '') || el.tagName.toLowerCase();
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const out = [];
    for (const selector of sels) {
      const target = [...document.querySelectorAll(selector)].find(el => el instanceof HTMLElement && isVisible(el));
      if (!target) continue;
      target.focus({ preventScroll: true });
      const style = getComputedStyle(target);
      const width = Number.parseFloat(style.outlineWidth) || 0;
      const offset = Number.parseFloat(style.outlineOffset) || 0;
      const clippedBy = [];
      if (style.outlineStyle !== 'none' && width > 0) {
        const box = target.getBoundingClientRect();
        const ring = {
          left: box.left - width - offset,
          top: box.top - width - offset,
          right: box.right + width + offset,
          bottom: box.bottom + width + offset,
        };
        for (let node = target.parentElement; node !== null && node !== document.documentElement; node = node.parentElement) {
          const ov = getComputedStyle(node);
          if (ov.overflow === 'visible' && ov.overflowX === 'visible' && ov.overflowY === 'visible') continue;
          const pr = node.getBoundingClientRect();
          if (ring.left < pr.left - 1 || ring.top < pr.top - 1 || ring.right > pr.right + 1 || ring.bottom > pr.bottom + 1) {
            clippedBy.push(labelOf(node));
          }
        }
      }
      out.push({ selector, label: labelOf(target), clippedBy });
    }
    if (prev && prev !== document.activeElement) {
      try { prev.focus({ preventScroll: true }); } catch {}
    } else if (document.activeElement instanceof HTMLElement) {
      try { document.activeElement.blur(); } catch {}
    }
    return out;
  })()`
}

/**
 * Actively enter keyboard modality via CDP and sweep visible Cabinet targets for clipped focus rings.
 * @param {{ evaluate: (expr: string) => Promise<any>, send?: (method: string, params?: Record<string, unknown>) => Promise<any> }} browser
 * @param {readonly string[]} [selectors]
 */
export async function sweepFocusRingClips(browser, selectors = FOCUS_RING_SWEEP_SELECTORS) {
  if (typeof browser.send === 'function') {
    await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Shift', code: 'ShiftLeft', modifiers: 8 })
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', modifiers: 0 })
  }
  const raw = await browser.evaluate(buildFocusRingSweepExpression(selectors))
  if (!Array.isArray(raw)) {
    return { ok: false, checked: 0, clipped: [], error: raw }
  }
  return evaluateFocusRingSweep(raw)
}

/**
 * Inject a temporary `<style id="...">` rule during a browser measurement callback and always
 * remove it afterwards (adapted from `vendor/dsh/apps/web/tests/composer-tab-geometry.e2e.ts`
 * `withPageStyle` for deterministic red->green geometry negative controls).
 * @template T
 * @param {{ evaluate: (expr: string) => Promise<any> }} browser
 * @param {string} id
 * @param {string} cssText
 * @param {() => Promise<T>} measure
 * @returns {Promise<T>}
 */
export async function withPageStyle(browser, id, cssText, measure) {
  await browser.evaluate(`(() => {
    document.getElementById(${JSON.stringify(id)})?.remove();
    const style = document.createElement('style');
    style.id = ${JSON.stringify(id)};
    style.textContent = ${JSON.stringify(cssText)};
    document.head.appendChild(style);
    return true;
  })()`)
  try {
    return await measure()
  } finally {
    await browser.evaluate(`(() => {
      document.getElementById(${JSON.stringify(id)})?.remove();
      return true;
    })()`)
  }
}

/**
 * One-call page audit combining deterministic viewport geometry, locale text purity, and optional
 * active keyboard focus-ring sweep so `webui-ux-walk.mjs` and scratch exploration scripts share one
 * single source of truth.
 * @param {{ evaluate: (expr: string) => Promise<any>, send?: (method: string, params?: Record<string, unknown>) => Promise<any> }} browser
 * @param {{
 *   allowCjk?: boolean,
 *   requireNarrowRail?: boolean,
 *   includeFocusSweep?: boolean,
 *   focusSelectors?: readonly string[],
 *   checkTextPurity?: boolean,
 * }} [options]
 */
export async function auditCurrentPage(browser, {
  allowCjk = true,
  requireNarrowRail = false,
  includeFocusSweep = false,
  focusSelectors = FOCUS_RING_SWEEP_SELECTORS,
  checkTextPurity = true,
} = {}) {
  const rawSnapshot = await browser.evaluate(PAGE_GEOMETRY_COLLECTOR_JS)
  const geometry = evaluateViewportGeometry(rawSnapshot, { requireNarrowRail })
  /** @type {string[]} */
  const violations = [...geometry.violations]

  let textPurity = null
  if (checkTextPurity) {
    const bodyText = await browser.evaluate(`document.body?.innerText || ''`)
    textPurity = evaluateLocaleTextPurity(typeof bodyText === 'string' ? bodyText : '', { allowCjk })
    if (!textPurity.ok) {
      violations.push(`locale-text-purity: ${JSON.stringify(textPurity)}`)
    }
  }

  let focusSweep = null
  if (includeFocusSweep) {
    focusSweep = await sweepFocusRingClips(browser, focusSelectors)
    if (!focusSweep.ok) {
      violations.push(`focus-ring-sweep-clipped: ${JSON.stringify(focusSweep.clipped)}`)
    }
  }

  return {
    ok: violations.length === 0,
    viewport: geometry.viewport,
    geometry,
    textPurity,
    focusSweep,
    violations,
  }
}
