// @vitest-environment happy-dom
/**
 * Round-3 remediation (R6) — zh rendered views: activePack id, tool-policy-ask kind, search
 * shortcut hint and the reader error message (BUG-757, 759, 761, 773).
 */
import * as React from 'react'
import { act } from 'react'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { createCabinetPanel } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import { createActionBoard, type ActionBoardProps } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { createReaderTabBody } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'
import type { SidebarRightTabInfo } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'

afterEach(() => { cleanup() })

const CHIEF = {
  id: 'chief', displayName: '私人主理人', roleSummary: '总入口', preset: 'cabinet-general',
  clearance: 'confidential', primary: true, canDispatch: true, canConsult: [], authorizedDirs: [],
  skills: [], badge: '首', color: '#2563eb', currentSessionId: 'sess-chief',
}

function zhState(overrides: Record<string, unknown> = {}) {
  return {
    ok: true, dataDir: '/tmp/cabinet', deskDir: '/tmp/desk',
    manifest: { schemaVersion: 1, revision: 1, activePack: 'executive-cabinet', seats: [CHIEF] },
    conflicts: [], auditTail: [{
      timestamp: '2026-12-21T02:00:00.000Z', kind: 'tool-policy-ask', outcome: 'asked',
      seatId: 'chief', sessionId: 'sess-chief', toolName: 'mcp__crm__export_deal',
      detail: 'Lite-IFC confidentialRead gate requires principal approval.',
    }],
    deliverables: [], schedulesBySeat: {}, matters: [], primaryTopicSessionIds: [],
    activeDispatches: [], recentDispatches: [], memoryProposals: [], memoryProposalHistory: [],
    growthProposals: [], inboxArrivals: [], routines: [],
    dreamStatus: { running: false, needsAttentionCount: 0 },
    ...overrides,
  }
}

describe('Round-3 R6: zh rendered views', () => {
  it('/ BUG-761 cabinet panel hides the activePack id and localizes the tool-policy-ask kind', async () => {
    const unbind = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }), subscribe: () => () => {} })
    try {
      const store = new CabinetClientStore(async () => Response.json(zhState()))
      await store.refresh(true)
      const Panel = createCabinetPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Panel))
      await waitFor(() => { expect(view.container.querySelector('h1')?.textContent).toBe('我的幕僚') })
      expect(view.container.textContent).not.toContain('executive-cabinet')
      const auditTab = view.container.querySelector('[data-testid="dsha-cab-tab-audit"]') as HTMLButtonElement
      await act(async () => { fireEvent.click(auditTab) })
      await waitFor(() => { expect(view.container.textContent).toContain('安全与审批记录') })
      expect(view.container.textContent).not.toContain('tool-policy-ask')
      expect(view.container.textContent).toContain('工具策略问询')
    } finally { unbind() }
  })

  it('the search button hint matches the accepted chord: web Ctrl+Alt+K', async () => {
    const unbind = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }), subscribe: () => () => {} })
    try {
      const store = new CabinetClientStore(async () => Response.json(zhState({
        matters: [{ matterId: 'm1', title: '事项', originSessionId: 'sess-chief', sessionId: 'sess-m1', status: 'active', createdAt: '2026-12-03T01:00:00Z', updatedAt: '2026-12-03T02:00:00Z', linkedDispatchIds: [], deliverableDirs: [] }],
      })))
      await store.refresh(true)
      const boardCtx = {
        root: {}, effect: () => () => {},
        layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
        uiWorkspace: { openSession: () => {} },
      }
      const Board = createActionBoard(boardCtx, store) as React.FC<ActionBoardProps>
      const view = render(React.createElement(Board, { wide: true }))
      await waitFor(() => { expect(view.container.querySelector('[data-testid="dsha-board-search-btn"]')).not.toBeNull() })
      const title = view.container.querySelector('[data-testid="dsha-board-search-btn"]')?.getAttribute('title') ?? ''
      // BUG-776 supersedes BUG-773: the global keydown handler early-returns unless Ctrl/Cmd is held
      // (brand-and-home.tsx), so the advertised chord must be the one that actually fires.
      expect(title).toContain('Ctrl+Alt+K')
      expect(title).not.toContain('Alt+Ctrl+K')
    } finally { unbind() }
  })

  it('reader source error uses fmtErr Chinese text, not raw HTTP 422', async () => {
    const unbind = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }), subscribe: () => () => {} })
    try {
      const store = new CabinetClientStore(async (input) => {
        if (input.startsWith('api/cabinet.deliverable')) {
          return Response.json({
            ok: true,
            bundle: {
              ok: true, dir: 'deliv-757', files: ['memo.md'], primaryFile: 'memo.md',
              primaryContent: '## 事实\n- 一条 (`sources/x.csv:L1`)', citations: ['sources/x.csv'],
            },
          })
        }
        if (input.startsWith('api/cabinet.source')) {
          return Response.json({ ok: false, errorCode: 'unreadable', reason: 'binary file cannot be previewed' }, { status: 422 })
        }
        return Response.json({ ok: true })
      })
      const Reader = createReaderTabBody(store)
      const tabInfo = (): SidebarRightTabInfo => ({
        sidebar: { expanded: false, fullscreen: false }, panel: { id: 'reader' },
        tab: {
          id: 'reader', kind: 'reader', contentId: 'cabinet-reader', visible: true,
          navigation: { params: { dir: 'deliv-757', title: 'deliv-757' }, revision: 1 },
          actions: { close: () => {}, openTab: () => {} },
        },
      })
      const view = render(React.createElement(Reader, { sessionId: 'sess-chief', useTabInfo: tabInfo }))
      await waitFor(() => { expect(view.container.querySelector('[data-testid^="dsha-reader-fact-"]')).not.toBeNull() })
      const fact = view.container.querySelector('[data-testid^="dsha-reader-fact-"]') as HTMLElement
      await act(async () => { fireEvent.click(fact) })
      await waitFor(() => { expect(view.container.textContent).toContain('目标文件无法读取或暂不支持预览。') })
      expect(view.container.textContent).not.toContain('HTTP 422')
    } finally { unbind() }
  })

  it('no 1 对 1 wording remains in the zh sidebar hero copy', () => {
    const src = readFileSync(join(process.cwd(), 'packages', 'dsh-smart-assistant', 'src', 'client', 'conversation', 'sidebar-slots.tsx'), 'utf8')
    expect(src).not.toContain('1 对 1')
  })
})
