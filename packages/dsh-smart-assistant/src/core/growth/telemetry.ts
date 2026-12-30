/**
 * Authoritative Host Growth Telemetry (`src/core/growth/telemetry`, V6 Slice 2 / P0-4):
 *
 * Persists real skill/KB hit counts, negative feedback ("这次不该用"), golden benchmark markers,
 * and knowledge-gap signals in `<cabinetHome>/shared/growth-telemetry.json` — strictly outside
 * `ignorable: true` session plugin records so retention never violates upstream migration contracts.
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module src/core/growth/telemetry
 */
import { join } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { openExistingBoundaryOrAbsent } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import type { TelemetryCounter } from '../internal-types.ts'
import type { GrowthTelemetryStore } from '../types.ts'

export type {
  GoldenDeliverableEntry,
  KnowledgeGapEntry,
  TelemetryCounter,
} from '../internal-types.ts'
export type {
  GrowthTelemetryStore,
} from '../types.ts'

export const GROWTH_TELEMETRY_REL = 'shared/growth-telemetry.json'
/** Per-bucket LRU bound so untrusted tool outputs cannot grow `growth-telemetry.json` unbounded. */
export const MAX_TELEMETRY_COUNTERS = 256
/** Counter keys are capped (code points) after trimming. */
export const MAX_TELEMETRY_KEY_CHARS = 160

const EMPTY_TELEMETRY: GrowthTelemetryStore = {
  schemaVersion: 1,
  skills: {},
  knowledge: {},
  memories: {},
  goldenDeliverables: [],
  knowledgeGaps: [],
}

const FORBIDDEN_COUNTER_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function isSafeCounterKey(key: string): boolean {
  return key !== '' && !FORBIDDEN_COUNTER_KEYS.has(key) && !(key in Object.prototype)
}

function isTelemetryCounter(value: unknown): value is TelemetryCounter {
  if (!isPlainRecord(value)) return false
  return isNonNegativeInt(value.hits)
    && isNonNegativeInt(value.negativeCount)
    && isOptionalString(value.lastHitAt)
    && isOptionalString(value.lastNegativeAt)
    && isOptionalString(value.lastNote)
}

function isValidCounterMap(value: unknown): boolean {
  if (value === undefined) return true
  if (!isPlainRecord(value)) return false
  for (const [k, v] of Object.entries(value)) {
    if (!isSafeCounterKey(k) || !isTelemetryCounter(v)) return false
  }
  return true
}

function isGoldenDeliverableEntry(value: unknown): boolean {
  if (!isPlainRecord(value)) return false
  return typeof value.dir === 'string'
    && typeof value.title === 'string'
    && typeof value.markedAt === 'string'
    && isOptionalString(value.seatId)
}

function isKnowledgeGapEntry(value: unknown): boolean {
  if (!isPlainRecord(value)) return false
  return typeof value.topic === 'string'
    && isNonNegativeInt(value.count)
    && typeof value.lastSeenAt === 'string'
    && isOptionalString(value.seatId)
}

/**
 * Read `<dataDir>/shared/growth-telemetry.json` via `SafeBoundaryFs` with strict three-state
 * `ReadResult` semantics (`BUG-928` + `BUG-974`: corrupt, bad `schemaVersion`, prototype-keyed,
 * malformed-element, unreadable, or symlinked parent/leaf files never collapse silently to empty).
 */
