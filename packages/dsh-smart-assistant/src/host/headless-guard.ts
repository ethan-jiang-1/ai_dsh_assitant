/**
 * Fail-closed guard for a Headless profile that mounted `cabinet-host` without the shipped
 * `./headless.patch.yml` overlay.
 *
 * `headlessStartup` exists only in DSH's one-shot Headless surface. A correctly applied overlay
 * sets the `agent-preset-registry` default to a cabinet tier, replaces the system-prompt persona with
 * the cabinet persona, and disables the coding rows; without that layer, the headless root
 * plane keeps its coding persona and tools (bash, web, workflow, agent-team, …). The host plugin
 * still resolves a cabinet tier in that broken composition, so without this guard its normal
 * preset ceilings would not stop `bash`/`web_*` from running. Deny every tool call until the
 * operator applies the overlay; Web profiles never carry `headlessStartup` and are unaffected.
 *
 * @module dsh-smart-assistant/host/headless-guard
 */
import type { Context } from '@deepseek-ai/cordis'
import { formatThreePartRefusal, isCabinetPreset } from '../core/index.ts'
import { getOptionalCtxService } from './observability.ts'

/** Cordis service provided by DSH's Headless startup row. */
const HEADLESS_STARTUP_SERVICE = 'headlessStartup'

/** Cordis service whose default `./headless.patch.yml` supplies. */
const AGENT_PRESETS_SERVICE = 'agentPresets'

/** Marker phrase of the persona shipped by `./headless.patch.yml` (mirrored from that file). */
const HEADLESS_PERSONA_MARKER = "principal's long-lived personal advisor"

/** Coding rows `./headless.patch.yml` disables; any still-active row means the overlay is incomplete. */
export const HEADLESS_CODING_ROWS = [
  'tool-bash',
  'tool-pwsh',
  'tool-jobs',
  'tool-web',
  'plan-mode',
  'tool-subagent-fork',
  'tool-workflow',
  'tool-goal',
  'command-goal',
  'command-compact',
  'tool-agent-team',
] as const
const HEADLESS_CODING_ROW_SET: ReadonlySet<string> = new Set(HEADLESS_CODING_ROWS)

/**
 * Plugin package names of the same rows — a loader row id can be renamed freely (BUG-695).
 * `@deepseek-ai/dsh-tool-subagent` is intentionally omitted: the allowed `tool-subagent` (spawn)
 * and the disabled `tool-subagent-fork` share that package, so it is classified by config below.
 */
const HEADLESS_SYSTEM_PROMPT_PACKAGE = '@deepseek-ai/dsh-system-prompt'
const HEADLESS_CODING_PACKAGES: ReadonlySet<string> = new Set([
  '@deepseek-ai/dsh-tool-bash',
  '@deepseek-ai/dsh-tool-pwsh',
  '@deepseek-ai/dsh-tool-jobs',
  '@deepseek-ai/dsh-tool-web',
  '@deepseek-ai/dsh-plan-mode',
  '@deepseek-ai/dsh-tool-workflow',
  '@deepseek-ai/dsh-tool-goal',
  '@deepseek-ai/dsh-command-goal',
  '@deepseek-ai/dsh-command-compact',
  '@deepseek-ai/dsh-tool-agent-team',
])
const SHARED_SUBAGENT_PACKAGE = '@deepseek-ai/dsh-tool-subagent'

interface AgentPresetRegistryShape {
  readonly defaultId?: unknown
}

interface LoaderEntryOptionsShape {
  readonly id?: unknown
  readonly name?: unknown
  readonly disabled?: unknown
  readonly config?: unknown
}

interface LoaderShape {
  readonly entries?: () => Iterable<{ readonly options?: LoaderEntryOptionsShape }>
}

/** Shared package: the fork row is coding; any other explicit provider is an allowed instance. */
function isHeadlessCodingEntry(options: LoaderEntryOptionsShape): boolean {
  const rowId = typeof options.id === 'string' ? options.id : ''
  const packageName = typeof options.name === 'string' ? options.name : ''
  if (HEADLESS_CODING_ROW_SET.has(rowId)) return true
  if (packageName === SHARED_SUBAGENT_PACKAGE) {
    const config = options.config
    // Fail closed for an unrecognised shared-package row, including missing or malformed config.
    if (config === null || typeof config !== 'object') return true
    const candidate = config as { readonly provider?: unknown; readonly toolName?: unknown }
    if (typeof candidate.provider !== 'string' || candidate.provider === '') return true
    return candidate.provider === 'fork'
  }
  return HEADLESS_CODING_PACKAGES.has(packageName)
}

