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
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'lightningcss'
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { waitFor } from '@testing-library/react'
import { CabinetClientStore, type FetchLike } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import type { ChatTurnSnapshot } from '../../packages/dsh-smart-assistant/src/client/conversation/matter-cards'
import type { SlotComponent } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import type { ClientContext } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { registerToastOverlay } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { installThemeVars } from '../../packages/dsh-smart-assistant/src/client/contract/theme'
import { createCabinetPanel, maybeFocusPrimaryOnDay0, resetCabinetPanelDrafts } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import { createAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import { createAssistantPinAction } from '../../packages/dsh-smart-assistant/src/client/conversation/assistant-actions'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { createMatterTurnTail } from '../../packages/dsh-smart-assistant/src/client/conversation/matter-cards'
import { registerActionBoard } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { registerBrandAndHome } from '../../packages/dsh-smart-assistant/src/client/board/brand-and-home'
import { applyTurnIntentWithSync, registerComposerControls, syncDepthToNative } from '../../packages/dsh-smart-assistant/src/client/conversation/composer-controls'
import { createReaderTabBody, createRightSidebarGuide, encodeReaderResource, openDeliverableInReader } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'
import { createRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'
import { cleanPreview, createProgressView } from '../../packages/dsh-smart-assistant/src/client/conversation/session-views'
import { createHeroSeatChip } from '../../packages/dsh-smart-assistant/src/client/conversation/sidebar-slots'
import sharedStyles from '../../packages/dsh-smart-assistant/src/client/contract/shared.module.css'
import convStyles from '../../packages/dsh-smart-assistant/src/client/conversation/conversation.module.css'
import panelStyles from '../../packages/dsh-smart-assistant/src/client/panels/panels.module.css'
import readerStyles from '../../packages/dsh-smart-assistant/src/client/reader/reader.module.css'

vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const stub = Object.fromEntries(Object.keys(actual).map(k => [k, undefined]))
  return {
    ...stub,
    // Only the Toast is faked: it is the surface BUG-151's undo button lives on, and the shipped
    // component is a vendor slot we do not render in happy-dom.
    Toast: (props: {
      readonly text: string
      readonly actions?: readonly { readonly label: string; readonly onClick: () => void }[]
      readonly onDone?: () => void
    }) =>
      React.createElement('div', { 'data-testid': 'toast' }, props.text,
        ...(props.actions ?? []).map((action, index) => React.createElement('button', {
          key: String(index),
          type: 'button',
          'data-testid': 'toast-action',
          onClick: () => { props.onDone?.(); action.onClick() },
        }, action.label))),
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

const containers: HTMLElement[] = []
afterEach(() => {
  while (containers.length > 0) containers.pop()!.remove()
})

function parseBodyJson(init?: RequestInit): Record<string, unknown> {
  const raw = typeof init?.body === 'string' ? init.body : '{}'
  return JSON.parse(raw) as Record<string, unknown>
}

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
}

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
  const fetchFn: FetchLike = async (input) => {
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

describe('handoff preview (BUG-131)', () => {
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

describe('companion tab scroll anchor (BUG-126)', () => {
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
    await act(async () => { await new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve() }) }) })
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

describe('memory provenance and CSS coverage (BUG-127)', () => {
  it('names the source session instead of the bare `session-` prefix, and keeps actions visible', async () => {
    let disposeTheme: (() => void) | undefined
    installThemeVars({ effect: (run) => { disposeTheme = run() } })
    const styleText = document.getElementById('dsha-theme-vars')?.textContent ?? ''

    const store = makeStore()
    await store.refresh()
    const Panel = createMemoryHubPanel(makeCtx(), store)
    const m = await mount(React.createElement(Panel))

    const text = m.el.textContent ?? ''
    expect(text).toContain('来源会话 9ccde8f7')
    expect(text).toContain('来源会话 私人主理人')
    expect(text).not.toContain('来源会话 session-')

    // The actions live in the always-on container without a duplicate hover-only pencil button (F-31).
    const sharedMod = compileClientModuleCss('contract/shared.module.css')
    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    const panelsMod = compileClientModuleCss('panels/panels.module.css')
    expect(m.el.querySelector('[data-dsha-mem-act]')).not.toBeNull()
    expect(m.el.querySelector('[data-dsha-mem-pencil]')).toBeNull()
    expect(sharedMod.css).toMatch(new RegExp(`\\.${sharedMod.exports.memAct}\\{[^}]*display:inline-flex`))
    expect(sharedMod.css).not.toMatch(new RegExp(`\\.${sharedMod.exports.memAct}\\{[^}]*opacity:0`))

    // CSS Modules compile every local key expected by BUG-127, and styleText installs surface vars.
    expect(styleText).toContain('--dsha-')
    expect(panelsMod.exports.memProv).toBeTruthy()
    expect(panelStyles.memProv).toBeTruthy()
    for (const key of ['pendingBlock', 'pendingRow', 'pendingLabel', 'pendingInput', 'advDetails']) {
      expect(sharedMod.exports[key], key).toBeTruthy()
      expect(sharedStyles[key], key).toBeTruthy()
    }
    for (const key of ['dockBar', 'dockPill', 'dockTxt']) {
      expect(convMod.exports[key], key).toBeTruthy()
      expect(convStyles[key], key).toBeTruthy()
    }
    expect(panelsMod.css).toBeTruthy()
    // Narrow panes collapse the deliverable grid by container width, not viewport width.
    expect(sharedMod.css).toMatch(new RegExp(`\\.${sharedMod.exports.viewWrap}\\{[^}]*container-type:inline-size`))
    expect(sharedMod.css).toMatch(new RegExp(`\\.${sharedMod.exports.pageContent}\\{[^}]*container-type:inline-size`))
    expect(sharedMod.css).toContain(`@container (width<=560px){.${sharedMod.exports.fileGrid}{grid-template-columns:minmax(0,1fr)}`)
    m.unmount()
    disposeTheme?.()
  })
})

describe('blank specialist first screen (BUG-130)', () => {
  it('gives the explainer a full row, keeps three starters on one line, and never doubles the stop', async () => {
    let disposeTheme: (() => void) | undefined
    installThemeVars({ effect: (run) => { disposeTheme = run() } })
    const store = makeStore(true)
    await store.refresh()
    const Hero = createHeroSeatChip(makeCtx(), store) as (props: { sessionId?: string }) => React.ReactElement | null
    const m = await mount(React.createElement(Hero, { sessionId: 'session-research-blank' }))

    const onboard = m.el.querySelector('[data-testid="dsha-specialist-onboarding"]')
    expect(onboard).not.toBeNull()
    const intro = m.el.querySelector('[data-testid="dsha-specialist-intro"]')
    expect(intro?.className).toContain(convStyles.specialistIntro)
    expect(onboard?.querySelectorAll('[data-dsha-hero-starter]').length).toBe(3)
    expect(m.el.querySelectorAll('[data-dsha-hero-starter]').length).toBe(4) // 3 starters +「← 返回」

    const text = m.el.textContent ?? ''
    expect(text).toContain('公网情报与证据包。当前尚未分配任务')
    expect(text).not.toContain('。。')

    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    expect(convMod.css).toMatch(new RegExp(`\\.${convMod.exports.specialistIntro}\\{[^}]*grid-column:1/-1`))
    m.unmount()
    disposeTheme?.()
  })

  it('shows active/archived matter engagement honestly on blank specialist Hero and avoids overclaiming general specialists', async () => {
    const secretary = {
      id: 'secretary', displayName: '机要秘书', roleSummary: '日程与档案维护。',
      preset: 'cabinet-general' as const, clearance: 'confidential' as const,
      canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '秘', color: '#7c3aed',
      currentSessionId: 'session-sec-blank',
    }
    const basePayload = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH, secretary] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
      seatBlankById: { research: true, secretary: true },
      recentDispatches: [], activeDispatches: [], memoryProposalHistory: [], memoryProposals: [], inboxArrivals: [],
      turnIntentBySession: {}, routines: [],
      matters: [{
        matterId: 'm-hot', title: '上海火锅聚会', sessionId: 'sess-m-hot', originSessionId: 'session-chief', linkedDispatchIds: [], status: 'pending_confirm' as const,
        createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T01:00:00.000Z',
        deliverableDirs: [], specialistChildren: { research: 'child-res-1' },
      }, {
        matterId: 'm-arch', title: '已归档事项', sessionId: 'sess-m-arch', originSessionId: 'session-chief', linkedDispatchIds: [], status: 'archived' as const,
        createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
        deliverableDirs: [], specialistChildren: { secretary: 'child-sec-old' },
      }],
    }
    const store = new CabinetClientStore(async () => Response.json(basePayload))
    await store.refresh()
    const Hero = createHeroSeatChip(makeCtx(), store) as (props: { sessionId?: string }) => React.ReactElement | null
    const mRes = await mount(React.createElement(Hero, { sessionId: 'session-research-blank' }))
    const onboard = mRes.el.querySelector('[data-testid="dsha-specialist-onboarding"]')!
    expect(onboard.querySelectorAll('[data-dsha-hero-starter]').length).toBe(3)
    expect(mRes.el.textContent).toContain('已参与 1 件在办事项')
    expect(mRes.el.textContent).not.toContain('还没接到过任务')
    expect(mRes.el.querySelector('[data-testid="dsha-hero-role-matter-open"]')).not.toBeNull()
    expect(mRes.el.querySelector('[data-testid="dsha-hero-role-matter-preview"]')).not.toBeNull()
    mRes.unmount()

    const mSec = await mount(React.createElement(Hero, { sessionId: 'session-sec-blank' }))
    const secBoundary = mSec.el.querySelector('[data-testid="dsha-specialist-boundary"]')?.textContent ?? ''
    expect(secBoundary).toContain('不跨席派单')
    expect(secBoundary).not.toContain('主控')
    expect(mSec.el.textContent).toContain('曾参与 1 件已归档事项')
    expect(mSec.el.textContent).not.toContain('还没接到过任务')
    mSec.unmount()

    const Panel = createCabinetPanel(makeCtx(), store)
    const mPanel = await mount(React.createElement(Panel))
    expect(mPanel.el.textContent).toContain('在办 1 件事')
    expect(mPanel.el.textContent).toContain('综合辅助 · 专席')
    const secCardText = [...mPanel.el.querySelectorAll('div')].find(el =>
      el.querySelector('[data-testid="dsha-seat-open-secretary"]') !== null
      && el.querySelectorAll('[data-testid^="dsha-seat-open-"]').length === 1)?.textContent ?? ''
    expect(secCardText).toContain('机要秘书')
    expect(secCardText).toContain('按需唤醒')
    expect(secCardText).not.toContain('在办')
    expect(secCardText).not.toContain('就绪')
    mPanel.unmount()

    // Live useSessionStatus promotes active specialist card to Running in My Team,
    // and simultaneous waiting + running keeps Needs review ahead of Running (matching buildRoleBoardEntries).
    const mPanelLive = await mount(React.createElement(Panel, {
      useSessionStatus: sel => sel(new Map([['child-res-1', { running: true, pendingInteraction: undefined, completionUnread: false }]])),
    }))
    const resLiveCardText = [...mPanelLive.el.querySelectorAll('div')].find(el =>
      el.querySelector('[data-testid="dsha-seat-open-research"]') !== null
      && el.querySelectorAll('[data-testid^="dsha-seat-open-"]').length === 1)?.textContent ?? ''
    expect(resLiveCardText).toContain('调研与情报官')
    expect(resLiveCardText).toContain('执行中')
    mPanelLive.unmount()

    // Native archivedSet hides an un-synced active matter so My Team falls back to Standby.
    const mPanelArch = await mount(React.createElement(Panel, {
      useWorkspaces: sel => sel({ archivedSessionIds: ['sess-m-hot'] }),
    }))
    const resArchCardText = [...mPanelArch.el.querySelectorAll('div')].find(el =>
      el.querySelector('[data-testid="dsha-seat-open-research"]') !== null
      && el.querySelectorAll('[data-testid^="dsha-seat-open-"]').length === 1)?.textContent ?? ''
    expect(resArchCardText).toContain('按需唤醒')
    expect(resArchCardText).not.toContain('在办')
    mPanelArch.unmount()

    // Multiple active matters expose Hero NMenu switcher AND waiting beats running in My Team.
    const multiPayload = {
      ...basePayload,
      matters: [
        ...basePayload.matters,
        {
          matterId: 'm-hot-2', title: '二期竞品调研', sessionId: 'sess-m-hot-2', originSessionId: 'session-chief', linkedDispatchIds: [], status: 'active' as const,
          createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T01:00:00.000Z',
          deliverableDirs: [], specialistChildren: { research: 'child-res-2' },
        },
      ],
    }
    const multiStore = new CabinetClientStore(async () => Response.json(multiPayload))
    await multiStore.refresh()
    const MultiPanel = createCabinetPanel(makeCtx(), multiStore)
    const mPanelWaitWins = await mount(React.createElement(MultiPanel, {
      useSessionStatus: sel => sel(new Map([
        ['child-res-1', { running: true, pendingInteraction: undefined, completionUnread: false }],
        ['child-res-2', { running: false, pendingInteraction: { id: 'p-1', kind: 'approval' }, completionUnread: false }],
      ])),
    }))
    const resWaitText = [...mPanelWaitWins.el.querySelectorAll('div')].find(el =>
      el.querySelector('[data-testid="dsha-seat-open-research"]') !== null
      && el.querySelectorAll('[data-testid^="dsha-seat-open-"]').length === 1)?.textContent ?? ''
    expect(resWaitText).toContain('待你确认')
    expect(resWaitText).not.toContain('执行中')
    mPanelWaitWins.unmount()

    const MultiHero = createHeroSeatChip(makeCtx(), multiStore) as (props: { sessionId?: string }) => React.ReactElement | null
    const mMulti = await mount(React.createElement(MultiHero, { sessionId: 'session-research-blank' }))
    const moreBtn = mMulti.el.querySelector('[data-testid="dsha-hero-role-matters-more"]') as HTMLButtonElement | null
    expect(moreBtn).not.toBeNull()
    expect(moreBtn?.textContent).toContain('其余 1 件')
    await act(async () => { moreBtn?.click() })
    expect(document.body.textContent).toContain('上海火锅聚会')
    expect(document.body.textContent).toContain('二期竞品调研')
    mMulti.unmount()
  })

  it('wires attribution receiptStale cleanly in mounted createReaderTabBody across file switches', async () => {
    const readerStore = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: [SEAT, RESEARCH] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, matters: [],
          activeDispatches: [], recentDispatches: [],
        })
      }
      if (input.startsWith('api/cabinet.deliverable')) {
        const sp = new URL(input, 'http://localhost').searchParams
        const file = sp.get('file') ?? 'README.md'
        if (file === 'appendix.md') {
          return Response.json({
            ok: true,
            bundle: {
              ok: true, dir: 'deliverables/self-edit', files: ['README.md', 'appendix.md'],
              primaryFile: 'appendix.md', primaryContent: '# Appendix\n\nQualitative.', truncated: false, citations: [],
            },
            attribution: { authorSeatId: SEAT.id, authorLabel: SEAT.displayName },
          })
        }
        return Response.json({
          ok: true,
          bundle: {
            ok: true, dir: 'deliverables/self-edit', files: ['README.md', 'appendix.md'],
            primaryFile: 'README.md', primaryContent: '# Self\n\n- Sum 999', truncated: false, citations: [],
          },
          attribution: {
            authorSeatId: SEAT.id, authorLabel: SEAT.displayName,
            verifierSeatId: SEAT.id, verifierLabel: SEAT.displayName, receiptStale: true,
          },
        })
      }
      return Response.json({ ok: true })
    })
    await readerStore.refresh()
    const Reader = createReaderTabBody(readerStore)
    const m = await mount(React.createElement(Reader, {
      sessionId: SEAT.currentSessionId,
      useTabInfo: () => ({
        sidebar: { expanded: true, fullscreen: false },
        panel: { id: 'reader' },
        tab: {
          id: 'reader', kind: 'reader', contentId: encodeReaderResource({ dir: 'deliverables/self-edit', title: '自核' }),
          visible: true, navigation: { params: { dir: 'deliverables/self-edit', title: '自核' }, revision: 1 },
          actions: { close: () => {}, openTab: () => {} },
        },
      }),
    }))
    await waitFor(() => { expect(m.el.textContent).toContain('正文已变') })
    expect(m.el.textContent).toContain(`${SEAT.displayName}起草 · 曾由${SEAT.displayName}复核（正文已变）`)
    const appBtn = [...m.el.querySelectorAll('button')].find(b => b.textContent === 'appendix.md')
    expect(appBtn).toBeDefined()
    await act(async () => { appBtn!.click() })
    await waitFor(() => { expect(m.el.textContent).toContain('Qualitative.') })
    expect(m.el.textContent).toContain(`${SEAT.displayName}起草`)
    expect(m.el.textContent).not.toContain('正文已变')
    m.unmount()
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
    const fetchFn: FetchLike = async (input) => {
      if (input.startsWith('api/cabinet.state')) return Response.json(payload)
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        const content = key === 'USER.md' ? USER_MEMORY : key === 'shared/commitments.md' ? LEDGER : ''
        return Response.json({ ok: true, key, content })
      }
      if (input.startsWith('api/cabinet.commitments')) return Response.json({ ok: true })
      if (input.startsWith('api/cabinet.turn-intent')) return Response.json({ ok: true, intent: { depthMode: 'quick' }, turnIntentBySession: { [SEAT.currentSessionId]: { depthMode: 'deep' } } })
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    }
    const store = new CabinetClientStore(fetchFn)
    void base
    return store
  }

  it('the rail entry carries the primary name and the routines panel states its boundary', async () => {
    const store = storeWithRoutines()
    await store.refresh()
    const registered: Array<{ decl: { readonly name?: string }; comp: unknown }> = []
    const ctx: ClientContext = {
      ...makeCtx(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (decl, comp) => {
          registered.push({ decl, comp })
          return () => {}
        },
      },
    }
    registerBrandAndHome(ctx, store)
    registerActionBoard(ctx, store)
    const Board = registered.find(entry => entry.decl.name === 'sidebar.workspaces')?.comp as (() => React.ReactElement) | undefined
    expect(Board).toBeDefined()
    const mBoard = await mount(React.createElement(Board!))
    expect(mBoard.el.querySelector('[data-testid="dsha-home-anchor"]')?.textContent).toContain('私人主理人')
    mBoard.unmount()

    const Panel = createRoutinesPanel(ctx, store)
    const m = await mount(React.createElement(Panel))
    expect(m.el.querySelector('h1')?.textContent).toBe('例行事务')
    expect(m.el.textContent).toContain('自动化任务')
    expect(m.el.querySelector('[data-testid="dsha-routines-open-schedules"]')).not.toBeNull()
    expect(m.el.querySelector('[data-testid="dsha-routine-source-morning-brief"]')?.textContent).toBe('来源对话 99887766')
    m.unmount()
  })

  it('深想 moves the native effort to high and 快答 returns to low', async () => {
    const selections: Array<{ reasoningEffort?: string }> = []
    let effort = 'low'
    const directory = {
      store: { getSnapshot: () => ({ current: { provider: 'deepseek', model: 'v4', reasoningEffort: effort }, groups: [{ models: [{ id: 'v4', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }] }) },
      select: async (selection: { reasoningEffort?: string }) => {
        selections.push(selection)
        effort = selection.reasoningEffort ?? effort
        return { ok: true }
      },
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

  it('/152: restate closes the editor and its undo really writes back; ledger rows render clean', async () => {
    let overlay: Promise<{ unmount: () => void }> | undefined
    const ctx: ClientContext = {
      ...makeCtx(),
      slots: {
        inject: (_name, contribute) => contribute(),
        register: (_decl, comp) => {
          overlay = mount(React.createElement(comp as () => React.ReactElement))
          return () => {}
        },
      },
    }
    registerToastOverlay(ctx)
    await overlay

    const calls: Array<Record<string, unknown>> = []
    const store = storeWithRoutines()
    await store.refresh()
    const original = store.commitmentsOp.bind(store)
    store.commitmentsOp = (payload: never) => { calls.push(payload); return original(payload) }

    const HubCheck = createMemoryHubPanel(ctx, store)
    const mh = await mount(React.createElement(HubCheck))
    expect(mh.el.querySelector('[data-testid="dsha-memhub-overdue"]')).toBeNull()
    mh.unmount()

    const Panel = createRoutinesPanel(ctx, store)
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
    await overlay?.then((entry) => { entry.unmount() })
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
    const fetchFn: FetchLike = async (input) => {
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

  it('refetches memory files after a proposal is confirmed', async () => {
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

  it('a typed pending answer survives a re-render (same composite key)', async () => {
    const { store } = mutableStore()
    await store.refresh()
    const View = createProgressView(makeCtx(), store)
    const m = await mount(React.createElement(View, { sessionId: SEAT.currentSessionId }))
    const find = () => m.el.querySelector<HTMLInputElement>('[data-testid="dsha-board-pending-input-i1"]')
    const input = find()
    expect(input).not.toBeNull()
    // React's value tracker ignores a plain `.value =` write; go through the native setter.
    setNativeControlValue(input!, 'B 档')
    await act(async () => { input!.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => { await store.refresh(true); await Promise.resolve() })
    expect(find()?.value).toBe('B 档')
    m.unmount()
  })

  it('warn/err dock pills paint on an opaque base instead of a translucent tint', () => {
    const convMod = compileClientModuleCss('conversation/conversation.module.css')
    expect(convMod.css).toContain(`.${convMod.exports.dockPill}.${convMod.exports.warn}{background:linear-gradient(var(--dsha-warn-tint), var(--dsha-warn-tint)), var(--dsw-alias-bg-layer-1)`)
    expect(convMod.css).toContain(`.${convMod.exports.dockPill}.${convMod.exports.err}{background:linear-gradient(#ef444417, #ef444417), var(--dsw-alias-bg-layer-1)`)
    expect(convMod.css).toContain('backdrop-filter:blur(8px)')
  })
})

describe('client half (BUG-169)', () => {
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
        posts.push(parseBodyJson(init))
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

describe('Batch 5 client regressions (BUG-195/196/197/198/200/201/202/203/206)', () => {
  it('/198: rolls back failed turnIntent, ignores stale refresh, and surfaces HTTP status on HTML 502', async () => {
    let releaseRefresh!: (res: Response) => void
    let failTurnIntent = true
    const turnMap: Record<string, { depthMode: 'quick' | 'deep' }> = {}
    const statePayload = () => ({
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
      conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {},
      matters: [], recentDispatches: [], activeDispatches: [], inboxArrivals: [], routines: [],
      turnIntentBySession: { ...turnMap }, memoryProposals: [], memoryProposalHistory: [],
    })
    let delayFirstRefresh = false
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.state')) {
        if (delayFirstRefresh) {
          delayFirstRefresh = false
          return await new Promise<Response>((r) => { releaseRefresh = r })
        }
        return Response.json(statePayload())
      }
      if (input.startsWith('api/cabinet.turn-intent')) {
        if (failTurnIntent) return new Response('<html>Bad Gateway</html>', { status: 502 })
        const body = parseBodyJson(init) as { sessionId: string; depthMode?: 'quick' | 'deep' }
        turnMap[body.sessionId] = { depthMode: body.depthMode ?? 'quick' }
        return Response.json({ ok: true, intent: turnMap[body.sessionId], turnIntentBySession: { ...turnMap } })
      }
      if (input.startsWith('api/cabinet.desk')) return new Response('<html>502 Bad Gateway</html>', { status: 502 })
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    })
    await store.refresh()

    await expect(store.setTurnIntent(SEAT.currentSessionId, { depthMode: 'deep' })).rejects.toThrow('HTTP 502')
    expect(store.getSnapshot().turnIntentBySession?.[SEAT.currentSessionId]).toBeUndefined()

    delayFirstRefresh = true
    const inFlightRefresh = store.refresh(true)
    failTurnIntent = false
    await store.setTurnIntent(SEAT.currentSessionId, { depthMode: 'deep' })
    releaseRefresh(Response.json({ ...statePayload(), turnIntentBySession: { [SEAT.currentSessionId]: { depthMode: 'quick' } } }))
    await inFlightRefresh
    expect(store.getSnapshot().turnIntentBySession?.[SEAT.currentSessionId]?.depthMode).toBe('deep')

    await expect(store.deskOp({ action: 'relocate', deskDir: '/tmp/x' })).rejects.toThrow('HTTP 502')
    expect(store.getSnapshot().relocate).toBeUndefined()
  })

  it('/202: single-effort low-only model rejects deep mode, hero syncs/rolls back, and scope dispose clears modelDirectories', async () => {
    const cleanups: Array<() => void> = []
    const directory = {
      store: { getSnapshot: () => ({ current: { provider: 'deepseek', model: 'chat', reasoningEffort: 'low' }, groups: [{ models: [{ id: 'chat', reasoning: { efforts: [{ id: 'low' }] } }] }] }) },
      select: async () => ({ ok: true }),
    }
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
          manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {},
          matters: [], recentDispatches: [], activeDispatches: [], inboxArrivals: [], routines: [],
          turnIntentBySession: {}, memoryProposals: [], memoryProposalHistory: [],
        })
      }
      if (input.startsWith('api/cabinet.turn-intent')) {
        const body = parseBodyJson(init) as { sessionId: string; depthMode?: 'quick' | 'deep' }
        const intent = { depthMode: body.depthMode ?? 'quick' }
        return Response.json({ ok: true, intent, turnIntentBySession: { [body.sessionId]: intent } })
      }
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    })
    await store.refresh()

    const ctx: ClientContext = {
      ...makeCtx(),
      slots: { inject: (_name, contribute) => contribute(), register: () => () => {} },
      inject: (deps, callback) => {
        if (deps.includes('modelDirectories')) {
          callback({
            ...makeCtx(),
            effect: (run) => { const fn = run(); cleanups.push(fn); return fn },
            get: () => ({ directoryFor: () => directory }),
          })
        }
        return undefined
      },
    }
    registerComposerControls(ctx, store)
    expect(await syncDepthToNative(SEAT.currentSessionId, true)).toEqual({ ok: false, high: false })

    const Hero = createHeroSeatChip(ctx, store) as React.FC<{ sessionId?: string; inputActions?: { setDraft?: (t: string) => void } }>
    let draftSet = ''
    const m = await mount(React.createElement(Hero, {
      sessionId: SEAT.currentSessionId,
      inputActions: { setDraft: (v: string) => { draftSet = v } },
    }))
    const deepCard = m.el.querySelector('[data-testid="dsha-hero-starter-0"]') as HTMLButtonElement
    await act(async () => {
      deepCard.click()
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(draftSet).not.toBe('')
    expect(store.getSnapshot().turnIntentBySession?.[SEAT.currentSessionId]?.depthMode).toBe('quick')
    m.unmount()

    while (cleanups.length > 0) cleanups.pop()!()
    expect(await syncDepthToNative(SEAT.currentSessionId, true)).toEqual({ ok: true })
  })

  it('syncDepthToNative quick mode picks lowest thinking tier before falling back to off (F6 parity)', async () => {
    const selected: string[] = []
    let currentEfforts: Array<{ id: string }> = []
    const cleanups: Array<() => void> = []
    const directory = {
      store: {
        getSnapshot: () => ({
          current: { provider: 'deepseek', model: 'm', reasoningEffort: 'high' },
          groups: [{ models: [{ id: 'm', reasoning: { efforts: currentEfforts } }] }],
        }),
      },
      select: async (sel: { reasoningEffort?: string }) => {
        selected.push(sel.reasoningEffort ?? '')
        return { ok: true }
      },
    }
    const store = new CabinetClientStore(async () => Response.json({ ok: false }, { status: 404 }))
    const ctx: ClientContext = {
      ...makeCtx(),
      slots: { inject: (_name, contribute) => contribute(), register: () => () => {} },
      inject: (deps, callback) => {
        if (deps.includes('modelDirectories')) {
          callback({
            ...makeCtx(),
            effect: (run) => { const fn = run(); cleanups.push(fn); return fn },
            get: () => ({ directoryFor: () => directory }),
          })
        }
        return undefined
      },
    }
    registerComposerControls(ctx, store)
    try {
      currentEfforts = [{ id: 'off' }, { id: 'medium' }, { id: 'high' }]
      expect(await syncDepthToNative(SEAT.currentSessionId, false)).toEqual({ ok: true, high: true })
      currentEfforts = [{ id: 'off' }, { id: 'minimal' }, { id: 'high' }]
      expect(await syncDepthToNative(SEAT.currentSessionId, false)).toEqual({ ok: true, high: true })
      currentEfforts = [{ id: 'off' }, { id: 'high' }]
      expect(await syncDepthToNative(SEAT.currentSessionId, false)).toEqual({ ok: true, high: true })
      expect(selected).toEqual(['medium', 'minimal', 'off'])
    } finally {
      while (cleanups.length > 0) cleanups.pop()!()
    }
  })

  it('reader-tab ignores stale source response from a previous deliverable after switching target', async () => {
    let resolveSourceA!: (res: Response) => void
    const store = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        const dir = new URL(input, 'http://localhost').searchParams.get('dir') ?? ''
        return Response.json({
          ok: true,
          bundle: { ok: true, dir, files: ['memo.md'], primaryFile: 'memo.md', primaryContent: `## 事实\n- 来自 ${dir} (\`sources/${dir}.csv:L1\`)`, citations: [`sources/${dir}.csv`] },
        })
      }
      if (input.startsWith('api/cabinet.source')) {
        const target = new URL(input, 'http://localhost').searchParams.get('target') ?? ''
        if (target.includes('deliv-a')) return await new Promise<Response>((r) => { resolveSourceA = r })
        return Response.json({ ok: true, path: target, content: 'line-from-b', truncated: false })
      }
      return Response.json({ ok: true })
    })
    const Reader = createReaderTabBody(store)
    let currentDir = 'deliv-a'
    let rev = 1
    const makeProps = () => ({
      sessionId: SEAT.currentSessionId,
      useTabInfo: () => ({
        sidebar: { expanded: false, fullscreen: false },
        panel: { id: 'reader' },
        tab: { id: 'reader', kind: 'reader', contentId: 'cabinet-reader', visible: true, navigation: { params: { dir: currentDir, title: currentDir }, revision: rev }, actions: { close: () => {}, openTab: () => {} } },
      }),
    })
    const m = await mount(React.createElement(Reader, makeProps()))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const factA = m.el.querySelector(`.${readerStyles.readerItem}`) as HTMLButtonElement
    await act(async () => { factA.click(); await Promise.resolve() })

    currentDir = 'deliv-b'; rev = 2
    await act(async () => {
      m.root.render(React.createElement(Reader, makeProps()))
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    resolveSourceA(Response.json({ ok: true, path: 'sources/deliv-a.csv', content: 'STALE_LINE_A', truncated: false }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(m.el.textContent).not.toContain('STALE_LINE_A')
    m.unmount()
  })

  const makeSameTargetReaderProps = (getRev: () => number) => () => ({
    sessionId: SEAT.currentSessionId,
    useTabInfo: () => ({
      sidebar: { expanded: false, fullscreen: false },
      panel: { id: 'reader' },
      tab: { id: 'reader', kind: 'reader', contentId: 'cabinet-reader', visible: true, navigation: { params: { dir: 'deliverables/same-target', title: '同一交付' }, revision: getRev() }, actions: { close: () => {}, openTab: () => {} } },
    }),
  })

  it('same-target Reader refresh preserves an in-flight citation only while content is unchanged', async () => {
    const initialBundle = {
      ok: true as const,
      dir: 'deliverables/same-target',
      files: ['report.md'],
      primaryFile: 'report.md',
      primaryContent: '## 事实\n- 同一份交付的固定事实 (`inbox/same.csv:L2`)\n',
      citations: ['inbox/same.csv:L2'],
    }
    const changedBundle = {
      ...initialBundle,
      primaryContent: '## 事实\n- 修订后的交付事实 (`inbox/same.csv:L2`)\n',
    }
    let deliverableCalls = 0
    let sourceCalls = 0
    let resolveRefresh: ((res: Response) => void) | undefined
    const store = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        deliverableCalls += 1
        if (deliverableCalls === 1) return Response.json({ ok: true, bundle: initialBundle })
        if (deliverableCalls === 2) return await new Promise<Response>((resolve) => { resolveRefresh = resolve })
        return Response.json({ ok: true, bundle: changedBundle })
      }
      if (input.startsWith('api/cabinet.source')) {
        sourceCalls += 1
        return Response.json({ ok: true, path: 'inbox/same.csv', content: 'header\nSAME_TARGET_SOURCE', highlightLines: [2, 2], truncated: false })
      }
      return Response.json({ ok: true })
    })
    const Reader = createReaderTabBody(store)
    let rev = 1
    const makeProps = makeSameTargetReaderProps(() => rev)
    const m = await mount(React.createElement(Reader, makeProps()))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const firstFact = m.el.querySelector('[data-testid^="dsha-reader-fact-"]') as HTMLButtonElement | null
    expect(firstFact?.tagName).toBe('BUTTON')

    // J9's reopen reuses the reader and bumps navigation.revision while the prior content is still visible.
    rev = 2
    await act(async () => {
      m.root.render(React.createElement(Reader, makeProps()))
      for (let i = 0; i < 6 && deliverableCalls < 2; i += 1) await Promise.resolve()
    })
    expect(deliverableCalls).toBe(2)
    expect(resolveRefresh).toBeTypeOf('function')

    // User selects a cited fact while the same-target deliverable refresh is still in flight.
    const factDuringRefresh = m.el.querySelector('[data-testid^="dsha-reader-fact-"]') as HTMLButtonElement | null
    expect(factDuringRefresh?.tagName).toBe('BUTTON')
    await act(async () => { factDuringRefresh!.click() })
    await waitFor(() => {
      expect(sourceCalls).toBe(1)
      expect(m.el.textContent).toContain('SAME_TARGET_SOURCE')
    }, { timeout: 2_000 })

    // The refresh completes with identical content: the user's source selection must survive.
    await act(async () => { resolveRefresh!(Response.json({ ok: true, bundle: initialBundle })) })
    await waitFor(() => {
      expect(m.el.textContent).toContain('SAME_TARGET_SOURCE')
    }, { timeout: 2_000 })

    // Negative control: a same-target refresh with changed content must still clear the old source.
    rev = 3
    await act(async () => { m.root.render(React.createElement(Reader, makeProps())) })
    await waitFor(() => {
      expect(m.el.textContent).not.toContain('SAME_TARGET_SOURCE')
    }, { timeout: 2_000 })
    m.unmount()
  })

  it('recurrence: a same-target refresh must not invalidate an in-flight citation source', async () => {
    const initialBundle = {
      ok: true as const,
      dir: 'deliverables/same-target',
      files: ['report.md'],
      primaryFile: 'report.md',
      primaryContent: '## 事实\n- 同一份交付的固定事实 (`inbox/same.csv:L2`)\n',
      citations: ['inbox/same.csv:L2'],
    }
    const changedBundle = {
      ...initialBundle,
      primaryContent: '## 事实\n- 修订后的交付事实 (`inbox/same.csv:L2`)\n',
    }
    let deliverableCalls = 0
    let resolveRefresh: ((res: Response) => void) | undefined
    const pendingSources: Array<(res: Response) => void> = []
    const store = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        deliverableCalls += 1
        if (deliverableCalls === 1) return Response.json({ ok: true, bundle: initialBundle })
        if (deliverableCalls === 2) return await new Promise<Response>((resolve) => { resolveRefresh = resolve })
        return Response.json({ ok: true, bundle: changedBundle })
      }
      if (input.startsWith('api/cabinet.source')) {
        return await new Promise<Response>((resolve) => { pendingSources.push(resolve) })
      }
      return Response.json({ ok: true })
    })
    const Reader = createReaderTabBody(store)
    let rev = 1
    const makeProps = makeSameTargetReaderProps(() => rev)
    const m = await mount(React.createElement(Reader, makeProps()))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const firstFact = m.el.querySelector('[data-testid^="dsha-reader-fact-"]') as HTMLButtonElement | null
    expect(firstFact?.tagName).toBe('BUTTON')

    // Click the citation while the J9 reopen is about to start a same-target revision refresh.
    await act(async () => { firstFact!.click() })
    await waitFor(() => {
      expect(pendingSources).toHaveLength(1)
    }, { timeout: 2_000 })

    rev = 2
    await act(async () => { m.root.render(React.createElement(Reader, makeProps())) })
    await waitFor(() => {
      expect(deliverableCalls).toBe(2)
      expect(resolveRefresh).toBeTypeOf('function')
    }, { timeout: 2_000 })
    await act(async () => { resolveRefresh!(Response.json({ ok: true, bundle: initialBundle })) })
    await act(async () => {
      pendingSources[0]!(Response.json({ ok: true, path: 'inbox/same.csv', content: 'header\nSAME_TARGET_SOURCE', highlightLines: [2, 2], truncated: false }))
    })
    await waitFor(() => {
      expect(m.el.textContent).toContain('SAME_TARGET_SOURCE')
    }, { timeout: 2_000 })
    m.unmount()
  })

  it('recurrence: a changed-content refresh invalidates a pending citation source', async () => {
    const initialBundle = {
      ok: true as const,
      dir: 'deliverables/same-target',
      files: ['report.md'],
      primaryFile: 'report.md',
      primaryContent: '## 事实\n- 同一份交付的固定事实 (`inbox/same.csv:L2`)\n',
      citations: ['inbox/same.csv:L2'],
    }
    const changedBundle = {
      ...initialBundle,
      primaryContent: '## 事实\n- 修订后的交付事实 (`inbox/same.csv:L2`)\n',
    }
    let deliverableCalls = 0
    let resolveSource: ((res: Response) => void) | undefined
    const store = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        deliverableCalls += 1
        return Response.json({ ok: true, bundle: deliverableCalls === 1 ? initialBundle : changedBundle })
      }
      if (input.startsWith('api/cabinet.source')) {
        return await new Promise<Response>((resolve) => { resolveSource = resolve })
      }
      return Response.json({ ok: true })
    })
    const Reader = createReaderTabBody(store)
    let rev = 1
    const makeProps = makeSameTargetReaderProps(() => rev)
    const m = await mount(React.createElement(Reader, makeProps()))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const fact = m.el.querySelector('[data-testid^="dsha-reader-fact-"]') as HTMLButtonElement | null
    expect(fact?.tagName).toBe('BUTTON')
    await act(async () => { fact!.click() })
    await waitFor(() => {
      expect(resolveSource).toBeTypeOf('function')
    }, { timeout: 2_000 })
    rev = 2
    await act(async () => { m.root.render(React.createElement(Reader, makeProps())) })
    await waitFor(() => {
      expect(deliverableCalls).toBe(2)
    }, { timeout: 2_000 })
    await act(async () => {
      resolveSource!(Response.json({ ok: true, path: 'inbox/same.csv', content: 'header\nSAME_TARGET_SOURCE', highlightLines: [2, 2], truncated: false }))
    })
    await waitFor(() => {
      expect(m.el.textContent).not.toContain('SAME_TARGET_SOURCE')
    }, { timeout: 2_000 })
    m.unmount()
  })

  it('/201/203: guards dirty flag across file switches, uses composite pending key, and resets view error/notice on session switch', async () => {
    let resolveSaveA!: () => void
    const submitted: Array<Record<string, unknown>> = []
    const files: Record<string, string> = { 'USER.md': 'old-user', 'shared/MEMORY.md': 'old-mem', 'shared/commitments.md': '' }
    const matter = {
      matterId: 'mat-9', sessionId: 'sess-mat-9', title: '九号事项', brief: '请拍板', status: 'waiting_approval' as const,
      pendingQuestion: true, deliverableDirs: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      pendingItems: [{ id: 'p1', label: '选方案 A 还是 B？' }],
    }
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
          manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {},
          matters: [matter], recentDispatches: [], activeDispatches: [], inboxArrivals: [], routines: [],
          turnIntentBySession: {}, memoryProposals: [], memoryProposalHistory: [],
        })
      }
      if (input.startsWith('api/cabinet.file')) {
        if (init?.method === 'POST') return await new Promise<Response>((r) => { resolveSaveA = () =>{  r(Response.json({ ok: true, key: 'advisors/chief/SOUL.md', sha256: 'sha-saved' })) } })
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        return Response.json({ ok: true, key, content: files[key] ?? '' })
      }
      if (input.startsWith('api/cabinet.matter')) {
        const body = parseBodyJson(init)
        if (body.action === 'answer-pending' && body.answer === 'FAIL') return Response.json({ ok: false, error: 'matter-boom' }, { status: 500 })
        submitted.push(body)
        return Response.json({ ok: true, matter: { ...matter, pendingItems: [] }, matters: [{ ...matter, pendingItems: [] }] })
      }
      if (input.startsWith('api/cabinet.memory-proposal')) return Response.json({ ok: false, error: 'boom-prop' }, { status: 500 })
      return Response.json({ ok: false, error: 'not found' }, { status: 404 })
    })
    await store.refresh()

    // BUG-200
    const Panel = createCabinetPanel(makeCtx(), store)
    const pm = await mount(React.createElement(Panel))
    await act(async () => { (pm.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const ta = pm.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
    setNativeControlValue(ta, 'edited-user')
    await act(async () => { ta.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => { (pm.el.querySelector('[data-testid="dsha-file-save"]') as HTMLButtonElement).click(); await Promise.resolve() })
    // User clicks Save while modified -> immediately switches to advisors/research/SOUL.md before resolveSaveA!
    const sel = pm.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
    setNativeControlValue(sel, 'advisors/research/SOUL.md')
    await act(async () => { sel.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
    const confirmDiscard = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('放弃') || b.textContent?.includes('Discard') || b.textContent?.includes('确认'))
    if (confirmDiscard) await act(async () => { confirmDiscard.click(); await Promise.resolve(); await Promise.resolve() })
    resolveSaveA()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    // New file switch must NOT mark dirty!
    expect(pm.el.querySelector('[data-testid="dsha-file-dirty"]')).toBeNull()
    pm.unmount()

    // BUG-203: verify ProgressView resets error when sessionId changes (while pendingItems are still active)
    const Progress = createProgressView(makeCtx(), store)
    const pr = await mount(React.createElement(Progress, { sessionId: SEAT.currentSessionId }))
    const prInput = pr.el.querySelector('[data-testid="dsha-board-pending-input-p1"]') as HTMLInputElement
    setNativeControlValue(prInput, 'FAIL')
    await act(async () => { prInput.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => {
      (pr.el.querySelector('[data-testid="dsha-board-pending-send-p1"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    })
    expect(pr.el.textContent).toContain('服务处理异常，请稍后重试。')
    await act(async () => {
      pr.root.render(React.createElement(Progress, { sessionId: RESEARCH.currentSessionId }))
      await Promise.resolve()
    })
    expect(pr.el.textContent).not.toContain('服务处理异常，请稍后重试。')
    pr.unmount()

    // BUG-201 + BUG-229: composite key in turnTail matter-cards allows typing and submitting custom answers
    const MatterTail = createMatterTurnTail(makeCtx(), store)
    const chatSnap: ChatTurnSnapshot = {
      locations: { getTurn: () => ['k1'] },
      nodes: new Map([['k1', { kind: 'tool-call', data: { root: { kind: 'tool-result', name: 'cabinet_open_matter', call: { name: 'cabinet_open_matter', argsRaw: '{}' }, content: [{ type: 'text', text: '[matterId=mat-9 | sessionId=sess-mat-9 | title=九号事项]' }] } } }]]),
    }
    const mm = await mount(React.createElement(MatterTail, {
      turn: { turn: 1 },
      seq: 1,
      useChat: <T>(sel: (snap: ChatTurnSnapshot) => T): T => sel(chatSnap),
    }))
    const pInput = mm.el.querySelector('[data-testid="dsha-turn-matter-pending-input-p1"]') as HTMLInputElement
    setNativeControlValue(pInput, '选B')
    await act(async () => { pInput.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    expect(pInput.value).toBe('选B')
    await act(async () => { (mm.el.querySelector('[data-testid="dsha-turn-matter-pending-send-p1"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(submitted[0]?.answer).toBe('选B')
    mm.unmount()

    // BUG-206
    let disposeTheme: (() => void) | undefined
    installThemeVars({ effect: (run) => { disposeTheme = run() } })
    const sharedMod = compileClientModuleCss('contract/shared.module.css')
    expect(sharedMod.css).toContain('minmax(min(300px,100%),1fr)')
    expect(sharedMod.css).toContain('overflow-wrap:anywhere')

    const ProgView = createProgressView(makeCtx(), store)
    const mv = await mount(React.createElement(ProgView, { sessionId: SEAT.currentSessionId }))
    await act(async () => {
      mv.root.render(React.createElement(ProgView, { sessionId: RESEARCH.currentSessionId }))
      await Promise.resolve()
    })
    mv.unmount()
    disposeTheme?.()
  })

  it('/227/231/232/236/237/238: preserves drafts across unmount, deduplicates overdue+search, locks conflicts, validates forms, scopes dock, and surfaces pin errors', async () => {
    resetCabinetPanelDrafts()
    let userDisk = USER_MEMORY
    let conflictCalls = 0
    let resolveKeep: (() => void) | undefined
    const postedSeats: unknown[] = []
    let commitCalls = 0
    const pendingMatters = [{
      matterId: 'mat-dock', sessionId: 'sess-mat-dock', title: 'Dock 事项', originSessionId: SEAT.currentSessionId,
      status: 'active' as const, pendingQuestion: false, participantSeatIds: ['chief'],
      deliverableDirs: [], linkedDispatchIds: [],
      createdAt: '2026-12-03T07:00:00.000Z', updatedAt: '2026-12-03T08:00:00.000Z',
    }]
    const slice3Payload = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
      conflicts: [
        { id: 'cfl-untrusted', targetFile: 'shared/MEMORY.md' as const, existingClaim: '旧外源', proposedClaim: '不可信提案', sourceSessionId: RESEARCH.currentSessionId, status: 'pending' as const, untrusted: true, createdAt: '2026-12-03T07:00:00.000Z' },
        { id: 'cfl-trusted', targetFile: 'shared/MEMORY.md' as const, existingClaim: '旧规矩', proposedClaim: '可信新规矩', sourceSessionId: SEAT.currentSessionId, status: 'pending' as const, untrusted: false, createdAt: '2026-12-03T08:00:00.000Z' },
      ],
      auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {}, matters: pendingMatters,
      recentDispatches: [], memoryProposalHistory: PROPOSALS,
      memoryProposals: [
        { id: 'mp-home', targetFile: 'USER.md' as const, bullet: '客厅偏好条目', origin: 'reflection' as const, untrustedContext: false, status: 'pending' as const, createdAt: '2026-12-03T08:00:00.000Z', sessionId: SEAT.currentSessionId },
        { id: 'mp-mat', targetFile: 'USER.md' as const, bullet: '专项偏好条目', origin: 'reflection' as const, untrustedContext: false, status: 'pending' as const, createdAt: '2026-12-03T08:01:00.000Z', sessionId: 'sess-mat-dock' },
      ],
      inboxArrivals: [{ id: 'inb-1', fileName: 'brief.pdf', path: '/tmp/brief.pdf', sizeBytes: 100, detectedAt: '2026-12-03T08:00:00.000Z', status: 'new' as const }],
      routines: [], turnIntentBySession: {},
      activeDispatches: [
        { dispatchId: 'dsp-int', fromSeatId: 'chief', fromSessionId: SEAT.currentSessionId, toSeatId: 'research', toDisplayName: '调研与情报官', toPreset: 'cabinet-external' as const, title: '中断任务', status: 'interrupted' as const, executionMode: 'subagent' as const, createdAt: '2026-12-03T08:00:00.000Z', updatedAt: '2026-12-03T08:00:00.000Z' },
        { dispatchId: 'dsp-wait', fromSeatId: 'chief', fromSessionId: SEAT.currentSessionId, toSeatId: 'research', toDisplayName: '调研与情报官', toPreset: 'cabinet-external' as const, title: '等审批', status: 'waiting_approval' as const, executionMode: 'subagent' as const, toSessionId: 'sess-wait', createdAt: '2026-12-03T08:01:00.000Z', updatedAt: '2026-12-03T08:01:00.000Z' },
      ],
      overdueCommitments: [
        { id: 'ov-1', text: '周五前报送可信季度审计', status: 'open' as const, quote: '原话审计', dueAt: '2026-12-01', sourceSessionId: SEAT.currentSessionId },
      ],
    }
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.state')) return Response.json(slice3Payload)
      if (input.startsWith('api/cabinet.file') && (!init?.method || init.method === 'GET')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        if (key === 'USER.md' || key === 'advisors/chief/SOUL.md') return Response.json({ ok: true, key, content: userDisk })
        if (key === 'shared/commitments.md') return Response.json({
          ok: true, key,
          content: `- [ ] \`ov-1\` 周五前报送可信季度审计 <!-- session=${SEAT.currentSessionId} | turn=1 | quote=原话审计 | due=2026-11-20T00:00:00.000Z | dedupe=ov11 -->\n- [ ] \`ok-1\` 非过期正常待办 <!-- session=${SEAT.currentSessionId} | turn=1 | quote=q | dedupe=ok11 -->\n`,
        })
        return Response.json({ ok: true, key, content: '' })
      }
      if (input.startsWith('api/cabinet.conflict') && init?.method === 'POST') {
        conflictCalls += 1
        await new Promise<void>((r) => { resolveKeep = r })
        return Response.json({ ok: true })
      }
      if (input.startsWith('api/cabinet.seat') && init?.method === 'POST') {
        postedSeats.push(parseBodyJson(init))
        return Response.json({ ok: true })
      }
      if (input.startsWith('api/cabinet.commitments') && init?.method === 'POST') {
        commitCalls += 1
        return Response.json({ ok: true })
      }
      if (input.startsWith('api/cabinet.pin-memory') && init?.method === 'POST') {
        return Response.json({ ok: false, error: 'empty reply' }, { status: 404 })
      }
      return Response.json({ ok: true })
    })
    await store.refresh()

    // BUG-226: CabinetPanel protects SOUL.md draft survival across unmount; conflicts moved cleanly to MemoryHub
    const CabPanel = createCabinetPanel(makeCtx(), store)
    const cp1 = await mount(React.createElement(CabPanel))
    await act(async () => { (cp1.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const ta = cp1.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement
    await act(async () => { setNativeControlValue(ta, `${USER_MEMORY}- 草稿未保存行\n`); ta.dispatchEvent(new Event('input', { bubbles: true })) })
    expect(cp1.el.querySelector('[data-testid="dsha-file-dirty"]')).not.toBeNull()
    expect(cp1.el.querySelector('[data-testid="dsha-conflict-cfl-trusted"]')).toBeNull()

    // Unmount and change file on disk -> remount keeps dirty draft AND warns disk changed!
    cp1.unmount()
    userDisk = `${USER_MEMORY}- 磁盘新写入\n`
    const cp2 = await mount(React.createElement(CabPanel))
    await act(async () => { (cp2.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect((cp2.el.querySelector('[data-testid="dsha-file-editor"]') as HTMLTextAreaElement).value).toContain('草稿未保存行')
    expect(cp2.el.querySelector('[data-testid="dsha-file-dirty"]')).not.toBeNull()
    expect(cp2.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('磁盘')

    // BUG-238: open Add Seat, invalid hex caught locally; typing un-added path auto-merges into authorizedDirs
    await act(async () => { (cp2.el.querySelector('[data-testid="dsha-cab-tab-seats"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { ([...cp2.el.querySelectorAll('[role="dialog"] button')].find(b => b.textContent === '放弃修改') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { (cp2.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const form = cp2.el.querySelector('[data-testid="dsha-seat-form"]') as HTMLElement
    const idIn = form.querySelector('[data-testid="dsha-seat-id"]') as HTMLInputElement
    const nameIn = form.querySelector('[data-testid="dsha-seat-display-name"]') as HTMLInputElement
    const roleIn = form.querySelector('[data-testid="dsha-seat-role-summary"]') as HTMLInputElement
    const colorIn = form.querySelector('[data-testid="dsha-seat-color"]') as HTMLInputElement
    await act(async () => {
      setNativeControlValue(idIn, 'legal'); idIn.dispatchEvent(new Event('input', { bubbles: true }))
      setNativeControlValue(nameIn, '法务'); nameIn.dispatchEvent(new Event('input', { bubbles: true }))
      setNativeControlValue(roleIn, '合同与合规把关'); roleIn.dispatchEvent(new Event('input', { bubbles: true }))
      setNativeControlValue(colorIn, 'red'); colorIn.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (form.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(postedSeats.length).toBe(0)
    expect(cp2.el.querySelector('[data-testid="dsha-cab-notice"]')?.textContent).toContain('十六进制')
    const dirInput = form.querySelector('[data-testid="dsha-seat-dir-path"]') as HTMLInputElement
    await act(async () => {
      setNativeControlValue(colorIn, '#112233'); colorIn.dispatchEvent(new Event('input', { bubbles: true }))
      setNativeControlValue(dirInput, '/tmp/legal-docs'); dirInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (form.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(postedSeats.length).toBe(1)
    expect((postedSeats[0] as { authorizedDirs: Array<{ path: string }> }).authorizedDirs).toEqual([{ path: '/tmp/legal-docs', mode: 'read' }])
    cp2.unmount()
    resetCabinetPanelDrafts()

    // BUG-227 + BUG-231 + BUG-232 + M1: MemoryHub filters conflicts (keep lock) without showing overdue;
    // Progress/Routines host overdue and reject whitespace restate
    let overlayProm: Promise<{ el: HTMLElement; unmount: () => void }> | undefined
    const toastCtx: ClientContext = {
      ...makeCtx(),
      slots: {
        inject: (_n, f) => f(),
        register: (_d, c) => { overlayProm = mount(React.createElement(c as () => React.ReactElement)); return () => {} },
      },
    }
    registerToastOverlay(toastCtx)
    const tm = (await overlayProm)!
    const Hub = createMemoryHubPanel(toastCtx, store)
    const hb = await mount(React.createElement(Hub))
    expect(hb.el.querySelector('[data-testid="dsha-overdue-ov-1"]')).toBeNull()
    const keepBtn = hb.el.querySelector('[data-testid="dsha-memhub-conflict-keep-cfl-trusted"]') as HTMLButtonElement
    await act(async () => { keepBtn.click(); keepBtn.click(); await Promise.resolve() })
    expect(conflictCalls).toBe(1)
    expect(keepBtn.disabled).toBe(true)
    resolveKeep?.()
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    const searchIn = hb.el.querySelector('input[type="search"]') as HTMLInputElement
    await act(async () => { setNativeControlValue(searchIn, '非过期正常'); searchIn.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    expect(hb.el.querySelector('[data-testid="dsha-memhub-conflicts"]')).toBeNull()
    hb.unmount()

    const RoutOv = createRoutinesPanel(toastCtx, store)
    const rtOv = await mount(React.createElement(RoutOv))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(rtOv.el.querySelector('[data-testid="dsha-overdue-ov-1"]')).not.toBeNull()
    expect(rtOv.el.querySelector('[data-testid="dsha-commit-ov-1"]')).toBeNull()
    await act(async () => { (rtOv.el.querySelector('[data-testid="dsha-overdue-restate-ov-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const edIn = rtOv.el.querySelector('[data-testid="dsha-overdue-ov-1"] textarea') as HTMLTextAreaElement
    await act(async () => { setNativeControlValue(edIn, '   '); edIn.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => { edIn.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Enter', shiftKey: false, preventDefault: () => {} })); await Promise.resolve() })
    expect(commitCalls).toBe(0)
    expect(tm.el.textContent).toContain('承诺内容')
    rtOv.unmount()

    // BUG-236 + BUG-237: AmbientDock focusDsp + trusted conflict + matter scoping, and pinMemory 404 toast
    const Dock = createAmbientDock(makeCtx(), store)
    const dkHome = await mount(React.createElement(Dock, { sessionId: SEAT.currentSessionId }))
    expect(dkHome.el.querySelector('[data-testid="dsha-dock-dismiss-dispatch"]')).toBeNull()
    expect(dkHome.el.querySelector('[data-testid="dsha-dock-conflict"]')?.textContent).toContain('可信新规矩')
    expect(dkHome.el.querySelector('[data-testid="dsha-dock-inbox"]')).not.toBeNull()
    dkHome.unmount()

    const dkMat = await mount(React.createElement(Dock, { sessionId: 'sess-mat-dock' }))
    expect(dkMat.el.querySelector('[data-testid="dsha-dock-inbox"]')).toBeNull()
    expect(dkMat.el.querySelector('[data-testid="dsha-dock-conflict"]')).toBeNull()
    expect(dkMat.el.querySelector('[data-testid="dsha-dock-memory"]')?.textContent).toContain('专项偏好条目')
    dkMat.unmount()

    const PinBtn = createAssistantPinAction(makeCtx(), store)
    const pb = await mount(React.createElement(PinBtn, { messageId: 'm1', sessionId: SEAT.currentSessionId }))
    await act(async () => { (pb.el.querySelector('[data-testid="dsha-pin-memory-btn"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(tm.el.textContent).toContain('没有可摘录')
    pb.unmount()
    tm.unmount()
  })

  it(', BUG-260(client), BUG-263(dock), BUG-302, BUG-304, BUG-305, BUG-316, BUG-319, BUG-363: protects drafts, inline memory, load locks, conflict refresh, subagent dock, and model effort sync', async () => {
    const saves: Array<{ key: string; content: string }> = []
    const confirms: string[] = []
    let readDeferred: ((res: Response) => void) | undefined
    let deferSharedRead = false
    let resolvedConflict = false
    let propConfirmed = false
    const hubState = {
      ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
      manifest: { schemaVersion: 1 as const, revision: 2, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
      conflicts: [{ id: 'cf-1', targetFile: 'USER.md', existingClaim: '旧偏好', proposedClaim: '新偏好', sourceSessionId: SEAT.currentSessionId, untrusted: false, detectedAt: '2026-12-01T00:00:00Z', status: 'pending' }],
      auditTail: [], deliverables: [], schedulesBySeat: {}, seatBlankById: {}, matters: [], recentDispatches: [],
      memoryProposalHistory: PROPOSALS,
      memoryProposals: [
        { id: 'mp-pending-1', targetFile: 'USER.md', bullet: '并发确认提案1', origin: 'user-explicit', untrustedContext: false, status: 'pending', createdAt: '2026-12-01T00:00:00Z', sessionId: SEAT.currentSessionId },
        { id: 'mp-app-dock', targetFile: 'USER.md', bullet: '已记住并关闭横幅条目', origin: 'user-explicit', untrustedContext: false, status: 'applied', createdAt: '2026-12-01T00:00:00Z', sessionId: SEAT.currentSessionId },
      ],
      inboxArrivals: [], routines: [], turnIntentBySession: {},
      activeDispatches: [{
        dispatchId: 'dsp-sub-wait', fromSeatId: 'chief', fromSessionId: SEAT.currentSessionId, toSeatId: 'research',
        toSessionId: 'child-wait-1', childSessionId: 'child-wait-1', executionMode: 'subagent',
        toDisplayName: '调研与情报官', toPreset: 'cabinet-external', title: '确认检索范围',
        status: 'waiting_approval', queuedAt: '2026-12-01T00:00:00Z',
      }],
    }
    const fetchFn: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ...hubState,
          conflicts: [{ ...hubState.conflicts[0], status: resolvedConflict ? 'resolved' : 'pending' }],
          memoryProposals: propConfirmed ? [hubState.memoryProposals[1]!] : hubState.memoryProposals,
        })
      }
      if (input.startsWith('api/cabinet.file') && (!init?.method || init.method === 'GET')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        if (deferSharedRead && key === 'advisors/research/SOUL.md') {
          return new Promise<Response>((r) => { readDeferred = r })
        }
        return Response.json({ ok: true, key, content: key === 'USER.md' && resolvedConflict ? '# 我的画像\n- 新偏好\n' : USER_MEMORY })
      }
      if (input === 'api/cabinet.file' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { key: string; content: string }
        saves.push(body)
        return Response.json({ ok: true, key: body.key })
      }
      if (input === 'api/cabinet.memory-proposal' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { id: string }
        confirms.push(body.id)
        propConfirmed = true
        return new Promise(r => setTimeout(() =>{  r(Response.json({ ok: true, proposal: { id: body.id, status: 'applied' }, memoryProposals: [hubState.memoryProposals[1]!] })) }, 15))
      }
      if (input === 'api/cabinet.conflict' && init?.method === 'POST') {
        return Response.json({ ok: false, error: 'Mock conflict refusal' }, { status: 422 })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const makeCtx = (): ClientContext => ({
      root: {},
      effect: fn => fn(),
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: { openSession: () => {} },
    })

    // BUG-251 & BUG-319: empty inline edit refused, double confirm guarded by busyRef, Escape dirty prompt
    let overlayProm: Promise<{ el: HTMLElement; unmount: () => void }> | undefined
    const toastCtx: ClientContext = {
      ...makeCtx(),
      slots: {
        inject: (_n, f) => f(),
        register: (_d, c) => { overlayProm = mount(React.createElement(c as () => React.ReactElement)); return () => {} },
      },
    }
    registerToastOverlay(toastCtx)
    const tm = (await overlayProm)!
    const Hub = createMemoryHubPanel(toastCtx, store)
    const hb = await mount(React.createElement(Hub))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    await act(async () => { (hb.el.querySelector('[data-testid="dsha-memhub-user-edit-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const inlTa = hb.el.querySelector('[data-testid="dsha-memhub-user"] textarea') as HTMLTextAreaElement
    await act(async () => { setNativeControlValue(inlTa, '   '); inlTa.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => { inlTa.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Enter', shiftKey: false, preventDefault: () => {} })); await Promise.resolve() })
    expect(saves.length).toBe(0)
    expect(tm.el.textContent).toContain('不能为空')

    // Double-click pending proposal confirm sends at most 1 POST (busyRef lock)
    const confirmBtns = [...hb.el.querySelectorAll('[data-testid="dsha-memhub-proposals"] button')].filter(b => b.textContent === '确认记住') as HTMLButtonElement[]
    await act(async () => { confirmBtns[0]?.click(); confirmBtns[0]?.click(); await Promise.resolve() })
    expect(confirms.length).toBe(1)

    // Source editor dirty guard on Escape
    await act(async () => { (hb.el.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const srcTa = hb.el.querySelector('[data-testid="dsha-memhub-user-ta"]') as HTMLTextAreaElement
    await act(async () => { setNativeControlValue(srcTa, '# modified dirty'); srcTa.dispatchEvent(new Event('input', { bubbles: true })); await Promise.resolve() })
    await act(async () => { srcTa.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { key: 'Escape', preventDefault: () => {} })); await Promise.resolve() })
    const discardConfirm = hb.el.querySelector('[data-testid="dsha-memhub-user-discard-confirm"]') as HTMLButtonElement
    expect(discardConfirm).not.toBeNull()
    await act(async () => { discardConfirm.click(); await Promise.resolve() })
    hb.unmount()

    // BUG-260(client) + BUG-304 + BUG-316: seatDraft survives tab switch; file save locked while loading;
    // Day-0 respects existing mounted session
    deferSharedRead = true
    resetCabinetPanelDrafts()
    const CapPanel = createCabinetPanel(makeCtx(), store)
    const cp = await mount(React.createElement(CapPanel))
    await act(async () => { (cp.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(cp.el.querySelector('[data-testid="dsha-seat-form"]')).not.toBeNull()
    // BUG-304: switch to brain tab and switch to advisors/research/SOUL.md while deferred read is still pending -> save disabled
    await act(async () => { (cp.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    const sel = cp.el.querySelector('[data-testid="dsha-file-select"]') as HTMLSelectElement
    await act(async () => { setNativeControlValue(sel, 'advisors/research/SOUL.md'); sel.dispatchEvent(new Event('change', { bubbles: true })); await Promise.resolve() })
    expect(sel.value).toBe('advisors/research/SOUL.md')
    expect(typeof readDeferred).toBe('function')
    const saveBtn = cp.el.querySelector('[data-testid="dsha-file-save"]') as HTMLButtonElement
    expect(saveBtn.disabled).toBe(true)
    deferSharedRead = false
    readDeferred?.(Response.json({ ok: true, key: 'advisors/research/SOUL.md', content: '# Research Soul\n' }))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    await act(async () => { (cp.el.querySelector('[data-testid="dsha-cab-tab-seats"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(cp.el.querySelector('[data-testid="dsha-seat-form"]')).not.toBeNull()
    cp.unmount()
    resetCabinetPanelDrafts()

    const day0Opened: string[] = []
    maybeFocusPrimaryOnDay0({
      ...makeCtx(),
      sidebarRight: { mounted: { getSnapshot: () => 'sess-already-active' }, openTab: () => {} },
      uiWorkspace: { openSession: (sid) => { day0Opened.push(sid) } },
    }, store)
    expect(day0Opened).toEqual([])

    // BUG-263(dock) & BUG-302: AmbientDock persists dismissed applied proposal across remounts & opens subagentchat in right pane
    const openedResources: string[] = []
    const dockCtx: ClientContext = {
      ...makeCtx(),
      sidebarRight: { openTab: () => {}, openResource: addr => openedResources.push(addr) },
    }
    const Dock = createAmbientDock(dockCtx, store)
    const dk1 = await mount(React.createElement(Dock, { sessionId: SEAT.currentSessionId }))
    await act(async () => { (dk1.el.querySelector('[data-testid="dsha-dock-mem-dismiss-applied"]') as HTMLButtonElement).click() })
    const reviewBtn = [...dk1.el.querySelectorAll('button')].find(b => b.textContent === '去确认') as HTMLButtonElement
    await act(async () => { reviewBtn.click() })
    expect(openedResources[0]).toContain('dsh-resource://subagentchat/session/child-wait-1')
    dk1.unmount()
    const dk2 = await mount(React.createElement(Dock, { sessionId: SEAT.currentSessionId }))
    expect(dk2.el.querySelector('[data-testid="dsha-dock-mem-dismiss-applied"]')).toBeNull()
    dk2.unmount()

    // BUG-305: Conflict resolution failure surfaces toast error & reload updates Memory Hub
    const Hub305 = createMemoryHubPanel(toastCtx, store)
    const mm = await mount(React.createElement(Hub305))
    await act(async () => { (mm.el.querySelector('[data-testid="dsha-memhub-conflict-accept-cf-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { (mm.el.querySelector('[data-testid="dsha-memhub-conflict-accept-cf-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(tm.el.textContent).toContain('提交内容有误，请检查后重试。')
    resolvedConflict = true
    await act(async () => { await store.refresh(true); await Promise.resolve(); await Promise.resolve() })
    expect(mm.el.textContent).toContain('新偏好')
    mm.unmount()

    // BUG-363: single-effort model disables depth toggle & native model store subscription syncs external change
    let effort = 'low'
    let efforts: Array<{ id: string }> = [{ id: 'low' }]
    let subModel: (() => void) | undefined
    const compCtx: ClientContext = {
      ...makeCtx(),
      slots: { inject: (_n, f) => f(), register: () => () => {} },
      inject: (deps, cb) => {
        if (deps.includes('modelDirectories')) {
          cb({
            ...makeCtx(),
            get: () => ({
              directoryFor: () => ({
                store: {
                  getSnapshot: () => ({ current: { provider: 'deepseek', model: 'm1', reasoningEffort: effort }, groups: [{ models: [{ id: 'm1', reasoning: { efforts } }] }] }),
                  subscribe: (fn: () => void) => { subModel = fn; return () => { subModel = undefined } },
                },
                select: async () => ({ ok: true }),
              }),
            }),
          })
        }
        return undefined
      },
    }
    let regComp: ((props: { readonly sessionId?: string }) => React.ReactElement | null) | undefined
    registerComposerControls({
      ...compCtx,
      slots: { inject: (_n, f) => f(), register: (_d, c) => { regComp = c as typeof regComp; return () => {} } },
    }, store)
    const mc = await mount(React.createElement(regComp!, { sessionId: SEAT.currentSessionId }))
    expect((mc.el.querySelector('[data-testid="dsha-input-depth-deep"]') as HTMLButtonElement).disabled).toBe(true)
    efforts = [{ id: 'low' }, { id: 'high' }]; effort = 'high'
    await act(async () => { subModel?.() })
    expect(mc.el.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth')).toBe('deep')
    expect((mc.el.querySelector('[data-testid="dsha-input-depth-deep"]') as HTMLButtonElement).disabled).toBe(false)
    mc.unmount()

    // BUG-383: MemoryHubPanel blocks writes when readFile fails (never overwrites with empty string) & recovers on retry
    let failUserRead = true
    const savedWrites: Array<{ key: string; content: string }> = []
    const store383 = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.file') && init?.method === 'POST') {
        savedWrites.push(parseBodyJson(init) as { key: string; content: string })
        return Response.json({ ok: true })
      }
      if (input.startsWith('api/cabinet.memory-item') && init?.method === 'POST') {
        const b = parseBodyJson(init) as { targetFile: string; bullet?: string }
        savedWrites.push({ key: b.targetFile, content: `- 原有重要偏好\n- ${b.bullet ?? ''}\n` })
        return Response.json({ ok: true, key: b.targetFile, content: `- 原有重要偏好\n- ${b.bullet ?? ''}\n`, sha256: 'sha-383-2' })
      }
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        if (key === 'USER.md' && failUserRead) return Response.json({ ok: false, error: 'read boom' }, { status: 500 })
        return Response.json({ ok: true, key, content: key === 'USER.md' ? '- 原有重要偏好\n' : '' })
      }
      return Response.json(hubState)
    })
    await store383.refresh()
    const Hub383 = createMemoryHubPanel(makeCtx(), store383)
    const mh = await mount(React.createElement(Hub383))
    await act(async () => { await Promise.resolve(); await Promise.resolve() })
    expect(mh.el.querySelector('[data-testid="dsha-memhub-user-error"]')).not.toBeNull()
    expect((mh.el.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement).disabled).toBe(true)
    const qInput383 = mh.el.querySelector('[data-testid="dsha-memhub-quick-input"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(qInput383, '新增一条')
      qInput383.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect((mh.el.querySelector('[data-testid="dsha-memhub-quick-submit"]') as HTMLButtonElement).disabled).toBe(true)
    // Retry after read recovers -> preserves existing content and unlocks edit
    failUserRead = false
    await act(async () => {
      (mh.el.querySelector('[data-testid="dsha-memhub-user-error"] button') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    expect(mh.el.querySelector('[data-testid="dsha-memhub-user"]')?.textContent).toContain('原有重要偏好')
    await act(async () => {
      (mh.el.querySelector('[data-testid="dsha-memhub-quick-submit"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    expect(savedWrites[0]?.key).toBe('USER.md')
    expect(savedWrites[0]?.content).toContain('原有重要偏好')
    expect(savedWrites[0]?.content).toContain('新增一条')
    mh.unmount()

    // BUG-386: (a) late modelDirectories binding wakes mounted ComposerControls;
    // (b) failed setTurnIntent never touches native directory.select
    const selectCalls: unknown[] = []
    let lateCb: ((s: ClientContext) => void) | undefined
    let regLateComp: ((props: { readonly sessionId?: string }) => React.ReactElement | null) | undefined
    const lateCleanups: Array<() => void> = []
    const store386 = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.turn-intent') && init?.method === 'POST') return Response.json({ ok: false, error: 'busy' }, { status: 409 })
      return Response.json(hubState)
    })
    await store386.refresh()
    registerComposerControls({
      root: { id: 'bug386' },
      effect: (fn) => { const c = fn(); lateCleanups.push(c); return c },
      slots: { inject: (_n, f) => f(), register: (_d, c) => { regLateComp = c as typeof regLateComp; return () => {} } },
      inject: (deps, cb) => { if (deps.includes('modelDirectories')) lateCb = cb; return undefined },
    }, store386)
    const m386 = await mount(React.createElement(regLateComp!, { sessionId: SEAT.currentSessionId }))
    await act(async () => {
      lateCb?.({
        root: { id: 'bug386' },
        effect: (fn) => { const c = fn(); lateCleanups.push(c); return c },
        get: () => ({
          directoryFor: () => ({
            store: { getSnapshot: () => ({ current: { provider: 'deepseek', model: 'm1', reasoningEffort: 'high' }, groups: [{ models: [{ id: 'm1', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }] }), subscribe: () => () => {} },
            select: async (sel: unknown) => { selectCalls.push(sel); return { ok: true } },
          }),
        }),
      })
    })
    expect(m386.el.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth')).toBe('deep')
    await applyTurnIntentWithSync(store386, SEAT.currentSessionId, { depthMode: 'quick' }, 'zh')
    expect(selectCalls).toEqual([])
    m386.unmount()
    while (lateCleanups.length > 0) lateCleanups.pop()!()
    tm.unmount()
  })

  it('ignores un-selected catalog default high when modelSelection.next is null, and maps max/off effort cleanly', async () => {
    const intentPosts: unknown[] = []
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.turn-intent') && init?.method === 'POST') {
        const body = parseBodyJson(init) as { sessionId: string; depthMode?: 'quick' | 'deep' }
        intentPosts.push(body)
        return Response.json({ ok: true, intent: { depthMode: body.depthMode ?? 'quick', explicitDepth: true } })
      }
      return Response.json({
        ok: true,
        dataDir: '/tmp/cab',
        deskDir: '/tmp/desk',
        primarySeatId: SEAT.id,
        manifest: { schemaVersion: 1, revision: 1, seats: [SEAT] },
        conflicts: [],
        auditTail: [],
        deliverables: [],
        schedulesBySeat: {},
        turnIntentBySession: {},
      })
    })
    await store.refresh()

    const selectedCalls: unknown[] = []
    let msSnap: {
      next: { provider: string; model: string; reasoningEffort?: string } | null
      lastUsed: null
    } = { next: null, lastUsed: null }
    let msListener: (() => void) | undefined
    let regComp: ((p: { sessionId?: string }) => React.ReactElement | null) | undefined
    const cleanups: Array<() => void> = []
    const ctx: ClientContext = {
      root: { id: 'bug417' },
      effect: (fn) => { const c = fn(); cleanups.push(c); return c },
      slots: { inject: (_n, f) => f(), register: (_d, c) => { regComp = c as typeof regComp; return () => {} } },
      sessions: {
        binding: () => ({
          session: {
            projections: {
              faceOf: (k: string) => k === 'modelSelection'
                ? { getSnapshot: () => msSnap, subscribe: (fn: () => void) => { msListener = fn; return () => { msListener = undefined } } }
                : undefined,
            },
          },
        }),
      },
      inject: (deps, cb) => {
        if (deps.includes('modelDirectories')) {
          cb({
            root: { id: 'bug417-md' },
            effect: (fn) => { const c = fn(); cleanups.push(c); return c },
            get: () => ({
              directoryFor: () => ({
                store: {
                  getSnapshot: () => ({
                    current: { provider: 'deepseek', model: 'v4', reasoningEffort: 'high' },
                    groups: [{ models: [{ id: 'v4', reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }, { id: 'max' }] } }] }],
                  }),
                  subscribe: () => () => {},
                },
                select: async (sel: unknown) => { selectedCalls.push(sel); return { ok: true } },
              }),
            }),
          })
        }
        return undefined
      },
    }
    registerComposerControls(ctx, store)
    const m = await mount(React.createElement(regComp!, { sessionId: SEAT.currentSessionId }))
    // Catalog default is 'high' but modelSelection.next is null -> must show 'quick' matching host primary_default_low!
    expect(m.el.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth')).toBe('quick')

    // Clicking 深想 is NOT short-circuited and sends depthMode: 'deep'
    await act(async () => {
      (m.el.querySelector('[data-testid="dsha-input-depth-deep"]') as HTMLButtonElement).click()
      await Promise.resolve(); await Promise.resolve()
    })
    expect(intentPosts).toContainEqual({ sessionId: SEAT.currentSessionId, depthMode: 'deep' })
    expect(selectedCalls).toContainEqual({ provider: 'deepseek', model: 'v4', reasoningEffort: 'high' })

    // Switching native ModelSelect to 'medium' or 'max' -> highlights deep and syncs turnIntent
    msSnap = { next: { provider: 'deepseek', model: 'v4', reasoningEffort: 'medium' }, lastUsed: null }
    await act(async () => { msListener?.(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth')).toBe('deep')
    expect(m.el.querySelector('[data-testid="dsha-input-depth-quick"]')?.textContent).toBe('日常快答')
    expect(m.el.querySelector('[data-testid="dsha-input-depth-deep"]')?.textContent).toContain('深度研判')
    expect(m.el.querySelector('[data-testid="dsha-input-depth-quick"]')?.getAttribute('title')).not.toContain('effort')
    expect(m.el.querySelector('[data-testid="dsha-input-depth-deep"]')?.getAttribute('title')).not.toContain('effort')

    msSnap = { next: { provider: 'deepseek', model: 'v4', reasoningEffort: 'max' }, lastUsed: null }
    await act(async () => { msListener?.(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth')).toBe('deep')

    // Switching native ModelSelect to 'off' -> highlights quick and syncs turnIntent
    msSnap = { next: { provider: 'deepseek', model: 'v4', reasoningEffort: 'off' }, lastUsed: null }
    await act(async () => { msListener?.(); await Promise.resolve(); await Promise.resolve() })
    expect(m.el.querySelector('[data-testid="dsha-input-depth-toggle"]')?.getAttribute('data-depth')).toBe('quick')

    m.unmount()
    while (cleanups.length > 0) cleanups.pop()!()
  })

  it(', BUG-416, BUG-423: renders 3-state provenance without lies, enforces expectedSha256 optimistic concurrency, and isolates progress view by 5 session roles', async () => {
    const cleanups: Array<() => void> = []
    let commitmentsText = '- [ ] `c-1` 提交周报 <!-- due=2026-12-06 | session=sess-1 -->'
    const fileSaves: Array<{ key: string; content: string; expectedSha256?: string }> = []
    const readerOpens: Array<{ dir?: string; title?: string }> = []
    const fetchFn: FetchLike = async (input, init) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/cabinet/desk',
          manifest: { schemaVersion: 1 as const, revision: 1, deskDir: '/tmp/cabinet/desk', seats: [SEAT, RESEARCH] },
          conflicts: [], auditTail: [],
          deliverables: [
            { dir: 'deliv-sec', title: '机密财务报告', files: ['README.md'], updatedAt: '2026-12-05T00:00:00Z', authorSeatId: 'finance', authorLabel: '财务官' },
            { dir: 'deliv-res', title: '公开行业简报', files: ['README.md'], updatedAt: '2026-12-05T00:00:00Z', authorSeatId: 'research', authorLabel: '调研官' },
          ],
          schedulesBySeat: { [RESEARCH.id]: [{ id: 'sch-res', title: '调研周报', kind: 'weekly' }], [SEAT.id]: [{ id: 'sch-main', title: '主理早报', kind: 'daily' }] },
          seatBlankById: {}, primaryTopicSessionIds: ['sess-topic-only'],
          matters: [{
            matterId: 'm-1', title: '季度事项A', sessionId: 'sess-mat-1', status: 'active',
            deliverableDirs: ['deliv-sec'], createdAt: '2026-12-05T00:00:00Z', updatedAt: '2026-12-05T00:00:00Z', pendingItems: [],
          }],
          activeDispatches: [
            { dispatchId: 'd-res', fromSeatId: 'chief', fromSessionId: SEAT.currentSessionId, toSeatId: RESEARCH.id, toDisplayName: '调研与情报官', title: '调研竞品', status: 'done', queuedAt: '2026-12-05T00:00:00Z' },
            { dispatchId: 'd-fin', fromSeatId: 'chief', fromSessionId: 'sess-mat-1', matterId: 'm-1', toSeatId: 'finance', toDisplayName: '财务官', title: '测算财务', deliverableDir: 'deliv-sec', status: 'done', queuedAt: '2026-12-05T00:00:00Z' },
          ],
          recentDispatches: [],
          memoryProposalHistory: [
            { id: 'mp-u-1', targetFile: 'USER.md', bullet: '**直接交代**：优先用表格', origin: 'user-explicit', untrustedContext: false, status: 'applied', createdAt: '2026-12-05T00:00:00Z', sessionId: SEAT.currentSessionId },
            { id: 'mp-s-1', targetFile: 'USER.md', bullet: '**模型总结**：喜欢短句', origin: 'model-synthesis', untrustedContext: false, status: 'applied', createdAt: '2026-12-05T00:00:00Z', sessionId: SEAT.currentSessionId },
          ],
          memoryProposals: [], inboxArrivals: [{ id: 'inb-1', fileName: 'secret-budget.xlsx', relativePath: 'inbox/secret-budget.xlsx', sizeBytes: 100, detectedAt: '2026-12-05T00:00:00Z', status: 'pending' }],
          routines: [], turnIntentBySession: {},
        })
      }
      if (input.startsWith('api/cabinet.file') && (!init?.method || init.method === 'GET')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        if (key === 'shared/commitments.md') return Response.json({ ok: true, key, content: commitmentsText, sha256: 'sha-commit' })
        if (key === 'USER.md') return Response.json({ ok: true, key, content: '- **直接交代**：优先用表格\n- **模型总结**：喜欢短句\n', sha256: 'sha-user-v1' })
        return Response.json({ ok: true, key, content: '- **直接交代**：优先用表格\n', sha256: `sha-${key}` })
      }
      if (input === 'api/cabinet.file' && init?.method === 'POST') {
        const body = parseBodyJson(init) as { key: string; content: string; expectedSha256?: string }
        fileSaves.push(body)
        return Response.json({ ok: true, key: body.key, sha256: 'sha-saved' })
      }
      return Response.json({ ok: true })
    }
    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    const ctx: ClientContext = {
      root: { id: 'bug423' },
      effect: (fn) => { const c = fn(); cleanups.push(c); return c },
      sidebarRight: { openTab: (_kind: string, opts?: { readonly params?: unknown }) => { readerOpens.push((opts?.params ?? {})) } },
    }

    // BUG-401 + BUG-416: MemoryHub distinguishes user-explicit vs model-synthesis provenance,
    // does NOT match shared/MEMORY.md line to USER.md proposal, and sends expectedSha256 on save
    const Hub = createMemoryHubPanel(ctx, store)
    const hm = await mount(React.createElement(Hub))
    await act(async () => { (hm.el.querySelector('[data-testid="dsha-memhub-user-why-0"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { (hm.el.querySelector('[data-testid="dsha-memhub-user-why-1"]') as HTMLButtonElement).click(); await Promise.resolve() })
    const bodyText = hm.el.textContent ?? ''
    expect(bodyText).toContain('主理人引申')
    expect(bodyText).toContain('由你确认记入（未附逐字原话引文）。')
    expect(bodyText).toContain('没有逐字原话：这条是主理人的综合判断。')
    const memTags = Array.from(hm.el.querySelectorAll('[data-dsha-mem-prov]')).map(el => el.textContent ?? '')
    expect(memTags.filter(t => t.includes('你亲口说过的'))).toHaveLength(0)
    expect(memTags.filter(t => t.includes('你确认记入（无逐字原话）'))).toHaveLength(1)
    expect(hm.el.querySelector('[data-testid="dsha-memhub-shared"]')?.textContent).toContain('来源未记录')
    await act(async () => { (hm.el.querySelector('[data-testid="dsha-memhub-user-edit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    await act(async () => { (hm.el.querySelector('[data-testid="dsha-memhub-user-save"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(fileSaves[0]?.expectedSha256).toBe('sha-user-v1')
    hm.unmount()

    // BUG-423: 5-way session isolation in ProgressView + Refresh re-reads shared/commitments.md + lobby deliverable preserves real title
    const Prog = createProgressView(ctx, store)
    // 1. Ephemeral session hides deliverables, inbox, matters, and commitments
    const ep = await mount(React.createElement(Prog, { sessionId: 'sess-ephemeral' }))
    expect(ep.el.querySelector('[data-testid="dsha-view-ephemeral"]')).not.toBeNull()
    expect(ep.el.textContent).not.toContain('机密财务报告')
    expect(ep.el.textContent).not.toContain('secret-budget.xlsx')
    ep.unmount()

    // 2. Specialist 1v1 sees only own dispatches/deliverables/schedules, never inbox or confidential finance report
    const sp = await mount(React.createElement(Prog, { sessionId: RESEARCH.currentSessionId }))
    expect(sp.el.querySelector('[data-testid="dsha-view-inbox"]')).toBeNull()
    expect(sp.el.textContent).toContain('公开行业简报')
    expect(sp.el.textContent).not.toContain('机密财务报告')
    expect(sp.el.textContent).toContain('调研周报')
    expect(sp.el.textContent).not.toContain('提交周报')
    sp.unmount()

    // 3. Lobby sees board, opens deliverable with real deliverable title ('机密财务报告', not matter title '季度事项A'),
    // and Refresh updates commitments
    const lb = await mount(React.createElement(Prog, { sessionId: SEAT.currentSessionId }))
    expect(lb.el.querySelector('[data-testid="dsha-view-inbox"]')).not.toBeNull()
    expect(lb.el.textContent).toContain('提交周报')
    await act(async () => { (lb.el.querySelector('[data-testid="dsha-board-deliv-m-1-deliv-sec"] button') as HTMLButtonElement).click() })
    await waitFor(() => { expect(readerOpens[0]?.title).toBe('机密财务报告') }, { timeout: 2_000 })
    commitmentsText = '- [ ] `c-1` 新承诺条目 <!-- due=2026-12-08 | session=sess-1 -->'
    const refreshBtn = Array.from(lb.el.querySelectorAll('[data-testid="dsha-handoff-rail"] button')).find(b => b.textContent === '刷新' || b.textContent === 'Refresh') as HTMLButtonElement
    await act(async () => { refreshBtn.click(); await Promise.resolve(); await Promise.resolve() })
    expect(lb.el.textContent).toContain('新承诺条目')
    lb.unmount()

    // BUG-410 + BUG-411 + BUG-413: resource persistence across F5 reload, rAF retry when surface not yet adopted,
    // and auto-scroll on highlight
    const openedResources: Array<{ addr: string; opts?: unknown }> = []
    let failSurfaceOnce = true
    openDeliverableInReader({
      root: { id: 'r411' }, effect: fn => fn(),
      uiWorkspace: { openSession: () => {} },
      sidebarRight: {
        mounted: { getSnapshot: () => RESEARCH.currentSessionId },
        openTab: () => {},
        openResource: (addr, opts) => {
          if (failSurfaceOnce) { failSurfaceOnce = false; throw new Error('sidebarRight: no session surface is mounted') }
          openedResources.push({ addr, opts })
        },
      },
    }, RESEARCH.currentSessionId, { dir: 'deliverables/q3', title: 'Q3报告', authorLabel: '调研官' })
    await waitFor(() => {
      expect(openedResources).toHaveLength(1)
      expect(openedResources[0]?.addr).toBe(encodeReaderResource({ dir: 'deliverables/q3', title: 'Q3报告', authorLabel: '调研官' }))
    }, { timeout: 2_000 })

    let scrolledIntoView = 0
    const ReaderComp = createReaderTabBody(new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        const u = new URL(input, 'http://localhost')
        const f = u.searchParams.get('file') ?? '01-appendix.md'
        return Response.json({ ok: true, bundle: { ok: true, dir: 'deliverables/q3', files: ['README.md', '01-appendix.md'], primaryFile: f, primaryContent: '## 事实\n- 行引用 (`sources/q3.csv:L2`)', citations: ['sources/q3.csv:L2'] } })
      }
      if (input.startsWith('api/cabinet.source')) {
        return Response.json({ ok: true, path: 'sources/q3.csv', content: 'row1\nrow2\nrow3', highlightLines: [2, 2], truncated: false })
      }
      return Response.json({ ok: true })
    }))
    const origScrollDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: () => { scrolledIntoView += 1 },
    })
    try {
      // Reloaded tab with `navigation.params === undefined` recovers cleanly from persisted resource contentId!
      const reloaded = await mount(React.createElement(ReaderComp, {
        sessionId: RESEARCH.currentSessionId,
        useTabInfo: () => ({
          sidebar: { expanded: true, fullscreen: true }, panel: { id: 'p1' },
          tab: { id: 'tab-reload', kind: 'cabinetReader', contentId: openedResources[0]!.addr, visible: true, navigation: { revision: 1, params: undefined }, actions: { close: () => {}, openTab: () => {} } },
        }),
      }))
      await act(async () => { await Promise.resolve(); await Promise.resolve() })
      expect(reloaded.el.querySelector('[data-testid="dsha-reader-empty"]')).toBeNull()
      expect(reloaded.el.querySelector('[data-testid="dsha-reader-files"]')).not.toBeNull()
      await act(async () => { (reloaded.el.querySelector('[data-testid="dsha-reader-fact-fact-0"]') as HTMLButtonElement).click() })
      await waitFor(() => { expect(scrolledIntoView).toBeGreaterThanOrEqual(1) }, { timeout: 2_000 })
      reloaded.unmount()
    } finally {
      if (origScrollDesc) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', origScrollDesc)
      else delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }

    // J9 regression: stale store written synchronously before fresh RightbarSeat panel mounts -> re-opens on live seat & stops
    {
      let curMounted: string | undefined = 'sess-other'
      let listener: (() => void) | undefined
      let panelMounted = false
      let liveExpanded = false
      let openCalls = 0
      const panelEl = document.createElement('div')
      panelEl.setAttribute('data-sidebar-right-session', RESEARCH.currentSessionId)
      panelEl.setAttribute('data-sidebar-right-panel', 'push')
      try {
        openDeliverableInReader({
          root: { id: 'r-j9' },
          effect: fn => fn(),
          uiWorkspace: {
            openSession: (sid) => {
              queueMicrotask(() => {
                curMounted = sid
                listener?.()
              })
              // Simulate React committing fresh RightbarSeat panel in a subsequent frame
              setTimeout(() => {
                panelMounted = true
                document.body.appendChild(panelEl)
              }, 35)
            },
          },
          sidebarRight: {
            mounted: {
              getSnapshot: () => curMounted,
              subscribe: (fn) => { listener = fn; return () => { listener = undefined } },
            },
            isExpanded: () => liveExpanded,
            openTab: () => {},
            openResource: () => {
              openCalls += 1
              if (panelMounted) liveExpanded = true
            },
          },
        }, RESEARCH.currentSessionId, { dir: 'deliverables/q3', title: 'Q3报告' })
        await vi.waitFor(() => {
          expect(openCalls).toBe(2)
          expect(liveExpanded).toBe(true)
        }, { timeout: 2_000 })
      } finally {
        panelEl.remove()
      }
    }
    while (cleanups.length > 0) cleanups.pop()!()
  })

  it('V5.5 Slice 1 + BUG-454/456/457/458: client CSS encodes native purification, branch hiding, hero safe-center & tab width with zero !important/[class*=], and shadows developer-tools slot', async () => {
    const { THEME_SURFACE_CSS } = await import('../../packages/dsh-smart-assistant/src/client/contract/theme.ts')
    const { registerBrandAndHome } = await import('../../packages/dsh-smart-assistant/src/client/board/brand-and-home.tsx')
    const modPaths = [
      'contract/shared.module.css',
      'contract/primitives.module.css',
      'contract/markdown.module.css',
      'reader/reader.module.css',
      'board/board.module.css',
      'panels/panels.module.css',
      'conversation/conversation.module.css',
    ]
    const compiledMods = Object.fromEntries(modPaths.map(p => [p, compileClientModuleCss(p)]))
    const allCompiledCss = [THEME_SURFACE_CSS, ...Object.values(compiledMods).map(m => m.css)].join('\n')
    expect(THEME_SURFACE_CSS).toContain('[data-conversation-content] div:has(> button):has([data-dsha-hero-wrap]) > button')
    // F-13: hide native English effort label across composers while preserving trailing StateDot/chevron
    expect(THEME_SURFACE_CSS).toContain('[data-composer-card] button[aria-haspopup="menu"][aria-busy] > span + span:not(:last-child)')
    // BUG-471: focus rings in action board scrollport and reader tabs are never clipped
    expect(compiledMods['board/board.module.css']!.css).toContain('padding:2px 2px 24px')
    expect(compiledMods['board/board.module.css']!.css).toContain('outline-offset:-2px')
    expect(compiledMods['reader/reader.module.css']!.css).toContain(`.${compiledMods['reader/reader.module.css']!.exports.readerTab}:focus-visible`)
    expect(compiledMods['reader/reader.module.css']!.css).toContain('outline-offset:-2px')
    // BUG-476: mobile quick-remember bar wraps cleanly below 560px container width
    expect(compiledMods['panels/panels.module.css']!.css).toContain('@container (width<=560px)')
    expect(compiledMods['panels/panels.module.css']!.css).toContain('flex:200px')
    expect(THEME_SURFACE_CSS).toContain('[data-composer-dock] > span')
    expect(THEME_SURFACE_CSS).toContain('nav:has(+ div > [data-slot="sidebar.workspaces"])')
    expect(THEME_SURFACE_CSS).toContain('[data-slot="settings.action"] > [data-slot-item] > *')
    // BUG-454: developer-tools row is shadowed natively via the nested display group slot (not fragile zh/en CSS)
    expect(allCompiledCss).not.toContain('显示代码工作视图')
    // BUG-456 + BUG-463: assistant message branch/fork button hidden structurally across all 8 locales
    expect(THEME_SURFACE_CSS).toContain('[data-turn-tail] [data-clock="end"] > button ~ button')
    // BUG-463: right-sidebar footer divider uses real DSH 0.2.2 border token (never undefined --dsw-alias-border-subtle)
    expect(compiledMods['reader/reader.module.css']!.css).toContain('border-top:1px solid var(--dsw-alias-border-l3)')
    expect(allCompiledCss).not.toContain('--dsw-alias-border-subtle')
    // BUG-457: short-viewport hero scrollport uses safe center so scrollTop=0 never clips top edge
    expect(THEME_SURFACE_CSS).toContain('[data-conversation-content][data-content-phase="hero"] [data-conversation-scroll]:has([data-testid="dsha-hero-brand"])')
    expect(THEME_SURFACE_CSS).toContain('justify-content: safe center;')
    // BUG-458: English companion tabs (Progress & Files / Memory & Rules) widen beyond 88px cap
    expect(THEME_SURFACE_CSS).toContain('header[data-window-drag] [data-conversation-tabs] [role="tab"] > span')
    expect((allCompiledCss.match(/!important\b/g) ?? []).length).toBe(0)
    expect((allCompiledCss.match(/\[class\*=/g) ?? []).length).toBe(0)

    const registered: Array<{ opts: Record<string, unknown>; comp: unknown }> = []
    const cleanups: Array<() => void> = []
    const store = new CabinetClientStore(async () => Response.json({
      ok: true,
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [],
      auditTail: [],
      deliverables: [],
      schedulesBySeat: {},
    }))
    registerBrandAndHome({
      root: {},
      effect: (fn) => { const d = fn(); if (typeof d === 'function') cleanups.push(d); return d },
      slots: {
        inject: (_n, f) => f(),
        register: (opts, comp) => { registered.push({ opts: opts, comp }); return () => {} },
      },
    }, store)
    const devShadow = registered.find(r => r.opts.name === 'settings.general.group.display.item' && r.opts.id === 'developer-tools')
    expect(devShadow).toBeDefined()
    expect(devShadow?.opts.priority).toBe(-10)
    expect((devShadow?.comp as () => unknown)()).toBeNull()
    while (cleanups.length > 0) cleanups.pop()!()
  })

  it('V5.5 Slice 2: right-sidebar guide isolates by session, forms auto-generate slugs, schedules open right detail, and memory meta tags disclose progressively', async () => {
    const seatPosts: Array<Record<string, unknown>> = []
    const routinePosts: Array<Record<string, unknown>> = []
    const openedRightTabs: Array<{ kind: string; opts?: unknown }> = []
    const openedResources: Array<{ addr: string; opts?: unknown }> = []
    const openedSessions: string[] = []
    const openTabReplaced: Array<{ kind: string; opts?: unknown }> = []
    const cleanups: Array<() => void> = []
    let layoutTarget: string | null = null

    const fetchFn: FetchLike = async (url, init) => {
      const body = parseBodyJson(init)
      if (url === 'api/cabinet.seat') { seatPosts.push(body); return Response.json({ ok: true }) }
      if (url === 'api/cabinet.routine') { routinePosts.push(body); return Response.json({ ok: true, routine: body.routine ?? {} }) }
      if (url.startsWith('api/cabinet.file') && (!init?.method || init.method === 'GET')) {
        return Response.json({ ok: true, content: '- 重要报告先给一页执行摘要\n', sha256: 'sha-v2' })
      }
      if (url === 'api/cabinet.state') {
        return Response.json({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/desk',
          primarySeatId: 'chief',
          manifest: {
            schemaVersion: 1,
            revision: 3,
            deskDir: '/tmp/desk',
            seats: [
              { id: 'chief', displayName: '主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'internal', canDispatch: true, canConsult: ['finance'], authorizedDirs: [], skills: [], badge: '主', color: '#0f766e', primary: true, currentSessionId: 'sess-lobby' },
              { id: 'finance', displayName: '财务顾问', roleSummary: '断网核算', preset: 'cabinet-sealed', clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: '财', color: '#b45309', currentSessionId: 'sess-fin' },
            ],
          },
          matters: [
            { matterId: 'mtr-1', title: '年度预算专项', sessionId: 'sess-mtr-1', status: 'delivered', createdAt: '2026-12-06T00:00:00Z', updatedAt: '2026-12-06T00:00:00Z', deliverableDirs: ['deliverables/mtr-pack'], dispatches: [] },
          ],
          deliverables: [
            { dir: 'deliverables/mtr-pack', title: '预算专项汇报', files: ['report.md'], updatedAt: '2026-12-06T00:00:00Z', verified: true, authorSeatId: 'finance', authorLabel: '财务顾问' },
            { dir: 'deliverables/other-pack', title: '独立行业快报', files: ['brief.md'], updatedAt: '2026-12-06T00:00:00Z', verified: false, authorSeatId: 'chief', authorLabel: '主理人' },
          ],
          schedulesBySeat: {
            chief: [{ id: 'sch-fri', title: '每周五经营复盘', scheduledAt: '每周五 17:00' }],
          },
          routines: [
            { id: 'morning-brief', title: '晨间简报', description: '每日汇总', trigger: 'manual', triggerLabel: '手动触发', seatId: 'chief', prompt: '汇总', enabled: true },
          ],
          memoryProposalHistory: [
            { id: 'mp-1', sessionId: 'sess-lobby', targetFile: 'USER.md', bullet: '重要报告先给一页执行摘要', origin: 'user-explicit', sourceQuote: '重要报告先给一页执行摘要', scope: 'preference', confidence: 0.94, reviewTrigger: 'quarter', status: 'applied', createdAt: '2026-12-06T00:00:00Z', updatedAt: '2026-12-06T00:00:00Z' },
          ],
          memoryProposals: [],
          conflicts: [],
          auditTail: [],
          inboxArrivals: [],
          activeDispatches: [],
          recentDispatches: [],
        })
      }
      return Response.json({ ok: true })
    }

    const store = new CabinetClientStore(fetchFn)
    await store.refresh()
    let mountedSid = 'sess-mtr-1'
    const ctx: ClientContext = {
      root: { id: 'slice2' },
      effect: (fn) => { const d = fn(); cleanups.push(d); return d },
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: layoutTarget }), subscribe: () => () => {} },
        selectPanel: (id) => { layoutTarget = id },
      },
      uiWorkspace: { openSession: (sid) => { mountedSid = sid; openedSessions.push(sid) } },
      sidebarRight: {
        mounted: { getSnapshot: () => mountedSid },
        isExpanded: () => true,
        openTab: (kind, opts) => { openedRightTabs.push({ kind, opts }) },
        openResource: (addr, opts) => { openedResources.push({ addr, opts }) },
      },
    }

    // 1. Right-sidebar guide isolates matter vs ephemeral, opens reader on card click & files on footer click
    const Guide = createRightSidebarGuide(ctx, store)
    const gMtr = await mount(React.createElement(Guide, {
      sessionId: 'sess-mtr-1',
      useTabInfo: () => ({ sidebar: { expanded: true, fullscreen: false }, panel: { id: 'right' }, tab: { id: 't1', kind: 'guide', contentId: '', visible: true, navigation: { revision: 1 }, actions: { close: () => {}, openTab: (kind, opts) => openTabReplaced.push({ kind, opts }) } } }),
    }))
    expect(gMtr.el.querySelector('[data-testid="dsha-guide-deliv-deliverables/mtr-pack"]')).not.toBeNull()
    expect(gMtr.el.querySelector('[data-testid="dsha-guide-deliv-deliverables/other-pack"]')).toBeNull()
    await act(async () => { (gMtr.el.querySelector('[data-testid="dsha-guide-deliv-deliverables/mtr-pack"] button') as HTMLButtonElement).click() })
    await waitFor(() => {
      expect(openedResources.some(r => r.addr.includes('deliverables%2Fmtr-pack'))).toBe(true)
    }, { timeout: 2_000 })
    await act(async () => { (gMtr.el.querySelector('[data-testid="dsha-guide-open-files"]') as HTMLButtonElement).click() })
    expect(openTabReplaced).toEqual([{ kind: 'files', opts: { replaceTab: true } }])
    gMtr.unmount()

    const gEph = await mount(React.createElement(Guide, { sessionId: 'sess-ephemeral' }))
    expect(gEph.el.querySelector('[data-testid="dsha-guide-ephemeral"]')).not.toBeNull()
    expect(gEph.el.querySelector('[data-testid^="dsha-guide-deliv-"]')).toBeNull()
    // BUG-463: ephemeral right-sidebar guide never exposes workspace files browser; offers safe return to primary instead
    expect(gEph.el.querySelector('[data-testid="dsha-guide-open-files"]')).toBeNull()
    const backBtn = gEph.el.querySelector('[data-testid="dsha-guide-back-primary"]') as HTMLButtonElement | null
    expect(backBtn).not.toBeNull()
    await act(async () => { backBtn!.click() })
    expect(openedSessions.at(-1)).toBe('sess-lobby')
    gEph.unmount()

    // 2. ProgressView on Lobby avoids repeating deliverables already displayed inside matters board
    const Prog = createProgressView(ctx, store)
    const pLobby = await mount(React.createElement(Prog, { sessionId: 'sess-lobby' }))
    await act(async () => { await Promise.resolve() })
    expect(pLobby.el.querySelector('[data-testid="dsha-board-deliv-mtr-1-deliverables/mtr-pack"]')).not.toBeNull()
    expect(pLobby.el.querySelector('[data-testid="dsha-view-deliv-deliverables/mtr-pack"]')).toBeNull()
    expect(pLobby.el.querySelector('[data-testid="dsha-view-deliv-deliverables/other-pack"]')).not.toBeNull()
    pLobby.unmount()

    // 3. CabinetPanel hides duplicate deliverables tab & progressively discloses seat form with auto-slug
    resetCabinetPanelDrafts()
    const Cab = createCabinetPanel(ctx, store)
    const mCab = await mount(React.createElement(Cab))
    await act(async () => { await Promise.resolve() })
    const deskAdv = mCab.el.querySelector('[data-testid="dsha-desk-advanced"]') as HTMLDetailsElement
    deskAdv.open = true
    expect(mCab.el.querySelector('[data-testid="dsha-cab-tab-deliverables"]')).toBeNull()
    expect(mCab.el.querySelector('[data-testid="dsha-cab-tab-brain"]')).not.toBeNull()
    await act(async () => { (mCab.el.querySelector('[data-testid="dsha-seat-add"]') as HTMLButtonElement).click() })
    const advSeatDetails = mCab.el.querySelector('[data-testid="dsha-seat-form-advanced"]') as HTMLDetailsElement
    expect(advSeatDetails.open).toBe(false)
    const nameIn = mCab.el.querySelector('[data-testid="dsha-seat-display-name"]') as HTMLInputElement
    const roleIn = mCab.el.querySelector('[data-testid="dsha-seat-role-summary"]') as HTMLInputElement
    await act(async () => {
      setNativeControlValue(nameIn, '合规审查官'); nameIn.dispatchEvent(new Event('input', { bubbles: true }))
      setNativeControlValue(roleIn, '审阅外部合同合规条款'); roleIn.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (mCab.el.querySelector('[data-testid="dsha-seat-submit"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(seatPosts).toHaveLength(1)
    expect(seatPosts[0]?.id).toMatch(/^seat-[a-z0-9]+$/u)
    expect(seatPosts[0]?.badge).toBe('合')
    mCab.unmount()

    // 4. RoutinesPanel hides /routine <id>, auto-generates slug, and opens schedule detail in right sidebar
    const Rout = createRoutinesPanel(ctx, store)
    const mRout = await mount(React.createElement(Rout))
    await act(async () => { await Promise.resolve() })
    expect(mRout.el.querySelector('[data-testid="dsha-routine-card-morning-brief"]')?.textContent).not.toContain('/routine morning-brief')
    expect(mRout.el.querySelector('[data-testid="dsha-routines-schedules-section"]')?.textContent).toContain('每周五经营复盘')
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-sched-sch-fri"]') as HTMLButtonElement).click() })
    await waitFor(() => {
      expect(openedSessions).toContain('sess-lobby')
      expect(openedRightTabs.some(t => t.kind === 'scheduleTask' && (t.opts as { params?: { id?: string } })?.params?.id === 'sch-fri')).toBe(true)
    }, { timeout: 2_000 })
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-add"]') as HTMLButtonElement).click() })
    expect((mRout.el.querySelector('[data-testid="dsha-routine-form-advanced"]') as HTMLDetailsElement).open).toBe(false)
    const rtTitle = mRout.el.querySelector('[data-testid="dsha-routine-title"]') as HTMLInputElement
    const rtPrompt = mRout.el.querySelector('[data-testid="dsha-routine-prompt"]') as HTMLInputElement
    await act(async () => {
      setNativeControlValue(rtTitle, '周例会提要'); rtTitle.dispatchEvent(new Event('input', { bubbles: true }))
      setNativeControlValue(rtPrompt, '整理本周核心议题'); rtPrompt.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { (mRout.el.querySelector('[data-testid="dsha-routine-submit"]') as HTMLButtonElement).click(); await Promise.resolve() })
    expect(routinePosts).toHaveLength(1)
    expect((routinePosts[0] as { routine?: { id?: string } })?.routine?.id).toMatch(/^rule-[a-z0-9]+$/u)
    mRout.unmount()

    // 5. MemoryHubPanel moves Scope/Confidence/Review tags into expanded "Why this?" block
    const Hub = createMemoryHubPanel(ctx, store)
    const mHub = await mount(React.createElement(Hub))
    const provCollapsed = mHub.el.querySelector('[data-testid="dsha-memhub-user-prov-0"]')?.textContent ?? ''
    expect(provCollapsed).not.toContain('作用域')
    expect(provCollapsed).not.toContain('置信')
    expect(provCollapsed).not.toContain('复审')
    await act(async () => { (mHub.el.querySelector('[data-testid="dsha-memhub-user-why-0"]') as HTMLButtonElement).click() })
    const detailExpanded = mHub.el.querySelector('[data-testid="dsha-memhub-user-prov-detail-0"]')?.textContent ?? ''
    expect(detailExpanded).toContain('适用范围：个人偏好')
    expect(detailExpanded).toContain('置信 94%')
    expect(detailExpanded).toContain('复审 每季度')
    mHub.unmount()
    while (cleanups.length > 0) cleanups.pop()!()
  })

  it('& BUG-473: localizes ISO schedule timestamps, opens matter/manual schedules accurately, and routes untrusted conflicts to Memory & Vault across all 3 surfaces', async () => {
    const { fmtScheduleAt } = await import('../../packages/dsh-smart-assistant/src/client/contract/cards.tsx')
    const { CABINET_MEMORY_PANEL_ID } = await import('../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx')
    expect(fmtScheduleAt('每周五 17:00')).toBe('每周五 17:00')
    expect(fmtScheduleAt('2026-12-09T02:30:00.000Z')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u)
    expect(fmtScheduleAt('2026-12-09T02:30:00.000Z')).not.toContain('T')
    expect(fmtScheduleAt('2026-12-09T02:30:00.000Z')).not.toContain('Z')

    const conflictPosts: unknown[] = []
    const openedPanels: Array<string | null> = []
    const openedSessions: string[] = []
    const openedRightTabs: Array<{ kind: string; opts?: unknown }> = []
    const store = new CabinetClientStore(async (url, init) => {
      if (url === 'api/cabinet.conflict') { conflictPosts.push(init?.body); return Response.json({ ok: true }) }
      if (url.startsWith('api/cabinet.file')) return Response.json({ ok: true, content: '- 现行规则\n', sha256: 'sha-1' })
      return Response.json({
        ok: true, dataDir: '/tmp/c', deskDir: '/tmp/d', primarySeatId: 'chief',
        manifest: {
          schemaVersion: 1, revision: 1, deskDir: '/tmp/d',
          seats: [{ id: 'chief', displayName: '主理人', roleSummary: '统筹', preset: 'cabinet-general', clearance: 'internal', canDispatch: true, canConsult: [], authorizedDirs: [], skills: [], badge: '主', color: '#0f766e', primary: true, currentSessionId: 'sess-lobby' }],
        },
        matters: [{ matterId: 'mtr-1', title: 'SLA 专项', sessionId: 'sess-mtr-1', status: 'active', createdAt: '2026-12-06T00:00:00Z', updatedAt: '2026-12-06T00:00:00Z', deliverableDirs: [], dispatches: [] }],
        schedulesBySeat: {
          chief: [
            { id: 'sch-m', title: 'SLA 复核', scheduledAt: '2026-12-09T02:30:00.000Z', sessionId: 'sess-mtr-1', scopeTitle: 'SLA 专项', targetKind: 'session' },
            { id: 'sch-new', title: '手动日程', scheduledAt: '2026-12-10T03:00:00.000Z', targetKind: 'new' },
          ],
        },
        conflicts: [{
          id: 'cfl-ext-473', targetFile: 'USER.md', existingClaim: '旧规则', proposedClaim: '外源注入新规则',
          sourceSessionId: 'sess-ext', untrusted: true, status: 'pending', createdAt: '2026-12-06T00:00:00Z',
        }],
        deliverables: [],
        auditTail: [],
        routines: [],
        memoryProposals: [],
        memoryProposalHistory: [],
        inboxArrivals: [],
        activeDispatches: [],
        recentDispatches: [],
      })
    })
    await store.refresh()
    let mountedSid = 'sess-lobby'
    const ctx: ClientContext = {
      root: {}, effect: fn => fn(),
      layout: {
        panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
        selectPanel: id => openedPanels.push(id),
      },
      uiWorkspace: { openSession: (sid) => { mountedSid = sid; openedSessions.push(sid) } },
      sidebarRight: {
        mounted: { getSnapshot: () => mountedSid },
        isExpanded: () => true,
        openTab: (kind, opts) => openedRightTabs.push({ kind, opts }),
      },
    }

    // BUG-466 client: localized timestamps + matter session target + manual schedule opens Automations
    const Rout = createRoutinesPanel(ctx, store)
    const mR = await mount(React.createElement(Rout))
    const schedSec = mR.el.querySelector('[data-testid="dsha-routines-schedules-section"]')?.textContent ?? ''
    expect(schedSec).toContain('SLA 复核 · SLA 专项')
    expect(schedSec).not.toContain('2026-12-09T02:30:00.000Z')
    await act(async () => { (mR.el.querySelector('[data-testid="dsha-routine-sched-sch-m"]') as HTMLButtonElement).click() })
    await waitFor(() => {
      expect(openedSessions).toContain('sess-mtr-1')
      expect(openedRightTabs.some(t => t.kind === 'scheduleTask' && (t.opts as { params?: { sessionId?: string } })?.params?.sessionId === 'sess-mtr-1')).toBe(true)
    }, { timeout: 2_000 })
    await act(async () => { (mR.el.querySelector('[data-testid="dsha-routine-sched-sch-new"]') as HTMLButtonElement).click() })
    expect(openedPanels).toContain('schedules')
    mR.unmount()

    // BUG-473: all 3 non-MemHub surfaces route untrusted conflicts to Memory & Vault without calling api/cabinet.conflict
    openedPanels.length = 0
    const Dock = createAmbientDock(ctx, store)
    const mDock = await mount(React.createElement(Dock, { sessionId: 'sess-lobby' }))
    const dockBtn = mDock.el.querySelector('[data-testid="dsha-dock-conflict-accept"]') as HTMLButtonElement
    expect(dockBtn.textContent).toBe('前往核对')
    await act(async () => { dockBtn.click() })
    expect(openedPanels).toEqual([CABINET_MEMORY_PANEL_ID])
    mDock.unmount()

    openedPanels.length = 0
    const PV = createProgressView(ctx, store)
    const mView = await mount(React.createElement(PV, { sessionId: 'sess-lobby' }))
    expect(mView.el.querySelector('[data-testid="dsha-view-conflict-accept-cfl-ext-473"]')).toBeNull()
    mView.unmount()

    openedPanels.length = 0
    resetCabinetPanelDrafts()
    const Cab = createCabinetPanel(ctx, store)
    const mCab = await mount(React.createElement(Cab))
    const adv = mCab.el.querySelector('[data-testid="dsha-desk-advanced"]') as HTMLDetailsElement
    adv.open = true
    await act(async () => { (mCab.el.querySelector('[data-testid="dsha-cab-tab-brain"]') as HTMLButtonElement).click(); await Promise.resolve(); await Promise.resolve() })
    expect(mCab.el.querySelector('[data-testid="dsha-conflict-accept-cfl-ext-473"]')).toBeNull()
    expect(conflictPosts).toEqual([])
    mCab.unmount()

    // M1: optional DREAM memory/growth proposals NEVER inflate left-rail badge or appear in AmbientDock
    const optStore = new CabinetClientStore(async (input) => {
      if (input.startsWith('api/cabinet.state')) {
        return Response.json({
          ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, deskDir: '/tmp/desk', seats: [{ ...SEAT, primary: true }] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, matters: [], activeDispatches: [], recentDispatches: [],
          memoryProposals: [
            { id: 'mp-opt', targetFile: 'USER.md', bullet: '**可选合并**：精简条目', origin: 'reflection', untrustedContext: false, status: 'pending', attention: 'optional', createdAt: '2026-12-15T00:00:00.000Z', sessionId: SEAT.currentSessionId },
            { id: 'mp-dec', targetFile: 'USER.md', bullet: '**必须确认**：预算红线', origin: 'reflection', untrustedContext: false, status: 'pending', attention: 'decision', createdAt: '2026-12-15T00:01:00.000Z', sessionId: SEAT.currentSessionId },
          ],
          growthProposals: [
            { id: 'gp-opt', kind: 'skill', origin: 'sleep-synthesis', status: 'pending', attention: 'optional', allowedActions: ['confirm', 'dismiss'], title: '可选技能梳理', summary: 's', untrustedContext: false, createdAt: '2026-12-15T00:00:00.000Z' },
          ],
        })
      }
      return Response.json({ ok: true })
    })
    await optStore.refresh()
    const optReg = new Map<string, SlotComponent>()
    registerActionBoard({
      root: {}, effect: fn => fn(),
      slots: { inject: (_n, f) => f(), register: (d: { name: string; id?: string; key?: string }, c) => { optReg.set(`${d.name}:${d.id ?? d.key ?? ''}`, c); return () => {} } },
    }, optStore)
    const Footer = optReg.get('sidebar.footer.action:dsh-smart-assistant.footer-utils')! as React.ComponentType
    const mFt = await mount(React.createElement(Footer))
    expect(mFt.el.querySelector('[data-testid="dsha-nav-memory-badge"]')?.textContent).toBe('1')
    mFt.unmount()

    const OptDock = createAmbientDock(ctx, optStore)
    const mOptDock = await mount(React.createElement(OptDock, { sessionId: SEAT.currentSessionId }))
    expect(mOptDock.el.textContent).toContain('预算红线')
    expect(mOptDock.el.textContent).not.toContain('可选合并')
    expect(mOptDock.el.textContent).not.toContain('可选技能梳理')
    mOptDock.unmount()
  })
})
