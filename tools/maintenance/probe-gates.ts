#!/usr/bin/env node
/**
 * `pnpm probe:gates` —— 闸门反向对照（negative control）。
 *
 * 为什么存在：`pnpm verify` 全绿只证明"闸门跑了"，不证明"闸门还能红"。本仓 16 道门里，
 * 至少三条曾被实测出"取样一窄就静默放行"：gate 11 只扫已跟踪文件（BUG-120）、
 * gate 10 只扫 `.mjs`（BUG-121）、gate 14 去尾斜杠即绕过（BUG-119）。这三条都长在同一层——
 * `checks/verify/run.ts` 里每个 gate 自带的取样表达式——而 `tests/checks/` 的负例只喂 core 函数，测不到取样。
 *
 * 上游 `vendor/dsh` 的 `.agents/skills/dsh-pre-push-checks` 用散文记录"哪些组合会给假绿"；
 * 本项目把它做成可重跑的执行体：每个探针声明"这条缺陷应当被哪道门抓住"，
 * 工具在一次性克隆里注入、跑真入口、比对**目标门是否翻红且报出专属标记**。
 *
 * 判定纪律（这轮踩过的坑）：非零退出码不算证据——脚本不存在、import 崩溃、超时都会非零。
 * CATCH 必须同时满足：目标门状态为 FAIL + 输出里出现该探针的专属文件名。
 *
 * 探针分两档：
 *   expect: 'catch' —— 应当被抓；没抓到 = 回归（退出码 1）
 *   expect: 'miss'  —— 已知未覆盖，用来钉住 BUG-119/120/121；哪天修好了会变成"意外 CATCH"，同样退出 1，
 *                      提醒把探针升格为 'catch' 并归档对应缺陷卡。
 *
 * 形态：临时根落 `runtime/tmp/gate-probes/`（硬规则 9），用 `git clone --local --shared` 取一份
 * 秒级克隆（本仓 0.5s / 6MB），每个探针前 `checkout + clean` 复位。绝不改工作树。
 *
 * 用法（仓根）：
 *   pnpm probe:gates                 # 跑全部探针并打表
 *   pnpm probe:gates --verbose       # 附带每个探针的原始失败行
 * 退出码：0 = 全部符合预期；1 = 有探针不符合预期；2 = 环境不满足（clone 失败等）。
 *
 * Style: checks/README.md —— 纯 ESM，Node 内置，注释写"为什么"。
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

import { repoRoot, tmpDir } from '../dev/tmp.ts'
import { applyBudgetedToolEnv, lowerProcessPriority } from '../../checks/test/cpu-budget.ts'

const VERBOSE = process.argv.includes('--verbose')

interface WorktreeDelta {
  readonly changed: string[]
  readonly deleted: string[]
}

/**
 * Capture the working-tree delta relative to HEAD once per run so each probe
 * only copies/deletes the files that actually differ from HEAD instead of
 * re-copying the entire repository once per probe.
 */
