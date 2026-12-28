/**
 * Two-layer declarative capability model (P2):
 * - Layer 1 (Ceiling): fixed 3-tier physical presets (`cabinet-general` / `cabinet-external` / `cabinet-sealed`),
 *   enforcing Gate 4 lethal-trifecta separation. No seat declaration may escalate past its tier ceiling.
 * - Layer 2 (Profile): fine-grained per-seat scoping (`tools.fsMode`, `tools.calc`, `tools.sessionRecall`,
 *   `tools.disableNativeTools`, `skills.mode`, `modelProfile`) mapped 1:1 onto native DSH scoped APIs
 *   (`agent.ctx.tools.restrict`, `agent.ctx.skills.registerProvider`, `agent/request`, `agentOptions`).
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/roster/capabilities
 */
import { join, resolve, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { extractFrontmatterBlock } from '../../shared/markdown-scan.ts'
import { SafeBoundaryFs, openRealDirectoryBoundary, type BoundaryDirEntry } from '../safety/fs.ts'
import { asRelativePath, type RelativePath } from '../safety/paths.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import {
  BASE_EFFECTIVE_TOOLS_ALL_TIERS,
  HOST_OWN_TOOLS,
  RESTRICTABLE_NATIVE_TOOLS_BY_TIER,
  TIER_EXTRA_NATIVE_TOOLS,
} from '../ifc/tool-catalog.ts'
import {
  CABINET_PRESET_IDS,
  type CabinetPresetId,
  type SeatCapabilitiesSpec,
  type SeatModelProfileSpec,
  type SeatReasoningEffort,
  type SeatSkillsCapabilitySpec,
  type SeatSpec,
  type SeatToolsCapabilitySpec,
} from './types.ts'

export const SEAT_REASONING_EFFORTS: readonly SeatReasoningEffort[] = [
  'off',
  'low',
  'medium',
  'high',
  'max',
  'inherit',
]

const REASONING_EFFORT_FALLBACK_ORDER: Readonly<
  Record<Exclude<SeatReasoningEffort, 'inherit' | 'off'>, readonly string[]>
> = {
  low: ['low', 'minimal', 'medium', 'high', 'max'],
  medium: ['medium', 'low', 'high', 'minimal', 'max'],
  high: ['high', 'max', 'medium', 'low', 'minimal'],
  max: ['max', 'high', 'medium', 'low', 'minimal'],
}

/**
 * Resolve a desired seat/turn reasoning effort against the exact effort IDs declared by a model.
 *
 * - Returns `desired` unchanged when `supportedEfforts` is `undefined` (model catalog unavailable).
 * - Returns `undefined` for non-reasoning models (`[]` or `['off']` when thinking is requested),
 *   or when `'off'` is requested on a model that does not declare `'off'`, because upstream
 *   `LlmRuntime` throws `UNSUPPORTED_REASONING_EFFORT` if any unsupported effort is sent.
 * - Falls back deterministically to the nearest declared thinking tier when an exact match is absent
 *   (e.g. `'medium'` on DeepSeek `['off', 'low', 'high', 'max']` resolves to `'low'`).
 *
 * @param desired - Target reasoning effort requested by a seat profile or turn intent.
 * @param supportedEfforts - Effort IDs declared by `resolvedModelInfo.reasoning.efforts`, or `undefined` if catalog lookup is unavailable.
 * @returns Supported effort ID to send, or `undefined` when no effort override should be passed.
 */
export function resolveSupportedReasoningEffort(
  desired: Exclude<SeatReasoningEffort, 'inherit'>,
  supportedEfforts: readonly string[] | undefined,
): string | undefined {
  if (supportedEfforts === undefined) return desired
  // Preserve exact wire IDs (no `.trim()`): upstream `LlmRuntime` compares `effort.id === effective` strictly.
  const unique = [...new Set(supportedEfforts.filter(id => id.length > 0))]
  if (unique.length === 0) return undefined
  if (unique.includes(desired)) return desired
  if (desired === 'off') return undefined
  const thinking = unique.filter(id => id !== 'off')
  if (thinking.length === 0) return undefined
  for (const candidate of REASONING_EFFORT_FALLBACK_ORDER[desired]) {
    if (thinking.includes(candidate)) return candidate
  }
  return desired === 'low'
    ? thinking[0]
    : desired === 'medium'
      ? thinking[Math.floor((thinking.length - 1) / 2)]
      : thinking[thinking.length - 1]
}