export function readGrowthTelemetry(dataDir: string): ReadResult<GrowthTelemetryStore> {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  if (opened.kind === 'absent') return ok(EMPTY_TELEMETRY)
  if (opened.kind !== 'ok') return opened
  const rel = asRelativePath(GROWTH_TELEMETRY_REL)
  if (rel.kind !== 'ok') return rel
  const parsedRes = opened.value.readJson<unknown>(rel.value, (v): v is unknown => v !== undefined)
  if (parsedRes.kind === 'absent') return ok(EMPTY_TELEMETRY)
  if (parsedRes.kind !== 'ok') return parsedRes
  const parsed = parsedRes.value
  if (!isPlainRecord(parsed)) {
    return corrupt(`${GROWTH_TELEMETRY_REL} must be a JSON object`)
  }
  if (parsed.schemaVersion !== 1) {
    return corrupt(`${GROWTH_TELEMETRY_REL} must have schemaVersion === 1`)
  }
  const rec = parsed
  if (
    !isValidCounterMap(rec.skills)
    || !isValidCounterMap(rec.knowledge)
    || !isValidCounterMap(rec.memories)
    || (
      rec.goldenDeliverables !== undefined
      && (!Array.isArray(rec.goldenDeliverables) || !rec.goldenDeliverables.every(isGoldenDeliverableEntry))
    )
    || (
      rec.knowledgeGaps !== undefined
      && (!Array.isArray(rec.knowledgeGaps) || !rec.knowledgeGaps.every(isKnowledgeGapEntry))
    )
  ) {
    return corrupt(`${GROWTH_TELEMETRY_REL} contains invalid field shapes`)
  }
  return ok({
    schemaVersion: 1,
    skills: (rec.skills as Record<string, TelemetryCounter> | undefined) ?? {},
    knowledge: (rec.knowledge as Record<string, TelemetryCounter> | undefined) ?? {},
    memories: (rec.memories as Record<string, TelemetryCounter> | undefined) ?? {},
    goldenDeliverables: Array.isArray(rec.goldenDeliverables)
      ? (rec.goldenDeliverables as GrowthTelemetryStore['goldenDeliverables']).slice(-40)
      : [],
    knowledgeGaps: Array.isArray(rec.knowledgeGaps)
      ? (rec.knowledgeGaps as GrowthTelemetryStore['knowledgeGaps']).slice(-30)
      : [],
  })
}

export function loadGrowthTelemetry(dataDir: string): GrowthTelemetryStore {
  const res = readGrowthTelemetry(dataDir)
  return res.kind === 'ok' ? res.value : EMPTY_TELEMETRY
}

export function saveGrowthTelemetry(dataDir: string, store: GrowthTelemetryStore): void {
  const existing = readGrowthTelemetry(dataDir)
  if (existing.kind !== 'ok') {
    throw new Error(`refusing to overwrite ${existing.kind} ${GROWTH_TELEMETRY_REL}`)
  }
  atomicWriteFileSync(join(dataDir, GROWTH_TELEMETRY_REL), `${JSON.stringify(store, null, 2)}\n`)
}

function bumpCounter(
  map: Readonly<Record<string, TelemetryCounter>>,
  key: string,
  update: { readonly hit?: boolean; readonly negative?: boolean; readonly note?: string; readonly nowIso: string },
): Readonly<Record<string, TelemetryCounter>> {
  // BUG-974: never read prototype properties (toString/constructor/__proto__) via bracket lookup.
  const prev = Object.hasOwn(map, key) ? (map[key] ?? { hits: 0, negativeCount: 0 }) : { hits: 0, negativeCount: 0 }
  const nextEntry: TelemetryCounter = {
    hits: prev.hits + (update.hit === true ? 1 : 0),
    ...(update.hit === true ? { lastHitAt: update.nowIso } : (prev.lastHitAt !== undefined ? { lastHitAt: prev.lastHitAt } : {})),
    negativeCount: prev.negativeCount + (update.negative === true ? 1 : 0),
    ...(update.negative === true
      ? { lastNegativeAt: update.nowIso }
      : (prev.lastNegativeAt !== undefined ? { lastNegativeAt: prev.lastNegativeAt } : {})),
    ...(update.note !== undefined && update.note.trim() !== ''
      ? { lastNote: update.note.trim().slice(0, 160) }
      : (prev.lastNote !== undefined ? { lastNote: prev.lastNote } : {})),
  }
  // Re-insert at the end so map order stays least-recently-used → most-recently-used.
  const rebuilt = new Map<string, TelemetryCounter>()
  for (const [existingKey, counter] of Object.entries(map)) {
    if (existingKey !== key) rebuilt.set(existingKey, counter)
  }
  rebuilt.set(key, nextEntry)
  while (rebuilt.size > MAX_TELEMETRY_COUNTERS) {
    const oldest = rebuilt.keys().next().value
    if (oldest === undefined) break
    rebuilt.delete(oldest)
  }
  return Object.fromEntries(rebuilt)
}

