// @vitest-environment happy-dom
/**
 * Permanent single-source dispatch-status parity matrix across all client surfaces:
 * `getMatterDispatchAttention`, `classifyMatterForBoard`, `createSeatLeading`, and `createAmbientDock`.
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import {
  CabinetClientStore,
  getMatterDispatchAttention,
  type CabinetStateSnapshot,
} from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { classifyMatterForBoard } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { createSeatLeading } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import { createAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import type { DispatchRecord, DispatchStatus, MatterRecord } from '../../packages/dsh-smart-assistant/src/core/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PRIMARY_SEAT = {
  id: 'chief',
  displayName: 'Chief',
  roleSummary: 'Front door',
  preset: 'cabinet-general' as const,
  clearance: 'internal' as const,
  canDispatch: true,
  canConsult: ['finance'],
  authorizedDirs: [],
  skills: [],
  badge: 'C',
  color: '#2563eb',
  primary: true,
  currentSessionId: 'sess-chief',
}

const MATTER: MatterRecord = {
  matterId: 'm-parity',
  title: 'Parity Matter',
  originSessionId: 'sess-chief',
  sessionId: 'sess-m-parity',
  status: 'turned',
  createdAt: '2026-12-03T01:00:00Z',
  updatedAt: '2026-12-03T03:00:00Z',
  linkedDispatchIds: [],
  deliverableDirs: [],
}

function makeDispatch(id: string, status: DispatchStatus, link: 'matterId' | 'fromSessionId' = 'matterId'): DispatchRecord {
  return {
    dispatchId: id,
    fromSeatId: 'chief',
    fromSessionId: link === 'fromSessionId' ? MATTER.sessionId : 'other-session',
    toSeatId: 'finance',
    toDisplayName: 'Finance',
    title: `Task ${id}`,
    status,
    queuedAt: '2026-12-03T02:00:00Z',
    ...(link === 'matterId' ? { matterId: MATTER.matterId } : {}),
  }
}

function makeState(activeDispatches: readonly DispatchRecord[]): CabinetStateSnapshot {
  return {
    ready: true,
    loading: false,
    dataDir: '/tmp',
    deskDir: '/tmp',
    manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [PRIMARY_SEAT] },
    matters: [MATTER],
    deliverables: [],
    conflicts: [],
    auditTail: [],
    schedulesBySeat: {},
    primaryTopicSessionIds: [],
    activeDispatches,
    recentDispatches: [],
    memoryProposals: [],
    growthProposals: [],
    routines: [],
    inboxArrivals: [],
  }
}

/** Structural stand-in: this matrix only needs the required `effect` field to construct the dock. */
function ambientDockCtx(): ClientContext {
  return {
    effect: () => () => {},
  }
}

async function mount(element: React.ReactElement) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => { root.render(element) })
  return {
    el,
    unmount: () => {
      act(() => { root.unmount() })
      el.remove()
    },
  }
}

const MATRIX: readonly {
  readonly label: string
  readonly dispatches: readonly DispatchRecord[]
  readonly expectAlert: boolean
  readonly expectRunning: boolean
  readonly expectBoardBucket: 'waiting' | 'active' | 'done'
  readonly expectLeadingClass: 'warn' | 'running' | 'none'
  readonly expectLeadingTitle: string
  readonly expectDockText?: string
  readonly expectDockVisible?: boolean
}[] = [
  {
    label: 'queued',
    dispatches: [makeDispatch('d1', 'queued')],
    expectAlert: false,
    expectRunning: true,
    expectBoardBucket: 'active',
    expectLeadingClass: 'running',
    expectLeadingTitle: '',
    expectDockText: '幕僚办理中',
  },
  {
    label: 'running',
    dispatches: [makeDispatch('d1', 'running')],
    expectAlert: false,
    expectRunning: true,
    expectBoardBucket: 'active',
    expectLeadingClass: 'running',
    expectLeadingTitle: '',
    expectDockText: '幕僚办理中',
  },
  {
    label: 'waiting_approval',
    dispatches: [makeDispatch('d1', 'waiting_approval')],
    expectAlert: true,
    expectRunning: false,
    expectBoardBucket: 'waiting',
    expectLeadingClass: 'warn',
    expectLeadingTitle: '等待你确认',
    expectDockText: '等待确认',
  },
  {
    label: 'interrupted',
    dispatches: [makeDispatch('d1', 'interrupted')],
    expectAlert: true,
    expectRunning: false,
    expectBoardBucket: 'waiting',
    expectLeadingClass: 'warn',
    expectLeadingTitle: '等待你确认',
    expectDockText: '后台任务中断：',
  },
  {
    label: 'done',
    dispatches: [makeDispatch('d1', 'done')],
    expectAlert: false,
    expectRunning: false,
    expectBoardBucket: 'done',
    expectLeadingClass: 'none',
    expectLeadingTitle: '',
    expectDockVisible: false,
  },
  {
    label: 'error',
    dispatches: [makeDispatch('d1', 'error')],
    expectAlert: false,
    expectRunning: false,
    expectBoardBucket: 'done',
    expectLeadingClass: 'none',
    expectLeadingTitle: '',
    expectDockVisible: false,
  },
  {
    label: 'running+interrupted (alert takes precedence over running)',
    dispatches: [makeDispatch('d1', 'running'), makeDispatch('d2', 'interrupted')],
    expectAlert: true,
    expectRunning: true,
    expectBoardBucket: 'waiting',
    expectLeadingClass: 'warn',
    expectLeadingTitle: '等待你确认',
    expectDockText: '后台任务中断：',
  },
  {
    label: 'fromSessionId-only interrupted (matterId omitted)',
    dispatches: [makeDispatch('d-sess', 'interrupted', 'fromSessionId')],
    expectAlert: true,
    expectRunning: false,
    expectBoardBucket: 'waiting',
    expectLeadingClass: 'warn',
    expectLeadingTitle: '等待你确认',
    expectDockText: '后台任务中断：',
  },
]

