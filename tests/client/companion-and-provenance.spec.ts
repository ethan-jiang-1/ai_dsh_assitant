// @vitest-environment happy-dom
/**
 * BUG-126/127/131 regressions on the browser-facing surface:
 * - the companion tabs open at their own top instead of inheriting the chat scroller (126);
 * - memory provenance names a session a human can recognise, the four actions are not invisible
 *   by default, and every rendered `dsha-*` class resolves to a rule in the installed theme (127);
 * - the handoff rail never shows raw table pipes or a half-cut link (131).
 *
 * These mount the real slot components. CSS is asserted against the style element the theme
 * actually installs, not against a copied string, so a renamed class fails here.
 */
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/api'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/chrome/contracts'
import { bindClientRequire } from '../../packages/dsh-smart-assistant/src/client/chrome/runtime'
import { resetPrimitivesCache } from '../../packages/dsh-smart-assistant/src/client/chrome/primitives'
import { installThemeVars } from '../../packages/dsh-smart-assistant/src/client/chrome/theme'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/memory-hub-panel'
import { registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/brand-and-home'
import { registerComposerControls } from '../../packages/dsh-smart-assistant/src/client/composer-controls'
import { registerToastOverlay } from '../../packages/dsh-smart-assistant/src/client/chrome/primitives'
import { createRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/routines-panel'
import { cleanPreview, createProgressView } from '../../packages/dsh-smart-assistant/src/client/session-views'
import { createHeroSeatChip } from '../../packages/dsh-smart-assistant/src/client/sidebar-slots'

bindClientRequire((spec: string) => {
  if (spec === 'react') return React
  if (spec === '@deepseek-ai/dsh-client-ui-primitives') {
    // Only the Toast is faked: it is the surface BUG-151's undo button lives on, and the shipped
    // component is a vendor slot we do not render in happy-dom.
    return {
      Toast: (props: { readonly text: string; readonly actions?: readonly { readonly label: string; readonly onClick: () => void }[]; readonly onDone?: () => void }) =>
        React.createElement('div', { 'data-testid': 'toast' }, props.text,
          ...(props.actions ?? []).map((action, index) => React.createElement('button', { key: String(index), type: 'button', 'data-testid': 'toast-action', onClick: () => { props.onDone?.(); action.onClick() } }, action.label))),
    }
  }
  throw new Error(`unexpected require(${spec})`)
})
resetPrimitivesCache()

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
afterEach(() => {
  while (containers.length > 0) containers.pop()!.remove()
})

const SEAT = {
  id: 'chief', displayName: '私人主理人', roleSummary: '统筹客厅', preset: 'cabinet-general' as const,
  clearance: 'confidential' as const, canDispatch: true, canConsult: ['research'], authorizedDirs: [], skills: [],
  badge: '首', color: '#0f766e', currentSessionId: 'session-e58e2c48-6ed4-4f1f-ae57-f686bd5a89c2',
}
const RESEARCH = {
  id: 'research', displayName: '调研与情报官', roleSummary: '公网情报与证据包。', preset: 'cabinet-external' as const,
  clearance: 'internal' as const, canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '研', color: '#1d4ed8',
  currentSessionId: 'session-research-blank',
}

const USER_MEMORY = '# 我的画像\n- 研发团队定位：只做平台\n- 预算口径：按季度复核\n'
const PROPOSALS = [
  {
    id: 'prop-1', targetFile: 'USER.md' as const, bullet: '预算口径：按季度复核', origin: 'user-explicit' as const,
    untrustedContext: false, status: 'applied' as const, createdAt: '2026-12-01T08:00:00.000Z',
    sessionId: 'session-9ccde8f7-0e42-422b-a9a5-f32ea188b596',
  },
  {
    id: 'prop-2', targetFile: 'USER.md' as const, bullet: '研发团队定位：只做平台', origin: 'reflection' as const,
    untrustedContext: false, status: 'applied' as const, createdAt: '2026-12-01T08:00:00.000Z',
    sessionId: SEAT.currentSessionId,
  },
]

function makeStore(blankSeat = false): CabinetClientStore {
  const payload = {
    ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
    manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
    conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: blankSeat ? { research: true } : {},
    matters: [], recentDispatches: [{
      dispatchId: 'dsp-1', fromSeatId: 'chief', fromSessionId: SEAT.currentSessionId, toSeatId: 'research',
      toSessionId: 'session-child-1', toDisplayName: '调研与情报官', toPreset: 'cabinet-external',
      title: '核验赞助方案', status: 'done', executionMode: 'subagent',
      replyPreview: '六份文件的核心要点\n\n| 文件 | 核心 |\n|---|---|\n| [01 一页活动总案](deliverabl',
      createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T09:00:00.000Z',
    }],
    memoryProposalHistory: PROPOSALS, memoryProposals: [], inboxArrivals: [], routines: [],
    turnIntentBySession: {}, activeDispatches: [],
  }
  const fetchFn: FetchLike = async input => {
    if (input.startsWith('api/cabinet.state')) return Response.json(payload)
    if (input.startsWith('api/cabinet.file')) {
      const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
      return Response.json({ ok: true, key, content: key === 'USER.md' ? USER_MEMORY : '' })
    }
    return Response.json({ ok: false, error: 'not found' }, { status: 404 })
  }
  return new CabinetClientStore(fetchFn)
}

function makeCtx(): ClientContext {
  return {
    root: {}, effect: install => install(),
    slots: { inject: (_name, contribute) => contribute(), register: () => () => {} },
    uiWorkspace: { openSession: () => {} },
    layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
  }
}

async function mount(element: React.ReactElement, host?: HTMLElement) {
  const el = document.createElement('div')
  ;(host ?? document.body).appendChild(el)
  if (host === undefined) containers.push(el)
  const root = createRoot(el)
  await act(async () => { root.render(element); await Promise.resolve(); await Promise.resolve() })
  return { el, root, unmount: () => { act(() => { root.unmount() }) } }
}

describe('BUG-131 handoff preview', () => {
  it('strips table separators, cell pipes and a link the 240-char cut left half-written', () => {
    const cleaned = cleanPreview('六份文件的核心要点\n\n| 文件 | 核心（2–3 行） |\n|---|---|\n| [01 一页活动总案](deliverabl')
    expect(cleaned).not.toContain('|')
    expect(cleaned).not.toContain('](')
    expect(cleaned).toContain('01 一页活动总案')
    // Complete links keep their label; markup noise goes; long text ends on an ellipsis.
    expect(cleanPreview('见 [方案 A](desk/x.md) **要点**')).toBe('见 方案 A 要点')
    expect(cleanPreview('x'.repeat(400)).endsWith('…')).toBe(true)
  })

  it('renders the rail without raw table pipes or a truncated link', async () => {
    const store = makeStore()
    await store.refresh()
    const View = createProgressView(makeCtx(), store)
    const m = await mount(React.createElement(View, { sessionId: SEAT.currentSessionId }))
    const rail = m.el.querySelector('[data-testid="dsha-handoff-rail"]')?.textContent ?? ''
    expect(rail).toContain('核验赞助方案')
    expect(rail).not.toContain('|---')
    expect(rail).not.toContain('](deliverabl')
    m.unmount()
  })
})

describe('BUG-126 companion tab scroll anchor', () => {
  it('resets the inherited scroller on mount and session switch, then leaves the user alone', async () => {
    const store = makeStore()
    await store.refresh()
    const View = createProgressView(makeCtx(), store)

    const host = document.createElement('div')
    host.style.overflowY = 'auto'
    document.body.appendChild(host)
    containers.push(host)
    let scrollTop = 2688
    const writes: number[] = []
    Object.defineProperty(host, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => { scrollTop = value; writes.push(value) },
    })

    const el = document.createElement('div')
    host.appendChild(el)
    const root = createRoot(el)
    await act(async () => { root.render(React.createElement(View, { sessionId: SEAT.currentSessionId })); await Promise.resolve() })
    expect(scrollTop).toBe(0)

    // Let the one follow-up animation frame settle before simulating a deliberate user scroll.
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })
    scrollTop = 900
    await act(async () => { root.render(React.createElement(View, { sessionId: SEAT.currentSessionId })); await Promise.resolve() })
    expect(scrollTop).toBe(900)

    // A different session is a different view: it starts at its own top again.
    await act(async () => { root.render(React.createElement(View, { sessionId: 'session-other-1' })); await Promise.resolve() })
    expect(scrollTop).toBe(0)
    expect(writes.length).toBeGreaterThanOrEqual(2)
    act(() => { root.unmount() })
  })
})