const CAPABILITY_KEYS = new Set(['tools', 'skills', 'modelProfile'])
const TOOLS_CAP_KEYS = new Set(['fsMode', 'calc', 'sessionRecall', 'disableNativeTools'])
const SKILLS_CAP_KEYS = new Set(['mode'])
const MODEL_CAP_KEYS = new Set(['reasoningEffort', 'modelHint', 'maxTokens'])
const TOOL_NAME_RE = /^[a-z][a-z0-9_-]{0,63}$/u

/** Return the set of inherited native DSH tool names restrictable via `disableNativeTools` on `preset`. */
export function restrictableNativeToolsForPreset(preset: CabinetPresetId): ReadonlySet<string> {
  return RESTRICTABLE_NATIVE_TOOLS_BY_TIER[preset]
}

/** Resolved, ceiling-enforced capability profile consumed by host bindings & guardrails. */
export interface EffectiveSeatCapabilities {
  readonly tier: CabinetPresetId
  readonly fsMode: 'read-only' | 'read-write'
  readonly calc: boolean
  readonly sessionRecall: boolean
  readonly denyNativeTools: readonly string[]
  readonly skillMode: 'scoped' | 'all'
  readonly reasoningEffort: SeatReasoningEffort
  readonly modelHint?: string
  readonly maxTokens?: number
}

/** Classification of one {@link EffectiveSeatCapabilities} field under the session-rotation gate. */
export type EffectiveCapabilityRotationPolicyEntry =
  | { readonly rotationBound: true; readonly canonical: (eff: EffectiveSeatCapabilities) => unknown }
  | { readonly rotationBound: false; readonly reason: string }

/**
 * Compile-time exhaustive rotation-binding policy for every field of {@link EffectiveSeatCapabilities}.
 * Adding a new field to {@link EffectiveSeatCapabilities} fails typecheck until explicitly classified
 * as rotation-bound or dynamically hot-reloaded.
 */
export const EFFECTIVE_CAPABILITY_ROTATION_POLICY: {
  readonly [K in keyof EffectiveSeatCapabilities]: EffectiveCapabilityRotationPolicyEntry
} = {
  tier: { rotationBound: true, canonical: eff => eff.tier },
  fsMode: { rotationBound: true, canonical: eff => eff.fsMode },
  calc: { rotationBound: true, canonical: eff => eff.calc },
  sessionRecall: { rotationBound: true, canonical: eff => eff.sessionRecall },
  denyNativeTools: { rotationBound: true, canonical: eff => [...eff.denyNativeTools].sort() },
  skillMode: {
    rotationBound: false,
    reason: 'skill-provider dynamically re-reads caps.skillMode on invalidation',
  },
  reasoningEffort: { rotationBound: true, canonical: eff => eff.reasoningEffort },
  modelHint: { rotationBound: true, canonical: eff => eff.modelHint },
  maxTokens: { rotationBound: true, canonical: eff => eff.maxTokens },
}

/**
 * Compute a canonical JSON signature covering every rotation-bound field of
 * {@link EffectiveSeatCapabilities}, driven strictly by {@link EFFECTIVE_CAPABILITY_ROTATION_POLICY}.
 *
 * @param eff - Resolved effective capability profile.
 * @returns Stable serialized signature used to detect live-session capability changes.
 */
