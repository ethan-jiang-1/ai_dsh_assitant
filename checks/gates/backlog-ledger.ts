/**
 * Gate 15 & backlog maintenance shared ledger core (`_backlog/_archive/ledger.json`).
 *
 * Single source of truth for the closed schema v1, bug-interval compression, monotonic
 * BUG ID watermark, epoch lookups, and disk-vs-ledger mutual-exclusion checks.
 *
 * Not re-exported by `checks/verify/verify-checks.ts` (consumed by `docs-collab.ts` and
 * `tools/maintenance/backlog-{gc,history}.ts`).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { guardDirectExecution } from './shared.ts'

export type BugInterval = readonly [number, number]

export interface ResearchLedgerSummary {
  readonly slug: string
  readonly archivedDate?: string
  readonly summary: string
}

export interface BacklogArchiveEpoch {
  readonly id: string
  readonly date: string
  readonly parentSha: string
  readonly counts: {
    readonly fixed_bugs: number
    readonly settled_issues: number
    readonly research: number
  }
  readonly bugIntervals: readonly BugInterval[]
  readonly settledIssues: readonly string[]
  readonly researchSummaries: readonly ResearchLedgerSummary[]
}

export interface BacklogArchiveLedger {
  readonly version: 1
  readonly watermark: {
    readonly maxPrunedBugId: number
  }
  readonly prunedIds: {
    readonly fixed_bugs: readonly BugInterval[]
    readonly settled_issues: readonly string[]
    readonly research: readonly string[]
  }
  readonly epochs: readonly BacklogArchiveEpoch[]
}

export interface ParsedBacklogLedger {
  readonly ledger?: BacklogArchiveLedger
  readonly errors: readonly string[]
}

export interface BacklogLedgerCheckResult {
  readonly errors: string[]
  readonly maxPrunedBugId: number
  readonly ledger?: BacklogArchiveLedger
}

export const LEDGER_REL_PATH = '_backlog/_archive/ledger.json'
export const BUG_FILENAME_ID_RE = /^BUG-(\d+)-/
const EPOCH_ID_RE = /^epoch-\d{3,}$/
const SHA40_RE = /^[0-9a-f]{40}$/
const SAFE_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Resolve `_backlog/_archive/ledger.json` under a backlog root. */
export function ledgerPathFor(backlogRoot: string): string {
  return join(backlogRoot, '_archive', 'ledger.json')
}

