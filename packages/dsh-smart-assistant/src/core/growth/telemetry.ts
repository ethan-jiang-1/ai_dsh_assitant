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
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import { corrupt, escaped, ok, unreadable, type ReadResult } from '../safety/result.ts'
import type { GrowthTelemetryStore, TelemetryCounter } from '../types.ts'

export type {
  GoldenDeliverableEntry,
  GrowthTelemetryStore,
  KnowledgeGapEntry,
  TelemetryCounter,
} from '../types.ts'

export const GROWTH_TELEMETRY_REL = 'shared/growth-telemetry.json'

const EMPTY_TELEMETRY: GrowthTelemetryStore = {
  schemaVersion: 1,
  skills: {},
  knowledge: {},
  memories: {},
  goldenDeliverables: [],
  knowledgeGaps: [],
}

/**
 * Read `<dataDir>/shared/growth-telemetry.json` with strict three-state `ReadResult` semantics
 * (`BUG-928`: corrupt, array-shaped, unreadable, or symlinked files never collapse silently to empty).
 */
export function readGrowthTelemetry(dataDir: string): ReadResult<GrowthTelemetryStore> {
  const abs = join(dataDir, GROWTH_TELEMETRY_REL)
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(abs, { throwIfNoEntry: false })
  } catch (err) {
    return unreadable(`cannot stat ${GROWTH_TELEMETRY_REL}: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (stat === undefined) return ok(EMPTY_TELEMETRY)
  if (stat.isSymbolicLink()) return escaped('growth telemetry', GROWTH_TELEMETRY_REL)
  let raw: string
  try {
    raw = readFileSync(abs, 'utf8')
  } catch (err) {
    return unreadable(`cannot read ${GROWTH_TELEMETRY_REL}: ${err instanceof Error ? err.message : String(err)}`)
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return corrupt(`${GROWTH_TELEMETRY_REL} must be a JSON object`)
    }
    const rec = parsed as Record<string, unknown>
    const isPlainObjOrUndef = (v: unknown): boolean =>
      v === undefined || (v !== null && typeof v === 'object' && !Array.isArray(v))
    const isArrOrUndef = (v: unknown): boolean => v === undefined || Array.isArray(v)
    if (
      !isPlainObjOrUndef(rec.skills)
      || !isPlainObjOrUndef(rec.knowledge)
      || !isPlainObjOrUndef(rec.memories)
      || !isArrOrUndef(rec.goldenDeliverables)
      || !isArrOrUndef(rec.knowledgeGaps)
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
  } catch (err) {
    return corrupt(`${GROWTH_TELEMETRY_REL} is corrupt JSON: ${err instanceof Error ? err.message : String(err)}`)
  }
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
  const prev = map[key] ?? { hits: 0, negativeCount: 0 }
  return {
    ...map,
    [key]: {
      hits: prev.hits + (update.hit === true ? 1 : 0),
      ...(update.hit === true ? { lastHitAt: update.nowIso } : (prev.lastHitAt !== undefined ? { lastHitAt: prev.lastHitAt } : {})),
      negativeCount: prev.negativeCount + (update.negative === true ? 1 : 0),
      ...(update.negative === true
        ? { lastNegativeAt: update.nowIso }
        : (prev.lastNegativeAt !== undefined ? { lastNegativeAt: prev.lastNegativeAt } : {})),
      ...(update.note !== undefined && update.note.trim() !== ''
        ? { lastNote: update.note.trim().slice(0, 160) }
        : (prev.lastNote !== undefined ? { lastNote: prev.lastNote } : {})),
    },
  }
}

function applyCounterUpdate(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  key: string,
  update: { readonly hit?: boolean; readonly negative?: boolean; readonly note?: string; readonly nowIso: string },
): GrowthTelemetryStore {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return EMPTY_TELEMETRY
  const cleanKey = key.trim()
  if (cleanKey === '') return prevRes.value
  const prev = prevRes.value
  const next: GrowthTelemetryStore = {
    ...prev,
    [kind]: bumpCounter(prev[kind], cleanKey, update),
  }
  saveGrowthTelemetry(dataDir, next)
  return next
}

export function recordGrowthHit(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  key: string,
  nowIso = new Date().toISOString(),
): GrowthTelemetryStore {
  return applyCounterUpdate(dataDir, kind, key, { hit: true, nowIso })
}

export function recordGrowthNegativeFeedback(
  dataDir: string,
  kind: 'skills' | 'knowledge' | 'memories',
  key: string,
  note?: string,
  nowIso = new Date().toISOString(),
): GrowthTelemetryStore {
  return applyCounterUpdate(dataDir, kind, key, { negative: true, ...(note !== undefined ? { note } : {}), nowIso })
}

export function toggleGoldenDeliverable(
  dataDir: string,
  entry: { readonly dir: string; readonly title: string; readonly seatId?: string },
  nowIso = new Date().toISOString(),
): { readonly marked: boolean; readonly store: GrowthTelemetryStore } {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return { marked: false, store: EMPTY_TELEMETRY }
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
  return { marked: !exists, store: next }
}

export function recordKnowledgeGap(
  dataDir: string,
  topic: string,
  seatId?: string,
  nowIso = new Date().toISOString(),
): GrowthTelemetryStore {
  const prevRes = readGrowthTelemetry(dataDir)
  if (prevRes.kind !== 'ok') return EMPTY_TELEMETRY
  const clean = topic.trim().slice(0, 100)
  if (clean === '') return prevRes.value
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
  return next
}
