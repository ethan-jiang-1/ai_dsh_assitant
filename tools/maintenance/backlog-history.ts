#!/usr/bin/env node
/**
 * `pnpm backlog:history` —— 只读 L1 冷账本浏览与 L2 Git 历史按需还原工具。
 *
 * 规矩：
 *   - `--list` 仅读取 `_backlog/_archive/ledger.json`（L1），零 Git 历史调用，浅克隆可用；
 *   - 查询具体 ID/slug 时，先查工作树 L0（活跃池 + 热窗 + 挂起双池），在盘直接返回；
 *     未在盘时再定位 `ledger.json` 中的 `parentSha`，经 `git ls-tree` + `git show` 从 L2 还原原文。
 *
 * 用法（仓根）：
 *   pnpm backlog:history -- --list                        # 列出 watermark、各 epoch 与冷研究摘要
 *   pnpm backlog:history BUG-075                          # 还原已出树 BUG 卡原文
 *   pnpm backlog:history 261128-repo-snr-cleanup...       # 还原已出树结案卡或研究题名页
 *   pnpm backlog:history <research-slug> --file <rel.md>  # 还原已出树研究专题内指定材料
 * 退出码：0 = 找到；1 = 未找到或本地历史缺失；2 = 参数错。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  countBugIntervals,
  derivePrunedIds,
  findEpochForBugId,
  findEpochForResearch,
  findEpochForSettledIssue,
  ledgerPathFor,
  parseBacklogArchiveLedger,
  parseBugIdFromFilename,
  type BacklogArchiveEpoch,
  type BacklogArchiveLedger,
} from '../../checks/gates/backlog-ledger.ts'
import { runGit } from './backlog-gc.ts'

export type ParsedHistoryQuery =
  | { readonly kind: 'bug'; readonly bugId: number }
  | { readonly kind: 'slug'; readonly slug: string; readonly subfile?: string }

/** Parse a CLI query token (ID, slug, or repo-relative backlog path) into a lookup query. */
export function normalizeHistoryQuery(raw: string): ParsedHistoryQuery {
  const trimmed = raw.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '')

  const bugPath = /^_backlog\/(?:_archive\/)?(?:fixed_bugs|suspended_bugs|bugs)\/([^/]+)$/.exec(trimmed)
  if (bugPath?.[1] !== undefined) {
    const bugId = parseBugIdFromFilename(bugPath[1])
    if (bugId !== undefined) return { kind: 'bug', bugId }
  }

  const issuePath = /^_backlog\/(?:_archive\/)?(?:settled_issues|suspended_issues|issues)\/([^/]+)$/.exec(trimmed)
  if (issuePath?.[1] !== undefined) {
    return { kind: 'slug', slug: issuePath[1].replace(/\.md$/, '') }
  }

  const researchPath = /^_backlog\/(?:_archive\/)?research\/([^/]+)(?:\/(.+))?$/.exec(trimmed)
  if (researchPath?.[1] !== undefined) {
    const subfile = researchPath[2]?.replace(/\/+$/, '')
    return {
      kind: 'slug',
      slug: researchPath[1],
      ...(subfile !== undefined && subfile !== '' ? { subfile } : {}),
    }
  }

  const bugMatch = /^BUG-(\d+)(?:-.+)?$/i.exec(trimmed)
  if (bugMatch?.[1] !== undefined) {
    return { kind: 'bug', bugId: Number(bugMatch[1]) }
  }
  if (/^\d{1,5}$/.test(trimmed)) {
    return { kind: 'bug', bugId: Number(trimmed) }
  }
  return { kind: 'slug', slug: trimmed.replace(/\.md$/, '').replace(/\/+$/, '') }
}

export interface BacklogEpochOverview {
  readonly hasLedger: boolean
  readonly watermarkBugId: number
  readonly prunedCounts: {
    readonly fixed_bugs: number
    readonly settled_issues: number
    readonly research: number
  }
  readonly ledger?: BacklogArchiveLedger
  readonly error?: string
}

