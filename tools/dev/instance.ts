#!/usr/bin/env node
/**
 * dev Web 实例账本：让 `pnpm start` 在**已经有健康实例**时直接交接，而不是每次重造一个。
 *
 * 为什么需要（实测 2026-11-05）：一条 `pnpm start` 的热启动 ≈ 12.4s（setup 5.0s + boot 3.7s +
 * preflight 1.1s + 自证/杂项），冷启动那次 36.8s；而复用只需 preflight 的那 1.1s。开发时
 * "启动一下"按的往往是同一个实例——重造一个只是多等十几秒外加多一个端口。
 *
 * 判据保守：账本里记着没人杀、且**插件产物没有比它更新**才复用。陈旧实例最坏的样子是
 * "改了 lib/ 却没重建进浏览器"，所以任何 lib/、dev overlay、profile patch 的 mtime 晚于实例
 * 启动时刻，就判定该实例已经过期，交回调用方去新起一个（`tools/dev/start.sh` 会顺手收掉旧的）。
 * 技能正文（`presets/assistant/skills/**`）刻意不在判据里：它是活根，改技能不需要新进程。
 *
 * 账本住仓库内 `runtime/state/start/instance-<profile>-<tag>.json`（硬规则 9；`runtime/` 不入库）。
 * CLI（供 start.sh 调用，不给人敲）：
 *   node tools/dev/instance.ts --check  <repoRoot> <profile> [-- <dshArgs...>]   # 可复用→stdout 打 URL、exit 0
 *   node tools/dev/instance.ts --record <repoRoot> <profile> <url> <pid> [-- <dshArgs...>]
 *   node tools/dev/instance.ts --stop   <repoRoot>             # 收掉账本里的实例（连带进程组）
 *   node tools/dev/instance.ts --clear  <repoRoot>
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findLiveHomeHolders, verifyPidIsDshInstance, type PidContext } from './dev-probe-core.ts'

/**
 * 产物面：这些路径下任何文件比实例新，就说明实例加载的是旧代码。
 *
 * 只有 `lib/`：`presets/` 下全是技能正文（`presets/assistant/skills/**`），而技能目录是
 * `dsh-skill-filesystem` 的活根（provider 带监听、目录按请求重扫）——改技能不需要新进程，
 * 把它算进"必须重启"会让最常见的迭代（调一个 SKILL.md）白付一整次 boot。预设组合行本身
 * 走 `patchReload: live`（新会话取下一世代），同样不靠重启。
 */
const ARTIFACT_ROOTS = [
  'packages/dsh-smart-assistant/lib',
  'packages/dsh-smart-assistant/patches',
  'packages/dsh-smart-assistant/packs',
  'tools/dev/dev-tab-diag',
]

/**
 * pin 面：升级 vendor/dsh 后必须重启实例——它加载的 host/client 代码全来自那里。
 * 只看一个文件（升级簿记），因为整棵 vendor 树扫描太贵，而降 pin 一定会动这一行。
 */
const PIN_FILES = ['vendor/UPSTREAM.md']

export interface InstanceLedgerEntry {
  readonly profile?: unknown
  readonly home?: unknown
  readonly repoRoot?: unknown
  readonly pluginName?: unknown
  readonly port?: unknown
  readonly url?: unknown
  readonly pid?: unknown
  readonly startedAt?: unknown
  readonly dshArgs?: unknown
  readonly debug?: unknown
}

function normalizeRecordedArgs(raw: unknown): readonly string[] | undefined {
  if (raw === undefined) return []
  if (Array.isArray(raw) && raw.every(item => typeof item === 'string')) return raw
  return undefined
}

function extractPatchPaths(args: readonly string[]): string[] {
  const paths: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]
    if (token === '--patch') {
      const next = args[i + 1]
      if (next !== undefined && next !== '') {
        paths.push(next)
        i += 1
      }
    } else if (token !== undefined && token.startsWith('--patch=')) {
      const val = token.slice('--patch='.length)
      if (val !== '') paths.push(val)
    }
  }
  return paths
}

function stripLeadingDoubleDash(args: readonly string[]): readonly string[] {
  return args[0] === '--' ? args.slice(1) : args
}

/**
 * The dev home this start works under (BUG-156): an explicit `ASSISTANT_DSH_HOME` wins, exactly
 * like the launcher. Two homes must never share one registry entry.
 */
export function devHome(repoRoot: string): string {
  const explicit = process.env.ASSISTANT_DSH_HOME
  return typeof explicit === 'string' && explicit !== '' ? explicit : join(repoRoot, 'runtime', 'harness-home')
}

/** One registry entry per (profile, home) pair, so a custom home cannot be handed a foreign URL. */
export function registryPath(repoRoot: string, profile = 'dev', home = devHome(repoRoot)): string {
  const tag = createHash('sha256').update(`${profile}:${home}`).digest('hex').slice(0, 10)
  return join(repoRoot, 'runtime', 'state', 'start', `instance-${profile}-${tag}.json`)
}

