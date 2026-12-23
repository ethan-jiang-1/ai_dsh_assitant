#!/usr/bin/env node
/**
 * `pnpm backlog:gc` —— `_backlog/_archive/` 三层物理代谢与分池 GC（L0 / L1 / L2）。
 *
 * 规矩：
 *   - 永不触碰 `_backlog/{issues,bugs,research}/` 活跃三池，也不触碰 `notes/`；
 *   - 豁免 `_backlog/_archive/{suspended_bugs,suspended_issues}/` 未闭环挂起双池；
 *   - `fixed_bugs/` 按 BUG 编号倒序保留热窗（默认 60 张）；`settled_issues/` 按文件名倒序保留热窗（默认 30 张）；
 *     `research/` 默认不动，仅显式带 `--include-research` 时按归档后天数（默认 30 天）出树；
 *   - Fail-closed 活引用置顶：凡被活跃文档、`_backlog/triggers.md` 或活跃卡引用的归档卡/研究目录自动保留；
 *   - `--apply` 前校验 `_backlog/_archive/` Git 洁净，记录切分前父提交 `parentSha` 至 `_backlog/_archive/ledger.json`，
 *     并原子更新子池 `README.md`（仅列 L0 盘上文件，附冷史指针）。
 *
 * 用法（仓根）：
 *   pnpm backlog:gc                                       # 默认 dry-run，不写盘
 *   pnpm backlog:gc -- --apply                            # 执行 fixed_bugs + settled_issues GC
 *   pnpm backlog:gc -- --apply --include-research         # 连同超过 30 天的研究专题一起出树
 *   pnpm backlog:gc -- --pool fixed_bugs [--apply]        # 仅指定子池
 * 退出码：0 = 正常；1 = --apply 被安全守卫拒绝；2 = 参数错。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  emptyBacklogArchiveLedger,
  findEpochForBugId,
  findEpochForResearch,
  findEpochForSettledIssue,
  isValidCalendarDate,
  ledgerPathFor,
  maxBugIdInIntervals,
  mergeBugIntervals,
  parseBacklogArchiveLedger,
  parseBugIdFromFilename,
  renderBacklogArchiveLedger,
  type BacklogArchiveEpoch,
  type BacklogArchiveLedger,
  type ResearchLedgerSummary,
} from '../../checks/gates/backlog-ledger.ts'
import {
  extractInlineCodeSpans,
  extractMarkdownLinks,
  hasUriScheme,
  parseMarkdownTables,
} from '../../checks/gates/markdown.ts'
import { frontmatterBlock } from '../../checks/gates/shared.ts'

export type BacklogPool = 'fixed_bugs' | 'settled_issues' | 'research'

export const ALL_GC_POOLS: readonly BacklogPool[] = ['fixed_bugs', 'settled_issues', 'research']
export const DEFAULT_KEEP_BUGS = 60
export const DEFAULT_KEEP_ISSUES = 30
export const DEFAULT_RESEARCH_DAYS = 30
export const SOFT_ARCHIVE_FILE_THRESHOLD = 250
export const SOFT_FIXED_BUGS_THRESHOLD = 120

export interface GitCommandResult {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}

/** Run git synchronously in `cwd` without invoking a shell. */
export function runGit(cwd: string, args: readonly string[]): GitCommandResult {
  const res = spawnSync('git', [...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return {
    status: res.status ?? 1,
    stdout: typeof res.stdout === 'string' ? res.stdout : '',
    stderr: typeof res.stderr === 'string' ? res.stderr : '',
  }
}

export function atomicWriteUtf8(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  writeFileSync(tmpPath, content, 'utf8')
  renameSync(tmpPath, filePath)
}

const SKIP_DIRS = new Set(['.git', 'node_modules', 'vendor', 'runtime', '_dist', 'tests'])

function collectLiveMarkdownFiles(repoRoot: string): string[] {
  const out: string[] = []
  const resolvedRoot = resolve(repoRoot)
  const visit = (dir: string, relDir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        if (rel === '_backlog/_archive' || rel === 'notes/archived') continue
        if (rel.startsWith('packages/') && entry.name === 'lib') continue
        visit(join(dir, entry.name), rel)
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(join(dir, entry.name))
      }
    }
  }
  visit(resolvedRoot, '')
  return out.sort()
}

function pinKeyFromArchiveRel(rel: string): string | undefined {
  const clean = rel.replace(/\/+$/, '')
  if (/[*?<>|{}]/.test(clean) || clean.includes('...') || clean.includes('…')) return undefined
  const cardMatch = /^(fixed_bugs|settled_issues)\/([^/]+\.md)$/.exec(clean)
  if (cardMatch !== null) {
    const file = cardMatch[2] ?? ''
    return file !== '' && file !== 'README.md' ? `${cardMatch[1]}/${file}` : undefined
  }
  const researchMatch = /^research\/([^/]+)(?:\/.*)?$/.exec(clean)
  if (researchMatch !== null) {
    const slug = researchMatch[1] ?? ''
    return slug !== '' && slug !== 'README.md' ? `research/${slug}` : undefined
  }
  return undefined
}

