#!/usr/bin/env node
/**
 * `pnpm backlog:close-bug -- BUG-NNN` — single-entry closeout for a bug card.
 *
 * The 2026-12-20 Round-1 retro found nine archived S1 cards whose frontmatter still said
 * `修复就绪` after a hand-run batch script only rewrote the visible status line. The defect was
 * the pair of hand edits, not a missing prose rule. This command validates the preconditions
 * first, then changes the frontmatter + status line, moves the card, and updates both indexes
 * in one operation. `git mv`-equivalent name retention is deliberate: the slug is the identity.
 *
 * Usage (from repo root, after moving a card to `修复落地` and recording 审查/去向):
 *   pnpm backlog:close-bug -- BUG-714 --date 2026-12-20
 *   pnpm backlog:close-bug -- BUG-714 --dry-run
 *
 * Exit: 0 = closed (or already archived); 1 = validation/IO problem; 2 = bad usage.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cardClasses, UNCLASSIFIED } from './bug-card.ts'
import { REGISTRY_WATERMARK, readRegistry } from './mistake-classes.ts'

export interface CloseBugInput {
  readonly repoRoot: string
  readonly bugId: string
  /** YYYY-MM-DD; defaults to the local calendar date. */
  readonly date?: string
  readonly dryRun?: boolean
}

export interface CloseBugResult {
  readonly changed: boolean
  readonly alreadyArchived: boolean
  readonly from: string
  readonly to: string
}

const DATE_RE = /^\d{4}-\d\d-\d\d$/u

