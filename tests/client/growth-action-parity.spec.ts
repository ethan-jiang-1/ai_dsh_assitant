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
import type { GrowthProposalKind, GrowthProposalStatus } from '../../packages/dsh-smart-assistant/src/core/index.ts'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api.ts'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n.ts'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel.tsx'

function makeJsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

const KINDS: readonly GrowthProposalKind[] = ['skill', 'knowledge', 'prune', 'rule']
const STATUSES: readonly GrowthProposalStatus[] = ['pending', 'applied', 'dismissed', 'reverted', 'superseded']

// Independent contract table — never derived from `allowedGrowthActions()` so drift turns red.
const EXPECTED_GROWTH_ACTIONS: Readonly<Record<GrowthProposalStatus, Readonly<Record<GrowthProposalKind, readonly string[]>>>> = {
  pending: {
    skill: ['confirm', 'dismiss'],
    knowledge: ['confirm', 'dismiss'],
    prune: ['confirm', 'dismiss'],
    rule: ['confirm', 'dismiss'],
  },
  applied: { skill: ['revert'], knowledge: [], prune: ['revert'], rule: ['revert'] },
  dismissed: { skill: [], knowledge: [], prune: [], rule: [] },
  reverted: { skill: [], knowledge: [], prune: [], rule: [] },
  superseded: { skill: [], knowledge: [], prune: [], rule: [] },
}

function makeProposal(
  id: string,
  status: GrowthProposalStatus,
  kind: GrowthProposalKind,
  allowedActions: readonly string[],
): Record<string, unknown> {
  return {
    allowedActions,
    id,
    kind,
    origin: 'user-explicit',
    status,
    createdAt: '2026-12-14T00:00:00.000Z',
    ...(status === 'pending' ? {} : { resolvedAt: new Date().toISOString() }),
    targetScope: 'shared',
    title: `fixture ${kind}`,
    summary: 'fixture',
    untrustedContext: false,
    ...(kind === 'skill' ? { skillSlug: `fixture-${id}`, skillDescription: 'd', skillBody: '# body\n' } : {}),
  }
}

function proposals(): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const status of STATUSES) {
    for (const kind of KINDS) {
      out.push(makeProposal(`gp-${status}-${kind}`, status, kind, EXPECTED_GROWTH_ACTIONS[status][kind]))
    }
  }
  return out
}

describe('memory panel renders only wire-served growth actions (BUG-667)', () => {
  it('matches the independent status × kind contract table', async () => {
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
          const expected = EXPECTED_GROWTH_ACTIONS[status][kind]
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

  it('obeys an arbitrary host-served allowedActions subset rather than re-deriving from status/kind', async () => {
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
          // `pending/skill` normally allows confirm+dismiss; serve dismiss-only to prove UI reads wire state.
          growthProposals: [makeProposal('gp-subset', 'pending', 'skill', ['dismiss'])],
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
      expect(view.queryByTestId('dsha-memhub-growth-approve-gp-subset')).toBeNull()
      expect(view.queryByTestId('dsha-memhub-growth-dismiss-gp-subset')).not.toBeNull()
      expect(view.queryByTestId('dsha-memhub-growth-revert-gp-subset')).toBeNull()
      view.unmount()
    } finally {
      unbind()
    }
  })
})