export function effectiveCapabilityRotationSignature(eff: EffectiveSeatCapabilities): string {
  const out: Record<string, unknown> = {}
  const entries = (Object.entries(EFFECTIVE_CAPABILITY_ROTATION_POLICY) as [
    keyof EffectiveSeatCapabilities,
    EffectiveCapabilityRotationPolicyEntry,
  ][]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  for (const [key, entry] of entries) {
    if (entry.rotationBound) {
      out[key] = entry.canonical(eff)
    }
  }
  return JSON.stringify(out)
}

/** Upstream DSH `SKILL_NAME` contract (`vendor/dsh/packages/skill/skill/src/index.ts`): strict ASCII kebab-case. */
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Parsed skill frontmatter metadata (compatible with agentskills.io + DSH `skill-filesystem`). */
export interface SkillFrontmatterMeta {
  readonly name: string
  /** Optional human-readable display title (e.g. Chinese title stored under `metadata.title`). */
  readonly title?: string
  readonly description: string
  readonly whenToUse?: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
  readonly tiers?: readonly CabinetPresetId[]
  readonly requiresTools?: readonly string[]
  /** Optional explicit seat allowlist (`metadata.seats`) for shared custom skills under `<cabinetHome>/skills/`. */
  readonly seats?: readonly string[]
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function unknownKeys(rec: Record<string, unknown>, allowed: ReadonlySet<string>): string[] {
  return Object.keys(rec).filter(k => !allowed.has(k))
}

/** Strict whitelist + physical security ceiling validator for `seat.capabilities`. */
export function validateSeatCapabilities(
  raw: unknown,
  preset: CabinetPresetId,
  label: string,
): ReadResult<SeatCapabilitiesSpec | undefined> {
  if (raw === undefined) return ok(undefined)
  if (!isPlainRecord(raw)) return corrupt(`${label}.capabilities must be a mapping`)
  const extra = unknownKeys(raw, CAPABILITY_KEYS)
  if (extra.length > 0) return corrupt(`${label}.capabilities has unknown key(s): ${extra.join(', ')}`)

  let tools: SeatToolsCapabilitySpec | undefined
  if (raw.tools !== undefined) {
    if (!isPlainRecord(raw.tools)) return corrupt(`${label}.capabilities.tools must be a mapping`)
    const extraTools = unknownKeys(raw.tools, TOOLS_CAP_KEYS)
    if (extraTools.length > 0) return corrupt(`${label}.capabilities.tools has unknown key(s): ${extraTools.join(', ')}`)

    let fsMode: 'read-only' | 'read-write' | undefined
    if (raw.tools.fsMode !== undefined) {
      if (raw.tools.fsMode !== 'read-only' && raw.tools.fsMode !== 'read-write') {
        return corrupt(`${label}.capabilities.tools.fsMode must be "read-only" or "read-write"`)
      }
      fsMode = raw.tools.fsMode
    }

    let calc: boolean | undefined
    if (raw.tools.calc !== undefined) {
      if (typeof raw.tools.calc !== 'boolean') {
        return corrupt(`${label}.capabilities.tools.calc must be a boolean`)
      }
      if (raw.tools.calc && preset === 'cabinet-external') {
        return corrupt(`${label}: cabinet-external seats cannot enable offline cabinet_calc (violates external isolation tier)`)
      }
      calc = raw.tools.calc
    }

    let sessionRecall: boolean | undefined
    if (raw.tools.sessionRecall !== undefined) {
      if (typeof raw.tools.sessionRecall !== 'boolean') {
        return corrupt(`${label}.capabilities.tools.sessionRecall must be a boolean`)
      }
      if (raw.tools.sessionRecall && preset !== 'cabinet-general') {
        return corrupt(`${label}: only cabinet-general seats may enable session_recall (ceiling violation on ${preset})`)
      }
      sessionRecall = raw.tools.sessionRecall
    }

    let disableNativeTools: string[] | undefined
    if (raw.tools.disableNativeTools !== undefined) {
      if (!Array.isArray(raw.tools.disableNativeTools)) {
        return corrupt(`${label}.capabilities.tools.disableNativeTools must be an array of tool names`)
      }
      disableNativeTools = []
      for (const item of raw.tools.disableNativeTools) {
        if (typeof item !== 'string' || !TOOL_NAME_RE.test(item.trim())) {
          return corrupt(`${label}.capabilities.tools.disableNativeTools contains invalid tool name "${String(item)}"`)
        }
        const clean = item.trim()
        if (clean === 'run_code') {
          return corrupt(`${label}.capabilities.tools.disableNativeTools cannot deny reserved tool "run_code"`)
        }
        // BUG-822: host-owned tools (cabinet_ask, session_recall, …) are controlled by their
        // dedicated switches and cannot be pruned via DSH tools.restrict(). Reject them at the
        // load seam just like the host seat API does, instead of accepting a deny that the
        // host will keep mounted while the preview says it is gone.
        if (HOST_OWN_TOOLS.has(clean)) {
          return corrupt(`${label}.capabilities.tools.disableNativeTools cannot deny host-owned tool "${clean}"; use its dedicated capability switch instead`)
        }
        if (!disableNativeTools.includes(clean)) disableNativeTools.push(clean)
      }
    }

    tools = {
      ...(fsMode !== undefined ? { fsMode } : {}),
      ...(calc !== undefined ? { calc } : {}),
      ...(sessionRecall !== undefined ? { sessionRecall } : {}),
      ...(disableNativeTools !== undefined && disableNativeTools.length > 0 ? { disableNativeTools } : {}),
    }
  }

  let skills: SeatSkillsCapabilitySpec | undefined
  if (raw.skills !== undefined) {
    if (!isPlainRecord(raw.skills)) return corrupt(`${label}.capabilities.skills must be a mapping`)
    const extraSkills = unknownKeys(raw.skills, SKILLS_CAP_KEYS)
    if (extraSkills.length > 0) return corrupt(`${label}.capabilities.skills has unknown key(s): ${extraSkills.join(', ')}`)
    if (raw.skills.mode !== undefined && raw.skills.mode !== 'scoped' && raw.skills.mode !== 'all') {
      return corrupt(`${label}.capabilities.skills.mode must be "scoped" or "all"`)
    }
    if (raw.skills.mode !== undefined) {
      skills = { mode: raw.skills.mode }
    }
  }

  let modelProfile: SeatModelProfileSpec | undefined
  if (raw.modelProfile !== undefined) {
    if (!isPlainRecord(raw.modelProfile)) return corrupt(`${label}.capabilities.modelProfile must be a mapping`)
    const extraModel = unknownKeys(raw.modelProfile, MODEL_CAP_KEYS)
    if (extraModel.length > 0) return corrupt(`${label}.capabilities.modelProfile has unknown key(s): ${extraModel.join(', ')}`)

    let reasoningEffort: SeatReasoningEffort | undefined
    if (raw.modelProfile.reasoningEffort !== undefined) {
      if (typeof raw.modelProfile.reasoningEffort !== 'string' || !SEAT_REASONING_EFFORTS.includes(raw.modelProfile.reasoningEffort as SeatReasoningEffort)) {
        return corrupt(`${label}.capabilities.modelProfile.reasoningEffort must be one of ${SEAT_REASONING_EFFORTS.join(', ')}`)
      }
      reasoningEffort = raw.modelProfile.reasoningEffort as SeatReasoningEffort
    }

    let modelHint: string | undefined
    if (raw.modelProfile.modelHint !== undefined) {
      if (typeof raw.modelProfile.modelHint !== 'string' || raw.modelProfile.modelHint.trim() === '') {
        return corrupt(`${label}.capabilities.modelProfile.modelHint must be a non-empty string`)
      }
      modelHint = raw.modelProfile.modelHint.trim()
    }

    let maxTokens: number | undefined
    if (raw.modelProfile.maxTokens !== undefined) {
      if (typeof raw.modelProfile.maxTokens !== 'number' || !Number.isInteger(raw.modelProfile.maxTokens) || raw.modelProfile.maxTokens < 64 || raw.modelProfile.maxTokens > 262_144) {
        return corrupt(`${label}.capabilities.modelProfile.maxTokens must be an integer between 64 and 262144`)
      }
      maxTokens = raw.modelProfile.maxTokens
    }

    modelProfile = {
      ...(reasoningEffort !== undefined ? { reasoningEffort } : {}),
      ...(modelHint !== undefined ? { modelHint } : {}),
      ...(maxTokens !== undefined ? { maxTokens } : {}),
    }
  }

  return ok({
    ...(tools !== undefined && Object.keys(tools).length > 0 ? { tools } : {}),
    ...(skills !== undefined ? { skills } : {}),
    ...(modelProfile !== undefined && Object.keys(modelProfile).length > 0 ? { modelProfile } : {}),
  })
}

/** Resolve the effective capability surface for a seat while hard-clamping to its physical tier ceiling. */
export function resolveEffectiveCapabilities(seat: SeatSpec): EffectiveSeatCapabilities {
  const tools = seat.capabilities?.tools
  const fsMode: 'read-only' | 'read-write' = tools?.fsMode ?? 'read-write'
  const calc = seat.preset === 'cabinet-external'
    ? false
    : (tools?.calc ?? (seat.preset === 'cabinet-sealed'))
  const sessionRecall = seat.preset === 'cabinet-general'
    ? (tools?.sessionRecall ?? true)
    : false
  const denySet = new Set<string>(tools?.disableNativeTools ?? [])
  if (fsMode === 'read-only') {
    denySet.add('write')
    denySet.add('edit')
  }
  const skillMode: 'scoped' | 'all' = seat.capabilities?.skills?.mode ?? 'all'
  const mp = seat.capabilities?.modelProfile
  const reasoningEffort: SeatReasoningEffort = mp?.reasoningEffort ?? (seat.primary === true ? 'low' : 'inherit')

  return {
    tier: seat.preset,
    fsMode,
    calc,
    sessionRecall,
    denyNativeTools: [...denySet],
    skillMode,
    reasoningEffort,
    ...(mp?.modelHint !== undefined ? { modelHint: mp.modelHint } : {}),
    ...(mp?.maxTokens !== undefined ? { maxTokens: mp.maxTokens } : {}),
  }
}

/** Compute the effective tool name set available to a seat (for static skill prerequisite validation). */
export function effectiveToolSetForSeat(seat: SeatSpec): ReadonlySet<string> {
  const caps = resolveEffectiveCapabilities(seat)
  const tools = new Set<string>([
    ...BASE_EFFECTIVE_TOOLS_ALL_TIERS,
    ...TIER_EXTRA_NATIVE_TOOLS[seat.preset],
  ])
  if (caps.calc) tools.add('cabinet_calc')
  if (caps.sessionRecall) tools.add('session_recall')
  if (seat.canDispatch && seat.preset === 'cabinet-general') tools.add('cabinet_ask')
  if (seat.primary === true && seat.preset === 'cabinet-general') {
    tools.add('remember_preference')
    tools.add('revise_memory')
    tools.add('cabinet_open_matter')
  }
  for (const denied of caps.denyNativeTools) {
    tools.delete(denied)
  }
  return tools
}

function parseBoolFlag(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase()
    if (lower === 'true' || lower === 'yes' || lower === 'on' || lower === '1') return true
    if (lower === 'false' || lower === 'no' || lower === 'off' || lower === '0') return false
  }
  return fallback
}

function parseStringList(raw: unknown): readonly string[] | undefined {
  if (Array.isArray(raw)) {
    const items = raw.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map(v => v.trim())
    return items.length > 0 ? items : undefined
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const items = raw.split(/[\s,]+/u).map(v => v.trim()).filter(Boolean)
    return items.length > 0 ? items : undefined
  }
  return undefined
}

/** Parse YAML frontmatter + optional `metadata.tiers` / `metadata.requires-tools` from a `SKILL.md` file. */
export function parseSkillFrontmatterMeta(raw: string): SkillFrontmatterMeta | undefined {
  const fm = extractFrontmatterBlock(raw)
  if (fm === undefined) return undefined
  let parsed: unknown
  try {
    parsed = parseYaml(fm.yaml)
  } catch {
    return undefined
  }
  if (!isPlainRecord(parsed)) return undefined
  const name = typeof parsed.name === 'string' ? parsed.name.trim() : ''
  const description = typeof parsed.description === 'string' ? parsed.description.trim() : ''
  if (name === '' || description === '' || !SKILL_NAME_RE.test(name)) return undefined

  const meta = isPlainRecord(parsed.metadata) ? parsed.metadata : undefined
  const rawTitle = typeof meta?.title === 'string'
    ? meta.title.trim()
    : (typeof parsed.title === 'string' ? parsed.title.trim() : '')
  // BUG-701: an EXPLICIT tiers/seats declaration that is empty or contains an unknown tier is a
  // configuration error (fail closed, reject the skill) — only an absent field means unrestricted.
  const tiersSource = meta !== undefined && 'tiers' in meta ? meta.tiers : parsed.tiers
  let tiers: readonly CabinetPresetId[] | undefined
  if (tiersSource !== undefined) {
    const rawTiers = parseStringList(tiersSource)
    if (rawTiers === undefined || rawTiers.some(t => !CABINET_PRESET_IDS.includes(t as CabinetPresetId))) return undefined
    tiers = rawTiers as readonly CabinetPresetId[]
  }
  const requiresTools = parseStringList(meta?.['requires-tools'] ?? meta?.requiresTools ?? parsed['requires-tools'])
  const seatsSource = meta !== undefined && 'seats' in meta ? meta.seats : parsed.seats
  let seats: readonly string[] | undefined
  if (seatsSource !== undefined) {
    const rawSeats = parseStringList(seatsSource)
    if (rawSeats === undefined) return undefined
    seats = rawSeats
  }
  const modelInvocable = !parseBoolFlag(parsed['disable-model-invocation'], false)
  const userInvocable = parseBoolFlag(parsed['user-invocable'], true)

  return {
    name,
    ...(rawTitle !== '' ? { title: rawTitle } : {}),
    description,
    ...(typeof parsed.whenToUse === 'string' && parsed.whenToUse.trim() !== '' ? { whenToUse: parsed.whenToUse.trim() } : {}),
    modelInvocable,
    userInvocable,
    ...(tiers !== undefined && tiers.length > 0 ? { tiers } : {}),
    ...(requiresTools !== undefined && requiresTools.length > 0 ? { requiresTools } : {}),
    ...(seats !== undefined && seats.length > 0 ? { seats } : {}),
  }
}

/** Map one skill-directory entry to its metadata markdown path. */
export function resolveSkillMetadataFile(fs: SafeBoundaryFs, entry: BoundaryDirEntry): RelativePath | undefined {
  if (entry.kind === 'directory') {
    const candidate = asRelativePath(`${entry.name}/SKILL.md`)
    // fail-open-ok: optional metadata scan skips absent/unreadable skill files | owner: cabinet-core | approver: arch | expires: 2027-06-30
    return candidate.kind === 'ok' && fs.resolveRegularFile(candidate.value).kind === 'ok' ? candidate.value : undefined
  }
  if (entry.kind === 'file' && entry.name.endsWith('.md')) {
    const candidate = asRelativePath(entry.name)
    // fail-open-ok: optional metadata scan skips absent/unreadable skill files | owner: cabinet-core | approver: arch | expires: 2027-06-30
    return candidate.kind === 'ok' ? candidate.value : undefined
  }
  return undefined
}

/** Scan one or more skill root directories (`<dir>/<name>/SKILL.md` or `<dir>/<name>.md`) into a metadata catalog. */
export function loadSkillMetadataCatalog(skillDirs: readonly string[]): ReadonlyMap<string, SkillFrontmatterMeta> {
  const catalog = new Map<string, SkillFrontmatterMeta>()
  for (const dir of skillDirs) {
    const opened = SafeBoundaryFs.open({ root: resolve(dir), label: 'skill directory' })
    if (opened.kind !== 'ok') continue
    const fs = opened.value
    const listed = fs.listEntries()
    if (listed.kind !== 'ok') continue
    for (const entry of [...listed.value].sort((a, b) => a.name.localeCompare(b.name))) {
      const fileRel = resolveSkillMetadataFile(fs, entry)
      if (fileRel === undefined) continue
      try {
        const read = fs.readText(fileRel)
        if (read.kind !== 'ok') continue
        const meta = parseSkillFrontmatterMeta(read.value)
        if (meta !== undefined && !catalog.has(meta.name)) {
          catalog.set(meta.name, meta)
        }
      } catch {
        // Ignore unreadable entries
      }
    }
  }
  return catalog
}

/** Baseline workspace skill always available to scoped seats for reliable file probing (BUG-101/104). */
export const UNIVERSAL_BASELINE_SKILLS: ReadonlySet<string> = new Set(['workspace-discovery'])

/** Origin root category for a skill entry scanned by {@link scanSkillDirectoryEntries}. */
export type SkillRootKind = 'seat' | 'shared' | 'bundled'

/** One skill entry that passed tier, tool-prerequisite, and seat-scope filtering. */
export interface ScannedSkillEntry {
  readonly filePath: string
  readonly dirPath: string
  readonly normalizedFile: string
  readonly normalizedDir: string
  readonly meta: SkillFrontmatterMeta
  readonly source: 'bundled' | 'custom'
  readonly rootKind: SkillRootKind
  readonly rank: number
}

/** One skill entry skipped during scanning with an explicit human-readable reason. */
export interface FilteredSkillEntry {
  readonly name: string
  readonly rootKind: SkillRootKind
  readonly filePath: string
  readonly reason: string
}

/** Result of scanning one skill directory for a specific seat. */
export interface SkillDirectoryScanResult {
  readonly active: readonly ScannedSkillEntry[]
  readonly filteredOut: readonly FilteredSkillEntry[]
}

/** Concise skill preview item exposed by `cabinet:preview-prompt`. */
export interface SkillPreviewEntry {
  readonly name: string
  readonly description: string
  readonly rootKind: SkillRootKind
  readonly rank: number
  readonly path: string
}

/** Full three-root skill visibility resolution for a seat (`advisors/<id>/skills/`, `<home>/skills/`, curated). */
export interface VisibleSkillsResolution {
  readonly active: readonly SkillPreviewEntry[]
  readonly filteredOut: readonly FilteredSkillEntry[]
}

const BUNDLED_SKILL_RANK = 600
const CABINET_SHARED_SKILL_RANK = 300
const SEAT_LOCAL_SKILL_RANK = 260

/**
 * Scan one skill root directory for `seat`, returning both admitted entries and filtered-out reasons.
 * Mirrors the exact filter rules used by `src/host/skill-provider.ts` (`tiers`, `requiresTools`,
 * `metadata.seats`, and `capabilities.skills.mode`).
 */
export function scanSkillDirectoryEntries(
  rootDir: string,
  opts: {
    readonly rootKind: SkillRootKind
    readonly source: 'bundled' | 'custom'
    readonly rank: number
    readonly seat: SeatSpec
    readonly allowNames?: ReadonlySet<string>
    readonly checkSeatAllowlist?: boolean
    readonly onInvalidSkill?: (filePath: string) => void
  },
): SkillDirectoryScanResult {
  const opened = openRealDirectoryBoundary(rootDir, 'skill directory')
  if (opened.kind !== 'ok') return { active: [], filteredOut: [] }
  const fs = opened.value
  const listed = fs.listEntries()
  if (listed.kind !== 'ok') return { active: [], filteredOut: [] }
  const availableTools = effectiveToolSetForSeat(opts.seat)
  const active: ScannedSkillEntry[] = []
  const filteredOut: FilteredSkillEntry[] = []

  for (const entry of [...listed.value].sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    if (entry.kind === 'symlink') {
      filteredOut.push({
        name: entry.name.replace(/\.md$/u, ''),
        rootKind: opts.rootKind,
        filePath: join(rootDir, entry.name),
        reason: 'symbolic link is not allowed in skill directories',
      })
      continue
    }
    let fileRel: RelativePath | undefined
    let dirPath: string
    if (entry.kind === 'directory') {
      const subRel = asRelativePath(entry.name)
      if (subRel.kind !== 'ok') continue
      const subListed = fs.listEntries(subRel.value)
      if (subListed.kind !== 'ok') continue
      const skillEntry = subListed.value.find(candidate => candidate.name === 'SKILL.md')
      if (skillEntry === undefined) continue
      const candidateRel = asRelativePath(`${entry.name}/SKILL.md`)
      if (candidateRel.kind !== 'ok') continue
      if (skillEntry.kind !== 'file') {
        filteredOut.push({
          name: entry.name.replace(/\.md$/u, ''),
          rootKind: opts.rootKind,
          filePath: join(rootDir, entry.name, 'SKILL.md'),
          reason: 'SKILL.md is missing, not a regular file, or a symbolic link',
        })
        continue
      }
      fileRel = candidateRel.value
      dirPath = join(rootDir, entry.name)
    } else if (entry.kind === 'file' && entry.name.endsWith('.md')) {
      const candidateRel = asRelativePath(entry.name)
      if (candidateRel.kind !== 'ok') continue
      fileRel = candidateRel.value
      dirPath = rootDir
    } else {
      continue
    }

    const filePath = join(rootDir, fileRel)
    const fileStat = fs.resolveRegularFile(fileRel)
    if (fileStat.kind !== 'ok') {
      filteredOut.push({
        name: entry.name.replace(/\.md$/u, ''),
        rootKind: opts.rootKind,
        filePath,
        reason: 'SKILL.md is missing, not a regular file, or a symbolic link',
      })
      continue
    }
    const read = fs.readText(fileRel)
    if (read.kind !== 'ok') continue
    const raw = read.value
    const meta = parseSkillFrontmatterMeta(raw)
    if (meta === undefined) {
      opts.onInvalidSkill?.(filePath)
      filteredOut.push({
        name: entry.name.replace(/\.md$/u, ''),
        rootKind: opts.rootKind,
        filePath,
        reason: 'invalid SKILL.md frontmatter (missing/non-kebab name or description)',
      })
      continue
    }
    if (opts.allowNames !== undefined && !opts.allowNames.has(meta.name)) {
      filteredOut.push({
        name: meta.name,
        rootKind: opts.rootKind,
        filePath,
        reason: 'excluded by capabilities.skills.mode=scoped (not listed in seat.skills)',
      })
      continue
    }
    if (opts.checkSeatAllowlist === true && meta.seats !== undefined && !meta.seats.includes(opts.seat.id)) {
      filteredOut.push({
        name: meta.name,
        rootKind: opts.rootKind,
        filePath,
        reason: `excluded by metadata.seats allowlist (${meta.seats.join(', ')})`,
      })
      continue
    }
    if (meta.tiers !== undefined && !meta.tiers.includes(opts.seat.preset)) {
      filteredOut.push({
        name: meta.name,
        rootKind: opts.rootKind,
        filePath,
        reason: `excluded by metadata.tiers (${meta.tiers.join(', ')})`,
      })
      continue
    }
    if (meta.requiresTools !== undefined) {
      const missing = meta.requiresTools.filter(t => !availableTools.has(t))
      if (missing.length > 0) {
        filteredOut.push({
          name: meta.name,
          rootKind: opts.rootKind,
          filePath,
          reason: `missing required tool(s): ${missing.join(', ')}`,
        })
        continue
      }
    }

    active.push({
      filePath,
      dirPath,
      normalizedFile: filePath.split(sep).join('/'),
      normalizedDir: dirPath.split(sep).join('/'),
      meta,
      source: opts.source,
      rootKind: opts.rootKind,
      rank: opts.rank,
    })
  }
  return { active, filteredOut }
}

/**
 * Resolve every visible and filtered-out skill for `seat` across the three ordered skill roots
 * (`advisors/<id>/skills/` -> `<rootDir>/skills/` -> curated `presets/assistant/skills/`).
 */
export function resolveVisibleSkillsForSeat(options: {
  readonly rootDir: string
  readonly seat: SeatSpec
  readonly curatedSkillsDir?: string
}): VisibleSkillsResolution {
  const { rootDir, seat, curatedSkillsDir } = options
  const caps = resolveEffectiveCapabilities(seat)
  const allowNames = caps.skillMode === 'scoped'
    ? new Set<string>([...seat.skills, ...UNIVERSAL_BASELINE_SKILLS])
    : undefined

  const localRes = scanSkillDirectoryEntries(join(rootDir, 'advisors', seat.id, 'skills'), {
    rootKind: 'seat',
    source: 'custom',
    rank: SEAT_LOCAL_SKILL_RANK,
    seat,
  })
  const sharedRes = scanSkillDirectoryEntries(join(rootDir, 'skills'), {
    rootKind: 'shared',
    source: 'custom',
    rank: CABINET_SHARED_SKILL_RANK,
    seat,
    checkSeatAllowlist: true,
  })
  const bundledRes = curatedSkillsDir !== undefined
    ? scanSkillDirectoryEntries(curatedSkillsDir, {
      rootKind: 'bundled',
      source: 'bundled',
      rank: BUNDLED_SKILL_RANK,
      seat,
      ...(allowNames !== undefined ? { allowNames } : {}),
    })
    : { active: [], filteredOut: [] }

  const activeEntries = [...localRes.active, ...sharedRes.active, ...bundledRes.active]
  return {
    active: activeEntries.map(e => ({
      name: e.meta.name,
      description: e.meta.description,
      rootKind: e.rootKind,
      rank: e.rank,
      path: e.normalizedFile,
    })),
    filteredOut: [...localRes.filteredOut, ...sharedRes.filteredOut, ...bundledRes.filteredOut],
  }
}

/** Validate that every skill declared on `seat` exists in `skillDirs` and matches the seat's tier & tools. */
export function validateSeatSkillsAgainstCatalog(
  seat: SeatSpec,
  skillDirs: readonly string[],
): { readonly errors: readonly string[]; readonly warnings: readonly string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  if (seat.skills.length === 0) return { errors, warnings }
  const catalog = loadSkillMetadataCatalog(skillDirs)
  if (catalog.size === 0) return { errors, warnings }
  const availableTools = effectiveToolSetForSeat(seat)

  for (const skillName of seat.skills) {
    const meta = catalog.get(skillName)
    if (meta === undefined) {
      warnings.push(`seat "${seat.id}" references skill "${skillName}" which was not found in scanned skill directories`)
      continue
    }
    if (meta.tiers !== undefined && !meta.tiers.includes(seat.preset)) {
      errors.push(`seat "${seat.id}" (${seat.preset}) declares skill "${skillName}" which is restricted to tier(s): ${meta.tiers.join(', ')}`)
    }
    if (meta.requiresTools !== undefined) {
      const missing = meta.requiresTools.filter(t => !availableTools.has(t))
      if (missing.length > 0) {
        errors.push(`seat "${seat.id}" declares skill "${skillName}" requiring unavailable tool(s): ${missing.join(', ')}`)
      }
    }
  }
  return { errors, warnings }
}
