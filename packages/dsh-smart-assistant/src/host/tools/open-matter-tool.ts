/**
 * Model-facing `cabinet_open_matter` tool registration bound to the primary coordinator seat.
 *
 * Extracted verbatim from `roster-bridge.ts` so tool schema/render prose stays untouched while
 * `CabinetRosterService` focuses on coordination and event routing.
 *
 * @module dsh-smart-assistant/host/tools/open-matter-tool
 */
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { MatterRecord } from '../../core/types.ts'
import type { OpenMatterGateDecision } from '../matter-coordinator.ts'
import type { CabinetHostService } from '../service.ts'

/** Dependencies injected into {@link createOpenMatterTool}. */
export interface OpenMatterToolDeps {
  readonly host: CabinetHostService
  readonly wouldGateOpenMatter: (input: {
    readonly title: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly originSessionId: string
  }) => OpenMatterGateDecision
  readonly openMatter: (input: {
    readonly title: string
    readonly brief: string
    readonly originSessionId: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly fromTool?: boolean
    readonly initialSeat?: string
    readonly initialTaskTitle?: string
    readonly contextFiles?: readonly string[]
    readonly signal?: AbortSignal
  }) => Promise<{ readonly matter: MatterRecord; readonly reused?: boolean }>
}

/**
 * Register `cabinet_open_matter` on `agent.ctx.tools` for an eligible primary lobby session.
 * @param deps - Narrow host and matter-coordinator callbacks.
 * @param agent - Target primary lobby agent.
 * @returns Disposer unregistering the tool.
 */
