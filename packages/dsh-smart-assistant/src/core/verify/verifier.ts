/**
 * Dogfooded DeliverableVerifier extension contract shared by built-in checks and companion bundles.
 *
 * Pure types module (zero `node:*`, zero `@deepseek-ai/*`) so extension hooks stay consumable from
 * strict `NodeNext` `.d.ts` builds without external dependencies.
 *
 * @module src/core/verify/verifier
 */
import type { SeatSpec } from '../roster/types.ts'
import type { HardGuardContext } from '../ifc/index.ts'
import type { Figure, FigureTotal } from '../types.ts'
import type { SourceFingerprint } from './freshness.ts'

/** Input context passed to every matching {@link DeliverableVerifier} during `verify_deliverable`. */
export interface DeliverableVerificationContext {
  /** Canonical path to the deliverable Markdown file (or bundle `README.md`). */
  readonly targetFile: string
  /** Resolved workspace root used for citation and source resolution. */
  readonly baseWorkspace: string
  /** UTF-8 contents of `targetFile`. */
  readonly markdown: string
  /** Effective seat specification executing `verify_deliverable`. */
  readonly seat: SeatSpec
  /** Active clean desk workspace root (`<deskDir>`). */
  readonly deskDir: string
  /** Whether the caller requested strict 5-section decision memo validation. */
  readonly checkMemoStructure: boolean
  /** Declared figures passed to `verify_deliverable`. */
  readonly figures: readonly Figure[]
  /** Declared totals passed to `verify_deliverable`. */
  readonly totals: readonly FigureTotal[]
  /** Optional source freshness fingerprints supplied by the caller. */
  readonly sourceFingerprints: readonly SourceFingerprint[]
  /**
   * Frozen host hard-guard context for this call. The built-in verifier reuses it for citation
   * security checks instead of rebuilding a partial context; extension verifiers may read it too.
   */
  readonly hardGuard?: HardGuardContext
  /** Optional caller abort signal propagated from `verify_deliverable` `exec.signal` (S2). */
  readonly signal?: AbortSignal
}

/** Deterministic outcome returned by a registered {@link DeliverableVerifier}. */
export interface DeliverableVerificationOutcome {
  /** Blocking verification errors; non-empty issues fail `verify_deliverable`. */
  readonly issues: readonly string[]
  /** Non-blocking advisory warnings surfaced alongside the verification result. */
  readonly warnings?: readonly string[]
  /** Optional short summary note appended to the returned tool summary string. */
  readonly summaryNote?: string
  /**
   * Optional arithmetic evidence (BUG-682): number of declared values and how many the verifier
   * actually recomputed from expressions. A host receipt is only signed when they are equal.
   */
  readonly arithmetic?: { readonly declared: number; readonly recomputed: number }
}

/** Pluggable deliverable verifier registered via `ctx.cabinetHost.registerDeliverableVerifier()`. */
export interface DeliverableVerifier {
  /** Unique verifier identifier (e.g. `'cabinet:builtin-deliverable'` or `'companion:legal-clause'`). */
  readonly id: string
  /** Human-readable verifier description shown in diagnostics. */
  readonly description?: string
  /** Deterministic execution order (smaller runs first; built-in checks run at priority `0`). */
  readonly priority?: number
  /** Optional predicate selecting whether this verifier applies to the current deliverable context. */
  readonly match?: (context: DeliverableVerificationContext) => boolean
  /** Execute verification logic against `context` and return blocking issues and non-blocking warnings. */
  readonly verify: (
    context: DeliverableVerificationContext,
  ) => DeliverableVerificationOutcome | Promise<DeliverableVerificationOutcome>
}