/** Read `_backlog/_archive/ledger.json` only (zero Git calls). */
export function listBacklogEpochs(backlogRoot: string): BacklogEpochOverview {
  const ledgerFile = ledgerPathFor(backlogRoot)
  if (!existsSync(ledgerFile)) {
    return {
      hasLedger: false,
      watermarkBugId: 0,
      prunedCounts: { fixed_bugs: 0, settled_issues: 0, research: 0 },
    }
  }
  const parsed = parseBacklogArchiveLedger(readFileSync(ledgerFile, 'utf8'))
  if (parsed.errors.length > 0 || parsed.ledger === undefined) {
    return {
      hasLedger: true,
      watermarkBugId: 0,
      prunedCounts: { fixed_bugs: 0, settled_issues: 0, research: 0 },
      error: parsed.errors.join('; '),
    }
  }
  const pruned = derivePrunedIds(parsed.ledger)
  return {
    hasLedger: true,
    watermarkBugId: parsed.ledger.watermark.maxPrunedBugId,
    prunedCounts: {
      fixed_bugs: countBugIntervals(pruned.fixed_bugs),
      settled_issues: pruned.settled_issues.length,
      research: pruned.research.length,
    },
    ledger: parsed.ledger,
  }
}

export type HistoryLookupResult =
  | {
    readonly found: true
    readonly location: 'working-tree'
    readonly path: string
    readonly content: string
    readonly files?: readonly string[]
  }
  | {
    readonly found: true
    readonly location: 'git-history'
    readonly epoch: BacklogArchiveEpoch
    readonly path: string
    readonly content: string
    readonly files?: readonly string[]
  }
  | { readonly found: false; readonly reason: string }

function sanitizeSubfile(file: string): string | undefined {
  const norm = posix.normalize(file.replaceAll('\\', '/')).replace(/^\/+/, '')
  if (norm === '' || norm === '.' || norm.startsWith('..')) return undefined
  return norm
}

function findBugInWorkingTree(backlogRoot: string, bugId: number): { readonly path: string; readonly abs: string } | undefined {
  const candidates: ReadonlyArray<readonly [string, string]> = [
    ['_backlog/bugs', join(backlogRoot, 'bugs')],
    ['_backlog/_archive/fixed_bugs', join(backlogRoot, '_archive', 'fixed_bugs')],
    ['_backlog/_archive/suspended_bugs', join(backlogRoot, '_archive', 'suspended_bugs')],
  ]
  for (const [label, dir] of candidates) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir).sort()) {
      if (parseBugIdFromFilename(name) === bugId) {
        return { path: `${label}/${name}`, abs: join(dir, name) }
      }
    }
  }
  return undefined
}

function listFilesRecursive(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) out.push(...listFilesRecursive(join(dir, entry.name), rel))
    else if (entry.isFile()) out.push(rel)
  }
  return out.sort()
}

function findSlugInWorkingTree(
  backlogRoot: string,
  slug: string,
  requestedFile?: string,
): { readonly path: string; readonly abs: string; readonly files?: readonly string[] } | undefined {
  const issueCandidates: ReadonlyArray<readonly [string, string]> = [
    ['_backlog/issues', join(backlogRoot, 'issues')],
    ['_backlog/_archive/settled_issues', join(backlogRoot, '_archive', 'settled_issues')],
    ['_backlog/_archive/suspended_issues', join(backlogRoot, '_archive', 'suspended_issues')],
  ]
  for (const [label, dir] of issueCandidates) {
    const abs = join(dir, `${slug}.md`)
    if (existsSync(abs)) return { path: `${label}/${slug}.md`, abs }
  }

  const researchCandidates: ReadonlyArray<readonly [string, string]> = [
    ['_backlog/research', join(backlogRoot, 'research')],
    ['_backlog/_archive/research', join(backlogRoot, '_archive', 'research')],
  ]
  for (const [label, dir] of researchCandidates) {
    const topicDir = join(dir, slug)
    if (!existsSync(topicDir)) continue
    const files = listFilesRecursive(topicDir)
    const subfile = requestedFile ?? 'README.md'
    const abs = join(topicDir, subfile)
    if (!existsSync(abs)) continue
    return { path: `${label}/${slug}/${subfile}`, abs, files }
  }
  return undefined
}

function explainGitFailure(parentSha: string, detail: string): string {
  if (/bad object|not a valid object|not a tree object|invalid object|does not exist/i.test(detail)) {
    return `commit ${parentSha} is not present in local git history (fetch full history or unshallow to restore L2 archive): ${detail}`
  }
  return `git lookup failed at ${parentSha}: ${detail}`
}

/**
 * Resolve a backlog card or research topic from L0 working tree first, falling back to
 * L1 `ledger.json` + L2 `git ls-tree` / `git show` when already pruned from HEAD.
 */
