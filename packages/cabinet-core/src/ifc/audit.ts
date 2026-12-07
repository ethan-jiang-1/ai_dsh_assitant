/**
 * Append-only Lite-IFC approval & security audit trail (`<dataDir>/audit/ifc-approvals.jsonl`).
 *
 * Lives strictly in cabinet's own sidecar JSONL — NEVER writes custom event types into DSH
 * session JSONL logs (Gate 2 anti-session-corruption rule).
 *
 * @module cabinet-core/ifc/audit
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

export const IFC_AUDIT_REL_PATH = 'audit/ifc-approvals.jsonl'

export interface IfcAuditEntry {
  readonly timestamp: string
  readonly kind:
    | 'hard-deny'
    | 'ifc-transfer'
    | 'write-auto-approved'
    | 'write-budget-ask'
    | 'write-budget-overflow-allowed'
    | 'memory-conflict'
  readonly seatId: string
  readonly sessionId: string
  readonly toolName: string
  readonly outcome: 'denied' | 'asked' | 'allowed-once' | 'allowed-clean-query' | 'rejected' | 'frozen'
  readonly payloadHash?: string
  readonly detail: string
}

/** Append one immutable JSONL audit record to `<dataDir>/audit/ifc-approvals.jsonl`. */
export function appendIfcAuditEntry(dataDir: string, entry: IfcAuditEntry): void {
  const filePath = join(resolve(dataDir), IFC_AUDIT_REL_PATH)
  mkdirSync(dirname(filePath), { recursive: true })
  appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8')
}

/** Read parsed audit records (skipping blank/malformed trailing lines fail-safely). */
export function readIfcAuditEntries(dataDir: string, limit = 100): readonly IfcAuditEntry[] {
  const filePath = join(resolve(dataDir), IFC_AUDIT_REL_PATH)
  if (!existsSync(filePath)) return []
  const lines = readFileSync(filePath, 'utf8').split(/\r?\n/).filter(l => l.trim().length > 0)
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
