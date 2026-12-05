/**
 * DSH-native per-seat scoped skill provider (`installScopedSkillProviders`):
 *
 * Uses `@deepseek-ai/dsh-skill`'s native `ScopedLayers` (`agent.ctx.skills.registerProvider`) so each
 * advisor seat sees ONLY the curated skills permitted by its `capabilities.skills.mode` & physical
 * tier ceiling plus its own private `advisors/<seatId>/skills/` directory — automatically powering
 * both model `<available_skills>` (`dsh-tool-skill`) and Web `/skill` autocomplete + preview
 * (`dsh-client-ui-skill`) with zero custom skill UI or parser reinvention.
 *
 * Follows the official pattern established by `vendor/dsh/packages/skill/skill-office/src/index.ts`.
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
} from 'cabinet-core'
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

const BUNDLED_SKILL_RANK = 600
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
  },
): readonly ScopedSkillEntry[] {
  if (!existsSync(rootDir)) return []
  const availableTools = effectiveToolSetForSeat(opts.seat)
  const out: ScopedSkillEntry[] = []
  for (const entry of readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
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
    if (meta === undefined) continue
    if (opts.allowNames !== undefined && !opts.allowNames.has(meta.name)) continue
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
  seat: SeatSpec,
): DshSkillProvider {
  const curatedDir = join(host.packageDir, 'presets', 'assistant', 'skills')
  const seatLocalDir = join(host.dataDir, 'advisors', seat.id, 'skills')
  const caps = resolveEffectiveCapabilities(seat)
  const allowNames = caps.skillMode === 'scoped'
    ? new Set<string>([...seat.skills, ...UNIVERSAL_BASELINE_SKILLS])
    : undefined

  return {
    name: `cabinet-seat-skills:${seat.id}`,
    list: () => {
      const localEntries = scanSkillDir(seatLocalDir, {
        provider: `cabinet-seat-skills:${seat.id}`,
        source: 'custom',
        rank: SEAT_LOCAL_SKILL_RANK,
        seat,
      })
      const bundledEntries = scanSkillDir(curatedDir, {
        provider: `cabinet-seat-skills:${seat.id}`,
        source: 'bundled',
        rank: BUNDLED_SKILL_RANK,
        seat,
        ...(allowNames !== undefined ? { allowNames } : {}),
      })
      return Promise.resolve([
        ...localEntries.map(e => e.candidate),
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
  const disposers = new Map<string, () => void>()

  const bindAgent = (agent: Agent): void => {
    const sid = String(agent.id)
    if (disposers.has(sid)) return
    const skillsService = (agent.ctx as unknown as {
      readonly get?: (name: string) => { readonly registerProvider?: (factory: () => DshSkillProvider) => () => void } | undefined
    })?.get?.('skills')
    if (typeof skillsService?.registerProvider !== 'function') return

    host.observeAgent(agent)
    const seat = host.resolveEffectiveSeat(agent)
    const provider = buildSeatSkillProvider(host, seat)
    const dispose = skillsService.registerProvider(() => provider)
    disposers.set(sid, dispose)
  }

  for (const agent of ctx.agents.list()) bindAgent(agent)
  ctx.on('agent/created', ({ agent }) => { bindAgent(agent) })
  ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    disposers.get(sid)?.()
    disposers.delete(sid)
  })
  ctx.effect(() => () => {
    for (const dispose of disposers.values()) dispose()
    disposers.clear()
  }, 'cabinet-host.scopedSkills')
}
