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

export const DEEP_THINKING_TURN_GUIDANCE =
  'The principal selected "深想" (Deep Thinking) for this turn: analyze core tensions, key dimensions, and provide a structured judgment/framework first, then ask at most 1 decisive clarifying question instead of bouncing back a generic questionnaire.'

export function formatTurnDelegateGuidance(input: {
  readonly targetDisplayName: string
  readonly targetId: string
  readonly directDispatchAllowed: boolean
}): string {
  if (input.directDispatchAllowed) {
    return `The principal requested collaborating with advisor "${input.targetDisplayName}" (id: ${input.targetId}) on this turn: dispatch specialist work via cabinet_ask(to="${input.targetId}") instead of guessing in your head.`
  }
  return `The principal requested collaborating with advisor "${input.targetDisplayName}" (id: ${input.targetId}) on this turn: prefer opening or continuing a dedicated Matter via cabinet_open_matter(initialSeat="${input.targetId}", ...) instead of dispatching heavy deliverables directly in the Lobby or guessing in your head.`
}

export function formatMatterHandoffPrompt(input: {
  readonly title: string
  readonly brief: string
  readonly contextFiles?: readonly string[]
  readonly initialSeat?: { readonly displayName: string; readonly id: string }
  readonly initialTaskTitle?: string
}): string {
  const filesBlock = input.contextFiles && input.contextFiles.length > 0
    ? `\n相关文件：\n${input.contextFiles.map(f => `- ${f}`).join('\n')}`
    : ''
  const delegateLine = input.initialSeat !== undefined
    ? `\n\n请立即调用 \`cabinet_ask\`（保持默认异步 \`wait: false\`，切勿设 \`wait: true\`）将「${(input.initialTaskTitle ?? '').trim() || input.title}」委派给 ${input.initialSeat.displayName}（seat id: \`${input.initialSeat.id}\`）在隔离后台执行；派单后只需简短确认已启动，专席完成后系统会自动唤醒本专事窗口并回传结果，届时再给出清晰汇总。不要反问主人，直接启动。`
    : '\n\n请围绕以上独立事项直接推进，需要公网调研或离线财务算账时调用 `cabinet_ask`（默认异步）派发对应专席。'
  return `【独立专事 · ${input.title}】\n\n事项简报：\n${input.brief}${filesBlock}${delegateLine}`
}