export function lookupBacklogHistory({
  repoRoot,
  query,
  file,
}: {
  readonly repoRoot: string
  readonly query: string
  readonly file?: string
}): HistoryLookupResult {
  const resolvedRoot = resolve(repoRoot)
  const backlogRoot = join(resolvedRoot, '_backlog')
  const parsedQuery = normalizeHistoryQuery(query)
  // BUG-867: a slug is a flat id, never a path. Reject separators / dot-segments so
  // `_backlog/issues/../../docs/x.md` cannot escape the backlog corpus.
  if (parsedQuery.kind === 'slug'
    && (parsedQuery.slug === '.' || parsedQuery.slug === '..'
      || parsedQuery.slug.includes('/') || parsedQuery.slug.includes('\\'))) {
    return { found: false, reason: `invalid backlog slug: ${parsedQuery.slug}` }
  }
  const requestedFile = file ?? (parsedQuery.kind === 'slug' ? parsedQuery.subfile : undefined)
  const safeSubfile = requestedFile !== undefined ? sanitizeSubfile(requestedFile) : undefined
  if (requestedFile !== undefined && safeSubfile === undefined) {
    return { found: false, reason: `invalid --file path "${requestedFile}"` }
  }

  if (parsedQuery.kind === 'bug') {
    const onDisk = findBugInWorkingTree(backlogRoot, parsedQuery.bugId)
    if (onDisk !== undefined) {
      return {
        found: true,
        location: 'working-tree',
        path: onDisk.path,
        content: readFileSync(onDisk.abs, 'utf8'),
      }
    }
  } else {
    const onDisk = findSlugInWorkingTree(backlogRoot, parsedQuery.slug, safeSubfile)
    if (onDisk !== undefined) {
      return {
        found: true,
        location: 'working-tree',
        path: onDisk.path,
        content: readFileSync(onDisk.abs, 'utf8'),
        ...(onDisk.files !== undefined ? { files: onDisk.files } : {}),
      }
    }
  }

  const overview = listBacklogEpochs(backlogRoot)
  if (!overview.hasLedger) {
    return { found: false, reason: `not found in working tree and _backlog/_archive/ledger.json does not exist (${query})` }
  }
  if (overview.error !== undefined || overview.ledger === undefined) {
    return { found: false, reason: overview.error ?? 'invalid ledger.json' }
  }
  const { ledger } = overview

  if (parsedQuery.kind === 'bug') {
    const epoch = findEpochForBugId(ledger, parsedQuery.bugId)
    if (epoch === undefined) {
      return { found: false, reason: `BUG-${parsedQuery.bugId} not found in working tree or cold ledger` }
    }
    const tree = runGit(resolvedRoot, ['ls-tree', '--name-only', epoch.parentSha, '_backlog/_archive/fixed_bugs/'])
    if (tree.status !== 0) {
      return { found: false, reason: explainGitFailure(epoch.parentSha, tree.stderr.trim() || tree.stdout.trim()) }
    }
    const matchedPath = tree.stdout
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
      .find(p => parseBugIdFromFilename(basename(p)) === parsedQuery.bugId)
    if (matchedPath === undefined) {
      return { found: false, reason: `BUG-${parsedQuery.bugId} recorded in ${epoch.id} (${epoch.parentSha}) but missing in git tree` }
    }
    const shown = runGit(resolvedRoot, ['show', `${epoch.parentSha}:${matchedPath}`])
    if (shown.status !== 0) {
      return { found: false, reason: explainGitFailure(epoch.parentSha, shown.stderr.trim()) }
    }
    return { found: true, location: 'git-history', epoch, path: matchedPath, content: shown.stdout }
  }

  const issueEpoch = findEpochForSettledIssue(ledger, parsedQuery.slug)
  if (issueEpoch !== undefined) {
    const relPath = `_backlog/_archive/settled_issues/${parsedQuery.slug}.md`
    const shown = runGit(resolvedRoot, ['show', `${issueEpoch.parentSha}:${relPath}`])
    if (shown.status !== 0) {
      return { found: false, reason: explainGitFailure(issueEpoch.parentSha, shown.stderr.trim()) }
    }
    return { found: true, location: 'git-history', epoch: issueEpoch, path: relPath, content: shown.stdout }
  }

  const researchEpoch = findEpochForResearch(ledger, parsedQuery.slug)
  if (researchEpoch !== undefined) {
    const base = `_backlog/_archive/research/${parsedQuery.slug}`
    const tree = runGit(resolvedRoot, ['ls-tree', '-r', '--name-only', researchEpoch.parentSha, `${base}/`])
    if (tree.status !== 0) {
      return { found: false, reason: explainGitFailure(researchEpoch.parentSha, tree.stderr.trim() || tree.stdout.trim()) }
    }
    const files = tree.stdout
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
      .map(p => p.slice(`${base}/`.length))
    const targetSub = safeSubfile ?? 'README.md'
    if (!files.includes(targetSub)) {
      return { found: false, reason: `file "${targetSub}" not found in archived research "${parsedQuery.slug}" (available: ${files.join(', ')})` }
    }
    const relPath = `${base}/${targetSub}`
    const shown = runGit(resolvedRoot, ['show', `${researchEpoch.parentSha}:${relPath}`])
    if (shown.status !== 0) {
      return { found: false, reason: explainGitFailure(researchEpoch.parentSha, shown.stderr.trim()) }
    }
    return { found: true, location: 'git-history', epoch: researchEpoch, path: relPath, files, content: shown.stdout }
  }

  return { found: false, reason: `"${query}" not found in working tree or cold ledger` }
}