function captureWorktreeDelta(): WorktreeDelta {
  const dirtyChanged = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMRT', '-z', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
  const untracked = execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean)
  const changed = [...new Set([...dirtyChanged, ...untracked])].filter((rel) => {
    const source = join(repoRoot, rel)
    return existsSync(source) && statSync(source).isFile()
  })
  const changedSet = new Set(changed)
  const deleted = execFileSync('git', ['diff', '--name-only', '--diff-filter=D', '-z', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(rel => Boolean(rel) && !changedSet.has(rel))
  return { changed, deleted }
}

/**
 * Apply the precomputed working-tree delta onto the temp clone before a probe runs.
 */
function applyWorktreeDelta(dir: string, delta: WorktreeDelta): number {
  for (const rel of delta.deleted) {
    const target = join(dir, rel)
    if (existsSync(target) && statSync(target).isFile()) rmSync(target, { force: true })
  }
  for (const rel of delta.changed) {
    const source = join(repoRoot, rel)
    // The delta is captured once per run but applied per probe. A concurrent edit (another agent or
    // a parallel command in the same worktree) can move or delete a path in that window; the clone
    // then keeps HEAD's copy for it instead of aborting every remaining probe with ENOENT.
    if (!existsSync(source)) continue
    const target = join(dir, rel)
    mkdirSync(dirname(target), { recursive: true })
    copyFileSync(source, target)
  }
  return delta.changed.length + delta.deleted.length
}

/** 克隆 + 跑一次的容器；与探针内容无关的机械部分都收在这里。 */
function prepareClone(root: string): { readonly dir: string; readonly delta: WorktreeDelta; readonly overlaid: number } {
  const dir = join(root, 'repo')
  rmSync(dir, { recursive: true, force: true })
  execFileSync('git', ['clone', '--quiet', '--local', '--shared', repoRoot, dir], { stdio: 'pipe' })
  const delta = captureWorktreeDelta()
  const overlaid = applyWorktreeDelta(dir, delta)
  return { dir, delta, overlaid }
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * 跑一次真入口，返回原始输出（失败也算正常路径，不抛）。
 *
 * `gate` 给定时只跑那一道门：一条探针只关心它自己那道门，跑满十六道是纯浪费——实测 18 条探针
 * 每条都跑全量，把这条命令推到 ~194s。基线用 `--fast` 跑全量，因为它要报告「几道门本来就红」。
 */
function runGates(dir: string, gate?: number, fastGate = false): string {
  const nodePath = [
    join(repoRoot, 'packages', 'dsh-smart-assistant', 'node_modules'),
    join(repoRoot, 'node_modules'),
    process.env.NODE_PATH,
  ].filter(Boolean).join(delimiter)
  const gateArgs = gate === undefined
    ? ['--fast']
    : (fastGate ? ['--fast', '--gate', String(gate)] : ['--gate', String(gate)])
  try {
    return execFileSync(process.execPath, ['checks/verify/run.ts', ...gateArgs], {
      cwd: dir,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, NODE_PATH: nodePath },
    })
  } catch (error) {
    // run.ts 在 FAIL 时以非零退出，但 stdout 仍带着每条 gate 的行——那是我们要的。
    if (!isRecord(error)) return ''
    const out = typeof error.stdout === 'string' ? error.stdout : Buffer.isBuffer(error.stdout) ? error.stdout.toString('utf8') : ''
    const err = typeof error.stderr === 'string' ? error.stderr : Buffer.isBuffer(error.stderr) ? error.stderr.toString('utf8') : ''
    return `${out}${err}`
  }
}

/** 从输出里取出每道门的状态行：`ok gate 07` / `FAIL gate 10: ...` / `skip gate 07`。 */
function gateStates(output: string): Map<number, string> {
  const states = new Map<number, string>()
  for (const line of output.split('\n')) {
    const match = /^\s*(ok|FAIL|skip)\s+gate\s+(\d+)/.exec(line)
    const gateRaw = match?.[2]
    const status = match?.[1]
    if (gateRaw !== undefined && status !== undefined) states.set(Number(gateRaw), status)
  }
  return states
}

/** Extract ONLY the output block belonging to `gate` (status line + its indented error lines)
 * so marker matching never bleeds across sibling gates. */
function gateBlock(output: string, gate: number): string {
  const lines = output.split('\n')
  const startRe = new RegExp(`^\\s*(?:ok|FAIL|skip)\\s+gate\\s+0*${gate}\\b`)
  const nextRe = /^\s*(?:ok|FAIL|skip)\s+(?:gate\s+\d+|wiring)\b|^verify:/
  const start = lines.findIndex(line => startRe.test(line))
  if (start < 0) return ''
  let end = start + 1
  while (end < lines.length) {
    const line = lines[end]
    if (line !== undefined && nextRe.test(line)) break
    end += 1
  }
  return lines.slice(start, end).join('\n')
}

/** 取出目标门的原始状态行（兼容个位数前导 0 如 `gate 05`），供 --verbose 与断言共用。 */
function gateLine(output: string, gate: number): string {
  const re = new RegExp(`^\\s*(?:ok|FAIL|skip)\\s+gate\\s+0*${gate}\\b`)
  return output.split('\n').find(line => re.test(line))?.trim() ?? ''
}

/** Assert a table/anchor replacement actually matched instead of silently no-oping. */
function copyVendorBundleYamls(dir: string): void {
  const srcBundleRoot = join(repoRoot, 'vendor/dsh/packages/bundle')
  const dstBundleRoot = join(dir, 'vendor/dsh/packages/bundle')
  const walkCopy = (srcDir: string, dstDir: string): void => {
    for (const ent of readdirSync(srcDir, { withFileTypes: true })) {
      const srcPath = join(srcDir, ent.name)
      const dstPath = join(dstDir, ent.name)
      if (ent.isDirectory()) walkCopy(srcPath, dstPath)
      else if (ent.name.endsWith('.yml')) {
        mkdirSync(dstDir, { recursive: true })
        copyFileSync(srcPath, dstPath)
      }
    }
  }
  if (existsSync(srcBundleRoot)) walkCopy(srcBundleRoot, dstBundleRoot)
}

function replaceRequired(text: string, target: string, replacement: string, label: string): string {
  if (!text.includes(target)) throw new Error(`probe anchor missing in ${label}: ${JSON.stringify(target)}`)
  return text.replace(target, replacement)
}

interface GateProbeSpec {
  readonly id: string
  readonly gate: number
  readonly expect: 'catch' | 'miss'
  readonly marker: string
  readonly expectPattern?: RegExp
  readonly fastGate?: boolean
  readonly inject: (dir: string) => void
}

/**
 * 探针表。`inject` 收到克隆根（锚点缺失直接抛错）；`marker` 与可选 `expectPattern`
 * 仅在**目标门自身输出块**（`gateBlock`）内比对，杜绝跨门串扰或同门无关子检查假绿。
 *
 * 16 道门均具备取样层探针（Gate 5 / 6 / 7b / 12 仅在临时克隆 `dir/` 内构造隔离夹具，
 * 绝不触碰真实 `vendor/dsh`；Gate 7a 双端 `tsdown` 重建新鲜度由 `pnpm verify` 与
 * `tests/checks/v2-gates.test.ts` 兜底）。
 */
const PROBES: readonly GateProbeSpec[] = [
  {
    id: 'gate-16-格式违规',
    gate: 16,
    expect: 'catch',
    marker: '2026-12-01-zz-probe.md',
    expectPattern: /status grammar/,
    inject: (dir) => {
      const target = join(dir, 'notes', 'implemented', 'process', '2026-12-01-zz-probe.md')
      writeFileSync(target, '# Agent Note: probe\n\nStatus: bogus\n\n## Problem\nx\n\n## Decision\ny\n\n## Consequences\nz\n')
    },
  },
  {
    id: 'gate-16-孤立rejected无docs入链',
    gate: 16,
    expect: 'catch',
    marker: '2026-12-04-zz-orphan-rejected.md',
    expectPattern: /no inbound link from a live docs\//,
    inject: (dir) => {
      const target = join(dir, 'notes', 'rejected', 'architecture', '2026-12-04-zz-orphan-rejected.md')
      writeFileSync(
        target,
        '# Agent Note: orphan rejected probe\n\nStatus: rejected — synthetic orphan probe\n\n## Problem\n\nx\n\n## Proposal\n\ny\n\n## Alternatives considered\n\nz\n',
      )
    },
  },
  {
    id: 'gate-16-缺失rgignore',
    gate: 16,
    expect: 'catch',
    marker: '.rgignore',
    expectPattern: /missing root \.rgignore/,
    inject: (dir) => {
      rmSync(join(dir, '.rgignore'), { force: true })
    },
  },
  {
    id: 'gate-16-缺生命周期宪章',
    gate: 16,
    expect: 'catch',
    marker: 'implemented/AGENTS.md',
    expectPattern: /missing lifecycle charter/,
    inject: (dir) => {
      rmSync(join(dir, 'notes', 'implemented', 'AGENTS.md'), { force: true })
    },
  },
  {
    id: 'gate-16-非md死指针',
    gate: 16,
    expect: 'catch',
    marker: '2026-12-04-zz-dead-pointer.md',
    expectPattern: /dead Agent Note pointer/,
    inject: (dir) => {
      // 动态拼出路径，避免本探针文件自身命中 Gate 16h
      const deadRef = ['notes', 'proposed', '2026-12-04-zz-dead-pointer.md'].join('/')
      const target = join(dir, 'packages', 'dsh-smart-assistant', 'patches', 'cabinet-core.patch.yml')
      writeFileSync(target, `${readFileSync(target, 'utf8')}\n# probe: ${deadRef}\n`)
    },
  },
  {
    id: 'gate-13-断链',
    gate: 13,
    expect: 'catch',
    marker: 'missing-probe.md',
    expectPattern: /broken relative link/,
    inject: (dir) => {
      const target = join(dir, 'docs/policy.md')
      writeFileSync(target, `${readFileSync(target, 'utf8')}\n[probe](missing-probe.md)\n`)
    },
  },
  {
    id: 'gate-14-回链（带斜杠）',
    gate: 14,
    expect: 'catch',
    marker: '__probe14.md',
    expectPattern: /links back into exploratory _backlog\//,
    inject: (dir) => {
      writeFileSync(join(dir, 'docs/__probe14.md'), '# probe\n\n[a](../_backlog/)\n')
    },
  },
  {
    id: 'gate-14-回链（去斜杠）',
    gate: 14,
    expect: 'catch', // BUG-119 已修：判据改为解析后的路径落点，而非字面包含
    marker: '__probe14b.md',
    expectPattern: /links back into exploratory _backlog\//,
    inject: (dir) => {
      writeFileSync(join(dir, 'docs/__probe14b.md'), '# probe\n\n[a](../_backlog)\n')
    },
  },
  {
    id: 'gate-15-索引幽灵行',
    gate: 15,
    expect: 'catch', // BUG-124 已修：索引 -> 磁盘 的反向检查
    marker: '261201-ghost.md',
    expectPattern: /index lists an entry that does not exist/,
    inject: (dir) => {
      const target = join(dir, '_backlog/issues/README.md')
      const text = readFileSync(target, 'utf8')
      writeFileSync(target, replaceRequired(text, '|---|---|---|\n', '|---|---|---|\n| [261201-ghost](261201-ghost.md) | 推敲中 | 幽灵 |\n', target))
    },
  },
  {
    id: 'gate-10-shell-硬编码临时根',
    gate: 10,
    expect: 'catch', // BUG-121 已修：取样扩到 .ts/.sh/.py/.cjs/.js
    marker: '__probe10.sh',
    expectPattern: /hardcodes \/tmp\//,
    inject: (dir) => {
      // 夹具里的临时根在运行时拼出：工具自身若写死该字面量，会被它自己要检验的那道门判红。
      const scratchRoot = ['', 'tmp', 'evidence'].join('/')
      writeFileSync(join(dir, 'tools/maintenance/__probe10.sh'), `#!/bin/sh\ncp x ${scratchRoot}\n`)
    },
  },
  {
    id: 'gate-11-未跟踪文件里的本机路径',
    gate: 11,
    expect: 'catch', // BUG-120 已修：取样改为 index ∪ 未跟踪（--exclude-standard）
    marker: '__probe11.md',
    expectPattern: /machine-local absolute home path/,
    inject: (dir) => {
      // 本机路径在运行时拼出：工具自身若写死 host 绝对路径会被 gate 11b 判红（门禁管的是仓库文件，不是夹具）。
      const homeStyle = ['', 'Users', 'probe', 'x'].join('/')
      writeFileSync(join(dir, '__probe11.md'), `# probe\n\n${homeStyle}\n`)
    },
  },
  {
    id: 'gate-11-非ASCII文件名本机路径',
    gate: 11,
    expect: 'catch', // Round-3 H1：git ls-files -z 防中文文件名被八进制转义而绕过 Gate 11
    marker: '__probe11-中文.md',
    expectPattern: /machine-local absolute home path/,
    inject: (dir) => {
      const homeStyle = ['', 'Users', 'probe', 'x'].join('/')
      writeFileSync(join(dir, '__probe11-中文.md'), `# probe\n\n${homeStyle}\n`)
    },
  },
  {
    id: 'gate-11-新仓根目录',
    gate: 11,
    expect: 'catch',
    marker: '__probe11-rootdir',
    expectPattern: /is a new root directory/,
    inject: (dir) => {
      mkdirSync(join(dir, '__probe11-rootdir'), { recursive: true })
      writeFileSync(join(dir, '__probe11-rootdir', 'note.md'), '# probe\n')
    },
  },
  {
    id: 'gate-14-随包README出包相对链',
    gate: 14,
    expect: 'catch', // BUG-366 已修：指向仓内真实存在但出包的文件，确保仅 Gate 14 报错无 Gate 13 串扰
    marker: '../../docs/policy.md',
    expectPattern: /outside package root/,
    inject: (dir) => {
      const target = join(dir, 'packages/dsh-smart-assistant/README.md')
      writeFileSync(target, `${readFileSync(target, 'utf8')}\n[probe](../../docs/policy.md)\n`)
    },
  },
  {
    id: 'gate-08-蓝图包跨档技能违约',
    gate: 8,
    expect: 'catch',
    marker: 'morning-brief',
    expectPattern: /blueprint pack.*morning-brief/,
    inject: (dir) => {
      const target = join(dir, 'packages/dsh-smart-assistant/packs/executive-cabinet/advisors/research/seat.yaml')
      const text = readFileSync(target, 'utf8')
      writeFileSync(target, replaceRequired(text, '  - market-sizing\n', '  - market-sizing\n  - morning-brief\n', target))
    },
  },
  {
    id: 'gate-15-行内状态可关闭是(4列表)',
    gate: 15,
    expect: 'catch', // BUG-365 + H1：真实 4 列表（状态非末列）+ blockquote 行内 可关闭：是
    marker: '261204-__probe365.md',
    expectPattern: /unfinished slice status "待推进"/,
    inject: (dir) => {
      const issuesDir = join(dir, '_backlog/issues')
      const indexFile = join(issuesDir, 'README.md')
      writeFileSync(
        indexFile,
        replaceRequired(readFileSync(indexFile, 'utf8'), '|---|---|---|\n', '|---|---|---|\n| [261204-__probe365.md](261204-__probe365.md) | 待落地 | probe |\n', indexFile),
      )
      writeFileSync(
        join(issuesDir, '261204-__probe365.md'),
        '---\nstatus: 待落地\nopened: 2026-12-04\n---\n# Probe\n\n> 立卡：2026-12-04 ｜ 状态：待落地 ｜ 可关闭：是\n\n## 切片台账\n| 切片 | 范围 | 状态 | 证据 |\n|---|---|---|---|\n| S1 | probe | 待推进 | — |\n',
      )
    },
  },
  {
    id: 'gate-15-缺陷严重级非法(含注释)',
    gate: 15,
    expect: 'catch', // H6：严重级带尾随注释不得绕过 P0/P1/P2 校验
    marker: 'BUG-999-zz-probe.md',
    expectPattern: /outside the P0\/P1\/P2 vocabulary/,
    inject: (dir) => {
      const bugsDir = join(dir, '_backlog/bugs')
      const indexFile = join(bugsDir, 'README.md')
      writeFileSync(
        indexFile,
        replaceRequired(readFileSync(indexFile, 'utf8'), '|---|---|---|---|\n', '|---|---|---|---|\n| [BUG-999](BUG-999-zz-probe.md) | probe | P99 | 2026-12-04 |\n', indexFile),
      )
      writeFileSync(
        join(bugsDir, 'BUG-999-zz-probe.md'),
        '---\nstatus: 排查中\nseverity: P99 # invalid\nopened: 2026-12-04\n---\n# Probe\n',
      )
    },
  },
  {
    id: 'gate-15-账本水位高于NextBugID',
    gate: 15,
    expect: 'catch',
    marker: 'BUG-9999',
    expectPattern: /expected 10000/,
    inject: (dir) => {
      writeFileSync(
        join(dir, '_backlog/_archive/ledger.json'),
        JSON.stringify({
          version: 1,
          watermark: { maxPrunedBugId: 9999 },
          epochs: [],
        }, null, 2),
      )
    },
  },
  {
    id: 'gate-02-客户端裸toISOString',
    gate: 2,
    expect: 'catch',
    marker: 'probe-utc.ts',
    expectPattern: /raw \.toISOString\(\)/,
    inject: (dir) => {
      writeFileSync(
        join(dir, 'packages/dsh-smart-assistant/src/client/probe-utc.ts'),
        'export const rawUtc = () => new Date().toISOString()\n',
      )
    },
  },
  {
    id: 'gate-08-裸覆盖ID不存在',
    gate: 8,
    expect: 'catch',
    marker: 'ui-nonexistent-typo',
    expectPattern: /does not exist in vendor\/dsh bundles/,
    inject: (dir) => {
      copyVendorBundleYamls(dir)
      const patchFile = join(dir, 'packages/dsh-smart-assistant/patches/executive-shell.patch.yml')
      writeFileSync(patchFile, `${readFileSync(patchFile, 'utf8')}\n- id: ui-nonexistent-typo\n  disabled: true\n`)
      const prodFile = join(dir, 'docs/contracts/product.md')
      const prod = readFileSync(prodFile, 'utf8')
      writeFileSync(prodFile, replaceRequired(prod, '| `command-feedback` |', '| `ui-nonexistent-typo` | `disabled: true` | probe |\n| `command-feedback` |', prodFile))
    },
  },
  {
    id: 'gate-08-power-user越过安全红线',
    gate: 8,
    expect: 'catch',
    marker: 'cannot override core security red-line "permission"',
    expectPattern: /core security red-line/,
    inject: (dir) => {
      const overlayFile = join(dir, 'tools/dev/overlays/power-user.overlay.yml')
      writeFileSync(overlayFile, `${readFileSync(overlayFile, 'utf8')}\n- id: permission\n  disabled: false\n`)
    },
  },
  {
    id: 'gate-08-图谱漂移未同步',
    gate: 8,
    expect: 'catch',
    marker: 'customization-atlas.generated.md',
    expectPattern: /drifted from source\/schema\/patch truth/,
    inject: (dir) => {
      const atlasFile = join(dir, 'docs/reference/customization-atlas.generated.md')
      writeFileSync(atlasFile, `${readFileSync(atlasFile, 'utf8')}\n<!-- manual drift probe -->\n`)
    },
  },
  {
    // Gate 1 is the load-bearing physical-layer rule (src/core stays 100% DSH-independent), and
    // until this probe existed nothing proved it could still go red: a core that grew one
    // `@deepseek-ai/*` import would have been reported by a gate whose failure path was never exercised.
    id: 'gate-01-核心包引入上游依赖',
    gate: 1,
    expect: 'catch',
    marker: 'probe-dsh-import.ts',
    expectPattern: /imports @deepseek-ai\//,
    inject: (dir) => {
      writeFileSync(
        join(dir, 'packages/dsh-smart-assistant/src/core/probe-dsh-import.ts'),
        "import type { Context } from '@deepseek-ai/cordis'\n\nexport const probeContext = (ctx: Context): Context => ctx\n",
      )
    },
  },
  {
    // Gate 01 must also guard tests: the public core interface is the test surface. Without this
    // probe, removing the tests corpus from checks/verify/run.ts would stay silently green.
    id: 'gate-01-测试深插核心子目录',
    gate: 1,
    expect: 'catch',
    marker: 'probe-test-core-deep-import.spec.ts',
    expectPattern: /deep import into src\/core/,
    inject: (dir) => {
      writeFileSync(
        join(dir, 'tests/core/probe-test-core-deep-import.spec.ts'),
        "import { loadRoutines } from '../../packages/dsh-smart-assistant/src/core/roster/routines.ts'\nvoid loadRoutines\n",
      )
    },
  },
  {
    // A computed dynamic import is the next spelling after a literal deep import. The static
    // evaluator must follow the const/array.join form rather than declaring the gate closed.
    id: 'gate-01-测试计算动态导入',
    gate: 1,
    expect: 'catch',
    marker: 'probe-test-core-computed-import.spec.ts',
    expectPattern: /deep import into src\/core/,
    inject: (dir) => {
      writeFileSync(
        join(dir, 'tests/core/probe-test-core-computed-import.spec.ts'),
        "const part = '../../packages/dsh-smart-assistant/src/core/roster/store.ts'\n"
        + "const p = [part].join('/')\n"
        + 'const m = await import(p)\nvoid m\n',
      )
    },
  },
  {
    // Gates 3/4/5/6/9 had no negative control: their red path was never exercised, so a gate that
    // silently stopped matching anything would have gone unnoticed.
    id: 'gate-03-原生侧栏被禁用',
    gate: 3,
    expect: 'catch',
    marker: 'executive-shell.patch.yml',
    expectPattern: /disables native ui-sidebar/,
    inject: (dir) => {
      const patchFile = join(dir, 'packages/dsh-smart-assistant/patches/executive-shell.patch.yml')
      writeFileSync(patchFile, `${readFileSync(patchFile, 'utf8')}\n- id: ui-sidebar\n  disabled: true\n`)
    },
  },
  {
    id: 'gate-04-封存档混入外网工具',
    gate: 4,
    expect: 'catch',
    marker: 'forbidden plugin',
    expectPattern: /cabinet-sealed: forbidden plugin @deepseek-ai\/dsh-tool-web/,
    inject: (dir) => {
      copyVendorBundleYamls(dir)
      const patchFile = join(dir, 'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml')
      writeFileSync(patchFile, `${readFileSync(patchFile, 'utf8')}\n- insert:\n    - id: probe-sealed\n      name: '@deepseek-ai/dsh-agent-preset'\n      config:\n        id: cabinet-sealed\n        plugins:\n          - id: probe-web\n            name: '@deepseek-ai/dsh-tool-web'\n`)
    },
  },
  {
    id: 'gate-09-探针回落日用-dsh',
    gate: 9,
    expect: 'catch',
    marker: 'probe-dsh-home.ts',
    expectPattern: /falls back to daily ~\/\.dsh/,
    inject: (dir) => {
      // Assembled at runtime on purpose: Gate 9 scans every file under tools/ for this exact
      // fallback, so writing it as one literal here would make this very file a Gate 9 violation —
      // the probe would trip on its own fixture and mask the real signal.
      const fixture = ['export const probeHome = process.env.', 'DSH_HOME ?? ', "'~/.dsh'", '\n'].join('')
      writeFileSync(join(dir, 'tools/dev/probe-dsh-home.ts'), fixture)
    },
  },
  {
    id: 'gate-03-嵌套组-js禁用',
    gate: 3,
    expect: 'catch',
    marker: 'executive-shell.patch.yml',
    expectPattern: /disables native ui-sidebar/,
    inject: (dir) => {
      const patchFile = join(dir, 'packages/dsh-smart-assistant/patches/executive-shell.patch.yml')
      writeFileSync(patchFile, `${readFileSync(patchFile, 'utf8')}\n- insert:\n    - id: probe-sidebar-group\n      name: cordis:group\n      group: true\n      config:\n        plugins:\n          - id: ui-sidebar\n            disabled: !!js "true"\n`)
    },
  },
  {
    id: 'gate-04-组内插件-跨档泄漏',
    gate: 4,
    expect: 'catch',
    marker: 'cabinet-sealed: forbidden plugin @deepseek-ai/dsh-tool-web',
    inject: (dir) => {
      copyVendorBundleYamls(dir)
      const patchFile = join(dir, 'packages/dsh-smart-assistant/patches/cabinet-core.patch.yml')
      writeFileSync(patchFile, `${readFileSync(patchFile, 'utf8')}\n- insert:\n    - id: preset-cabinet-sealed\n      name: '@deepseek-ai/dsh-agent-preset'\n      config:\n        id: cabinet-sealed\n        plugins:\n          - id: probe-group\n            name: cordis:group\n            group: true\n            config:\n              plugins:\n                - id: probe-web\n                  name: '@deepseek-ai/dsh-tool-web'\n`)
    },
  },
  {
    id: 'gate-09-可选链读-DSH_HOME',
    gate: 9,
    expect: 'catch',
    marker: 'probe-env-read.ts',
    expectPattern: /inherits ambient process\.env\.DSH_HOME directly/,
    inject: (dir) => {
      // Assembled at runtime: Gate 9 scans tools/ for the same spelling, so a literal here would
      // trip on its own fixture and mask the signal (same pattern as the probe above).
      const fixture = ['export const probeHome = process.env?.', '[', "'DSH_HOME'", ']', '\n'].join('')
      writeFileSync(join(dir, 'tools/dev/probe-env-read.ts'), fixture)
    },
  },
  {
    // Gate 09 used to sample only tools/probes .mjs/.ts. A shell script under checks/ that
    // reads the ambient home was both outside the corpus and outside the (JS-only) parser.
    id: 'gate-09-checks脚本取样',
    gate: 9,
    expect: 'catch',
    marker: 'probe-checks-dsh-home.sh',
    expectPattern: /reads \$DSH_HOME without sourcing/,
    inject: (dir) => {
      writeFileSync(
        join(dir, 'checks/release/probe-checks-dsh-home.sh'),
        '#!/bin/sh\nprintf \'%s\\n\' "$DSH_HOME"\n',
      )
    },
  },
  {
    id: 'gate-05-上游子模块脏文件',
    gate: 5,
    expect: 'catch',
    marker: 'probe-dirty-vendor.txt',
    expectPattern: /vendor\/dsh is read-only and has untracked file\(s\)/,
    inject: (dir) => {
      // Strictly inside the isolated temp clone's `vendor/dsh/` — never touches real `vendor/dsh`.
      const fakeVendor = join(dir, 'vendor', 'dsh')
      mkdirSync(join(fakeVendor, 'packages', 'core', 'tools', 'src'), { recursive: true })
      writeFileSync(join(fakeVendor, 'packages', 'core', 'tools', 'src', 'index.ts'), 'export {}\n')
      execFileSync('git', ['-C', fakeVendor, 'init', '-q'], { stdio: 'pipe' })
      execFileSync('git', ['-C', fakeVendor, 'config', 'user.email', 'probe@example.invalid'], { stdio: 'pipe' })
      execFileSync('git', ['-C', fakeVendor, 'config', 'user.name', 'Probe'], { stdio: 'pipe' })
      execFileSync('git', ['-C', fakeVendor, 'add', '.'], { stdio: 'pipe' })
      execFileSync('git', ['-C', fakeVendor, 'commit', '-q', '-m', 'init'], { stdio: 'pipe' })
      writeFileSync(join(fakeVendor, 'probe-dirty-vendor.txt'), 'untracked\n')
    },
  },
  {
    id: 'gate-06-未登记DSH包导入',
    gate: 6,
    expect: 'catch',
    marker: '@deepseek-ai/dsh-probe-unmapped',
    expectPattern: /is imported but has no paths entry in tsconfig\.base\.json/,
    inject: (dir) => {
      for (const sub of ['packages', 'vendor', 'apps']) {
        mkdirSync(join(dir, 'vendor', 'dsh', sub), { recursive: true })
      }
      writeFileSync(
        join(dir, 'packages', 'dsh-smart-assistant', 'src', 'host', 'probe-broken-import.ts'),
        "export { missing } from '@deepseek-ai/dsh-probe-unmapped'\n",
      )
    },
  },
  {
    id: 'gate-07-客户端产物流出ESM-export',
    gate: 7,
    expect: 'catch',
    fastGate: true,
    marker: 'lib/client/index.js',
    expectPattern: /classic script contains forbidden top-level ESM export/,
    inject: (dir) => {
      const clientBundle = join(dir, 'packages', 'dsh-smart-assistant', 'lib', 'client', 'index.js')
      mkdirSync(dirname(clientBundle), { recursive: true })
      writeFileSync(
        clientBundle,
        'window.__ModuleLoader__.load({ id: "dsh-smart-assistant" });\nexport const probeClientLeak = 1;\n',
      )
    },
  },
  {
    id: 'gate-12-发布包引入vendor路径',
    gate: 12,
    expect: 'catch',
    marker: 'probe-vendor-dep.ts',
    expectPattern: /depends on vendor\//,
    inject: (dir) => {
      writeFileSync(
        join(dir, 'packages', 'dsh-smart-assistant', 'src', 'host', 'probe-vendor-dep.ts'),
        "import { x } from '../../../../vendor/dsh/probe-leak.ts'\nexport { x }\n",
      )
    },
  },
]

interface ProbeRunRow {
  readonly probe: GateProbeSpec
  readonly state: string
  readonly marked: boolean
  readonly caught: boolean
  readonly ok: boolean
  readonly line: string
}

function main(): number {
  lowerProcessPriority()
  applyBudgetedToolEnv(process.env)
  const root = tmpDir('gate-probes')
  let dir: string
  let delta: WorktreeDelta
  let overlaid = 0
  try {
    ({ dir, delta, overlaid } = prepareClone(root))
  } catch (error) {
    console.error(`克隆失败，无法做反向对照：${error instanceof Error ? error.message : String(error)}`)
    return 2
  }

  const baseline = gateStates(runGates(dir))
  console.log(
    `基线（工作树快照，覆盖 ${overlaid} 个文件）：${[...baseline.values()].filter(s => s === 'FAIL').length} 道门本来就红（克隆缺 gitignored 产物，属预期）\n`,
  )

  const rows: ProbeRunRow[] = []
  for (const probe of PROBES) {
    // 复位顺序不能换：先清 temp clone 内的嵌套 `vendor/dsh`（`git clean -fdq` 不删嵌套 `.git`），
    // 再 checkout 把跟踪文件退回 HEAD、clean 扫掉落单文件，最后 applyWorktreeDelta 把工作树差量盖回去。
    rmSync(join(dir, 'vendor', 'dsh'), { recursive: true, force: true })
    mkdirSync(join(dir, 'vendor', 'dsh'), { recursive: true })
    execFileSync('git', ['-C', dir, 'checkout', '--', '.'], { stdio: 'pipe' })
    execFileSync('git', ['-C', dir, 'clean', '-fdq'], { stdio: 'pipe' })
    applyWorktreeDelta(dir, delta)
    probe.inject(dir)

    const output = runGates(dir, probe.gate, probe.fastGate === true)
    const state = gateStates(output).get(probe.gate) ?? 'absent'
    const block = gateBlock(output, probe.gate)
    const matchingLines = block.split('\n').filter(line => line.includes(probe.marker))
    const marked = matchingLines.length > 0
      && (probe.expectPattern === undefined || matchingLines.some(line => probe.expectPattern?.test(line) === true))
    const caught = state === 'FAIL' && marked

    const want = probe.expect === 'catch'
    const ok = caught === want
    rows.push({ probe, state, marked, caught, ok, line: gateLine(output, probe.gate) })
  }

  rmSync(join(dir, 'vendor', 'dsh'), { recursive: true, force: true })
  mkdirSync(join(dir, 'vendor', 'dsh'), { recursive: true })
  execFileSync('git', ['-C', dir, 'checkout', '--', '.'], { stdio: 'pipe' })
  execFileSync('git', ['-C', dir, 'clean', '-fdq'], { stdio: 'pipe' })

  for (const { probe, state, caught, ok, line } of rows) {
    const mark = ok ? '✅' : '❌'
    const verdict = caught ? 'CATCH' : 'MISS'
    const want = probe.expect === 'catch' ? '应抓' : '已知未覆盖'
    console.log(`${mark} ${probe.id.padEnd(34)} gate ${String(probe.gate).padStart(2)}  ${verdict.padEnd(6)}（${want}）  state=${state}`)
    if (VERBOSE && line) console.log(`      ${line.slice(0, 160)}`)
  }

  const surprises = rows.filter(r => !r.ok)
  console.log(`\n${rows.length - surprises.length}/${rows.length} 符合预期`)
  if (surprises.length > 0) {
    for (const { probe } of surprises) {
      console.log(
        probe.expect === 'catch'
          ? `  ❌ ${probe.id}：本该被 gate ${probe.gate} 抓住却没抓住——这是回归，别把它的绿当证据`
          : `  ❌ ${probe.id}：已修好了（现在能抓住）——把 expect 改成 'catch'，并归档对应的缺陷卡`,
      )
    }
    return 1
  }
  if (!existsSync(dir)) return 2
  return 0
}

process.exit(main())
