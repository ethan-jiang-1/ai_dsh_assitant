#!/usr/bin/env node
/**
 * 本仓的临时文件根：`<repo>/runtime/tmp/<用途>/`。
 *
 * 为什么存在（根硬规则 9）：文件沙箱只放行会话工作目录，仓外写（`/tmp`、`os.tmpdir`、
 * `$HOME`）会被挡下并转成一次人工 approval —— 每写一个临时文件就要人点一次同意。
 * 所以仓里的脚本、探针、评测、测试夹具一律把临时产物写进 `<repo>/runtime/tmp/<用途>/`，
 * 这是仓内**唯一**的临时文件形式（`.gitignore` 忽略 `runtime/`，`pnpm verify` Gate 10 守）。
 *
 * 单一真源纪律（创建端 `tmp.ts` 与清扫端 `sweep.ts` 共用 `RUNTIME_TMP_BUCKETS`）：
 *   - 顶层只允许已登记的工具槽 + `scratch`（手工/Agent 排查槽 `scratch/<topic>/`）；
 *   - 新增稳定工具槽必须先在本表登记清扫展开深度（`depth`），禁止随手在根下制造无主目录；
 *   - 一次性排查日志与复现现场调用 `scratchDir('<topic>')`，落入 `runtime/tmp/scratch/<topic>/`。
 *
 * 谁用：`tools/**`、`probes/**`、`checks/**` 的脚本与
 * 根级 `vitest.config.ts`（把测试进程的 `TMPDIR` 收进仓内）。
 * 谁不用：**模型可见面**（SKILL.md 那一类）不能 import 本模块——运行时技能在别人的机器上跑，
 * 它们的口径是"写进会话工作目录的 `.tmp/`"，不是本仓的绝对路径。
 */
import { mkdirSync, mkdtempSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

/** 仓根（本文件在 `tools/dev/` 下，两层上去）。 */
export const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/** 仓内运行态总根：`<repo>/runtime`。 */
export const runtimeRoot = join(repoRoot, 'runtime')

/** `runtime/` 顶层五分区（按生命周期与可删性划分；`e2e` 为测试世界专用区）。 */
export const RUNTIME_ZONES = Object.freeze(['harness-home', 'state', 'reports', 'tmp', 'e2e'] as const)

export interface RuntimeTmpBucketSpec {
  readonly depth: number
  readonly purpose: string
}

/**
 * `runtime/tmp/` 唯一受支持的一级槽位注册表（创建与 `pnpm sweep` 清扫共用单一真源）。
 * - `depth: 0`：整个槽位按一个原子条目清扫；
 * - `depth: 1`：按直接子项清扫（`vitest/*`、`evals/*`、`scratch/*`）；
 * - `depth: 2`：按二级子项清扫（`cdp/<tool>/*`、`release/<check>/*`）。
 */
export const RUNTIME_TMP_BUCKETS: Readonly<Record<string, RuntimeTmpBucketSpec>> = Object.freeze({
  vitest: Object.freeze({ depth: 1, purpose: '测试进程 TMPDIR、worker home 与 test 夹具' }),
  host: Object.freeze({ depth: 0, purpose: 'pnpm dsh 运行期 TMPDIR' }),
  'build-check': Object.freeze({ depth: 0, purpose: 'tools/dev/ensure-build.ts 产物一致性对比' }),
  'verify-bundle': Object.freeze({ depth: 0, purpose: 'Gate 7 双端构建新鲜度对比' }),
  'gate-probes': Object.freeze({ depth: 0, purpose: 'tools/maintenance/probe-gates.ts 隔离克隆探针' }),
  'npm-cache': Object.freeze({ depth: 0, purpose: 'npm pack/publish 离线缓存' }),
  cdp: Object.freeze({ depth: 2, purpose: '浏览器 CDP 驱动与取证（chrome-profile/shots/frozen/ux-walk）' }),
  release: Object.freeze({ depth: 2, purpose: '发布、安装、升级与市场索引冒烟检查' }),
  work: Object.freeze({ depth: 1, purpose: 'opaque isolated workspace for opt-in behavioral runs' }),
  scratch: Object.freeze({ depth: 1, purpose: '人工/Agent 一次性排查与日志（runtime/tmp/scratch/<topic>/）' }),
})

/** 仓内临时产物总根：`<repo>/runtime/tmp`。 */
export const tmpRoot = join(runtimeRoot, 'tmp')

const PURPOSE_RE = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?$/

/**
 * 校验 `purpose`：只允许 1~2 级小写短横线名，且顶层槽位必须在 `RUNTIME_TMP_BUCKETS` 中登记。
 * 临时排查请用 `scratch/<topic>` 或 `scratchDir('<topic>')`。
 */
export function normalizePurpose(purpose: string): string {
  if (typeof purpose !== 'string' || !PURPOSE_RE.test(purpose)) {
    throw new Error(`tmpDir: invalid purpose "${purpose}" (expected 1-2 kebab-case segments like "verify-bundle" or "scratch/topic")`)
  }
  const top = purpose.split('/')[0] ?? ''
  if (!Object.hasOwn(RUNTIME_TMP_BUCKETS, top)) {
    throw new Error(`tmpDir: unregistered top bucket "${top}" (allowed: ${Object.keys(RUNTIME_TMP_BUCKETS).join(', ')}; ad-hoc work must use scratch/<topic>)`)
  }
  return purpose
}

/**
 * 取（必要时建）一个仓内临时目录：`<repo>/runtime/tmp/<purpose>`。
 */
export function tmpDir(purpose: string): string {
  const dir = join(tmpRoot, normalizePurpose(purpose))
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 取（必要时建）一个仓内临时目录下的新唯一子目录：`<repo>/runtime/tmp/<purpose>/<prefix><unique>`。
 * 语义等同于 Node 的 `mkdtemp` 配系统临时根，只是根换成了仓内。
 */
export function mkTmpDir(purpose: string, prefix = 'tmp-'): string {
  return mkdtempSync(join(tmpDir(purpose), prefix))
}

/**
 * 人工 / Agent 临时排查专用槽：`<repo>/runtime/tmp/scratch/<topic>`。
 */
export function scratchDir(topic: string): string {
  const clean = typeof topic === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(topic)
    ? topic
    : ''
  if (clean === '') {
    throw new Error(`scratchDir: invalid topic "${topic}" (expected kebab-case segment like "cdp-repro")`)
  }
  return tmpDir(`scratch/${clean}`)
}
