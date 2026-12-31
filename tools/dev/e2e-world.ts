#!/usr/bin/env node
/**
 * 测试世界（`runtime/e2e/`）的唯一入口与路径真源。
 *
 * 为什么存在：`runtime/harness-home` 是用户会通过 `pnpm start` 打开的持久 dev home；历史上
 * E2E / 实时探针测试也在它上面直接跑，导致 sessions、matters、deliverables、memory proposals
 * 与 desk 测试文件在重启后仍然出现（研究见 `_backlog/research/261216-e2e-test-data-isolation/`）。
 * 本模块把**所有测试数据**物理收进 `runtime/e2e/`：
 *   - `home/`：持久交互测试 home（`pnpm e2e:ui` / `pnpm e2e:dsh` 用），失败现场可留在这里；
 *   - `runs/<tool>-<stamp>-<random>/`：自动化 E2E / 探针的每次隔离 home（成功删、失败留）。
 *
 * 入口（`package.json`）：
 *   pnpm e2e:ui [start args]       # 在测试 home 起 Web（preflight 与用户 dev 实例同一套）
 *   pnpm e2e:dsh [dsh args]        # 在测试 home 跑 headless / CLI 探针
 *   pnpm e2e:clean [--runs] [--dry-run]  # 清测试区（不动 runtime/harness-home）
 *
 * 安全边界：
 *   - 任何入口都只解析到 `runtime/e2e/` 之下；目标等于 `runtime/harness-home` 或越界立刻 fail-closed；
 *   - 测试 home 的凭据是从 dev home 只读解析后，以 0600 副本 stage（不软链、不回写）；
 *   - 清理命令只删测试区，缺少本模块写的 marker 时拒绝（不删来源不明的数据）。
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  describeCredentialSource,
  resolveDshLiveCredentials,
  stageIsolatedCredentials,
} from './lib/dev-credentials.ts'
import { repoRoot, runtimeRoot } from './tmp.ts'

/** 测试区目录名（`runtime/` 下唯一的测试数据顶层区）。 */
export const E2E_ZONE_NAME = 'e2e'
/** 测试区根的 marker 文件名；只允许清理带此标记的测试区。 */
export const E2E_ZONE_MARKER = '.e2e-zone'
/** 每次自动化 run 的 marker 文件名。 */
export const E2E_RUN_MARKER = '.e2e-run'

export interface E2ePaths {
  readonly root: string
  readonly home: string
  readonly runs: string
}

export interface PreparedE2eHome {
  readonly home: string
  readonly credentialState: 'staged' | 'existing' | 'absent'
  readonly credentialSource?: string
}

export interface CleanE2eOptions {
  /** 只清 `runs/`（自动化失败现场），保留交互测试 `home/`。 */
  readonly runsOnly?: boolean
  /** 只列出将删除的目标，不落盘。 */
  readonly dryRun?: boolean
  /** 测试可注入的 `runtime/` 基目录；默认仓内 `runtime/`。 */
  readonly runtimeBase?: string
  /** 测试可关闭外部进程停止，避免碰真实账本。 */
  readonly stopInstances?: boolean
}

export interface CleanE2eResult {
  readonly removed: readonly string[]
  readonly target: string
  readonly dryRun: boolean
}

/** 从 `runtime/` 基目录派生测试区路径；全仓只此一处可以拼 `runtime/e2e`。 */
export function e2ePaths(runtimeBase: string = runtimeRoot): E2ePaths {
  const root = join(resolve(runtimeBase), E2E_ZONE_NAME)
  return { root, home: join(root, 'home'), runs: join(root, 'runs') }
}