/** Extract positive integer BUG ID from a bug card filename (`BUG-075-...md`), or undefined. */
export function parseBugIdFromFilename(name: string): number | undefined {
  if (!name.endsWith('.md')) return undefined
  const match = BUG_FILENAME_ID_RE.exec(name)
  if (match?.[1] === undefined) return undefined
  const id = Number(match[1])
  return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

/** Check strict `YYYY-MM-DD` calendar date validity. */
export function isValidCalendarDate(value: string): boolean {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (parts === null) return false
  const y = Number(parts[1])
  const m = Number(parts[2])
  const d = Number(parts[3])
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function isSafeSlug(value: unknown): value is string {
  return typeof value === 'string'
    && SAFE_SLUG_RE.test(value)
    && !value.endsWith('.md')
    && value !== 'README'
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkKeys(
  record: Record<string, unknown>,
  where: string,
  allowed: readonly string[],
  required: readonly string[] = allowed,
): string[] {
  const errors: string[] = []
  const allowSet = new Set(allowed)
  for (const key of Object.keys(record)) {
    if (!allowSet.has(key)) errors.push(`${where}: unexpected field "${key}"`)
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) errors.push(`${where}: missing required field "${key}"`)
  }
  return errors
}

/** Normalize and merge sorted or unsorted bug intervals into canonical disjoint non-adjacent intervals. */
export function normalizeBugIntervals(intervals: readonly BugInterval[]): BugInterval[] {
  if (intervals.length === 0) return []
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: Array<[number, number]> = []
  for (const [lo, hi] of sorted) {
    const last = merged[merged.length - 1]
    if (last !== undefined && lo <= last[1] + 1) {
      last[1] = Math.max(last[1], hi)
    } else {
      merged.push([lo, hi])
    }
  }
  return merged
}

/** Merge additional discrete bug IDs into an existing normalized interval list. */
export function mergeBugIntervals(existing: readonly BugInterval[], addedIds: readonly number[]): BugInterval[] {
  const extra: BugInterval[] = addedIds.filter(id => Number.isSafeInteger(id) && id > 0).map(id => [id, id])
  return normalizeBugIntervals([...existing, ...extra])
}

/** Return true if `bugId` falls inside any closed interval. */
export function bugIntervalsContain(intervals: readonly BugInterval[], bugId: number): boolean {
  for (const [lo, hi] of intervals) {
    if (bugId < lo) return false
    if (bugId <= hi) return true
  }
  return false
}

/** Highest bug ID covered by intervals, or 0 when empty. */
export function maxBugIdInIntervals(intervals: readonly BugInterval[]): number {
  const last = intervals[intervals.length - 1]
  return last === undefined ? 0 : last[1]
}

/** Total integer count covered by disjoint closed intervals. */
export function countBugIntervals(intervals: readonly BugInterval[]): number {
  let total = 0
  for (const [lo, hi] of intervals) total += hi - lo + 1
  return total
}

/** Compare two canonical interval lists for exact structural equality. */
export function intervalsEqual(left: readonly BugInterval[], right: readonly BugInterval[]): boolean {
  if (left.length !== right.length) return false
  for (let i = 0; i < left.length; i += 1) {
    const a = left[i]
    const b = right[i]
    if (a === undefined || b === undefined || a[0] !== b[0] || a[1] !== b[1]) return false
  }
  return true
}

function findOverlappingBugIds(left: readonly BugInterval[], right: readonly BugInterval[]): number[] {
  const overlaps: number[] = []
  let i = 0
  let j = 0
  while (i < left.length && j < right.length) {
    const a = left[i]
    const b = right[j]
    if (a === undefined || b === undefined) break
    const lo = Math.max(a[0], b[0])
    const hi = Math.min(a[1], b[1])
    if (lo <= hi) {
      overlaps.push(lo)
      if (overlaps.length >= 3) break
    }
    if (a[1] < b[1]) i += 1
    else j += 1
  }
  return overlaps
}

/** Find the epoch whose pruned bug intervals include `bugId`. */
export function findEpochForBugId(ledger: BacklogArchiveLedger, bugId: number): BacklogArchiveEpoch | undefined {
  return ledger.epochs.find(epoch => bugIntervalsContain(epoch.bugIntervals, bugId))
}

/** Find the epoch whose pruned settled issues include `stem` (without `.md`). */
export function findEpochForSettledIssue(ledger: BacklogArchiveLedger, stem: string): BacklogArchiveEpoch | undefined {
  return ledger.epochs.find(epoch => epoch.settledIssues.includes(stem))
}

/** Find the epoch whose pruned research summaries include `slug`. */
export function findEpochForResearch(ledger: BacklogArchiveLedger, slug: string): BacklogArchiveEpoch | undefined {
  return ledger.epochs.find(epoch => epoch.researchSummaries.some(entry => entry.slug === slug))
}

/** Return an empty valid v1 ledger. */
export function emptyBacklogArchiveLedger(): BacklogArchiveLedger {
  return {
    version: 1,
    watermark: { maxPrunedBugId: 0 },
    prunedIds: { fixed_bugs: [], settled_issues: [], research: [] },
    epochs: [],
  }
}

/** Render ledger JSON deterministically. */
export function renderBacklogArchiveLedger(ledger: BacklogArchiveLedger): string {
  return `${JSON.stringify(ledger, null, 2)}\n`
}

function parseIntervalsField(raw: unknown, where: string, errors: string[]): BugInterval[] {
  if (!isUnknownArray(raw)) {
    errors.push(`${where}: expected an array of [lo, hi] intervals`)
    return []
  }
  const out: BugInterval[] = []
  let prevHi = -1
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]
    if (!isUnknownArray(item) || item.length !== 2) {
      errors.push(`${where}[${i}]: expected a [lo, hi] 2-element tuple`)
      continue
    }
    const lo = item[0]
    const hi = item[1]
    if (typeof lo !== 'number' || typeof hi !== 'number' || !Number.isSafeInteger(lo) || !Number.isSafeInteger(hi) || lo <= 0 || lo > hi) {
      errors.push(`${where}[${i}]: invalid positive integer interval [${String(lo)}, ${String(hi)}]`)
      continue
    }
    if (prevHi >= 0 && lo <= prevHi + 1) {
      errors.push(`${where}[${i}]: intervals must be strictly sorted and merged (got [${lo}, ${hi}] after hi=${prevHi})`)
      continue
    }
    prevHi = hi
    out.push([lo, hi])
  }
  return out
}

function parseSortedSlugArray(raw: unknown, where: string, errors: string[]): string[] {
  if (!isUnknownArray(raw)) {
    errors.push(`${where}: expected a string array`)
    return []
  }
  const out: string[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]
    if (!isSafeSlug(item)) {
      errors.push(`${where}[${i}]: invalid slug ${JSON.stringify(item)} (must be non-empty stem without / or .md)`)
      continue
    }
    const prev = out[out.length - 1]
    if (prev !== undefined && item <= prev) {
      errors.push(`${where}[${i}]: slugs must be strictly sorted and unique ("${item}" after "${prev}")`)
      continue
    }
    out.push(item)
  }
  return out
}

