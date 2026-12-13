/**
 * Client-safe growth proposal lifecycle vocabulary.
 *
 * This module exists so the BROWSER can share the FSM with the host without importing
 * `growth/proposals.ts`, which owns Node-only file IO and would drag `node:fs`/`node:path` into the
 * client bundle (the build rejects that by design). It has no runtime imports at all.
 *
 * @module src/core/growth/lifecycle
 */
import type { GrowthAction, GrowthProposalKind, GrowthProposalRecord } from '../types.ts'

export type { GrowthAction }

/** Kinds whose `confirm` writes something; every other kind can only be dismissed. */
const CONFIRMABLE_GROWTH_KINDS: ReadonlySet<GrowthProposalKind> = new Set(['skill', 'knowledge', 'prune', 'rule'])

/** Kinds the server can undo after they went live (`knowledge` is already filed into the library). */
const REVERTABLE_GROWTH_KINDS: ReadonlySet<GrowthProposalKind> = new Set(['skill', 'prune', 'rule'])

/**
 * The ONE answer to "which lifecycle actions is this proposal eligible for?" (BUG-667).
 *
 * The server FSM and every client surface read this, so a status/kind the server would answer with
 * `409` can no longer be rendered as a button. Before this both sides re-derived it: the coordinator
 * had two hand-written status checks plus a kind fallthrough, and the memory panel hardcoded
 * `kind !== 'knowledge'` — the same drift that produced BUG-651/662.
 *
 * @param record - Any object carrying the persisted `status` and `kind`.
 * @returns Actions the server will accept, in render order. Empty for a terminal record.
 */
export function allowedGrowthActions(
  record: Pick<GrowthProposalRecord, 'status' | 'kind'>,
): readonly GrowthAction[] {
  if (record.status === 'pending') {
    return CONFIRMABLE_GROWTH_KINDS.has(record.kind) ? ['confirm', 'dismiss'] : ['dismiss']
  }
  if (record.status === 'applied') {
    return REVERTABLE_GROWTH_KINDS.has(record.kind) ? ['revert'] : []
  }
  return []
}