function isInside(parent: string, candidate: string): boolean {
  const rel = relative(resolve(parent), resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * Resolve a path to its physical spelling for containment checks: the nearest existing ancestor
 * is realpath'd (symlinks resolved), then the missing suffix is re-appended lexically.
 */
function canonicalForContainment(target: string, depth = 0): string {
  if (depth > 32) return resolve(target)
  let current = resolve(target)
  const missing: string[] = []
  while (true) {
    let stat: ReturnType<typeof lstatSync> | undefined
    try {
      stat = lstatSync(current)
    } catch {
      const parent = dirname(current)
      if (parent === current) break
      missing.unshift(basename(current))
      current = parent
      continue
    }
    if (stat.isSymbolicLink()) {
      try {
        const linkTarget = resolve(dirname(current), readlinkSync(current))
        return canonicalForContainment(missing.length === 0 ? linkTarget : join(linkTarget, ...missing), depth + 1)
      } catch {
        break
      }
    }
    break
  }
  try { current = realpathSync(current) } catch { /* keep lexical */ }
  return missing.length === 0 ? current : join(current, ...missing)
}

/**
 * 测试区路径必须位于 `runtime/e2e/` 之内，且永远不能是（或位于）用户的 `runtime/harness-home`。
 * 用 realpath 物理拼写比较：`runtime/e2e/runs` 是指向 harness-home 的符号链时也要拒绝。
 * 任一条件不成立就抛错（fail-closed），调用方不要捕获后继续启动。
 */
export function assertIsolatedE2ePath(target: string, runtimeBase: string = runtimeRoot): void {
  const expected = e2ePaths(runtimeBase)
  const devHome = join(resolve(runtimeBase), 'harness-home')
  let rootIsSymlink = false
  try { rootIsSymlink = lstatSync(expected.root).isSymbolicLink() } catch { /* absent */ }
  if (rootIsSymlink) {
    throw new Error(`refusing to use a symlinked runtime/e2e root: ${expected.root}`)
  }
  const resolved = canonicalForContainment(target)
  const canonicalDevHome = canonicalForContainment(devHome)
  // BUG-948: anchor containment to the lexical `<canonical(runtimeBase)>/e2e` directory, never
  // realpath(expected.root), so a symlinked `runtime/e2e` cannot redirect outside containment.
  const canonicalRoot = join(canonicalForContainment(runtimeBase), E2E_ZONE_NAME)
  if (resolved === canonicalDevHome) {
    throw new Error(`refusing to use the dev home as an E2E target: ${resolved}`)
  }
  if (isInside(canonicalDevHome, resolved)) {
    throw new Error(`refusing to use a path inside the dev home as an E2E target: ${resolved}`)
  }
  if (!isInside(canonicalRoot, resolved)) {
    throw new Error(`refusing to use a path outside runtime/e2e: ${resolved}`)
  }
}

/**
 * 确保测试区根、交互 home、runs 与 marker 存在；重复调用幂等。
 */
export function ensureE2eZone(runtimeBase: string = runtimeRoot): E2ePaths {
  const paths = e2ePaths(runtimeBase)
  assertIsolatedE2ePath(paths.home, runtimeBase)
  assertIsolatedE2ePath(paths.runs, runtimeBase)
  mkdirSync(paths.home, { recursive: true, mode: 0o700 })
  mkdirSync(paths.runs, { recursive: true })
  const markerPath = join(paths.root, E2E_ZONE_MARKER)
  if (!existsSync(markerPath)) {
    writeFileSync(
      markerPath,
      `${JSON.stringify({
        kind: 'dsh-e2e-world',
        version: 1,
        purpose: 'All E2E / probe test data. Safe to remove with `pnpm e2e:clean`; never part of the dev home.',
      }, null, 2)}\n`,
      'utf8',
    )
  }
  return paths
}

/**
 * 为一次自动化 E2E / 探针 run 建一个全新的隔离 home（在 `runtime/e2e/runs/` 下）。
 * 目录名以工具名开头，成功 run 由调用方删除，失败 run 留给现场排查。
 */
export function createE2eRunHome(tool: string, runtimeBase: string = runtimeRoot): string {
  const paths = ensureE2eZone(runtimeBase)
  const slug = tool
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '') || 'run'
  const stamp = new Date().toISOString().replaceAll(/[-:.TZ]/gu, '').slice(0, 14)
  const runHome = mkdtempSync(join(paths.runs, `${slug}-${stamp}-`))
  assertIsolatedE2ePath(runHome, runtimeBase)
  writeFileSync(
    join(runHome, E2E_RUN_MARKER),
    `${JSON.stringify({ kind: 'dsh-e2e-run', tool, createdAt: new Date().toISOString() }, null, 2)}\n`,
    'utf8',
  )
  return runHome
}

/**
 * 准备持久测试 home：确保测试区存在，并把 dev home 的 DSH 凭据只读投影为测试 home 内
 * 0600 副本。无凭据时仍可启动（keyless / replay 场景），返回 `absent` 供入口打印提示。
 */
export function prepareE2eHome(options: {
  readonly runtimeBase?: string
  readonly stageCredentials?: boolean
} = {}): PreparedE2eHome {
  const runtimeBase = options.runtimeBase ?? runtimeRoot
  const paths = ensureE2eZone(runtimeBase)
  assertIsolatedE2ePath(paths.home, runtimeBase)
  chmodSync(paths.home, 0o700)
  if (options.stageCredentials === false) {
    return { home: paths.home, credentialState: existsSync(join(paths.home, '.credentials.yaml')) ? 'existing' : 'absent' }
  }
  const devHome = join(resolve(runtimeBase), 'harness-home')
  const credentials = resolveDshLiveCredentials({ repoRoot, devHome })
  if (credentials === undefined) {
    return {
      home: paths.home,
      credentialState: existsSync(join(paths.home, '.credentials.yaml')) ? 'existing' : 'absent',
    }
  }
  stageIsolatedCredentials(paths.home, credentials)
  return {
    home: paths.home,
    credentialState: 'staged',
    credentialSource: describeCredentialSource(credentials),
  }
}

function stopE2eInstances(home: string): void {
  const env = { ...process.env, ASSISTANT_DSH_HOME: home }
  const script = join(repoRoot, 'tools', 'dev', 'instance.ts')
  spawnSync(process.execPath, [script, '--stop', repoRoot, 'dev'], { cwd: repoRoot, env, stdio: 'ignore' })
  spawnSync(process.execPath, [script, '--stop-home-holders', repoRoot], { cwd: repoRoot, env, stdio: 'ignore' })
}

function removePath(path: string, dryRun: boolean): boolean {
  if (!existsSync(path)) return false
  if (!dryRun) rmSync(path, { recursive: true, force: true })
  return true
}

function collectRunDirs(runsRoot: string): string[] {
  if (!existsSync(runsRoot)) return []
  return readdirSync(runsRoot)
    .map(name => join(runsRoot, name))
    .filter((path) => {
      try {
        return statSync(path).isDirectory()
      } catch {
        return false
      }
    })
    .sort()
}

/**
 * 清理测试区：默认删整个 `runtime/e2e/`（先停该区实例），`--runs` 只删 `runs/`。
 * 仅接受带 `.e2e-zone` marker 的测试区；绝不触碰 `runtime/harness-home`。
 */
export function cleanE2eWorld(options: CleanE2eOptions = {}): CleanE2eResult {
  const runtimeBase = options.runtimeBase ?? runtimeRoot
  const paths = e2ePaths(runtimeBase)
  const dryRun = options.dryRun === true
  const runsOnly = options.runsOnly === true
  const target = runsOnly ? paths.runs : paths.root
  assertIsolatedE2ePath(target, runtimeBase)
  if (!existsSync(target)) return { removed: [], target, dryRun }
  if (!existsSync(join(paths.root, E2E_ZONE_MARKER))) {
    throw new Error(`refusing to delete ${paths.root}: missing ${E2E_ZONE_MARKER} marker (not created by pnpm e2e)`)
  }
  const removed = runsOnly ? collectRunDirs(paths.runs) : [paths.root]
  if (dryRun) return { removed, target, dryRun }
  if (options.stopInstances !== false) stopE2eInstances(paths.home)
  if (runsOnly) {
    for (const dir of removed) removePath(dir, false)
  } else {
    removePath(paths.root, false)
  }
  return { removed, target, dryRun }
}

function printPreparedHome(prepared: PreparedE2eHome): void {
  console.error(`[e2e] isolated test home: ${prepared.home}`)
  console.error('[e2e] this is not the dev home (runtime/harness-home); clean it with `pnpm e2e:clean`')
  if (prepared.credentialState === 'staged') {
    console.error(`[e2e] staged isolated credentials (${prepared.credentialSource ?? 'unknown source'})`)
  } else if (prepared.credentialState === 'existing') {
    console.error('[e2e] using the credentials already present in the test home')
  } else {
    console.error('[e2e] no DeepSeek credential found in the dev home; the test home starts keyless')
  }
}

function runInherit(command: string, args: readonly string[], env: NodeJS.ProcessEnv): number {
  const result = spawnSync(command, [...args], { cwd: repoRoot, env, stdio: 'inherit' })
  if (result.error !== undefined) {
    console.error(`[e2e] failed to run ${command}: ${result.error.message}`)
    return 1
  }
  return result.status ?? 1
}

function e2eEnv(home: string): NodeJS.ProcessEnv {
  // The E2E world never claims the dev default port: it lets the OS assign one (0). A caller's
  // ASSISTANT_DEV_PORT is deliberately overridden here so the test world cannot collide with
  // the user's `pnpm start` instance.
  return { ...process.env, ASSISTANT_DSH_HOME: home, ASSISTANT_DEV_PORT: '0' }
}

function runStart(args: readonly string[]): number {
  const prepared = prepareE2eHome()
  printPreparedHome(prepared)
  const env = e2eEnv(prepared.home)
  return runInherit('bash', [join(repoRoot, 'tools', 'dev', 'start.sh'), ...args], env)
}

function runDsh(args: readonly string[]): number {
  const prepared = prepareE2eHome()
  printPreparedHome(prepared)
  const env = e2eEnv(prepared.home)
  const setupStatus = runInherit('bash', [join(repoRoot, 'tools', 'dev', 'setup.sh')], env)
  if (setupStatus !== 0) return setupStatus
  return runInherit(process.execPath, [join(repoRoot, 'tools', 'dev', 'dsh.ts'), ...args], env)
}

function runClean(args: readonly string[]): number {
  const runsOnly = args.includes('--runs')
  const dryRun = args.includes('--dry-run')
  const unknown = args.filter(arg => arg !== '--runs' && arg !== '--dry-run')
  if (unknown.length > 0) {
    console.error(`usage: node tools/dev/e2e-world.ts clean [--runs] [--dry-run] (unknown: ${unknown.join(' ')})`)
    return 2
  }
  try {
    const result = cleanE2eWorld({ ...(runsOnly ? { runsOnly: true } : {}), ...(dryRun ? { dryRun: true } : {}) })
    if (result.removed.length === 0) {
      console.log(`nothing to clean under ${result.target}`)
      return 0
    }
    for (const target of result.removed) console.log(`${result.dryRun ? 'would remove' : 'removed'}: ${target}`)
    return 0
  } catch (error) {
    console.error(`[e2e] clean refused: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

function main(): void {
  const [, , command, ...args] = process.argv
  let status: number
  if (command === 'start') status = runStart(args)
  else if (command === 'dsh') status = runDsh(args)
  else if (command === 'clean') status = runClean(args)
  else {
    console.error('usage: node tools/dev/e2e-world.ts <start|dsh|clean> [args]')
    status = 2
  }
  if (status !== 0) process.exitCode = status
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