function parseResearchSummaries(raw: unknown, where: string, errors: string[]): ResearchLedgerSummary[] {
  if (!isUnknownArray(raw)) {
    errors.push(`${where}: expected an array`)
    return []
  }
  const out: ResearchLedgerSummary[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i]
    const itemWhere = `${where}[${i}]`
    if (!isRecord(item)) {
      errors.push(`${itemWhere}: expected an object`)
      continue
    }
    errors.push(...checkKeys(item, itemWhere, ['slug', 'archivedDate', 'summary'], ['slug', 'summary']))
    const slug = item.slug
    const archivedDate = item.archivedDate
    const summary = item.summary
    if (!isSafeSlug(slug)) {
      errors.push(`${itemWhere}.slug: invalid slug ${JSON.stringify(slug)}`)
      continue
    }
    const prev = out[out.length - 1]
    if (prev !== undefined && slug <= prev.slug) {
      errors.push(`${itemWhere}.slug: entries must be sorted by unique slug ("${slug}" after "${prev.slug}")`)
    }
    if (archivedDate !== undefined && (typeof archivedDate !== 'string' || !isValidCalendarDate(archivedDate))) {
      errors.push(`${itemWhere}.archivedDate: expected YYYY-MM-DD calendar date (got ${JSON.stringify(archivedDate)})`)
    }
    if (typeof summary !== 'string' || summary.trim() === '') {
      errors.push(`${itemWhere}.summary: expected a non-empty summary string`)
    }
    out.push({
      slug,
      ...(typeof archivedDate === 'string' && isValidCalendarDate(archivedDate) ? { archivedDate } : {}),
      summary: typeof summary === 'string' ? summary.trim() : '',
    })
  }
  return out
}

function parseEpochRecord(raw: unknown, index: number, errors: string[]): BacklogArchiveEpoch | undefined {
  const where = `${LEDGER_REL_PATH}.epochs[${index}]`
  if (!isRecord(raw)) {
    errors.push(`${where}: expected an object`)
    return undefined
  }
  errors.push(...checkKeys(
    raw,
    where,
    ['id', 'date', 'parentSha', 'counts', 'bugIntervals', 'settledIssues', 'researchSummaries'],
  ))
  const id = typeof raw.id === 'string' ? raw.id : ''
  if (!EPOCH_ID_RE.test(id)) {
    errors.push(`${where}.id: expected /^epoch-\\d{3,}$/ (got ${JSON.stringify(raw.id)})`)
  }
  const date = typeof raw.date === 'string' ? raw.date : ''
  if (!isValidCalendarDate(date)) {
    errors.push(`${where}.date: expected YYYY-MM-DD calendar date (got ${JSON.stringify(raw.date)})`)
  }
  const parentSha = typeof raw.parentSha === 'string' ? raw.parentSha : ''
  if (!SHA40_RE.test(parentSha)) {
    errors.push(`${where}.parentSha: expected 40-char lowercase git SHA (got ${JSON.stringify(raw.parentSha)})`)
  }
  const bugIntervals = parseIntervalsField(raw.bugIntervals, `${where}.bugIntervals`, errors)
  const settledIssues = parseSortedSlugArray(raw.settledIssues, `${where}.settledIssues`, errors)
  const researchSummaries = parseResearchSummaries(raw.researchSummaries, `${where}.researchSummaries`, errors)

  let counts = { fixed_bugs: 0, settled_issues: 0, research: 0 }
  if (!isRecord(raw.counts)) {
    errors.push(`${where}.counts: expected an object`)
  } else {
    errors.push(...checkKeys(raw.counts, `${where}.counts`, ['fixed_bugs', 'settled_issues', 'research']))
    const fb = raw.counts.fixed_bugs
    const si = raw.counts.settled_issues
    const rs = raw.counts.research
    if (typeof fb !== 'number' || !Number.isSafeInteger(fb) || fb !== countBugIntervals(bugIntervals)) {
      errors.push(`${where}.counts.fixed_bugs: expected ${countBugIntervals(bugIntervals)}, got ${String(fb)}`)
    }
    if (typeof si !== 'number' || !Number.isSafeInteger(si) || si !== settledIssues.length) {
      errors.push(`${where}.counts.settled_issues: expected ${settledIssues.length}, got ${String(si)}`)
    }
    if (typeof rs !== 'number' || !Number.isSafeInteger(rs) || rs !== researchSummaries.length) {
      errors.push(`${where}.counts.research: expected ${researchSummaries.length}, got ${String(rs)}`)
    }
    counts = {
      fixed_bugs: countBugIntervals(bugIntervals),
      settled_issues: settledIssues.length,
      research: researchSummaries.length,
    }
  }

  return { id, date, parentSha, counts, bugIntervals, settledIssues, researchSummaries }
}

