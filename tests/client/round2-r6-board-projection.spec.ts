// @vitest-environment happy-dom
/** Round-2 R6 (BUG-720, 721, 722, 738): board fold/search, interrupted dispatch, preview re-register, drag gate. */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { CabinetClientStore, countAlertDispatches, type CabinetStateSnapshot } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { createActionBoard, type ActionBoardProps } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { buildRoleBoardEntries, buildRoleEngagements, isSessionDraggable } from '../../packages/dsh-smart-assistant/src/client/contract/role-projection'
import { registerSubagentPreviewComposer, selectCabinetSubagentPreview } from '../../packages/dsh-smart-assistant/src/client/conversation/subagent-preview-composer'
import { BOARD_FOLDS_STORAGE_KEY } from '../../packages/dsh-smart-assistant/src/client/contract/ids'
import type { SeatSpec } from '../../packages/dsh-smart-assistant/src/core/index.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mount(node: React.ReactElement): { readonly el: HTMLDivElement; unmount: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => { root.render(node) })
  return { el, unmount: () => { act(() => { root.unmount() }); el.remove() } }
}

function setInputValue(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function seats(): readonly SeatSpec[] {
  return [
    { id: 'chief', displayName: '主理人', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
    { id: 'finance', displayName: '财务', roleSummary: '', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#0F7652', currentSessionId: 'sess-fin' },
  ]
}

function baseState(over: Partial<CabinetStateSnapshot> = {}): CabinetStateSnapshot {
  return {
    ready: true, loading: false, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
    manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: seats() },
    conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
    matters: [{ matterId: 'm1', title: 'One', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [] }],
    primaryTopicSessionIds: [], activeDispatches: [], recentDispatches: [],
    memoryProposals: [], growthProposals: [], routines: [], inboxArrivals: [],
    ...over,
  }
}

function boardPayload() {
  return {
    ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk', primarySeatId: 'chief',
    manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: seats() },
    matters: [{ matterId: 'm1', title: 'Quarterly Budget', originSessionId: 'sess-chief', sessionId: 'sess-1', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [] }],
    primaryTopicSessionIds: ['sess-topic'], deliverables: [], activeDispatches: [], recentDispatches: [],
    conflicts: [], memoryProposals: [], growthProposals: [], auditTail: [], routines: [], schedulesBySeat: {},
  }
}

afterEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
})

