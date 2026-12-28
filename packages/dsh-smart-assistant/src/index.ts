/**
 * V2 Universal Host Entry (`cabinet-host`).
 *
 * Activates in BOTH Web and Headless (`dev-task`) compositions. Mounts:
 * - `CabinetHostService` (`ctx.cabinetHost`)
 * - `installIfcHooks` (dual-mounted pure sync `checkHardGuardSync`, Lite-IFC transfer gate,
 *   5-condition `WriteApprover`, per-turn write budget, taint tracker)
 * - `installBrainHooks` (frozen per-session Hot Memory prompt section, active-only background consolidation)
 * - `installVerifyTools` (`read_document`, `verify_deliverable`, `cabinet_calc`, `session_recall`)
 *
 * Builds as a 100% self-contained JS + `.d.ts` bundle with `cabinet-core` inlined by Node `tsdown`,
 * exposing only the explicit DSH plugin entry and host services/hooks.
 *
 * @module dsh-smart-assistant
 */
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { installBrainHooks, type BrainHooksHandle } from './host/brain-hooks.ts'
import { installDiagnosticsCommand } from './host/diagnostics-command.ts'
import { DreamCoordinator } from './host/dream-coordinator.ts'
import { installGrowthCoordinator, type CabinetGrowthCoordinator } from './host/growth-coordinator.ts'
import { installIfcHooks } from './host/ifc-hooks.ts'
import { MemoryWriteFacade } from './host/memory-write-facade.ts'
import { CabinetHostService, type CabinetHostConfig } from './host/service.ts'
import { installScopedSkillProviders } from './host/skill-provider.ts'
import { installToolPolicyHooks } from './host/tool-policy-hooks.ts'
import { installVerifyTools } from './host/verify-tool.ts'

export {
  CabinetHostService,
  type CabinetHostConfig,
  type CabinetPackSource,
  type VerificationOutcomeEvent,
} from './host/service.ts'
export type { DreamCoordinator, DreamCoordinatorOptions, DreamRequestOutcome } from './host/dream-coordinator.ts'
export type {
  MemoryWriteFacade,
  ApplyMemoryWriteInput,
  ApplyMemoryWriteResult,
  ResolveAttentionResult,
  UndoMemoryApplyResult,
} from './host/memory-write-facade.ts'
export type { BrainHooksHandle } from './host/brain-hooks.ts'
export type { CabinetGrowthCoordinator } from './host/growth-coordinator.ts'
export type { ToolPolicyChannelKind, ToolPolicyPathSemantics } from './core/ifc/index.ts'
export type { DeliverableVerificationContext, DeliverableVerificationOutcome, DeliverableVerifier, SourceFingerprint } from './core/verify/index.ts'
export type { CabinetPresetId, CompanionToolPolicySource, Figure, FigureTotal, RecommendedIntegrationSpec, ResolvedToolPolicyEntry, ResolvedToolPolicyTaint, SeatSpec, ToolPolicyDecision, ToolPolicyRisk, ToolPolicyRuleInput, ToolPolicySnapshot, ToolPolicySourceKind, ToolPolicyTaintSpec } from './core/types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    cabinetBrain?: BrainHooksHandle
    cabinetGrowth?: CabinetGrowthCoordinator
    cabinetMemoryWrites?: MemoryWriteFacade
    cabinetDream?: DreamCoordinator
  }
}

export const name = 'cabinet-host'
export const inject = ['tools', 'agents', 'systemPrompt'] as const

export type Config = CabinetHostConfig

export const Config: Schema<Config> = Schema.object({
  dataDir: Schema.string().description('Cabinet data root directory (defaults to <dshHome>/cabinet).'),
  deskDir: Schema.string().description('Default clean desk workspace directory (defaults to <cabinetHome>/desk).'),
  activePack: Schema.string().description('Blueprint pack identifier under packs/ used on initial bootstrap (defaults to executive-cabinet).'),
  diagnosticsCommand: Schema.boolean().default(false).description('Expose /cabinet-diagnostics slash command (dev/debug only; hidden from end users by default).'),
})

export function apply(ctx: Context, config: Config = {}): void {
  const host = new CabinetHostService(ctx, config)
  const memoryWrites = new MemoryWriteFacade(host)
  ctx.provide('cabinetMemoryWrites', memoryWrites)
  installIfcHooks(ctx, host)
  installToolPolicyHooks(ctx, host)
  const brainHooks = installBrainHooks(ctx, host)
  ctx.provide('cabinetBrain', brainHooks)
  installVerifyTools(ctx, host)
  installScopedSkillProviders(ctx, host)
  const growth = installGrowthCoordinator(ctx, host)
  ctx.provide('cabinetGrowth', growth)
  const dream = new DreamCoordinator(ctx, host, memoryWrites)
  ctx.provide('cabinetDream', dream)
  if (config.diagnosticsCommand === true) {
    installDiagnosticsCommand(ctx, host)
  }
}
