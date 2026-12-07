/**
 * Authoritative Host Growth Telemetry (`cabinet-core/growth/telemetry`, V6 Slice 2 / P0-4):
 *
 * Persists real skill/KB hit counts, negative feedback ("这次不该用"), golden benchmark markers,
 * and knowledge-gap signals in `<cabinetHome>/shared/growth-telemetry.json` — strictly outside
 * `ignorable: true` session plugin records so retention never violates upstream migration contracts.
 *
 * Zero `@deepseek-ai/*` imports; zero hardcoded showcase seat IDs.
 *
 * @module cabinet-core/growth/telemetry
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'

export const GROWTH_TELEMETRY_REL = 'shared/growth-telemetry.json'

export interface TelemetryCounter {
  readonly hits: number
  readonly lastHitAt?: string
  readonly negativeCount: number
  readonly lastNegativeAt?: string
  readonly lastNote?: string
}

export interface GoldenDeliverableEntry {
  readonly dir: string
  readonly title: string
  readonly seatId?: string
  readonly markedAt: string
}

export interface KnowledgeGapEntry {
  readonly topic: string
  readonly count: number
  readonly lastSeenAt: string
  readonly seatId?: string
}

export interface GrowthTelemetryStore {
  readonly schemaVersion: 1
  readonly skills: Readonly<Record<string, TelemetryCounter>>
  readonly knowledge: Readonly<Record<string, TelemetryCounter>>
  readonly memories: Readonly<Record<string, TelemetryCounter>>
  readonly goldenDeliverables: readonly GoldenDeliverableEntry[]
  readonly knowledgeGaps: readonly KnowledgeGapEntry[]
}

const EMPTY_TELEMETRY: GrowthTelemetryStore = {
  schemaVersion: 1,
  skills: {},
  knowledge: {},
  memories: {},
  goldenDeliverables: [],
  knowledgeGaps: [],
}

export function loadGrowthTelemetry(dataDir: string): GrowthTelemetryStore {
  const abs = join(dataDir, GROWTH_TELEMETRY_REL)
  if (!existsSync(abs)) return EMPTY_TELEMETRY
  try {
    const parsed = JSON.parse(readFileSync(abs, 'utf8')) as Partial<GrowthTelemetryStore> | null
    if (parsed === null || typeof parsed !== 'object') return EMPTY_TELEMETRY
    return {
      schemaVersion: 1,
      skills: parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {},
      knowledge: parsed.knowledge && typeof parsed.knowledge === 'object' ? parsed.knowledge : {},
      memories: parsed.memories && typeof parsed.memories === 'object' ? parsed.memories : {},
      goldenDeliverables: Array.isArray(parsed.goldenDeliverables) ? parsed.goldenDeliverables.slice(-40) : [],
      knowledgeGaps: Array.isArray(parsed.knowledgeGaps) ? parsed.knowledgeGaps.slice(-30) : [],
    }
  } catch {
    return EMPTY_TELEMETRY
  }
}

export function saveGrowthTelemetry(dataDir: string, store: GrowthTelemetryStore): void {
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
  const cleanKey = key.trim()
  if (cleanKey === '') return loadGrowthTelemetry(dataDir)
  const prev = loadGrowthTelemetry(dataDir)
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
  const prev = loadGrowthTelemetry(dataDir)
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
  const clean = topic.trim().slice(0, 100)
  if (clean === '') return loadGrowthTelemetry(dataDir)
  const prev = loadGrowthTelemetry(dataDir)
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