describe('Round-2 R6: board fold/search, dispatch projection, preview re-register, drag gate', () => {
  it('BUG-720 toggling a fold during search is a no-op and clearing search restores the original fold state', async () => {
    localStorage.setItem(BOARD_FOLDS_STORAGE_KEY, JSON.stringify({ matters: false, topics: false, roles: false }))
    const store = new CabinetClientStore(async () => Response.json(boardPayload()))
    await store.refresh()
    const ctx: ClientContext = {
      root: {}, effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {} },
    }
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const m = mount(React.createElement(Board, {
      wide: true,
      useSessions: sel => sel({ byId: {
        'sess-chief': { id: 'sess-chief', retainedBy: { mainView: 1 } },
        'sess-1': { id: 'sess-1', blank: false },
        'sess-topic': { id: 'sess-topic', title: 'Party Plan', blank: false },
      } }),
      useSessionStatus: sel => sel(new Map()),
      useWorkspaces: sel => sel({ archivedSessionIds: [] }),
      usePanelInfo: sel => sel({ activePanelId: null }),
      useSectionScroller: () => ({ bindScrollerRef: () => {} }),
    }))
    expect(m.el.querySelector('#dsha-board-matters-body')).toBeNull()
    await act(async () => { (m.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
    const search = m.el.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
    await act(async () => { setInputValue(search, 'Budget') })
    const toggle = m.el.querySelector('[data-testid="dsha-board-toggle-matters"]') as HTMLButtonElement
    await act(async () => { toggle.click() })
    expect(m.el.querySelector('#dsha-board-matters-body')).not.toBeNull()
    expect((JSON.parse(localStorage.getItem(BOARD_FOLDS_STORAGE_KEY) ?? '{}') as { matters?: boolean }).matters).toBe(false)
    await act(async () => { setInputValue(search, '') })
    expect(m.el.querySelector('#dsha-board-matters-body')).toBeNull()
    // Without a search the toggle still flips the persisted fold state.
    await act(async () => { toggle.click() })
    expect(m.el.querySelector('#dsha-board-matters-body')).not.toBeNull()
    expect((JSON.parse(localStorage.getItem(BOARD_FOLDS_STORAGE_KEY) ?? '{}') as { matters?: boolean }).matters).toBe(true)
    m.unmount()
  })

  it('BUG-721 an interrupted dispatch is projected as waiting for its role (same alert predicate)', () => {
    const state = baseState({
      activeDispatches: [{
        dispatchId: 'd1', fromSeatId: 'chief', fromSessionId: 'sess-m1', toSeatId: 'finance', toDisplayName: '财务',
        title: 'Task', status: 'interrupted', queuedAt: '2026-12-03T02:00:00Z', matterId: 'm1',
      }],
    })
    expect(countAlertDispatches(state)).toBe(1)
    expect(buildRoleEngagements(state, 'finance', new Map(), {}, new Set())[0]?.status).toBe('waiting')
    expect(buildRoleBoardEntries(state, new Map(), {}, new Set(), 'sess-chief', null, 'en')
      .find(r => r.seat.id === 'finance')?.status).toBe('waiting')
  })

  it('BUG-722 dispatch-only child hydration re-registers the preview composer selector', async () => {
    let hydrated = false
    const store = new CabinetClientStore(async () => Response.json({
      ok: true, dataDir: '/tmp', deskDir: '/tmp',
      manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: seats() },
      matters: hydrated ? [baseState().matters![0]] : [],
      deliverables: [], conflicts: [], auditTail: [], schedulesBySeat: {}, primaryTopicSessionIds: [],
      activeDispatches: hydrated ? [{
        dispatchId: 'd1', fromSeatId: 'chief', fromSessionId: 'sess-m1', toSeatId: 'finance', toDisplayName: '财务',
        title: 'Task', status: 'running', queuedAt: '2026-12-03T02:00:00Z', matterId: 'm1',
        executionMode: 'subagent', childSessionId: 'child-1',
      }] : [],
      recentDispatches: [], memoryProposals: [], growthProposals: [], routines: [], inboxArrivals: [],
    }))
    await store.refresh()
    let regCalls = 0
    let disposeCalls = 0
    const cleanups: Array<() => void> = []
    registerSubagentPreviewComposer({
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      slots: { inject: (_slot, fn) => fn(), register: () => { regCalls += 1; return () => { disposeCalls += 1 } } },
    }, store)
    expect(regCalls).toBe(1)
    hydrated = true
    await store.refresh(true)
    expect(regCalls).toBe(2)
    expect(disposeCalls).toBe(1)
    const match = selectCabinetSubagentPreview(store, {
      sessionId: 'child-1',
      session: { subagent: { address: { mode: 'continuable', parentSessionId: 'sess-m1', childSessionId: 'child-1' } } },
    })
    expect(match?.seat.id).toBe('finance')
    while (cleanups.length > 0) cleanups.pop()!()
  })

  it('BUG-738 isSessionDraggable fails closed when the session list has no summary', () => {
    expect(isSessionDraggable('does-not-exist', 'sess-chief', null, new Set(), {})).toBe(false)
    expect(isSessionDraggable('blank-1', 'sess-chief', null, new Set(), {})).toBe(false)
    expect(isSessionDraggable('does-not-exist', 'sess-chief', null, new Set(), {
      'sess-chief': { id: 'sess-chief', blank: false },
    })).toBe(false)
    expect(isSessionDraggable('sess-ok', 'sess-chief', null, new Set(), {
      'sess-chief': { id: 'sess-chief', blank: false },
      'sess-ok': { id: 'sess-ok', blank: false },
    })).toBe(true)
    expect(isSessionDraggable('sess-blank', 'sess-chief', null, new Set(), {
      'sess-blank': { id: 'sess-blank', blank: true },
    })).toBe(false)
  })
})
