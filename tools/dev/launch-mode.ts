#!/usr/bin/env node
/**
 * "这次从哪儿启动 CLI"的判定：已构建的 `lib/` 还是钉住的源码。
 *
 * 为什么要有这个选择（实测 2026-11-05，同一台机器、交错跑五轮）：
 *   · 从源码启动（`node --import tsx/esm …/src/bin.ts`）boot→URL 中位数 ≈ 4.4s；
 *   · 从已构建的 `lib/bin.js` 启动中位数 ≈ 2.5s。
 * 差的不是 tsx 的转译（那份有磁盘缓存），是每启动一次都要让 Node 读进并编译几千个 `.ts`
 * 模块——`--cpu-prof` 显示 3.1s 的 boot 里 2.16s 花在模块加载（读文件 568ms、GC 147ms、
 * ESM 编译 136ms），本插件自己只占 4ms。
 *
 * 但"跑构建物"只有在构建物**确实对应钉住的源码**时才安全，所以判定保守，任一条不成立就回源码：
 *   1. `ASSISTANT_DSH_FROM_SOURCE=1` —— 显式要求源码（调试平台代码时用）；
 *   2. `vendor/dsh/apps/cli/lib/bin.js` 不在（没跑过 `tools/dev/prepare.sh`）；
 *   3. `vendor/dsh` 的 HEAD 与 `vendor/UPSTREAM.md` 记的精确 SHA 不一致（裸 `git submodule update`
 *      挪过、或临时跟了开发分支）——这时 lib/ 可能属于另一个 pin；
 *   4. pin 簿记缺失 / 读不出 HEAD / lib 比簿记旧（`sync-dsh` 刚挪 pin、还没重建 vendor 产物——
 *      `prepare.sh` 只探存在不探新旧）。
 * 回源码不是降级：源码路径永远正确，只是慢一点——这正是 2/3/4 三条的形状。
 *
 * 纯函数、无 IO：`tools/dev/dsh.ts` 负责取 stat/git 事实，测试直接喂判定表。
 */
import { join, resolve } from 'node:path'

export interface LaunchModeInput {
  readonly fromSource?: boolean | undefined
  readonly built?: boolean | undefined
  readonly builtMtime?: number | undefined
  readonly recordMtime?: number | undefined
  readonly recordedSha?: string | undefined
  readonly headSha?: string | undefined
  readonly stampSha?: string | undefined
}

export interface LaunchModeDecision {
  readonly mode: 'built' | 'source'
  readonly reason: string
}

/**
 * Determine whether to boot from built vendor libs or pinned TypeScript sources.
 */
export function chooseLaunchMode({
  fromSource,
  built,
  builtMtime,
  recordMtime,
  recordedSha,
  headSha,
  stampSha,
}: LaunchModeInput): LaunchModeDecision {
  if (fromSource === true) return { mode: 'source', reason: 'ASSISTANT_DSH_FROM_SOURCE=1' }
  if (built !== true) return { mode: 'source', reason: 'vendor lib/ is not built (run tools/dev/prepare.sh)' }
  if (typeof recordMtime !== 'number') {
    return { mode: 'source', reason: 'vendor/UPSTREAM.md is missing — the pin is unbooked, so lib/ cannot be trusted' }
  }
  const recorded = normaliseSha(recordedSha)
  const head = normaliseSha(headSha)
  if (recorded !== undefined) {
    if (head === undefined) return { mode: 'source', reason: 'cannot read the vendor/dsh HEAD' }
    if (recorded !== head) {
      return { mode: 'source', reason: 'vendor/dsh HEAD does not match the SHA recorded in vendor/UPSTREAM.md' }
    }
  }
  const stamped = normaliseSha(stampSha)
  if (stamped !== undefined) {
    if (head === undefined || stamped !== head) {
      return { mode: 'source', reason: 'vendor lib/ stamp does not match vendor/dsh HEAD — rebuild the vendor tree' }
    }
    return { mode: 'built', reason: '' }
  }
  if (typeof builtMtime === 'number' && builtMtime < recordMtime) {
    return { mode: 'source', reason: 'vendor lib/ is older than the pin record — rebuild the vendor tree' }
  }
  return { mode: 'built', reason: '' }
}

/**
 * SHA 在簿记里是反引号包着的一段 hex；取不出就返回 undefined（交给"未知不放行"以外的分支）。
 */
function normaliseSha(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = /[0-9a-f]{40}/u.exec(value)
  return match?.[0]
}

export interface ResolveSessionCwdInput {
  readonly explicitCwd?: string
  readonly forwardedArgs: readonly string[]
  readonly dshHome: string
  readonly repoRoot: string
}

/**
 * Resolve the child working directory for `pnpm dsh`:
 * - Explicit `ASSISTANT_SESSION_CWD` always wins (including `.` for repo root).
 * - `dsh plugin ...` subcommands stay in `repoRoot` so relative package paths resolve.
 * - Normal dev Web / Headless (`dev-task`) sessions default to `<DSH_HOME>/cabinet/desk`
 *   so repo `AGENTS.md` never collides with advisor personas and sessions never write `.desk/`
 *   or `deliverables/` into the repository root (BUG-003).
 */
export function resolveSessionCwd({ explicitCwd, forwardedArgs, dshHome, repoRoot }: ResolveSessionCwdInput): string {
  if (explicitCwd !== undefined && explicitCwd.trim() !== '') {
    return resolve(explicitCwd)
  }
  if (isPluginSubcommand(forwardedArgs)) {
    return repoRoot
  }
  return join(dshHome, 'cabinet', 'desk')
}

/**
 * BUG-205: subcommands like `dsh plugin ...` parse their own flags and reject `--patch`.
 */
export function isPluginSubcommand(forwardedArgs: readonly string[]): boolean {
  for (let i = 0; i < forwardedArgs.length; i++) {
    const token = forwardedArgs[i]
    if (token === undefined) continue
    if (token === '--') return forwardedArgs[i + 1] === 'plugin'
    if (token === '--profile' || token === '--patch' || token === '--from-default-profile' || token === '--cwd') {
      i++
      continue
    }
    if (token.startsWith('-')) continue
    return token === 'plugin'
  }
  return false
}
