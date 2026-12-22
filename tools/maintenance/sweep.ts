#!/usr/bin/env node
/**
 * `pnpm sweep` —— 仓内 `runtime/tmp/` 与 `runtime/reports/` 的分级清扫机制（根 AGENTS.md 硬规则 9）。
 *
 * 规矩：
 *   - `runtime/harness-home/`（隔离开发态 home）与 `runtime/state/`（活实例账本）永不被本工具触碰；
 *   - `runtime/tmp/` 全部视为可回收 scratch，按两层纪律清扫：
 *       · 多跑次工具槽（`vitest/`、`evals/`、`scratch/` 展开一层；`cdp/`、`release/` 展开两层）
 *         按各自子项单独判定 mtime 与 lsof，避免"刚跑过一次测试/CDP 就整桶永久保活"；
 *       · 删完过期子项后自动修剪空容器目录；
 *   - `--reports` 可选清扫 `runtime/reports/evals/`（按最新 N 份保留，默认 5 份）。
 *
 * 保护规则（默认 dry-run 只列不删；`--apply` 才落锤，按判定顺序）：
 *   ① `--keep <名字>` 白名单——人显式点名保留（匹配相对路径或顶层槽名）；
 *   ② mtime 新于 `--min-age-minutes`（默认 60）——在途保护窗；
 *   ③ lsof 显示有打开句柄的条目——活进程还在用（`--apply` 在 lsof 不可用时 fail-closed 拒跑）。
 *
 * 用法（仓根）：
 *   pnpm sweep                                       # dry-run：列出将删条目与保留原因
 *   pnpm sweep --apply                               # 真删过期 tmp 条目
 *   pnpm sweep --scratch [--apply]                   # 只清 scratch/ 与根层散落文件/未知目录
 *   pnpm sweep --all-tmp [--apply]                   # 大扫除（--min-age-minutes 0，只留活句柄）
 *   pnpm sweep --reports [--keep-reports 5] [--apply]# 保留最新 N 份 eval 报告，清理更早报告
 *   pnpm sweep --root <dir>                          # 清扫任意目录（可测性；默认 <repo>/runtime/tmp）
 * 退出码：0 = 正常；1 = --apply 因 lsof 不可用拒跑；2 = 参数错。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, realpathSync, rmSync, rmdirSync, type Stats } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RUNTIME_TMP_BUCKETS, repoRoot, tmpRoot } from '../dev/tmp.ts'

/**
 * 稳定工具槽集合（从 `tools/dev/tmp.ts` 单一真源派生；不归入 `--scratch` 散落物）。
 */
export const KNOWN_TOOL_BUCKETS = new Set(
  Object.keys(RUNTIME_TMP_BUCKETS).filter(name => name !== 'scratch'),
)

/**
 * 各槽位展开深度（从 `tools/dev/tmp.ts` 单一真源派生，外加历史 `chrome-profile` 兼容）。
 */
