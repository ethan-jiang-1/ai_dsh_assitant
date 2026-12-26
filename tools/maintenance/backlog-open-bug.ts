#!/usr/bin/env node
/**
 * `pnpm backlog:open-bug` — single-entry opener for a new `_backlog/bugs/BUG-NNN-<slug>.md` card.
 *
 * Pairs with `tools/maintenance/backlog-close-bug.ts`:
 * - Reads `Next BUG ID` from `_backlog/bugs/README.md` and cross-checks active/archived dirs and
 *   read-only `_backlog/_archive/ledger.json` (`parseBacklogArchiveLedger`, never modifies ledger);
 * - Validates closed-set `severity` (`P0|P1|P2`), `source`, ASCII kebab `slug`, and non-empty
 *   registered `classes:` (matching `_backlog/ledgers/mistake-classes.md` or `未归类`);
 * - Writes the new card exclusively (`{ flag: 'wx' }`) and atomically updates `_backlog/bugs/README.md`.
 *
 * Usage:
 *   pnpm backlog:open-bug -- --severity P1 --source audit --classes M4,M8 --slug example-gap --title "一句话标题" [--dry-run]
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseBacklogArchiveLedger } from '../../checks/gates/backlog-ledger.ts'
import { UNCLASSIFIED } from './bug-card.ts'
import { readRegistry } from './mistake-classes.ts'

export type BugSeverity = 'P0' | 'P1' | 'P2'
export type BugSource = 'runtime' | 'e2e' | 'contract' | 'audit' | 'toolchain' | 'gate'

export interface OpenBugInput {
  readonly repoRoot: string
  readonly severity: BugSeverity
  readonly source: BugSource
  readonly classes: readonly string[]
  readonly slug: string
  readonly title: string
  readonly summary?: string
  readonly date?: string
  readonly dryRun?: boolean
}

export interface OpenBugResult {
  readonly bugId: string
  readonly number: number
  readonly fileName: string
  readonly filePath: string
  readonly dryRun: boolean
}

const VALID_SEVERITIES = new Set<string>(['P0', 'P1', 'P2'])
const VALID_SOURCES = new Set<string>(['runtime', 'e2e', 'contract', 'audit', 'toolchain', 'gate'])
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,64}$/u
const DATE_RE = /^\d{4}-\d\d-\d\d$/u
const BUG_FILE_RE = /^BUG-(\d+)-.+\.md$/u
const NEXT_ID_LINE_RE = /(\*\*下一个缺陷号\*\*：已分配到 BUG-)(\d+)(，Next BUG ID = )(\d+)(。)/u

function todayDate(): string {
  const now = new Date()
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${String(now.getFullYear())}-${mm}-${dd}`
}

function maxBugIdInDir(dir: string): number {
  if (!existsSync(dir)) return 0
  let max = 0
  for (const name of readdirSync(dir)) {
    const m = BUG_FILE_RE.exec(name)
    if (m?.[1] !== undefined) {
      const n = Number(m[1])
      if (Number.isSafeInteger(n) && n > max) max = n
    }
  }
  return max
}

function readMaxPrunedBugId(repoRoot: string): number {
  const ledgerPath = join(repoRoot, '_backlog', '_archive', 'ledger.json')
  if (!existsSync(ledgerPath)) return 0
  const parsed = parseBacklogArchiveLedger(readFileSync(ledgerPath, 'utf8'))
  if (parsed.ledger === undefined || parsed.errors.length > 0) {
    throw new Error(`_backlog/_archive/ledger.json is invalid: ${parsed.errors.join('; ') || 'malformed ledger'}`)
  }
  return parsed.ledger.watermark.maxPrunedBugId
}

function atomicWriteText(filePath: string, text: string): void {
  const temp = `${filePath}.tmp-${String(process.pid)}`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, filePath)
}

function insertActiveBugRow(readme: string, row: string): string {
  const marker = '## 活跃清单\n'
  const start = readme.indexOf(marker)
  if (start < 0) throw new Error('_backlog/bugs/README.md is missing "## 活跃清单".')
  const sep = '|---|---|---|---|---|'
  const sepIdx = readme.indexOf(sep, start)
  if (sepIdx < 0) throw new Error('_backlog/bugs/README.md active table header separator not found.')
  const lineEnd = readme.indexOf('\n', sepIdx)
  if (lineEnd < 0) throw new Error('_backlog/bugs/README.md malformed table header.')
  // Append right after the last existing table row so chronological order is preserved.
  const cursor = lineEnd + 1
  const lines = readme.slice(cursor).split('\n')
  let offset = 0
  for (const line of lines) {
    if (!line.startsWith('|')) break
    offset += line.length + 1
  }
  const insertAt = cursor + offset
  return `${readme.slice(0, insertAt)}${row}\n${readme.slice(insertAt)}`
}

/** Validate preconditions, allocate `Next BUG ID`, create card with `wx`, and update `bugs/README.md`. */
export function openBugCard(input: OpenBugInput): OpenBugResult {
  const root = resolve(input.repoRoot)
  if (!VALID_SEVERITIES.has(input.severity)) {
    throw new Error(`invalid severity "${input.severity}" (expected P0 | P1 | P2)`)
  }
  if (!VALID_SOURCES.has(input.source)) {
    throw new Error(`invalid source "${input.source}" (expected runtime | e2e | contract | audit | toolchain | gate)`)
  }
  if (!SLUG_RE.test(input.slug)) {
    throw new Error(`invalid slug "${input.slug}" (expected ASCII kebab-case matching ${SLUG_RE.source})`)
  }
  const title = input.title.trim()
  if (title === '') throw new Error('title is required')
  const date = input.date ?? todayDate()
  if (!DATE_RE.test(date)) throw new Error(`invalid date "${date}" (expected YYYY-MM-DD)`)

  const registryPath = join(root, '_backlog', 'ledgers', 'mistake-classes.md')
  const knownClasses = new Set<string>([UNCLASSIFIED, ...readRegistry(registryPath).map(c => c.id)])
  const cleanClasses = [...new Set(input.classes.map(c => c.trim()).filter(c => c !== ''))]
  if (cleanClasses.length === 0) {
    throw new Error('classes is required (at least one registered mistake class like M4, or 未归类)')
  }
  const unknown = cleanClasses.filter(c => !knownClasses.has(c))
  if (unknown.length > 0) {
    throw new Error(`unknown mistake class(es): ${unknown.join(', ')}`)
  }

  const bugsDir = join(root, '_backlog', 'bugs')
  const readmePath = join(bugsDir, 'README.md')
  const readme = readFileSync(readmePath, 'utf8')
  const idMatch = NEXT_ID_LINE_RE.exec(readme)
  if (idMatch === null) {
    throw new Error('_backlog/bugs/README.md is missing the "下一个缺陷号 / Next BUG ID" line.')
  }
  const allocated = Number(idMatch[2])
  const nextId = Number(idMatch[4])
  if (!Number.isSafeInteger(allocated) || !Number.isSafeInteger(nextId) || nextId !== allocated + 1) {
    throw new Error(`_backlog/bugs/README.md Next BUG ID (${String(nextId)}) does not equal allocated (${String(allocated)}) + 1.`)
  }

  const maxExisting = Math.max(
    maxBugIdInDir(bugsDir),
    maxBugIdInDir(join(root, '_backlog', '_archive', 'fixed_bugs')),
    maxBugIdInDir(join(root, '_backlog', '_archive', 'suspended_bugs')),
    readMaxPrunedBugId(root),
  )
  if (nextId <= maxExisting) {
    throw new Error(`Next BUG ID (${String(nextId)}) is not greater than max existing/archived ID (${String(maxExisting)}).`)
  }

  const bugId = `BUG-${String(nextId)}`
  const fileName = `${bugId}-${input.slug}.md`
  const filePath = join(bugsDir, fileName)
  if (existsSync(filePath)) {
    throw new Error(`refusing to overwrite existing card: ${filePath}`)
  }

  const cardBody = [
    '---',
    'status: 排查中',
    `severity: ${input.severity}`,
    `opened: ${date}`,
    `source: ${input.source}`,
    `classes: [${cleanClasses.join(', ')}]`,
    '---',
    '',
    `# ${bugId}：${title}`,
    '',
    `> 严重级别：${input.severity}｜发现：${date}（${input.source}）｜状态：排查中`,
    '',
    '## 抓法',
    '- 待补（记录具体命令、合同对照或复现途径）。',
    '',
    '## 最早可拦截层',
    `- 层：${input.source === 'e2e' ? '待判（core spec / host / client happy-dom / in-process boot / 只能 E2E）' : '—'}`,
    '',
    '## 现象与现场证据',
    '- 待补（只写实际读过或跑过的证据）。',
    '',
    '## 根因（读码确认 / 假设）',
    '- 待补。',
    '',
    '## 复现',
    '1. 待补。',
    '',
    '## 修复方案（候选，未选定）',
    '- 方案 A：待补（代价：待评估）。',
    '- 方案 B：待补（代价：待评估）。',
    '',
  ].join('\n')

  const oneLiner = (input.summary?.trim() || title).replace(/\|/gu, '\\|')
  const tableRow = `| [${bugId}](${fileName}) | ${input.severity} | ${input.source} | 排查中 | ${oneLiner} |`
  const updatedReadme = insertActiveBugRow(
    readme.replace(NEXT_ID_LINE_RE, `$1${String(nextId)}$3${String(nextId + 1)}$5`),
    tableRow,
  )

  if (input.dryRun !== true) {
    writeFileSync(filePath, cardBody, { encoding: 'utf8', flag: 'wx' })
    atomicWriteText(readmePath, updatedReadme)
  }

  return {
    bugId,
    number: nextId,
    fileName,
    filePath,
    dryRun: input.dryRun === true,
  }
}

