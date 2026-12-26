// @vitest-environment happy-dom
/**
 * Rung 2 (client half) — BUG-667: the memory panel renders exactly the lifecycle actions the core FSM
 * allows, for every status × kind.
 *
 * The render loop is driven by `allowedGrowthActions`; this test proves the OBSERVABLE contract — the
 * buttons a user can click — matches the same function the server gate uses. A new kind, or a kind
 * that becomes revertable, therefore turns this red instead of shipping a button that answers 409.
 */
import * as React from 'react'
import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { allowedGrowthActions, type GrowthProposalKind, type GrowthProposalStatus } from '../../packages/dsh-smart-assistant/src/core/growth/proposals.ts'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api.ts'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n.ts'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx'

function makeJsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

const KINDS: readonly GrowthProposalKind[] = ['skill', 'knowledge', 'prune', 'rule']
const STATUSES: readonly GrowthProposalStatus[] = ['pending', 'applied', 'dismissed', 'reverted']

function proposals(): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const status of STATUSES) {
    for (const kind of KINDS) {
      out.push({
        // The host serves the action set; the panel renders it verbatim (it may not import core runtime).
        allowedActions: allowedGrowthActions({ status, kind }),
        id: `gp-${status}-${kind}`,
        kind,
        origin: 'user-explicit',
        status,
        createdAt: '2026-12-14T00:00:00.000Z',
        ...(status === 'pending' ? {} : { resolvedAt: new Date().toISOString() }),
        targetScope: 'shared',
        title: `fixture ${kind}`,
        summary: 'fixture',
        untrustedContext: false,
        ...(kind === 'skill' ? { skillSlug: `fixture-${status}-${kind}`, skillDescription: 'd', skillBody: '# body\n' } : {}),
      })
    }
  }
  return out
}

describe('memory panel renders only FSM-legal growth actions (BUG-667)', () => {
  it('matches the core action matrix for every status × kind', async () => {
    const fetchMock = vi.fn(async (input: string) => {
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
          growthProposals: proposals(),
        })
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

      for (const status of STATUSES) {
        for (const kind of KINDS) {
          const id = `gp-${status}-${kind}`
          const rendered = {
            confirm: view.queryByTestId(`dsha-memhub-growth-approve-${id}`) !== null,
            dismiss: view.queryByTestId(`dsha-memhub-growth-dismiss-${id}`) !== null,
            revert: view.queryByTestId(`dsha-memhub-growth-revert-${id}`) !== null,
          }
          const expected = allowedGrowthActions({ status, kind })
          expect(rendered, `${status}/${kind}`).toEqual({
            confirm: expected.includes('confirm'),
            dismiss: expected.includes('dismiss'),
            revert: expected.includes('revert'),
          })
        }
      }
      view.unmount()
    } finally {
      unbind()
    }
  })
})