export const DEFAULT_BUCKET_DEPTHS: Readonly<Record<string, number>> = {
  ...Object.fromEntries(Object.entries(RUNTIME_TMP_BUCKETS).map(([name, meta]) => [name, meta.depth])),
  'chrome-profile': 1,
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * `lsof +D <root>` 收集 root 下的打开路径集（机器可读形态 `-Fn`）。
 * 仅在 `status === 0` 或合法空结果（`status === 1` 且无 `signal`/`code`/stderr）时放行；
 * 其余错误（`ENOENT`、`ERR_CHILD_PROCESS_STDIO_MAXBUFFER`、信号终止、`status > 1` 等）一律 fail-closed 抛错。
 */
export function collectOpenPaths(
  root: string,
  runLsof: (args: readonly string[]) => Buffer | string = args => execFileSync('lsof', args, { maxBuffer: 64 * 1024 * 1024 }),
): string[] {
  const rootPath = resolve(root)
  if (!existsSync(rootPath)) throw new Error(`lsof 无从扫描：根目录不存在（${rootPath}）`)
  let stdout = ''
  let stderr = ''
  try {
    stdout = runLsof(['-Fn', '+D', rootPath]).toString('utf8')
  } catch (error) {
    if (!isRecord(error)) {
      throw new Error(`lsof 扫描失败：${String(error)}`)
    }
    if (error.code === 'ENOENT') {
      throw new Error('lsof 不可用：系统里没有 lsof 二进制')
    }
    stdout = typeof error.stdout === 'string' ? error.stdout : Buffer.isBuffer(error.stdout) ? error.stdout.toString('utf8') : ''
    stderr = typeof error.stderr === 'string' ? error.stderr : Buffer.isBuffer(error.stderr) ? error.stderr.toString('utf8') : ''
    const isCleanEmptyExit = error.status === 1 && error.signal == null && error.code == null && stderr === ''
    if (!isCleanEmptyExit) {
      const fmt = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(v))
      const detail = [
        error.code != null ? `code=${fmt(error.code)}` : '',
        error.status != null ? `status=${fmt(error.status)}` : '',
        error.signal != null ? `signal=${fmt(error.signal)}` : '',
        stderr !== '' ? `stderr=${stderr.slice(0, 200)}` : '',
      ].filter(Boolean).join(', ')
      throw new Error(`lsof 扫描失败（${detail || 'unknown error'}）`)
    }
  }
  return [...new Set(stdout.split('\n').filter(line => line.startsWith('n')).map(line => line.slice(1)).filter(Boolean))]
}

/** 目录的递归字节数与最新 mtime（lstat：不跟符号链接）。 */
function treeStats(directory: string): { readonly bytes: number; readonly maxMtimeMs: number } {
  let bytes = 0
  let maxMtimeMs = 0
  const visit = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      try {
        const stat = lstatSync(join(dir, name))
        if (stat.mtimeMs > maxMtimeMs) maxMtimeMs = stat.mtimeMs
        if (stat.isDirectory()) visit(join(dir, name))
        else bytes += stat.size
      } catch {
        // 扫描途中的增删竞态：跳过这一项。
      }
    }
  }
  try {
    visit(directory)
  } catch {
    return { bytes: 0, maxMtimeMs: 0 }
  }
  return { bytes, maxMtimeMs }
}

export interface SweepTarget {
  readonly rel: string
  readonly path: string
  readonly top: string
  readonly stat: Stats
}

/**
 * 展开容器桶得到实际清扫目标列表（相对 root 的 POSIX 路径）。
 */
export function collectSweepTargets(
  rootPath: string,
  bucketDepths: Readonly<Record<string, number>> = DEFAULT_BUCKET_DEPTHS,
  scratchOnly = false,
): SweepTarget[] {
  if (!existsSync(rootPath)) return []
  const targets: SweepTarget[] = []

  const expand = (dir: string, relPrefix: string, top: string, remainingDepth: number): void => {
    let names: string[]
    try {
      names = readdirSync(dir).sort()
    } catch {
      return
    }
    for (const name of names) {
      const path = join(dir, name)
      const rel = relPrefix === '' ? name : `${relPrefix}/${name}`
      let stat: Stats
      try {
        stat = lstatSync(path)
      } catch {
        continue
      }
      if (remainingDepth > 1 && stat.isDirectory()) {
        expand(path, rel, top, remainingDepth - 1)
      } else {
        targets.push({ rel, path, top, stat })
      }
    }
  }

  for (const name of readdirSync(rootPath).sort()) {
    if (scratchOnly && name !== 'scratch' && KNOWN_TOOL_BUCKETS.has(name)) continue
    const path = join(rootPath, name)
    let stat: Stats
    try {
      stat = lstatSync(path)
    } catch {
      continue
    }
    const depth = bucketDepths[name] ?? 0
    if (depth > 0 && stat.isDirectory()) {
      expand(path, name, name, depth)
    } else {
      targets.push({ rel: name, path, top: name, stat })
    }
  }
  return targets
}