function today(): string {
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${mm}-${dd}`
}

function readText(path: string): string {
  return readFileSync(path, 'utf8')
}

function atomicWrite(path: string, text: string): void {
  const temp = `${path}.tmp-${String(process.pid)}`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, path)
}

function statusLine(text: string): string | undefined {
  return text.split('\n').find(line => line.startsWith('> ') && line.includes('状态：'))
}

/**
 * Mistake classes whose defect is a state/timing failure, so a `时序` axis answered "not
 * applicable" is a contradiction rather than a judgement call. R6 answered it that way on 56 of 73
 * cards while concurrency defects kept arriving.
 */
const TIMING_SENSITIVE_CLASSES = new Set(['M7', 'M9'])

/** The `## 修好定义` body, comments stripped. */
function fixedDefinitionBody(text: string): string {
  const start = text.indexOf('## 修好定义\n')
  if (start < 0) return ''
  const bodyStart = start + '## 修好定义\n'.length
  const next = text.indexOf('\n## ', bodyStart)
  return text.slice(bodyStart, next < 0 ? undefined : next).replace(/<!--[\s\S]*?-->/gu, '')
}

/**
 * The fifth axis: why the next layer up could not have prevented this. Its absence is how a fix
 * lands as a local patch while the class keeps recurring.
 */
function hasEscalationAxis(body: string): boolean {
  const match = /^\s*[-*]\s*(?:升维|为什么更高一层行不通)[^\n]*/mu.exec(body)
  if (match === null) return false
  const value = match[0].replace(/^\s*[-*]\s*(?:升维|为什么更高一层行不通)\s*[:：]?\s*/u, '')
  return value.replace(/[\s.。—–-]/gu, '').length > 0
}

/** True when the `时序` axis is answered with an exemption rather than a test id or a reason. */
function timingAxisExempted(body: string): boolean {
  const match = /^\s*[-*]\s*时序\s*[:：]\s*([^\n]*)$/mu.exec(body)
  if (match === null) return false
  return /不适用|无(?:适用)?|N\/A|不涉及/iu.test(match[1] ?? '')
}

function hasNonEmptySection(text: string, heading: string): boolean {
  const start = text.indexOf(`${heading}\n`)
  if (start < 0) return false
  const bodyStart = start + heading.length + 1
  const next = text.indexOf('\n## ', bodyStart)
  const body = text.slice(bodyStart, next < 0 ? undefined : next)
  const stripped = body.replace(/<!--[\s\S]*?-->/gu, '').replace(/[\s-]/gu, '')
  return stripped.length > 0
}

/** Default mistake-class circuit breaker threshold (overridden per class from `_backlog/ledgers/mistake-classes.md`). */
export const CIRCUIT_BREAKER_THRESHOLD = 3

const REFACTOR_EXEMPTION_RE = /^(?:无|不适用|无适用|N\/A|不涉及|暂无|none)(?=$|[\s(（，,。.;；:：—–-])/iu

/** True when `## 修好定义` records at least one non-exempt L1 structural refactor declaration. */
function hasStructuralRefactorDeclaration(body: string): boolean {
  const re = /^\s*[-*]\s*(?:L1重构|L1-Refactor|结构根治)\s*[:：]?\s*([^\n]*)$/gimu
  for (const match of body.matchAll(re)) {
    const raw = (match[1] ?? '').trim()
    if (raw === '' || REFACTOR_EXEMPTION_RE.test(raw)) continue
    if (raw.replace(/[\s.。—–-]/gu, '').length > 0) return true
  }
  return false
}

/**
 * Pure circuit-breaker check: once a mistake class hits its registry threshold (default 3)
 * in post-watermark cards (excluding `未归类`), closing another card in the same class requires an
 * explicit non-exempt `- L1重构：` / `- 结构根治：` declaration in `## 修好定义` (M13).
 */
export function checkCircuitBreakerForCloseout(input: {
  readonly classes: readonly string[]
  readonly definition: string
  readonly priorCountsByClass: Readonly<Record<string, number>>
  readonly threshold?: number
  readonly thresholdsByClass?: Readonly<Record<string, number>>
}): string | undefined {
  const defaultThreshold = input.threshold ?? CIRCUIT_BREAKER_THRESHOLD
  const uniqueClasses = [...new Set(input.classes)]
  const tripped = uniqueClasses.filter((cls) => {
    if (cls === UNCLASSIFIED) return false
    const limit = input.thresholdsByClass?.[cls] ?? defaultThreshold
    return (input.priorCountsByClass[cls] ?? 0) + 1 >= limit
  })
  if (tripped.length === 0) return undefined
  if (hasStructuralRefactorDeclaration(input.definition)) return undefined
  const detail = tripped
    .map(cls => `${cls} (threshold ${String(input.thresholdsByClass?.[cls] ?? defaultThreshold)})`)
    .join(', ')
  return (
    `circuit breaker tripped for class(es) ${detail} — `
    + 'stop adding local patches: perform an L1 structural refactor and record '
    + '`- L1重构：<how the class was eliminated structurally>` in `## 修好定义` '
    + '(see _backlog/ledgers/mistake-classes.md)'
  )
}

function collectPostWatermarkClassCounts(
  bugsDir: string,
  archiveDir: string,
  excludeBugId: string,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const dir of [bugsDir, archiveDir]) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const m = /^BUG-(\d+)-.+\.md$/u.exec(name)
      if (m === null) continue
      const num = Number(m[1])
      if (num <= REGISTRY_WATERMARK) continue
      if (`BUG-${String(num)}` === excludeBugId) continue
      const uniqueCls = [...new Set(cardClasses(readText(join(dir, name))) ?? [])]
      for (const c of uniqueCls) counts[c] = (counts[c] ?? 0) + 1
    }
  }
  return counts
}

function loadRegistryBreakerThresholds(repoRoot: string): Record<string, number> | undefined {
  const registryPath = join(repoRoot, '_backlog', 'ledgers', 'mistake-classes.md')
  if (!existsSync(registryPath)) return undefined
  const entries = readRegistry(registryPath)
  if (entries.length === 0) return undefined
  return Object.fromEntries(entries.map(entry => [entry.id, entry.breaker]))
}

