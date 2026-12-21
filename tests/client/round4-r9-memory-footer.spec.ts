// @vitest-environment happy-dom
/**
 * Round-4 remediation (R9) — memory hub search scope and the routines footer aria label
 * (BUG-779, BUG-780).
 */
import * as React from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { createFooterUtilities } from '../../packages/dsh-smart-assistant/src/client/board/action-board'

afterEach(() => { cleanup() })

const jsonRes = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } })
const USER = ['- **沟通偏好**：先给结论再展开', '- 周五提醒核对账单'].join('\n')

function state(over = {}) {
  return {
    ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
    manifest: { schemaVersion: 1, revision: 1, seats: [
      { id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general', clearance: 'internal', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [], skills: [], authorizedDirs: [], currentSessionId: 's-1' },
      { id: 'vault', displayName: 'Sealed Vault', roleSummary: 'Offline audit', preset: 'cabinet-sealed', clearance: 'confidential', badge: 'V', color: '#7c2d12', canDispatch: false, canConsult: [], skills: [], authorizedDirs: [] },
    ] },
    conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, matters: [], primaryTopicSessionIds: [],
    activeDispatches: [], recentDispatches: [], memoryProposals: [], memoryProposalHistory: [], growthProposals: [],
    routines: [], inboxArrivals: [], ...over,
  }
}

const zhLocale = () => bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }), subscribe: () => () => {} })

const apply = (opId: string, summary: string, inserted: string) => ({
  version: 1, opId, sourceKind: 'manual_edit', targetFile: 'USER.md', status: 'committed',
  beforeHash: 'b', afterHash: 'a', beforeSnapshot: '',
  linePatch: { insertedLines: [inserted], removedLines: [] },
  summary, createdAt: '2026-12-20T00:00:00Z', updatedAt: '2026-12-20T00:00:00Z',
})

async function renderHub(over: Record<string, unknown> = {}) {
  const store = new CabinetClientStore(async (input) => {
    if (input.startsWith('api/cabinet.state')) return jsonRes(state(over))
    if (input.startsWith('api/cabinet.file')) {
      const key = new URL(input, 'http://localhost').searchParams.get('key')
      if (key === 'USER.md') return jsonRes({ ok: true, key, content: USER, sha256: 'sha-u' })
      if (key === 'shared/MEMORY.md') return jsonRes({ ok: true, key, content: '- （当前无记录）\n', sha256: 'sha-s' })
      return jsonRes({ ok: true, key, content: '- Isolated private memo\n', sha256: 'sha-seat' })
    }
    return jsonRes({ ok: true })
  })
  await store.refresh()
  const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
  const view = render(React.createElement(Hub))
  await waitFor(() => { expect(view.getByTestId('dsha-memhub-user').textContent).toContain('先给结论再展开') })
  return view
}

async function search(view: ReturnType<typeof render>, value: string) {
  await act(async () => { fireEvent.change(view.getByTestId('dsha-memhub-search'), { target: { value } }) })
}

describe('Round-4 R9: memory hub search scope', () => {
  it('BUG-779 seat private memory is filtered by the memory search (and shows a no-match state)', async () => {
    const unbind = zhLocale()
    try {
      const view = await renderHub()
      await act(async () => { fireEvent.change(view.getByTestId('dsha-memhub-seat-select'), { target: { value: 'vault' } }) })
      await waitFor(() => { expect(view.getByTestId('dsha-memhub-seat-mem').textContent).toContain('Isolated private memo') })
      await search(view, '账单')
      await waitFor(() => { expect(view.getByTestId('dsha-memhub-user').textContent).not.toContain('先给结论再展开') })
      expect(view.getByTestId('dsha-memhub-seat-mem').textContent).not.toContain('Isolated private memo')
      expect(view.getByTestId('dsha-memhub-seat-mem').textContent).toContain('无匹配条目')
      await search(view, '')
      await waitFor(() => { expect(view.getByTestId('dsha-memhub-seat-mem').textContent).toContain('Isolated private memo') })
    } finally { unbind() }
  })

  it('BUG-779 recent memory changes are filtered by the memory search too', async () => {
    const unbind = zhLocale()
    try {
      const view = await renderHub({
        recentMemoryApplies: [
          apply('op-match', '周五提醒核对账单', '- 周五提醒核对账单'),
          apply('op-other', '季度复盘安排', '- 季度复盘安排'),
        ],
      })
      expect(view.queryByTestId('dsha-memhub-recent-op-match')).not.toBeNull()
      expect(view.queryByTestId('dsha-memhub-recent-op-other')).not.toBeNull()
      await search(view, '账单')
      await waitFor(() => { expect(view.getByTestId('dsha-memhub-user').textContent).not.toContain('先给结论再展开') })
      expect(view.queryByTestId('dsha-memhub-recent-op-match')).not.toBeNull()
      expect(view.queryByTestId('dsha-memhub-recent-op-other')).toBeNull()
    } finally { unbind() }
  })
})

describe('Round-4 R9: routines footer aria label', () => {
  it('BUG-780 the routines badge aria-label reports the failed-enabled count, not "enabled"', async () => {
    const unbind = zhLocale()
    try {
      const store = new CabinetClientStore(async (input) => {
        if (input.startsWith('api/cabinet.state')) {
          return jsonRes(state({
            routines: [{ id: 'r1', title: 'Err', trigger: 'manual', triggerLabel: '手动', prompt: 'x', enabled: true, lastStatus: 'error', seatId: 'chief' }],
          }))
        }
        return jsonRes({ ok: true })
      })
      await store.refresh()
      const ctx = {
        root: {}, effect: () => () => {},
        layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      }
      const Footer = createFooterUtilities(ctx, store)
      const view = render(React.createElement(Footer))
      const btn = view.getByTestId('dsha-footer-routines')
      expect(view.getByTestId('dsha-nav-routines-badge').textContent).toBe('1')
      expect(btn.getAttribute('aria-label')).toContain('上次失败')
      expect(btn.getAttribute('aria-label')).not.toContain('条已启用')
      expect(btn.getAttribute('title')).toContain('上次失败')
    } finally { unbind() }
  })
})