/**
 * Inspect the loaded root plane for overlay evidence the registry default alone cannot prove: DSH
 * 0.3.0 ships the `agent-preset-registry` row in the base bundle, so the cabinet-core default reaches
 * Headless even with the overlay missing. The shipped overlay is the only layer that supplies the
 * cabinet persona and disables the coding rows.
 * @param ctx - Headless host context; missing loader evidence fails closed.
 * @returns The missing overlay evidence, or undefined when no contradiction is visible.
 */
function headlessOverlayLoaderProblem(ctx: Context): string | undefined {
  const loader = getOptionalCtxService(ctx, 'loader') as LoaderShape | undefined
  // BUG-695: missing loader/system-prompt evidence must fail CLOSED, not silently skip the check.
  if (typeof loader?.entries !== 'function') return 'the composition loader is unavailable, so the overlay cannot be verified'
  let loadedEntries: Array<{ readonly options?: LoaderEntryOptionsShape }>
  try {
    loadedEntries = [...loader.entries()]
  } catch {
    return 'the composition loader could not be read, so the overlay cannot be verified'
  }
  let activeSystemPromptCount = 0
  let personaMatches = false
  const activeCodingRows: string[] = []
  for (const entry of loadedEntries) {
    const options = entry.options
    if (options === undefined) continue
    const rowId = typeof options.id === 'string' ? options.id : ''
    const packageName = typeof options.name === 'string' ? options.name : ''
    if ((rowId === 'system-prompt' || packageName === HEADLESS_SYSTEM_PROMPT_PACKAGE) && options.disabled !== true) {
      activeSystemPromptCount += 1
      const config = options.config
      if (config !== null && typeof config === 'object' && 'personaPrefix' in config) {
        const persona = (config as { readonly personaPrefix?: unknown }).personaPrefix
        personaMatches = typeof persona === 'string' && persona.includes(HEADLESS_PERSONA_MARKER)
      } else {
        personaMatches = false
      }
    }
    if (isHeadlessCodingEntry(options) && options.disabled !== true) {
      activeCodingRows.push(rowId !== '' ? rowId : packageName)
    }
  }
  if (activeSystemPromptCount === 0) return 'the active system-prompt row is missing, so the cabinet persona cannot be verified'
  if (activeSystemPromptCount > 1) return `multiple active system-prompt rows detected (${String(activeSystemPromptCount)}), so the cabinet persona cannot be verified uniquely`
  if (!personaMatches) return 'the cabinet persona is not applied to the root system prompt'
  if (activeCodingRows.length > 0) return `coding rows are still active: ${activeCodingRows.join(', ')}`
  return undefined
}

/**
 * Return the shared three-part refusal when this context is a Headless run without the overlay.
 * @param ctx - Cordis context containing the optional Headless startup and preset services.
 * @returns A model-facing refusal, or `undefined` on Web and correctly composed Headless runs.
 */
export function headlessOverlayRefusal(ctx: Context): string | undefined {
  if (getOptionalCtxService(ctx, HEADLESS_STARTUP_SERVICE) === undefined) return undefined
  const presets = getOptionalCtxService(ctx, AGENT_PRESETS_SERVICE) as AgentPresetRegistryShape | undefined
  const overlayLoaderProblem = headlessOverlayLoaderProblem(ctx)
  if (typeof presets?.defaultId === 'string' && isCabinetPreset(presets.defaultId)
    && overlayLoaderProblem === undefined) return undefined
  return formatThreePartRefusal({
    reason: `Headless profile is missing \`./headless.patch.yml\`: \`agent-preset-registry\` is absent or has no cabinet default${overlayLoaderProblem === undefined ? '' : `, ${overlayLoaderProblem}`}, so the headless root plane has not received the cabinet persona/tool boundary.`,
    impact: 'The one-shot root plane can still expose bash, web_*, workflow, and agent-team tools plus coding instructions; every tool call is denied until the overlay is applied.',
    howToFix: 'Merge `packages/dsh-smart-assistant/headless.patch.yml` (or the installed package copy) into the profile\'s `cordis.patch.yml`, then rerun with `--dump-config` to confirm the coding rows are disabled. Restart the headless run after fixing the profile.',
  })
}
