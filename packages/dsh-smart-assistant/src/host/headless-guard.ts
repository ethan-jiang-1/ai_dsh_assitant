/**
 * Fail-closed guard for a Headless profile that mounted `cabinet-host` without the shipped
 * `./headless.patch.yml` overlay.
 *
 * `headlessStartup` exists only in DSH's one-shot Headless surface. A correctly applied overlay
 * inserts `agent-preset-registry` with a cabinet default; without that layer, the headless root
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

/** Cordis service inserted by `./headless.patch.yml`. */
const AGENT_PRESETS_SERVICE = 'agentPresets'

interface AgentPresetRegistryShape {
  readonly defaultId?: unknown
}

/**
 * Return the shared three-part refusal when this context is a Headless run without the overlay.
 * @param ctx - Cordis context containing the optional Headless startup and preset services.
 * @returns A model-facing refusal, or `undefined` on Web and correctly composed Headless runs.
 */
export function headlessOverlayRefusal(ctx: Context): string | undefined {
  if (getOptionalCtxService(ctx, HEADLESS_STARTUP_SERVICE) === undefined) return undefined
  const presets = getOptionalCtxService(ctx, AGENT_PRESETS_SERVICE) as AgentPresetRegistryShape | undefined
  if (typeof presets?.defaultId === 'string' && isCabinetPreset(presets.defaultId)) return undefined
  return formatThreePartRefusal({
    reason: 'Headless profile is missing `./headless.patch.yml`: `agent-preset-registry` is absent or has no cabinet default, so the headless root plane has not received the cabinet persona/tool boundary.',
    impact: 'The one-shot root plane can still expose bash, web_*, workflow, and agent-team tools plus coding instructions; every tool call is denied until the overlay is applied.',
    howToFix: 'Merge `packages/dsh-smart-assistant/headless.patch.yml` (or the installed package copy) into the profile\'s `cordis.patch.yml`, then rerun with `--dump-config` to confirm the coding rows are disabled. Restart the headless run after fixing the profile.',
  })
}