export function createOpenMatterTool(deps: OpenMatterToolDeps, agent: Agent): () => void {
  const { host } = deps
  const sid = String(agent.id)
  return agent.ctx.tools.register(defineTool({
    name: 'cabinet_open_matter',
    description: 'Open a clean, dedicated native Matter root session (一事一专会话) for one substantive or independent matter. Use whenever the principal gives 2+ unrelated matters in one turn or starts a multi-step/delegated matter so each matter has 100% isolated context, its own taint boundary, and independent specialist subagents. Before opening, compare with the existing Matters: call this tool before answering a shared-theme request that might belong to an existing Matter so its candidate list is in front of you; pass `matterId` to continue the same Matter when the principal revises or adds to an existing plan, and `asNew: true` only after confirming this is a genuinely new Matter. When the call returns `needs_choice`, compare the candidate list, then continue with `matterId`, confirm `asNew: true`, or ask the principal exactly once with `ask_user_question`. Pass ONLY facts for this single matter in `brief` (Clean Handoff — never mix unrelated matters). After calling this tool, keep your Lobby reply concise (1-2 lines per matter pointing to the clickable Matter Card).',
    parameters: {
      title: { type: 'string', required: true, description: 'Short human-readable Chinese or English title for the Matter session (e.g. "家庭 Party 方案", "收购决策框架", "技术团队培训"). When continuing an existing Matter whose plan changed, pass the revised title.' },
      brief: { type: 'string', required: true, description: 'Clean, self-contained brief containing ONLY the principal\'s goal and constraints for THIS single matter.' },
      matterId: { type: 'string', description: 'Existing Matter id to continue (revision, addition, or renamed plan). An archived Matter within the last 30 days is reopened automatically. Never expose this id to the principal.' },
      asNew: { type: 'boolean', description: 'Set true only after comparing against the candidate list and confirming this is a genuinely new Matter (never a revision of an existing one).' },
      initialSeat: { type: 'string', description: 'Optional specialist seat id from your canConsult list to immediately dispatch inside the new Matter session (ignored when continuing an existing matter).' },
      initialTaskTitle: { type: 'string', description: 'Optional short task title for the initial specialist dispatch.' },
      contextFiles: {
        type: 'array',
        description: 'Optional workspace-relative file paths relevant ONLY to this matter.',
        items: { type: 'string' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          needsChoice: { type: 'boolean' },
          candidates: {
            type: 'array',
            description: 'Comparable existing Matters (id/title/status/updatedAt) when needsChoice is true.',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                matterId: { type: 'string', required: true },
                title: { type: 'string', required: true },
                status: { type: 'string', required: true },
                updatedAt: { type: 'string', required: true },
                archived: { type: 'boolean' },
              },
            },
          },
          matterId: { type: 'string' },
          title: { type: 'string' },
          sessionId: { type: 'string' },
          status: { type: 'string' },
          initialSeat: { type: 'string' },
          reused: { type: 'boolean' },
          summary: { type: 'string' },
          error: { type: 'string' },
        },
      },
      render: (_args, value) => {
        if (value.needsChoice === true) {
          const candidates = value.candidates ?? []
          const lines = candidates
            .map(c => `- ${c.matterId} | ${c.title} | ${c.status}${c.archived === true ? ' (archived ≤30d — will reopen)' : ''} | ${c.updatedAt}`)
            .join('\n')
          return [{
            type: 'text',
            text: `[cabinet_open_matter needs_choice | candidates=${candidates.length}]\n(Before opening a new Matter, compare the principal's request with the existing Matters below. If one is clearly the SAME Matter's revision or follow-up, call \`cabinet_open_matter\` again with that \`matterId\` (add the revised \`title\` when the current plan changed). If this is clearly a DIFFERENT new Matter, call again with \`asNew: true\`. When 2+ candidates share a broad category or could both fit and the principal did not explicitly name which one (even if one overlaps a partial keyword), treat it as ambiguous rather than guessing. Whenever ambiguous or unsure, call native \`ask_user_question\` exactly once — recommended option first, wording like "改『<title>』现行方案 / 在原方案上补充 / 这是另一件新事" — then immediately call \`cabinet_open_matter\` with the chosen \`matterId\` or \`asNew: true\` without extra file-searching in the Lobby first. Never open a duplicate, and NEVER show these internal IDs to the principal.)\n${lines}`,
          }]
        }
        return [{
          type: 'text',
          text: value.ok
            ? value.reused === true
              ? `[cabinet_open_matter ok | reused=true | matterId=${value.matterId ?? ''} | sessionId=${value.sessionId ?? ''} | title=${value.title ?? ''}]\n(Forwarded the principal's follow-up directly into the existing Matter thread${_args.asNew === true ? ' because an existing Matter already uses this title — do not create a duplicate' : ''}. Write 1 quiet human line confirming the update was routed to this matter; if the title changed in the result, the Matter Card now shows the revised name. NEVER expose internal IDs.)`
              : `[cabinet_open_matter ok | matterId=${value.matterId ?? ''} | sessionId=${value.sessionId ?? ''} | title=${value.title ?? ''}${value.initialSeat ? ` | initialSeat=${value.initialSeat}` : ''}]\n(Dedicated Matter thread created & running in isolation. In your Lobby reply, write 1 concise line per matter and direct the principal to the clickable Matter Cards directly below your reply; state that full deliverables will stay inside each Matter thread and refresh the cards automatically—NEVER dump long reports back into the Lobby, and NEVER expose internal IDs like mtr-.../dsp-.../session-... to the principal; refer to matters by their human title only.)`
            : `[cabinet_open_matter error] ${value.error ?? 'failed'}`,
        }]
      },
    },
    timeoutMs: host.resolveToolTimeoutMs('cabinet_open_matter', 60_000),
    execute: async ({ title, brief, matterId, asNew, initialSeat, initialTaskTitle, contextFiles }, exec) => {
      try {
        if (exec.signal.aborted) {
          return { ok: false, error: 'cabinet_open_matter aborted.' }
        }
        const gate = deps.wouldGateOpenMatter({
          title,
          originSessionId: sid,
          ...(matterId !== undefined ? { matterId } : {}),
          ...(asNew !== undefined ? { asNew } : {}),
        })
        if (gate.needsChoice) {
          return {
            ok: true,
            needsChoice: true,
            candidates: [...gate.candidates],
          }
        }
        const { matter, reused } = await deps.openMatter({
          title,
          brief,
          originSessionId: sid,
          fromTool: true,
          ...(matterId !== undefined ? { matterId } : {}),
          ...(asNew !== undefined ? { asNew } : {}),
          ...(initialSeat !== undefined ? { initialSeat } : {}),
          ...(initialTaskTitle !== undefined ? { initialTaskTitle } : {}),
          ...(contextFiles !== undefined ? { contextFiles } : {}),
          signal: exec.signal,
        })
        return {
          ok: true,
          matterId: matter.matterId,
          title: matter.title,
          sessionId: matter.sessionId,
          status: matter.status,
          ...(reused === true ? { reused: true } : {}),
          ...(initialSeat !== undefined && initialSeat.trim() !== '' ? { initialSeat: initialSeat.trim() } : {}),
          ...(matter.summary !== undefined ? { summary: matter.summary } : {}),
        }
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    },
  }))
}