/** 目录/文件树里最新的 mtime（ms）；不存在算 0。 */
export function newestMtime(path: string): number {
  let newest = 0
  const stack = [path]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current === undefined) continue
    let stat
    try {
      stat = statSync(current)
    } catch {
      continue
    }
    if (stat.isDirectory()) {
      for (const entry of readdirSync(current)) stack.push(join(current, entry))
      continue
    }
    if (stat.mtimeMs > newest) newest = stat.mtimeMs
  }
  return newest
}

export function readRegistry(repoRoot: string, profile = 'dev', home = devHome(repoRoot)): InstanceLedgerEntry | null {
  const file = registryPath(repoRoot, profile, home)
  if (!existsSync(file)) return null
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : null
  } catch {
    return null
  }
}

/**
 * Alive AND ours: a recycled pid must never be handed over as the dev instance, so the command
 * line (or, when `/bin/ps` is blocked by an agent sandbox with EPERM, open `dshHome` handles and
 * listening loopback port via `lsof`) has to belong to DSH (BUG-156 / BUG-266).
 */
export function pidAlive(pid: unknown, context: PidContext = {}): boolean {
  return verifyPidIsDshInstance(pid, context)
}

function detectPluginName(repoRoot: string): string {
  const pkgDir = join(repoRoot, 'packages')
  if (existsSync(pkgDir)) {
    for (const entry of readdirSync(pkgDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const pkgJson = join(pkgDir, entry.name, 'package.json')
      if (!existsSync(pkgJson)) continue
      try {
        const parsed = JSON.parse(readFileSync(pkgJson, 'utf8')) as { dsh?: unknown; name?: unknown }
        if (parsed.dsh !== undefined && typeof parsed.name === 'string') return parsed.name
      } catch { /* ignore */ }
    }
  }
  try {
    const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as { name?: unknown }
    if (typeof rootPkg.name === 'string') return rootPkg.name
  } catch { /* ignore */ }
  return basename(repoRoot)
}

/**
 * 账本条目是否还能直接交接。
 */
export function instanceReusable({
  repoRoot,
  profile,
  home = devHome(repoRoot),
  entry,
  expectedArgs = [],
}: {
  readonly repoRoot: string
  readonly profile: string
  readonly home?: string
  readonly entry: InstanceLedgerEntry | null | undefined
  readonly expectedArgs?: readonly string[]
}): { readonly reusable: boolean; readonly reasons: string[] } {
  if (!entry || typeof entry !== 'object') return { reusable: false, reasons: ['no instance recorded'] }
  const reasons: string[] = []
  if (entry.profile !== profile) reasons.push(`recorded profile is ${String(entry.profile)}, expected ${profile}`)
  if (entry.home !== home) reasons.push(`recorded home is ${String(entry.home)}, expected ${home}`)
  const recordedArgs = normalizeRecordedArgs(entry.dshArgs)
  if (recordedArgs === undefined) {
    reasons.push('recorded dshArgs is not a string array')
  } else if (
    recordedArgs.length !== expectedArgs.length
    || recordedArgs.some((arg, index) => arg !== expectedArgs[index])
  ) {
    const recLabel = recordedArgs.length === 0 ? 'default' : recordedArgs.join(' ')
    const expLabel = expectedArgs.length === 0 ? 'default' : expectedArgs.join(' ')
    reasons.push(`recorded launch args (${recLabel}) differ from requested (${expLabel})`)
  }
  const url = typeof entry.url === 'string' && /^http:\/\/127\.0\.0\.1:\d+\/\?token=/.test(entry.url)
    ? entry.url
    : undefined
  if (url === undefined) {
    reasons.push('recorded url is not a tokenised 127.0.0.1 URL')
  }
  if (!pidAlive(entry.pid, { home, ...(url !== undefined ? { url } : {}), repoRoot })) {
    reasons.push(`pid ${String(entry.pid)} is not running`)
  }
  const startedAt = entry.startedAt
  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) {
    reasons.push('recorded startedAt is not a timestamp')
  } else {
    const artifacts = [
      ...ARTIFACT_ROOTS.map(root => join(repoRoot, root)),
      ...PIN_FILES.map(file => join(repoRoot, file)),
      ...(recordedArgs !== undefined ? extractPatchPaths(recordedArgs) : []),
      join(home, `dev-overlay-${profile}.yml`),
      join(home, 'profiles', profile, 'cordis.patch.yml'),
      join(home, 'profiles', profile, 'package.json'),
      join(home, 'cabinet', 'tool-policies.yaml'),
    ]
    const newest = artifacts.reduce((latest, path) => Math.max(latest, newestMtime(path)), 0)
    if (newest > startedAt) {
      reasons.push('artifacts changed after the instance started (lib/overlay/patch newer than startedAt)')
    }
  }
  return { reusable: reasons.length === 0, reasons }
}

