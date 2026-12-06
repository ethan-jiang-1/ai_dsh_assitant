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
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/api'
import { bindClientRequire } from '../../packages/dsh-smart-assistant/src/client/chrome/runtime'
import {
  createDeliverableGrowthAction,
  createGrowthTurnTail,
} from '../../packages/dsh-smart-assistant/src/client/growth-slots'

bindClientRequire((spec: string) => {
  if (spec === 'react') return React
  throw new Error(`unexpected require(${spec})`)
})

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
              call: { name: 'skill', arguments: JSON.stringify({ name: 'finance-compliance' }) },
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
    const view = render(React.createElement(TurnTail as unknown as React.FC<{ turn: number; useChat: <T>(s: (snap: unknown) => T) => T }>, {
      turn: 1,
      useChat: <T,>(sel: (snap: unknown) => T) => sel(fakeSnap),
    }))

    expect(view.getByTestId('dsha-growth-card-gp-100')).toBeTruthy()
    const attr = view.getByTestId('dsha-turn-attribution')
    expect(attr.textContent).toContain('finance-compliance')
    expect(attr.textContent).toContain('shared-knowledge:budget-2026.md')

    // Click skill pill -> click "Not helpful / 这次不该用"
    fireEvent.click(view.getByText('✨ finance-compliance'))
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

  it('dispatches actionUrl coordinates (not raw paths) from deliverables.file.actions (P0-3)', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      calls.push({ url: input, body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {} })
      return makeJsonResponse({ ok: true, growthProposals: [] })
    })
    const store = new CabinetClientStore(fetchMock)
    const DelivAction = createDeliverableGrowthAction(store)
    const actionUrl = 'api/present.open?sessionId=s-1&seq=12&index=0'
    const view = render(React.createElement(DelivAction as unknown as React.FC<{ actionUrl: string }>, { actionUrl }))

    fireEvent.click(view.getByText(/收入资料库|Save to KB/))
    await waitFor(() => {
      expect(calls.some(c => c.url === 'api/cabinet.growth' && c.body.action === 'ingest-deliverable' && c.body.actionUrl === actionUrl)).toBe(true)
    })
  })
})