/** Update the frontmatter status (the authority) and its status-line mirror together. */
export function closeBugMarkdown(
  text: string,
  options: {
    readonly priorCountsByClass?: Readonly<Record<string, number>>
    readonly threshold?: number
    readonly thresholdsByClass?: Readonly<Record<string, number>>
  } = {},
): string {
  if (!/^---\n[\s\S]*?\n---\n/u.test(text)) throw new Error('bug card has no frontmatter')
  const frontmatter = /^---\n([\s\S]*?)\n---\n/u.exec(text)?.[0]
  if (frontmatter === undefined) throw new Error('bug card has no frontmatter')
  if (!/^status: 修复落地$/mu.test(frontmatter)) {
    throw new Error('bug card must be in status 修复落地 before closeout')
  }
  const line = statusLine(text)
  if (line === undefined) throw new Error('bug card has no `> … 状态：` status line')
  if (!line.includes('审查：')) throw new Error('status line must record `审查：` before closeout')
  if (!line.includes('去向：')) throw new Error('status line must record `去向：` before closeout')
  if (!hasNonEmptySection(text, '## 修好定义')) throw new Error('`## 修好定义` must be non-empty before closeout')

  const definition = fixedDefinitionBody(text)
  const classes = cardClasses(text)
  if (classes === undefined || classes.length === 0) {
    throw new Error('frontmatter must declare `classes: [M<n>, …]` (or `未归类`) — see _backlog/ledgers/mistake-classes.md')
  }
  if (!hasEscalationAxis(definition)) {
    throw new Error('`## 修好定义` must answer the fifth axis `- 升维：为什么更高一层行不通` — a fix that cannot say why a higher layer could not have prevented it is a local patch')
  }
  const timingSensitive = classes.some(id => TIMING_SENSITIVE_CLASSES.has(id))
  if (timingSensitive && timingAxisExempted(definition)) {
    throw new Error(`this card is class ${classes.join('/')}, so \`时序\` may not be answered "不适用" — name the it() id or the concrete reason`)
  }
  if (options.priorCountsByClass !== undefined) {
    const breakerErr = checkCircuitBreakerForCloseout({
      classes,
      definition,
      priorCountsByClass: options.priorCountsByClass,
      ...(options.threshold !== undefined ? { threshold: options.threshold } : {}),
      ...(options.thresholdsByClass !== undefined ? { thresholdsByClass: options.thresholdsByClass } : {}),
    })
    if (breakerErr !== undefined) throw new Error(breakerErr)
  }

  const withFrontmatter = text.replace(/^status: 修复落地$/mu, 'status: 已修')
  const nextLine = line.replace('状态：修复落地', '状态：已修')
  return withFrontmatter.replace(line, nextLine)
}

interface IndexUpdate { readonly next: string; readonly row: string; readonly summary: string }

function updateActiveIndex(text: string, bugId: string): IndexUpdate {
  const lines = text.split('\n')
  const rowIndex = lines.findIndex(line => new RegExp(`^\\| \\[${bugId}\\]\\(`).test(line))
  if (rowIndex < 0) throw new Error(`active bug index has no row for ${bugId}`)
  const row = lines[rowIndex] ?? ''
  const cells = row.split('|').map(c => c.trim())
  const summary = (cells[5] ?? '').replace(/\s+/gu, ' ').trim()
  if (summary === '') throw new Error(`active bug index row for ${bugId} has no summary cell`)
  lines.splice(rowIndex, 1)
  return { next: lines.join('\n'), row, summary }
}

function appendArchiveRow(text: string, row: string): string {
  const lines = text.split('\n')
  const header = lines.findIndex(line => /^\|\s*Bug\s*\|/u.test(line))
  if (header < 0) throw new Error('archive fixed_bugs index has no `| Bug |` table')
  let end = header + 2
  while (end < lines.length && (lines[end] ?? '').startsWith('|')) end += 1
  lines.splice(end, 0, row)
  return lines.join('\n')
}