function record(repoRoot: string, profile: string, url: string, pid: string, dshArgs: readonly string[] = []): void {
  const home = devHome(repoRoot)
  const file = registryPath(repoRoot, profile, home)
  mkdirSync(dirname(file), { recursive: true })
  let port: number | null = null
  try {
    const parsedPort = Number.parseInt(new URL(url).port, 10)
    if (Number.isInteger(parsedPort) && parsedPort > 0) port = parsedPort
  } catch { /* ignore */ }
  const debug = dshArgs.some(arg => arg.includes('debug.overlay.yml'))
  const payload = {
    profile,
    home,
    repoRoot,
    pluginName: detectPluginName(repoRoot),
    ...(port !== null ? { port } : {}),
    url,
    pid: Number(pid),
    dshArgs: [...dshArgs],
    debug,
    startedAt: Date.now(),
  }
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`)
}

function clear(repoRoot: string, profile = 'dev'): void {
  rmSync(registryPath(repoRoot, profile), { force: true })
}

function terminatePid(pid: number): void {
  try {
    // 负 pid = 连进程组一起收（detach 出来的 CLI 自成一个组）。
    process.kill(-pid, 'SIGTERM')
  } catch {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      /* already gone */
    }
  }
}

function stop(repoRoot: string, profile = 'dev'): void {
  const home = devHome(repoRoot)
  const entry = readRegistry(repoRoot, profile, home)
  const url = typeof entry?.url === 'string' ? entry.url : undefined
  if (entry && typeof entry.pid === 'number' && pidAlive(entry.pid, { home, ...(url !== undefined ? { url } : {}), repoRoot })) {
    terminatePid(entry.pid)
  }
  clear(repoRoot, profile)
}

async function stopHomeHolders(repoRoot: string): Promise<number[]> {
  const home = devHome(repoRoot)
  const holders = findLiveHomeHolders(home).filter(h => h.isDsh)
  if (holders.length === 0) return []
  for (const h of holders) {
    console.error(`▸ 收掉同 home 残留 dev 实例（pid ${h.pid}, ports=[${h.ports.join(',') || 'none'}], locks=${h.lockedSessions.length}）`)
    terminatePid(h.pid)
  }
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const stillAlive = holders.filter((h) => {
      try {
        process.kill(h.pid, 0)
        return true
      } catch {
        return false
      }
    })
    if (stillAlive.length === 0) break
    await new Promise(r => setTimeout(r, 200))
  }
  for (const h of holders) {
    try {
      process.kill(h.pid, 0)
      if (pidAlive(h.pid, { home, repoRoot })) {
        try {
          process.kill(-h.pid, 'SIGKILL')
        } catch {
          try { process.kill(h.pid, 'SIGKILL') } catch { /* gone */ }
        }
      }
    } catch { /* gone */ }
  }
  return holders.map(h => h.pid)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , command, ...rest] = process.argv
  const runCli = async (): Promise<void> => {
    const arg0 = rest[0]
    const arg1 = rest[1]
    const arg2 = rest[2]
    const arg3 = rest[3]
    if (command === '--check' && arg0 !== undefined && arg1 !== undefined) {
      const entry = readRegistry(arg0, arg1)
      const expectedArgs = stripLeadingDoubleDash(rest.slice(2))
      const { reusable, reasons } = instanceReusable({ repoRoot: arg0, profile: arg1, entry, expectedArgs })
      if (!reusable) {
        console.error(reasons[0] ?? 'instance is not reusable')
        process.exit(1)
      }
      console.log(typeof entry?.url === 'string' ? entry.url : '')
    } else if (command === '--record' && arg0 !== undefined && arg1 !== undefined && arg2 !== undefined && arg3 !== undefined) {
      const recordedArgs = stripLeadingDoubleDash(rest.slice(4))
      record(arg0, arg1, arg2, arg3, recordedArgs)
    } else if (command === '--stop' && arg0 !== undefined) {
      stop(arg0, arg1 ?? 'dev')
    } else if (command === '--stop-home-holders' && arg0 !== undefined) {
      await stopHomeHolders(arg0)
    } else if (command === '--print-pid' && arg0 !== undefined) {
      const home = devHome(arg0)
      const entry = readRegistry(arg0, arg1 ?? 'dev', home)
      const url = typeof entry?.url === 'string' ? entry.url : undefined
      if (!entry || !pidAlive(entry.pid, { home, ...(url !== undefined ? { url } : {}), repoRoot: arg0 })) process.exit(1)
      console.log(String(entry.pid))
    } else if (command === '--verify-pid') {
      const pid = Number(arg0)
      if (!pidAlive(pid)) process.exit(1)
    } else if (command === '--clear' && arg0 !== undefined) {
      clear(arg0, arg1 ?? 'dev')
    } else {
      console.error('usage: instance.ts --check|--record|--stop|--stop-home-holders|--clear ...')
      process.exit(2)
    }
  }
  void runCli()
}