/**
 * Parse and strictly validate `_backlog/_archive/ledger.json` against schema v1 and
 * cross-field invariants (monotonic watermark, non-overlapping epochs, exact union parity).
 */
export function parseBacklogArchiveLedger(raw: string): ParsedBacklogLedger {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { errors: [`${LEDGER_REL_PATH}: invalid JSON (${msg})`] }
  }
  if (!isRecord(value)) return { errors: [`${LEDGER_REL_PATH}: expected a JSON object`] }

  const errors: string[] = checkKeys(value, LEDGER_REL_PATH, ['version', 'watermark', 'prunedIds', 'epochs'])
  if (value.version !== 1) errors.push(`${LEDGER_REL_PATH}: unsupported version ${JSON.stringify(value.version)} (expected 1)`)

  let maxPrunedBugId = 0
  if (!isRecord(value.watermark)) {
    errors.push(`${LEDGER_REL_PATH}.watermark: expected an object`)
  } else {
    errors.push(...checkKeys(value.watermark, `${LEDGER_REL_PATH}.watermark`, ['maxPrunedBugId']))
    const floor = value.watermark.maxPrunedBugId
    if (typeof floor !== 'number' || !Number.isSafeInteger(floor) || floor < 0) {
      errors.push(`${LEDGER_REL_PATH}.watermark.maxPrunedBugId: expected non-negative integer`)
    } else {
      maxPrunedBugId = floor
    }
  }

  let prunedBugs: BugInterval[] = []
  let prunedIssues: string[] = []
  let prunedResearch: string[] = []
  if (!isRecord(value.prunedIds)) {
    errors.push(`${LEDGER_REL_PATH}.prunedIds: expected an object`)
  } else {
    errors.push(...checkKeys(value.prunedIds, `${LEDGER_REL_PATH}.prunedIds`, ['fixed_bugs', 'settled_issues', 'research']))
    prunedBugs = parseIntervalsField(value.prunedIds.fixed_bugs, `${LEDGER_REL_PATH}.prunedIds.fixed_bugs`, errors)
    prunedIssues = parseSortedSlugArray(value.prunedIds.settled_issues, `${LEDGER_REL_PATH}.prunedIds.settled_issues`, errors)
    prunedResearch = parseSortedSlugArray(value.prunedIds.research, `${LEDGER_REL_PATH}.prunedIds.research`, errors)
  }

  const maxIntervalId = maxBugIdInIntervals(prunedBugs)
  if (maxPrunedBugId < maxIntervalId) {
    errors.push(`${LEDGER_REL_PATH}.watermark.maxPrunedBugId (${maxPrunedBugId}) cannot be below highest pruned bug id (${maxIntervalId})`)
  }

  const epochs: BacklogArchiveEpoch[] = []
  if (!isUnknownArray(value.epochs)) {
    errors.push(`${LEDGER_REL_PATH}.epochs: expected an array`)
  } else {
    const seenEpochIds = new Set<string>()
    let seenBugs: BugInterval[] = []
    const seenIssues = new Set<string>()
    const seenResearch = new Set<string>()

    for (let i = 0; i < value.epochs.length; i += 1) {
      const parsedEpoch = parseEpochRecord(value.epochs[i], i, errors)
      if (parsedEpoch === undefined) continue
      if (parsedEpoch.id !== '' && seenEpochIds.has(parsedEpoch.id)) {
        errors.push(`${LEDGER_REL_PATH}.epochs[${i}]: duplicate epoch id "${parsedEpoch.id}"`)
      }
      seenEpochIds.add(parsedEpoch.id)

      const bugDupes = findOverlappingBugIds(seenBugs, parsedEpoch.bugIntervals)
      if (bugDupes.length > 0) {
        errors.push(`${LEDGER_REL_PATH}.epochs[${i}]: BUG-${bugDupes[0]} already pruned in an earlier epoch`)
      }
      seenBugs = normalizeBugIntervals([...seenBugs, ...parsedEpoch.bugIntervals])

      for (const stem of parsedEpoch.settledIssues) {
        if (seenIssues.has(stem)) errors.push(`${LEDGER_REL_PATH}.epochs[${i}]: settled issue "${stem}" pruned in multiple epochs`)
        seenIssues.add(stem)
      }
      for (const entry of parsedEpoch.researchSummaries) {
        if (seenResearch.has(entry.slug)) {
          errors.push(`${LEDGER_REL_PATH}.epochs[${i}]: research "${entry.slug}" pruned in multiple epochs`)
        }
        seenResearch.add(entry.slug)
      }
      epochs.push(parsedEpoch)
    }

    if (!intervalsEqual(seenBugs, prunedBugs)) {
      errors.push(`${LEDGER_REL_PATH}: prunedIds.fixed_bugs does not match the union of epochs[].bugIntervals`)
    }
    const sortedSeenIssues = [...seenIssues].sort()
    if (sortedSeenIssues.length !== prunedIssues.length || sortedSeenIssues.some((s, idx) => s !== prunedIssues[idx])) {
      errors.push(`${LEDGER_REL_PATH}: prunedIds.settled_issues does not match the union of epochs[].settledIssues`)
    }
    const sortedSeenResearch = [...seenResearch].sort()
    if (sortedSeenResearch.length !== prunedResearch.length || sortedSeenResearch.some((s, idx) => s !== prunedResearch[idx])) {
      errors.push(`${LEDGER_REL_PATH}: prunedIds.research does not match the union of epochs[].researchSummaries`)
    }
  }

  if (errors.length > 0) return { errors }
  return {
    errors: [],
    ledger: {
      version: 1,
      watermark: { maxPrunedBugId },
      prunedIds: { fixed_bugs: prunedBugs, settled_issues: prunedIssues, research: prunedResearch },
      epochs,
    },
  }
}

