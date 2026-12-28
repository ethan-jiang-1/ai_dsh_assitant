/**
 * DSH-native per-seat scoped skill provider (`installScopedSkillProviders`, BUG-442):
 *
 * Uses `@deepseek-ai/dsh-skill`'s native `ScopedLayers` (`agent.ctx.skills.registerProvider`) so each
 * advisor seat sees ONLY the skills permitted by its live `SeatSpec`, physical tier ceiling, and
 * `requires-tools` across three ordered roots:
 *   1. Seat-private `advisors/<seatId>/skills/` (`rank = 260`, `source = 'custom'`)
 *   2. Cabinet-shared `<dataDir>/skills/` (`rank = 300`, `source = 'custom'`, filtered by `tiers`,
 *      `requires-tools`, and optional `metadata.seats`)
 *   3. Shipped curated `presets/assistant/skills/` (`rank = 600`, `source = 'bundled'`, filtered by
 *      `capabilities.skills.mode` + `tiers` + `requires-tools`)
 *
 * Retains each agent's `control.invalidate()` handle and registers with `host.registerSkillInvalidator`
 * so newly created/patched skills or `cabinet.yaml` edits hot-reload on the very next `agent/pre-step`
 * via `dsh-tool-skill` without mutating the frozen system prompt prefix (preserving KV Prompt Cache).
 *
 * Invalid `SKILL_NAME` entries are skipped individually (with warning logs) so a single malformed
 * custom skill can never crash `validateCandidate` and drop an entire seat's skill catalog.
 *
 * @module dsh-smart-assistant/host/skill-provider
 */
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { extractFrontmatterBlock } from '../shared/markdown-scan.ts'
import { describeFailure, openFileParentBoundary } from '../core/safety/index.ts'
import { resolveEffectiveCapabilities, scanSkillDirectoryEntries, UNIVERSAL_BASELINE_SKILLS } from '../core/roster/index.ts'
import type { SkillRootKind } from '../core/roster/index.ts'
import type { SeatSpec } from '../core/types.ts'
import { cabinetLogger, getOptionalCtxService, type SubsystemLogger } from './observability.ts'
import type { CabinetHostService } from './service.ts'

/** Structural mirror of `@deepseek-ai/dsh-skill`'s `SkillCandidate` / `SkillDefinition` / `SkillProvider`. */
interface DshSkillSummary {
  readonly path?: string
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: { readonly modelInvocable: boolean; readonly userInvocable: boolean }
  readonly source: 'bundled' | 'custom'
  readonly provider: string
  readonly resourceBase?: { readonly kind: 'directory'; readonly path: string }
}

interface DshSkillCandidate extends DshSkillSummary {
  readonly rank: number
  readonly locator: unknown
}

interface DshSkillDefinition extends DshSkillSummary {
  readonly content: string
}

interface DshSkillProvider {
  readonly name: string
  list(options: { readonly cwd?: string | undefined; readonly signal?: AbortSignal | undefined }): Promise<readonly DshSkillCandidate[]>
  get(
    candidate: DshSkillCandidate,
    options: { readonly cwd?: string | undefined; readonly signal?: AbortSignal | undefined },
  ): Promise<DshSkillDefinition>
}

interface DshSkillProviderControl {
  readonly invalidate?: () => void
}

const BUNDLED_SKILL_RANK = 600
const CABINET_SHARED_SKILL_RANK = 300
const SEAT_LOCAL_SKILL_RANK = 260

function stripFrontmatter(raw: string): string {
  return (extractFrontmatterBlock(raw)?.body ?? raw).trim()
}

function scanSkillDir(
  rootDir: string,
  opts: {
    readonly provider: string
    readonly rootKind: SkillRootKind
    readonly source: 'bundled' | 'custom'
    readonly rank: number
    readonly seat: SeatSpec
    readonly allowNames?: ReadonlySet<string>
    readonly checkSeatAllowlist?: boolean
    readonly log?: SubsystemLogger
  },
): readonly DshSkillCandidate[] {
  const res = scanSkillDirectoryEntries(rootDir, {
    rootKind: opts.rootKind,
    source: opts.source,
    rank: opts.rank,
    seat: opts.seat,
    ...(opts.allowNames !== undefined ? { allowNames: opts.allowNames } : {}),
    ...(opts.checkSeatAllowlist === true ? { checkSeatAllowlist: true } : {}),
    onInvalidSkill: (filePath) => {
      opts.log?.warn(`skipped invalid SKILL.md (missing/non-kebab name or description): ${filePath}`)
    },
  })
  return res.active.map(({ filePath, normalizedFile, normalizedDir, meta, source, rank }) => ({
    name: meta.name,
    description: meta.description,
    ...(meta.whenToUse !== undefined ? { whenToUse: meta.whenToUse } : {}),
    path: normalizedFile,
    invocation: { modelInvocable: meta.modelInvocable, userInvocable: meta.userInvocable },
    provider: opts.provider,
    source,
    rank,
    resourceBase: { kind: 'directory', path: normalizedDir },
    locator: filePath,
  }))
}

