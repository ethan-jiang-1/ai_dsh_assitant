// @vitest-environment happy-dom
/**
 * V6 Slice 2 client slot tests (`growth-slots.ts`):
 * - P0-2: `CabinetGrowthTurnTail` renders uncollapsed proposal cards for `propose_skill` and
 *   posts confirm/edits to `/api/cabinet.growth`.
 * - P0-3: `CabinetDeliverableGrowthAction` posts `actionUrl` coordinates (never raw paths) to
 *   `/api/cabinet.growth` for `ingest-deliverable` and `distill-deliverable`.
 * - P0-4: `CabinetGrowthTurnTail` renders deterministic tool attribution from current-turn
 *   `skill` and `kb_search` nodes and posts negative feedback to `/api/cabinet.growth`.
 */
import * as React from 'react'
import { fireEvent, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { clearCabinetToast } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/contract/ids'
import { createAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import {
  createDeliverableGrowthAction,
  createGrowthTurnTail,
} from '../../packages/dsh-smart-assistant/src/client/conversation/growth-slots'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { createProgressView } from '../../packages/dsh-smart-assistant/src/client/conversation/session-views'
import { createRightSidebarGuide } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'

function makeJsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

describe('V6 Slice 2 growth client slots', () => {
  it('renders uncollapsed turnTail proposal card + deterministic skill/kb_search attribution and dispatches growth actions', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      calls.push({ url: input, body })
      if (input === 'api/cabinet.state') {
        return makeJsonResponse({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [] },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          growthProposals: [{
            id: 'gp-100',
            allowedActions: ['confirm', 'dismiss'],
            kind: 'skill',
            origin: 'user-explicit',
            status: 'pending',
            createdAt: '2026-12-06T00:00:00.000Z',
            targetScope: 'finance',
            title: '现金流测算打法',
            summary: 'Use when evaluating runway.',
            untrustedContext: false,
            skillSlug: 'cashflow-runway',
            skillDescription: 'Use when evaluating runway.',
            skillBody: '1. Lead with cashflow.',
          }],
        })
      }
      if (input === 'api/cabinet.growth' && body.action === 'resolve') {
        return makeJsonResponse({ ok: true, growthProposals: [] })
      }
      return makeJsonResponse({ ok: true })
    })

    const store = new CabinetClientStore(fetchMock)
    await store.refresh()

    const fakeSnap = {
      locations: { getTurn: (t: number) => (t === 1 ? ['n1', 'n2', 'n3'] : []) },
      nodes: new Map([
        ['n1', {
          kind: 'tool-call',
          data: {
            root: {
              name: 'propose_skill',
              result: { content: [{ type: 'text', text: JSON.stringify({ ok: true, proposalId: 'gp-100' }) }] },
            },
          },
        }],
        ['n2', {
          kind: 'tool-call',
          data: {
            root: {
              name: 'skill',
              call: { name: 'skill', argsRaw: JSON.stringify({ name: 'finance-compliance' }) },
            },
          },
        }],
        ['n3', {
          kind: 'tool-call',
          data: {
            root: {
              name: 'kb_search',
              result: { content: [{ type: 'text', text: '- [shared-knowledge] budget-2026.md:L12-L18 · §2.3 (text | internal/curated)\nbody' }] },
            },
          },
        }],
      ]),
    }

    const TurnTail = createGrowthTurnTail(store)
    const view = render(React.createElement(TurnTail, {
      turn: 1,
      useChat: <T>(sel: (snap: unknown) => T) => sel(fakeSnap),
    }))

    expect(view.getByTestId('dsha-growth-card-gp-100')).toBeTruthy()
    const attr = view.getByTestId('dsha-turn-attribution')
    expect(attr.textContent).toContain('财务合规筛查')
    expect(attr.textContent).toContain('shared-knowledge:budget-2026.md')

    // Click skill pill -> click "Not helpful / 这次不该用" (posts canonical slug)
    fireEvent.click(view.getByText('✨ 财务合规筛查'))
    fireEvent.click(view.getByText(/这次不该用|Not helpful/))
    await waitFor(() => {
      expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body.action === 'feedback' && c.body.key === 'finance-compliance')).toBe(true)
    })

    // Confirm skill proposal
    fireEvent.click(view.getByTestId('dsha-growth-confirm-gp-100'))
    await waitFor(() => {
      expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body.action === 'resolve' && c.body.id === 'gp-100' && c.body.decision === 'confirm')).toBe(true)
    })
  })

  it('a risky inline growth card shows the confidential badge and requires a second confirm click', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      calls.push({ url: input, body })
      if (input === 'api/cabinet.state') {
        return makeJsonResponse({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [] },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          growthProposals: [{
            id: 'gp-risky',
            allowedActions: ['confirm', 'dismiss'],
            kind: 'skill',
            origin: 'user-explicit',
            status: 'pending',
            createdAt: '2026-12-06T00:00:00.000Z',
            targetScope: 'finance',
            title: '风险涉密提案',
            summary: 'Use when evaluating confidential risk.',
            untrustedContext: true,
            confidentialContext: true,
            skillSlug: 'risky-playbook',
            skillDescription: 'Use when evaluating confidential risk.',
            skillBody: '1. Be careful.',
          }],
        })
      }
      if (input === 'api/cabinet.growth' && body.action === 'resolve') return makeJsonResponse({ ok: true, growthProposals: [] })
      return makeJsonResponse({ ok: true })
    })
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const fakeSnap = {
      locations: { getTurn: (t: number) => (t === 1 ? ['n1'] : []) },
      nodes: new Map([['n1', {
        kind: 'tool-call',
        data: { root: { name: 'propose_skill', result: { content: [{ type: 'text', text: JSON.stringify({ ok: true, proposalId: 'gp-risky' }) }] } } },
      }]]),
    }
    const TurnTail = createGrowthTurnTail(store)
    const view = render(React.createElement(TurnTail, {
      turn: 1,
      useChat: <T>(sel: (snap: unknown) => T) => sel(fakeSnap),
    }))
    expect(view.getByTestId('dsha-growth-card-gp-risky').textContent).toContain('涉密上下文')
    fireEvent.click(view.getByTestId('dsha-growth-confirm-gp-risky'))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body.action === 'resolve')).toBe(false)
    expect(view.getByText('确认批准含外源与涉密上下文的能力建议？')).toBeTruthy()
    expect(view.getByText(/可信且不含未脱敏机密信息/)).toBeTruthy()
    const ackBox = view.getByRole('checkbox') as HTMLInputElement
    const confirmModalBtn = view.getByText('确认批准') as HTMLButtonElement
    expect(confirmModalBtn.disabled).toBe(true)
    fireEvent.click(ackBox)
    expect(confirmModalBtn.disabled).toBe(false)
    fireEvent.click(confirmModalBtn)
    await waitFor(() => {
      expect(calls.some(c => c.url === 'api/cabinet.growth'
        && c.body.action === 'resolve'
        && c.body.id === 'gp-risky'
        && c.body.decision === 'confirm'
        && c.body.confirmUntrusted === true
        && c.body.confirmConfidential === true)).toBe(true)
    })
  })

  it('dispatches actionUrl coordinates (not raw paths) from deliverables.file.actions (P0-3)', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      calls.push({ url: input, body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {} })
      return makeJsonResponse({ ok: true, growthProposals: [] })
    })
    const store = new CabinetClientStore(fetchMock)
    const DelivAction = createDeliverableGrowthAction(store)
    const actionUrl = 'api/present.open?sessionId=s-1&seq=12&index=0'
    const view = render(React.createElement(DelivAction, { actionUrl }))

    fireEvent.click(view.getByText(/收入资料库|Save to KB/))
    await waitFor(() => {
      expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body.action === 'ingest-deliverable' && c.body.actionUrl === actionUrl)).toBe(true)
    })
  })

  it('renders V6 Slice 3a Memory Hub kb search, skills editor/export, golden toggle, and stays CJK-free under en-US', async () => {
    const calls: Array<{ url: string; body?: Record<string, unknown> }> = []
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
      calls.push({ url: input, ...(body ? { body } : {}) })
      if (input.startsWith('api/cabinet.state')) {
        return makeJsonResponse({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [{ id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general', clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [], skills: [], authorizedDirs: [], currentSessionId: 's-1' }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [{ dir: '2026-12-06-q4', title: 'Q4 Memo', files: ['memo.md'], updatedAt: '2026-12-06T00:00:00Z' }],
          schedulesBySeat: {},
          knowledgeBySeat: { chief: [{ id: 'shared-kb', title: 'Shared Policy', classification: 'internal', trust: 'curated', root: '/tmp/d/shared/knowledge', docCount: 3 }] },
          growthTelemetry: { schemaVersion: 1, skills: {}, knowledge: {}, memories: {}, goldenDeliverables: [], knowledgeGaps: [] },
        })
      }
      if (input.startsWith('api/cabinet.file')) return makeJsonResponse({ ok: true, key: 'USER.md', content: '- Prefer brief summaries\n', sha256: 'abc' })
      if (input === 'api/cabinet.growth') {
        if (body?.action === 'kb-search') {
          return makeJsonResponse({ ok: true, backend: 'sqlite-fts5', indexedFiles: 3, hits: [{ collectionId: 'shared-kb', collectionTitle: 'Shared Policy', relativePath: 'policy.md', absolutePath: '/tmp/d/shared/knowledge/policy.md', format: 'markdown', lineStart: 14, lineEnd: 16, sectionPath: '2. Travel Cap', snippet: 'Flight cap is 5000 RMB', score: 1, classification: 'internal', trust: 'curated' }] })
        }
        if (body?.action === 'list-skills') {
          return makeJsonResponse({ ok: true, skills: [{ slug: 'board-memo', title: 'Board Memo Flow', description: 'Use when drafting board memos', scope: 'shared', body: '# Board Memo\n\n1. Summary first.', hits: 3, negativeCount: 0 }] })
        }
        if (body?.action === 'export-skills') return makeJsonResponse({ ok: true, markdown: '# Exported Cabinet Skills\n\n## Board Memo Flow' })
        if (body?.action === 'save-skill') return makeJsonResponse({ ok: true, skills: [{ slug: 'board-memo', title: 'Board Memo Flow', description: 'Use when drafting board memos', scope: 'shared', body: body.body, hits: 3, negativeCount: 0 }] })
        if (body?.action === 'toggle-golden') return makeJsonResponse({ ok: true, marked: true })
      }
      return makeJsonResponse({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'en-US' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Hub))

      fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
      await waitFor(() => { expect(view.getByTestId('dsha-memhub-skill-board-memo')).toBeTruthy() })
      expect(/[\u4e00-\u9fff]/u.test(view.getByTestId('dsha-memhub-playbooks').textContent ?? '')).toBe(false)

      fireEvent.change(view.getByTestId('dsha-memhub-kb-input'), { target: { value: 'travel cap' } })
      fireEvent.click(view.getByTestId('dsha-memhub-kb-search'))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-kb-hits').textContent).toContain('policy.md:L14')
        expect(view.getByTestId('dsha-memhub-kb-hits').textContent).toContain('2. Travel Cap')
      })
      expect(/[\u4e00-\u9fff]/u.test(view.getByTestId('dsha-memhub-kb').textContent ?? '')).toBe(false)

      fireEvent.click(view.getByTestId('dsha-memhub-skill-edit-board-memo'))
      fireEvent.change(view.getByTestId('dsha-memhub-skill-body'), { target: { value: '# Board Memo\n\n1. Updated step.' } })
      fireEvent.click(view.getByTestId('dsha-memhub-skill-save'))
      await waitFor(() => { expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body?.action === 'save-skill')).toBe(true) })

      fireEvent.click(view.getByTestId('dsha-memhub-skills-export'))
      await waitFor(() => { expect(view.getByTestId('dsha-memhub-skills-export-box')).toBeTruthy() })

      expect(view.queryByTestId('dsha-memhub-tab-deliverables')).toBeNull()
      view.unmount()

      const ctx = { root: {}, effect: () => () => {} }
      const Progress = createProgressView(ctx, store)
      const prog = render(React.createElement(Progress, { sessionId: 's-1' }))
      fireEvent.click(prog.getByTestId('dsha-view-golden-2026-12-06-q4'))
      await waitFor(() => { expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body?.action === 'toggle-golden' && c.body?.dir === '2026-12-06-q4')).toBe(true) })
      expect(/[\u4e00-\u9fff]/u.test(prog.container.textContent ?? '')).toBe(false)
      prog.unmount()

      const Guide = createRightSidebarGuide(ctx, store)
      const guide = render(React.createElement(Guide, { sessionId: 's-1' }))
      fireEvent.click(guide.getByTestId('dsha-guide-golden-2026-12-06-q4'))
      await waitFor(() => { expect(calls.filter(c => c.url === 'api/cabinet.growth' && c.body?.action === 'toggle-golden' && c.body?.dir === '2026-12-06-q4').length).toBeGreaterThanOrEqual(2) })
      expect(/[\u4e00-\u9fff]/u.test(guide.container.textContent ?? '')).toBe(false)
      guide.unmount()
    } finally {
      unbind()
    }
  })

  it('approving a skill proposal invalidates the cached playbooks list (BUG-1107)', async () => {
    let skills = [{ slug: 'old-skill', title: 'Old Skill', description: 'old', scope: 'shared', body: '# old', hits: 0, negativeCount: 0 }]
    let growthProposals = [{
      id: 'gp-skill-1107', allowedActions: ['confirm', 'dismiss'], kind: 'skill', origin: 'user-explicit',
      status: 'pending', createdAt: '2026-12-27T00:00:00.000Z', targetScope: 'shared',
      title: '新打法', summary: '新打法摘要', untrustedContext: false,
      skillSlug: 'new-skill-1107', skillDescription: 'new skill', skillBody: '# new skill\n',
    }]
    let listSkillsCalls = 0
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
      if (input.startsWith('api/cabinet.state')) {
        return makeJsonResponse({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
          growthProposals,
        })
      }
      if (input.startsWith('api/cabinet.file')) return makeJsonResponse({ ok: true, key: 'USER.md', content: '', sha256: 'sha' })
      if (input === 'api/cabinet.growth') {
        if (body?.action === 'list-skills') {
          listSkillsCalls += 1
          return makeJsonResponse({ ok: true, skills })
        }
        if (body?.action === 'resolve') {
          growthProposals = growthProposals.map(p => p.id === body.id ? { ...p, status: 'applied' } : p)
          skills = [...skills, { slug: 'new-skill-1107', title: 'New Skill', description: 'new skill', scope: 'shared', body: '# new skill\n', hits: 0, negativeCount: 0 }]
          return makeJsonResponse({ ok: true, growthProposals })
        }
      }
      return makeJsonResponse({ ok: true })
    })
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
    const view = render(React.createElement(Hub))
    fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-skill-old-skill')).toBeTruthy() })
    expect(listSkillsCalls).toBe(1)

    fireEvent.click(view.getByTestId('dsha-memhub-tab-remembered'))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-growth-approve-gp-skill-1107')).toBeTruthy() })
    fireEvent.click(view.getByTestId('dsha-memhub-growth-approve-gp-skill-1107'))
    await waitFor(() => { expect(store.getSnapshot().growthProposals?.[0]?.status).toBe('applied') })

    fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-skill-new-skill-1107')).toBeTruthy() })
    expect(listSkillsCalls).toBeGreaterThanOrEqual(2)
    view.unmount()
  })

  it('approving a prune proposal invalidates the cached playbooks list (BUG-1107)', async () => {
    let skills = [{ slug: 'old-skill', title: 'Old Skill', description: 'old', scope: 'shared', body: '# old', hits: 0, negativeCount: 0 }]
    let growthProposals = [{
      id: 'gp-prune-1107', allowedActions: ['confirm', 'dismiss'], kind: 'prune', origin: 'sleep-prune',
      status: 'pending', createdAt: '2026-12-27T00:00:00.000Z', targetScope: 'shared',
      title: '退役旧打法', summary: '旧打法已过时', untrustedContext: false, skillSlug: 'old-skill',
    }]
    let listSkillsCalls = 0
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
      if (input.startsWith('api/cabinet.state')) {
        return makeJsonResponse({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
          growthProposals,
        })
      }
      if (input.startsWith('api/cabinet.file')) return makeJsonResponse({ ok: true, key: 'USER.md', content: '', sha256: 'sha' })
      if (input === 'api/cabinet.growth') {
        if (body?.action === 'list-skills') {
          listSkillsCalls += 1
          return makeJsonResponse({ ok: true, skills })
        }
        if (body?.action === 'resolve') {
          growthProposals = growthProposals.map(p => p.id === body.id ? { ...p, status: 'applied' } : p)
          skills = []
          return makeJsonResponse({ ok: true, growthProposals })
        }
      }
      return makeJsonResponse({ ok: true })
    })
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
    const view = render(React.createElement(Hub))
    fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-skill-old-skill')).toBeTruthy() })
    expect(listSkillsCalls).toBe(1)

    fireEvent.click(view.getByTestId('dsha-memhub-tab-remembered'))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-growth-approve-gp-prune-1107')).toBeTruthy() })
    fireEvent.click(view.getByTestId('dsha-memhub-growth-approve-gp-prune-1107'))
    fireEvent.click(view.getByTestId('dsha-memhub-growth-approve-gp-prune-1107'))
    await waitFor(() => { expect(store.getSnapshot().growthProposals?.[0]?.status).toBe('applied') })

    fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
    await waitFor(() => { expect(view.queryByTestId('dsha-memhub-skill-old-skill')).toBeNull() })
    expect(listSkillsCalls).toBeGreaterThanOrEqual(2)
    view.unmount()
  })

  it('AmbientDock routes confidentialContext growth proposals to Memory Hub and MemoryHub requires risk modal confirmation', async () => {
    const calls: Array<{ url: string; body?: Record<string, unknown> }> = []
    const selectedPanels: string[] = []
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined
      calls.push({ url: input, ...(body ? { body } : {}) })
      if (input.startsWith('api/cabinet.state')) {
        return makeJsonResponse({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [{ id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general', clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [], skills: [], authorizedDirs: [], currentSessionId: 's-1' }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          growthProposals: [{
            id: 'gp-conf-1',
            allowedActions: ['confirm', 'dismiss'],
            kind: 'knowledge',
            origin: 'user-explicit',
            status: 'pending',
            createdAt: '2026-12-13T00:00:00.000Z',
            targetScope: 'shared',
            title: 'board-payroll.md',
            summary: '待确认存入全员共享库（1 个章节块）',
            untrustedContext: false,
            confidentialContext: true,
            classification: 'internal',
            trust: 'curated',
          }],
        })
      }
      if (input === 'api/cabinet.growth') return makeJsonResponse({ ok: true, growthProposals: [] })
      return makeJsonResponse({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()

      const Dock = createAmbientDock({
        root: {},
        effect: () => () => {},
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
          selectPanel: (id: string | null) => { if (id !== null) selectedPanels.push(id) },
        },
      }, store)
      const dockView = render(React.createElement(Dock, { sessionId: 's-1' }))
      const dockConfirm = dockView.getByTestId('dsha-dock-growth-confirm')
      expect(dockConfirm.textContent).toBe('前往核对')
      fireEvent.click(dockConfirm)
      expect(selectedPanels).toEqual([CABINET_MEMORY_PANEL_ID])
      expect(calls.some(c => c.url === 'api/cabinet.growth')).toBe(false)
      dockView.unmount()

      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const hubView = render(React.createElement(Hub))
      const approveBtn = hubView.getByTestId('dsha-memhub-growth-approve-gp-conf-1')
      expect(approveBtn.textContent).toBe('核对并批准')
      fireEvent.click(approveBtn)
      expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body?.action === 'resolve')).toBe(false)
      expect(hubView.getByText('确认批准含涉密上下文的能力建议？')).toBeTruthy()
      const ackBox = hubView.getByRole('checkbox') as HTMLInputElement
      fireEvent.click(ackBox)
      fireEvent.click(hubView.getByText('确认批准'))
      await waitFor(() => {
        expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body?.action === 'resolve' && c.body?.id === 'gp-conf-1' && c.body?.decision === 'confirm')).toBe(true)
      })
      hubView.unmount()
    } finally {
      unbind()
    }
  })
  it('an applied growth proposal is offered as a revertable receipt, never as dismiss/approve', async () => {
    const calls: Array<{ url: string; body?: Record<string, unknown> | undefined }> = []
    const fetchMock = async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined
      calls.push({ url: input, body })
      if (input.startsWith('api/cabinet.state')) {
        return makeJsonResponse({
          ok: true,
          dataDir: '/tmp/cab',
          deskDir: '/tmp/cab/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [{ id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general', clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [], skills: [], authorizedDirs: [], currentSessionId: 's-1' }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          growthProposals: [
            {
              id: 'gp-applied-skill',
              allowedActions: ['revert'],
              kind: 'skill',
              origin: 'deliverable-distill',
              status: 'applied',
              createdAt: '2026-12-13T00:00:00.000Z',
              resolvedAt: new Date().toISOString(),
              targetScope: 'shared',
              title: '月度复盘打法',
              summary: '已存入全员共享库（4 个章节块）',
              untrustedContext: false,
              skillSlug: 'monthly-review',
            },
            {
              id: 'gp-applied-kb',
              kind: 'knowledge',
              origin: 'deliverable-distill',
              status: 'applied',
              createdAt: '2026-12-13T00:00:00.000Z',
              resolvedAt: new Date().toISOString(),
              targetScope: 'shared',
              title: 'README.md',
              summary: '已存入全员共享库（2 个章节块）',
              untrustedContext: false,
            },
          ],
        })
      }
      if (input === 'api/cabinet.growth') return makeJsonResponse({ ok: true, growthProposals: [] })
      return makeJsonResponse({ ok: true })
    }

    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
    const hubView = render(React.createElement(Hub))

    await waitFor(() => { expect(hubView.queryByTestId('dsha-memhub-growth-receipt-gp-applied-skill')).toBeTruthy() })
    // No dismiss/approve action may exist for an applied record (the server answers 409 for both).
    expect(hubView.queryByTestId('dsha-memhub-growth-dismiss-gp-applied-skill')).toBeNull()
    expect(hubView.queryByTestId('dsha-memhub-growth-approve-gp-applied-skill')).toBeNull()
    expect(hubView.queryByTestId('dsha-memhub-growth-dismiss-gp-applied-kb')).toBeNull()

    // A revertable receipt offers undo (armed on first click) and reverts on the second.
    const revert = hubView.getByTestId('dsha-memhub-growth-revert-gp-applied-skill')
    fireEvent.click(revert)
    expect(calls.some(c => c.body?.action === 'resolve' && c.body?.decision === 'revert')).toBe(false)
    fireEvent.click(hubView.getByTestId('dsha-memhub-growth-revert-gp-applied-skill'))
    await waitFor(() => {
      expect(calls.some(c => c.body?.action === 'resolve' && c.body?.id === 'gp-applied-skill' && c.body?.decision === 'revert')).toBe(true)
    })
    // A knowledge receipt cannot be reverted server-side, so it offers no undo button.
    expect(hubView.queryByTestId('dsha-memhub-growth-revert-gp-applied-kb')).toBeNull()
    hubView.unmount()
  })

  it('ambient dock requires a second click before approving a prune growth proposal', async () => {
    const growthPosts: Array<Record<string, unknown>> = []
    const prune = {
      id: 'gp-prune-1', kind: 'prune', origin: 'sleep-prune', status: 'pending',
      createdAt: '2026-12-24T00:00:00Z', targetScope: 'shared',
      title: '瘦身建议：周报模板', summary: '超过 60 天未被调用，建议归档以保持提示词清爽',
      untrustedContext: false, evidence: ['hits=0'], skillSlug: 'weekly-report',
    }
    const fetchMock = async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (input.startsWith('api/cabinet.state')) {
        return makeJsonResponse({
          ok: true, dataDir: '/tmp/cab', deskDir: '/tmp/cab/desk',
          manifest: {
            schemaVersion: 1, revision: 1,
            seats: [{ id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general', clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [], skills: [], authorizedDirs: [], currentSessionId: 's-1' }],
          },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
          memoryProposals: [], growthProposals: [prune],
        })
      }
      if (input === 'api/cabinet.growth' && body.action === 'resolve') {
        growthPosts.push(body)
        return makeJsonResponse({ ok: true, growthProposals: [] })
      }
      return makeJsonResponse({ ok: true })
    }
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const Dock = createAmbientDock({ root: {}, effect: () => () => {} }, store)
    const view = render(React.createElement(Dock, { sessionId: 's-1' }))
    try {
      await waitFor(() => { expect(view.getByTestId('dsha-dock-growth-confirm')).toBeTruthy() })
      expect(view.getByTestId('dsha-dock-growth-confirm').textContent).toBe('批准')
      fireEvent.click(view.getByTestId('dsha-dock-growth-confirm'))
      await waitFor(() => {
        expect(view.getByTestId('dsha-dock-growth-confirm').textContent).toContain('再次点击确认删除')
      })
      expect(growthPosts).toHaveLength(0)
      fireEvent.click(view.getByTestId('dsha-dock-growth-confirm'))
      await waitFor(() => { expect(growthPosts).toHaveLength(1) })
      expect(growthPosts[0]).toMatchObject({ action: 'resolve', id: 'gp-prune-1', decision: 'confirm' })
    } finally {
      view.unmount()
      clearCabinetToast()
    }
  })

  it('keeps the growthProposalsError flag in sync with growthOp responses', async () => {
    let error = true
    const store = new CabinetClientStore(async (input) => {
      if (input === 'api/cabinet.growth') {
        return makeJsonResponse({ ok: true, growthProposals: [], growthProposalsError: error })
      }
      return makeJsonResponse({ ok: true })
    })
    await store.growthOp({ action: 'feedback', kind: 'skills', key: 'x' })
    expect(store.getSnapshot().growthProposals).toEqual([])
    expect(store.getSnapshot().growthProposalsError).toBe(true)
    error = false
    await store.growthOp({ action: 'feedback', kind: 'skills', key: 'x' })
    expect(store.getSnapshot().growthProposalsError).toBe(false)
  })
})
