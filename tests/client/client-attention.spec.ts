// @vitest-environment happy-dom
/**
 * Round-5 S7 client attention-surface parity (BUG-873..876):
 * 873 sidebar leading signal misses rendered title/displayName fields;
 * 874 sidebar leading dot ignores pendingItems/pendingQuestion;
 * 875 header collapsed awaiting pill misses dispatch alerts;
 * 876 header pending count diverges from footer memory badge.
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { classifyMatterForBoard } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { createSeatLeading, createHeaderUtility } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import { createFooterUtilities } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/contract/ids'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import type { MatterRecord } from '../../packages/dsh-smart-assistant/src/core/types.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CHIEF = {
  id: 'chief', displayName: '私人主理人', roleSummary: '总入口', preset: 'cabinet-general',
  clearance: 'internal', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [],
  skills: [], badge: '首', color: '#2563eb', currentSessionId: 'sess-chief',
}
const SEAT = {
  id: 'finance', displayName: '财务', roleSummary: '看账', preset: 'cabinet-general', clearance: 'internal',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '', color: '#2563eb',
  currentSessionId: 'sess-seat-finance',
}
const MATTER: MatterRecord = {
  matterId: 'm1', title: '原始标题', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active',
  createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T03:00:00Z', linkedDispatchIds: [], deliverableDirs: [],
}
const dispatch = (status: string) => ({
  dispatchId: 'd1', fromSeatId: 'chief', fromSessionId: 'sess-chief', toSeatId: 'finance', toDisplayName: '财务',
  title: 'Task', status, queuedAt: '2026-12-03T02:00:00Z', matterId: 'm1', executionMode: 'subagent', childSessionId: 'child-1',
})

function state(over: Record<string, unknown> = {}) {
  return {
    ok: true, dataDir: '/tmp', deskDir: '/tmp',
    manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [CHIEF] },
    matters: [MATTER], deliverables: [], conflicts: [], auditTail: [], schedulesBySeat: {},
    primaryTopicSessionIds: [], activeDispatches: [], recentDispatches: [], memoryProposals: [],
    growthProposals: [], routines: [], inboxArrivals: [], ...over,
  }
}

async function mount(element: React.ReactElement) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => { root.render(element) })
  return { el, unmount: () => { act(() => { root.unmount() }); el.remove() } }
}

const ctx: ClientContext = {
  root: {}, effect: () => () => {},
  layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
  uiWorkspace: { openSession: () => {} },
}

describe('Round-5 S7 BUG-873 sidebar signal covers rendered fields', () => {
  it('值域: matter 改名后 leading title 更新', async () => {
    let title = '原始标题'
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [{ ...MATTER, get title() { return title } }],
    })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    title = '改后的标题'
    await act(async () => { await store.refresh(true) })
    const titleAttr = v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.getAttribute('title') ?? ''
    expect(titleAttr).toContain('改后的标题')
    v.unmount()
  })

  it('表示: seat 改名后 title 与徽章回退更新', async () => {
    let displayName = '财务'
    const store = new CabinetClientStore(async () => Response.json(state({
      manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp', seats: [{ ...SEAT, get displayName() { return displayName } }] },
      matters: [],
    })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-seat-finance' }))
    displayName = '会计'
    await act(async () => { await store.refresh(true) })
    const dot = v.el.querySelector('[data-testid="dsha-seat-leading-finance"]')
    expect(dot?.getAttribute('title')).toContain('会计')
    expect(dot?.textContent).toBe('会')
    v.unmount()
  })

  it('时序: refresh 后 leading 不陈旧', async () => {
    let title = 'A'
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [{ ...MATTER, get title() { return title } }],
    })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    title = 'B'
    await act(async () => { await store.refresh(true) })
    expect(v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.getAttribute('title')).toContain('B')
    v.unmount()
  })
})

describe('Round-5 S7 BUG-874 sidebar leading dot counts pending items/questions', () => {
  const pendingMatter: MatterRecord = {
    ...MATTER, status: 'pending_confirm', pendingItems: [{ id: 'pi-1', label: '预算档位', source: 'deliverable' }], pendingQuestion: true,
  }

  it('值域: pendingItems matter 的 leading dot 为 warn', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [pendingMatter] })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    const dot = v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')
    expect(dot?.className).toContain('warn')
    expect(classifyMatterForBoard(pendingMatter, store.getSnapshot(), undefined, undefined, false, 'zh').bucket).toBe('waiting')
    v.unmount()
  })

  it('表示: waiting_approval 状态仍为 warn（控制项）', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [{ ...MATTER, status: 'waiting_approval' }] })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    expect(v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.className).toContain('warn')
    v.unmount()
  })

  it('时序: pendingQuestion false→true 也变 warn', async () => {
    let question = false
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [{ ...MATTER, pendingItems: [], get pendingQuestion() { return question } }],
    })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    expect(v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.className).not.toContain('warn')
    question = true
    await act(async () => { await store.refresh(true) })
    expect(v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.className).toContain('warn')
    v.unmount()
  })

  it('时序: 运行后新增 pendingItems → leading dot 变 warn', async () => {
    let matter: Record<string, unknown> = { ...MATTER, pendingItems: [], pendingQuestion: false }
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [matter] })))
    await store.refresh()
    const Leading = createSeatLeading(store)
    const v = await mount(React.createElement(Leading, { sessionId: 'sess-m1' }))
    expect(v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.className).not.toContain('warn')
    matter = { ...matter, pendingItems: [{ id: 'pi-1', label: 'x', source: 'deliverable' }] }
    await act(async () => { await store.refresh(true) })
    expect(v.el.querySelector('[data-testid="dsha-matter-leading-m1"]')?.className).toContain('warn')
    v.unmount()
  })
})

describe('Round-5 S7 BUG-875 collapsed pill includes dispatch alerts', () => {
  const clean = { ...MATTER, pendingItems: [], pendingQuestion: false }

  it('值域: interrupted dispatch matter 出现在折叠胶囊计数', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [clean], activeDispatches: [dispatch('interrupted')],
    })))
    await store.refresh()
    const board = classifyMatterForBoard(clean, store.getSnapshot(), undefined, undefined, false, 'zh')
    expect(board.bucket).toBe('waiting')
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    expect(v.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')).not.toBeNull()
    v.unmount()
  })

  it('表示: 无 alert 的控制项不出现折叠胶囊', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [clean], activeDispatches: [] })))
    await store.refresh()
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    expect(v.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')).toBeNull()
    v.unmount()
  })

  it('表示: 非 lobby 的顶栏分支也计入其他 matter 的 dispatch alert', async () => {
    const other = { ...MATTER, matterId: 'm2', sessionId: 'sess-m2', title: '其他事项' }
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [clean, other],
      activeDispatches: [{ ...dispatch('interrupted'), matterId: 'm2' }],
    })))
    await store.refresh()
    expect(classifyMatterForBoard(other, store.getSnapshot(), undefined, undefined, false, 'zh').bucket).toBe('waiting')
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-m1' }))
    expect(v.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')).not.toBeNull()
    v.unmount()
  })

  it('时序: 挂载后 dispatch 变 interrupted → 胶囊出现', async () => {
    let dispatches: unknown[] = []
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [clean], activeDispatches: dispatches })))
    await store.refresh()
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    expect(v.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')).toBeNull()
    dispatches = [dispatch('interrupted')]
    await act(async () => { await store.refresh(true) })
    expect(v.el.querySelector('[data-testid="dsha-header-collapsed-alert"]')).not.toBeNull()
    v.unmount()
  })
})

describe('Round-5 S7 BUG-876 header count and footer badge agree', () => {
  const growthDecision = {
    id: 'gp1', kind: 'skill', origin: 'reflection', status: 'pending', createdAt: '2026-12-03T01:00:00Z',
    targetScope: 'shared', title: '提案', summary: '摘要', untrustedContext: false, attention: 'decision',
  }
  const memOptional = {
    id: 'mp1', bullet: '可选建议', targetFile: 'USER.md', origin: 'reflection', status: 'pending',
    createdAt: '2026-12-03T01:00:00Z', attention: 'optional',
  }

  it('值域: 仅 growth decision 时 header 与 footer 都计 1', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [], growthProposals: [growthDecision],
    })))
    await store.refresh()
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    const Footer: React.FC<{ readonly sessionId?: string }> = createFooterUtilities(ctx, store)
    const f = await mount(React.createElement(Footer, { sessionId: 'sess-chief' }))
    const headerText = v.el.querySelector('[data-testid="dsha-header-cabinet-btn"]')?.textContent ?? ''
    expect(headerText).toContain('待确认')
    expect(f.el.querySelector('[data-testid="dsha-nav-memory-badge"]')?.textContent).toBe('1')
    v.unmount(); f.unmount()
  })

  it('表示: 仅 optional memory 时 header 不写待确认、footer 无徽章', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [], memoryProposals: [memOptional] })))
    await store.refresh()
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    const Footer: React.FC<{ readonly sessionId?: string }> = createFooterUtilities(ctx, store)
    const f = await mount(React.createElement(Footer, { sessionId: 'sess-chief' }))
    expect(v.el.querySelector('[data-testid="dsha-header-cabinet-btn"]')?.textContent ?? '').not.toContain('待确认')
    expect(f.el.querySelector('[data-testid="dsha-nav-memory-badge"]')?.textContent ?? '').toBe('')
    v.unmount(); f.unmount()
  })

  it('时序: 仅 growth decision 时点 header 按钮进 memory 面板', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({ matters: [], growthProposals: [growthDecision] })))
    await store.refresh()
    const calls: string[] = []
    const ctx2: ClientContext = {
      root: {}, effect: () => () => {},
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: (id: string | null) => { if (id !== null) calls.push(id) },
      },
      uiWorkspace: { openSession: () => {} },
    }
    const Util = createHeaderUtility(ctx2, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    const btn = v.el.querySelector('[data-testid="dsha-header-cabinet-btn"]')
    await act(async () => { (btn as HTMLButtonElement).click() })
    expect(calls).toContain(CABINET_MEMORY_PANEL_ID)
    v.unmount()
  })

  it('时序: 同 state 下 header 待确认数等于 footer 徽章数', async () => {
    const store = new CabinetClientStore(async () => Response.json(state({
      matters: [], growthProposals: [growthDecision],
      conflicts: [{ id: 'c1', status: 'pending' }],
    })))
    await store.refresh()
    const Util = createHeaderUtility(ctx, store)
    const v = await mount(React.createElement(Util, { sessionId: 'sess-chief' }))
    const Footer: React.FC<{ readonly sessionId?: string }> = createFooterUtilities(ctx, store)
    const f = await mount(React.createElement(Footer, { sessionId: 'sess-chief' }))
    const headerText = v.el.querySelector('[data-testid="dsha-header-cabinet-btn"]')?.textContent ?? ''
    const badge = f.el.querySelector('[data-testid="dsha-nav-memory-badge"]')?.textContent ?? ''
    expect(headerText).toContain(`${badge} 项待确认`)
    v.unmount(); f.unmount()
  })
})
