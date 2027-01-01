/**
 * Seed or verify `checks/gates/fail-open-ok.allowlist.json`.
 *
 * The allowlist is the monotonic authority for legacy inline `fail-open-ok` exemptions. Existing
 * directives are grandfathered once; new inline directives must fail Gate 2 until the code is
 * fixed. The allowlist can only shrink (see `RATCHET_BASELINE_PATHS`).
 *
 * Usage:
 *   node --import tsx/esm tools/maintenance/gen-fail-open-ok-allowlist.ts [--today YYYY-MM-DD]
 *   node --import tsx/esm tools/maintenance/gen-fail-open-ok-allowlist.ts --check
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectFailOpenCollapses } from '../../checks/gates/architecture-boundary.ts'
import {
  daysBetweenIsoDates,
  isValidIsoCalendarDate,
  MAX_EXEMPTION_TTL_DAYS,
  validateRatchetBaselineMeta,
  validateRatchetEntryApproval,
} from '../../checks/gates/shared.ts'
import { readPackageSources, repoRoot } from './ratchet-baseline.ts'

const ALLOWLIST_PATH = join(repoRoot, 'checks', 'gates', 'fail-open-ok.allowlist.json')
const todayFlag = process.argv.indexOf('--today')
const today = todayFlag >= 0 && process.argv[todayFlag + 1] !== undefined
  ? process.argv[todayFlag + 1]!
  : new Date().toISOString().slice(0, 10)
const check = process.argv.includes('--check')

if (!isValidIsoCalendarDate(today)) {
  console.error(`gen-fail-open-ok-allowlist: invalid --today "${today}" — expected YYYY-MM-DD`)
  process.exit(1)
}

interface AllowlistEntry {
  readonly reason: string
  readonly approver: string
  readonly expires: string
}

const counts: Record<string, Record<string, number>> = {}
const approvals: Record<string, Record<string, AllowlistEntry>> = {}
let exempted = 0
let malformed = 0
let latestExpiry = ''

for (const hit of collectFailOpenCollapses(readPackageSources(), today)) {
  if (hit.exemptionProblem !== undefined) {
    console.error(`${hit.file}:${hit.line}: ${hit.exemptionProblem}`)
    malformed += 1
    continue
  }
  const exemption = hit.exemption
  if (exemption === undefined) continue
  exempted += 1
  const fileBucket = counts[hit.file] ?? (counts[hit.file] = {})
  fileBucket[hit.fingerprint] = (fileBucket[hit.fingerprint] ?? 0) + 1
  const approvalBucket = approvals[hit.file] ?? (approvals[hit.file] = {})
  approvalBucket[hit.fingerprint] = {
    reason: exemption.reason,
    approver: exemption.approver,
    expires: exemption.expires,
  }
  if (exemption.expires > latestExpiry) latestExpiry = exemption.expires
}

if (malformed > 0) {
  console.error(`gen-fail-open-ok-allowlist: ${malformed} expired/malformed directive(s); renew or remove them before generating`)
  process.exit(1)
}
if (exempted === 0) {
  console.error('gen-fail-open-ok-allowlist: no legacy fail-open-ok exemptions found')
  process.exit(1)
}
if (daysBetweenIsoDates(today, latestExpiry) > MAX_EXEMPTION_TTL_DAYS) {
  console.error(
    `gen-fail-open-ok-allowlist: latest exemption expiry ${latestExpiry} exceeds the ${MAX_EXEMPTION_TTL_DAYS}-day TTL from ${today}`,
  )
  process.exit(1)
}

const meta = {
  reason: 'Legacy inline fail-open-ok exemptions frozen for monotonic retirement; new inline exemptions are forbidden',
  owner: 'cabinet-maintainers',
  approver: 'architecture-review',
  expires: latestExpiry,
}
const metaProblems = validateRatchetBaselineMeta('fail-open-ok.allowlist.json', meta, today)
if (metaProblems.length > 0) {
  for (const problem of metaProblems) console.error(problem)
  process.exit(1)
}

for (const [file, fileApprovals] of Object.entries(approvals)) {
  for (const [fingerprint, approval] of Object.entries(fileApprovals)) {
    const problems = validateRatchetEntryApproval(
      `fail-open-ok.allowlist.json: ${file}:${fingerprint.slice(0, 12)}…`,
      approval,
      today,
    )
    if (problems.length > 0) {
      for (const problem of problems) console.error(problem)
      process.exit(1)
    }
  }
}

const orderedEntries = Object.fromEntries(
  Object.entries(counts)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([file, fileCounts]) => [
      file,
      Object.fromEntries(
        Object.entries(fileCounts).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
      ),
    ]),
)
const orderedApprovals = Object.fromEntries(
  Object.entries(approvals)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([file, fileApprovals]) => [
      file,
      Object.fromEntries(
        Object.entries(fileApprovals).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
      ),
    ]),
)
const document = {
  _meta: meta,
  _approvals: orderedApprovals,
  ...orderedEntries,
}
const next = `${JSON.stringify(document, null, 2)}\n`

if (check) {
  if (!existsSync(ALLOWLIST_PATH)) {
    console.error('fail-open-ok.allowlist.json is missing — seed it from the legacy exemptions first')
    process.exit(1)
  }
  if (readFileSync(ALLOWLIST_PATH, 'utf8') !== next) {
    console.error('fail-open-ok.allowlist.json is stale — regenerate it only for a reviewed reduction')
    process.exit(1)
  }
  console.log(`fail-open-ok.allowlist.json is current (${exempted} legacy exemptions)`)
} else {
  writeFileSync(ALLOWLIST_PATH, next)
  console.log(`wrote fail-open-ok.allowlist.json (${exempted} legacy exemptions)`)
}