function safeDecodeUriComponent(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * Scan every live (non-archive) Markdown file in `repoRoot` and collect archive entries
 * referenced by relative Markdown link or backticked repo path.
 */
export function collectLiveArchivePins(repoRoot: string): Map<string, string[]> {
  const resolvedRoot = resolve(repoRoot)
  const archiveRoot = join(resolvedRoot, '_backlog', '_archive')
  const pins = new Map<string, Set<string>>()

  const addPin = (absTarget: string, referrerRel: string): void => {
    const rel = relative(archiveRoot, absTarget).split(sep).join('/')
    if (rel === '' || rel.startsWith('..')) return
    const key = pinKeyFromArchiveRel(rel)
    if (key === undefined) return
    const existing = pins.get(key)
    if (existing !== undefined) existing.add(referrerRel)
    else pins.set(key, new Set([referrerRel]))
  }

  for (const filePath of collectLiveMarkdownFiles(resolvedRoot)) {
    const raw = readFileSync(filePath, 'utf8')
    const referrerRel = relative(resolvedRoot, filePath).split(sep).join('/')
    const fileDir = dirname(filePath)
    for (const { target } of extractMarkdownLinks(raw)) {
      if (target === '' || hasUriScheme(target)) continue
      const targetPath = safeDecodeUriComponent(target.split(/[?#]/)[0] ?? '')
      if (targetPath === '') continue
      addPin(resolve(fileDir, targetPath), referrerRel)
    }
    for (const span of extractInlineCodeSpans(raw)) {
      const clean = span.trim().replace(/[.,;:）)]+$/, '').replace(/[?#].*$/, '').replace(/:(\d+)(?:-\d+)?$/, '')
      if (/[*?<>|{}]/.test(clean) || clean.includes('...') || clean.includes('…')) continue
      const decoded = safeDecodeUriComponent(clean)
      const stripped = decoded.replace(/^(?:\.\/)+/, '')
      if (stripped.startsWith('_backlog/_archive/')) {
        addPin(join(resolvedRoot, stripped), referrerRel)
      } else if (stripped.startsWith('_archive/') && referrerRel.startsWith('_backlog/')) {
        addPin(join(resolvedRoot, '_backlog', stripped), referrerRel)
      } else if (decoded.startsWith('./') || decoded.startsWith('../')) {
        addPin(resolve(fileDir, decoded), referrerRel)
      }
    }
  }

  const out = new Map<string, string[]>()
  for (const [key, set] of [...pins.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    out.set(key, [...set].sort())
  }
  return out
}

export type GcDecisionReason = 'hot-window' | 'pinned' | 'prune' | 'research-opt-in-required'

export interface GcPlanItem {
  readonly pool: BacklogPool
  readonly key: string
  readonly name: string
  readonly absPath: string
  readonly action: 'keep' | 'prune'
  readonly reason: GcDecisionReason
  readonly pinnedBy: readonly string[]
  readonly bugId?: number
  readonly archivedDate?: string
  readonly ageDays?: number
  readonly summary?: string
}

export interface GcPlan {
  readonly repoRoot: string
  readonly today: string
  readonly pools: readonly BacklogPool[]
  readonly includeResearch: boolean
  readonly keepBugs: number
  readonly keepIssues: number
  readonly researchDays: number
  readonly totalArchiveFilesBefore: number
  readonly totalArchiveFilesAfter: number
  readonly fixedBugsBefore: number
  readonly fixedBugsAfter: number
  readonly softThresholdExceeded: boolean
  readonly items: readonly GcPlanItem[]
  readonly livePins: ReadonlyMap<string, readonly string[]>
}

function countFilesRecursive(dir: string): number {
  if (!existsSync(dir)) return 0
  let count = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) count += countFilesRecursive(full)
    else if (entry.isFile()) count += 1
  }
  return count
}

function extractArchiveDate(readmeText: string, slug: string): string | undefined {
  const head = readmeText.split(/\n##\s+/)[0] ?? readmeText
  const archivedMatch = /归档[:：]\s*(\d{4}-\d{2}-\d{2})/.exec(head)?.[1]
  if (archivedMatch !== undefined && isValidCalendarDate(archivedMatch)) return archivedMatch
  const fm = frontmatterBlock(readmeText)
  const openedMatch = fm !== undefined ? /^opened:\s*(\d{4}-\d{2}-\d{2})/m.exec(fm)?.[1] : undefined
  if (openedMatch !== undefined && isValidCalendarDate(openedMatch)) return openedMatch
  const slugMatch = /^(\d{2})(\d{2})(\d{2})-/.exec(slug)
  if (slugMatch !== null) {
    const candidate = `20${slugMatch[1]}-${slugMatch[2]}-${slugMatch[3]}`
    if (isValidCalendarDate(candidate)) return candidate
  }
  return undefined
}

function calendarAgeDays(earlier: string, later: string): number {
  const start = Date.parse(`${earlier}T00:00:00Z`)
  const end = Date.parse(`${later}T00:00:00Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0
  return Math.max(0, Math.floor((end - start) / 86_400_000))
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, '\\|')
}

function firstHeadingOrSlug(text: string, fallback: string): string {
  const h1 = /^#\s+(.+)$/m.exec(text)?.[1]?.trim()
  if (h1 === undefined || h1 === '') return fallback
  return escapeTableCell(h1)
}

function formatPreservedRow(
  cells: readonly string[],
  poolDir: string,
  ledger: BacklogArchiveLedger,
): string {
  const archiveRoot = resolve(poolDir, '..')
  const c0 = escapeTableCell(degradePrunedCrossPoolLinks(cells[0] ?? '', poolDir, archiveRoot, ledger))
  const c1 = escapeTableCell(degradePrunedCrossPoolLinks(cells[1] ?? '', poolDir, archiveRoot, ledger))
  const c2 = escapeTableCell(degradePrunedCrossPoolLinks(cells[2] ?? '', poolDir, archiveRoot, ledger))
  return `| ${c0} | ${c1} | ${c2} |`
}

/**
 * Degrade relative Markdown links inside archive README cells whose targets have been pruned
 * according to `ledger.epochs`. Genuine broken links outside `ledger.epochs` are left
 * untouched so Gate 15 still catches real typos.
 */
export function degradePrunedCrossPoolLinks(
  text: string,
  poolDir: string,
  archiveRoot: string,
  ledger: BacklogArchiveLedger,
): string {
  if (!text.includes('](')) return text
  return text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (full, rawLabel: string, rawTarget: string) => {
    const targetFile = safeDecodeUriComponent(rawTarget.split(/[?#]/)[0] ?? '')
    if (targetFile === '' || hasUriScheme(targetFile)) return full
    const abs = resolve(poolDir, targetFile)
    if (existsSync(abs)) return full
    const rel = relative(archiveRoot, abs).split(sep).join('/')
    if (rel === '' || rel.startsWith('..')) return full

    const cleanLabel = rawLabel.replace(/^`|`$/g, '').trim()
    const bugMatch = /^fixed_bugs\/([^/]+\.md)$/.exec(rel)
    if (bugMatch !== null) {
      const bugId = parseBugIdFromFilename(bugMatch[1] ?? '')
      if (bugId !== undefined && findEpochForBugId(ledger, bugId) !== undefined) {
        const hasBugId = new RegExp(`\\bBUG-0*${bugId}\\b`, 'i').test(cleanLabel)
        return hasBugId ? `\`${cleanLabel}\`` : `${cleanLabel}（\`BUG-${bugId}\`）`
      }
      return full
    }

    const issueMatch = /^settled_issues\/([^/]+)\.md$/.exec(rel)
    if (issueMatch !== null) {
      const stem = issueMatch[1] ?? ''
      if (stem !== '' && findEpochForSettledIssue(ledger, stem) !== undefined) {
        return cleanLabel.includes(stem) ? `\`${cleanLabel}\`` : `${cleanLabel}（\`${stem}\`）`
      }
      return full
    }

    const researchMatch = /^research\/([^/]+)(?:\/.*)?$/.exec(rel)
    if (researchMatch !== null) {
      const slug = researchMatch[1] ?? ''
      if (slug !== '' && findEpochForResearch(ledger, slug) !== undefined) {
        return cleanLabel.includes(slug) ? `\`${cleanLabel}\`` : `${cleanLabel}（\`${slug}\`）`
      }
    }
    return full
  })
}

function formatCardRow(
  existingRows: ReadonlyMap<string, readonly string[]>,
  poolDir: string,
  name: string,
  linkLabel: string,
  ledger: BacklogArchiveLedger,
): string {
  const old = existingRows.get(name)
  if (old !== undefined && old.length >= 3) return formatPreservedRow(old, poolDir, ledger)
  const meta = readCardFieldMeta(join(poolDir, name), name)
  return `| [${linkLabel}](${name}) | ${meta.title} | ${meta.date} |`
}

function readCardFieldMeta(cardPath: string, fallbackTitle: string): { readonly title: string; readonly date: string } {
  const text = readFileSync(cardPath, 'utf8')
  const fm = frontmatterBlock(text)
  const opened = (fm !== undefined ? /^opened:\s*(\d{4}-\d{2}-\d{2})/m.exec(fm)?.[1] : undefined) ?? '—'
  const rawH1 = firstHeadingOrSlug(text, fallbackTitle)
  const title = rawH1.replace(/^(?:BUG-\d+|推敲|收口|评审)[:：]\s*/, '').trim() || rawH1
  return { title, date: opened }
}

function parseHotTableRows(existingReadme: string): Map<string, string[]> {
  const rows = new Map<string, string[]>()
  const firstTable = parseMarkdownTables(existingReadme)[0]
  if (firstTable === undefined) return rows
  for (const cells of firstTable.rows) {
    const first = cells[0] ?? ''
    const linkTarget = extractMarkdownLinks(first)[0]?.target
    if (linkTarget === undefined || linkTarget === '') continue
    const key = linkTarget.replace(/\/README\.md$/, '')
    rows.set(key, [...cells])
  }
  return rows
}

function extractResearchConclusion(topicDir: string, slug: string, readmeRows: ReadonlyMap<string, readonly string[]>): string {
  const tableRow = readmeRows.get(slug)
  const rowSummary = tableRow?.[1]?.trim()
  if (rowSummary !== undefined && rowSummary !== '') return rowSummary
  const topicReadme = join(topicDir, 'README.md')
  if (existsSync(topicReadme)) {
    const text = readFileSync(topicReadme, 'utf8')
    const conclusion = /^>\s*结论[:：]\s*(.+)$/m.exec(text)?.[1]?.trim()
    if (conclusion !== undefined && conclusion !== '') return conclusion
    return firstHeadingOrSlug(text, slug)
  }
  return slug
}

/**
 * Build a read-only GC plan for `_backlog/_archive/`.
 */
export function planBacklogGc({
  repoRoot,
  pools = ALL_GC_POOLS,
  includeResearch = false,
  keepBugs = DEFAULT_KEEP_BUGS,
  keepIssues = DEFAULT_KEEP_ISSUES,
  researchDays = DEFAULT_RESEARCH_DAYS,
  today = new Date().toISOString().slice(0, 10),
}: {
  readonly repoRoot: string
  readonly pools?: readonly BacklogPool[]
  readonly includeResearch?: boolean
  readonly keepBugs?: number
  readonly keepIssues?: number
  readonly researchDays?: number
  readonly today?: string
}): GcPlan {
  const resolvedRoot = resolve(repoRoot)
  const archiveRoot = join(resolvedRoot, '_backlog', '_archive')
  const livePins = collectLiveArchivePins(resolvedRoot)
  const poolSet = new Set(pools)
  const items: GcPlanItem[] = []

  const bugsDir = join(archiveRoot, 'fixed_bugs')
  let fixedBugsBefore = 0
  if (existsSync(bugsDir)) {
    const bugEntries = readdirSync(bugsDir)
      .filter(name => name.endsWith('.md') && name !== 'README.md')
      .map(name => ({ name, bugId: parseBugIdFromFilename(name) }))
      .filter((item): item is { readonly name: string; readonly bugId: number } => item.bugId !== undefined)
      .sort((a, b) => b.bugId - a.bugId || b.name.localeCompare(a.name))
    fixedBugsBefore = bugEntries.length
    if (poolSet.has('fixed_bugs')) {
      for (let i = 0; i < bugEntries.length; i += 1) {
        const entry = bugEntries[i]
        if (entry === undefined) continue
        const key = `fixed_bugs/${entry.name}`
        const pinnedBy = livePins.get(key) ?? []
        const keepHot = i < keepBugs
        const keepPinned = pinnedBy.length > 0
        items.push({
          pool: 'fixed_bugs',
          key,
          name: entry.name,
          absPath: join(bugsDir, entry.name),
          action: keepHot || keepPinned ? 'keep' : 'prune',
          reason: keepHot ? 'hot-window' : keepPinned ? 'pinned' : 'prune',
          pinnedBy,
          bugId: entry.bugId,
        })
      }
    }
  }

  const issuesDir = join(archiveRoot, 'settled_issues')
  if (poolSet.has('settled_issues') && existsSync(issuesDir)) {
    const issueNames = readdirSync(issuesDir)
      .filter(name => name.endsWith('.md') && name !== 'README.md')
      .sort((a, b) => b.localeCompare(a))
    for (let i = 0; i < issueNames.length; i += 1) {
      const name = issueNames[i]
      if (name === undefined) continue
      const key = `settled_issues/${name}`
      const pinnedBy = livePins.get(key) ?? []
      const keepHot = i < keepIssues
      const keepPinned = pinnedBy.length > 0
      items.push({
        pool: 'settled_issues',
        key,
        name,
        absPath: join(issuesDir, name),
        action: keepHot || keepPinned ? 'keep' : 'prune',
        reason: keepHot ? 'hot-window' : keepPinned ? 'pinned' : 'prune',
        pinnedBy,
      })
    }
  }

  const researchDir = join(archiveRoot, 'research')
  if (poolSet.has('research') && existsSync(researchDir)) {
    const researchReadmePath = join(researchDir, 'README.md')
    const existingResearchRows = existsSync(researchReadmePath)
      ? parseHotTableRows(readFileSync(researchReadmePath, 'utf8'))
      : new Map<string, string[]>()
    const topicSlugs = readdirSync(researchDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort((a, b) => b.localeCompare(a))

    for (const slug of topicSlugs) {
      const topicPath = join(researchDir, slug)
      const topicReadmePath = join(topicPath, 'README.md')
      const topicReadmeText = existsSync(topicReadmePath) ? readFileSync(topicReadmePath, 'utf8') : ''
      const archivedDate = extractArchiveDate(topicReadmeText, slug)
      const ageDays = archivedDate !== undefined ? calendarAgeDays(archivedDate, today) : undefined
      const key = `research/${slug}`
      const pinnedBy = livePins.get(key) ?? []
      const keepPinned = pinnedBy.length > 0

      let action: 'keep' | 'prune' = 'keep'
      let reason: GcDecisionReason = 'hot-window'
      if (!includeResearch) {
        reason = 'research-opt-in-required'
      } else if (keepPinned) {
        reason = 'pinned'
      } else if (ageDays !== undefined && ageDays > researchDays) {
        action = 'prune'
        reason = 'prune'
      }

      items.push({
        pool: 'research',
        key,
        name: slug,
        absPath: topicPath,
        action,
        reason,
        pinnedBy,
        ...(archivedDate !== undefined ? { archivedDate } : {}),
        ...(ageDays !== undefined ? { ageDays } : {}),
        summary: extractResearchConclusion(topicPath, slug, existingResearchRows),
      })
    }
  }

  const totalArchiveFilesBefore = countFilesRecursive(archiveRoot)
  let prunedFilesCount = 0
  let prunedFixedBugs = 0
  for (const item of items) {
    if (item.action !== 'prune') continue
    if (item.pool === 'research') {
      prunedFilesCount += countFilesRecursive(item.absPath)
    } else {
      prunedFilesCount += 1
      if (item.pool === 'fixed_bugs') prunedFixedBugs += 1
    }
  }

  const totalArchiveFilesAfter = Math.max(0, totalArchiveFilesBefore - prunedFilesCount)
  const fixedBugsAfter = Math.max(0, fixedBugsBefore - prunedFixedBugs)
  return {
    repoRoot: resolvedRoot,
    today,
    pools: [...poolSet],
    includeResearch,
    keepBugs,
    keepIssues,
    researchDays,
    totalArchiveFilesBefore,
    totalArchiveFilesAfter,
    fixedBugsBefore,
    fixedBugsAfter,
    softThresholdExceeded: totalArchiveFilesBefore > SOFT_ARCHIVE_FILE_THRESHOLD || fixedBugsBefore > SOFT_FIXED_BUGS_THRESHOLD,
    items,
    livePins,
  }
}

/**
 * Render an archive pool's L0 hot-window `README.md` preserving existing summaries for kept cards,
 * backfilling any unindexed kept cards, and attaching an L1/L2 cold-history pointer block.
 */
export function renderArchivePoolReadme(
  pool: BacklogPool,
  existingReadme: string,
  poolDir: string,
  ledger: BacklogArchiveLedger,
): string {
  const existingRows = parseHotTableRows(existingReadme)

  if (pool === 'fixed_bugs') {
    const kept = readdirSync(poolDir)
      .filter(name => name.endsWith('.md') && name !== 'README.md')
      .map(name => ({ name, bugId: parseBugIdFromFilename(name) }))
      .filter((entry): entry is { readonly name: string; readonly bugId: number } => entry.bugId !== undefined)
      .sort((a, b) => a.bugId - b.bugId || a.name.localeCompare(b.name))
    const lines = [
      '# `_backlog/_archive/fixed_bugs/`',
      '',
      'V2 纪元已修复并完成回归验证的缺陷卡归档索引（`status: 已修`；L0 热窗仅列在盘文件）。',
      '',
      '| Bug | 标题与修复关联 | 归档日期 |',
      '|---|---|---|',
    ]
    for (const { name, bugId } of kept) {
      lines.push(formatCardRow(existingRows, poolDir, name, `BUG-${String(bugId).padStart(3, '0')}`, ledger))
    }
    if (kept.length === 0) lines.push('| — | （当前热窗为空） | — |')
    lines.push(
      '',
      '## 冷史归档（L1 / L2）',
      '',
      '更早已出树缺陷的区间索引与切分锚点见 [`../ledger.json`](../ledger.json)；按需读取原文请执行 `pnpm backlog:history BUG-<编号>`（或 `pnpm backlog:history -- --list`）。',
      '',
    )
    return lines.join('\n')
  }

  if (pool === 'settled_issues') {
    const kept = readdirSync(poolDir)
      .filter(name => name.endsWith('.md') && name !== 'README.md')
      .sort((a, b) => b.localeCompare(a))
    const lines = [
      '# `_backlog/_archive/settled_issues/`',
      '',
      'V2 纪元已结案问题与收口卡归档索引（L0 热窗仅列在盘文件）。',
      '',
      '| 卡 | 结论与去向 | 结案日期 |',
      '|---|---|---|',
    ]
    for (const name of kept) {
      lines.push(formatCardRow(existingRows, poolDir, name, name, ledger))
    }
    if (kept.length === 0) lines.push('| — | （当前热窗为空） | — |')
    lines.push(
      '',
      '## 冷史归档（L1 / L2）',
      '',
      '更早已出树结案卡见 [`../ledger.json`](../ledger.json)；按需读取原文请执行 `pnpm backlog:history <slug>`（或 `pnpm backlog:history -- --list`）。',
      '',
    )
    return lines.join('\n')
  }

  const keptTopics = readdirSync(poolDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort((a, b) => b.localeCompare(a))
  const lines = [
    '# `_backlog/_archive/research/`',
    '',
    'V2 纪元已定性且无活跃消费者的研究专题归档索引（L0 热窗仅列在盘专题目录）。',
    '',
    '| 名头 | 结论摘要 | 归档日期 |',
    '|---|---|---|',
  ]
  for (const slug of keptTopics) {
    const old = existingRows.get(slug)
    if (old !== undefined && old.length >= 3) {
      lines.push(formatPreservedRow(old, poolDir, ledger))
    } else {
      const topicReadme = join(poolDir, slug, 'README.md')
      const text = existsSync(topicReadme) ? readFileSync(topicReadme, 'utf8') : ''
      const date = extractArchiveDate(text, slug) ?? '—'
      const summary = extractResearchConclusion(join(poolDir, slug), slug, existingRows)
      lines.push(`| [${slug}](${slug}/README.md) | ${escapeTableCell(summary)} | ${date} |`)
    }
  }
  if (keptTopics.length === 0) lines.push('| — | （当前热窗为空） | — |')

  const coldResearch: Array<{ readonly slug: string; readonly date: string; readonly summary: string; readonly sha: string }> = []
  for (const epoch of [...ledger.epochs].reverse()) {
    for (const entry of epoch.researchSummaries) {
      coldResearch.push({
        slug: entry.slug,
        date: entry.archivedDate ?? epoch.date,
        summary: escapeTableCell(entry.summary),
        sha: epoch.parentSha.slice(0, 8),
      })
    }
  }

  lines.push(
    '',
    '## 冷史归档（L1 / L2）',
    '',
    '已出树研究专题记录在 [`../ledger.json`](../ledger.json)；按需读取原文与附件请执行 `pnpm backlog:history <slug> [--file <相对路径>]`。',
  )
  if (coldResearch.length > 0) {
    lines.push(
      '',
      '| 专题（冷史，无盘上目录链） | 结论摘要 | 归档日期 | 切分父提交 |',
      '|---|---|---|---|',
    )
    for (const row of coldResearch) {
      lines.push(`| \`${row.slug}\` | ${row.summary} | ${row.date} | \`${row.sha}\` |`)
    }
  }
  lines.push('')
  return lines.join('\n')
}

export type ApplyGcResult =
  | { readonly applied: false; readonly refused: 'dirty-archive' | 'git-error' | 'ledger-invalid'; readonly detail: string }
  | { readonly applied: false; readonly reason: 'nothing-to-prune'; readonly plan: GcPlan }
  | {
    readonly applied: true
    readonly plan: GcPlan
    readonly epoch: BacklogArchiveEpoch
    readonly ledger: BacklogArchiveLedger
  }

/**
 * Execute a GC plan atomically: enforce git cleanliness on `_backlog/_archive/`, remove pruned
 * L0 items, append one immutable epoch to `_backlog/_archive/ledger.json`, and sync subpool READMEs.
 */
export function applyBacklogGc({
  repoRoot,
  pools = ALL_GC_POOLS,
  includeResearch = false,
  keepBugs = DEFAULT_KEEP_BUGS,
  keepIssues = DEFAULT_KEEP_ISSUES,
  researchDays = DEFAULT_RESEARCH_DAYS,
  today = new Date().toISOString().slice(0, 10),
  parentSha,
}: {
  readonly repoRoot: string
  readonly pools?: readonly BacklogPool[]
  readonly includeResearch?: boolean
  readonly keepBugs?: number
  readonly keepIssues?: number
  readonly researchDays?: number
  readonly today?: string
  readonly parentSha?: string
}): ApplyGcResult {
  const resolvedRoot = resolve(repoRoot)
  const backlogRoot = join(resolvedRoot, '_backlog')
  const archiveRoot = join(backlogRoot, '_archive')

  let resolvedSha = parentSha
  if (resolvedSha === undefined) {
    const status = runGit(resolvedRoot, ['status', '--porcelain', '--', '_backlog/_archive'])
    if (status.status !== 0) {
      return { applied: false, refused: 'git-error', detail: status.stderr.trim() || 'git status failed' }
    }
    if (status.stdout.trim() !== '') {
      return {
        applied: false,
        refused: 'dirty-archive',
        detail: `_backlog/_archive/ has uncommitted changes — commit or stash before running --apply:\n${status.stdout.trim()}`,
      }
    }
    const head = runGit(resolvedRoot, ['rev-parse', 'HEAD'])
    if (head.status !== 0 || !/^[0-9a-f]{40}$/.test(head.stdout.trim())) {
      return { applied: false, refused: 'git-error', detail: head.stderr.trim() || 'cannot resolve HEAD commit SHA' }
    }
    resolvedSha = head.stdout.trim()
  }

  const ledgerFile = ledgerPathFor(backlogRoot)
  let currentLedger: BacklogArchiveLedger = emptyBacklogArchiveLedger()
  if (existsSync(ledgerFile)) {
    const parsed = parseBacklogArchiveLedger(readFileSync(ledgerFile, 'utf8'))
    if (parsed.errors.length > 0 || parsed.ledger === undefined) {
      return { applied: false, refused: 'ledger-invalid', detail: parsed.errors.join('; ') }
    }
    currentLedger = parsed.ledger
  }

  const plan = planBacklogGc({
    repoRoot: resolvedRoot,
    pools,
    includeResearch,
    keepBugs,
    keepIssues,
    researchDays,
    today,
  })
  const toPrune = plan.items.filter(item => item.action === 'prune')
  if (toPrune.length === 0) {
    return { applied: false, reason: 'nothing-to-prune', plan }
  }

  const deletions: Array<{ readonly path: string; readonly recursive: boolean }> = []
  const prunedBugIds: number[] = []
  const prunedIssueStems: string[] = []
  const prunedResearchSummaries: ResearchLedgerSummary[] = []

  for (const item of toPrune) {
    if (!existsSync(item.absPath)) continue
    const stat = lstatSync(item.absPath)
    if (item.pool === 'research' && stat.isDirectory()) {
      deletions.push({ path: item.absPath, recursive: true })
      prunedResearchSummaries.push({
        slug: item.name,
        ...(item.archivedDate !== undefined ? { archivedDate: item.archivedDate } : {}),
        summary: item.summary ?? item.name,
      })
    } else if (item.pool === 'fixed_bugs' && stat.isFile() && item.bugId !== undefined) {
      deletions.push({ path: item.absPath, recursive: false })
      prunedBugIds.push(item.bugId)
    } else if (item.pool === 'settled_issues' && stat.isFile()) {
      deletions.push({ path: item.absPath, recursive: false })
      prunedIssueStems.push(item.name.replace(/\.md$/, ''))
    }
  }

  prunedIssueStems.sort()
  prunedResearchSummaries.sort((a, b) => a.slug.localeCompare(b.slug))
  const epochBugIntervals = mergeBugIntervals([], prunedBugIds)
  const epochId = `epoch-${String(currentLedger.epochs.length + 1).padStart(3, '0')}`
  const epoch: BacklogArchiveEpoch = {
    id: epochId,
    date: today,
    parentSha: resolvedSha,
    counts: {
      fixed_bugs: prunedBugIds.length,
      settled_issues: prunedIssueStems.length,
      research: prunedResearchSummaries.length,
    },
    bugIntervals: epochBugIntervals,
    settledIssues: prunedIssueStems,
    researchSummaries: prunedResearchSummaries,
  }

  const nextLedger: BacklogArchiveLedger = {
    version: 1,
    watermark: {
      maxPrunedBugId: Math.max(currentLedger.watermark.maxPrunedBugId, maxBugIdInIntervals(epochBugIntervals)),
    },
    epochs: [...currentLedger.epochs, epoch],
  }

  // Validate ledger BEFORE deleting any file so a schema/epoch failure leaves disk untouched.
  const revalidated = parseBacklogArchiveLedger(renderBacklogArchiveLedger(nextLedger))
  if (revalidated.errors.length > 0 || revalidated.ledger === undefined) {
    return {
      applied: false,
      refused: 'ledger-invalid',
      detail: `internal ledger validation failed: ${revalidated.errors.join('; ')}`,
    }
  }

  for (const target of deletions) {
    rmSync(target.path, { recursive: target.recursive, force: true })
  }
  atomicWriteUtf8(ledgerFile, renderBacklogArchiveLedger(nextLedger))
  syncPoolReadmesWithLedger(archiveRoot, nextLedger)

  return { applied: true, plan, epoch, ledger: nextLedger }
}

function syncPoolReadmesWithLedger(archiveRoot: string, ledger: BacklogArchiveLedger): BacklogPool[] {
  const updated: BacklogPool[] = []
  for (const pool of ALL_GC_POOLS) {
    const poolDir = join(archiveRoot, pool)
    if (!existsSync(poolDir)) continue
    const readmePath = join(poolDir, 'README.md')
    const existingReadme = existsSync(readmePath) ? readFileSync(readmePath, 'utf8') : ''
    const nextReadme = renderArchivePoolReadme(pool, existingReadme, poolDir, ledger)
    if (nextReadme !== existingReadme) {
      atomicWriteUtf8(readmePath, nextReadme)
      updated.push(pool)
    }
  }
  return updated
}

/**
 * Re-render archive pool READMEs against disk + existing `ledger.json` without creating an epoch
 * or deleting any card.
 */
export function syncArchiveReadmes(repoRoot: string):
  | { readonly ok: true; readonly updated: readonly BacklogPool[] }
  | { readonly ok: false; readonly error: string } {
  const backlogRoot = join(resolve(repoRoot), '_backlog')
  const archiveRoot = join(backlogRoot, '_archive')
  const ledgerFile = ledgerPathFor(backlogRoot)
  let ledger = emptyBacklogArchiveLedger()
  if (existsSync(ledgerFile)) {
    const parsed = parseBacklogArchiveLedger(readFileSync(ledgerFile, 'utf8'))
    if (parsed.errors.length > 0 || parsed.ledger === undefined) {
      return { ok: false, error: parsed.errors.join('; ') }
    }
    ledger = parsed.ledger
  }
  return { ok: true, updated: syncPoolReadmesWithLedger(archiveRoot, ledger) }
}

function parseIntArg(flag: string, raw: string | undefined): number {
  const num = Number(raw)
  if (raw === undefined || !Number.isInteger(num) || num < 0) {
    console.error(`backlog:gc: ${flag} requires a non-negative integer`)
    process.exit(2)
  }
  return num
}

function parsePoolsArg(rawList: readonly string[]): BacklogPool[] {
  if (rawList.length === 0) return [...ALL_GC_POOLS]
  const out = new Set<BacklogPool>()
  for (const token of rawList.flatMap(s => s.split(',')).map(s => s.trim()).filter(Boolean)) {
    if (token === 'all') {
      for (const p of ALL_GC_POOLS) out.add(p)
    } else if (token === 'fixed_bugs' || token === 'settled_issues' || token === 'research') {
      out.add(token)
    } else {
      console.error(`backlog:gc: unknown pool "${token}" (allowed: fixed_bugs, settled_issues, research, all)`)
      process.exit(2)
    }
  }
  return [...out]
}

function formatPlanSummary(plan: GcPlan, apply: boolean): void {
  const mode = apply ? '--apply' : 'dry-run（默认不写盘，加 --apply 落盘）'
  console.log(
    `backlog:gc (${mode})｜今日 ${plan.today}｜归档文件 ${plan.totalArchiveFilesBefore} -> ${plan.totalArchiveFilesAfter}`,
  )
  if (plan.softThresholdExceeded) {
    console.log(
      `  提示：归档超过软阈值（files=${plan.totalArchiveFilesBefore}/${SOFT_ARCHIVE_FILE_THRESHOLD}, fixed_bugs=${plan.fixedBugsBefore}/${SOFT_FIXED_BUGS_THRESHOLD}）`,
    )
  }
  for (const pool of plan.pools) {
    const poolItems = plan.items.filter(item => item.pool === pool)
    const pruned = poolItems.filter(item => item.action === 'prune')
    const pinned = poolItems.filter(item => item.reason === 'pinned')
    const hot = poolItems.filter(item => item.reason === 'hot-window')
    const optOut = poolItems.filter(item => item.reason === 'research-opt-in-required')
    console.log(
      `  [${pool}] 总计 ${poolItems.length}｜出树 ${pruned.length}｜热窗保留 ${hot.length}`
      + `｜活引用置顶 ${pinned.length}${optOut.length > 0 ? `｜待显式 --include-research 保留 ${optOut.length}` : ''}`,
    )
    for (const p of pinned) {
      console.log(`    置顶 ${p.name} <- ${p.pinnedBy.join(', ')}`)
    }
    if (pruned.length > 0 && pruned.length <= 10) {
      for (const item of pruned) console.log(`    出树 ${item.name}`)
    } else if (pruned.length > 10) {
      const oldest = pruned[pruned.length - 1]?.name ?? ''
      const newest = pruned[0]?.name ?? ''
      console.log(`    出树区间 ${oldest} .. ${newest}（共 ${pruned.length} 项）`)
    }
  }
}

function main(argv: readonly string[] = process.argv.slice(2)): void {
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
  const apply = argv.includes('--apply')
  const includeResearch = argv.includes('--include-research')
  const jsonMode = argv.includes('--json')
  const syncReadmes = argv.includes('--sync-readmes')

  let keepBugs = DEFAULT_KEEP_BUGS
  let keepIssues = DEFAULT_KEEP_ISSUES
  let researchDays = DEFAULT_RESEARCH_DAYS
  const rawPools: string[] = []

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (
      arg === undefined
      || arg === '--'
      || arg === '--apply'
      || arg === '--include-research'
      || arg === '--json'
      || arg === '--dry-run'
      || arg === '--sync-readmes'
    ) continue
    if (arg === '--pool') {
      const val = argv[i + 1]
      if (val === undefined) {
        console.error('backlog:gc: --pool requires a value')
        process.exit(2)
      }
      rawPools.push(val)
      i += 1
    } else if (arg === '--keep-bugs') {
      keepBugs = parseIntArg('--keep-bugs', argv[i + 1])
      i += 1
    } else if (arg === '--keep-issues') {
      keepIssues = parseIntArg('--keep-issues', argv[i + 1])
      i += 1
    } else if (arg === '--research-days') {
      researchDays = parseIntArg('--research-days', argv[i + 1])
      i += 1
    } else {
      console.error(`backlog:gc: unknown argument "${arg}"`)
      process.exit(2)
    }
  }

  if (syncReadmes) {
    const synced = syncArchiveReadmes(repoRoot)
    if (!synced.ok) {
      console.error(`backlog:gc: --sync-readmes failed: ${synced.error}`)
      process.exit(1)
    }
    if (jsonMode) {
      console.log(JSON.stringify(synced, null, 2))
    } else {
      console.log(`backlog:gc --sync-readmes: 更新 ${synced.updated.length} 份归档索引（${synced.updated.join(', ') || '已是最新'}）`)
    }
    process.exit(0)
  }

  const pools = parsePoolsArg(rawPools)
  if (!apply) {
    const plan = planBacklogGc({ repoRoot, pools, includeResearch, keepBugs, keepIssues, researchDays })
    if (jsonMode) {
      console.log(JSON.stringify({ ...plan, livePins: Object.fromEntries(plan.livePins) }, null, 2))
    } else {
      formatPlanSummary(plan, false)
    }
    process.exit(0)
  }

  const result = applyBacklogGc({ repoRoot, pools, includeResearch, keepBugs, keepIssues, researchDays })
  if (!result.applied) {
    if ('refused' in result) {
      console.error(`backlog:gc: refused (${result.refused}): ${result.detail}`)
      process.exit(1)
    }
    if (jsonMode) {
      console.log(JSON.stringify({ applied: false, reason: result.reason }, null, 2))
    } else {
      formatPlanSummary(result.plan, true)
      console.log('backlog:gc: 无可出树条目，工作树与 ledger.json 未变更（幂等）。')
    }
    process.exit(0)
  }

  if (jsonMode) {
    console.log(JSON.stringify({ applied: true, epoch: result.epoch, watermark: result.ledger.watermark }, null, 2))
  } else {
    formatPlanSummary(result.plan, true)
    console.log(
      `已写入 ${result.epoch.id}（parentSha=${result.epoch.parentSha.slice(0, 12)}, `
      + `bugs=${result.epoch.counts.fixed_bugs}, issues=${result.epoch.counts.settled_issues}, `
      + `research=${result.epoch.counts.research}, watermark=BUG-${result.ledger.watermark.maxPrunedBugId}）`,
    )
  }
  process.exit(0)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
