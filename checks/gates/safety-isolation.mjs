/**
 * V2 Group C — Safety & Isolation Gates (Gates 9, 10, 11b):
 *   9. Dual-home iron rule: maintenance scripts never inherit ambient `DSH_HOME` / `~/.dsh`.
 *  10. Temp files stay inside `runtime/tmp/` via `tools/dev/tmp.mjs`: scripts never write to `/tmp`, bare `os.tmpdir()`, or manual `join(..., 'runtime', 'tmp', ...)`.
 *  11b. No machine-local absolute user home paths in tracked files.
 */
import { guardDirectExecution, stripCodeComments } from './shared.mjs'

const HOST_ABS_PATH = /(?:\/Users\/[^/\s"'`]+\/|\/home\/[^/\s"'`]+\/|[A-Za-z]:\\Users\\[^\\\s"'`]+\\)/

/**
 * Gate 9: Scripts that reference `DSH_HOME` or spawn `dsh` must never fall back to `~/.dsh` or
 * silently inherit ambient `DSH_HOME`.
 * @param {Array<{ path: string, text: string }>} files
 * @returns {string[]}
 */
export function dshHomeInheritanceProblems(files) {
  const problems = []
  for (const file of files) {
    const code = stripCodeComments(file.text, file.path)
    if (/process\.env\.DSH_HOME\s*(?:\|\||\?\?)\s*.*(?:\.dsh|homedir)/.test(code)) {
      problems.push(`${file.path}: falls back to daily ~/.dsh when DSH_HOME is unset — pin runtime/harness-home or runtime/tmp instead`)
    }
    if (/const\s+dshHome\s*=\s*process\.env\.DSH_HOME\b/.test(code) && !file.path.endsWith('tools/dev/dsh.mjs')) {
      problems.push(`${file.path}: inherits ambient process.env.DSH_HOME directly — use ASSISTANT_DSH_HOME or runtime/harness-home`)
    }
  }
  return problems
}

/**
 * Scripts that legitimately define or pin the `runtime/tmp` root itself (launcher env,
 * Vitest runner/preload, sweep default, and gate self-checks). Everything else under
 * `checks/`, `probes/`, and `tools/` must allocate via `tools/dev/tmp.mjs`.
 */
const TMP_ROOT_OWNER_ALLOWLIST = new Set([
  'tools/dev/tmp.mjs',
  'tools/dev/dsh.mjs',
  'tools/maintenance/sweep.mjs',
  'checks/test/run.mjs',
  'checks/test/preload.mjs',
  'checks/gates/safety-isolation.mjs',
  'checks/verify/run.mjs',
  'checks/release/handoff-core.mjs',
])

const MANUAL_RUNTIME_TMP_JOIN = /\b(?:join|resolve)\s*\([^)]*['"]runtime['"]\s*,\s*['"]tmp['"]/

/**
 * Gate 10: Owned maintenance/check/probe scripts keep temporary artifacts inside `runtime/tmp/`,
 * never writing directly to `/tmp/` or bare `os.tmpdir()`, and never bypassing `tools/dev/tmp.mjs`
 * with ad-hoc `join(..., 'runtime', 'tmp', ...)` paths.
 *
 * The `/tmp/` test matches a path ROOT, not the substring: `runtime/tmp/` stays legal, while
 * `"/tmp/x"`, `'/tmp/x'` and a bare `cp x /tmp/y` all trip it. Requiring a quote in front (the
 * original rule) meant a shell script's natural spelling stayed invisible even after the sampler
 * began reading `.sh` files (BUG-121).
 * @param {Array<{ path: string, text: string }>} files
 * @returns {string[]}
 */
export function scratchPathProblems(files) {
  const problems = []
  for (const file of files) {
    const normalized = file.path.replaceAll('\\', '/')
    if (normalized.endsWith('tools/dev/tmp.mjs') || normalized.endsWith('tools/maintenance/sweep.mjs') || normalized.endsWith('checks/gates/safety-isolation.mjs')) continue
    const code = stripCodeComments(file.text, file.path)
    if (/\btmpdir\s*\(\s*\)/.test(code)) {
      problems.push(`${file.path}: calls os.tmpdir() — use tools/dev/tmp.mjs (runtime/tmp/<purpose>/) instead`)
    }
    if (/(^|[^\w/])\/tmp\//m.test(code)) {
      problems.push(`${file.path}: hardcodes /tmp/ — use tools/dev/tmp.mjs (runtime/tmp/<purpose>/) instead`)
    }
    if (![...TMP_ROOT_OWNER_ALLOWLIST].some(allowed => normalized.endsWith(allowed)) && MANUAL_RUNTIME_TMP_JOIN.test(code)) {
      problems.push(`${file.path}: constructs runtime/tmp/ directly — use tmpDir()/mkTmpDir()/scratchDir() from tools/dev/tmp.mjs instead`)
    }
  }
  return problems
}

/**
 * Gate 11b: Tracked text/data/code files must not embed machine-local home paths.
 * @param {Array<{ path: string, text: string }>} files
 * @returns {string[]}
 */
export function machineLocalPathProblems(files) {
  const problems = []
  for (const file of files) {
    if (file.path.endsWith('safety-isolation.mjs') || file.path.endsWith('handoff-core.mjs')) continue
    if (HOST_ABS_PATH.test(file.text)) {
      problems.push(`${file.path}: embeds a machine-local absolute home path`)
    }
  }
  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