export interface SweepPlanEntry {
  readonly name: string
  readonly path: string
  readonly type: 'dir' | 'symlink' | 'file'
  readonly bytes: number
  readonly mtimeMs: number
  readonly ageMinutes: number
  action: 'keep' | 'delete'
  reason: 'expired' | 'keep' | 'min-age' | 'open-handle'
}

export interface SweepPlan {
  readonly root: string
  readonly minAgeMinutes: number
  readonly entries: SweepPlanEntry[]
}

/**
 * 产出清扫计划（纯读，不删任何东西）。
 */
export function planSweep({
  root,
  minAgeMinutes = 60,
  keep = [],
  openPaths = [],
  bucketDepths = DEFAULT_BUCKET_DEPTHS,
  scratchOnly = false,
}: {
  readonly root: string
  readonly minAgeMinutes?: number
  readonly keep?: readonly string[]
  readonly openPaths?: readonly string[]
  readonly bucketDepths?: Readonly<Record<string, number>>
  readonly scratchOnly?: boolean
}): SweepPlan {
  const rootPath = resolve(root)
  const cutoffMs = Date.now() - minAgeMinutes * 60_000
  const keepSet = new Set(keep)
  const openResolved = openPaths.map((p) => {
    try {
      return realpathSync(p)
    } catch {
      return resolve(p)
    }
  })

  const entries: SweepPlanEntry[] = []
  for (const target of collectSweepTargets(rootPath, bucketDepths, scratchOnly)) {
    const { rel, path, top, stat } = target
    const stats = stat.isDirectory() ? treeStats(path) : { bytes: stat.size, maxMtimeMs: stat.mtimeMs }
    const mtimeMs = Math.max(stat.mtimeMs, stats.maxMtimeMs)
    const entry: SweepPlanEntry = {
      name: rel,
      path,
      type: stat.isDirectory() ? 'dir' : stat.isSymbolicLink() ? 'symlink' : 'file',
      bytes: stats.bytes,
      mtimeMs,
      ageMinutes: Math.max(0, Math.round((Date.now() - mtimeMs) / 60_000)),
      action: 'keep',
      reason: 'expired',
    }
    let openUnderIt = false
    try {
      const real = realpathSync(path)
      openUnderIt = openResolved.some(open => open === real || open.startsWith(real + sep))
    } catch {
      // 竞态消失：交由 apply 阶段 force 兜底。
    }
    if (keepSet.has(rel) || keepSet.has(top)) entry.reason = 'keep'
    else if (mtimeMs > cutoffMs) entry.reason = 'min-age'
    else if (openUnderIt) entry.reason = 'open-handle'
    else entry.action = 'delete'
    entries.push(entry)
  }
  return { root: rootPath, minAgeMinutes, entries }
}

/**
 * 删除已清空的中间容器目录（向上修剪至 root，绝不删 root 本身）。
 */
export function pruneEmptyParents(rootPath: string, deletedPaths: readonly string[]): void {
  const resolvedRoot = resolve(rootPath)
  const candidates = new Set<string>()
  for (const deleted of deletedPaths) {
    let cur = dirname(resolve(deleted))
    while (cur !== resolvedRoot && cur.startsWith(resolvedRoot + sep)) {
      candidates.add(cur)
      cur = dirname(cur)
    }
  }
  // 从深到浅尝试 rmdir：只有真为空时才删掉。
  for (const dir of [...candidates].sort((a, b) => b.length - a.length)) {
    try {
      if (existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir)
    } catch {
      // 非空或并发写入：跳过。
    }
  }
}

/**
 * 执行计划里 action='delete' 的条目，并修剪已空的父容器目录。
 */
export function applySweep(plan: {
  readonly root: string
  readonly entries: ReadonlyArray<{ readonly name: string; readonly path: string; readonly action: string }>
}): string[] {
  const deleted: string[] = []
  const deletedPaths: string[] = []
  for (const entry of plan.entries) {
    if (entry.action !== 'delete') continue
    rmSync(entry.path, { recursive: true, force: true })
    deleted.push(entry.name)
    deletedPaths.push(entry.path)
  }
  if (deletedPaths.length > 0) pruneEmptyParents(plan.root, deletedPaths)
  return deleted
}

