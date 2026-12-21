// @vitest-environment happy-dom
/**
 * Round-4 remediation (R9) — the search hint and the global keyboard handler must agree
 * (BUG-776, superseding BUG-773's wrong `Alt+K` expectation).
 */
import * as React from 'react'
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/board/brand-and-home'
import { createActionBoard, type ActionBoardProps } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'

afterEach(() => { cleanup(); delete document.documentElement.dataset.platform })

const CHIEF = {
  id: 'chief', displayName: '私人主理人', roleSummary: '总入口', preset: 'cabinet-general',
  clearance: 'confidential', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [],
  skills: [], badge: '首', color: '#2563eb', currentSessionId: 'sess-chief',
}

const MATTER = {
  matterId: 'm1', title: '事项', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active',
  createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [],
}

function boardState() {
  return {
    ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
    manifest: { schemaVersion: 1, revision: 1, seats: [CHIEF] },
    conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, matters: [MATTER], primaryTopicSessionIds: [],
    activeDispatches: [], recentDispatches: [], memoryProposals: [], memoryProposalHistory: [], growthProposals: [],
    inboxArrivals: [], routines: [],
  }
}

function fireKey(opts: KeyboardEventInit): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true, cancelable: true, ...opts }))
}

function searchEvents(): { count: number; stop: () => void } {
  let count = 0
  const onSearch = (): void => { count += 1 }
  window.addEventListener('dsha:board-search', onSearch)
  return { get count() { return count }, stop: () => { window.removeEventListener('dsha:board-search', onSearch) } }
}

function registerHandler(): () => void {
  const store = new CabinetClientStore(async () => Response.json(boardState()))
  const cleanups: Array<() => void> = []
  const ctx: never = {
    root: {},
    effect: (fn: () => unknown) => { const d = fn(); if (typeof d === 'function') cleanups.push(d as () => void) },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} } },
  } as never
  registerBrandAndHome(ctx, store)
  return () => { for (const c of cleanups) c() }
}

describe('Round-4 R9: search shortcut hint and handler agree', () => {
  it('BUG-776 the global handler accepts exactly the advertised chords (web Ctrl+Alt+K, desktop ⌘K)', () => {
    const events = searchEvents()
    let unregister = registerHandler()
    try {
      fireKey({ altKey: true })
      expect(events.count, 'bare Alt+K is not accepted on the web').toBe(0)
      fireKey({ ctrlKey: true, altKey: true })
      expect(events.count).toBe(1)
      fireKey({ metaKey: true })
      expect(events.count).toBe(1)
      unregister()

      document.documentElement.dataset.platform = 'darwin'
      unregister = registerHandler()
      fireKey({ metaKey: true })
      expect(events.count).toBe(2)
      fireKey({ ctrlKey: true, altKey: true })
      expect(events.count).toBe(3)
      fireKey({ altKey: true })
      expect(events.count).toBe(3)
    } finally {
      unregister()
      events.stop()
    }
  })

  it('BUG-776 the search button hint matches the accepted chord on web and on desktop', async () => {
    const store = new CabinetClientStore(async () => Response.json(boardState()))
    await store.refresh(true)
    const boardCtx = {
      root: {}, effect: () => () => {},
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {} },
    }
    const Board = createActionBoard(boardCtx, store) as React.FC<ActionBoardProps>
    const view = render(React.createElement(Board, { wide: true }))
    await waitFor(() => { expect(view.container.querySelector('[data-testid="dsha-board-search-btn"]')).not.toBeNull() })
    const webTitle = view.container.querySelector('[data-testid="dsha-board-search-btn"]')?.getAttribute('title') ?? ''
    expect(webTitle).toContain('Ctrl+Alt+K')
    view.unmount()

    document.documentElement.dataset.platform = 'darwin'
    const view2 = render(React.createElement(Board, { wide: true }))
    await waitFor(() => { expect(view2.container.querySelector('[data-testid="dsha-board-search-btn"]')).not.toBeNull() })
    const desktopTitle = view2.container.querySelector('[data-testid="dsha-board-search-btn"]')?.getAttribute('title') ?? ''
    expect(desktopTitle).toContain('⌘K')
    expect(view2.container.querySelector('[data-testid="dsha-board-search-btn"]')?.textContent ?? '').toContain('⌘K')
  })
})