describe('BUG-127 memory provenance and CSS coverage', () => {
  it('names the source session instead of the bare `session-` prefix, and keeps actions visible', async () => {
    let disposeTheme: (() => void) | undefined
    installThemeVars({ effect: run => { disposeTheme = run() } })
    const styleText = document.getElementById('dsha-theme-vars')?.textContent ?? ''

    const store = makeStore()
    await store.refresh()
    const Panel = createMemoryHubPanel(makeCtx(), store)
    const m = await mount(React.createElement(Panel))

    const text = m.el.textContent ?? ''
    expect(text).toContain('来源会话 9ccde8f7')
    expect(text).toContain('来源会话 私人主理人')
    expect(text).not.toContain('来源会话 session-')

    // The four actions live in the always-on container; only the inline pencil stays hover-gated.
    expect(m.el.querySelector('.dsha-mem-act')).not.toBeNull()
    expect(m.el.querySelector('.dsha-mem-pencil')).not.toBeNull()
    expect(styleText).toContain('.dsha-mem-act{display:inline-flex')
    expect(styleText).not.toContain('.dsha-mem-act{opacity:0')
    expect(styleText).toContain('.dsha-mem-item:hover .dsha-mem-pencil')

    // Every class the panel renders has a rule in the stylesheet the theme installed.
    const defined = new Set([...styleText.matchAll(/\.(dsha-[\w-]+)/g)].map(match => match[1]))
    const used = new Set<string>()
    for (const node of m.el.querySelectorAll('[class]')) for (const name of node.classList) if (name.startsWith('dsha-')) used.add(name)
    expect(used.size).toBeGreaterThan(0)
    expect([...used].filter(name => !defined.has(name))).toEqual([])

    // The classes BUG-127 named are covered, including the one `pnpm walk` caught later.
    for (const name of ['dsha-mem-prov', 'dsha-dock-rows', 'dsha-dock-row', 'dsha-pending-block', 'dsha-pending-row', 'dsha-pending-label', 'dsha-pending-input', 'dsha-adv-details']) {
      expect(defined.has(name), name).toBe(true)
    }
    // Narrow panes collapse the deliverable grid by container width, not viewport width.
    expect(styleText).toContain('.dsha-view-wrap,.dsha-page-content{container-type:inline-size;}')
    expect(styleText).toContain('@container (max-width:900px){.dsha-file-grid{grid-template-columns:minmax(0,1fr);}}')
    m.unmount()
    disposeTheme?.()
  })
})