function buildSeatSkillProvider(
  host: CabinetHostService,
  agent: Agent,
  initialSeat: SeatSpec,
  log: SubsystemLogger,
): DshSkillProvider {
  const curatedDir = join(host.packageDir, 'presets', 'assistant', 'skills')
  const providerName = `cabinet-seat-skills:${initialSeat.id}`

  return {
    name: providerName,
    list: () => {
      // Dynamically read latest seat config so live cabinet.yaml / skill mutations take effect immediately on invalidation.
      const liveSeat = host.resolveEffectiveSeat(agent)
      const seatLocalDir = join(host.dataDir, 'advisors', liveSeat.id, 'skills')
      const cabinetSharedDir = join(host.dataDir, 'skills')
      const caps = resolveEffectiveCapabilities(liveSeat)
      const allowNames = caps.skillMode === 'scoped'
        ? new Set<string>([...liveSeat.skills, ...UNIVERSAL_BASELINE_SKILLS])
        : undefined

      const localCandidates = scanSkillDir(seatLocalDir, {
        provider: providerName,
        rootKind: 'seat',
        source: 'custom',
        rank: SEAT_LOCAL_SKILL_RANK,
        seat: liveSeat,
        log,
      })
      const sharedCandidates = scanSkillDir(cabinetSharedDir, {
        provider: providerName,
        rootKind: 'shared',
        source: 'custom',
        rank: CABINET_SHARED_SKILL_RANK,
        seat: liveSeat,
        checkSeatAllowlist: true,
        log,
      })
      const bundledCandidates = scanSkillDir(curatedDir, {
        provider: providerName,
        rootKind: 'bundled',
        source: 'bundled',
        rank: BUNDLED_SKILL_RANK,
        seat: liveSeat,
        ...(allowNames !== undefined ? { allowNames } : {}),
        log,
      })
      return Promise.resolve([
        ...localCandidates,
        ...sharedCandidates,
        ...bundledCandidates,
      ])
    },
    async get(candidate, options): Promise<DshSkillDefinition> {
      const { rank: _rank, locator, ...summary } = candidate
      const filePath = typeof locator === 'string' ? locator : candidate.path
      if (filePath === undefined) {
        throw new Error(`cabinet-seat-skills: missing skill locator for "${candidate.name}"`)
      }
      // BUG-701: re-check at read time that the locator is a regular file, not a symlink swapped in.
      const opened = openFileParentBoundary(filePath, 'skill file')
      if (opened.kind !== 'ok') {
        throw new Error(`cabinet-seat-skills: refused symbolic-link or non-regular skill file for "${candidate.name}"`)
      }
      const st = opened.value.boundary.statEntry(opened.value.rel)
      if (st.kind !== 'ok' || st.value.kind !== 'file') {
        throw new Error(`cabinet-seat-skills: refused symbolic-link or non-regular skill file for "${candidate.name}"`)
      }
      const rawRead = await opened.value.boundary.readTextAsync(
        opened.value.rel,
        options.signal !== undefined ? { signal: options.signal } : undefined,
      )
      if (rawRead.kind !== 'ok') {
        throw new Error(`cabinet-seat-skills: cannot read skill file for "${candidate.name}": ${describeFailure(rawRead) ?? rawRead.kind}`)
      }
      const raw = rawRead.value
      return {
        ...summary,
        content: stripFrontmatter(raw),
      }
    },
  }
}

export function installScopedSkillProviders(ctx: Context, host: CabinetHostService): void {
  const log = cabinetLogger(ctx, 'skills')
  const entries = new Map<string, { readonly dispose: () => void; readonly invalidate: () => void; readonly getSeatId: () => string }>()

  const unregisterHostHook = host.registerSkillInvalidator((targetSeatId) => {
    for (const entry of entries.values()) {
      if (targetSeatId === undefined || entry.getSeatId() === targetSeatId) {
        entry.invalidate()
      }
    }
  })

  const bindAgent = (agent: Agent): void => {
    const sid = String(agent.id)
    if (entries.has(sid)) return
    const skillsService = getOptionalCtxService(agent.ctx, 'skills') as {
      readonly registerProvider?: (factory: (control?: DshSkillProviderControl) => DshSkillProvider) => () => void
    } | undefined
    if (typeof skillsService?.registerProvider !== 'function') return

    host.observeAgent(agent)
    const initialSeat = host.resolveEffectiveSeat(agent)
    let capturedInvalidate: (() => void) | undefined
    const dispose = skillsService.registerProvider((control) => {
      const invalidateFn = control?.invalidate
      if (typeof invalidateFn === 'function') {
        capturedInvalidate = () => { invalidateFn() }
      }
      return buildSeatSkillProvider(host, agent, initialSeat, log)
    })
    entries.set(sid, {
      dispose,
      invalidate: () => { capturedInvalidate?.() },
      getSeatId: () => host.resolveEffectiveSeat(agent).id,
    })
  }

  for (const agent of ctx.agents.list()) bindAgent(agent)
  ctx.on('agent/created', ({ agent }) => { bindAgent(agent) })
  ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    entries.get(sid)?.dispose()
    entries.delete(sid)
  })
  ctx.effect(() => () => {
    unregisterHostHook()
    for (const entry of entries.values()) entry.dispose()
    entries.clear()
  }, 'cabinet-host.scopedSkills')
}