function main(): void {
  const args = process.argv.slice(2).filter(a => a !== '--')
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('usage: pnpm backlog:open-bug -- --severity P0|P1|P2 --source runtime|e2e|contract|audit|toolchain|gate --classes M4,M8 --slug kebab-slug --title "标题" [--summary "一句话"] [--date YYYY-MM-DD] [--dry-run]')
    process.exit(0)
  }
  let severity = ''
  let source = ''
  let classesRaw = ''
  let slug = ''
  let title = ''
  let summary: string | undefined
  let date: string | undefined
  let dryRun = false
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!
    if (arg === '--dry-run') { dryRun = true; continue }
    if (arg === '--severity') { severity = args[++i] ?? ''; continue }
    if (arg === '--source') { source = args[++i] ?? ''; continue }
    if (arg === '--classes') { classesRaw = args[++i] ?? ''; continue }
    if (arg === '--slug') { slug = args[++i] ?? ''; continue }
    if (arg === '--title') { title = args[++i] ?? ''; continue }
    if (arg === '--summary') { summary = args[++i]; continue }
    if (arg === '--date') { date = args[++i]; continue }
    console.error(`backlog:open-bug: unknown argument "${arg}"`)
    process.exit(2)
  }

  try {
    const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
    const res = openBugCard({
      repoRoot,
      severity: severity as BugSeverity,
      source: source as BugSource,
      classes: classesRaw.split(','),
      slug,
      title,
      ...(summary !== undefined ? { summary } : {}),
      ...(date !== undefined ? { date } : {}),
      dryRun,
    })
    console.log(`${res.dryRun ? '[dry-run] would open' : 'opened'} ${res.bugId} -> _backlog/bugs/${res.fileName}`)
  } catch (error) {
    console.error(`backlog:open-bug: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
