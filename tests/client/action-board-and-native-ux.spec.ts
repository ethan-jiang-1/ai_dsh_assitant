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
import { waitFor } from '@testing-library/react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { classifyMatterForBoard, createActionBoard, createFooterUtilities, registerActionBoard, type ActionBoardProps } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import {
  CabinetClientStore,
  isReliableMatterDispatchDir,
  scopeDeliverablesForSession,
  scopeSpecialistDeliverables,
  type CabinetStateSnapshot,
  type FetchLike,
} from '../../packages/dsh-smart-assistant/src/client/contract/api'
import type { ChatTurnSnapshot } from '../../packages/dsh-smart-assistant/src/client/conversation/matter-cards'
import type { MatterRecord } from '../../packages/dsh-smart-assistant/src/core/types.ts'
import { createHomeRedirectPanel, createSafeBrandMark, createSafeBrandName, registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/board/brand-and-home'
import { CABINET_PANEL_ID, createCabinetPanel } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import {
  clearCabinetToast, registerToastOverlay, showCabinetToast,
} from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import {
  archiveMatterWithToast, archiveReadyMattersBatch, archiveTopicWithToast,
  canOpenDispatchDeliverable, fmtLocalDateTime, inboxDispatchLabel, lobbyAwaitingTotals, matterDeliverableDirs, matterView,
} from '../../packages/dsh-smart-assistant/src/client/contract/cards'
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
import {
  createSubagentPreviewComposer,
  registerSubagentPreviewComposer,
  selectCabinetSubagentPreview,
} from '../../packages/dsh-smart-assistant/src/client/conversation/subagent-preview-composer'
import { BOARD_FOLDS_STORAGE_KEY, SESSION_DRAG_MIME } from '../../packages/dsh-smart-assistant/src/client/contract/ids'
import {
  buildMatterParticipants,
  buildRoleBoardEntries,
  buildRoleEngagements,
  findCabinetSpecialistChild,
} from '../../packages/dsh-smart-assistant/src/client/contract/role-projection'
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

describe('Header awaiting pill visibility (BUG-1118)', () => {
  it('header awaiting pill is hidden unless the sidebar is collapsed (BUG-1118)', () => {
    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    const cls = convMod.exports.collapsedAlert
    expect(cls).toBeTruthy()
    expect(convMod.css).toContain(`.${cls}{display:none}`)
    expect(convMod.css).toMatch(new RegExp(`\\[data-sidebar-collapsed\\][^{]*\\.${cls}\\{display:inline-flex\\}`))
  })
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
  clearCabinetToast()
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
    // Archived starts collapsed; expanding and clicking lets host reopenMatter own the unarchive.
    expect(m.el.querySelector('[data-testid="dsha-board-item-mtr-arch"]')).toBeNull()
    await act(async () => { (m.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
    const archBtn = m.el.querySelector('[data-testid="dsha-board-item-mtr-arch"]') as HTMLButtonElement
    expect(archBtn).not.toBeNull()
    await act(async () => { archBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(unarchived).toEqual([])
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

  it('Matter header sets warm surface, archives through the host-owned close route (no client archiveSession), and returns to primary', async () => {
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

    // Matter sets data-dsha-surface="matter"; the close route is the single archive owner, so the
    // client must not also call uiWorkspace.archiveSession.
    const mUtilMatter = mount(React.createElement(Util, { sessionId: 'sess-done' }))
    expect(document.documentElement.dataset.dshaSurface).toBe('matter')
    const archBtn = mUtilMatter.el.querySelector('[data-testid="dsha-header-archive-matter"]') as HTMLButtonElement
    expect(archBtn).not.toBeNull()
    await act(async () => { archBtn.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
    expect(posts).toEqual([{ action: 'close-and-archive', matterId: 'mtr-done' }])
    expect(archivedNative).toEqual([])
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
    const turnChat = <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
      locations: { getTurn: () => ['k1'] },
      nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤]' }] } } }]]),
    })
    const m = mount(React.createElement(Tail, { turn: 1, seq: 1, useChat: turnChat }))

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
      useChat: <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
        locations: { getTurn: () => ['k2'] },
        nodes: new Map([['k2', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | reused=true | matterId=mtr-run | sessionId=sess-run | title=Q4 海外调研]' }] } } }]]),
      }),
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
    const turnChat = <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
      locations: { getTurn: () => ['k-gate', 'k-reused'] },
      nodes: new Map([
        ['k-gate', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: needsChoiceText }] } } }],
        ['k-reused', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: reusedText }] } } }],
      ]),
    })
    const tail = mount(React.createElement(Tail, { turn: 1, seq: 1, useChat: turnChat }))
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

  it('/213/214/217: deduplicates matter header & archive button, exposes +N rail overflow, collapsed matter alert, and non-occluding badge CSS', async () => {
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
    const mMatPill = mMatHdr.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')
    expect(mMatPill?.textContent).toContain('1')
    expect(mMatPill?.className).toContain(convStyles.collapsedAlert)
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

  it('& BUG-211: embeds pendingItems inside Matter ProgressView, routes header badge click, syncs reopenMatter, and catches unknown sessions', async () => {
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

    // BUG-211: archived click calls host-owned reopenMatter (no client unarchiveSession); missing session is caught without reopenMatter
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const mBoard = mount(React.createElement(Board, { wide: true, useWorkspaces: sel => sel({ archivedSessionIds: ['sess-arch-ok'] }) }))
    await act(async () => { (mBoard.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
    await act(async () => { (mBoard.el.querySelector('[data-testid="dsha-board-item-mtr-arch-ok"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(unarchived).toEqual([])
    expect(matterPosts).toContainEqual({ action: 'reopen', matterId: 'mtr-arch-ok' })

    const postsBeforeMissing = matterPosts.length
    await act(async () => { (mBoard.el.querySelector('[data-testid="dsha-board-item-mtr-missing"]') as HTMLButtonElement).click() })
    expect(matterPosts.length).toBe(postsBeforeMissing)
    mBoard.unmount()
  })

  it('& BUG-218: intercepts Alt+Meta+N shortcut toward primary assistant with cleanup, and highlights Team footer button in 1v1 specialist session', async () => {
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

  it('eliminates legacy brand & engineering jargon across Team panel, 1v1 hero, empty reader, and redirect panel', async () => {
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

  it('/228/234/235: locks primary seat controls, closes matters through the host-owned archive route, aligns pendingQuestion view, and retains activeDispatches > 10', async () => {
    const archiveCalls: Array<{ sid: string; opts?: unknown }> = []
    const matterPosts: Array<Record<string, unknown>> = []
    let failClose = false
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
        matterPosts.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
        if (failClose) return Response.json({ ok: false, error: 'close boom' }, { status: 500 })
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

    // BUG-228: header archive closes the matter on the host, which is the sole owner of the
    // workspace archiveSession call (the client spy must stay unused on both success and failure).
    const Util = createHeaderUtility(ctx, store)
    const mUtil = mount(React.createElement(Util, { sessionId: 'sess-pq' }))
    await act(async () => { (mUtil.el.querySelector('[data-testid="dsha-header-archive-matter"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(matterPosts).toEqual([{ action: 'close-and-archive', matterId: 'mtr-pq' }])
    expect(archiveCalls).toHaveLength(0)
    failClose = true
    await act(async () => { (mUtil.el.querySelector('[data-testid="dsha-header-archive-matter"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(matterPosts).toHaveLength(2)
    expect(archiveCalls).toHaveLength(0)
    mUtil.unmount()
    clearCabinetToast()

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

  it('/220/225: reads unmounted userQuestions from sessions.list, handles multiSelect/custom/RemoteResult errors, surfaces topics+search, and guards KeyN modal', async () => {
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
      useChat: <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
        locations: { getTurn: () => ['k1'] },
        nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=周末家庭烧烤]' }] } } }]]),
      }),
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

  it('/230/233/239/240: enforces theme invariants, English localization, collapsed pill fallback, and reader scroll/tab reset', async () => {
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

  it('/256/261/263/307/309/320/358/364: covers rail filter, i18n routine, active-pending label, legacy Q preview, specialist starters, toast fallback stack, KeyN & reader sync', async () => {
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
    const Board = createActionBoard(ctxBoard, store) as React.FC<ActionBoardProps>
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
    const Hero = createHeroSeatChip(ctxBoard, blankStore) as React.FC<{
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
      useChat: <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
        locations: { getTurn: () => ['n1'] },
        nodes: { get: () => ({ kind: 'tool-call', data: { root: { kind: 'tool-result', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[matterId=mtr-wait|sessionId=sess-wait|title=周末家庭烧烤]' }] } } }) },
      }),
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
    const chat385 = <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
      locations: { getTurn: () => ['k1'] },
      nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-wait | sessionId=sess-wait | title=问题测试]' }] } } }]]),
    })
    const m385 = mount(React.createElement(Tail385, { turn: 1, seq: 1, useChat: chat385 }))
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
    const m385b = mount(React.createElement(Tail385, { turn: 1, seq: 2, useChat: chat385 }))
    expect(m385b.el.querySelector('[data-testid="dsha-turn-matter-uq-c-multi"]')).not.toBeNull()
    inboxQueue = [{ source: { kind: 'user-question-reply', callId: 'c-multi' }, content: [] }]
    await act(async () => { uqListener?.() })
    expect(m385b.el.querySelector('[data-testid="dsha-turn-matter-uq-c-multi"]')).toBeNull()
    m385b.unmount()
    m385.unmount()

    // Fallback jump block renders when matter.pendingQuestion === true and no native projection is attached
    const mFb = mount(React.createElement(Tail385, {
      turn: 2, seq: 1,
      useChat: <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel({
        locations: { getTurn: () => ['kf'] },
        nodes: new Map([['kf', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-fallback | sessionId=sess-fallback | title=待回答事项]' }] } } }]]),
      }),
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

  it('/396: intercepts empty-space click on brand <button>, sets aria-label, and blocks leaked archive/fork/rename/add shortcuts', async () => {
    const opened: string[] = []
    const posted: Array<{ url: string; body: unknown }> = []
    const store = new CabinetClientStore(async (input, init) => {
      if (init?.method === 'POST') posted.push({ url: input, body: parseBodyJson(init) })
      return Response.json(makeStatePayload({ primaryTopicSessionIds: ['sess-topic-1'] }))
    })
    await store.refresh()

    let activeSid = 'sess-chief'
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      sidebarRight: { mounted: { getSnapshot: () => activeSid }, openTab: () => {} },
      sessions: {
        list: {
          getSnapshot: () => ({
            byId: { 'sess-topic-1': { displayTitle: '季度预算临时讨论', blank: false } },
          }),
        },
      },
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

    // Alt+Meta+A on an active matter delegates to archiveMatterWithToast; the host close route
    // owns the workspace archiveSession call, so the client must not mirror it again.
    activeSid = 'sess-done'
    await act(async () => {
      expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
      await Promise.resolve(); await Promise.resolve()
    })
    expect(posted.some(p => p.url.startsWith('api/cabinet.matter'))).toBe(true)
    expect(posted.some(p => p.url === 'uiWorkspace.archive' && p.body === 'sess-done')).toBe(false)

    // Alt+Meta+A on a Topic intercepts cleanly with its real title instead of falling through to DSH native dead toast
    clearCabinetToast()
    activeSid = 'sess-topic-1'
    let toastCompTopic: React.FC | undefined
    const toastDisposers: Array<() => void> = []
    registerToastOverlay({
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') toastDisposers.push(d); return d },
      slots: {
        inject: (_n, f) => f(),
        register: (_d, c) => { toastCompTopic = c as React.FC; return () => {} },
      },
    })
    const mTopicToast = toastCompTopic ? mount(React.createElement(toastCompTopic)) : undefined
    await act(async () => {
      expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(true)
      await Promise.resolve(); await Promise.resolve()
    })
    expect(posted.some(p => p.url === 'uiWorkspace.archive' && p.body === 'sess-topic-1')).toBe(true)
    expect(document.body.textContent).toContain('季度预算临时讨论')
    mTopicToast?.unmount()
    while (toastDisposers.length > 0) toastDisposers.pop()!()
    clearCabinetToast()

    while (cleanups.length > 0) cleanups.pop()!()
  })

  it('/400/424: coalesces overlapping refresh without stuck loading, leaves workspace archiving to the host + reopen race, and parses cabinet_ask result fallback', async () => {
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

    // BUG-400: (a) archiveMatterWithToast returns to primary after the host-owned close;
    // the client no longer calls uiWorkspace.archiveSession, so a stale client failure cannot
    // reject a successful close; (b) reopen race is cancelled on newer nav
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
    // The host's closeAndArchiveMatter owns the workspace archive call and logs archive failure;
    // the client's archiveSession stub is never invoked.
    expect(okArch).toBe(true)
    expect(opened400).toEqual(['sess-chief'])

    const Board = createActionBoard(ctx400, store400) as React.FC<Record<string, unknown>>
    const mb = mount(React.createElement(Board, { wide: true, useWorkspaces: (s: (v: { archivedSessionIds: string[] }) => unknown) => s({ archivedSessionIds: ['sess-arch'] }) }))
    await act(async () => { (mb.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
    await act(async () => { (mb.el.querySelector('[data-testid="dsha-board-item-mtr-arch"]') as HTMLButtonElement).click() })
    await act(async () => { (mb.el.querySelector('[data-testid="dsha-home-anchor"]') as HTMLButtonElement).click() })
    resolveReopen(Response.json({ ok: true, matter: { ...makeStatePayload().matters[3], status: 'turned' } }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(reopenedCalls).toEqual([])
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

    // New cabinet_ask results carry dispatchId strictly in block.meta (presentationMeta), not in LLM text
    const mMeta = mount(React.createElement(AskCard, {
      callId: 'c-meta', toolName: 'cabinet_ask', phase: 'result',
      block: {
        kind: 'tool-result',
        name: 'cabinet_ask',
        call: { name: 'cabinet_ask', argsRaw: '{"to":"finance","title":"元数据关联"}' },
        meta: { dispatchId: 'dsp-meta-only' },
        content: [{ type: 'text', text: '[cabinet_ask completed | to=finance]\n净现金流已复核。' }],
      },
    }))
    expect(mMeta.el.querySelector('[data-testid="dsha-ask-card-dsp-meta-only"]')?.getAttribute('data-status')).toBe('done')
    expect(mMeta.el.textContent).toContain('净现金流已复核。')
    expect(mMeta.el.textContent).not.toContain('dsp-meta-only')
    mMeta.unmount()

    // F3/F5: whitespace-only or malformed meta falls back to legacy kv.dispatchId; valid meta takes precedence.
    for (const badMeta of [null, [], { dispatchId: '' }, { dispatchId: '   ' }, { dispatchId: 123 }]) {
      const mBad = mount(React.createElement(AskCard, {
        callId: 'c-meta-bad', toolName: 'cabinet_ask', phase: 'result',
        block: {
          kind: 'tool-result',
          name: 'cabinet_ask',
          call: { name: 'cabinet_ask', argsRaw: '{"to":"finance"}' },
          meta: badMeta,
          content: [{ type: 'text', text: '[cabinet_ask completed | to=finance | dispatchId=dsp-legacy-fb]\nok' }],
        },
      }))
      expect(mBad.el.querySelector('[data-testid="dsha-ask-card-dsp-legacy-fb"]')).not.toBeNull()
      mBad.unmount()
    }
    const storeWithLive = new CabinetClientStore(async () => Response.json({
      ...makeStatePayload(),
      recentDispatches: [{
        dispatchId: 'dsp-meta-live',
        fromSeatId: 'chief',
        fromSessionId: 'sess-chief',
        toSeatId: 'finance',
        toDisplayName: 'Finance',
        title: 'Store-backed Meta Title',
        status: 'done',
        queuedAt: '2026-12-29T00:00:00.000Z',
        replyPreview: 'Live store preview',
      }],
    }))
    await storeWithLive.refresh()
    const AskCardLive = createCabinetAskToolView(ctx400, storeWithLive)
    const mMetaPrec = mount(React.createElement(AskCardLive, {
      callId: 'c-meta-prec', toolName: 'cabinet_ask', phase: 'result',
      block: {
        kind: 'tool-result',
        name: 'cabinet_ask',
        call: { name: 'cabinet_ask', argsRaw: '{"to":"finance"}' },
        meta: { dispatchId: 'dsp-meta-live' },
        content: [{ type: 'text', text: '[cabinet_ask completed | to=finance | dispatchId=dsp-legacy-lose]\nfallback' }],
      },
    }))
    expect(mMetaPrec.el.querySelector('[data-testid="dsha-ask-card-dsp-meta-live"]')?.getAttribute('data-status')).toBe('done')
    expect(mMetaPrec.el.textContent).toContain('Store-backed Meta Title')
    expect(mMetaPrec.el.textContent).toContain('Live store preview')
    mMetaPrec.unmount()
  })

  it('/403/404/405/406/407/408: fixes search clear stretch, sequential native Toasts, unclipped header actions, responsive hero, macOS clearance, English i18n, and scoped seat dir picker', async () => {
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
      // Hero cards use 3-column desktop grid with single-column container collapse (no 2+1 orphan).
      expect(convMod.css).toContain('repeat(3,minmax(0,1fr))')
      expect(convMod.css).toContain('@container (width<=520px)')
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

describe('empty pending_confirm stays out of the awaiting queue (BUG-427)', () => {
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
    const emptyMatter: MatterRecord = {
      matterId: 'm-empty', title: '空确认', originSessionId: 's', sessionId: 's1',
      status: 'pending_confirm', deliverableState: 'review',
      createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
      linkedDispatchIds: [], deliverableDirs: [],
    }
    const realMatter: MatterRecord = {
      ...emptyMatter, matterId: 'm-real', title: '真待决',
      pendingItems: [{ id: 'pi-1', label: '预算档位：A / B', source: 'deliverable' }],
    }
    const state: CabinetStateSnapshot = {
      ready: true, loading: false, dataDir: '/tmp', deskDir: '/tmp/desk',
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [], auditTail: [], schedulesBySeat: {}, activeDispatches: [], deliverables: [],
    }
    expect(classifyMatterForBoard(emptyMatter, state, undefined, undefined, false, 'zh').bucket).toBe('done')
    expect(classifyMatterForBoard(realMatter, state, undefined, undefined, false, 'zh').bucket).toBe('waiting')
    expect(lobbyAwaitingTotals([emptyMatter, realMatter])).toEqual({ matters: 1, items: 1 })
  })

  it('idle turned matters never appear in「办理中」, while actively running ones still do', () => {
    const idleWithDeliv: MatterRecord = {
      matterId: 'm-turned-deliv', title: 'AI谈判打法', originSessionId: 's', sessionId: 's-td',
      status: 'turned', deliverableState: 'review', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z',
      linkedDispatchIds: [], deliverableDirs: ['deliverables/2026-12-03-plan'], pendingItems: [],
    }
    const idleChatOnly: MatterRecord = {
      matterId: 'm-turned-chat', title: '川菜大餐厅', originSessionId: 's', sessionId: 's-tc',
      status: 'turned', createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T01:00:00Z',
      linkedDispatchIds: [], deliverableDirs: [], pendingItems: [],
    }
    const state: CabinetStateSnapshot = {
      ready: true, loading: false, dataDir: '/tmp', deskDir: '/tmp/desk',
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [], auditTail: [], schedulesBySeat: {}, activeDispatches: [],
      deliverables: [{ dir: 'deliverables/2026-12-03-plan', title: 'Plan', files: ['README.md'], updatedAt: '2026-12-03' }],
    }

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


describe('deliverable rendering gates (BUG-428/436/439)', () => {
  it('only renders known, owned bundles and never opens a sibling package under a dispatch title', () => {
    const state: CabinetStateSnapshot = {
      ready: true, loading: false, dataDir: '/tmp', deskDir: '/tmp/desk',
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [], auditTail: [], schedulesBySeat: {},
      deliverables: [
        { dir: 'deliverables/2026-12-03-rd-cost-roi', title: 'ROI', files: ['README.md'], updatedAt: '2026-12-03', authorSeatId: 'finance' },
        { dir: 'deliverables/2026-11-29-rd-transformation-tooling', title: '研发改造', files: ['README.md'], updatedAt: '2026-11-29', authorSeatId: 'research' },
      ],
    }
    expect(matterDeliverableDirs(state, { deliverableDirs: ['deliverables/2026-12-03-rd-cost-roi', 'deliverables/**', 'deliverables/2026-12-04-ghost'] })).toEqual(['deliverables/2026-12-03-rd-cost-roi'])
    expect(canOpenDispatchDeliverable(state, { deliverableDir: 'deliverables/2026-12-03-rd-cost-roi', toSeatId: 'finance' })).toBe(true)
    // BUG-428: the finance dispatch must not open the research bundle it was wrongly stamped with.
    expect(canOpenDispatchDeliverable(state, { deliverableDir: 'deliverables/2026-11-29-rd-transformation-tooling', toSeatId: 'finance' })).toBe(false)
    expect(canOpenDispatchDeliverable(state, { deliverableDir: 'deliverables/2026-12-04-ghost', toSeatId: 'finance' })).toBe(false)
    expect(canOpenDispatchDeliverable(state, { toSeatId: 'finance' })).toBe(false)

    // Co-authored deliverables allow contributing seats to open, while predating mis-stamps are blocked.
    const coState: CabinetStateSnapshot = {
      ...state,
      matters: [{
        matterId: 'm-new',
        title: '新专项',
        sessionId: 'sess-m-new',
        originSessionId: 'sess-chief',
        linkedDispatchIds: [],
        status: 'pending_confirm',
        createdAt: '2026-12-09T00:00:00.000Z',
        updatedAt: '2026-12-09T01:00:00.000Z',
        deliverableDirs: ['deliverables/2026-12-09-joint', 'deliverables/2026-12-09-hub', 'deliverables/2026-12-02-shared'],
        specialistChildren: { research: 'child-r', finance: 'child-f' },
      }, {
        matterId: 'm-old',
        title: '旧专项',
        sessionId: 'sess-m-old',
        originSessionId: 'sess-chief',
        linkedDispatchIds: [],
        status: 'archived',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-02T00:00:00.000Z',
        deliverableDirs: ['deliverables/2026-12-01-arch', 'deliverables/2026-12-02-shared'],
        specialistChildren: { research: 'child-r-old' },
      }],
      primaryTopicSessionIds: ['sess-topic'],
      deliverables: [
        { dir: 'deliverables/2026-12-03-rd-cost-roi', title: 'ROI', files: ['README.md'], updatedAt: '2026-12-03', authorSeatId: 'finance' },
        { dir: 'deliverables/2026-12-09-joint', title: '联合包', files: ['README.md'], updatedAt: '2026-12-09', authorSeatId: 'finance', authorLabel: '财务与数据官', contributorSeatIds: ['finance', 'research'] },
        { dir: 'deliverables/2026-12-09-hub', title: '主理人汇编', files: ['README.md'], updatedAt: '2026-12-10', authorSeatId: 'chief', authorLabel: '私人主理人' },
        { dir: 'deliverables/2026-12-02-shared', title: '跨期共享包', files: ['README.md'], updatedAt: '2026-12-02', authorSeatId: 'research' },
        { dir: 'deliverables/2026-12-01-arch', title: '归档包', files: ['README.md'], updatedAt: '2026-12-01' },
        { dir: 'deliverables/2026-12-11-topic', title: '话题直产', files: ['README.md'], updatedAt: '2026-12-11', sourceSessionIds: ['sess-topic'] },
      ],
      manifest: {
        schemaVersion: 1,
        revision: 1,
        seats: [
          { id: 'chief', displayName: '私人主理人', roleSummary: '主控', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['research', 'finance'], authorizedDirs: [], skills: [], badge: '首', color: '#2563eb' },
          { id: 'research', displayName: '调研与情报官', roleSummary: '调研', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#059669' },
          { id: 'finance', displayName: '财务与数据官', roleSummary: '财务', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#d97706' },
        ],
      },
      routines: [],
    }
    expect(canOpenDispatchDeliverable(coState, { deliverableDir: 'deliverables/2026-12-09-joint', toSeatId: 'research', matterId: 'm-new' })).toBe(true)
    expect(canOpenDispatchDeliverable(coState, { deliverableDir: 'deliverables/2026-12-03-rd-cost-roi', toSeatId: 'finance', matterId: 'm-new' })).toBe(false)
    const scoped = scopeSpecialistDeliverables(coState, { id: 'research' })
    expect(scoped.active.map(e => [e.item.dir, e.relation])).toEqual([
      ['deliverables/2026-12-09-joint', 'direct'],
      ['deliverables/2026-12-02-shared', 'direct'],
      ['deliverables/2026-12-09-hub', 'collab'],
    ])
    expect(scoped.archived.map(e => e.item.dir)).toEqual(['deliverables/2026-12-01-arch'])
    expect(scopeDeliverablesForSession(coState, 'sess-topic').map(d => d.dir)).toEqual(['deliverables/2026-12-11-topic'])

    // UTC +1 calendar day grace matches matter-coordinator dirOwners (27h earlier on 12-08 allowed for 12-09T03:00Z, 12-07 rejected).
    const tzMatter = { createdAt: '2026-12-09T03:00:00.000Z', deliverableDirs: [] }
    expect(isReliableMatterDispatchDir('deliverables/2026-12-08-tz-ok', { matterId: 'm-tz' }, tzMatter)).toBe(true)
    expect(isReliableMatterDispatchDir('deliverables/2026-12-07-too-old', { matterId: 'm-tz' }, tzMatter)).toBe(false)

    // Error-only dispatch does not engage a specialist without a canonical child or deliverable.
    const errOnlyState: CabinetStateSnapshot = {
      ...coState,
      matters: [{
        matterId: 'm-err-only',
        title: '失败派单事项',
        sessionId: 'sess-m-err-only',
        originSessionId: 'sess-chief',
        linkedDispatchIds: ['d-err'],
        status: 'active',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
        deliverableDirs: [],
      }],
      recentDispatches: [{
        dispatchId: 'd-err',
        fromSeatId: 'chief',
        fromSessionId: 'sess-chief',
        toSeatId: 'finance',
        toDisplayName: '财务与数据官',
        title: 'err',
        status: 'error',
        matterId: 'm-err-only',
        queuedAt: '2026-12-12T00:00:00.000Z',
      }],
    }
    expect(buildRoleEngagements(errOnlyState, 'finance', undefined, {}, new Set())).toEqual([])

    expect(inboxDispatchLabel(coState, 'zh')).toBe('交给主理人拆解')
    expect(inboxDispatchLabel(coState, 'en')).toBe('Analyze')
    const finRoutineState = {
      ...coState,
      routines: [{ id: 'inbox-finance-check', title: '核验', trigger: 'desk-inbox' as const, triggerLabel: '收件箱新文件', seatId: 'finance', prompt: 'p', enabled: true }],
    }
    expect(inboxDispatchLabel(finRoutineState, 'zh')).toBe('按例行交「财务与数据官」')
    expect(inboxDispatchLabel(finRoutineState, 'en')).toBe('Route to 财务与数据官')
  })
})


describe('local time formatting and citation scroll target (BUG-430/432)', () => {
  it('formats UTC ISO instants as local wall-clock time', () => {
    const iso = '2026-11-30T16:35:50.021Z'
    const d = new Date(iso), pad = (n: number): string => String(n).padStart(2, '0')
    expect(fmtLocalDateTime(iso)).toBe(`${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`)
    expect(fmtLocalDateTime('not-an-iso')).toBe('not-an-iso')
  })

  it('the routines card renders local time rather than the raw UTC slice', async () => {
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

  it('citation scrolling targets the highlighted line, not the source label', async () => {
    const proto = Element.prototype
    const original: unknown = Reflect.get(proto, 'scrollIntoView')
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
      await waitFor(() => {
        const highlight = el.querySelector('[data-dsha-src-hl="true"]')
        expect(highlight).not.toBeNull()
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.at(-1)).toBe(highlight)
      }, { timeout: 2_000 })
    } finally {
      if (original === undefined) Reflect.deleteProperty(proto, 'scrollIntoView')
      else Reflect.set(proto, 'scrollIntoView', original)
      act(() => { root.unmount() })
      el.remove()
    }
  })

  it('closed DSH 0.2.2 narrow drawer ([inert] role="dialog") never disables shortcut guards and Alt+Cmd+K expands the drawer to focus search', async () => {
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
        root.render(React.createElement(Board as React.FC<ActionBoardProps>, {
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
      })
      await waitFor(() => {
        expect(expandedCalls).toBe(1)
        expect(drawerNode.querySelector('[data-testid="dsha-board-search"]')).not.toBeNull()
      }, { timeout: 2_000 })

      // 3. Once drawer IS OPEN (aria-modal="true", non-inert), global shortcuts yield to the modal drawer!
      expect(fireKey({ code: 'KeyA', metaKey: true, altKey: true }).defaultPrevented).toBe(false)
      expect(fireKey({ code: 'KeyN', metaKey: true, altKey: true }).defaultPrevented).toBe(false)
    } finally {
      act(() => { root.unmount() })
      drawerWrapper.remove()
      while (cleanups.length > 0) cleanups.pop()!()
    }
  })

  it('& BUG-461: blocks header contextmenu/Shift+F10 bypass while keeping body contextmenu live, and routes Automations +New/chat-create back to Primary Assistant without blocking manual create', async () => {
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
        expect(boardMount.el.querySelector('[data-testid="dsha-board-search-empty"]')?.textContent).toContain('没有匹配的事项、分话题或角色')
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

  it('3-lens collapsible board persists folds, renders zero-CJK EN pills, supports cross-hover, Role jump menu, and strict drag gating', async () => {
    localStorage.clear()
    const seatDirectCalls: string[] = []
    const opened: string[] = []
    const payload = makeStatePayload({
      primaryTopicSessionIds: ['sess-topic-1'],
      manifest: {
        schemaVersion: 1,
        revision: 4,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'chief', displayName: '私人主理人', roleSummary: '随时吩咐', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance', 'research'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
          { id: 'finance', displayName: 'Finance Lead', roleSummary: 'Offline math', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'F', color: '#0F7652', currentSessionId: 'sess-fin' },
          { id: 'research', displayName: 'Research Lead', roleSummary: 'Public web', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'R', color: '#059669' },
        ],
      },
      matters: [
        { matterId: 'mtr-wait', title: 'Budget Cut', summary: 'Decision pending', originSessionId: 'sess-chief', sessionId: 'sess-wait', status: 'waiting_approval', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [], specialistChildren: { finance: 'child-fin-1' } },
        { matterId: 'mtr-run', title: 'Channel Scan', summary: 'Running', originSessionId: 'sess-chief', sessionId: 'sess-run', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
        { matterId: 'mtr-arch', title: 'Old Memo', summary: 'Archived', originSessionId: 'sess-chief', sessionId: 'sess-arch', status: 'archived', createdAt: '2026-12-01T01:00:00Z', updatedAt: '2026-12-02T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      ],
      seatBlankById: { chief: false, finance: false, research: true },
    })
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.seat-direct')) {
        const body = parseBodyJson(init)
        const sid = typeof body.seatId === 'string' ? body.seatId : ''
        seatDirectCalls.push(sid)
        return Response.json({ ok: true, sessionId: `sess-new-${sid}` })
      }
      return Response.json(payload)
    })
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { opened.push(sid) } },
    }
    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
      const m = mount(React.createElement(Board, {
        wide: true,
        useSessions: sel => sel({
          byId: {
            'sess-chief': { id: 'sess-chief', retainedBy: { mainView: 1 } },
            'sess-wait': { id: 'sess-wait', blank: false },
            'sess-run': { id: 'sess-run', blank: true },
            'sess-arch': { id: 'sess-arch', blank: false },
            'sess-topic-1': { id: 'sess-topic-1', title: 'Party Plan', blank: false },
            'sess-fin': { id: 'sess-fin', blank: false },
          },
        }),
        useSessionStatus: sel => sel(new Map()),
        useWorkspaces: sel => sel({ archivedSessionIds: ['sess-arch'] }),
        usePanelInfo: sel => sel({ activePanelId: null }),
        useSectionScroller: () => ({ bindScrollerRef: () => {} }),
      }))

      // Role rows never use dsha-board-item-* testids (preserves webui-ux-walk boardMatterCount)
      expect(m.el.querySelectorAll('[data-testid^="dsha-board-item-"]')).toHaveLength(2)
      expect(m.el.querySelector('[data-testid="dsha-board-role-finance"]')).not.toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-role-research"]')).not.toBeNull()

      // Clicking the Role matter-count pill jumps to Matter with ZERO seat-direct POST
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-role-matters-finance"]') as HTMLButtonElement).click() })
      const menuItem = document.querySelector('[data-testid="dsha-board-role-menu-finance"] [role="menuitem"]') as HTMLButtonElement | null
      expect(menuItem?.textContent).toContain('Budget Cut')
      await act(async () => { menuItem?.click() })
      expect(opened).toEqual(['sess-wait'])
      expect(seatDirectCalls).toEqual([])

      // Clicking a Role with no sessionId lazily calls seat-direct
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-role-research"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
      expect(seatDirectCalls).toEqual(['research'])

      // Strict drag-to-split gating: valid Matter/Topic/Role are draggable; blank Matter / missing-session Role are not
      const waitWrap = m.el.querySelector('[data-testid="dsha-board-item-mtr-wait"]')?.parentElement
      const runWrap = m.el.querySelector('[data-testid="dsha-board-item-mtr-run"]')?.parentElement
      const topicWrap = m.el.querySelector('[data-testid="dsha-board-topic-sess-topic-1"]')?.parentElement
      const finWrap = m.el.querySelector('[data-testid="dsha-board-role-finance"]')?.parentElement
      const resWrap = m.el.querySelector('[data-testid="dsha-board-role-research"]')?.parentElement
      expect(waitWrap?.getAttribute('draggable')).toBe('true')
      expect(runWrap?.getAttribute('draggable')).toBe('false')
      expect(topicWrap?.getAttribute('draggable')).toBe('true')
      expect(finWrap?.getAttribute('draggable')).toBe('true')
      expect(resWrap?.getAttribute('draggable')).toBe('false')

      const transferred = new Map<string, string>()
      const fakeDrag = new Event('dragstart', { bubbles: true, cancelable: true }) as DragEvent
      Object.defineProperty(fakeDrag, 'dataTransfer', {
        value: { effectAllowed: '', setData: (k: string, v: string) => { transferred.set(k, v) } },
      })
      waitWrap?.dispatchEvent(fakeDrag)
      expect(transferred.get(SESSION_DRAG_MIME)).toBe('sess-wait')
      expect(fakeDrag.dataTransfer?.effectAllowed).toBe('copy')

      // Collapse all 3 sections independently, verify localStorage persistence & zero CJK in EN section headers
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-toggle-matters"]') as HTMLButtonElement).click() })
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-toggle-topics"]') as HTMLButtonElement).click() })
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-toggle-roles"]') as HTMLButtonElement).click() })
      expect(m.el.querySelector('#dsha-board-matters-body')).toBeNull()
      expect(m.el.querySelector('#dsha-board-topics-body')).toBeNull()
      expect(m.el.querySelector('#dsha-board-roles-body')).toBeNull()
      expect(JSON.parse(localStorage.getItem(BOARD_FOLDS_STORAGE_KEY) ?? '{}')).toEqual({ matters: false, topics: false, roles: false })
      const secText = [...m.el.querySelectorAll('[data-dsha-board-sec], [data-dsha-board-ghd]')].map(el => el.textContent ?? '').join(' ')
      expect(secText).toMatch(/Matters/)
      expect(secText).toMatch(/1 due/)
      expect(secText).toMatch(/Topics/)
      expect(secText).toMatch(/Roles/)
      expect(secText).not.toMatch(/[\u4e00-\u9fff]/)

      // Search auto-expands matched Role section and restores prior fold state when cleared
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
      const srch = m.el.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
      await act(async () => {
        setInputValue(srch, 'Finance')
      })
      expect(m.el.querySelector('#dsha-board-roles-body')).not.toBeNull()
      expect(m.el.querySelector('#dsha-board-matters-body')).not.toBeNull()
      expect(m.el.querySelector('#dsha-board-topics-body')).toBeNull()
      await act(async () => {
        setInputValue(srch, '')
        srch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(m.el.querySelector('#dsha-board-roles-body')).toBeNull()
      expect(m.el.querySelector('#dsha-board-matters-body')).toBeNull()
      m.unmount()
    } finally {
      unbindEn()
      localStorage.clear()
    }
  })

  it('role-projection handles specialistChildren durability, deduping re-spawn, root-session fallback, disabled seats, and Lobby parent fidelity', async () => {
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload({
      manifest: {
        schemaVersion: 1,
        revision: 5,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'chief', displayName: '主理人', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance', 'research', 'legal'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
          { id: 'finance', displayName: '财务官', roleSummary: '', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#0F7652', currentSessionId: 'sess-fin' },
          { id: 'research', displayName: '调研官', roleSummary: '', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#059669', currentSessionId: 'sess-res' },
          { id: 'legal', displayName: '法务官', roleSummary: '', preset: 'cabinet-sealed', clearance: 'confidential', disabled: true, canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '法', color: '#6b7280' },
        ],
      },
      matters: [
        { matterId: 'm1', title: 'AI 收购', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [], specialistChildren: { finance: 'child-fin-new', legal: 'child-legal-1' } },
        { matterId: 'm2', title: '渠道调研', originSessionId: 'sess-chief', sessionId: 'sess-m2', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      ],
      activeDispatches: [
        { dispatchId: 'd-live', fromSeatId: 'chief', fromSessionId: 'sess-chief', toSeatId: 'finance', toDisplayName: '财务官', toSessionId: 'child-fin-new', matterId: 'm1', executionMode: 'subagent', childSessionId: 'child-fin-new', title: '重算稀释表', status: 'running', queuedAt: '2026-12-03T03:00:00Z' },
        { dispatchId: 'd-root', fromSeatId: 'chief', fromSessionId: 'sess-m2', toSeatId: 'research', toDisplayName: '调研官', toSessionId: 'sess-res', matterId: 'm2', executionMode: 'root-session', title: '旧版串行查证', status: 'done', queuedAt: '2026-12-03T02:00:00Z' },
      ],
      recentDispatches: [
        { dispatchId: 'd-stale', fromSeatId: 'chief', fromSessionId: 'sess-m1', toSeatId: 'finance', toDisplayName: '财务官', toSessionId: 'child-fin-old', matterId: 'm1', executionMode: 'subagent', childSessionId: 'child-fin-old', title: '旧子代理', status: 'done', queuedAt: '2026-12-03T01:30:00Z' },
      ],
    })))
    await store.refresh()
    const snap = store.getSnapshot()

    // Re-spawn dedupes to canonical specialistChildren childSessionId, keeps Lobby fromSessionId,
    // and activeDispatches beats undefined useSessionStatus.
    const finEng = buildRoleEngagements(snap, 'finance', new Map(), {}, new Set())
    expect(finEng).toHaveLength(1)
    expect(finEng[0]?.childSessionId).toBe('child-fin-new')
    expect(finEng[0]?.parentSessionId).toBe('sess-chief')
    expect(finEng[0]?.status).toBe('running')

    // root-session fallback exposes no childSessionId
    const resEng = buildRoleEngagements(snap, 'research', new Map(), {}, new Set())
    expect(resEng).toHaveLength(1)
    expect(resEng[0]?.childSessionId).toBeUndefined()

    // useSessionStatus OR-promotes running pulse when activeDispatches is quiet
    const resEngLive = buildRoleEngagements(snap, 'research', new Map(), {}, new Set())
    expect(resEngLive[0]?.status).toBe('ready')
    const runningStatus = new Map([['sess-res', { running: true, pendingInteraction: undefined, completionUnread: false }]])
    const boardEntries = buildRoleBoardEntries(snap, runningStatus, {}, new Set(), 'sess-chief', null, 'zh')
    expect(boardEntries.find(e => e.seat.id === 'research')?.status).toBe('running')
    expect(boardEntries.find(e => e.seat.id === 'legal')).toBeUndefined()

    // Matter participants skip disabled seat `legal`
    const m1Participants = buildMatterParticipants(snap, snap.matters![0]!, new Map(), {}, new Set())
    expect(m1Participants.map(p => p.seat.id)).toEqual(['finance'])

    // Specialist child resolver returns canonical parent & seat
    expect(findCabinetSpecialistChild(snap, 'child-fin-new')?.seat.id).toBe('finance')
    expect(findCabinetSpecialistChild(snap, 'sess-chief')).toBeUndefined()
  })

  it('wires Matter/Role headers, Progress & Files collaboration cards, and priority-5 read-only subagent preview composer', async () => {
    const openedResources: Array<{ address: string; options?: unknown }> = []
    const openedSessions: string[] = []
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload({
      manifest: {
        schemaVersion: 1,
        revision: 6,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'chief', displayName: '私人主理人', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance', 'research', 'secretary'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
          { id: 'finance', displayName: '财务与数据官', roleSummary: '离线核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#d97706', currentSessionId: 'sess-fin' },
          { id: 'research', displayName: '调研与情报官', roleSummary: '公网调研', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#059669', currentSessionId: 'sess-res' },
          { id: 'secretary', displayName: '机要秘书', roleSummary: '日程跟进', preset: 'cabinet-general', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '秘', color: '#7c3aed', currentSessionId: 'sess-sec' },
        ],
      },
      matters: [
        { matterId: 'mtr-ma', title: 'AI 收购案', summary: '融资次序', originSessionId: 'sess-chief', sessionId: 'sess-ma', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [], specialistChildren: { finance: 'child-fin-ma', research: 'child-res-ma', secretary: 'child-sec-ma' } },
      ],
    })))
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid) => { openedSessions.push(sid) } },
      sidebarRight: {
        openTab: () => {},
        openResource: (address, options) => { openedResources.push({ address, options }) },
      },
    }

    // Matter header caps inline Role badges at 2 + +1 overflow menu and opens mode=continuable
    const Util = createHeaderUtility(ctx, store)
    const mMatterHdr = mount(React.createElement(Util, { sessionId: 'sess-ma' }))
    expect(mMatterHdr.el.querySelectorAll('[data-testid^="dsha-header-matter-role-"]')).toHaveLength(2)
    expect(mMatterHdr.el.querySelector('[data-testid="dsha-header-matter-roles-more"]')).not.toBeNull()
    await act(async () => { (mMatterHdr.el.querySelector('[data-testid="dsha-header-matter-role-finance"]') as HTMLButtonElement).click() })
    expect(openedResources[0]?.address).toBe('dsh-resource://subagentchat/session/child-fin-ma?parent=sess-ma&mode=continuable')
    expect(openedResources[0]?.options).toEqual({ kind: 'subagentchat', preferNewPane: false })
    mMatterHdr.unmount()

    // Role 1v1 header shows 在办 1 件事 menu and jumps straight to Matter
    const mRoleHdr = mount(React.createElement(Util, { sessionId: 'sess-fin' }))
    expect(mRoleHdr.el.querySelector('[data-testid="dsha-header-role-matters"]')?.textContent).toContain('在办 1 件事')
    await act(async () => { (mRoleHdr.el.querySelector('[data-testid="dsha-header-role-matters"]') as HTMLButtonElement).click() })
    await act(async () => { (document.querySelector('[data-testid="dsha-header-role-matters-menu"] [role="menuitem"]') as HTMLButtonElement).click() })
    expect(openedSessions).toContain('sess-ma')
    mRoleHdr.unmount()

    // Progress & Files: Matter shows Participating Roles card; Role 1v1 shows Active Matters card with cross-session preview
    const Prog = createProgressView(ctx, store)
    const mProgMatter = mount(React.createElement(Prog, { sessionId: 'sess-ma' }))
    expect(mProgMatter.el.querySelector('[data-testid="dsha-view-matter-roles"]')?.textContent).toContain('财务与数据官')
    await act(async () => { (mProgMatter.el.querySelector('[data-testid="dsha-view-matter-role-preview-finance"]') as HTMLButtonElement).click() })
    expect(openedResources.at(-1)?.address).toBe('dsh-resource://subagentchat/session/child-fin-ma?parent=sess-ma&mode=continuable')
    mProgMatter.unmount()

    const mProgRole = mount(React.createElement(Prog, { sessionId: 'sess-fin' }))
    expect(mProgRole.el.querySelector('[data-testid="dsha-view-role-matters"]')?.textContent).toContain('AI 收购案')
    await act(async () => { (mProgRole.el.querySelector('[data-testid="dsha-view-role-matter-preview-mtr-ma"]') as HTMLButtonElement).click() })
    expect(openedResources.at(-1)?.address).toBe('dsh-resource://subagentchat/session/child-fin-ma?parent=sess-ma&mode=continuable')
    mProgRole.unmount()

    // priority-5 subagent preview composer yields on pendingInteraction or non-cabinet session, selects cabinet child otherwise
    expect(selectCabinetSubagentPreview(store, { sessionId: 'child-fin-ma', pendingInteraction: { id: 'p1' }, session: { subagent: {} } })).toBeNull()
    expect(selectCabinetSubagentPreview(store, { sessionId: 'sess-chief', session: { subagent: {} } })).toBeNull()
    expect(selectCabinetSubagentPreview(store, { sessionId: 'child-fin-ma', session: null })).toBeNull()
    const match = selectCabinetSubagentPreview(store, { sessionId: 'child-fin-ma', session: { subagent: {} } })
    expect(match?.seat.id).toBe('finance')
    const Preview = createSubagentPreviewComposer(ctx, store)
    const mPrev = mount(React.createElement(Preview, { sessionId: 'child-fin-ma', matched: match ?? undefined }))
    expect(mPrev.el.querySelector('[data-testid="dsha-subagent-preview-bar"]')?.textContent).toContain('执行过程只读预览')
    await act(async () => { (mPrev.el.querySelector('[data-testid="dsha-subagent-open-matter"]') as HTMLButtonElement).click() })
    expect(openedSessions.at(-1)).toBe('sess-ma')
    await act(async () => { (mPrev.el.querySelector('[data-testid="dsha-subagent-open-direct"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(openedSessions.at(-1)).toBe('sess-fin')
    mPrev.unmount()

    // registerSubagentPreviewComposer re-registers once specialistChildren hydrates after mount & cleans up cleanly on HMR unload
    let hydrated = false
    const lazyStore = new CabinetClientStore(async () => Response.json(makeStatePayload({
      manifest: store.getSnapshot().manifest,
      matters: hydrated ? store.getSnapshot().matters : [],
    })))
    let regCalls = 0
    let disposeCalls = 0
    const effectCleanups: Array<() => void> = []
    registerSubagentPreviewComposer({
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') effectCleanups.push(d); return d },
      slots: {
        inject: (_slot, fn) => fn(),
        register: () => { regCalls += 1; return () => { disposeCalls += 1 } },
      },
    }, lazyStore)
    expect(regCalls).toBe(1)
    hydrated = true
    await lazyStore.refresh(true)
    expect(regCalls).toBe(2)
    expect(disposeCalls).toBe(1)
    while (effectCleanups.length > 0) effectCleanups.pop()!()
    expect(disposeCalls).toBe(2)
  })

  it('supports reversible quick-archive, Ready batch archive with partial-failure Undo, Topic archive/shortcut, and unified Archived vault', async () => {
    clearCabinetToast()
    const archivedSids: string[] = []
    const unarchivedSids: string[] = []
    const closedMatters: string[] = []
    const reopenedMatters: string[] = []
    const opened: string[] = []
    const olderMatters = Array.from({ length: 22 }, (_, i) => ({
      matterId: `mtr-old-${String(i).padStart(2, '0')}`,
      title: `Archived Matter ${String(i).padStart(2, '0')}`,
      summary: 'Done earlier',
      originSessionId: 'sess-chief',
      sessionId: `sess-old-${String(i).padStart(2, '0')}`,
      status: 'archived' as const,
      createdAt: '2026-11-01T01:00:00Z',
      updatedAt: new Date(Date.parse('2026-12-01T00:00:00Z') + i * 60_000).toISOString(),
      linkedDispatchIds: [],
      deliverableDirs: [],
    }))
    const payload = makeStatePayload({
      primaryTopicSessionIds: ['sess-topic-live', 'sess-topic-arch', 'sess-chief-retired'],
      manifest: {
        schemaVersion: 1,
        revision: 9,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'chief', displayName: '私人主理人', roleSummary: '随时吩咐', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief', retiredSessionIds: ['sess-chief-retired'] },
        ],
      },
      matters: [
        { matterId: 'mtr-wait', title: 'Wait Item', originSessionId: 'sess-chief', sessionId: 'sess-wait', status: 'waiting_approval', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T05:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
        { matterId: 'mtr-run', title: 'Run Item', originSessionId: 'sess-chief', sessionId: 'sess-run', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T04:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
        { matterId: 'mtr-done-1', title: 'Ready One', originSessionId: 'sess-chief', sessionId: 'sess-done-1', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
        { matterId: 'mtr-done-2', title: 'Ready Two', originSessionId: 'sess-chief', sessionId: 'sess-done-2', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
        ...olderMatters,
      ],
    })
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.matter') && init?.method === 'POST') {
        const body = parseBodyJson(init) as { action?: string; matterId?: string }
        if (body.action === 'close-and-archive' && body.matterId != null) {
          closedMatters.push(body.matterId)
          if (body.matterId === 'mtr-fail') return Response.json({ ok: false, error: 'boom' }, { status: 500 })
          return Response.json({ ok: true, matter: { ...payload.matters[2], matterId: body.matterId, status: 'archived' } })
        }
        if (body.action === 'reopen' && body.matterId != null) {
          reopenedMatters.push(body.matterId)
          return Response.json({ ok: true, matter: { ...payload.matters[2], matterId: body.matterId, status: 'delivered' } })
        }
      }
      return Response.json(payload)
    })
    await store.refresh()

    const cleanups: Array<() => void> = []
    let toastComp: React.FC | undefined
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      slots: {
        inject: (_slot, fn) => fn(),
        register: (_opts, comp) => { toastComp = comp as React.FC; return () => {} },
      },
      uiWorkspace: {
        openSession: (sid) => { opened.push(sid) },
        archiveSession: async (sid) => { archivedSids.push(sid) },
        unarchiveSession: async (sid) => { unarchivedSids.push(sid) },
      },
    }
    registerToastOverlay(ctx)
    const toastMount = toastComp ? mount(React.createElement(toastComp)) : undefined

    const byId: Record<string, { id: string; title?: string; blank?: boolean; updatedAt?: number; retainedBy?: { mainView: number } }> = {
      'sess-chief': { id: 'sess-chief', retainedBy: { mainView: 1 } },
      'sess-wait': { id: 'sess-wait', blank: false },
      'sess-run': { id: 'sess-run', blank: false },
      'sess-done-1': { id: 'sess-done-1', blank: false },
      'sess-done-2': { id: 'sess-done-2', blank: false },
      'sess-topic-live': { id: 'sess-topic-live', title: 'Live Party Topic', blank: false, updatedAt: Date.parse('2026-12-03T06:00:00Z') },
      'sess-topic-arch': { id: 'sess-topic-arch', title: 'Archived Tax Topic', blank: false, updatedAt: Date.parse('2026-12-04T00:00:00Z') },
      'sess-chief-retired': { id: 'sess-chief-retired', title: 'Retired Chapter', blank: false, updatedAt: Date.parse('2026-12-05T00:00:00Z') },
    }
    for (const m of olderMatters) byId[m.sessionId] = { id: m.sessionId, blank: false }

    const unbindEn = bindLocaleSource({ getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {}, register: () => () => {} })
    try {
      const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
      const m = mount(React.createElement(Board, {
        wide: true,
        useSessions: sel => sel({ byId }),
        useSessionStatus: sel => sel(new Map()),
        useWorkspaces: sel => sel({ archivedSessionIds: ['sess-topic-arch', 'sess-chief-retired', ...olderMatters.map(x => x.sessionId)] }),
        usePanelInfo: sel => sel({ activePanelId: null }),
        useSectionScroller: () => ({ bindScrollerRef: () => {} }),
      }))

      // Quick-archive icon exists ONLY on Ready (done) Matters and active Topics, never on waiting/active
      expect(m.el.querySelector('[data-testid="dsha-board-archive-matter-mtr-wait"]')).toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-archive-matter-mtr-run"]')).toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-archive-matter-mtr-done-1"]')).not.toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-archive-topic-sess-topic-live"]')).not.toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-topic-sess-chief-retired"]')).toBeNull()

      // Ready batch button is English zero-CJK when locale is en
      const batchBtn = m.el.querySelector('[data-testid="dsha-board-archive-ready-all"]') as HTMLButtonElement | null
      expect(batchBtn?.textContent).toBe('Archive all')

      // Collapse Matters: top-level Archived vault stays accessible and shows newest 20 + "Show 3 older…"
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-toggle-matters"]') as HTMLButtonElement).click() })
      expect(m.el.querySelector('#dsha-board-matters-body')).toBeNull()
      const archToggle = m.el.querySelector('[data-testid="dsha-board-arch-toggle"]')
      expect(archToggle?.textContent).toContain('Archived')
      expect(archToggle?.textContent).toContain('23')
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-arch-toggle"]') as HTMLButtonElement).click() })
      const archRows = [...m.el.querySelectorAll('[data-dsha-board-arch-list] [data-testid^="dsha-board-item-"], [data-dsha-board-arch-list] [data-testid^="dsha-board-arch-topic-"]')]
      expect(archRows).toHaveLength(20)
      // Newest entry is the archived topic (2026-12-04); retired seat chapter NEVER appears
      expect(archRows[0]?.getAttribute('data-testid')).toBe('dsha-board-arch-topic-sess-topic-arch')
      expect(m.el.querySelector('[data-testid="dsha-board-arch-topic-sess-chief-retired"]')).toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-arch-more"]')?.textContent).toBe('Show 3 older…')
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-arch-more"]') as HTMLButtonElement).click() })
      expect(m.el.querySelectorAll('[data-dsha-board-arch-list] [data-testid^="dsha-board-item-"], [data-dsha-board-arch-list] [data-testid^="dsha-board-arch-topic-"]')).toHaveLength(23)

      // Search auto-expands & matches archived Topics without showing no-match banner
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
      const srch = m.el.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
      await act(async () => { setInputValue(srch, 'Archived Tax') })
      expect(m.el.querySelector('[data-testid="dsha-board-search-empty"]')).toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-arch-topic-sess-topic-arch"]')).not.toBeNull()

      // Clicking archived Topic unarchives + opens + clears any lingering Undo toast
      showCabinetToast('stale archive', { tone: 'success', holdMs: 5500, actions: [{ label: 'Undo', onClick: () => {} }] })
      await act(async () => {
        (m.el.querySelector('[data-testid="dsha-board-arch-topic-sess-topic-arch"]') as HTMLButtonElement).click()
        await Promise.resolve(); await Promise.resolve()
      })
      expect(unarchivedSids).toContain('sess-topic-arch')
      expect(opened).toContain('sess-topic-arch')

      // Topic header archive button + Undo restores
      const Util = createHeaderUtility(ctx, store)
      const mTopicHdr = mount(React.createElement(Util, {
        sessionId: 'sess-topic-live',
        useSessions: sel => sel({ byId }),
        useSessionStatus: sel => sel(new Map()),
        useWorkspaces: sel => sel({ archivedSessionIds: [] }),
      }))
      await act(async () => {
        (mTopicHdr.el.querySelector('[data-testid="dsha-header-archive-topic"]') as HTMLButtonElement).click()
        await Promise.resolve(); await Promise.resolve()
      })
      expect(archivedSids).toContain('sess-topic-live')
      expect(opened.at(-1)).toBe('sess-chief')
      mTopicHdr.unmount()

      // Batch archive Ready Matters with partial failure only undoes succeeded items
      clearCabinetToast() // native mock renders only the head toast; start from a clean queue
      await act(async () => {
        await archiveReadyMattersBatch(ctx, store, [
          { matterId: 'mtr-done-1', sessionId: 'sess-done-1', title: 'Ready One' },
          { matterId: 'mtr-fail', sessionId: 'sess-fail', title: 'Broken One' },
        ], 'en', 'sess-done-1')
      })
      expect(closedMatters).toEqual(['mtr-done-1', 'mtr-fail'])
      // The host's close route is the single archiveSession owner; the client must not double-call it.
      expect(archivedSids).not.toContain('sess-done-1')
      expect(archivedSids).not.toContain('sess-fail')

      // BUG-724: actually click "Undo all" and assert only the succeeded matter is reopened.
      const undoAll = [...document.querySelectorAll('button')].find(b => b.textContent === 'Undo all')
      expect(undoAll).toBeDefined()
      await act(async () => {
        undoAll!.click()
        await Promise.resolve(); await Promise.resolve()
      })
      expect(reopenedMatters).toEqual(['mtr-done-1'])

      // Direct helper Undo toast verification on archiveMatterWithToast & archiveTopicWithToast
      expect(await archiveMatterWithToast(ctx, store, { matterId: 'mtr-done-2', sessionId: 'sess-done-2', title: 'Ready Two' }, 'en', false)).toBe(true)
      expect(archivedSids).not.toContain('sess-done-2')
      expect(await archiveTopicWithToast(ctx, store, { sid: 'sess-topic-live', title: 'Live Party Topic' }, 'en', false)).toBe(true)

      m.unmount()
    } finally {
      unbindEn()
      toastMount?.unmount()
      clearCabinetToast()
      while (cleanups.length > 0) cleanups.pop()!()
    }
  })

  it('displays single-sourced packageVersion on My Team header and sidebar brand title', async () => {
    const unbindEn = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }), subscribe: () => () => {} })
    const store = new CabinetClientStore(async () => new Response(JSON.stringify(makeStatePayload({ packageVersion: '0.5.0' })), { status: 200 }))
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
    }
    const BrandName = createSafeBrandName(ctx, store)
    const Panel = createCabinetPanel(ctx, store)
    const mBrand = mount(React.createElement(BrandName))
    const mPanel = mount(React.createElement(Panel))
    try {
      expect(mBrand.el.querySelector('[data-testid="dsha-brand-name"]')?.getAttribute('title')).toContain('v0.5.0')
      expect(mPanel.el.querySelector('[data-testid="dsha-cabinet-version"]')?.textContent).toBe(' · v0.5.0')
    } finally {
      mBrand.unmount()
      mPanel.unmount()
      unbindEn()
    }
  })

  it('Variant B Bento Pods: enforces font scale, unclipped pods, Morandi color-mix, single-bucket dedupe, live dots & search lifecycle', async () => {
    localStorage.clear()
    // CSS contract: no --dsha-text-size leak, visible overflow pods, 24px scrollFade clearance,
    // color-mix Morandi badges & inset focus rings.
    const boardRawCss = readFileSync(join(process.cwd(), 'packages', 'dsh-smart-assistant', 'src', 'client', 'board', 'board.module.css'), 'utf8')
    const boardMod = compileClientModuleCss('board/board.module.css')
    expect(boardRawCss).not.toContain('var(--dsha-text-size')
    expect(boardRawCss).toContain('color-mix(')
    expect(boardMod.css).toContain(`.${boardMod.exports.bentoPod}{`)
    expect(boardMod.css).not.toMatch(new RegExp(`\\.${boardMod.exports.bentoPod}\\{[^}]*overflow:hidden`))
    expect(boardMod.css).toMatch(new RegExp(`\\.${boardMod.exports.boardScroll}\\{[^}]*padding:2px 2px 24px`))
    expect(boardMod.css).toContain('outline-offset:-2px')

    // Single-bucket done Matters omits duplicate count on Ready pill; multi-bucket shows counts;
    // ready role omits corner live dot while waiting/running roles render it; subtitle drops duplicated count prefix.
    const singleStore = new CabinetClientStore(async () => Response.json(makeStatePayload({
      manifest: {
        schemaVersion: 1,
        revision: 1,
        deskDir: '/tmp/desk',
        seats: [
          { id: 'chief', displayName: '私人主理人', roleSummary: '', preset: 'cabinet-general', clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance', 'research'], authorizedDirs: [], skills: [], badge: '主', color: '#2558D9', currentSessionId: 'sess-chief' },
          { id: 'finance', displayName: '财务官', roleSummary: '', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#d97706', currentSessionId: 'sess-fin' },
          { id: 'research', displayName: '调研官', roleSummary: '', preset: 'cabinet-external', clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#059669', currentSessionId: 'sess-res' },
        ],
      },
      matters: [
        { matterId: 'm-d1', title: '年度复盘', originSessionId: 'sess-chief', sessionId: 'sess-d1', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [], specialistChildren: { finance: 'c-f1', research: 'c-r1' } },
        { matterId: 'm-d2', title: '预算终稿', originSessionId: 'sess-chief', sessionId: 'sess-d2', status: 'delivered', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [], specialistChildren: { finance: 'c-f2' } },
      ],
    })))
    await singleStore.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {} },
    }
    const Board = createActionBoard(ctx, singleStore) as React.FC<ActionBoardProps>
    const m = mount(React.createElement(Board, {
      wide: true,
      useSessionStatus: sel => sel(new Map([['sess-res', { running: true, pendingInteraction: undefined, completionUnread: false }]])),
    }))
    try {
      const doneBar = m.el.querySelector('[data-testid="dsha-board-group-done"] [data-dsha-board-ghd]')
      expect(doneBar?.textContent).toContain('已交卷')
      expect(doneBar?.textContent).not.toContain('· 2')

      // Role live dot appears ONLY on running research role, NOT on ready finance role
      expect(m.el.querySelector('[data-testid="dsha-board-role-research"] [data-dsha-role-live-dot="running"]')).not.toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-role-finance"] [data-dsha-role-live-dot]')).toBeNull()
      expect(m.el.querySelector('[data-testid="dsha-board-role-finance"]')?.textContent).not.toContain('参与 2 件事')
      expect(m.el.querySelector('[data-testid="dsha-board-role-finance"]')?.textContent).toContain('年度复盘')

      // Search pod button opens input, close button & Escape close back to trigger
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
      const input = m.el.querySelector('[data-testid="dsha-board-search"]') as HTMLInputElement
      expect(input).not.toBeNull()
      await act(async () => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
      expect(m.el.querySelector('[data-testid="dsha-board-search"]')).toBeNull()
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
      expect(m.el.querySelector('[data-testid="dsha-board-search"]')).not.toBeNull()
      await act(async () => { (m.el.querySelector('[data-testid="dsha-board-search-btn"]') as HTMLButtonElement).click() })
      expect(m.el.querySelector('[data-testid="dsha-board-search"]')).toBeNull()
    } finally {
      m.unmount()
      localStorage.clear()
    }
  })

  // Consolidated from round4-r9-shortcut (BUG-776):
  it('aligns the global search shortcut handler and search button hint across web (Ctrl+Alt+K) and desktop (⌘K)', async () => {
    const boardState = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
      manifest: {
        schemaVersion: 1,
        revision: 1,
        seats: [{
          id: 'chief', displayName: '私人主理人', roleSummary: '总入口', preset: 'cabinet-general',
          clearance: 'confidential', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [],
          skills: [], badge: '首', color: '#2563eb', currentSessionId: 'sess-chief',
        }],
      },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
      matters: [{
        matterId: 'm1', title: '事项', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active',
        createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [],
      }],
      primaryTopicSessionIds: [], activeDispatches: [], recentDispatches: [],
      memoryProposals: [], memoryProposalHistory: [], growthProposals: [], inboxArrivals: [], routines: [],
    }
    const fireKey = (opts: KeyboardEventInit): void => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true, cancelable: true, ...opts }))
    }
    let count = 0
    const onSearch = (): void => { count += 1 }
    window.addEventListener('dsha:board-search', onSearch)
    const registerHandler = (): (() => void) => {
      const store = new CabinetClientStore(async () => Response.json(boardState))
      const cleanups: Array<() => void> = []
      const ctx: ClientContext = {
        root: {},
        effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
          selectPanel: () => {},
        },
      }
      registerBrandAndHome(ctx, store)
      return () => { for (const c of cleanups) c() }
    }

    let unregister = registerHandler()
    try {
      delete document.documentElement.dataset.platform
      fireKey({ altKey: true })
      expect(count, 'bare Alt+K is not accepted on the web').toBe(0)
      fireKey({ ctrlKey: true, altKey: true })
      expect(count).toBe(1)
      fireKey({ metaKey: true })
      expect(count).toBe(1)
      unregister()

      document.documentElement.dataset.platform = 'darwin'
      unregister = registerHandler()
      fireKey({ metaKey: true })
      expect(count).toBe(2)
      fireKey({ ctrlKey: true, altKey: true })
      expect(count).toBe(3)
      fireKey({ altKey: true })
      expect(count).toBe(3)
      unregister()

      const store = new CabinetClientStore(async () => Response.json(boardState))
      await store.refresh(true)
      const boardCtx: ClientContext = {
        root: {},
        effect: () => () => {},
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
          selectPanel: () => {},
        },
        uiWorkspace: { openSession: () => {} },
      }
      const Board = createActionBoard(boardCtx, store) as React.FC<ActionBoardProps>

      delete document.documentElement.dataset.platform
      const webMount = mount(React.createElement(Board, { wide: true }))
      try {
        await waitFor(() => { expect(webMount.el.querySelector('[data-testid="dsha-board-search-btn"]')).not.toBeNull() })
        expect(webMount.el.querySelector('[data-testid="dsha-board-search-btn"]')?.getAttribute('title') ?? '').toContain('Ctrl+Alt+K')
      } finally {
        webMount.unmount()
      }

      document.documentElement.dataset.platform = 'darwin'
      const macMount = mount(React.createElement(Board, { wide: true }))
      try {
        await waitFor(() => { expect(macMount.el.querySelector('[data-testid="dsha-board-search-btn"]')).not.toBeNull() })
        const macBtn = macMount.el.querySelector('[data-testid="dsha-board-search-btn"]')
        expect(macBtn?.getAttribute('title') ?? '').toContain('⌘K')
        expect(macBtn?.textContent ?? '').toContain('⌘K')
      } finally {
        macMount.unmount()
      }
    } finally {
      unregister()
      window.removeEventListener('dsha:board-search', onSearch)
      delete document.documentElement.dataset.platform
    }
  })

  it('keeps the search shortcut hint in the English search button title', async () => {
    delete document.documentElement.dataset.platform
    const unbindEn = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'en-US' }), subscribe: () => () => {} })
    try {
      const store = new CabinetClientStore(async () => Response.json({
        ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
        manifest: {
          schemaVersion: 1, revision: 1,
          seats: [{
            id: 'chief', displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general',
            clearance: 'confidential', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [],
            skills: [], badge: 'C', color: '#2563eb', currentSessionId: 'sess-chief',
          }],
        },
        conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
        matters: [{
          matterId: 'm1', title: 'Matter', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active',
          createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [],
        }],
        primaryTopicSessionIds: [], activeDispatches: [], recentDispatches: [],
        memoryProposals: [], memoryProposalHistory: [], growthProposals: [], inboxArrivals: [], routines: [],
      }))
      await store.refresh(true)
      const ctx: ClientContext = {
        root: {},
        effect: () => () => {},
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
          selectPanel: () => {},
        },
        uiWorkspace: { openSession: () => {} },
      }
      const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
      const m = mount(React.createElement(Board, { wide: true }))
      try {
        await waitFor(() => { expect(m.el.querySelector('[data-testid="dsha-board-search-btn"]')).not.toBeNull() })
        const title = m.el.querySelector('[data-testid="dsha-board-search-btn"]')?.getAttribute('title') ?? ''
        expect(title).toContain('Search matters, topics & roles')
        expect(title).toContain('Ctrl+Alt+K')
      } finally {
        m.unmount()
      }
    } finally {
      unbindEn()
      delete document.documentElement.dataset.platform
    }
  })
})

// BUG-1123: the role row is rendered before the client Session list is ready.
describe('role row waits for the client Session list', () => {
  it('disables a seat row until its current session is in the loaded session list', async () => {
    const opened: string[] = []
    const store = new CabinetClientStore(async () => Response.json(makeStatePayload()))
    await store.refresh()
    const ctx: ClientContext = {
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: (sid: string) => { opened.push(sid) } },
    }
    const Board = createActionBoard(ctx, store) as React.FC<ActionBoardProps>
    const mountWithSessions = (
      byId: Record<string, { readonly id: string; readonly blank?: boolean }>,
      phase: 'pending' | 'ready' = 'ready',
    ) => mount(
      React.createElement(Board, {
        wide: true,
        useSessions: sel => sel({ byId, phase }),
        useSessionStatus: sel => sel(new Map()),
        useWorkspaces: sel => sel({ archivedSessionIds: [] }),
        usePanelInfo: sel => sel({ activePanelId: null }),
        useSectionScroller: () => ({ bindScrollerRef: () => {} }),
      }),
    )

    const loading = mountWithSessions({}, 'pending')
    try {
      const btn = loading.el.querySelector('[data-testid="dsha-board-role-finance"]') as HTMLButtonElement
      expect(btn.disabled).toBe(true)
      await act(async () => { btn.click() })
      expect(opened).toEqual([])
      const matterBtn = loading.el.querySelector('[data-testid="dsha-board-item-mtr-wait"]') as HTMLButtonElement | null
      expect(matterBtn).not.toBeNull()
      await act(async () => { matterBtn?.click() })
      expect(opened).toEqual([])
    } finally {
      loading.unmount()
    }

    const loaded = mountWithSessions({
      'sess-chief': { id: 'sess-chief' },
      'sess-fin': { id: 'sess-fin', blank: false },
    })
    try {
      const btn = loaded.el.querySelector('[data-testid="dsha-board-role-finance"]') as HTMLButtonElement
      expect(btn.disabled).toBe(false)
      await act(async () => { btn.click(); await Promise.resolve() })
      expect(opened).toEqual(['sess-fin'])
    } finally {
      loaded.unmount()
    }
  })
})