/**
 * Validate `_backlog/_archive/ledger.json` (when present) and enforce mutual exclusion
 * between pruned ledger entries and files still present on disk.
 */
export function backlogLedgerProblems(backlogRoot: string): BacklogLedgerCheckResult {
  const filePath = ledgerPathFor(backlogRoot)
  if (!existsSync(filePath)) return { errors: [], maxPrunedBugId: 0 }

  let parsed: ParsedBacklogLedger
  try {
    parsed = parseBacklogArchiveLedger(readFileSync(filePath, 'utf8'))
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { errors: [`${LEDGER_REL_PATH}: failed to read (${msg})`], maxPrunedBugId: 0 }
  }
  if (parsed.errors.length > 0 || parsed.ledger === undefined) {
    return { errors: [...parsed.errors], maxPrunedBugId: 0 }
  }

  const errors: string[] = []
  const { ledger } = parsed
  const bugDirs: ReadonlyArray<readonly [string, string]> = [
    ['_backlog/bugs', join(backlogRoot, 'bugs')],
    ['_backlog/_archive/fixed_bugs', join(backlogRoot, '_archive', 'fixed_bugs')],
    ['_backlog/_archive/suspended_bugs', join(backlogRoot, '_archive', 'suspended_bugs')],
  ]
  for (const [label, dir] of bugDirs) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir).sort()) {
      const bugId = parseBugIdFromFilename(name)
      if (bugId !== undefined && bugIntervalsContain(ledger.prunedIds.fixed_bugs, bugId)) {
        errors.push(`${LEDGER_REL_PATH}: pruned BUG-${bugId} still exists on disk at ${label}/${name}`)
      }
    }
  }

  const settledSet = new Set(ledger.prunedIds.settled_issues)
  const issueDirs: ReadonlyArray<readonly [string, string]> = [
    ['_backlog/issues', join(backlogRoot, 'issues')],
    ['_backlog/_archive/settled_issues', join(backlogRoot, '_archive', 'settled_issues')],
  ]
  for (const [label, dir] of issueDirs) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith('.md') || name === 'README.md') continue
      const stem = name.slice(0, -3)
      if (settledSet.has(stem)) {
        errors.push(`${LEDGER_REL_PATH}: pruned settled issue "${stem}" still exists on disk at ${label}/${name}`)
      }
    }
  }

  const researchSet = new Set(ledger.prunedIds.research)
  const researchDirs: ReadonlyArray<readonly [string, string]> = [
    ['_backlog/research', join(backlogRoot, 'research')],
    ['_backlog/_archive/research', join(backlogRoot, '_archive', 'research')],
  ]
  for (const [label, dir] of researchDirs) {
    if (!existsSync(dir)) continue
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (researchSet.has(entry.name)) {
        errors.push(`${LEDGER_REL_PATH}: pruned research topic "${entry.name}" still exists on disk at ${label}/${entry.name}/`)
      }
    }
  }

  return { errors, maxPrunedBugId: ledger.watermark.maxPrunedBugId, ledger }
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