/**
 * Close one active bug card. All validation happens before the first write; the card content is
 * updated and the file is renamed; the two READMEs are rewritten in the same call.
 */
export function closeBug(input: CloseBugInput): CloseBugResult {
  const { repoRoot, bugId } = input
  if (!/^BUG-\d+$/u.test(bugId)) throw new Error(`invalid bug id: ${bugId}`)
  const date = input.date ?? today()
  if (!DATE_RE.test(date)) throw new Error(`invalid date (want YYYY-MM-DD): ${date}`)
  const bugsDir = join(repoRoot, '_backlog', 'bugs')
  const archiveDir = join(repoRoot, '_backlog', '_archive', 'fixed_bugs')
  const active = readdirSync(bugsDir).filter(name => name.startsWith(`${bugId}-`) && name.endsWith('.md'))
  if (active.length > 1) throw new Error(`multiple active cards for ${bugId}`)
  if (active.length === 0) {
    const archived = readdirSync(archiveDir).filter(name => name.startsWith(`${bugId}-`) && name.endsWith('.md'))
    if (archived.length === 1) {
      return { changed: false, alreadyArchived: true, from: join(bugsDir, archived[0]!), to: join(archiveDir, archived[0]!) }
    }
    throw new Error(`no active or archived bug card found for ${bugId}`)
  }
  const fileName = active[0]!
  const from = join(bugsDir, fileName)
  const to = join(archiveDir, fileName)
  if (existsSync(to)) throw new Error(`archive target already exists: ${to}`)

  const bugNum = Number(bugId.slice(4))
  const closeOptions = bugNum > REGISTRY_WATERMARK
    ? {
      priorCountsByClass: collectPostWatermarkClassCounts(bugsDir, archiveDir, bugId),
      ...(loadRegistryBreakerThresholds(repoRoot) !== undefined
        ? { thresholdsByClass: loadRegistryBreakerThresholds(repoRoot) }
        : {}),
    }
    : {}
  const archivedText = closeBugMarkdown(readText(from), closeOptions)
  const activeIndex = join(bugsDir, 'README.md')
  const archiveIndex = join(archiveDir, 'README.md')
  const updatedActiveIndex = updateActiveIndex(readText(activeIndex), bugId)
  const archiveRow = `| [${bugId}](${fileName}) | ${updatedActiveIndex.summary} | ${date} |`
  const nextArchiveIndex = appendArchiveRow(readText(archiveIndex), archiveRow)

  if (input.dryRun === true) return { changed: false, alreadyArchived: false, from, to }

  atomicWrite(from, archivedText)
  renameSync(from, to)
  atomicWrite(activeIndex, updatedActiveIndex.next)
  atomicWrite(archiveIndex, nextArchiveIndex)
  return { changed: true, alreadyArchived: false, from, to }
}

function main(): number {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    console.log('usage: pnpm backlog:close-bug -- BUG-NNN [--date YYYY-MM-DD] [--dry-run]')
    return 0
  }
  const dryRun = args.includes('--dry-run')
  const filtered = args.filter(arg => arg !== '--dry-run')
  const dateIndex = filtered.indexOf('--date')
  const date = dateIndex >= 0 ? filtered[dateIndex + 1] : undefined
  const bugId = filtered.find(arg => /^BUG-\d+$/u.test(arg))
  if (bugId === undefined || (dateIndex >= 0 && date === undefined)) {
    console.error('usage: pnpm backlog:close-bug -- BUG-NNN [--date YYYY-MM-DD] [--dry-run]')
    return 2
  }
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
  try {
    const res = closeBug({ repoRoot, bugId, ...(date !== undefined ? { date } : {}), dryRun })
    console.log(res.changed ? `closed ${bugId}: ${res.from} -> ${res.to}` : res.alreadyArchived ? `${bugId} is already archived` : `dry-run ${bugId}: ${res.from} -> ${res.to}`)
    return 0
  } catch (error) {
    console.error(`backlog:close-bug: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main())
}
