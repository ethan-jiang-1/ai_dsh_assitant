// @vitest-environment happy-dom
/**
 * Rung 2 behaviour spec for DSH-Native Final UX (Slices 1-3):
 * - Thin left-sidebar Action Board (`sidebar.workspaces` priority -10) consuming native `useSessions` / `useSessionStatus` / `useWorkspaces`
 * - Bottom utility bar (`sidebar.footer.action`) & safe Brand click interception (expanded vs collapsed rail)
 * - Warm-paper dual surface (`data-dsha-surface`), Matter header back & archive (linked to native `uiWorkspace.archiveSession`)
 * - Single-point alerting (calm Lobby header + `.dsha-collapsed-alert` + clean `ambient-dock`)
 * - Native `ui-user-questions` chip bridge on Lobby Matter Card (`(推荐)` pre-highlighted) & `reused=true` forwarding receipt
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActionBoard, createFooterUtilities, registerActionBoard, type ActionBoardProps } from '../../packages/dsh-smart-assistant/src/client/action-board'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/api'
import { createSafeBrandMark, createSafeBrandName } from '../../packages/dsh-smart-assistant/src/client/brand-and-home'
import { CABINET_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/cabinet-panel'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/chrome/contracts'
import { resetPrimitivesCache } from '../../packages/dsh-smart-assistant/src/client/chrome/primitives'
import { bindClientRequire } from '../../packages/dsh-smart-assistant/src/client/chrome/runtime'
import { createOpenMatterToolView } from '../../packages/dsh-smart-assistant/src/client/matter-cards'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/memory-hub-panel'
import { CABINET_ROUTINES_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/routines-panel'
import { createHeaderUtility, createMatterHeaderBack } from '../../packages/dsh-smart-assistant/src/client/sidebar-slots'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function mount(node: React.ReactElement): { readonly el: HTMLDivElement; unmount: () => void } {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  act(() => { root.render(node) })
  return {
    el,
    unmount: () => { act(() => { root.unmount() }); el.remove() },
  }
}

function makeStatePayload(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    dataDir: '/tmp/cabinet',
    deskDir: '/tmp/desk',
    primarySeatId: 'chief',
    manifest: {
      schemaVersion: 1,
      revision: 3,
      deskDir: '/tmp/desk',
      seats: [
        { id: 'chief', displayName: '私人主理人', roleSummary: '随时吩咐', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
        { id: 'finance', displayName: '财务与数据官', roleSummary: '离线核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#0F7652', currentSessionId: 'sess-fin' },
      ],
    },
    matters: [
      { matterId: 'mtr-wait', title: '周末家庭烧烤', summary: '待定时间', originSessionId: 'sess-chief', sessionId: 'sess-wait', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      { matterId: 'mtr-run', title: 'Q4 海外调研', summary: '查证中', originSessionId: 'sess-chief', sessionId: 'sess-run', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      { matterId: 'mtr-done', title: '11月销售复盘', summary: '已交付', originSessionId: 'sess-chief', sessionId: 'sess-done', status: 'delivered', deliverableState: 'final', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: ['deliverables/sales'] },
      { matterId: 'mtr-arch', title: 'Q3 董事会纪要', summary: '已结束', originSessionId: 'sess-chief', sessionId: 'sess-arch', status: 'archived', createdAt: '2026-12-01T01:00:00Z', updatedAt: '2026-12-02T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
    ],
    conflicts: [{ id: 'c1', targetFile: 'USER.md', existingClaim: '旧', proposedClaim: '新', sourceSessionId: 'sess-chief', untrusted: false, detectedAt: '2026-12-03T01:00:00Z', status: 'pending' }],
    auditTail: [],
    deliverables: [],
    schedulesBySeat: {},
    activeDispatches: [],
    recentDispatches: [],
    memoryProposals: [],
    inboxArrivals: [],
    routines: [],
    ...overrides,
  }
}

beforeEach(() => {
  bindClientRequire((spec: string) => {
    if (spec === 'react') return React
    throw new Error(`unexpected require(${spec})`)
  })
  resetPrimitivesCache()
})

afterEach(() => {
  delete document.documentElement.dataset.dshaSurface
  document.body.innerHTML = ''
})

describe('DSH-Native Final UX (Slices 1-3)', () => {
  it('buckets matters using native useSessionStatus/useWorkspaces, supports rail mode & archived unarchive, and registers priority -10', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()

    const opened: string[] = []
    const unarchived: string[] = []
    const selectedPanels: Array<string | null> = []
    const regDecls: Array<{ name: string; priority?: number; id?: string }> = []

    const ctx: ClientContext = {
      root: {},
      effect: (fn) => fn(),
      slots: {
        inject: (_n, c) => c(),
        register: (d) => { regDecls.push({ name: d.name, ...(typeof d.priority === 'number' ? { priority: d.priority } : {}), ...(typeof d.id === 'string' ? { id: d.id } : {}) }); return () => {} },
      },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: (id) => { selectedPanels.push(id) } },
      uiWorkspace: {
        openSession: (sid) => { opened.push(sid) },
        unarchiveSession: async (sid) => { unarchived.push(sid) },
      },
    }

    registerActionBoard(ctx, store)
    expect(regDecls).toContainEqual({ name: 'sidebar.workspaces', priority: -10 })
    expect(regDecls).toContainEqual({ name: 'sidebar.footer.action', id: 'dsh-smart-assistant.footer-utils' })

    // Native pendingInteraction promotes mtr-wait into 等你拍板 even when matter.status is 'active'
    const nativeStatus = new Map([
      ['sess-wait', { pendingInteraction: { kind: 'question' }, running: false }],
      ['sess-run', { running: true }],
      ['sess-done', { completed: true }],
    ])
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const m = mount(React.createElement(Board, {
      wide: true,
      useSessions: sel => sel({ byId: { 'sess-chief': { id: 'sess-chief', retainedBy: { mainView: 1 } } } }),
      useSessionStatus: sel => sel(nativeStatus),
      useWorkspaces: sel => sel({ archivedSessionIds: ['sess-arch'] }),
      usePanelInfo: sel => sel({ activePanelId: null }),
    }))

    expect(m.el.querySelector('[data-testid="dsha-home-anchor"]')?.className).toContain('active')
    expect(m.el.querySelector('[data-testid="dsha-board-item-mtr-run"]')?.className).not.toContain('selected')
    expect(m.el.querySelector('[data-testid="dsha-board-group-waiting"]')?.textContent).toContain('周末家庭烧烤')
    expect(m.el.querySelector('[data-testid="dsha-board-group-active"]')?.textContent).toContain('Q4 海外调研')
    expect(m.el.querySelector('[data-testid="dsha-board-group-done"]')?.textContent).toContain('11月销售复盘')
    // Archived starts collapsed; expanding and clicking unarchives natively
    expect(m.el.querySelector('[data-testid="dsha-board-item-mtr-arch"]')).toBeNull()
    await act(async () => { (m.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
    const archBtn = m.el.querySelector('[data-testid="dsha-board-item-mtr-arch"]') as HTMLButtonElement
    expect(archBtn).not.toBeNull()
    await act(async () => { archBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(unarchived).toEqual(['sess-arch'])
    expect(opened.at(-1)).toBe('sess-arch')
    m.unmount()

    // Collapsed rail mode renders compact rail controls without crashing
    const mRail = mount(React.createElement(Board, { wide: false }))
    expect(mRail.el.querySelector('[data-testid="dsha-action-board-rail"]')).not.toBeNull()
    expect(mRail.el.querySelector('[data-testid="dsha-home-anchor"]')).not.toBeNull()
    mRail.unmount()

    // Footer utility strip renders Memory (with badge 1), Rules, Team and routes panels cleanly
    const Footer = createFooterUtilities(ctx, store) as React.FC<{ readonly wide?: boolean; readonly usePanelInfo?: ActionBoardProps['usePanelInfo'] }>
    const mFoot = mount(React.createElement(Footer, { wide: true, usePanelInfo: sel => sel({ activePanelId: CABINET_MEMORY_PANEL_ID }) }))
    expect(mFoot.el.querySelector('[data-testid="dsha-footer-memory"]')?.className).toContain('active')
    expect(mFoot.el.querySelector('[data-testid="dsha-nav-memory-badge"]')?.textContent).toBe('1')
    expect(mFoot.el.querySelector('[data-testid="dsha-nav-conflict-badge"]')).toBeNull()
    await act(async () => { (mFoot.el.querySelector('[data-testid="dsha-footer-routines"]') as HTMLButtonElement).click() })
    await act(async () => { (mFoot.el.querySelector('[data-testid="dsha-footer-team"]') as HTMLButtonElement).click() })
    expect(selectedPanels.slice(-2)).toEqual([CABINET_ROUTINES_PANEL_ID, CABINET_PANEL_ID])
    mFoot.unmount()
  })

  it('safe Brand click returns to primary in expanded sidebar but preserves railMark expand click when collapsed', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()

    const opened: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }
    const BrandMark = createSafeBrandMark(ctx, store)
    const BrandName = createSafeBrandName(ctx, store)

    let outerBrandClicks = 0
    const mExpanded = mount(React.createElement('button', { onClick: () => { outerBrandClicks += 1 } },
      React.createElement(BrandMark, { size: 20 }),
      React.createElement(BrandName),
    ))
    await act(async () => { (mExpanded.el.querySelector('[data-testid="dsha-brand-name"]') as HTMLElement).click() })
    await act(async () => { (mExpanded.el.querySelector('.dsha-brand-hit') as HTMLElement).click() })
    expect(outerBrandClicks).toBe(0)
    expect(opened).toEqual(['sess-chief', 'sess-chief'])
    mExpanded.unmount()

    let railExpandClicks = 0
    const mCollapsed = mount(React.createElement('button', { onClick: () => { railExpandClicks += 1 } },
      React.createElement('span', { className: 'SidebarRoot_railMark_abc' }, React.createElement(BrandMark, { size: 24 })),
    ))
    await act(async () => { (mCollapsed.el.querySelector('.dsha-brand-hit') as HTMLElement).click() })
    expect(railExpandClicks).toBe(1)
    mCollapsed.unmount()
  })

  it('Matter header sets warm surface, archives natively via uiWorkspace.archiveSession, and returns to primary', async () => {
    const posts: unknown[] = []
    const fetchFn: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body ?? '{}')))
        return Response.json({ ok: true, matter: { ...makeStatePayload().matters[2], status: 'archived' } })
      }
      return Response.json(makeStatePayload())
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()

    const archivedNative: string[] = []
    const opened: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: {
        openSession: (sid) => { opened.push(sid) },
        archiveSession: async (sid) => { archivedNative.push(sid) },
      },
    }

    const Back = createMatterHeaderBack(ctx, store)
    const Util = createHeaderUtility(ctx, store)

    // Lobby sets data-dsha-surface="lobby" and Back returns null
    const mBackLobby = mount(React.createElement(Back, { sessionId: 'sess-chief' }))
    expect(mBackLobby.el.textContent).toBe('')
    mBackLobby.unmount()
    const mUtilLobby = mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    expect(document.documentElement.dataset.dshaSurface).toBe('lobby')
    mUtilLobby.unmount()

    // Matter sets data-dsha-surface="matter" and clicking Archive runs closeMatter + native archiveSession + returns to primary
    const mUtilMatter = mount(React.createElement(Util, { sessionId: 'sess-done' }))
    expect(document.documentElement.dataset.dshaSurface).toBe('matter')
    const archBtn = mUtilMatter.el.querySelector('[data-testid="dsha-header-archive-matter"]') as HTMLButtonElement
    expect(archBtn).not.toBeNull()
    await act(async () => { archBtn.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    expect(posts).toEqual([{ action: 'close-and-archive', matterId: 'mtr-done' }])
    expect(archivedNative).toEqual(['sess-done'])
    expect(opened.at(-1)).toBe('sess-chief')
    mUtilMatter.unmount()
  })

  it('bridges native userQuestions projection chips ((推荐) pre-highlighted) and reused=true receipts on Lobby Matter Card', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()

    const answerSpy = vi.fn().mockResolvedValue({ ok: true })
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => fn(),
      uiWorkspace: { openSession: () => {} },
      sessions: {
        binding: (sid) => sid === 'sess-wait' ? {
          session: {
            projections: {
              faceOf: (name) => name === 'userQuestions' ? {
                getSnapshot: () => ({
                  active: [{
                    callId: 'call-uq-1',
                    state: 'continued',
                    questions: [{
                      id: 'q-time',
                      question: '活动时间定在哪天？',
                      options: [{ label: '周六 17:00（推荐）' }, { label: '周日 16:00' }],
                    }],
                  }],
                }),
                subscribe: () => () => {},
              } : { getSnapshot: () => undefined, subscribe: () => () => {} },
            },
          },
        } : undefined,
      },
      remote: { userQuestions: { answer: answerSpy } },
    }

    const Card = createOpenMatterToolView(ctx, store)
    const m = mount(React.createElement(Card, {
      callId: 'c1',
      toolName: 'cabinet_open_matter',
      phase: 'result',
      block: {
        kind: 'tool-result',
        call: { name: 'cabinet_open_matter', argsRaw: '{}' },
        content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤]' }],
      },
    }))

    expect(m.el.querySelector('[data-testid="dsha-matter-card-uq-call-uq-1"]')).not.toBeNull()
    const opts = [...m.el.querySelectorAll('[data-testid="dsha-matter-card-uq-opt-q-time"]')] as HTMLButtonElement[]
    expect(opts).toHaveLength(2)
    expect(opts[0]?.className).toContain('selected')
    expect(opts[0]?.textContent).toContain('推荐')
    // Switch to option 2 and submit via native remote.userQuestions.answer
    await act(async () => { opts[1]!.click() })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-matter-card-uq-confirm-call-uq-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(answerSpy).toHaveBeenCalledWith('sess-wait', 'call-uq-1', {
      answers: [{ id: 'q-time', selected: ['周日 16:00'] }],
    })
    m.unmount()

    // Reused receipt card shows「已同步更新」
    const mReused = mount(React.createElement(Card, {
      callId: 'c2',
      toolName: 'cabinet_open_matter',
      phase: 'result',
      block: {
        kind: 'tool-result',
        call: { name: 'cabinet_open_matter', argsRaw: '{}' },
        content: [{ type: 'text', text: '[cabinet_open_matter ok | reused=true | matterId=mtr-run | sessionId=sess-run | title=Q4 海外调研]' }],
      },
    }))
    expect(mReused.el.textContent).toContain('已同步更新')
    mReused.unmount()
  })
})