describe('BUG-130 blank specialist first screen', () => {
  it('gives the explainer a full row, keeps three starters on one line, and never doubles the stop', async () => {
    let disposeTheme: (() => void) | undefined
    installThemeVars({ effect: run => { disposeTheme = run() } })
    const store = makeStore(true)
    await store.refresh()
    const Hero = createHeroSeatChip(makeCtx(), store) as (props: { sessionId?: string }) => React.ReactElement | null
    const m = await mount(React.createElement(Hero, { sessionId: 'session-research-blank' }))

    const onboard = m.el.querySelector('[data-testid="dsha-specialist-onboarding"]')
    expect(onboard).not.toBeNull()
    const intro = m.el.querySelector('[data-testid="dsha-specialist-intro"]')
    expect(intro?.className).toContain('dsha-specialist-intro')
    expect(onboard?.querySelectorAll('.dsha-hero-starter').length).toBe(3)
    expect(m.el.querySelectorAll('.dsha-hero-starter').length).toBe(4) // 3 starters +「← 返回」

    const text = m.el.textContent ?? ''
    expect(text).toContain('公网情报与证据包。现在空白')
    expect(text).not.toContain('。。')

    const styleText = document.getElementById('dsha-theme-vars')?.textContent ?? ''
    expect(styleText).toContain('.dsha-specialist-intro{grid-column:1/-1;')
    m.unmount()
    disposeTheme?.()
  })
})

