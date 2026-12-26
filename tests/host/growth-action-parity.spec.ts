/**
 * Rung 2 — BUG-667: `allowedGrowthActions` is the single lifecycle truth, and the server gate is that
 * function, not a second hand-written copy of it.
 *
 * The drift this pins: the coordinator had two status checks plus a kind fallthrough while the memory
 * panel hardcoded `kind !== 'knowledge'`. Adding or retiring a kind on one side rendered a button the
 * other side answered with `409` (BUG-651/662 are that bug twice over).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  allowedGrowthActions,
  toGrowthProposalViews,
  type GrowthProposalKind,
  type GrowthProposalRecord,
  type GrowthProposalStatus,
} from 'cabinet-core'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const KINDS: readonly GrowthProposalKind[] = ['skill', 'knowledge', 'prune', 'rule']
const STATUSES: readonly GrowthProposalStatus[] = ['pending', 'applied', 'dismissed', 'reverted', 'superseded']

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.dispose()
})

function record(id: string, status: GrowthProposalStatus, kind: GrowthProposalKind): GrowthProposalRecord {
  return {
    id,
    kind,
    origin: 'user-explicit',
    status,
    createdAt: '2026-12-14T00:00:00.000Z',
    ...(status === 'applied' || status === 'dismissed' || status === 'reverted'
      ? { resolvedAt: '2026-12-14T00:01:00.000Z' }
      : {}),
    targetScope: 'shared',
    title: `fixture ${kind}`,
    summary: 'fixture',
    untrustedContext: false,
    ...(kind === 'skill' ? { skillSlug: `fixture-${id}`, skillDescription: 'd', skillBody: '# body\n' } : {}),
  }
}

describe('the growth lifecycle matrix is one function (BUG-667)', () => {
  it('answers every status × kind pair and never offers an action on a terminal record', () => {
    const expectations: Record<GrowthProposalStatus, Record<GrowthProposalKind, readonly string[]>> = {
      pending: { skill: ['confirm', 'dismiss'], knowledge: ['confirm', 'dismiss'], prune: ['confirm', 'dismiss'], rule: ['confirm', 'dismiss'] },
      applied: { skill: ['revert'], knowledge: [], prune: ['revert'], rule: ['revert'] },
      dismissed: { skill: [], knowledge: [], prune: [], rule: [] },
      reverted: { skill: [], knowledge: [], prune: [], rule: [] },
      superseded: { skill: [], knowledge: [], prune: [], rule: [] },
    }
    for (const status of STATUSES) {
      for (const kind of KINDS) {
        expect(allowedGrowthActions({ status, kind }), `${status}/${kind}`).toEqual(expectations[status][kind])
      }
    }
    // Defensive shape: any kind that is not in the confirmable set is dismiss-only while pending, and
    // offers nothing once applied. (The union above is the shipped contract; this pins the fallthrough.)
    expect(allowedGrowthActions({ status: 'pending', kind: 'prune' })).toContain('dismiss')
  })

  it('serves each proposal with the action set the FSM allows (the browser may not import core)', () => {
    const records = STATUSES.flatMap(status => KINDS.map(kind => record(`${status}-${kind}`, status, kind)))
    const views = toGrowthProposalViews(records)
    expect(views.map(view => view.allowedActions)).toEqual(records.map(r => allowedGrowthActions(r)))
    // The record itself is preserved verbatim apart from the projection field.
    for (const [index, view] of views.entries()) {
      const { allowedActions: _ignored, ...rest } = view
      expect(rest).toEqual(records[index])
    }
  })

  it('the server gate rejects exactly the actions the matrix does not list', async () => {
    const harness = await createRealCabinetHarness({ baseGuards: false })
    harnesses.push(harness)
    const growth = harness.ctx.cabinetGrowth!
    const storeDir = join(harness.dataDir, 'shared')
    mkdirSync(storeDir, { recursive: true })

    const decisions = ['confirm', 'dismiss', 'revert'] as const
    for (const status of STATUSES) {
      for (const kind of KINDS) {
        for (const decision of decisions) {
          const target = record(`${status}-${kind}-${decision}`, status, kind)
          writeFileSync(join(storeDir, 'growth-proposals.json'), `${JSON.stringify([target], null, 2)}\n`, 'utf8')
          const res = await growth.resolveProposal(target.id, decision)
          const allowed = (allowedGrowthActions(target) as readonly string[]).includes(decision)
          if (!allowed) {
            expect(res.ok, `${status}/${kind} ${decision} must be refused`).toBe(false)
            if (!res.ok) {
              expect(res.statusCode).toBe(409)
              // Distinguish the FSM gate from a downstream apply failure.
              expect(res.error).toContain('cannot be')
            }
          } else if (!res.ok) {
            // Allowed but the fixture may lack real content: it must never fail at the GATE.
            expect(res.error, `${status}/${kind} ${decision} reached the wrong gate`).not.toContain('cannot be')
          }
        }
      }
    }
  })
})
