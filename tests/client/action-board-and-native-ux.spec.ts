// @vitest-environment happy-dom
/**
 * Rung 2 behaviour spec for DSH-Native Final UX (Slices 1-3):
 * - Thin left-sidebar Action Board (`sidebar.workspaces` priority -10)
 *   consuming native `useSessions` / `useSessionStatus` / `useWorkspaces`
 * - Bottom utility bar (`sidebar.footer.action`) & safe Brand click interception (expanded vs collapsed rail)
 * - Warm-paper dual surface (`data-dsha-surface`), Matter header back & archive (linked to native `uiWorkspace.archiveSession`)
 * - Single-point alerting (calm Lobby header + `.dsha-collapsed-alert` + clean `ambient-dock`)
 * - Native `ui-user-questions` chip bridge on Lobby Matter Card (`(推荐)` pre-highlighted) & `reused=true` forwarding receipt
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'lightningcss'
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { classifyMatterForBoard, createActionBoard, createFooterUtilities, registerActionBoard, type ActionBoardProps } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { createHomeRedirectPanel, createSafeBrandMark, createSafeBrandName, registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/board/brand-and-home'
import { CABINET_PANEL_ID, createCabinetPanel } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { clearCabinetToast, registerToastOverlay, showCabinetToast } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { canOpenDispatchDeliverable, fmtLocalDateTime, lobbyAwaitingTotals, matterDeliverableDirs, matterView } from '../../packages/dsh-smart-assistant/src/client/contract/cards'
import { provideOptionalService } from '../../packages/dsh-smart-assistant/src/client/contract/runtime'
import { safeOpenSession } from '../../packages/dsh-smart-assistant/src/client/contract/navigation'
import { createCabinetAskToolView, createMatterTurnTail, createOpenMatterToolView } from '../../packages/dsh-smart-assistant/src/client/conversation/matter-cards'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { createReaderTabBody, createReaderTabTitle, openDeliverableInReader } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'
import { buildReaderViewProps } from '../../packages/dsh-smart-assistant/src/client/reader/reader-model'
import { SourceLinkedReader } from '../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { createRoutinesPanel, CABINET_ROUTINES_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'
import { createProgressView } from '../../packages/dsh-smart-assistant/src/client/conversation/session-views'
import { createHeaderUtility, createHeroSeatChip, createMatterHeaderBack, tierLabel } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import { installThemeVars } from '../../packages/dsh-smart-assistant/src/client/contract/theme'
import convStyles from '../../packages/dsh-smart-assistant/src/client/conversation/conversation.module.css'

const primMockState = vi.hoisted(() => ({
  toastImpl: undefined as ((props: {
    readonly text: string
    readonly actions?: readonly { readonly label: string; readonly onClick: () => void }[]
    readonly onDone?: () => void
  }) => React.ReactElement) | undefined,
}))

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const stub = Object.fromEntries(Object.keys(actual).map(k => [k, undefined]))
  return {
    ...stub,
    get Toast() {
      return primMockState.toastImpl
    },
  }
})

function compileClientModuleCss(relPath: string): { readonly css: string; readonly exports: Readonly<Record<string, string>> } {
  const code = readFileSync(join(process.cwd(), 'packages', 'dsh-smart-assistant', 'src', 'client', relPath))
  const res = transform({
    filename: `src/client/${relPath}`,
    code,
    ...(relPath.endsWith('.module.css') ? { cssModules: { pattern: 'dsha-[hash]_[local]' } } : {}),
    minify: true,
  })
  const exports: Record<string, string> = {}
  for (const [k, v] of Object.entries(res.exports ?? {})) exports[k] = v.name
  return { css: res.code.toString(), exports }
}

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
  primMockState.toastImpl = (props: {
    readonly text: string
    readonly actions?: readonly { readonly label: string; readonly onClick: () => void }[]
    readonly onDone?: () => void
  }) =>
    React.createElement('div', { 'data-testid': 'toast' }, props.text,
      ...(props.actions ?? []).map((a, i) => React.createElement('button', {
        key: String(i),
        type: 'button',
        'data-testid': 'toast-action',
        onClick: () => { props.onDone?.(); a.onClick() },
      }, a.label)))
})

afterEach(() => {
  delete document.documentElement.dataset.dshaSurface
  document.body.innerHTML = ''
})

function parseBodyJson(init?: RequestInit): Record<string, unknown> {
  const raw = typeof init?.body === 'string' ? init.body : '{}'
  return JSON.parse(raw) as Record<string, unknown>
}

function setInputValue(el: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function fireKey(init: KeyboardEventInit): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  window.dispatchEvent(ev)
  return ev
}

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
      effect: fn => fn(),
      slots: {
        inject: (_n, c) => c(),
        register: (d) => { regDecls.push({ name: d.name, ...(typeof d.priority === 'number' ? { priority: d.priority } : {}), ...(typeof d.id === 'string' ? { id: d.id } : {}) }); return () => {} },
      },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id) => { selectedPanels.push(id) },
      },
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
      ['sess-wait', { pendingInteraction: { kind: 'question' }, running: false, completionUnread: false }],
      ['sess-run', { running: true, pendingInteraction: undefined, completionUnread: false }],
      ['sess-done', { running: false, pendingInteraction: undefined, completionUnread: false }],
    ])
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const m = mount(React.createElement(Board, {
      wide: true,
      useSessions: sel => sel({ byId: { 'sess-chief': { id: 'sess-chief', retainedBy: { mainView: 1 } }, 'sess-arch': { id: 'sess-arch' } } }),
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
      effect: fn => fn(),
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
    await act(async () => { (mExpanded.el.querySelector('[data-dsha-brand-hit]') as HTMLElement).click() })
    expect(outerBrandClicks).toBe(0)
    expect(opened).toEqual(['sess-chief', 'sess-chief'])
    mExpanded.unmount()

    let railExpandClicks = 0
    const mCollapsed = mount(React.createElement('button', { onClick: () => { railExpandClicks += 1 } },
      React.createElement('span', { className: 'SidebarRoot_railMark_abc' }, React.createElement(BrandMark, { size: 24 })),
    ))
    await act(async () => { (mCollapsed.el.querySelector('[data-dsha-brand-hit]') as HTMLElement).click() })
    expect(railExpandClicks).toBe(1)
    mCollapsed.unmount()
  })

  it('Matter header sets warm surface, archives natively via uiWorkspace.archiveSession, and returns to primary', async () => {
    const posts: unknown[] = []
    const fetchFn: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        posts.push(parseBodyJson(init))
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
      effect: fn => fn(),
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
      effect: fn => fn(),
      uiWorkspace: { openSession: () => {} },
      sessions: {
        binding: sid => sid === 'sess-wait' ? {
          session: {
            projections: {
              faceOf: name => name === 'userQuestions' ? {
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

    const Tail = createMatterTurnTail(ctx, store)
    const turnChat = (sel: (snap: unknown) => unknown) => sel({
      locations: { getTurn: () => ['k1'] },
      nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤]' }] } } }]]),
    })
    const m = mount(React.createElement(Tail, { turn: 1, seq: 1, useChat: turnChat as never }))

    expect(m.el.querySelector('[data-testid="dsha-turn-matter-uq-call-uq-1"]')).not.toBeNull()
    const opts = [...m.el.querySelectorAll('[data-testid="dsha-turn-matter-uq-opt-q-time"]')] as HTMLButtonElement[]
    expect(opts).toHaveLength(2)
    expect(opts[0]?.className).toContain('selected')
    expect(opts[0]?.textContent).toContain('推荐')
    // Switch to option 2 and submit via native remote.userQuestions.answer
    await act(async () => { opts[1]!.click() })
    await act(async () => { (m.el.querySelector('[data-testid="dsha-turn-matter-uq-confirm-call-uq-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(answerSpy).toHaveBeenCalledWith('sess-wait', 'call-uq-1', {
      answers: [{ id: 'q-time', selected: ['周日 16:00'] }],
    })
    m.unmount()

    // Reused receipt card shows「已同步更新」and toolview stays compact single-line (BUG-229)
    const mReused = mount(React.createElement(Tail, {
      turn: 1,
      seq: 2,
      useChat: ((sel: (snap: unknown) => unknown) => sel({
        locations: { getTurn: () => ['k2'] },
        nodes: new Map([['k2', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | reused=true | matterId=mtr-run | sessionId=sess-run | title=Q4 海外调研]' }] } } }]]),
      })) as never,
    }))
    expect(mReused.el.textContent).toContain('已同步更新')
    mReused.unmount()

    const ToolView = createOpenMatterToolView(ctx, store)
    const mTool = mount(React.createElement(ToolView, {
      callId: 'c1', toolName: 'cabinet_open_matter', phase: 'result',
      block: { kind: 'tool-result', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤]' }] },
    }))
    expect(mTool.el.querySelector('[data-dsha-matter-card]')).toBeNull()
    expect(mTool.el.querySelector('[data-testid="dsha-matter-tool-mtr-wait"]')?.textContent).toContain('周末家庭烧烤')
    mTool.unmount()
  })

  it('A8a/A8b/A8c: needs_choice never renders a ghost Matter card; normal and reused receipts stay unchanged', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()
    const opened: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }

    const needsChoiceText = '[cabinet_open_matter needs_choice | candidates=2]\n- mtr-wait | 周末家庭烧烤 | active | 2026-12-03T02:00:00Z\n- mtr-run | Q4 海外调研 | active | 2026-12-03T02:00:00Z'
    const reusedText = '[cabinet_open_matter ok | reused=true | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤（川菜）]'

    // A8a: a turn containing needs_choice + a reused receipt renders only the reused card.
    const Tail = createMatterTurnTail(ctx, store)
    const turnChat = (sel: (snap: unknown) => unknown) => sel({
      locations: { getTurn: () => ['k-gate', 'k-reused'] },
      nodes: new Map([
        ['k-gate', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: needsChoiceText }] } } }],
        ['k-reused', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: reusedText }] } } }],
      ]),
    })
    const tail = mount(React.createElement(Tail, { turn: 1, seq: 1, useChat: turnChat as never }))
    const cards = tail.el.querySelectorAll('[data-dsha-matter-card]')
    expect(cards).toHaveLength(1)
    expect(tail.el.textContent).toContain('周末家庭烧烤')
    expect(tail.el.textContent).toContain('已同步更新')
    expect(tail.el.textContent).not.toContain('核对已有事项')
    tail.unmount()

    // A8b: the toolview renders one ledger-check line, no card and no expand affordance.
    const ToolView = createOpenMatterToolView(ctx, store)
    const tool = mount(React.createElement(ToolView, {
      callId: 'c-gate', toolName: 'cabinet_open_matter', phase: 'result',
      block: { kind: 'tool-result', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: needsChoiceText }] },
    }))
    expect(tool.el.querySelector('[data-testid="dsha-matter-tool-needs-choice"]')).not.toBeNull()
    expect(tool.el.textContent).toContain('核对已有事项')
    expect(tool.el.textContent).toContain('2')
    expect(tool.el.querySelector('[data-dsha-matter-card]')).toBeNull()
    expect(tool.el.querySelector('[data-testid^="dsha-matter-tool-open-"]')).toBeNull()
    tool.unmount()

    // A8c: normal creation and reused receipts keep today's one-line toolview.
    const normal = mount(React.createElement(ToolView, {
      callId: 'c-new', toolName: 'cabinet_open_matter', phase: 'result',
      block: { kind: 'tool-result', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-run | sessionId=sess-run | title=Q4 海外调研]' }] },
    }))
    expect(normal.el.textContent).toContain('Q4 海外调研')
    expect(normal.el.querySelector('[data-testid="dsha-matter-tool-open-mtr-run"]')).not.toBeNull()
    normal.unmount()

    const reused = mount(React.createElement(ToolView, {
      callId: 'c-reused', toolName: 'cabinet_open_matter', phase: 'result',
      block: { kind: 'tool-result', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: reusedText }] },
    }))
    expect(reused.el.textContent).toContain('已同步更新')
    expect(reused.el.textContent).toContain('周末家庭烧烤')
    reused.unmount()
  })

  it('BUG-210/213/214/217: deduplicates matter header & archive button, exposes +N rail overflow, collapsed matter alert, and non-occluding badge CSS', async () => {
    const manyMatters = Array.from({ length: 8 }, (_, idx) => ({
      matterId: `mtr-${String(idx + 1)}`,
      title: `事项 ${String(idx + 1)}`,
      summary: '摘要',
      originSessionId: 'sess-chief',
      sessionId: `sess-m-${String(idx + 1)}`,
      status: idx < 2 ? 'pending_confirm' : 'active',
      createdAt: '2026-12-03T01:00:00Z',
      updatedAt: '2026-12-03T02:00:00Z',
      linkedDispatchIds: [],
      deliverableDirs: [],
      ...(idx < 2 ? { pendingItems: [{ id: `p-${String(idx)}`, label: '待定', source: 'deliverable' }] } : {}),
    }))
    const posts: unknown[] = []
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        posts.push(parseBodyJson(init))
        return Response.json({ ok: true, matter: { ...manyMatters[0], status: 'archived' } })
      }
      return Response.json(makeStatePayload({ matters: manyMatters }))
    })
    await store.refresh()

    let expanded = 0
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {}, archiveSession: async () => {} },
    }
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    // BUG-214: >6 matters renders +2 overflow button that calls expandSidebar()
    const mRailMany = mount(React.createElement(Board, { wide: false, expandSidebar: () => { expanded += 1 } }))
    const overflowBtn = mRailMany.el.querySelector('[data-testid="dsha-rail-overflow"]') as HTMLButtonElement
    expect(overflowBtn?.textContent).toBe('+2')
    // BUG-431: the expand affordance sits above the fold (right after the home anchor), not after the last item.
    const rail = mRailMany.el.querySelector('[data-testid="dsha-action-board-rail"]') as HTMLDivElement
    expect(rail.children[0]?.getAttribute('data-testid')).toBe('dsha-home-anchor')
    expect(rail.children[1]?.getAttribute('data-testid')).toBe('dsha-rail-overflow')
    await act(async () => { overflowBtn.click() })
    expect(expanded).toBe(1)
    mRailMany.unmount()

    // Complementary case: <=6 matters renders no overflow button
    const storeFew = new CabinetClientStore(async () => Response.json(makeStatePayload({ matters: manyMatters.slice(0, 6) })))
    await storeFew.refresh()
    const BoardFew = createActionBoard(ctx, storeFew) as React.FC<ActionBoardProps>
    const mRailFew = mount(React.createElement(BoardFew, { wide: false }))
    expect(mRailFew.el.querySelector('[data-testid="dsha-rail-overflow"]')).toBeNull()
    mRailFew.unmount()

    // BUG-210 & BUG-214: Matter header omits redundant 我的幕僚, keeps collapsed alert for OTHER waiting matters, omits when none
    const Util = createHeaderUtility(ctx, store)
    const mMatHdr = mount(React.createElement(Util, { sessionId: 'sess-m-1' }))
    expect(mMatHdr.el.querySelector('[data-testid="dsha-header-cabinet-btn"]')).toBeNull()
    expect(mMatHdr.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')?.textContent).toContain('1')
    mMatHdr.unmount()

    const storeSingleWait = new CabinetClientStore(async () => Response.json(makeStatePayload({ matters: [manyMatters[0]] })))
    await storeSingleWait.refresh()
    const UtilSingle = createHeaderUtility(ctx, storeSingleWait)
    const mMatSingle = mount(React.createElement(UtilSingle, { sessionId: 'sess-m-1' }))
    expect(mMatSingle.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')).toBeNull()
    mMatSingle.unmount()

    // BUG-217: Matter ProgressView removes duplicate archive button dsha-view-close-matter
    const Progress = createProgressView(ctx, store)
    const mProg = mount(React.createElement(Progress, { sessionId: 'sess-m-1' }))
    expect(mProg.el.querySelector('[data-testid="dsha-view-close-matter"]')).toBeNull()
    mProg.unmount()

    // BUG-213: shared.module.css anchors .navBadge outside the 15x15 icon (left:100%, never right:-6px)
    const sharedMod = compileClientModuleCss('contract/shared.module.css')
    const boardMod = compileClientModuleCss('board/board.module.css')
    expect(sharedMod.css).toMatch(new RegExp(`\\.${sharedMod.exports.navBadge}\\{[^}]*top:-5px;left:100%`))
    expect(boardMod.css).toContain(`.${boardMod.exports.railOverflow}{`)
  })

  it('BUG-209 & BUG-211: embeds pendingItems inside Matter ProgressView, routes header badge click, syncs reopenMatter, and catches unknown sessions', async () => {
    const matterPosts: unknown[] = []
    const matters = [
      { matterId: 'mtr-pend', title: 'BBQ 筹备', summary: '待拍板', originSessionId: 'sess-chief', sessionId: 'sess-pend', status: 'pending_confirm', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [], pendingItems: [{ id: 'pi-1', label: '预算上限', source: 'deliverable' }] },
      { matterId: 'mtr-clean', title: '无待办事项', summary: '推进中', originSessionId: 'sess-chief', sessionId: 'sess-clean', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      { matterId: 'mtr-arch-ok', title: '可恢复归档', summary: '旧事', originSessionId: 'sess-chief', sessionId: 'sess-arch-ok', status: 'archived', createdAt: '2026-12-01T01:00:00Z', updatedAt: '2026-12-02T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      { matterId: 'mtr-missing', title: '缺失会话事项', summary: '孤儿', originSessionId: 'sess-chief', sessionId: 'sess-missing', status: 'active', createdAt: '2026-12-01T01:00:00Z', updatedAt: '2026-12-02T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
    ]
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        const body = parseBodyJson(init) as { action?: string; matterId?: string }
        matterPosts.push(body)
        if (body.action === 'reopen') {
          const updated = matters.map(m => m.matterId === body.matterId ? { ...m, status: 'active' } : m)
          return Response.json({ ok: true, matter: updated.find(m => m.matterId === body.matterId), matters: updated })
        }
        return Response.json({ ok: true, matter: matters[0], matters })
      }
      return Response.json(makeStatePayload({ matters }))
    })
    await store.refresh()

    const unarchived: string[] = []
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: {
        openSession: (sid) => { if (sid === 'sess-missing') throw new Error(`sessions.retain: unknown session ${sid}`) },
        unarchiveSession: async (sid) => { unarchived.push(sid) },
      },
    }

    // BUG-209: ProgressView renders pendingItems inside Matter and complementary clean matter renders none
    const Progress = createProgressView(ctx, store)
    const mProgPend = mount(React.createElement(Progress, { sessionId: 'sess-pend' }))
    expect(mProgPend.el.querySelector('[data-testid="dsha-view-pending-mtr-pend"]')).not.toBeNull()
    await act(async () => { (mProgPend.el.querySelector('[data-testid="dsha-view-pending-all-mtr-pend"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(matterPosts).toContainEqual({ action: 'answer-pending', matterId: 'mtr-pend' })
    mProgPend.unmount()

    const mProgClean = mount(React.createElement(Progress, { sessionId: 'sess-clean' }))
    expect(mProgClean.el.querySelector('[data-testid="dsha-view-pending-mtr-clean"]')).toBeNull()
    mProgClean.unmount()

    // BUG-209: clickable header badge switches to 进展与成果 tab
    let tabClicked = 0
    const fakeTab = document.createElement('button')
    fakeTab.setAttribute('role', 'tab')
    fakeTab.textContent = '进展与成果'
    fakeTab.addEventListener('click', () => { tabClicked += 1 })
    document.body.appendChild(fakeTab)
    const Util = createHeaderUtility(ctx, store)
    const mUtil = mount(React.createElement(Util, { sessionId: 'sess-pend' }))
    const tagBtn = mUtil.el.querySelector('[data-testid="dsha-header-matter-tag"]') as HTMLButtonElement
    expect(tagBtn.tagName).toBe('BUTTON')
    await act(async () => { tagBtn.click() })
    expect(tabClicked).toBe(1)
    mUtil.unmount()

    // BUG-211: archived click calls unarchiveSession + reopenMatter; missing session is caught without reopenMatter
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const mBoard = mount(React.createElement(Board, { wide: true, useWorkspaces: sel => sel({ archivedSessionIds: ['sess-arch-ok'] }) }))
    await act(async () => { (mBoard.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
    await act(async () => { (mBoard.el.querySelector('[data-testid="dsha-board-item-mtr-arch-ok"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(unarchived).toEqual(['sess-arch-ok'])
    expect(matterPosts).toContainEqual({ action: 'reopen', matterId: 'mtr-arch-ok' })

    const postsBeforeMissing = matterPosts.length
    await act(async () => { (mBoard.el.querySelector('[data-testid="dsha-board-item-mtr-missing"]') as HTMLButtonElement).click() })
    expect(matterPosts.length).toBe(postsBeforeMissing)
    mBoard.unmount()
  })

  it('BUG-212 & BUG-218: intercepts Alt+Meta+N shortcut toward primary assistant with cleanup, and highlights Team footer button in 1v1 specialist session', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()

    const opened: string[] = []
    const effectCleanups: Array<() => void> = []
    let mountedSid: string | undefined = 'sess-fin'
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const clean = fn(); if (typeof clean === 'function') effectCleanups.push(clean); return clean },
      slots: { inject: (_n, c) => c(), register: () => () => {} },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => mountedSid, subscribe: () => () => {} }, openTab: () => {} },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }

    // BUG-212: Alt+Meta+N prevented + routed to primary assistant; after cleanup it is no longer intercepted
    registerBrandAndHome(ctx, store)
    const composer = document.createElement('textarea')
    document.body.appendChild(composer)
    const ev1 = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(ev1)
    expect(ev1.defaultPrevented).toBe(true)
    expect(opened.at(-1)).toBe('sess-chief')

    for (const clean of effectCleanups) clean()
    const ev2 = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(ev2)
    expect(ev2.defaultPrevented).toBe(false)

    // BUG-218: 1v1 specialist session highlights 幕僚 footer button; primary session does not
    const Footer = createFooterUtilities(ctx, store) as React.FC<{ readonly wide?: boolean; readonly sessionId?: string }>
    const mSpec = mount(React.createElement(Footer, { wide: true, sessionId: 'sess-fin' }))
    expect(mSpec.el.querySelector('[data-testid="dsha-footer-team"]')?.className).toContain('active')
    mSpec.unmount()

    mountedSid = 'sess-chief'
    const mPri = mount(React.createElement(Footer, { wide: true, sessionId: 'sess-chief' }))
    expect(mPri.el.querySelector('[data-testid="dsha-footer-team"]')?.className).not.toContain('active')
    mPri.unmount()
  })

  it('BUG-215: eliminates legacy brand & engineering jargon across Team panel, 1v1 hero, empty reader, and redirect panel', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload({ seatBlankById: { chief: false, finance: true } })))
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {} },
    }
    const checkClean = (text: string) => {
      for (const bad of ['高管幕僚台', 'SEALED', 'COORD', 'EXT', '进入主对话', '客厅', '幕僚与档案', '独立专席', '本专事幕僚交接轨', '右栏透视专席']) {
        expect(text).not.toContain(bad)
      }
    }
    const Panel = createCabinetPanel(ctx, store)
    const mPanel = mount(React.createElement(Panel))
    checkClean(mPanel.el.textContent ?? '')
    expect(mPanel.el.textContent).toContain('离线核算 · 断网隔离')
    expect(mPanel.el.textContent).toContain('回到主场对话')
    mPanel.unmount()

    const Hero = createHeroSeatChip(ctx, store) as React.FC<{ readonly sessionId?: string }>
    const mHeroSpec = mount(React.createElement(Hero, { sessionId: 'sess-fin' }))
    checkClean(mHeroSpec.el.textContent ?? '')
    expect(mHeroSpec.el.textContent).toContain('← 私人主理人')
    mHeroSpec.unmount()

    const Reader = createReaderTabBody(store, () => {})
    const mReader = mount(React.createElement(Reader, { useTabInfo: () => ({ sidebar: { expanded: true, fullscreen: false }, panel: { id: 'right' }, tab: { id: 't1', kind: 'cabinetReader', contentId: 'e', visible: true, navigation: { revision: 1 }, actions: { close: () => {}, openTab: () => {} } } }) }))
    checkClean(mReader.el.textContent ?? '')
    expect(mReader.el.textContent).toContain('打开我的幕僚')
    mReader.unmount()

    const Redir = createHomeRedirectPanel(ctx, store)
    const mRedir = mount(React.createElement(Redir))
    checkClean(mRedir.el.textContent ?? '')
    expect(mRedir.el.textContent).toContain('立即回到主理人对话')
    mRedir.unmount()
  })

  it('BUG-223/228/234/235: locks primary seat controls, passes stopActivity & surfaces archive error, aligns pendingQuestion view, and retains activeDispatches > 10', async () => {
    const archiveCalls: Array<{ sid: string; opts?: unknown }> = []
    let failArchive = false
    const dispatches = Array.from({ length: 12 }, (_, idx) => ({
      dispatchId: `dsp-${String(idx + 1)}`,
      fromSeatId: 'chief',
      fromSessionId: 'sess-chief',
      toSeatId: 'finance',
      toDisplayName: '财务与数据官',
      title: `任务 ${String(idx + 1)}`,
      status: idx === 0 ? 'running' as const : 'done' as const,
      queuedAt: `2026-12-03T0${String(idx % 10)}:00:00Z`,
    }))
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        return Response.json({ ok: true, matter: { ...makeStatePayload().matters[2], status: 'archived' } })
      }
      return Response.json(makeStatePayload({
        matters: [
          { matterId: 'mtr-pq', title: '待回答事项', summary: '询问', originSessionId: 'sess-chief', sessionId: 'sess-pq', status: 'turned', pendingQuestion: true, createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
          ...makeStatePayload().matters,
        ],
        activeDispatches: [dispatches[0]],
        recentDispatches: dispatches.slice(2).reverse(),
      }))
    })
    await store.refresh()

    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: {
        openSession: () => {},
        archiveSession: async (sid, opts) => {
          archiveCalls.push({ sid, opts })
          if (failArchive) throw new Error('workspace/session-active')
        },
      },
    }

    // BUG-234: matterView & Hero show warn「待你回答」when pendingQuestion === true and pendingItems is empty
    const Hero = createHeroSeatChip(ctx, store) as React.FC<{ readonly sessionId?: string }>
    const mHeroPq = mount(React.createElement(Hero, { sessionId: 'sess-pq' }))
    const pqTag = mHeroPq.el.querySelector('[data-testid="dsha-hero-matter-status"]')
    expect(pqTag?.textContent).toBe('待你回答')
    expect(pqTag?.className).toContain('warn')
    mHeroPq.unmount()

    // BUG-228: header archive passes { stopActivity: true } and surfaces failure instead of swallowing
    const Util = createHeaderUtility(ctx, store)
    const mUtil = mount(React.createElement(Util, { sessionId: 'sess-pq' }))
    await act(async () => { (mUtil.el.querySelector('[data-testid="dsha-header-archive-matter"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(archiveCalls[0]).toEqual({ sid: 'sess-pq', opts: { stopActivity: true } })
    failArchive = true
    await act(async () => { (mUtil.el.querySelector('[data-testid="dsha-header-archive-matter"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(archiveCalls).toHaveLength(2)
    mUtil.unmount()

    // BUG-235: ProgressView includes activeDispatches[0] even when recentDispatches holds 10 newer finished items
    const Progress = createProgressView(ctx, store)
    const mProg = mount(React.createElement(Progress, { sessionId: 'sess-chief' }))
    expect(mProg.el.querySelector('[data-testid="dsha-view-dispatch-dsp-1"]')).not.toBeNull()
    expect(mProg.el.querySelectorAll('[data-testid^="dsha-view-dispatch-"]')).toHaveLength(11)
    mProg.unmount()

    // BUG-223: editing primary seat disables tier & canDispatch controls
    const Panel = createCabinetPanel(ctx, store)
    const mPanel = mount(React.createElement(Panel))
    await act(async () => { (mPanel.el.querySelector('[data-testid="dsha-seat-more-chief"] button') as HTMLButtonElement).click() })
    const editItem = [...document.querySelectorAll('[role="menuitem"]')].find(el => el.textContent?.includes('编辑席位')) as HTMLButtonElement
    expect(editItem).toBeDefined()
    await act(async () => { editItem.click() })
    const tierSelect = mPanel.el.querySelector('[data-testid="dsha-seat-form"] select') as HTMLSelectElement
    const dispatchCheckbox = mPanel.el.querySelector('[data-testid="dsha-seat-form"] input[type="checkbox"]') as HTMLInputElement
    expect(tierSelect.disabled).toBe(true)
    expect(dispatchCheckbox.disabled).toBe(true)
    mPanel.unmount()
  })

  it('BUG-219/220/225: reads unmounted userQuestions from sessions.list, handles multiSelect/custom/RemoteResult errors, surfaces topics+search, and guards KeyN modal', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload({ primaryTopicSessionIds: ['sess-topic-1'] })))
    await store.refresh()

    let answerResp: { ok: boolean; value?: boolean; error?: { message: string } } = { ok: false, error: { message: '已超时排队失败' } }
    const answerSpy = vi.fn().mockImplementation(async () => answerResp)
    const opened: string[] = []
    let listListener: (() => void) | undefined
    const listSnapshot = {
      projectionsBySession: {
        'sess-wait': {
          values: {
            userQuestions: {
              active: [{
                callId: 'call-unmounted',
                state: 'continued',
                questions: [
                  { id: 'q-multi', question: '多选嘉宾', multiSelect: true, options: [{ label: '张三（推荐）' }, { label: '李四' }] },
                  { id: 'q-free', question: '补充备注' },
                ],
              }],
            },
          },
        },
      },
    }
    const cleanups: Array<() => void> = []
    let toastEl: ReturnType<typeof mount> | undefined
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const c = fn(); if (typeof c === 'function') cleanups.push(c); return c },
      slots: {
        inject: (_n, c) => c(),
        register: (_d, comp) => { if (!toastEl) toastEl = mount(React.createElement(comp as () => React.ReactElement)); return () => {} },
      },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
      sessions: {
        binding: () => undefined,
        list: { getSnapshot: () => listSnapshot, subscribe: (fn) => { listListener = fn; return () => { listListener = undefined } } },
      },
      remote: { userQuestions: { answer: answerSpy } },
    }
    registerToastOverlay(ctx)

    // BUG-219: unmounted sessions.list projection + multiSelect + custom input + RemoteResult { ok: false } toast
    const Tail = createMatterTurnTail(ctx, store)
    const mTail = mount(React.createElement(Tail, {
      turn: 1,
      seq: 1,
      useChat: ((sel: (snap: unknown) => unknown) => sel({
        locations: { getTurn: () => ['k1'] },
        nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤]' }] } } }]]),
      })) as never,
    }))
    expect(mTail.el.querySelector('[data-testid="dsha-turn-matter-uq-call-unmounted"]')).not.toBeNull()
    const multiOpts = [...mTail.el.querySelectorAll('[data-testid="dsha-turn-matter-uq-opt-q-multi"]')] as HTMLButtonElement[]
    await act(async () => { multiOpts[1]!.click() })
    const customInput = mTail.el.querySelector('[data-testid="dsha-turn-matter-uq-custom-q-free"]') as HTMLInputElement
    expect(customInput).not.toBeNull()
    await act(async () => { setInputValue(customInput, '带投影仪') })
    await act(async () => { (mTail.el.querySelector('[data-testid="dsha-turn-matter-uq-confirm-call-unmounted"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(answerSpy).toHaveBeenCalledWith('sess-wait', 'call-unmounted', {
      answers: [
        { id: 'q-multi', selected: ['张三（推荐）', '李四'] },
        { id: 'q-free', selected: [], custom: '带投影仪' },
      ],
    })
    expect(document.body.textContent).toContain('已超时排队失败')
    answerResp = { ok: true, value: true }
    expect(typeof listListener).toBe('function')
    mTail.unmount()

    // BUG-220: topic sessions visible + Alt+Cmd+K expands & filters ActionBoard
    let expanded = 0
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const mBoard = mount(React.createElement(Board, {
      wide: true,
      expandSidebar: () => { expanded += 1 },
      useSessions: sel => sel({ byId: { 'sess-chief': { id: 'sess-chief', retainedBy: { mainView: 1 } }, 'sess-topic-1': { id: 'sess-topic-1', displayTitle: '跨境税务分话题' } } }),
      usePanelInfo: sel => sel({ activePanelId: null }),
    }))
    expect(mBoard.el.querySelector('[data-testid="dsha-board-topic-sess-topic-1"]')?.textContent).toContain('跨境税务分话题')

    // BUG-225: Alt+Cmd+N ignores when modal is open; Alt+Cmd+K opens search box
    registerBrandAndHome(ctx, store)
    const dlg = document.createElement('div')
    dlg.setAttribute('role', 'dialog')
    document.body.appendChild(dlg)
    const evModalN = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(evModalN)
    expect(evModalN.defaultPrevented).toBe(false)
    expect(opened).toEqual([])
    dlg.remove()

    const evSearchK = new KeyboardEvent('keydown', { code: 'KeyK', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    await act(async () => { window.dispatchEvent(evSearchK) })
    expect(evSearchK.defaultPrevented).toBe(true)
    const searchInput = mBoard.el.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
    expect(searchInput).not.toBeNull()
    await act(async () => { setInputValue(searchInput, '跨境税务') })
    expect(mBoard.el.querySelector('[data-testid="dsha-board-topic-sess-topic-1"]')).not.toBeNull()
    expect(mBoard.el.querySelector('[data-testid="dsha-board-item-mtr-run"]')).toBeNull()
    expect(expanded).toBe(0)
    mBoard.unmount()
    for (const c of cleanups) c()
    toastEl?.unmount()
  })

  it('BUG-221/230/233/239/240: enforces theme invariants, English localization, collapsed pill fallback, and reader scroll/tab reset', async () => {
    const cleanups: Array<() => void> = []
    installThemeVars({ effect: (r) => { const d = r(); cleanups.push(d); return d } })
    const css = document.getElementById('dsha-theme-vars')?.textContent ?? ''
    const boardMod = compileClientModuleCss('board/board.module.css')
    const sharedMod = compileClientModuleCss('contract/shared.module.css')
    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    expect(boardMod.css).toContain(`.${boardMod.exports.boardRail}{`)
    expect(boardMod.css).toContain('overflow-y:auto')
    expect(sharedMod.css).toContain('background:#b45309;')
    expect(css).toContain('html[data-dsha-surface="matter"] body [data-composer-seat]')
    expect(convMod.css).toContain(`.${convMod.exports.alertShort}{display:inline}`)
    // BUG-431: the rail owns the remaining column height and scrolls instead of slipping under the footer.
    expect(boardMod.css).toContain('min-height:0;max-height:100%;')
    expect(boardMod.css).toContain('overscroll-behavior:contain')

    const unbindEn = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }) })
    try {
      const store = new CabinetClientStore(async () => Response.json({
        ...makeStatePayload({
          matters: [
            { matterId: 'm1', title: 'M1', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
            { matterId: 'm2', title: 'M2', originSessionId: 'sess-chief', sessionId: 'sess-m2', status: 'pending_confirm', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [], pendingItems: [{ id: 'pi-1', label: '预算档位', source: 'deliverable' }] },
          ],
          recentDispatches: [],
        }),
        routines: [{ id: 'r1', title: 'Daily', description: 'desc', trigger: 'desk-inbox', triggerLabel: 'Inbox', prompt: 'go', enabled: true }],
      }))
      await store.refresh()

      const ctx: ClientContext = { root: {}, effect: fn => fn(), slots: { inject: (_n, f) => f(), register: () => () => {} } }
      const Util = createHeaderUtility(ctx, store)
      const mU = mount(React.createElement(Util, { sessionId: 'sess-m1' }))
      const pill = mU.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')
      expect(pill?.getAttribute('aria-label')).toContain('awaiting you')
      expect(pill?.querySelector(`.${convStyles.alertShort}`)?.textContent).toBe(' due')
      mU.unmount()

      const Rout = createRoutinesPanel(ctx, store)
      let mR!: ReturnType<typeof mount>
      await act(async () => { mR = mount(React.createElement(Rout)); await Promise.resolve() })
      expect(mR.el.textContent).not.toContain('主控')
      expect(mR.el.textContent).toContain('Coord')
      mR.unmount()

      const PV = createProgressView(ctx, store)
      const mP = mount(React.createElement(PV, { sessionId: 'sess-chief' }))
      expect(mP.el.textContent).toContain('Specialist Handoffs (0)')
      expect(mP.el.textContent).not.toContain('0）')
      mP.unmount()

      // BUG-240: SourceLinkedReader resets pane to summary and body scrollTop to 0 when reader.title switches
      const el = document.createElement('div')
      document.body.appendChild(el)
      const root = createRoot(el)
      const baseReader = (title: string) => ({
        title,
        facts: [{ id: 'f1', text: 'Fact A', citation: 'a.csv:L1', active: false }],
        assumptions: [],
        recommendations: [],
        verificationRows: [{ label: 'sum', value: '100', ok: true }],
        scriptLines: [],
        sourceLines: [],
        onSelectFact: () => {},
      })
      await act(async () => { root.render(React.createElement(SourceLinkedReader, { reader: baseReader('Report One'), wide: false })) })
      await act(async () => { (el.querySelector('[data-testid="dsha-reader-tab-evidence"]') as HTMLButtonElement).click() })
      expect(el.querySelector('[data-testid="dsha-reader-tab-evidence"]')?.getAttribute('aria-selected')).toBe('true')
      const body = el.querySelector('[data-dsha-reader-body]') as HTMLDivElement
      body.scrollTop = 180
      await act(async () => { root.render(React.createElement(SourceLinkedReader, { reader: baseReader('Report Two'), wide: false })) })
      expect(el.querySelector('[data-testid="dsha-reader-tab-summary"]')?.getAttribute('aria-selected')).toBe('true')
      expect((el.querySelector('[data-dsha-reader-body]') as HTMLDivElement).scrollTop).toBe(0)
      act(() => { root.unmount() })
      el.remove()
    } finally {
      unbindEn()
      for (const d of cleanups) d()
    }
  })

  it('BUG-250/256/261/263/307/309/320/358/364: covers rail filter, i18n routine, active-pending label, legacy Q preview, specialist starters, toast fallback stack, KeyN & reader sync', async () => {
    // BUG-261: active + pendingItems emits consistent awaiting label (never 'Active' + warn)
    const mv = matterView({
      status: 'active',
      pendingQuestion: false,
      pendingItems: [{ id: 'p1', label: '预算档位', source: 'deliverables/m' }],
      deliverableDirs: [],
    }, 'zh')
    expect(mv.cls).toBe('warn')
    expect(mv.awaiting).toBe(true)
    expect(mv.label).toContain('待你拍板 1 项')

    // BUG-250: ActionBoard collapsed rail keeps unfiltered matters when search hides them in wide mode
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()
    const ctxBoard: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {} },
    }
    const Board = createActionBoard(ctxBoard, store) as unknown as React.FC<ActionBoardProps>
    const elWrap = document.createElement('div'); document.body.appendChild(elWrap); const boardRoot = createRoot(elWrap)
    await act(async () => { boardRoot.render(React.createElement(Board, { wide: true })) })
    await act(async () => { (elWrap.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
    const inEl = elWrap.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(inEl, 'UNMATCHED_FILTER_ZZZ')
    await act(async () => { inEl.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(elWrap.querySelector('[data-testid="dsha-board-item-mtr-run"]')).toBeNull()
    await act(async () => { boardRoot.render(React.createElement(Board, { wide: false })) })
    expect(elWrap.querySelector('[data-testid="dsha-action-board-rail"] [data-testid="dsha-board-item-mtr-run"]')).not.toBeNull()
    act(() => { boardRoot.unmount() }); elWrap.remove()

    // BUG-309: blank specialist session switches cleanly between specialist starters
    let curDraft = ''
    const blankStore = new CabinetClientStore(async () => Response.json({
      ...makeStatePayload({ seatBlankById: { finance: true } }),
    }))
    await blankStore.refresh()
    const Hero = createHeroSeatChip(ctxBoard, blankStore) as unknown as React.FC<{
      sessionId?: string
      useInput?: <T>(sel: (s: { draft: string }) => T) => T
      inputActions?: { setDraft?: (t: string) => void }
    }>
    const mHero = mount(React.createElement(Hero, {
      sessionId: 'sess-fin',
      useInput: <T>(sel: (s: { draft: string }) => T) => sel({ draft: curDraft }),
      inputActions: { setDraft: (txt: string) => { curDraft = txt } },
    }))
    await act(async () => { (mHero.el.querySelector('[data-testid="dsha-specialist-starter-0"]') as HTMLButtonElement).click() })
    const firstDraft = curDraft
    expect(firstDraft).not.toBe('')
    await act(async () => { (mHero.el.querySelector('[data-testid="dsha-specialist-starter-1"]') as HTMLButtonElement).click() })
    expect(curDraft).not.toBe(firstDraft)
    mHero.unmount()

    // BUG-307: legacy native userQuestion (state === 'open') renders read-only preview + Jump CTA instead of clickable chips
    const listMock = {
      getSnapshot: () => ({
        projectionsBySession: {
          'sess-wait': {
            values: {
              userQuestions: {
                active: [{
                  callId: 'uq-legacy', state: 'open',
                  questions: [{ id: 'q1', question: '选A或B', options: [{ label: '选项A (推荐)' }, { label: '选项B' }] }],
                }],
              },
            },
          },
        },
      }),
      subscribe: () => () => {},
    }
    const openedFromUq: string[] = []
    const TurnTail = createMatterTurnTail({
      ...ctxBoard,
      sessions: { list: listMock },
      uiWorkspace: { openSession: (sid) => { openedFromUq.push(sid) } },
      remote: { userQuestions: { answer: async () => ({ ok: true, value: false }) } },
    }, store)
    const mUq = mount(React.createElement(TurnTail, {
      turn: 1, seq: 1,
      useChat: sel => sel({
        locations: { getTurn: () => ['n1'] },
        nodes: { get: () => ({ kind: 'tool-call', data: { root: { kind: 'tool-result', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[matterId=mtr-wait|sessionId=sess-wait|title=周末家庭烧烤]' }] } } }) },
      }) as never,
    }))
    expect(mUq.el.querySelector('[data-testid="dsha-turn-matter-uq-confirm-uq-legacy"]')).toBeNull()
    const jumpUqBtn = mUq.el.querySelector('[data-testid="dsha-turn-matter-uq-open-uq-legacy"]') as HTMLButtonElement
    expect(jumpUqBtn).not.toBeNull()
    await act(async () => { jumpUqBtn.click() })
    expect(openedFromUq).toEqual(['sess-wait'])
    mUq.unmount()

    // BUG-256 & BUG-263: English routine triggers/reasons + disabled routine seat warning + friendly RPC error
    const unbindEn = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }) })
    try {
      const routStore = new CabinetClientStore(async () => Response.json({
        ...makeStatePayload({
          manifest: {
            schemaVersion: 1, revision: 1, deskDir: '/tmp/desk',
            seats: [
              { id: 'chief', displayName: 'Primary', roleSummary: 'Co', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['fin'], authorizedDirs: [], skills: [], badge: 'P', color: '#2558D9', currentSessionId: 'sess-chief' },
              { id: 'fin', displayName: 'Finance', roleSummary: 'Fin', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'F', color: '#0f766e', disabled: true },
            ],
          },
          routines: [{
            id: 'wk', title: 'Weekly Digest', description: 'desc', trigger: 'schedule',
            triggerLabel: '每周五 17:00', seatId: 'fin', prompt: 'go', enabled: true,
            schedule: { kind: 'weekly', time: '17:00:00.000', weekdays: [5], timeZone: 'Asia/Shanghai' },
            lastRunAt: '2026-12-04T09:00:00Z', lastStatus: 'ok', lastSummary: '已派发至 机要秘书',
            lastTrigger: { kind: 'schedule', reason: '定时命中（每周五 17:00）', at: '2026-12-04T09:00:00Z' },
          }],
        }),
      }))
      await routStore.refresh()
      const RP = createRoutinesPanel(ctxBoard, routStore)
      let mRp!: ReturnType<typeof mount>
      await act(async () => { mRp = mount(React.createElement(RP)); await Promise.resolve() })
      expect(mRp.el.textContent).toContain('Fri 17:00')
      expect(mRp.el.textContent).toContain('disabled · paused')
      expect(mRp.el.textContent).not.toContain('每周五')
      expect((mRp.el.querySelector('[data-testid="dsha-routine-run-wk"]') as HTMLButtonElement).disabled).toBe(true)
      mRp.unmount()
    } finally { unbindEn() }

    // BUG-358 & BUG-256 safeOpenSession: fallback Toast stacks cleanly without primitives.Toast & formats unknown session
    primMockState.toastImpl = undefined
    clearCabinetToast()
    let fbToast!: ReturnType<typeof mount>
    registerToastOverlay({
      root: {},
      effect: fn => fn(),
      slots: {
        inject: (_n, f) => f(),
        register: (_d, c) => { fbToast = mount(React.createElement(c as () => React.ReactElement)); return () => {} },
      },
    })
    await act(async () => {
      showCabinetToast('First warning notice')
      showCabinetToast('Second confirmation notice', { tone: 'success' })
    })
    expect(fbToast.el.textContent).toContain('First warning notice')
    expect(fbToast.el.textContent).toContain('Second confirmation notice')
    await act(async () => {
      safeOpenSession({ root: {}, effect: fn => fn(), uiWorkspace: { openSession: () => { throw new Error('sessions.retain: unknown session s-gone') } } }, 's-gone', 'zh')
    })
    expect(fbToast.el.textContent).toContain('原会话已归档或不存在')
    fbToast.unmount()
    clearCabinetToast()

    // BUG-320: Alt+Cmd+N without active primary session does not swallow event
    const cleanBrand: Array<() => void> = []
    const noPrimaryStore = new CabinetClientStore(async () => Response.json(makeStatePayload({
      manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: [] },
    })))
    await noPrimaryStore.refresh()
    registerBrandAndHome({
      root: {},
      effect: (fn) => { cleanBrand.push(fn()) },
      slots: { inject: () => () => {}, register: () => () => {} },
    }, noPrimaryStore)
    const evNoPri = new KeyboardEvent('keydown', { code: 'KeyN', altKey: true, metaKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(evNoPri)
    expect(evNoPri.defaultPrevented).toBe(false)
    for (const c of cleanBrand) c()

    // BUG-364: openDeliverableInReader waits for sr.mounted subscription instead of opening on wrong session
    let curMounted = 'sess-old'
    let listener: (() => void) | undefined
    const openedTabs: Array<{ kind: string; mountedAtOpen: string }> = []
    openDeliverableInReader({
      root: {}, effect: fn => fn(),
      uiWorkspace: { openSession: () => {} },
      sidebarRight: {
        mounted: { getSnapshot: () => curMounted, subscribe: (fn) => { listener = fn; return () => { listener = undefined } } },
        openTab: (kind) => { openedTabs.push({ kind, mountedAtOpen: curMounted }) },
      },
    }, 'sess-new', { dir: 'deliverables/d1', title: 'D1' })
    expect(openedTabs).toEqual([])
    curMounted = 'sess-new'
    listener?.()
    expect(openedTabs).toEqual([{ kind: 'cabinetReader', mountedAtOpen: 'sess-new' }])

    // BUG-385 & BUG-393: empty multi-select disables Confirm, inbox user-question-reply clears pending card,
    // async provideOptionalService delivers sessions/remote, and pendingQuestion fallback renders jump button
    const root385 = {}
    let inboxQueue: unknown[] = []
    let uqListener: (() => void) | undefined
    const answer385 = vi.fn().mockResolvedValue({ ok: true })
    const store385 = new CabinetClientStore(async () => Response.json(makeStatePayload({
      matters: [{
        matterId: 'mtr-fallback', title: '待回答事项', summary: '需要决定', originSessionId: 'sess-chief',
        sessionId: 'sess-fallback', status: 'pending_confirm', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z',
        linkedDispatchIds: [], deliverableDirs: [], pendingQuestion: true,
      }],
    })))
    await store385.refresh()
    const opened385: string[] = []
    const ctx385: ClientContext = { root: root385, effect: fn => fn(), uiWorkspace: { openSession: (sid) => { opened385.push(sid) } } }
    const Tail385 = createMatterTurnTail(ctx385, store385)
    const chat385 = (sel: (snap: unknown) => unknown) => sel({
      locations: { getTurn: () => ['k1'] },
      nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=问题测试]' }] } } }]]),
    })
    const m385 = mount(React.createElement(Tail385, { turn: 1, seq: 1, useChat: chat385 as never }))
    await act(async () => {
      provideOptionalService({ root: root385 }, 'sessions', {
        binding: (sid: string) => sid === 'sess-wait' ? {
          session: {
            projections: {
              faceOf: (n: string) => n === 'userQuestions' ? {
                getSnapshot: () => ({ active: [{ callId: 'c-multi', state: 'continued', questions: [{ id: 'qm', question: '多选', multiSelect: true, options: [{ label: '选项 A（推荐）' }, { label: '选项 B' }] }] }] }),
                subscribe: (fn: () => void) => { uqListener = fn; return () => {} },
              } : n === 'inbox' ? { getSnapshot: () => ({ 'next-step': inboxQueue, 'next-turn': [] }), subscribe: () => () => {} } : undefined,
            },
          },
        } : undefined,
      })
      provideOptionalService({ root: root385 }, 'remote', { userQuestions: { answer: answer385 } })
    })
    const confirmMulti = m385.el.querySelector('[data-testid="dsha-turn-matter-uq-confirm-c-multi"]') as HTMLButtonElement
    expect(confirmMulti).not.toBeNull()
    expect(confirmMulti.disabled).toBe(false)
    // Deselect recommended option -> empty selection MUST disable Confirm
    const optA = m385.el.querySelector('[data-testid="dsha-turn-matter-uq-opt-qm"]') as HTMLButtonElement
    await act(async () => { optA.click() })
    expect((m385.el.querySelector('[data-testid="dsha-turn-matter-uq-confirm-c-multi"]') as HTMLButtonElement).disabled).toBe(true)
    // Re-select and submit -> card disappears immediately even while projection still lists active until inbox clears
    await act(async () => { optA.click() })
    await act(async () => { (m385.el.querySelector('[data-testid="dsha-turn-matter-uq-confirm-c-multi"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(answer385).toHaveBeenCalledTimes(1)
    expect(m385.el.querySelector('[data-testid="dsha-turn-matter-uq-c-multi"]')).toBeNull()
    // Also verify inbox user-question-reply alone hides continued call
    const m385b = mount(React.createElement(Tail385, { turn: 1, seq: 2, useChat: chat385 as never }))
    expect(m385b.el.querySelector('[data-testid="dsha-turn-matter-uq-c-multi"]')).not.toBeNull()
    inboxQueue = [{ source: { kind: 'user-question-reply', callId: 'c-multi' }, content: [] }]
    await act(async () => { uqListener?.() })
    expect(m385b.el.querySelector('[data-testid="dsha-turn-matter-uq-c-multi"]')).toBeNull()
    m385b.unmount()
    m385.unmount()

    // Fallback jump block renders when matter.pendingQuestion === true and no native projection is attached
    const mFb = mount(React.createElement(Tail385, {
      turn: 2, seq: 1,
      useChat: ((sel: (snap: unknown) => unknown) => sel({
        locations: { getTurn: () => ['kf'] },
        nodes: new Map([['kf', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-fallback | sessionId=sess-fallback | title=待回答事项]' }] } } }]]),
      })) as never,
    }))
    const fbBtn = mFb.el.querySelector('[data-testid="dsha-turn-matter-uq-fallback-mtr-fallback"] button') as HTMLButtonElement
    expect(fbBtn).not.toBeNull()
    await act(async () => { fbBtn.click() })
    expect(opened385).toContain('sess-fallback')
    mFb.unmount()

    // BUG-387: HeaderUtility keeps data-dsha-surface="specialist" when CabinetHeroSeat unmounts
    delete document.documentElement.dataset.dshaSurface
    const utilHeroStore = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await utilHeroStore.refresh()
    const utilCtx: ClientContext = { root: {}, effect: fn => fn(), uiWorkspace: { openSession: () => {} } }
    const Util387 = createHeaderUtility(utilCtx, utilHeroStore)
    const Hero387 = createHeroSeatChip(utilCtx, utilHeroStore) as React.FC<{ sessionId?: string }>
    const mUtilSpec = mount(React.createElement(Util387, { sessionId: 'sess-fin' }))
    const mHeroSpec = mount(React.createElement(Hero387, { sessionId: 'sess-fin' }))
    expect(document.documentElement.dataset.dshaSurface).toBe('specialist')
    mHeroSpec.unmount()
    expect(document.documentElement.dataset.dshaSurface).toBe('specialist')
    mUtilSpec.unmount()
  })

  it('BUG-395/396: intercepts empty-space click on brand <button>, sets aria-label, and blocks leaked archive/fork/rename/add shortcuts', async () => {
    const opened: string[] = []
    const posted: Array<{ url: string; body: unknown }> = []
    const store = new CabinetClientStore(async (input, init) => {
      if (init?.method === 'POST') posted.push({ url: input, body: parseBodyJson(init) })
      return Response.json(makeStatePayload())
    })
    await store.refresh()

    let activeSid = 'sess-chief'
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => activeSid }, openTab: () => {} },
      uiWorkspace: {
        openSession: (sid) => { opened.push(sid) },
        archiveSession: async (sid) => { posted.push({ url: 'uiWorkspace.archive', body: sid }) },
      },
    }
    const BrandMark = createSafeBrandMark(ctx, store)
    const BrandName = createSafeBrandName(ctx, store)
    let outerBrandClicks = 0
    const mBrandBtn = mount(React.createElement('button', { 'aria-label': '新建会话', onClick: () => { outerBrandClicks += 1 } },
      React.createElement(BrandMark, { size: 20 }),
      React.createElement(BrandName),
    ))
    const outerBtn = mBrandBtn.el.querySelector('button') as HTMLButtonElement
    expect(outerBtn.getAttribute('aria-label')).toBe('回到私人主理人')
    await act(async () => { outerBtn.click() })
    expect(outerBrandClicks).toBe(0)
    expect(opened).toEqual(['sess-chief'])
    mBrandBtn.unmount()
    expect(outerBtn.getAttribute('aria-label')).toBe('新建会话')

    const cleanups: Array<() => void> = []
    registerBrandAndHome({
      ...ctx,
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      slots: { inject: (_n, f) => f(), register: () => () => {} },
    }, store)

    // Alt+Meta+A on primary seat must be intercepted (never triggers native session.archive)
    expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
    // Meta+Shift+F (fork), Alt+Meta+G (rename), Alt+Meta+O (add workspace) must be intercepted
    expect(fireKey({ code: 'KeyF', metaKey: true, shiftKey: true }).defaultPrevented).toBe(true)
    expect(fireKey({ code: 'KeyG', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
    // BUG-536: KeyO is owned by the host 'open in app' command and must not be hijacked.
    expect(fireKey({ code: 'KeyO', metaKey: true, altKey: true }).defaultPrevented).toBe(false)

    // Alt+Meta+A on an active matter delegates to archiveMatterWithToast (closeMatter + archiveSession)
    activeSid = 'sess-done'
    await act(async () => {
      expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
      await Promise.resolve(); await Promise.resolve()
    })
    expect(posted.some(p => p.url.startsWith('api/cabinet.matter'))).toBe(true)
    expect(posted.some(p => p.url === 'uiWorkspace.archive' && p.body === 'sess-done')).toBe(true)

    while (cleanups.length > 0) cleanups.pop()!()
  })

  it('BUG-399/400/424: coalesces overlapping refresh without stuck loading, survives double-archive error + reopen race, and parses cabinet_ask result fallback', async () => {
    // BUG-399: overlapping markMatterSeen during refresh(false) must clear loading and schedule follow-up refresh
    let resolveGet1!: (r: Response) => void
    let resolveSeen!: (r: Response) => void
    let getCount = 0
    const store399 = new CabinetClientStore(async (input) => {
      const url = input
      if (url.startsWith('api/cabinet.matter')) {
        return new Promise<Response>((r) => { resolveSeen = r })
      }
      getCount += 1
      if (getCount === 1) return new Promise<Response>((r) => { resolveGet1 = r })
      return Response.json(makeStatePayload({ deskDir: '/tmp/desk-fresh' }))
    })
    const pRefresh = store399.refresh(false)
    expect(store399.getSnapshot().loading).toBe(true)
    const pSeen = store399.markMatterSeen('mtr-wait')
    resolveSeen(Response.json({ ok: true, matters: makeStatePayload().matters }))
    await pSeen
    resolveGet1(Response.json(makeStatePayload({ deskDir: '/tmp/desk-stale' })))
    await pRefresh
    await new Promise(r => setTimeout(r, 15))
    expect(store399.getSnapshot().loading).toBe(false)
    expect(store399.getSnapshot().deskDir).toBe('/tmp/desk-fresh')

    // BUG-400: (a) archiveMatterWithToast switches to primary even if uiWorkspace.archiveSession throws;
    // (b) reopen race is cancelled on newer nav
    const reopenedCalls: string[] = []
    let resolveReopen!: (r: Response) => void
    const opened400: string[] = []
    const store400 = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        const body = parseBodyJson(init) as { action: string }
        if (body.action === 'reopen') return new Promise<Response>((r) => { resolveReopen = r })
        return Response.json({ ok: true, matter: { ...makeStatePayload().matters[2], status: 'archived' } })
      }
      return Response.json(makeStatePayload())
    })
    await store400.refresh()
    const ctx400: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: {
        openSession: (sid) => { opened400.push(sid) },
        archiveSession: async () => { throw new Error('already archived') },
        unarchiveSession: async (sid) => { reopenedCalls.push(sid) },
      },
    }
    const { archiveMatterWithToast } = await import('../../packages/dsh-smart-assistant/src/client/contract/cards')
    const okArch = await archiveMatterWithToast(ctx400, store400, makeStatePayload().matters[2]!, 'zh', true)
    // BUG-518: the matter closes, but a failed archiveSession must not be reported as success.
    expect(okArch).toBe(false)
    expect(opened400).toEqual(['sess-chief'])

    const Board = createActionBoard(ctx400, store400) as React.FC<Record<string, unknown>>
    const mb = mount(React.createElement(Board, { wide: true, useWorkspaces: (s: (v: { archivedSessionIds: string[] }) => unknown) => s({ archivedSessionIds: ['sess-arch'] }) }))
    await act(async () => { (mb.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
    await act(async () => { (mb.el.querySelector('[data-testid="dsha-board-item-mtr-arch"]') as HTMLButtonElement).click() })
    await act(async () => { (mb.el.querySelector('[data-testid="dsha-home-anchor"]') as HTMLButtonElement).click() })
    resolveReopen(Response.json({ ok: true, matter: { ...makeStatePayload().matters[3], status: 'turned' } }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(reopenedCalls).toEqual(['sess-arch'])
    expect(opened400.at(-1)).toBe('sess-chief')
    mb.unmount()

    // BUG-424: CabinetAskCard parses error, busy_with_user, and completed from resultText when dispatch is absent
    const AskCard = createCabinetAskToolView(ctx400, store400)
    const mErr = mount(React.createElement(AskCard, {
      callId: 'c-err', toolName: 'cabinet_ask', phase: 'result',
      block: { kind: 'tool-result', name: 'cabinet_ask', call: { name: 'cabinet_ask', argsRaw: '{"to":"finance","title":"核对"}' }, content: [{ type: 'text', text: '[cabinet_ask error | to=finance | dispatchId=dsp-old-err] Target seat disabled.' }] },
    }))
    expect(mErr.el.querySelector('[data-testid="dsha-ask-card-dsp-old-err"]')?.getAttribute('data-status')).toBe('error')
    expect(mErr.el.textContent).toContain('中断')
    expect(mErr.el.textContent).toContain('Target seat disabled.')
    mErr.unmount()

    const mBusy = mount(React.createElement(AskCard, {
      callId: 'c-busy', toolName: 'cabinet_ask', phase: 'result',
      block: { kind: 'tool-result', name: 'cabinet_ask', call: { name: 'cabinet_ask', argsRaw: '{"to":"finance"}' }, content: [{ type: 'text', text: '[cabinet_ask busy_with_user | to=finance | dispatchId=dsp-old-busy] Advisor busy in 1v1.' }] },
    }))
    expect(mBusy.el.querySelector('[data-testid="dsha-ask-card-dsp-old-busy"]')?.getAttribute('data-status')).toBe('busy')
    expect(mBusy.el.textContent).toContain('专席繁忙未派发')
    mBusy.unmount()

    const mDone = mount(React.createElement(AskCard, {
      callId: 'c-done', toolName: 'cabinet_ask', phase: 'result',
      block: { kind: 'tool-result', name: 'cabinet_ask', call: { name: 'cabinet_ask', argsRaw: '{"to":"finance"}' }, content: [{ type: 'text', text: '[cabinet_ask completed | to=finance | dispatchId=dsp-old-11]\n毛利率 34.2% 已核对。' }] },
    }))
    expect(mDone.el.querySelector('[data-testid="dsha-ask-card-dsp-old-11"]')?.getAttribute('data-status')).toBe('done')
    expect(mDone.el.textContent).toContain('✓ 已回流')
    expect(mDone.el.textContent).toContain('毛利率 34.2% 已核对。')
    mDone.unmount()
  })

  it('BUG-402/403/404/405/406/407/408: fixes search clear stretch, sequential native Toasts, unclipped header actions, responsive hero, macOS clearance, English i18n, and scoped seat dir picker', async () => {
    let cleanCss: (() => void) | undefined
    installThemeVars({ effect: (fn) => { cleanCss = fn(); return cleanCss } })
    try {
      const styleText = Array.from(document.querySelectorAll('style')).map(s => s.textContent ?? '').join('\n')
      const panelsMod = compileClientModuleCss('panels/panels.module.css')
      const convMod = compileClientModuleCss('conversation/conversation.module.css')
      const primMod = compileClientModuleCss('contract/primitives.module.css')
      const boardMod = compileClientModuleCss('board/board.module.css')
      // BUG-402: search box scopes flex:1 away from clear button
      expect(panelsMod.css).toContain(`.${panelsMod.exports.searchBox}>:not(button)`)
      expect(panelsMod.css).not.toContain(`.${panelsMod.exports.searchBox}>*`)
      // BUG-404: titleCluster does NOT clip headerActions with overflow:hidden
      const tcRe = new RegExp(`header\\[data-window-drag\\] div:has\\(>nav\\):has\\(\\.${convMod.exports.matterBack}\\)\\{([^}]*)\\}`, 'u')
      const tcBlock = tcRe.exec(convMod.css)?.[1] ?? ''
      expect(tcBlock).not.toContain('overflow:hidden')
      // BUG-405: responsive auto-fit grid on hero cards
      expect(convMod.css).toContain('repeat(auto-fit,minmax(min(176px,100%),1fr))')
      // BUG-406: darwin top clearance on page head and legacy body
      expect(primMod.css).toContain(`[data-platform=darwin] .${primMod.exports.pageHead}`)
      expect(boardMod.css).toContain(`[data-platform=darwin] .${boardMod.exports.cabBody}`)
      expect(primMod.css).toContain('--dsh-frame-top-clearance')
      expect(styleText).toContain('--dsha-font')
    } finally {
      cleanCss?.()
    }

    // BUG-403: concurrent native Toasts render strictly 1 portal at a time and advance via onDone
    const nativeDoneCallbacks: Array<() => void> = []
    primMockState.toastImpl = (props: { readonly text: string; readonly onDone?: () => void }) => {
      if (props.onDone) nativeDoneCallbacks.push(props.onDone)
      return React.createElement('div', { 'data-testid': 'native-toast-portal' }, props.text)
    }
    clearCabinetToast()
    let nToast!: ReturnType<typeof mount>
    registerToastOverlay({
      root: {},
      effect: fn => fn(),
      slots: {
        inject: (_n, f) => f(),
        register: (_d, c) => { nToast = mount(React.createElement(c as () => React.ReactElement)); return () => {} },
      },
    })
    await act(async () => {
      showCabinetToast('Saved change A', { tone: 'success', actions: [{ label: 'Undo', onClick: () => {} }] })
      showCabinetToast('Second validation warning', { tone: 'warning' })
    })
    expect(nToast.el.querySelectorAll('[data-testid="native-toast-portal"]')).toHaveLength(1)
    expect(nToast.el.textContent).toContain('Saved change A')
    await act(async () => { nativeDoneCallbacks.shift()?.() })
    expect(nToast.el.querySelectorAll('[data-testid="native-toast-portal"]')).toHaveLength(1)
    expect(nToast.el.textContent).toContain('Second validation warning')
    nToast.unmount()
    clearCabinetToast()

    // BUG-407: English locale removes Chinese kickers, internal slugs, host Chinese headers, and syncs tab title
    const unbindEn = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }) })
    try {
      expect(tierLabel('cabinet-general', 'en')).toBe('General Coordination')
      expect(tierLabel('cabinet-external', 'en')).toBe('External Intel')
      expect(tierLabel('cabinet-sealed', 'en')).toBe('Sealed Accounting')

      const enStore = new CabinetClientStore(async () => Response.json(makeStatePayload()))
      await enStore.refresh()
      const Hero = createHeroSeatChip({ root: {}, effect: fn => fn() }, enStore) as React.FC<Record<string, unknown>>
      const mh = mount(React.createElement(Hero, { sessionId: 'sess-chief' }))
      expect(mh.el.querySelector('[data-testid="dsha-hero-starters-row"]')?.textContent).toContain('Deep think')
      expect(mh.el.querySelector('[data-testid="dsha-hero-starters-row"]')?.textContent).toContain('Multi-matter')
      expect(mh.el.querySelector('[data-testid="dsha-hero-starters-row"]')?.textContent).not.toMatch(/[\u4e00-\u9fff]/u)
      mh.unmount()

      const TitleComp = createReaderTabTitle()
      const mt = mount(React.createElement('span', undefined, React.createElement(TitleComp as React.FC<Record<string, unknown>>, {
        useTabInfo: () => ({ sidebar: { expanded: true, fullscreen: false }, panel: { id: 'p1' }, tab: { id: 't1', kind: 'cabinetReader', contentId: 'dsh-page://cabinetReader', visible: true, navigation: { revision: 1 }, actions: { close: () => {}, openTab: () => {} } } }),
      })))
      expect(mt.el.textContent).toBe('Source Reader')
      mt.unmount()

      const rv = buildReaderViewProps({
        target: { dir: 'deliverables/q3', title: 'Q3' },
        verificationHeader: '2/2 算术核验通过',
        verificationTrust: 'host-recomputed',
        scriptLines: [], sourceLines: [],
      }, { onSelectFact: () => {} })
      expect(rv.verificationHeader).toBe('2/2 arithmetic checks passed')

      // BUG-407 + BUG-408: CabinetPanel English tier options + inline seat-dir browser without clobbering deskInput
      primMockState.toastImpl = undefined
      const cabCtx: ClientContext = {
        root: {}, effect: fn => fn(),
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: CABINET_PANEL_ID }), subscribe: () => () => {} },
          selectPanel: () => {},
        },
        uiWorkspace: {
          openSession: () => {},
          listDirectory: async path => ({
            path: path || '/workspace',
            entries: [{ name: 'finance-docs', path: '/workspace/finance-docs' }],
          }),
        },
      }
      const Panel = createCabinetPanel(cabCtx, enStore)
      const mp = mount(React.createElement(Panel))
      await act(async () => { (mp.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
      expect(mp.el.textContent).not.toContain('cabinet-general')
      expect(mp.el.textContent).toContain('General Coordination')
      const deskAdv = mp.el.querySelector('[data-testid="dsha-desk-advanced"]') as HTMLDetailsElement
      expect(deskAdv.open).toBe(false)
      await act(async () => { (mp.el.querySelector('[data-testid="dsha-seat-dir-pick"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
      expect(mp.el.querySelector('[data-testid="dsha-seat-dir-browser"]')).not.toBeNull()
      expect(mp.el.querySelector('[data-testid="dsha-dir-browser"]')).toBeNull()
      expect(deskAdv.open).toBe(false)
      const pickChild = Array.from(mp.el.querySelectorAll('[data-testid="dsha-seat-dir-browser"] button')).find(b => b.textContent === 'finance-docs') as HTMLButtonElement
      await act(async () => { pickChild.click(); await Promise.resolve() })
      expect((mp.el.querySelector('[data-testid="dsha-desk-input"]') as HTMLInputElement).value).toBe('/tmp/desk')
      const dirInput = mp.el.querySelector('input[placeholder="/path/to/folder"]') as HTMLInputElement
      expect(dirInput.value).toBe('/workspace/finance-docs')
      mp.unmount()
    } finally {
      unbindEn()
    }
  })
})

describe('BUG-427 empty pending_confirm stays out of the awaiting queue', () => {
  it('keeps the orange「等你拍板」only when a decision actually exists', () => {
    const emptyReview = matterView({
      status: 'pending_confirm',
      pendingQuestion: false,
      pendingItems: [],
      deliverableDirs: ['deliverables/2026-12-01-plan'],
      deliverableState: 'review',
    }, 'zh')
    expect(emptyReview.awaiting).toBe(false)
    expect(emptyReview.cls).not.toBe('warn')
    expect(emptyReview.label).toBe('待你复核')

    const realDecision = matterView({
      status: 'pending_confirm',
      pendingQuestion: false,
      pendingItems: [{ id: 'pi-1', label: '预算档位：A / B', source: 'deliverable' }],
      deliverableDirs: ['deliverables/2026-12-01-plan'],
      deliverableState: 'review',
    }, 'zh')
    expect(realDecision.awaiting).toBe(true)
    expect(realDecision.cls).toBe('warn')
    expect(realDecision.label).toBe('待你拍板')

    const nativeQuestion = matterView({
      status: 'pending_confirm',
      pendingQuestion: true,
      pendingItems: [],
      deliverableDirs: ['deliverables/2026-12-01-plan'],
      deliverableState: 'review',
    }, 'zh')
    expect(nativeQuestion.awaiting).toBe(true)
    expect(nativeQuestion.cls).toBe('warn')

    // BUG-427: the board bucket and lobby totals follow the same actionable-only rule.
    const baseMatter = { matterId: 'm-empty', title: '空确认', originSessionId: 's', sessionId: 's1', status: 'pending_confirm', deliverableState: 'review', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', linkedDispatchIds: [], deliverableDirs: [] }
    const emptyMatter = baseMatter as never
    const realMatter = { ...baseMatter, matterId: 'm-real', title: '真待决', pendingItems: [{ id: 'pi-1', label: '预算档位：A / B', source: 'deliverable' }] } as never
    const state = { activeDispatches: [], deliverables: [] } as never
    expect(classifyMatterForBoard(emptyMatter, state, undefined, undefined, false, 'zh').bucket).toBe('done')
    expect(classifyMatterForBoard(realMatter, state, undefined, undefined, false, 'zh').bucket).toBe('waiting')
    expect(lobbyAwaitingTotals([emptyMatter, realMatter])).toEqual({ matters: 1, items: 1 })
  })

  it('BUG-450: idle turned matters never appear in「办理中」, while actively running ones still do', () => {
    const idleWithDeliv = {
      matterId: 'm-turned-deliv', title: 'AI谈判打法', originSessionId: 's', sessionId: 's-td',
      status: 'turned', deliverableState: 'review', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z',
      linkedDispatchIds: [], deliverableDirs: ['deliverables/2026-12-03-plan'], pendingItems: [],
    } as never
    const idleChatOnly = {
      matterId: 'm-turned-chat', title: '川菜大餐厅', originSessionId: 's', sessionId: 's-tc',
      status: 'turned', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T01:00:00Z',
      linkedDispatchIds: [], deliverableDirs: [], pendingItems: [],
    } as never
    const state = {
      activeDispatches: [],
      deliverables: [{ dir: 'deliverables/2026-12-03-plan', title: 'Plan', files: ['README.md'], updatedAt: '2026-12-03' }],
    } as never

    const withDeliv = classifyMatterForBoard(idleWithDeliv, state, { running: false, pendingInteraction: undefined, completionUnread: false }, { id: 's-td', running: false }, false, 'zh')
    expect(withDeliv.bucket).toBe('done')
    expect(withDeliv.dot).toBe('done')
    expect(withDeliv.subText).toBe('1 份成果 · 可归档')
    expect(matterView(idleWithDeliv, 'zh')).toMatchObject({ label: '待你复核', cls: '' })

    const chatOnly = classifyMatterForBoard(idleChatOnly, state, { running: false, pendingInteraction: undefined, completionUnread: false }, { id: 's-tc', running: false }, false, 'zh')
    expect(chatOnly.bucket).toBe('done')
    expect(chatOnly.dot).toBe('done')
    expect(chatOnly.subText).toBe('已回复 · 可归档')
    expect(matterView(idleChatOnly, 'zh')).toMatchObject({ label: '已回复', cls: '' })

    // Complementary positive case: a turned matter whose session or dispatch is genuinely running stays in active.
    const runningNow = classifyMatterForBoard(idleChatOnly, state, { running: true, pendingInteraction: undefined, completionUnread: false }, undefined, false, 'zh')
    expect(runningNow.bucket).toBe('active')
    expect(runningNow.dot).toBe('ongoing')
  })
})


describe('BUG-428/436/439 deliverable rendering gates', () => {
  it('only renders known, owned bundles and never opens a sibling package under a dispatch title', () => {
    const state = {
      deliverables: [
        { dir: 'deliverables/2026-12-03-rd-cost-roi', title: 'ROI', files: ['README.md'], updatedAt: '2026-12-03', authorSeatId: 'finance' },
        { dir: 'deliverables/2026-11-29-rd-transformation-tooling', title: '研发改造', files: ['README.md'], updatedAt: '2026-11-29', authorSeatId: 'research' },
      ],
    } as never
    expect(matterDeliverableDirs(state, { deliverableDirs: ['deliverables/2026-12-03-rd-cost-roi', 'deliverables/**', 'deliverables/2026-12-04-ghost'] })).toEqual(['deliverables/2026-12-03-rd-cost-roi'])
    expect(canOpenDispatchDeliverable(state, { deliverableDir: 'deliverables/2026-12-03-rd-cost-roi', toSeatId: 'finance' })).toBe(true)
    // BUG-428: the finance dispatch must not open the research bundle it was wrongly stamped with.
    expect(canOpenDispatchDeliverable(state, { deliverableDir: 'deliverables/2026-11-29-rd-transformation-tooling', toSeatId: 'finance' })).toBe(false)
    expect(canOpenDispatchDeliverable(state, { deliverableDir: 'deliverables/2026-12-04-ghost', toSeatId: 'finance' })).toBe(false)
    expect(canOpenDispatchDeliverable(state, { toSeatId: 'finance' })).toBe(false)
  })
})


describe('BUG-430/432 local time formatting and citation scroll target', () => {
  it('BUG-430: formats UTC ISO instants as local wall-clock time', () => {
    const iso = '2026-11-30T16:35:50.021Z'
    const d = new Date(iso), pad = (n: number): string => String(n).padStart(2, '0')
    expect(fmtLocalDateTime(iso)).toBe(`${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`)
    expect(fmtLocalDateTime('not-an-iso')).toBe('not-an-iso')
  })

  it('BUG-430: the routines card renders local time rather than the raw UTC slice', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload({
      routines: [{ id: 'inbox-finance-check', title: '桌台表格离线核验', trigger: 'desk-inbox', triggerLabel: '收件箱新文件', seatId: 'chief', prompt: 'p', enabled: true, lastRunAt: '2026-11-30T16:35:50.021Z', lastStatus: 'ok' }],
    })))
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
    }
    const Routines = createRoutinesPanel(ctx, store)
    const m = mount(React.createElement(Routines))
    await act(async () => { await Promise.resolve() })
    const card = m.el.querySelector('[data-testid="dsha-routine-card-inbox-finance-check"]')!
    expect(card.textContent).toContain(fmtLocalDateTime('2026-11-30T16:35:50.021Z'))
    expect(card.textContent).not.toContain('2026-11-30 16:35')
    m.unmount()
  })

  it('BUG-432: citation scrolling targets the highlighted line, not the source label', async () => {
    const proto = Element.prototype as unknown as { scrollIntoView?: (options?: unknown) => void }
    const original = proto.scrollIntoView
    const calls: Element[] = []
    proto.scrollIntoView = function (this: Element) { calls.push(this) }
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    try {
      await act(async () => {
        root.render(React.createElement(SourceLinkedReader, {
          wide: false,
          reader: {
            title: 'Long citation', facts: [], assumptions: [], recommendations: [], verificationRows: [],
            scriptLines: [], sourceTitle: '原文', dir: 'deliverables/long',
            sourceLines: [{ text: 'L1', lineNo: 1 }, { text: 'HIT', lineNo: 120, highlight: true }],
            onSelectFact: () => {},
          },
        }))
      })
      await act(async () => { (el.querySelector('[data-testid="dsha-reader-tab-evidence"]') as HTMLButtonElement).click() })
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })
      const highlight = el.querySelector('[data-dsha-src-hl="true"]')
      expect(highlight).not.toBeNull()
      expect(calls.length).toBeGreaterThan(0)
      expect(calls.at(-1)).toBe(highlight)
    } finally {
      if (original === undefined) delete proto.scrollIntoView
      else proto.scrollIntoView = original
      act(() => { root.unmount() })
      el.remove()
    }
  })

  it('BUG-453: closed DSH 0.2.2 narrow drawer ([inert] role="dialog") never disables shortcut guards and Alt+Cmd+K expands the drawer to focus search', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()
    const opened: string[] = []
    const cleanups: Array<() => void> = []
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      slots: { inject: (_n, f) => f(), register: () => () => {} },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-chief', subscribe: () => () => {} }, openTab: () => {} },
    }
    registerBrandAndHome(ctx, store)

    // Simulate DSH 0.2.2 <768px collapsed drawer: inert wrapper + role="dialog" data-shortcut-modal="sidebar" (no aria-modal)
    const drawerWrapper = document.createElement('div')
    drawerWrapper.setAttribute('inert', '')
    drawerWrapper.setAttribute('data-sidebar-collapsed', '')
    const drawerNode = document.createElement('div')
    drawerNode.setAttribute('role', 'dialog')
    drawerNode.setAttribute('data-shortcut-modal', 'sidebar')
    drawerWrapper.appendChild(drawerNode)
    document.body.appendChild(drawerWrapper)

    let expandedCalls = 0
    const Board = createActionBoard(ctx, store)
    const root = createRoot(drawerNode)
    try {
      await act(async () => {
        root.render(React.createElement(Board as unknown as React.ComponentType<Record<string, unknown>>, {
          wide: true,
          expandSidebar: () => {
            expandedCalls += 1
            drawerWrapper.removeAttribute('inert')
            drawerWrapper.removeAttribute('data-sidebar-collapsed')
            drawerNode.setAttribute('aria-modal', 'true')
          },
        }))
      })

      // 1. With drawer CLOSED ([inert]), Alt+Meta+A (archive primary), Alt+Meta+N (new), Shift+Meta+F (fork) MUST still be guarded!
      expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
      expect(fireKey({ code: 'KeyF', metaKey: true, shiftKey: true }).defaultPrevented).toBe(true)
      expect(fireKey({ code: 'KeyN', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
      expect(opened).toEqual(['sess-chief'])

      // 2. With drawer CLOSED ([inert] + wide=true), Alt+Meta+K MUST expand the drawer and mount + focus search!
      await act(async () => {
        expect(fireKey({ code: 'KeyK', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
        await new Promise(resolve => setTimeout(resolve, 60))
      })
      expect(expandedCalls).toBe(1)
      expect(drawerNode.querySelector('[data-testid="dsha-board-search"]')).not.toBeNull()

      // 3. Once drawer IS OPEN (aria-modal="true", non-inert), global shortcuts yield to the modal drawer!
      expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(false)
      expect(fireKey({ code: 'KeyN', metaKey: true, altKey: true }).defaultPrevented).toBe(false)
    } finally {
      act(() => { root.unmount() })
      drawerWrapper.remove()
      while (cleanups.length > 0) cleanups.pop()!()
    }
  })

  it('BUG-460 & BUG-461: blocks header contextmenu/Shift+F10 bypass while keeping body contextmenu live, and routes Automations +New/chat-create back to Primary Assistant without blocking manual create', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()
    const opened: string[] = []
    const cleanups: Array<() => void> = []
    let activePanel: string | null = null
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      slots: { inject: (_n, f) => f(), register: () => () => {} },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: activePanel }), subscribe: () => () => {} },
        selectPanel: (p) => { activePanel = p },
      },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
      sidebarRight: { mounted: { getSnapshot: () => 'sess-chief', subscribe: () => () => {} }, openTab: () => {} },
    }
    registerBrandAndHome(ctx, store)

    const host = document.createElement('div')
    host.innerHTML = `
      <header data-window-drag=""><span class="crumb">私人主理人</span></header>
      <p class="msg-body">Normal assistant reply</p>
      <section data-testid="task-manager-page">
        <div role="group" id="tm-filter-group">
          <button type="button" id="tm-filter-active" aria-pressed="true">已开启</button>
          <button type="button" id="tm-filter-paused" aria-pressed="false">已停用</button>
        </div>
        <div role="group" id="tm-create-group">
          <button type="button" id="tm-new">新建</button>
          <button type="button" id="tm-more" aria-haspopup="menu" aria-expanded="true">v</button>
        </div>
      </section>
      <ul role="menu">
        <li><button type="button" role="menuitem" id="tm-chat-create">通过对话创建</button></li>
        <li><button type="button" role="menuitem" id="tm-manual-create">手动创建</button></li>
      </ul>
    `
    document.body.appendChild(host)
    try {
      // BUG-460: contextmenu & Shift+F10 / ContextMenu key inside header[data-window-drag] are blocked; body contextmenu passes through
      const crumb = host.querySelector('.crumb') as HTMLElement
      const hdrCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      crumb.dispatchEvent(hdrCtx)
      expect(hdrCtx.defaultPrevented).toBe(true)

      const hdrF10 = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })
      crumb.dispatchEvent(hdrF10)
      expect(hdrF10.defaultPrevented).toBe(true)

      const hdrKey = new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true })
      crumb.dispatchEvent(hdrKey)
      expect(hdrKey.defaultPrevented).toBe(true)

      const bodyCtx = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
      host.querySelector('.msg-body')!.dispatchEvent(bodyCtx)
      expect(bodyCtx.defaultPrevented).toBe(false)

      // BUG-461: on schedules panel, +New and dropdown 1st item (通过对话创建) route to Primary Assistant; 2nd item (手动创建) is untouched
      activePanel = 'schedules'
      const newClick = new MouseEvent('click', { bubbles: true, cancelable: true })
      host.querySelector('#tm-new')!.dispatchEvent(newClick)
      expect(newClick.defaultPrevented).toBe(true)
      expect(opened).toEqual(['sess-chief'])

      activePanel = 'schedules'
      const chatClick = new MouseEvent('click', { bubbles: true, cancelable: true })
      host.querySelector('#tm-chat-create')!.dispatchEvent(chatClick)
      expect(chatClick.defaultPrevented).toBe(true)
      expect(opened).toEqual(['sess-chief', 'sess-chief'])

      activePanel = 'schedules'
      const manualClick = new MouseEvent('click', { bubbles: true, cancelable: true })
      host.querySelector('#tm-manual-create')!.dispatchEvent(manualClick)
      expect(manualClick.defaultPrevented).toBe(false)

      // BUG-464: status filter group's first button ("已开启") has no menu trigger and must never be hijacked
      const filterClick = new MouseEvent('click', { bubbles: true, cancelable: true })
      host.querySelector('#tm-filter-active')!.dispatchEvent(filterClick)
      expect(filterClick.defaultPrevented).toBe(false)
      expect(opened).toEqual(['sess-chief', 'sess-chief'])

      // BUG-465: Mod+P / Alt+Mod+P file search is blocked on ephemeral sessions but allowed on Lobby
      activePanel = null
      const lobbyModP = new KeyboardEvent('keydown', { code: 'KeyP', metaKey: true, altKey: true, bubbles: true, cancelable: true })
      window.dispatchEvent(lobbyModP)
      expect(lobbyModP.defaultPrevented).toBe(false)

      // Mount an ephemeral session ID via sessions service simulation and re-register
      const ephCleanups: Array<() => void> = []
      const ephCtx: ClientContext = {
        ...ctx,
        effect: (fn) => { const d = fn(); if (typeof d === 'function') ephCleanups.push(d); return d },
        sidebarRight: { mounted: { getSnapshot: () => 'sess-ephemeral-999', subscribe: () => () => {} }, openTab: () => {} },
      }
      registerBrandAndHome(ephCtx, store)
      try {
        const ephWebP = new KeyboardEvent('keydown', { code: 'KeyP', metaKey: true, altKey: true, bubbles: true, cancelable: true })
        window.dispatchEvent(ephWebP)
        expect(ephWebP.defaultPrevented).toBe(true)

        document.documentElement.dataset.platform = 'darwin'
        const ephDesktopP = new KeyboardEvent('keydown', { code: 'KeyP', metaKey: true, bubbles: true, cancelable: true })
        window.dispatchEvent(ephDesktopP)
        expect(ephDesktopP.defaultPrevented).toBe(true)
      } finally {
        delete document.documentElement.dataset.platform
        while (ephCleanups.length > 0) ephCleanups.pop()!()
      }

      // BUG-475: ActionBoard zero-match search shows explicit empty state + Clear button
      const boardStore = new CabinetClientStore(async () => Response.json({
        ok: true, dataDir: '/tmp/c', deskDir: '/tmp/d', primarySeatId: 'chief',
        manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/d', seats: [{ id: 'chief', displayName: '主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'internal', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '主', color: '#0f766e', primary: true, currentSessionId: 'sess-chief' }] },
        matters: [{ matterId: 'mtr-1', title: '年度预算专项', sessionId: 'sess-mtr-1', status: 'active', createdAt: '2026-12-06T00:00:00Z', updatedAt: '2026-12-06T00:00:00Z', deliverableDirs: [], dispatches: [] }],
        conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
      }))
      await boardStore.refresh()
      const Board = createActionBoard(ctx, boardStore)
      const boardMount = mount(React.createElement(Board as (p: { wide?: boolean }) => React.ReactElement, { wide: true }))
      try {
        await act(async () => { (boardMount.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
        const srchIn = boardMount.el.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(srchIn, 'zzzz-no-such-matter')
          srchIn.dispatchEvent(new Event('input', { bubbles: true }))
        })
        expect(boardMount.el.querySelector('[data-testid="dsha-board-search-empty"]')?.textContent).toContain('没有匹配的事项或分话题')
        await act(async () => { (boardMount.el.querySelector('[data-testid="dsha-board-search-clear"]') as HTMLButtonElement).click() })
        expect(boardMount.el.querySelector('[data-testid="dsha-board-search-empty"]')).toBeNull()
        expect(boardMount.el.querySelector('[data-testid="dsha-board-item-mtr-1"]')).not.toBeNull()
      } finally {
        boardMount.unmount()
      }
      expect(opened).toEqual(['sess-chief', 'sess-chief'])
    } finally {
      host.remove()
      while (cleanups.length > 0) cleanups.pop()!()
    }
  })
})