function printOverview(overview: BacklogEpochOverview): void {
  if (!overview.hasLedger) {
    console.log('backlog:history: _backlog/_archive/ledger.json 尚未创建（尚无冷史出树记录）。')
    return
  }
  if (overview.error !== undefined || overview.ledger === undefined) {
    console.error(`backlog:history: 账本解析失败: ${overview.error ?? 'unknown error'}`)
    process.exit(1)
  }
  const { ledger } = overview
  console.log(
    `backlog:history L1 ledger v${ledger.version}｜watermark=BUG-${overview.watermarkBugId}`
    + `｜已出树: bugs=${overview.prunedCounts.fixed_bugs}, issues=${overview.prunedCounts.settled_issues}, research=${overview.prunedCounts.research}`,
  )
  for (const epoch of ledger.epochs) {
    const intervalsText = epoch.bugIntervals.map(([lo, hi]) => (lo === hi ? `${lo}` : `${lo}-${hi}`)).join(', ') || '—'
    console.log(
      `  ${epoch.id} (${epoch.date}, parent=${epoch.parentSha.slice(0, 12)}): `
      + `bugs=${epoch.counts.fixed_bugs} [${intervalsText}], `
      + `issues=${epoch.counts.settled_issues}, research=${epoch.counts.research}`,
    )
    for (const rs of epoch.researchSummaries) {
      console.log(`    research ${rs.slug} (${rs.archivedDate ?? epoch.date}): ${rs.summary}`)
    }
  }
}

function main(argv: readonly string[] = process.argv.slice(2)): void {
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
  const listMode = argv.includes('--list')
  const pathOnly = argv.includes('--path-only')
  let file: string | undefined
  let query: string | undefined

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === undefined || arg === '--' || arg === '--list' || arg === '--path-only') continue
    if (arg === '--file') {
      file = argv[i + 1]
      if (file === undefined) {
        console.error('backlog:history: --file requires a relative filename')
        process.exit(2)
      }
      i += 1
    } else if (arg.startsWith('--')) {
      console.error(`backlog:history: unknown flag "${arg}"`)
      process.exit(2)
    } else if (query === undefined) {
      query = arg
    } else {
      console.error(`backlog:history: unexpected extra argument "${arg}"`)
      process.exit(2)
    }
  }

  if (listMode) {
    printOverview(listBacklogEpochs(join(repoRoot, '_backlog')))
    process.exit(0)
  }
  if (query === undefined) {
    console.error('backlog:history: usage: pnpm backlog:history -- --list | pnpm backlog:history <BUG-id|slug> [--file <rel>] [--path-only]')
    process.exit(2)
  }

  const res = lookupBacklogHistory({ repoRoot, query, ...(file !== undefined ? { file } : {}) })
  if (!res.found) {
    console.error(`backlog:history: ${res.reason}`)
    process.exit(1)
  }

  const header = res.location === 'working-tree'
    ? `[L0 working-tree] ${res.path}`
    : `[L2 ${res.epoch.id} @ ${res.epoch.parentSha.slice(0, 12)}] ${res.path}`
  console.log(header)
  if (res.files !== undefined) {
    console.log(`files: ${res.files.join(', ')}`)
  }
  if (!pathOnly) {
    console.log('---')
    process.stdout.write(res.content)
    if (!res.content.endsWith('\n')) process.stdout.write('\n')
  }
  process.exit(0)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
