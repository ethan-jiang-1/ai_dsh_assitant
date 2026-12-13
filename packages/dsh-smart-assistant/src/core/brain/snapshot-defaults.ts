/**
 * Pure runtime defaults for `snapshot.ts` (zero `node:*`, zero `@deepseek-ai/*`, strip-only safe).
 * Shared directly with `tools/build/gen-customization-atlas.ts` so the generated Customization Atlas
 * never hardcodes magic numbers or prompt copy out of sync with runtime assembly.
 *
 * @module src/core/brain/snapshot-defaults
 */
export const PEER_ROUTING_CUE_MAX_CHARS = 28

/**
 * Default Lobby Multi-Matter Triage guidance injected into `canDispatch` primary/topic frozen snapshots
 * unless overridden cleanly via `pack.yaml` `organization.lobbyTriageGuidance`.
 */
export const DEFAULT_LOBBY_MULTI_MATTER_TRIAGE_GUIDANCE =
  'Keep L0 chat, self-intro, reminders, and preference capture in the Lobby. When the principal hands off 2+ unrelated topics/tasks OR starts a substantive delegated matter, call `cabinet_open_matter` once per matter with a clean single-matter brief (draft + defaults) and the right `initialSeat`; reply with 1 crisp line per matter pointing to its Matter Card below (never dump long reports in the Lobby, never expose internal IDs `mtr-...`/`dsp-...`/`session-...`). When revising an already-open matter, continue it with `cabinet_open_matter` (`matterId` or its exact title) instead of a duplicate; if the candidates leave you unsure, ask once with `ask_user_question` first. Capture standing rules via `remember_preference` and guide the principal to that Matter card instead of calling `cabinet_ask` from the Lobby.'