describe('client matter-dispatch attention parity matrix', () => {
  it('keeps helper, board, sidebar leading dot, and ambient dock aligned across every status row', async () => {
    for (const row of MATRIX) {
      const snap = makeState(row.dispatches)
      const attn = getMatterDispatchAttention(snap, MATTER)
      expect(attn.hasAlert, `${row.label} hasAlert`).toBe(row.expectAlert)
      expect(attn.hasRunning, `${row.label} hasRunning`).toBe(row.expectRunning)

      const board = classifyMatterForBoard(MATTER, snap, undefined, undefined, false, 'zh')
      expect(board.bucket, `${row.label} board bucket`).toBe(row.expectBoardBucket)

      const store = new CabinetClientStore(async () => Response.json(snap))
      await store.refresh()

      const Leading = createSeatLeading(store)
      const leadingView = await mount(React.createElement(Leading, { sessionId: MATTER.sessionId }))
      const dot = leadingView.el.querySelector(`[data-testid="dsha-matter-leading-${MATTER.matterId}"]`)
      expect(dot, `${row.label} leading dot`).not.toBeNull()
      if (row.expectLeadingClass === 'warn') {
        expect(dot?.className ?? '', `${row.label} warn class`).toContain('warn')
        expect(dot?.className ?? '', `${row.label} not running`).not.toContain('running')
      } else if (row.expectLeadingClass === 'running') {
        expect(dot?.className ?? '', `${row.label} running class`).toContain('running')
      } else {
        expect(dot?.className ?? '', `${row.label} idle`).not.toContain('warn')
        expect(dot?.className ?? '', `${row.label} idle`).not.toContain('running')
      }
      if (row.expectLeadingTitle !== '') {
        expect(dot?.getAttribute('title') ?? '', `${row.label} title`).toContain(row.expectLeadingTitle)
      }
      leadingView.unmount()

      const Dock = createAmbientDock(ambientDockCtx(), store)
      const dockView = await mount(React.createElement(Dock, { sessionId: MATTER.sessionId }))
      if (row.expectDockVisible === false) {
        expect(dockView.el.querySelector('[data-testid="dsha-ambient-dock"]'), `${row.label} dock hidden`).toBeNull()
      } else if (row.expectDockText !== undefined) {
        expect(dockView.el.textContent ?? '', `${row.label} dock text`).toContain(row.expectDockText)
      }
      dockView.unmount()
    }
  })

  it('re-renders sidebar leading dot reactively on fromSessionId-only running -> interrupted transition', async () => {
    let active: readonly DispatchRecord[] = [makeDispatch('d-sess', 'running', 'fromSessionId')]
    const store = new CabinetClientStore(async () => Response.json(makeState(active)))
    await store.refresh()

    const Leading = createSeatLeading(store)
    const view = await mount(React.createElement(Leading, { sessionId: MATTER.sessionId }))
    expect(view.el.querySelector(`[data-testid="dsha-matter-leading-${MATTER.matterId}"]`)?.className ?? '').toContain('running')

    active = [makeDispatch('d-sess', 'interrupted', 'fromSessionId')]
    await act(async () => { await store.refresh(true) })
    const after = view.el.querySelector(`[data-testid="dsha-matter-leading-${MATTER.matterId}"]`)
    expect(after?.className ?? '').toContain('warn')
    expect(after?.className ?? '').not.toContain('running')
    expect(after?.getAttribute('title') ?? '').toContain('等待你确认')
    view.unmount()
  })

  it('hides terminal dispatches on the lobby ambient dock and prioritizes waiting over unread', async () => {
    const lobbySnap = makeState([makeDispatch('d-done', 'done'), makeDispatch('d-err', 'error')])
    const lobbyStore = new CabinetClientStore(async () => Response.json(lobbySnap))
    await lobbyStore.refresh()
    const Dock = createAmbientDock(ambientDockCtx(), lobbyStore)
    const lobbyDock = await mount(React.createElement(Dock, { sessionId: PRIMARY_SEAT.currentSessionId }))
    expect(lobbyDock.el.querySelector('[data-testid="dsha-ambient-dock"]')).toBeNull()
    lobbyDock.unmount()

    const unreadWaitingMatter: MatterRecord = {
      ...MATTER,
      lastReplyAt: '2026-12-03T04:00:00Z',
    }
    const uwSnap: CabinetStateSnapshot = {
      ...makeState([makeDispatch('d-wait', 'waiting_approval')]),
      matters: [unreadWaitingMatter],
    }
    const uwStore = new CabinetClientStore(async () => Response.json(uwSnap))
    await uwStore.refresh()
    const Leading = createSeatLeading(uwStore)
    const uwView = await mount(React.createElement(Leading, { sessionId: unreadWaitingMatter.sessionId }))
    const dot = uwView.el.querySelector(`[data-testid="dsha-matter-leading-${unreadWaitingMatter.matterId}"]`)
    expect(dot?.className ?? '').toContain('warn')
    expect(dot?.getAttribute('title') ?? '').toContain('等待你确认')
    uwView.unmount()
  })
})