describe('client audit batch (BUG-128/129/151/152/153)', () => {
  const LEDGER = [
    '- [ ] `cmt-1` 周五前把预算表发给财务总监 <!-- session=session-99887766-5544-3322-1100-aabbccddeeff | turn=2 | quote=周五前一定发 | due=2026-11-20T00:00:00.000Z | dedupe=aaaa -->',
    '- [-] `cmt-2` 已作废的旧任务 <!-- session=session-x | turn=1 | quote=q | dedupe=bbbb -->',
    '- [x] `cmt-3` 已完成的简报 <!-- session=session-x | turn=1 | quote=q | dedupe=cccc -->',
  ].join('\n')

  function storeWithRoutines(): CabinetClientStore {
    const base = makeStore()
    const payload = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {},
      matters: [], recentDispatches: [], memoryProposalHistory: PROPOSALS, memoryProposals: [], inboxArrivals: [], activeDispatches: [],
      turnIntentBySession: {},
      routines: [{
        id: 'morning-brief', title: '晨报', description: '每天汇总', trigger: 'desk-inbox' as const, triggerLabel: '收件箱新文件',
        prompt: '汇总', enabled: true, sourceSessionId: 'session-99887766-5544-3322-1100-aabbccddeeff', sourceQuote: '每天给我晨报',
      }],
    }
    const fetchFn: FetchLike = async input => {
      if (input.startsWith('api/cabinet.state')) return Response.json(payload)
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        const content = key === 'USER.md' ? USER_MEMORY : key === 'shared/commitments.md' ? LEDGER : ''
        return Response.json({ ok: true, key, content })
      }
      if (input.startsWith('api/cabinet.commitments')) return Response.json({ ok: true })
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    }
    const store = new CabinetClientStore(fetchFn)
    void base
    return store
  }

  it('BUG-128: the rail entry carries the primary name and the routines panel states its boundary', async () => {
    const store = storeWithRoutines()
    await store.refresh()
    const registered: Array<{ decl: { label?: () => string }; comp: unknown }> = []
    const ctx = {
      ...makeCtx(),
      slots: { inject: (_name: string, contribute: () => unknown) => contribute(), register: (decl: { label?: () => string }, comp: unknown) => { registered.push({ decl, comp }); return () => {} } },
    } as unknown as ClientContext
    registerBrandAndHome(ctx, store)
    const home = registered.find(entry => entry.decl.label?.() === '私人主理人')
    expect(home).toBeDefined()

    const Panel = createRoutinesPanel(ctx, store)
    const m = await mount(React.createElement(Panel))
    expect(m.el.querySelector('h1')?.textContent).toBe('流程规则')
    expect(m.el.textContent).toContain('自动化任务')
    expect(m.el.querySelector('[data-testid="dsha-routines-open-schedules"]')).not.toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-routine-source-morning-brief"]')?.textContent).toBe('来源对话 99887766')
    m.unmount()
  })

  it('BUG-129: 深想 moves the native effort to high and 快答 returns to low', async () => {
    const selections: Array<{ reasoningEffort?: string }> = []
    let effort = 'low'
    const directory = {
      store: { getSnapshot: () => ({ current: { provider: 'deepseek', model: 'v4', reasoningEffort: effort }, groups: [{ models: [{ id: 'v4', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }] }) },
      select: async (selection: { reasoningEffort?: string }) => { selections.push(selection); effort = selection.reasoningEffort ?? effort; return { ok: true } },
    }
    const registered: Array<{ comp: unknown }> = []
    const ctx: ClientContext = {
      ...makeCtx(),
      slots: { inject: (_name, contribute) => contribute(), register: (_decl, comp) => { registered.push({ comp }); return () => {} } },
      inject: (deps, callback) => { if (deps.includes('modelDirectories')) callback({ ...makeCtx(), get: () => ({ directoryFor: () => directory }) }); return undefined },
    }
    const store = storeWithRoutines()
    await store.refresh()
    registerComposerControls(ctx, store)
    const Composer = registered[0]?.comp as (props: { sessionId?: string }) => React.ReactElement | null
    const m = await mount(React.createElement(Composer, { sessionId: SEAT.currentSessionId }))

    const deep = m.el.querySelector('[data-testid="dsha-input-depth-deep"]') as HTMLButtonElement
    await act(async () => { deep.click(); await Promise.resolve(); await Promise.resolve() })
    expect(selections.at(-1)?.reasoningEffort).toBe('high')

    const quick = m.el.querySelector('[data-testid="dsha-input-depth-quick"]') as HTMLButtonElement
    await act(async () => { quick.click(); await Promise.resolve(); await Promise.resolve() })
    expect(selections.at(-1)?.reasoningEffort).toBe('low')
    m.unmount()
  })

  it('BUG-151/152: restate closes the editor and its undo really writes back; ledger rows render clean', async () => {
    let overlay: Promise<{ unmount: () => void }> | undefined
    const ctx = {
      ...makeCtx(),
      slots: { inject: (_name: string, contribute: () => unknown) => contribute(), register: (_decl: unknown, comp: unknown) => { overlay = mount(React.createElement(comp as () => React.ReactElement)); return () => {} } },
    } as unknown as ClientContext
    registerToastOverlay(ctx)
    await overlay

    const calls: Array<Record<string, unknown>> = []
    const store = storeWithRoutines()
    await store.refresh()
    const original = store.commitmentsOp.bind(store)
    store.commitmentsOp = (payload: never) => { calls.push(payload as unknown as Record<string, unknown>); return original(payload) }

    const Panel = createMemoryHubPanel(ctx, store)
    const m = await mount(React.createElement(Panel))

    const text = m.el.textContent ?? ''
    expect(text).toContain('周五前把预算表发给财务总监')
    expect(text).not.toContain('<!--')
    expect(text).not.toContain('cmt-1')
    expect(text).not.toContain('已作废的旧任务')
    expect(text).toContain('已完成的简报')

    const restate = m.el.querySelector('[data-testid="dsha-overdue-restate-cmt-1"]') as HTMLButtonElement
    await act(async () => { restate.click(); await Promise.resolve() })
    const editor = m.el.querySelector('textarea') as HTMLTextAreaElement
    expect(editor).not.toBeNull()
    await act(async () => {
      editor.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Enter', shiftKey: false, preventDefault: () => {} }))
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(m.el.querySelector('textarea')).toBeNull()
    expect(calls.some(call => call.action === 'edit' && call.id === 'cmt-1')).toBe(true)

    const undo = document.querySelector('[data-testid="toast-action"]') as HTMLButtonElement | null
    expect(undo).not.toBeNull()
    await act(async () => { undo!.click(); await Promise.resolve(); await Promise.resolve() })
    expect(calls.filter(call => call.action === 'edit' && call.id === 'cmt-1').length).toBe(2)
    m.unmount()
    await overlay?.then(entry => { entry.unmount() })
  })
})

describe('client audit batch 2 (BUG-171/174/175)', () => {
  function mutableStore() {
    let userContent = '# 我的画像\n- 预算口径：按季度复核\n'
    let proposalStatus: 'pending' | 'applied' = 'pending'
    const payload = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {},
      matters: [{
        matterId: 'mtr-1', title: '活动预算', originSessionId: SEAT.currentSessionId, sessionId: 'session-matter-1',
        status: 'pending_confirm' as const, createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-01T08:00:00.000Z',
        linkedDispatchIds: [], deliverableDirs: [], pendingItems: [{ id: 'i1', label: '预算档位', source: 'deliverable' }],
      }],
      recentDispatches: [], activeDispatches: [], inboxArrivals: [], routines: [], turnIntentBySession: {},
      memoryProposals: [{ id: 'p1', targetFile: 'USER.md', bullet: '预算口径：按季度复核', origin: 'user-explicit', untrustedContext: false, status: proposalStatus, createdAt: '2026-12-01T08:00:00.000Z', sessionId: SEAT.currentSessionId }],
      memoryProposalHistory: [],
    }
    const fetchFn: FetchLike = async input => {
      if (input.startsWith('api/cabinet.state')) return Response.json({ ...payload, memoryProposals: [{ ...payload.memoryProposals[0], status: proposalStatus }] })
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: key === 'USER.md' ? userContent : '' })
      }
      if (input.startsWith('api/cabinet.memory-proposal')) { proposalStatus = 'applied'; return Response.json({ ok: true }) }
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    }
    return { store: new CabinetClientStore(fetchFn), setContent: (next: string) => { userContent = next }, setStatus: (next: 'pending' | 'applied') => { proposalStatus = next } }
  }

  it('BUG-171: refetches memory files after a proposal is confirmed', async () => {
    const { store, setContent, setStatus } = mutableStore()
    await store.refresh()
    const Panel = createMemoryHubPanel(makeCtx(), store)
    const m = await mount(React.createElement(Panel))
    expect(m.el.textContent).toContain('按季度复核')
    setContent('# 我的画像\n- 预算口径：按半年复核\n')
    setStatus('applied')
    await act(async () => { await store.refresh(true); await Promise.resolve() })
    expect(m.el.textContent).toContain('按半年复核')
    m.unmount()
  })

  it('BUG-174: a typed pending answer survives a re-render (same composite key)', async () => {
    const { store } = mutableStore()
    await store.refresh()
    const View = createProgressView(makeCtx(), store)
    const m = await mount(React.createElement(View, { sessionId: SEAT.currentSessionId }))
    const find = () => m.el.querySelector('[data-testid="dsha-board-pending-input-i1"]') as HTMLInputElement | null
    const input = find()
    expect(input).not.toBeNull()
    // React's value tracker ignores a plain `.value =` write; go through the native setter.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, 'B 档')
    await act(async () => { input!.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => { await store.refresh(true); await Promise.resolve() })
    expect(find()?.value).toBe('B 档')
    m.unmount()
  })

  it('BUG-175: warn/err dock pills paint on an opaque base instead of a translucent tint', () => {
    let dispose: (() => void) | undefined
    installThemeVars({ effect: run => { dispose = run() } })
    const css = document.getElementById('dsha-theme-vars')?.textContent ?? ''
    expect(css).toContain('.dsha-dock-pill.warn{background:linear-gradient(var(--dsha-warn-tint),var(--dsha-warn-tint)),var(--dsw-alias-bg-layer-1)')
    expect(css).toContain('.dsha-dock-pill.err{background:linear-gradient(rgba(239,68,68,.09),rgba(239,68,68,.09)),var(--dsw-alias-bg-layer-1)')
    expect(css).toContain('backdrop-filter:blur(8px)')
    dispose?.()
  })
})

