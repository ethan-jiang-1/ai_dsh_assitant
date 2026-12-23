#!/usr/bin/env node
/**
 * `pnpm rule:enforcement` — audit `_backlog/ledgers/rule-enforcement.md` against the two iron rules that
 * make the table worth keeping.
 *
 * The table exists so that "this rule failed again" becomes a mechanical action rather than a
 * polite reflection. Two rules do that work:
 *
 * 1. a rule whose enforcement column says `无` **and** which has recorded recurrences must be
 *    upgraded or deleted — rewriting the prose more forcefully is explicitly not an option;
 * 2. a rule that an enforcement layer has made impossible must be deleted from the table rather
 *    than left as a second source of truth.
 *
 * This command reports (1). It does not decide for you: which layer to upgrade to, and whether a
 * rule is genuinely dead, are architecture and product calls.
 *
 * Usage: `pnpm rule:enforcement [--json]`
 * Exit: 0 = no rule is both unenforced and recurring; 1 = at least one is.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface RuleRow {
  readonly section: string
  readonly rule: string
  readonly enforcement: string
  readonly layer: string
  readonly gap: string
  readonly line: number
}

export interface MustHandleRow {
  readonly rule: string
  readonly evidence: string
  readonly direction: string
  readonly line: number
}

export interface EnforcementReport {
  /** The `无强制且已翻车` section: rules that are both unenforced and already recurring. */
  readonly mustHandle: readonly MustHandleRow[]
  /** Rows whose enforcement is `无` and which the must-handle section does not name. */
  readonly unenforcedQuiet: readonly RuleRow[]
  /** Rows claiming an enforcement layer the table's own gap column says is partial. */
  readonly partial: readonly RuleRow[]
  readonly total: number
}

/** Parse the `## 无强制且已翻车 —— 必须处理` section, which is the authoritative must-handle list. */
export function parseMustHandle(text: string): MustHandleRow[] {
  const rows: MustHandleRow[] = []
  const lines = text.split('\n')
  let inside = false
  for (const [index, line] of lines.entries()) {
    if (/^##\s+无强制且已翻车/u.test(line)) { inside = true; continue }
    if (inside && /^##\s+/u.test(line)) break
    if (!inside || !line.startsWith('|') || !line.endsWith('|')) continue
    const cells = line.slice(1, -1).split('|').map(plain)
    if (cells.length !== 3) continue
    const [rule, evidence, direction] = cells as [string, string, string]
    if (rule === '' || /^[-: ]+$/u.test(rule) || rule === '规则') continue
    rows.push({ rule, evidence, direction, line: index + 1 })
  }
  return rows
}

const UNENFORCED = /^(?:无|—|-)$/u
/** Strip the emphasis and code markers that wrap a cell value in Markdown. */
function plain(cell: string): string {
  return cell.replace(/\*\*/gu, '').replace(/`/gu, '').trim()
}

/**
 * Parse the rule tables.
 *
 * Two shapes appear: the numbered hard-rule table carries a leading `#` column, the contract tables
 * do not. Detect the ordinal rather than hard-coding a column count, and skip the layer legend and
 * the enforcement-layer table, which are not rule rows.
 */
export function parseRuleTable(text: string): RuleRow[] {
  const rows: RuleRow[] = []
  let section = ''
  for (const [index, line] of text.split('\n').entries()) {
    const heading = /^##\s+(.+)$/u.exec(line)
    if (heading !== null) {
      section = heading[1]!.trim()
      continue
    }
    if (!line.startsWith('|') || !line.endsWith('|')) continue
    const cells = line.slice(1, -1).split('|').map(plain)
    if (cells.length !== 4 && cells.length !== 5) continue
    const hasOrdinal = cells.length === 5
    const rule = hasOrdinal ? cells[1]! : cells[0]!
    const enforcement = hasOrdinal ? cells[2]! : cells[1]!
    const layer = hasOrdinal ? cells[3]! : cells[2]!
    const gap = hasOrdinal ? cells[4]! : cells[3]!
    if (rule === '' || /^[-: ]+$/u.test(rule)) continue
    // Header rows and the two legend tables (`强制层`, `本轮新增的强制器`) are not rule rows.
    if (rule === '规则' || rule === '条文' || rule === '层' || rule === '强制器') continue
    if (section.startsWith('强制层') || section.startsWith('本轮新增')) continue
    rows.push({ section, rule, enforcement, layer, gap, line: index + 1 })
  }
  return rows
}

export function auditRuleEnforcement(tablePath: string): EnforcementReport {
  const text = readFileSync(tablePath, 'utf8')
  const rows = parseRuleTable(text)
  const mustHandle = parseMustHandle(text)
  const mustHandleRules = new Set(mustHandle.map(row => row.rule))
  const unenforcedQuiet: RuleRow[] = []
  const partial: RuleRow[] = []
  for (const row of rows) {
    if (UNENFORCED.test(row.enforcement)) {
      // A rule the must-handle section already names is not "quiet" — it is on the list.
      if (!mustHandleRules.has(row.rule)) unenforcedQuiet.push(row)
      continue
    }
    if (/部分|partial/iu.test(row.enforcement) || /部分/u.test(row.layer)) partial.push(row)
  }
  return { mustHandle, unenforcedQuiet, partial, total: rows.length }
}

function main(): number {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) {
    console.log('usage: pnpm rule:enforcement [--json]')
    return 0
  }
  const unknown = args.filter(arg => arg !== '--json')
  if (unknown.length > 0) {
    console.error(`rule:enforcement: unknown argument(s): ${unknown.join(', ')}`)
    return 2
  }
  const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const report = auditRuleEnforcement(join(repoRoot, '_backlog', 'ledgers', 'rule-enforcement.md'))

  if (args.includes('--json')) {
    console.log(JSON.stringify({
      total: report.total,
      mustHandle: report.mustHandle.map(row => ({ line: row.line, rule: row.rule, evidence: row.evidence })),
      unenforcedQuiet: report.unenforcedQuiet.map(row => ({ line: row.line, rule: row.rule })),
      partial: report.partial.map(row => ({ line: row.line, rule: row.rule })),
    }, null, 2))
  } else {
    console.log(`rule:enforcement: ${report.total} rules · ${report.mustHandle.length} unenforced-and-recurring · ${report.unenforcedQuiet.length} unenforced-quiet · ${report.partial.length} partial`)
    for (const row of report.mustHandle) {
      console.error(`MUST HANDLE  ${row.rule}`)
      console.error(`             复发证据：${row.evidence}`)
      console.error(`             建议方向：${row.direction}`)
      console.error('             Upgrade it to a higher layer or delete it. Rewriting the prose more forcefully is not an option.')
    }
  }
  return report.mustHandle.length > 0 ? 1 : 0
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main())
}
