/**
 * Declarative Matter (独立专事) registry stored at `<cabinetHome>/shared/matters.json` (V5-S1).
 *
 * Pure domain model & atomic JSON persistence (zero DSH imports, zero hardcoded showcase seat IDs).
 * Each Matter owns one dedicated DSH native root session (`sessionId`) plus an optional map of
 * per-seat continuable subagent child sessions (`specialistChildren[seatId] = childSessionId`)
 * so cross-matter specialist work runs in true parallel with zero context/taint contamination.
 *
 * @module cabinet-core/roster/matters
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWriteFileSync } from '../safety/atomic-write.ts'
import type { ReadResult } from '../safety/result.ts'

export type MatterStatus = 'active' | 'waiting_approval' | 'done' | 'archived'

export interface MatterRecord {
  readonly matterId: string
  readonly title: string
  readonly summary?: string
  readonly originSessionId: string
  readonly sessionId: string
  readonly status: MatterStatus
  readonly createdAt: string
  readonly updatedAt: string
  readonly linkedDispatchIds: readonly string[]
  readonly deliverableDirs: readonly string[]
  /** Maps specialist `seatId -> childSessionId` for same-matter continuable subagent reuse. */
  readonly specialistChildren?: Readonly<Record<string, string>>
}

export const MATTERS_RELATIVE_PATH = join('shared', 'matters.json')
const VALID_STATUSES = new Set<MatterStatus>(['active', 'waiting_approval', 'done', 'archived'])
const MAX_MATTERS = 200

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function stringArray(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((x): x is string => typeof x === 'string' && x.trim() !== '')
}

function stringMap(raw: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(raw)) return undefined
  const entries: Array<[string, string]> = []
  for (const [k, v] of Object.entries(raw)) {
    if (k.trim() !== '' && typeof v === 'string' && v.trim() !== '') {
      entries.push([k.trim(), v.trim()])
    }
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

export function loadMatters(dataDir: string): ReadResult<readonly MatterRecord[]> {
  const path = join(dataDir, MATTERS_RELATIVE_PATH)
  if (!existsSync(path)) return { kind: 'ok', value: [] }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
    if (!Array.isArray(parsed)) return { kind: 'corrupt', reason: 'matters.json must be a JSON array' }
    const out: MatterRecord[] = []
    for (const item of parsed) {
      if (!isRecord(item)) continue
      const matterId = typeof item.matterId === 'string' ? item.matterId.trim() : ''
      const title = typeof item.title === 'string' ? item.title.trim() : ''
      const originSessionId = typeof item.originSessionId === 'string' ? item.originSessionId.trim() : ''
      const sessionId = typeof item.sessionId === 'string' ? item.sessionId.trim() : ''
      const status = item.status as MatterStatus
      const createdAt = typeof item.createdAt === 'string' ? item.createdAt : ''
      const updatedAt = typeof item.updatedAt === 'string' ? item.updatedAt : createdAt
      if (!matterId || !title || !originSessionId || !sessionId || !VALID_STATUSES.has(status) || !createdAt) continue
      const specialistChildren = stringMap(item.specialistChildren)
      out.push({
        matterId,
        title,
        ...(typeof item.summary === 'string' && item.summary.trim() !== '' ? { summary: item.summary.trim() } : {}),
        originSessionId,
        sessionId,
        status,
        createdAt,
        updatedAt,
        linkedDispatchIds: stringArray(item.linkedDispatchIds),
        deliverableDirs: stringArray(item.deliverableDirs),
        ...(specialistChildren !== undefined ? { specialistChildren } : {}),
      })
    }
    return { kind: 'ok', value: out }
  } catch (err) {
    return { kind: 'corrupt', reason: err instanceof Error ? err.message : String(err) }
  }
}

export function saveMatters(dataDir: string, matters: readonly MatterRecord[]): void {
  const trimmed = matters.length > MAX_MATTERS ? matters.slice(-MAX_MATTERS) : matters
  atomicWriteFileSync(join(dataDir, MATTERS_RELATIVE_PATH), `${JSON.stringify(trimmed, null, 2)}\n`)
}

export function upsertMatter(list: readonly MatterRecord[], matter: MatterRecord): readonly MatterRecord[] {
  const idx = list.findIndex(m => m.matterId === matter.matterId)
  if (idx === -1) return [...list, matter]
  return list.map((m, i) => (i === idx ? matter : m))
}

export function findMatterById(list: readonly MatterRecord[], matterId: string): MatterRecord | undefined {
  return list.find(m => m.matterId === matterId)
}

export function findMatterBySessionId(list: readonly MatterRecord[], sessionId: string): MatterRecord | undefined {
  return list.find(m => m.sessionId === sessionId)
}

export function findSeatBindingInMatters(
  list: readonly MatterRecord[],
  childSessionId: string,
): { readonly matterId: string; readonly seatId: string } | undefined {
  for (const m of list) {
    if (m.specialistChildren === undefined) continue
    for (const [seatId, cid] of Object.entries(m.specialistChildren)) {
      if (cid === childSessionId) return { matterId: m.matterId, seatId }
    }
  }
  return undefined
}
