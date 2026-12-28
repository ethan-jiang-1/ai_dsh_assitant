/**
 * Pure and read-only seat mutation validation, normalization, and preset-clamping policy helpers.
 *
 * Separated from `state-and-seat.ts` so HTTP transaction choreography stays focused on manifest
 * commits, artifact staging/rollback, and roster synchronization. Zero `node:fs` imports.
 *
 * @module dsh-smart-assistant/host/routes/seat-mutation-policy
 */
import { isAbsolute } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import {
  HOST_OWN_TOOLS,
  KNOWLEDGE_CLASSIFICATIONS,
  KNOWLEDGE_TRUST_LEVELS,
  expandHomePrefix,
  isForbiddenAuthorizedDir,
  resolveCanonicalSync,
  restrictableNativeToolsForPreset,
  validateCabinetManifest,
  type AuthorizedDir,
  type CabinetPresetId,
  type ClearanceLevel,
  type KnowledgeClassification,
  type KnowledgeTrust,
  type SeatCapabilitiesSpec,
  type SeatRoutingContract,
} from '../../core/index.ts'
import {
  invalidRequest,
  optString,
  optStringArray,
  type ValidationResult,
} from './request-schema.ts'

export const PRESETS: ReadonlySet<CabinetPresetId> = new Set<CabinetPresetId>([
  'cabinet-general',
  'cabinet-external',
  'cabinet-sealed',
])

export const CLEARANCES: ReadonlySet<ClearanceLevel> = new Set<ClearanceLevel>([
  'internal',
  'confidential',
])

/**
 * Validate and canonicalize the API-supplied `authorizedDirs` with the same boundaries the loader
 * applies (symlinks are judged by their real target; BUG-686).
 *
 * @param raw - Request body `authorizedDirs` value.
 * @param boundaries - Host identity boundaries.
 * @returns Parsed entries, or undefined when any entry is invalid or forbidden.
 */
export function parseAuthorizedDirs(
  raw: unknown,
  boundaries: { readonly userHome: string; readonly dshHome: string; readonly dataDir: string },
): readonly AuthorizedDir[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: AuthorizedDir[] = []
  for (const item of raw) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return undefined
    const rec = item as Record<string, unknown>
    if (typeof rec.path !== 'string' || rec.path.trim() === '') return undefined
    if (rec.mode !== 'read' && rec.mode !== 'read-write') return undefined
    const expanded = expandHomePrefix(rec.path.trim(), boundaries.userHome)
    // BUG-163 & BUG-360: reject relative paths and sensitive/cabinet-root directories.
    if (!isAbsolute(expanded)) return undefined
    // BUG-686: canonicalize like the loader does — lexical `resolve()` missed symlinks that
    // realpath into $HOME/<dshHome>, which then auto-approved writes and bricked the next boot.
    const resolvedPath = resolveCanonicalSync(expanded, boundaries.userHome)
    if (isForbiddenAuthorizedDir(resolvedPath, boundaries) !== undefined) return undefined
    let classification: KnowledgeClassification | undefined
    if (rec.classification !== undefined) {
      if (!KNOWLEDGE_CLASSIFICATIONS.includes(rec.classification as KnowledgeClassification)) return undefined
      classification = rec.classification as KnowledgeClassification
    }
    let trust: KnowledgeTrust | undefined
    if (rec.trust !== undefined) {
      if (!KNOWLEDGE_TRUST_LEVELS.includes(rec.trust as KnowledgeTrust)) return undefined
      trust = rec.trust as KnowledgeTrust
    }
    out.push({
      path: resolvedPath,
      mode: rec.mode,
      ...(classification !== undefined ? { classification } : {}),
      ...(trust !== undefined ? { trust } : {}),
    })
  }
  return out
}