export type RunSweepResult =
  | { readonly refused: 'lsof-unavailable'; readonly detail: string; readonly deleted: [] }
  | { readonly lsof: 'injected' | 'collected' | 'unavailable'; readonly warning?: string; readonly plan: SweepPlan; readonly deleted: string[] }

/**
 * 一次完整 `runtime/tmp/` 清扫（CLI 与测试共用）。
 */
export function runSweep({
  root,
  apply = false,
  minAgeMinutes = 60,
  keep = [],
  openPaths,
  bucketDepths = DEFAULT_BUCKET_DEPTHS,
  scratchOnly = false,
}: {
  readonly root: string
  readonly apply?: boolean
  readonly minAgeMinutes?: number
  readonly keep?: readonly string[]
  readonly openPaths?: readonly string[]
  readonly bucketDepths?: Readonly<Record<string, number>>
  readonly scratchOnly?: boolean
}): RunSweepResult {
  if (openPaths !== undefined) {
    const plan = planSweep({ root, minAgeMinutes, keep, openPaths, bucketDepths, scratchOnly })
    return { lsof: 'injected', plan, deleted: apply ? applySweep(plan) : [] }
  }
  const rootPath = resolve(root)
  if (!existsSync(rootPath)) {
    const plan = planSweep({ root: rootPath, minAgeMinutes, keep, openPaths: [], bucketDepths, scratchOnly })
    return { lsof: 'collected', plan, deleted: [] }
  }
  let resolvedOpenPaths: string[]
  let warning: string | undefined
  try {
    resolvedOpenPaths = collectOpenPaths(rootPath)
  } catch (error) {
    if (apply) {
      return { refused: 'lsof-unavailable', detail: String(error instanceof Error ? error.message : error), deleted: [] }
    }
    warning = String(error instanceof Error ? error.message : error)
    resolvedOpenPaths = []
  }
  const plan = planSweep({ root: rootPath, minAgeMinutes, keep, openPaths: resolvedOpenPaths, bucketDepths, scratchOnly })
  return {
    lsof: warning === undefined ? 'collected' : 'unavailable',
    ...(warning !== undefined ? { warning } : {}),
    plan,
    deleted: apply ? applySweep(plan) : [],
  }
}

export interface ReportSweepEntry {
  readonly name: string
  readonly path: string
  readonly mtimeMs: number
  readonly bytes: number
  readonly action: 'keep' | 'delete'
  readonly reason: 'keep-latest' | 'older-report'
}

export interface ReportsSweepResult {
  readonly root: string
  readonly keepLatest: number
  readonly entries: ReportSweepEntry[]
  readonly deleted: string[]
}

/**
 * 清扫 `runtime/reports/evals/`：按 mtime 从新到旧保留最近 `keepLatest` 份报告。
 */
export function runReportsSweep({
  reportsRoot = join(repoRoot, 'runtime', 'reports', 'evals'),
  keepLatest = 5,
  apply = false,
}: {
  readonly reportsRoot?: string
  readonly keepLatest?: number
  readonly apply?: boolean
} = {}): ReportsSweepResult {
  const rootPath = resolve(reportsRoot)
  if (!existsSync(rootPath)) return { root: rootPath, keepLatest, entries: [], deleted: [] }
  const items: Array<{ readonly name: string; readonly path: string; readonly mtimeMs: number; readonly bytes: number }> = []
  for (const name of readdirSync(rootPath)) {
    const path = join(rootPath, name)
    try {
      const stat = lstatSync(path)
      if (!stat.isFile()) continue
      items.push({ name, path, mtimeMs: stat.mtimeMs, bytes: stat.size })
    } catch {
      // ignore
    }
  }
  items.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name))
  const entries: ReportSweepEntry[] = items.map((item, idx) => ({
    ...item,
    action: idx < keepLatest ? 'keep' : 'delete',
    reason: idx < keepLatest ? 'keep-latest' : 'older-report',
  }))
  const deleted: string[] = []
  if (apply) {
    for (const entry of entries) {
      if (entry.action !== 'delete') continue
      rmSync(entry.path, { force: true })
      deleted.push(entry.name)
    }
  }
  return { root: rootPath, keepLatest, entries, deleted }
}

