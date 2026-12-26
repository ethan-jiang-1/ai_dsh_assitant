/**
 * Append-only Lite-IFC approval & security audit trail (`<dataDir>/audit/ifc-approvals.jsonl`).
 *
 * Lives strictly in cabinet's own sidecar JSONL — NEVER writes custom event types into DSH
 * session JSONL logs (Gate 2 anti-session-corruption rule).
 *
 * @module src/core/ifc/audit
 */
import { appendFileSync, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, renameSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { ensureWorkspaceDirectory, openExistingBoundaryOrAbsent, SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import type { IfcAuditEntry } from '../types.ts'

export type { IfcAuditEntry } from '../types.ts'

export const IFC_AUDIT_REL_PATH = 'audit/ifc-approvals.jsonl'

/** Append one immutable JSONL audit record to `<dataDir>/audit/ifc-approvals.jsonl`. */
export function appendIfcAuditEntry(dataDir: string, entry: IfcAuditEntry): void {
  const ensured = ensureWorkspaceDirectory(resolve(dataDir))
  if (ensured.kind !== 'ok') return
  const opened = SafeBoundaryFs.open({ root: ensured.value, label: 'cabinet data directory' })
  if (opened.kind !== 'ok') return
  const auditDirRel = asRelativePath('audit')
  const fileRel = asRelativePath(IFC_AUDIT_REL_PATH)
  if (auditDirRel.kind !== 'ok' || fileRel.kind !== 'ok') return
  const dirCheck = opened.value.list(auditDirRel.value)
  if (dirCheck.kind !== 'ok' && dirCheck.kind !== 'absent') return
  const fileCheck = opened.value.resolveRegularFile(fileRel.value)
  if (fileCheck.kind !== 'ok' && fileCheck.kind !== 'absent') return

  const filePath = join(opened.value.root, IFC_AUDIT_REL_PATH)
  try {
    mkdirSync(dirname(filePath), { recursive: true })
    const st = lstatSync(filePath, { throwIfNoEntry: false })
    if (st !== undefined && (st.isSymbolicLink() || !st.isFile())) return
    if (st !== undefined && statSync(filePath).size > 4 * 1024 * 1024) {
      const backupPath = `${filePath}.1`
      const backupStat = lstatSync(backupPath, { throwIfNoEntry: false })
      if (backupStat === undefined || (!backupStat.isSymbolicLink() && backupStat.isFile())) {
        renameSync(filePath, backupPath)
      }
    }
    appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    // Fail closed without crashing IFC hook callers on unwritable/read-only audit paths
  }
}

const IFC_AUDIT_KINDS = new Set<string>([
  'hard-deny',
  'ifc-transfer',
  'tool-policy-ask',
  'write-auto-approved',
  'write-budget-ask',
  'write-budget-overflow-allowed',
  'memory-conflict',
])

const IFC_AUDIT_OUTCOMES = new Set<string>([
  'denied',
  'asked',
  'allowed-once',
  'allowed-clean-query',
  'rejected',
  'frozen',
])

function isIfcAuditEntry(value: unknown): value is IfcAuditEntry {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const r = value as Record<string, unknown>
  return typeof r.timestamp === 'string'
    && typeof r.kind === 'string' && IFC_AUDIT_KINDS.has(r.kind)
    && typeof r.seatId === 'string'
    && typeof r.sessionId === 'string'
    && typeof r.toolName === 'string'
    && typeof r.outcome === 'string' && IFC_AUDIT_OUTCOMES.has(r.outcome)
    && typeof r.detail === 'string'
    && (r.payloadHash === undefined || typeof r.payloadHash === 'string')
}

/** Read parsed audit records (skipping blank/malformed lines and failing closed on symlink/IO errors). */
export function readIfcAuditEntries(dataDir: string, limit = 100): readonly IfcAuditEntry[] {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // fail-open-ok: read-only audit viewer returns empty on missing/unsafe root | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return []
  const fileRel = asRelativePath(IFC_AUDIT_REL_PATH)
  // fail-open-ok: constant relative path guard | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (fileRel.kind !== 'ok') return []
  const resolved = opened.value.resolveRegularFile(fileRel.value)
  // fail-open-ok: read-only audit viewer returns empty on missing/unsafe log | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (resolved.kind !== 'ok') return []
  // Tail-read a bounded window instead of loading the entire lifetime audit on every poll.
  let text: string
  let fd: number | undefined
  try {
    fd = openSync(resolved.value, 'r')
    const size = fstatSync(fd).size
    const start = Math.max(0, size - 256 * 1024)
    const buf = Buffer.alloc(size - start)
    readSync(fd, buf, 0, buf.length, start)
    text = buf.toString('utf8')
  } catch {
    return []
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
  const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0)
  const parsed: IfcAuditEntry[] = []
  for (const line of lines.slice(-limit)) {
    try {
      const obj: unknown = JSON.parse(line)
      if (isIfcAuditEntry(obj)) parsed.push(obj)
    } catch {
      // Skip torn trailing line rather than crashing audit viewer
    }
  }
  return parsed
}