export function parseRoutingContract(raw: unknown): ValidationResult<SeatRoutingContract | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, response: invalidRequest('routing must be an object or null.') }
  }
  const rec = raw as Record<string, unknown>
  const whenRes = optString(rec, 'whenToConsult')
  if (!whenRes.ok) return whenRes
  const cannotRes = optString(rec, 'cannotHandle')
  if (!cannotRes.ok) return cannotRes
  const outputsRes = optStringArray(rec, 'typicalOutputs')
  if (!outputsRes.ok) return outputsRes
  const whenToConsult = whenRes.value !== undefined && whenRes.value.trim() !== '' ? whenRes.value.trim() : undefined
  const cannotHandle = cannotRes.value !== undefined && cannotRes.value.trim() !== '' ? cannotRes.value.trim() : undefined
  const typicalOutputs = outputsRes.value
    ?.map(v => v.trim())
    .filter(v => v !== '')
  if (whenToConsult === undefined && cannotHandle === undefined && (typicalOutputs === undefined || typicalOutputs.length === 0)) {
    return { ok: true, value: undefined }
  }
  return {
    ok: true,
    value: {
      ...(whenToConsult !== undefined ? { whenToConsult } : {}),
      ...(cannotHandle !== undefined ? { cannotHandle } : {}),
      ...(typicalOutputs !== undefined && typicalOutputs.length > 0 ? { typicalOutputs } : {}),
    },
  }
}

export function sliceBadge(raw: string, maxGraphemes = 4): string {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  if (typeof Intl.Segmenter === 'function') {
    const segs: string[] = []
    for (const s of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(trimmed)) {
      segs.push(s.segment)
      if (segs.length >= maxGraphemes) break
    }
    return segs.join('')
  }
  return Array.from(trimmed).slice(0, maxGraphemes).join('')
}

/**
 * BUG-148: refuse a seat mutation before it touches disk. `saveCabinetManifest` already validates,
 * but it runs AFTER `advisors/<id>/{SOUL,MEMORY}.md` were written — an invalid color or an
 * `(cabinet-external, confidential)` tier used to leave an orphan advisor directory behind.
 */
export function clampCapabilitiesForPreset(
  caps: SeatCapabilitiesSpec | undefined,
  preset: CabinetPresetId,
): SeatCapabilitiesSpec | undefined {
  if (caps === undefined) return undefined
  let nextTools = caps.tools
  if (nextTools !== undefined) {
    const allowedNative = restrictableNativeToolsForPreset(preset)
    const filteredDisable = nextTools.disableNativeTools?.filter(name => allowedNative.has(name))
    const cleaned = {
      ...(nextTools.fsMode !== undefined ? { fsMode: nextTools.fsMode } : {}),
      ...(nextTools.calc !== undefined && (preset !== 'cabinet-external' || !nextTools.calc)
        ? { calc: nextTools.calc }
        : {}),
      ...(nextTools.sessionRecall !== undefined && (preset === 'cabinet-general' || !nextTools.sessionRecall)
        ? { sessionRecall: nextTools.sessionRecall }
        : {}),
      ...(filteredDisable !== undefined && filteredDisable.length > 0
        ? { disableNativeTools: [...filteredDisable] }
        : {}),
    }
    nextTools = Object.keys(cleaned).length > 0 ? cleaned : undefined
  }
  const out: SeatCapabilitiesSpec = {
    ...(nextTools !== undefined ? { tools: nextTools } : {}),
    ...(caps.skills !== undefined ? { skills: caps.skills } : {}),
    ...(caps.modelProfile !== undefined ? { modelProfile: caps.modelProfile } : {}),
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function seatCandidateRejection(candidate: unknown): string | undefined {
  const validated = validateCabinetManifest(candidate)
  if (validated.kind === 'ok') return undefined
  return `refusing to write invalid cabinet.yaml: ${validated.kind === 'corrupt' ? validated.reason : validated.kind}`
}

export function unsupportedNativeToolNames(
  ctx: Context,
  preset: CabinetPresetId,
  caps: SeatCapabilitiesSpec | undefined,
): readonly string[] {
  const names = caps?.tools?.disableNativeTools ?? []
  if (names.length === 0) return []
  const allowed = new Set<string>(restrictableNativeToolsForPreset(preset))
  const tools = ctx.get('tools') as { getAll?: () => readonly { name: string }[] } | undefined
  if (typeof tools?.getAll === 'function') {
    for (const schema of tools.getAll()) allowed.add(schema.name)
  }
  for (const ownTool of HOST_OWN_TOOLS) allowed.delete(ownTool)
  allowed.delete('run_code')
  return names.filter(name => !allowed.has(name))
}