describe('BUG-169 client half', () => {
  it('routes an untrusted overwrite through the risk acknowledgement and sends confirmUntrusted', async () => {
    const posts: Array<Record<string, unknown>> = []
    const conflict = {
      id: 'cfl-ext', targetFile: 'shared/MEMORY.md', existingClaim: '结算周期 30 天', proposedClaim: '结算周期 90 天',
      sourceSessionId: 'sess-ext', untrusted: true, detectedAt: '2026-12-01T08:00:00.000Z', status: 'pending',
    }
    const payload = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
      conflicts: [conflict], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {}, matters: [],
      recentDispatches: [], activeDispatches: [], inboxArrivals: [], routines: [], turnIntentBySession: {},
      memoryProposals: [], memoryProposalHistory: [],
    }
    const fetchFn: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.state')) return Response.json(payload)
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: '' })
      }
      if (input.startsWith('api/cabinet.conflict')) {
        posts.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
        return Response.json({ ok: true, conflicts: [] })
      }
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const Panel = createMemoryHubPanel(makeCtx(), store)
    const m = await mount(React.createElement(Panel))

    const accept = m.el.querySelector('[data-testid="dsha-memhub-conflict-accept-cfl-ext"]') as HTMLButtonElement
    await act(async () => { accept.click(); await Promise.resolve() })
    expect(posts).toHaveLength(0)

    const checkbox = document.querySelector('input[type="checkbox"]') as HTMLInputElement
    await act(async () => { checkbox.click(); await Promise.resolve() })
    const confirm = [...document.querySelectorAll('button')].find(button => button.textContent === '确认采纳') as HTMLButtonElement
    expect(confirm).toBeDefined()
    await act(async () => { confirm.click(); await Promise.resolve(); await Promise.resolve() })
    expect(posts[0]?.confirmUntrusted).toBe(true)
    m.unmount()
  })
})