/** 人读的大小（B/KB/MB/GB，一位小数）。 */
function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = -1
  do {
    value /= 1024
    unit += 1
  } while (value >= 1024 && unit < units.length - 1)
  return `${value.toFixed(1)} ${units[unit] ?? 'TB'}`
}

const when = (mtimeMs: number): string => new Date(mtimeMs).toISOString().replace('T', ' ').slice(0, 16)

const REASON_TEXT: Readonly<Record<string, string>> = {
  keep: '--keep 白名单',
  'min-age': 'mtime 在保护窗内',
  'open-handle': '有打开句柄（lsof）',
}

export type SweepArgvResult =
  | { readonly ok: true; readonly argv: readonly string[] }
  | { readonly ok: false; readonly error: string }

/**
 * BUG-872: strict flag normalization. Unknown flags / stray positionals are rejected (exit 2),
 * and `--flag=value` is accepted for the value flags (`--flag value` normal form).
 * @param argv - Raw CLI arguments.
 * @returns Normalized argv or an error message.
 */
export function normalizeSweepArgv(argv: readonly string[]): SweepArgvResult {
  const booleanFlags = new Set(['--apply', '--scratch', '--all-tmp', '--reports'])
  const valueFlags = new Set(['--root', '--min-age-minutes', '--keep', '--keep-reports'])
  const out: string[] = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === undefined) continue
    const eq = arg.indexOf('=')
    const hasEq = arg.startsWith('--') && eq > 0
    const name = hasEq ? arg.slice(0, eq) : arg
    const inline = hasEq ? arg.slice(eq + 1) : undefined
    if (booleanFlags.has(name)) {
      if (hasEq) return { ok: false, error: `${name} does not take a value` }
      out.push(name)
      continue
    }
    if (valueFlags.has(name)) {
      let value: string | undefined = inline
      if (value === undefined) {
        const next = argv[i + 1]
        // A dash-prefixed next token is another flag, not a value (standard strict parsing).
        if (next === undefined || next.startsWith('-')) return { ok: false, error: `${name} requires a value` }
        value = next
        i += 1
      }
      if (value === undefined || value === '') return { ok: false, error: `${name} requires a value` }
      out.push(name, value)
      continue
    }
    if (arg.startsWith('-')) return { ok: false, error: `unknown flag: ${arg}` }
    return { ok: false, error: `unexpected argument: ${arg}` }
  }
  return { ok: true, argv: out }
}

