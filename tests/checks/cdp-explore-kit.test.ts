import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  buildEvalFnExpression,
  buildFillControlExpression,
  createDriverHelpers,
  shortcutModifiersBitmask,
} from '../../probes/cdp/cdp-driver.ts'
import {
  NATIVE_OS_MODAL_SELECTORS,
  auditCurrentPage,
  buildFocusRingSweepExpression,
  isNativeOsModalSelector,
  safeClick,
  sweepFocusRingClips,
} from '../../probes/cdp/explore-kit.ts'

function vmEval(expression: string): unknown {
  const box: { result?: unknown } = {}
  runInNewContext(`result = (${expression})`, box)
  return box.result
}

describe('probes/cdp/cdp-driver exploration helpers & explore-kit', () => {
  it('serializes evalFn arguments safely (incl. backticks, quotes, CJK) and computes CDP modifier bitmasks', () => {
    const expr = buildEvalFnExpression((prefix: string, payload: string) => `${prefix}:${payload}`, ['`quoted`', '中文 "OK"'])
    const evaluated = vmEval(expr)
    expect(evaluated).toBe('`quoted`:中文 "OK"')
    expect(() => buildEvalFnExpression('not-a-fn' as never)).toThrow(TypeError)

    expect(shortcutModifiersBitmask(['alt', 'meta'])).toBe(5)
    expect(shortcutModifiersBitmask(['Control', 'Shift', 'Cmd', 'Option'])).toBe(15)
    expect(shortcutModifiersBitmask([])).toBe(0)

    const fillExpr = buildFillControlExpression('[data-testid="dsha-board-search"]', '预算 `2026`')
    expect(fillExpr).toContain('HTMLInputElement.prototype')
    expect(fillExpr).toContain('HTMLSelectElement.prototype')
    expect(fillExpr).toContain('HTMLTextAreaElement.prototype')
  })

  it('supports waitFor polling, fail-loud timeout, pressShortcut CDP events, and incremental drainDiagnostics', async () => {
    const sent: Array<{ method: string; params: Record<string, unknown> }> = []
    let polls = 0
    const consoleProblems = ['console.warning: boot-warn']
    const exceptions: string[] = []
    const failedRequests: string[] = []

    const helpers = createDriverHelpers({
      evaluate: async (expression: string) => {
        if (expression.includes('ready-check')) {
          polls += 1
          return polls >= 3 ? { ready: true, polls } : false
        }
        if (expression.includes('always-false')) return false
        if (expression.includes('eval-boom')) return { error: 'ReferenceError: boom' }
        return vmEval(expression)
      },
      send: async (method: string, params?: Record<string, unknown>) => {
        sent.push({ method, params: params ?? {} })
        return { result: {} }
      },
      consoleProblems,
      exceptions,
      failedRequests,
    })

    // evalFn passes args cleanly
    const sum = await helpers.evalFn((a: number, b: number) => a + b, 17, 25)
    expect(sum).toBe(42)

    // waitFor resolves once predicate turns truthy
    const res = await helpers.waitFor('/* ready-check */ true', { timeoutMs: 1000, intervalMs: 10, label: 'ready' })
    expect(res).toEqual({ ready: true, polls: 3 })

    // NEGATIVE CONTROL: waitFor fails loudly on timeout & treats { error } as non-truthy
    await expect(
      helpers.waitFor('/* always-false */ false', { timeoutMs: 40, intervalMs: 10, label: 'never-true' }),
    ).rejects.toThrow(/waitFor\(never-true\) timed out/)
    await expect(
      helpers.waitFor('/* eval-boom */ true', { timeoutMs: 40, intervalMs: 10, label: 'boom' }),
    ).rejects.toThrow(/ReferenceError: boom/)

    // pressShortcut dispatches rawKeyDown + keyUp with CDP bitmask
    await helpers.pressShortcut({ code: 'KeyP', modifiers: ['alt', 'meta'] })
    expect(sent).toEqual([
      { method: 'Input.dispatchKeyEvent', params: { code: 'KeyP', key: 'p', modifiers: 5, type: 'rawKeyDown' } },
      { method: 'Input.dispatchKeyEvent', params: { code: 'KeyP', key: 'p', modifiers: 5, type: 'keyUp' } },
    ])

    // drainDiagnostics returns incremental deltas while preserving cumulative arrays
    expect(helpers.drainDiagnostics()).toEqual({
      consoleProblems: ['console.warning: boot-warn'],
      exceptions: [],
      failedRequests: [],
    })
    expect(helpers.drainDiagnostics()).toEqual({ consoleProblems: [], exceptions: [], failedRequests: [] })
    exceptions.push('exception: step-2-err')
    failedRequests.push('http 500: /api/x')
    expect(helpers.drainDiagnostics()).toEqual({
      consoleProblems: [],
      exceptions: ['exception: step-2-err'],
      failedRequests: ['http 500: /api/x'],
    })
    expect(consoleProblems).toHaveLength(1)
    expect(exceptions).toHaveLength(1)
  })

  it('guards OS-blocking native directory pickers in safeClick and audits pages via auditCurrentPage', async () => {
    expect(NATIVE_OS_MODAL_SELECTORS).toContain('[data-testid="dsha-seat-dir-pick"]')
    expect(isNativeOsModalSelector('[data-testid="dsha-seat-dir-pick"]')).toBe(true)
    expect(isNativeOsModalSelector('[data-testid="dsha-desk-pick"]')).toBe(true)
    expect(isNativeOsModalSelector('[data-testid="dsha-seat-add"]')).toBe(false)

    const clicked: string[] = []
    const browser = {
      click: async (sel: string) => { clicked.push(sel); return 'clicked' },
      send: async () => ({ result: {} }),
      evaluate: async (expr: string) => {
        if (expr.includes('document.body?.innerText')) return 'Last updated 2026-12-07 11:00'
        if (expr.includes('mobileInputs')) {
          return {
            viewport: { width: 390, height: 844, label: '390x844' },
            headerTitles: [{ label: '记忆与成果', rect: { left: 16, top: 12, right: 160, bottom: 36, width: 144, height: 24 } }],
            headerControls: [],
            badgePairs: [],
            narrowRail: { railVisible: false, railItems: [], footerRect: null },
            overflowContainers: [{ label: 'dsha-page-content', scrollWidth: 390, clientWidth: 390 }],
            interactiveControls: [],
            tableColumns: [],
            gridCards: [],
            iconButtons: [],
            heroBrandTopClip: null,
            focusRingClip: null,
            mobileInputs: [{ label: 'dsha-memhub-quick-input', width: 292 }],
          }
        }
        if (expr.includes('aria-controls') || expr.includes('aria-labelledby')) {
          return []
        }
        return [
          { selector: '.dsha-board-item', label: 'dsha-board-item-1', clippedBy: [] },
          { selector: '.dsha-reader-tab', label: 'dsha-reader-tab-summary', clippedBy: [] },
        ]
      },
    }

    // NEGATIVE CONTROL: default safeClick refuses native picker without calling browser.click
    const blocked = await safeClick(browser, '[data-testid="dsha-seat-dir-pick"]')
    expect(blocked.ok).toBe(false)
    expect(blocked.skipped).toBe('native-os-dialog')
    expect(clicked).toEqual([])

    // Explicit opt-in allows clicking if a caller genuinely wants to test it
    const allowed = await safeClick(browser, '[data-testid="dsha-seat-dir-pick"]', { allowNativeDialog: true })
    expect(allowed.ok).toBe(true)
    expect(clicked).toEqual(['[data-testid="dsha-seat-dir-pick"]'])

    const okAudit = await auditCurrentPage(browser, { allowCjk: true, includeFocusSweep: true })
    expect(okAudit.ok).toBe(true)
    expect(okAudit.focusSweep?.checked).toBe(2)

    // NEGATIVE CONTROL: clipped focus ring or crushed mobile input fails auditCurrentPage
    const badBrowser = {
      ...browser,
      evaluate: async (expr: string) => {
        if (expr.includes('document.body?.innerText')) return '2026-12-07T09:00:00.000Z'
        if (expr.includes('aria-describedby')) {
          return [{ attr: 'aria-describedby', refId: 'dsha-missing-err', target: 'dsha-seat-dir-path' }]
        }
        if (expr.includes('mobileInputs')) {
          return {
            viewport: { width: 390, height: 844, label: '390x844' },
            mobileInputs: [{ label: 'dsha-memhub-quick-input', width: 96 }],
          }
        }
        return [{ selector: '.dsha-board-item', label: 'dsha-board-item-1', clippedBy: ['dsha-board-scroll'] }]
      },
    }
    const badAudit = await auditCurrentPage(badBrowser, { includeFocusSweep: true })
    expect(badAudit.ok).toBe(false)
    expect(badAudit.violations.some((v: string) => v.startsWith('mobile-input-crushed'))).toBe(true)
    expect(badAudit.violations.some((v: string) => v.startsWith('locale-text-purity'))).toBe(true)
    expect(badAudit.violations.some((v: string) => v.startsWith('focus-ring-sweep-clipped'))).toBe(true)
    expect(badAudit.violations.some((v: string) => v.startsWith('dangling-aria-refs'))).toBe(true)

    const sweep = await sweepFocusRingClips(badBrowser, ['.dsha-board-item'])
    expect(sweep.ok).toBe(false)
    expect(sweep.clipped).toHaveLength(1)

    // BUG-488: focus-ring sweep script excludes children inside closed <details:not([open])>
    expect(buildFocusRingSweepExpression(['input'])).toContain('details:not([open])')
  })
})