function normalizeCounterKey(key: string): string {
  return Array.from(key.trim()).slice(0, MAX_TELEMETRY_KEY_CHARS).join('')
}

function applyCounterUpdate(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  key: string,
  update: { readonly hit?: boolean; readonly negative?: boolean; readonly note?: string; readonly nowIso: string },
): ReadResult<GrowthTelemetryStore> {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return prevRes
  const cleanKey = normalizeCounterKey(key)
  if (!isSafeCounterKey(cleanKey)) return ok(prevRes.value)
  const prev = prevRes.value
  const next: GrowthTelemetryStore = {
    ...prev,
    [kind]: bumpCounter(prev[kind], cleanKey, update),
  }
  saveGrowthTelemetry(dataDir, next)
  return ok(next)
}

export function recordGrowthHit(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  key: string,
  nowIso = new Date().toISOString(),
): ReadResult<GrowthTelemetryStore> {
  return applyCounterUpdate(dataDir, kind, key, { hit: true, nowIso })
}

/** Record several hits for one bucket with a single read-modify-write of the telemetry ledger. */
export function recordGrowthHits(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  keys: readonly string[],
  nowIso = new Date().toISOString(),
): ReadResult<GrowthTelemetryStore> {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return prevRes
  const prev = prevRes.value
  let nextMap = prev[kind]
  for (const rawKey of keys) {
    const cleanKey = normalizeCounterKey(rawKey)
    if (!isSafeCounterKey(cleanKey)) continue
    nextMap = bumpCounter(nextMap, cleanKey, { hit: true, nowIso })
  }
  if (nextMap === prev[kind]) return ok(prev)
  const next: GrowthTelemetryStore = { ...prev, [kind]: nextMap }
  saveGrowthTelemetry(dataDir, next)
  return ok(next)
}

export function recordGrowthNegativeFeedback(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  key: string,
  note?: string,
  nowIso = new Date().toISOString(),
): ReadResult<GrowthTelemetryStore> {
  return applyCounterUpdate(dataDir, kind, key, { negative: true, ...(note !== undefined ? { note } : {}), nowIso })
}

export function toggleGoldenDeliverable(
  dataDir: string,
  entry: { readonly dir: string; readonly title: string; readonly seatId?: string },
  nowIso = new Date().toISOString(),
): ReadResult<{ readonly marked: boolean; readonly store: GrowthTelemetryStore }> {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return prevRes
  const prev = prevRes.value
  const exists = prev.goldenDeliverables.some(g => g.dir === entry.dir)
  const nextList = exists
    ? prev.goldenDeliverables.filter(g => g.dir !== entry.dir)
    : [
      ...prev.goldenDeliverables,
      { dir: entry.dir, title: entry.title, ...(entry.seatId !== undefined ? { seatId: entry.seatId } : {}), markedAt: nowIso },
    ].slice(-40)
  const next: GrowthTelemetryStore = { ...prev, goldenDeliverables: nextList }
  saveGrowthTelemetry(dataDir, next)
  return ok({ marked: !exists, store: next })
}

export function recordKnowledgeGap(
  dataDir: string,
  topic: string,
  seatId?: string,
  nowIso = new Date().toISOString(),
): ReadResult<GrowthTelemetryStore> {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return prevRes
  const clean = topic.trim().slice(0, 100)
  if (clean === '') return ok(prevRes.value)
  const prev = prevRes.value
  const idx = prev.knowledgeGaps.findIndex(g => g.topic.toLowerCase() === clean.toLowerCase())
  const nextGaps = idx >= 0
    ? prev.knowledgeGaps.map((g, i) => (
      i === idx
        ? { ...g, count: g.count + 1, lastSeenAt: nowIso, ...(seatId !== undefined ? { seatId } : {}) }
        : g
    ))
    : [...prev.knowledgeGaps, { topic: clean, count: 1, lastSeenAt: nowIso, ...(seatId !== undefined ? { seatId } : {}) }].slice(-30)
  const next: GrowthTelemetryStore = { ...prev, knowledgeGaps: nextGaps }
  saveGrowthTelemetry(dataDir, next)
  return ok(next)
}
