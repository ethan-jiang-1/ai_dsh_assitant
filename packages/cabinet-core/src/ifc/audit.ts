/**
 * Append-only Lite-IFC approval & security audit trail (`<dataDir>/audit/ifc-approvals.jsonl`).
 *
 * Lives strictly in cabinet's own sidecar JSONL — NEVER writes custom event types into DSH
 * session JSONL logs (Gate 2 anti-session-corruption rule).
 *
 * @module cabinet-core/ifc/audit
 */
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readSync, renameSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import type { IfcAuditEntry } from '../types.ts'

export type { IfcAuditEntry } from '../types.ts'

export const IFC_AUDIT_REL_PATH = 'audit/ifc-approvals.jsonl'

/** Append one immutable JSONL audit record to `<dataDir>/audit/ifc-approvals.jsonl`. */
export function appendIfcAuditEntry(dataDir: string, entry: IfcAuditEntry): void {
  const filePath = join(resolve(dataDir), IFC_AUDIT_REL_PATH)
  mkdirSync(dirname(filePath), { recursive: true })
  try {
    if (statSync(filePath).size > 4 * 1024 * 1024) renameSync(filePath, `${filePath}.1`)
  } catch { /* missing file or rotation race — append will recreate */ }
  appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8')
}

/** Read parsed audit records (skipping blank/malformed trailing lines fail-safely). */
export function readIfcAuditEntries(dataDir: string, limit = 100): readonly IfcAuditEntry[] {
  const filePath = join(resolve(dataDir), IFC_AUDIT_REL_PATH)
  if (!existsSync(filePath)) return []
  // Tail-read a bounded window instead of loading the entire lifetime audit on every poll.
  const fd = openSync(filePath, 'r')
  let text: string
  try {
    const size = fstatSync(fd).size
    const start = Math.max(0, size - 256 * 1024)
    const buf = Buffer.alloc(size - start)
    readSync(fd, buf, 0, buf.length, start)
    text = buf.toString('utf8')
  } finally {
    closeSync(fd)
  }
  const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0)
  const parsed: IfcAuditEntry[] = []
  for (const line of lines.slice(-limit)) {
    try {
      const obj = JSON.parse(line) as IfcAuditEntry | null | undefined
      if (obj != null && typeof obj === 'object' && typeof obj.kind === 'string') parsed.push(obj)
    } catch {
      // Skip torn trailing line rather than crashing audit viewer
    }
  }
  return parsed
}
