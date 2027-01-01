/**
 * Durable cabinet `MessageSourceMap` kind values (registered via `declare module '@deepseek-ai/dsh-llm/types'`).
 *
 * The vendor chat target renders a context row's producer label as the raw `source.kind`
 * (default branch of `ui-chat` `contextProducer`), so these values are chosen to be
 * human-readable Chinese in the principal's conversation flow instead of `cabinet-*`
 * protocol identifiers (BUG-105). Renaming them changes durable session-log identifiers:
 * every in-repo consumer must read these constants, never re-spell the literal.
 *
 * @module src/core/roster/sources
 */

/** Turn-visible budget / memory notice injections (`form: 'notice'`, never turn-initiating). */
export const MEMORY_NOTICE_SOURCE_KIND = '系统通知' as const
/** Coalesced dispatch settlement / approval notice wake delivered to the dispatching seat. */
export const DISPATCH_RESULT_SOURCE_KIND = '派单回传' as const
/** Single-hop cross-seat consultation envelope (`cabinet_ask`) delivered to the target seat. */
export const CONSULT_SOURCE_KIND = 'cabinet-consult' as const

/** Message sources that initiate a brand-new agent turn (budget resets, busy checks, wake traces). */
export const TURN_INITIATING_SOURCE_KINDS: readonly string[] = [
  'user',
  CONSULT_SOURCE_KIND,
  DISPATCH_RESULT_SOURCE_KIND,
  'schedule',
]