/** CLI：解析参数 -> runSweep / runReportsSweep -> 打印。 */
function main(argv: readonly string[] = process.argv.slice(2)): void {
  const normalized = normalizeSweepArgv(argv)
  if (!normalized.ok) {
    console.error(`sweep: ${normalized.error}`)
    process.exit(2)
  }
  argv = normalized.argv
  const apply = argv.includes('--apply')
  const scratchOnly = argv.includes('--scratch')
  const allTmp = argv.includes('--all-tmp')
  const reportsMode = argv.includes('--reports')

  if (reportsMode) {
    let keepLatest = 5
    const keepAt = argv.indexOf('--keep-reports')
    if (keepAt >= 0) {
      keepLatest = Number(argv[keepAt + 1])
      if (!Number.isInteger(keepLatest) || keepLatest < 0) {
        console.error('sweep: --keep-reports 需要一个非负整数')
        process.exit(2)
      }
    }
    const res = runReportsSweep({ keepLatest, apply })
    const deletable = res.entries.filter(e => e.action === 'delete')
    const kept = res.entries.filter(e => e.action === 'keep')
    console.log(`sweep reports: ${res.root}${apply ? '（--apply）' : '（dry-run）'}｜保留最新 ${keepLatest} 份｜共 ${res.entries.length} 份（将删 ${deletable.length} / 保留 ${kept.length}）`)
    for (const entry of deletable) console.log(`  将删  ${entry.name}  ${sizeText(entry.bytes)}  ${when(entry.mtimeMs)}`)
    for (const entry of kept) console.log(`  保留  ${entry.name}  ${sizeText(entry.bytes)}  ${when(entry.mtimeMs)}`)
    if (apply && res.deleted.length > 0) console.log(`已删 ${res.deleted.length} 份报告`)
    process.exit(0)
  }

  const rootAt = argv.indexOf('--root')
  const rootGiven = rootAt >= 0 ? argv[rootAt + 1] : tmpRoot
  if (rootGiven === undefined || rootGiven === '') {
    console.error('sweep: --root 需要一个目录参数')
    process.exit(2)
  }
  let minAgeMinutes = allTmp ? 0 : 60
  const minAt = argv.indexOf('--min-age-minutes')
  if (minAt >= 0) {
    minAgeMinutes = Number(argv[minAt + 1])
    if (!Number.isFinite(minAgeMinutes) || minAgeMinutes < 0) {
      console.error('sweep: --min-age-minutes 需要一个非负数字')
      process.exit(2)
    }
  }
  const keep: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const keepVal = argv[i + 1]
    if (argv[i] === '--keep' && keepVal !== undefined && keepVal !== '') keep.push(keepVal)
  }

  const result = runSweep({ root: rootGiven, apply, minAgeMinutes, keep, scratchOnly })
  if ('refused' in result) {
    console.error(`sweep: 已拒跑（--apply 需要打开句柄判据，而 ${result.detail}）——一个条目都没删`)
    process.exit(1)
  }
  const { plan, deleted } = result
  const deletable = plan.entries.filter(entry => entry.action === 'delete')
  const kept = plan.entries.filter(entry => entry.action === 'keep')
  const deleteBytes = deletable.reduce((sum, e) => sum + e.bytes, 0)
  const keepBytes = kept.reduce((sum, e) => sum + e.bytes, 0)
  const scopeLabel = scratchOnly ? '｜范围 scratch+散落物' : ''
  console.log(`sweep: ${plan.root}${apply ? '（--apply）' : '（dry-run——不带 --apply 只列不删）'}`
    + `｜窗口 ${plan.minAgeMinutes} 分钟${scopeLabel}｜条目 ${plan.entries.length}（将删 ${deletable.length} [${sizeText(deleteBytes)}] / 保留 ${kept.length} [${sizeText(keepBytes)}]）`)
  if (result.warning !== undefined) console.log(`警告：${result.warning}（本次计划未考虑打开句柄）`)
  if (plan.entries.length === 0) {
    console.log('（根不存在或为空——没有可清扫的条目）')
    process.exit(0)
  }
  for (const entry of deletable) {
    console.log(`  将删  ${entry.name}${entry.type === 'dir' ? '/' : ''}  ${sizeText(entry.bytes)}  ${when(entry.mtimeMs)}  (${entry.ageMinutes} 分钟前)`)
  }
  for (const entry of kept) {
    console.log(`  保留  ${entry.name}${entry.type === 'dir' ? '/' : ''}  ${sizeText(entry.bytes)}  ${when(entry.mtimeMs)}  （${REASON_TEXT[entry.reason] ?? entry.reason}）`)
  }
  const openHeld = kept.filter(e => e.reason === 'open-handle')
  if (openHeld.length > 0) {
    console.log(`提示：有 ${openHeld.length} 项被活进程占用（可用 lsof +D <路径> 排查孤儿进程）`)
  }
  if (apply && deleted.length > 0) console.log(`已删 ${deleted.length} 条（释放约 ${sizeText(deleteBytes)}）`)
  process.exit(0)
}

// 只在直接运行时做 IO/打印；被 import（测试）时不动文件系统。
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
