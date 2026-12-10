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
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  effectiveToolSetForSeat,
  parseSkillFrontmatterMeta,
  resolveEffectiveCapabilities,
  type SeatSpec,
} from '../core/index.ts'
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
/** Baseline workspace skill always available to scoped seats for reliable file probing (BUG-101/104). */
const UNIVERSAL_BASELINE_SKILLS: ReadonlySet<string> = new Set(['workspace-discovery'])

interface ScopedSkillEntry {
  readonly filePath: string
  readonly dirPath: string
  readonly candidate: DshSkillCandidate
}

function stripFrontmatter(raw: string): string {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  return match !== null ? raw.slice(match[0].length).trim() : raw.trim()
}

function scanSkillDir(
  rootDir: string,
  opts: {
    readonly provider: string
    readonly source: 'bundled' | 'custom'
    readonly rank: number
    readonly seat: SeatSpec
    readonly allowNames?: ReadonlySet<string>
    readonly checkSeatAllowlist?: boolean
    readonly log?: SubsystemLogger
  },
): readonly ScopedSkillEntry[] {
  if (!existsSync(rootDir)) return []
  const availableTools = effectiveToolSetForSeat(opts.seat)
  const out: ScopedSkillEntry[] = []
  for (const entry of readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    let filePath: string | undefined
    let dirPath: string
    if (entry.isDirectory()) {
      const candidatePath = join(rootDir, entry.name, 'SKILL.md')
      if (existsSync(candidatePath)) {
        filePath = candidatePath
        dirPath = join(rootDir, entry.name)
      } else {
        continue
      }
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      filePath = join(rootDir, entry.name)
      dirPath = rootDir
    } else {
      continue
    }
    let raw: string
    try {
      raw = readFileSync(filePath, 'utf8')
    } catch {
      continue
    }
    const meta = parseSkillFrontmatterMeta(raw)
    if (meta === undefined) {
      opts.log?.warn(`skipped invalid SKILL.md (missing/non-kebab name or description): ${filePath}`)
      continue
    }
    if (opts.allowNames !== undefined && !opts.allowNames.has(meta.name)) continue
    if (opts.checkSeatAllowlist === true && meta.seats !== undefined && !meta.seats.includes(opts.seat.id)) continue
    if (meta.tiers !== undefined && !meta.tiers.includes(opts.seat.preset)) continue
    if (meta.requiresTools !== undefined && meta.requiresTools.some(t => !availableTools.has(t))) continue

    const normalizedFile = filePath.split(sep).join('/')
    const normalizedDir = dirPath.split(sep).join('/')
    out.push({
      filePath,
      dirPath,
      candidate: {
        name: meta.name,
        description: meta.description,
        ...(meta.whenToUse !== undefined ? { whenToUse: meta.whenToUse } : {}),
        path: normalizedFile,
        invocation: { modelInvocable: meta.modelInvocable, userInvocable: meta.userInvocable },
        provider: opts.provider,
        source: opts.source,
        rank: opts.rank,
        resourceBase: { kind: 'directory', path: normalizedDir },
        locator: filePath,
      },
    })
  }
  return out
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

      const localEntries = scanSkillDir(seatLocalDir, {
        provider: providerName,
        source: 'custom',
        rank: SEAT_LOCAL_SKILL_RANK,
        seat: liveSeat,
        log,
      })
      const sharedEntries = scanSkillDir(cabinetSharedDir, {
        provider: providerName,
        source: 'custom',
        rank: CABINET_SHARED_SKILL_RANK,
        seat: liveSeat,
        checkSeatAllowlist: true,
        log,
      })
      const bundledEntries = scanSkillDir(curatedDir, {
        provider: providerName,
        source: 'bundled',
        rank: BUNDLED_SKILL_RANK,
        seat: liveSeat,
        ...(allowNames !== undefined ? { allowNames } : {}),
        log,
      })
      return Promise.resolve([
        ...localEntries.map(e => e.candidate),
        ...sharedEntries.map(e => e.candidate),
        ...bundledEntries.map(e => e.candidate),
      ])
    },
    async get(candidate, options): Promise<DshSkillDefinition> {
      const { rank: _rank, locator, ...summary } = candidate
      const filePath = typeof locator === 'string' ? locator : candidate.path
      if (filePath === undefined) {
        throw new Error(`cabinet-seat-skills: missing skill locator for "${candidate.name}"`)
      }
      const raw = await readFile(filePath, { encoding: 'utf8', signal: options.signal })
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
