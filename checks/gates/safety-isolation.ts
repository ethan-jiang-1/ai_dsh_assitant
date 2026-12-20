/**
 * V2 Group C — Safety & Isolation Gates (Gates 9, 10, 11b):
 *   9. Dual-home iron rule: maintenance scripts never inherit ambient `DSH_HOME` / `~/.dsh`.
 *  10. Temp files stay inside `runtime/tmp/` via `tools/dev/tmp.ts`: scripts never write to `/tmp`,
 *      bare `os.tmpdir()`, or manual `join(..., 'runtime', 'tmp', ...)`.
 *  11b. No machine-local absolute user home paths in tracked files.
 */
import { guardDirectExecution, stripCodeComments, type SourceFileInput } from './shared.ts'

const HOST_ABS_PATH = /(?:\/Users\/[^/\s"'`]+\/|\/home\/[^/\s"'`]+\/|[A-Za-z]:\\Users\\[^\\\s"'`]+\\)/

/**
 * Gate 9: Scripts that reference `DSH_HOME` or spawn `dsh` must never fall back to `~/.dsh` or
 * silently inherit ambient `DSH_HOME`.
 */
export function dshHomeInheritanceProblems(files: readonly SourceFileInput[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    const code = stripCodeComments(file.text, file.path)
    if (/process\.env\.DSH_HOME\s*(?:\|\||\?\?)\s*.*(?:\.dsh|homedir)/.test(code)) {
      problems.push(`${file.path}: falls back to daily ~/.dsh when DSH_HOME is unset — pin runtime/harness-home or runtime/tmp instead`)
      continue
    }
    const isLauncher = file.path.endsWith('tools/dev/dsh.ts')
    // BUG-711: any identifier reading ambient DSH_HOME is the same violation — not just `dshHome`.
    // Same read, other spelling: optional chaining (`process.env?.DSH_HOME`) and computed
    // property access (`process['env'].DSH_HOME`). Keep this regex anchored on the process-env
    // object so ordinary business data that happens to have a DSH_HOME field is not flagged.
    const processEnvAccess = String.raw`\bprocess\s*(?:(?:\.|\?\.)\s*env|(?:\?\.)?\s*\[\s*['"]env['"]\s*\])`
    const directRead = new RegExp(
      `${processEnvAccess}\\s*(?:(?:\\.|\\?\\.)\\s*DSH_HOME\\b|(?:\\?\\.)?\\s*\\[\\s*['"]DSH_HOME['"]\\s*\\])`,
    )
    const destructured = /\{[^{}]*\bDSH_HOME\b[^{}]*\}\s*=\s*process\.env\b/
    if (!isLauncher && (directRead.test(code) || destructured.test(code))) {
      problems.push(`${file.path}: inherits ambient process.env.DSH_HOME directly — use ASSISTANT_DSH_HOME or runtime/harness-home`)
    }
  }
  return problems
}

const TMP_ROOT_OWNER_ALLOWLIST = new Set([
  'tools/dev/tmp.ts',
  'tools/dev/dsh.ts',
  'tools/maintenance/sweep.ts',
  'checks/test/run.ts',
  'checks/test/preload.ts',
  'checks/gates/safety-isolation.ts',
  'checks/verify/run.ts',
  'checks/release/handoff-core.ts',
])

const MANUAL_RUNTIME_TMP_JOIN = /\b(?:join|resolve)\s*\([^)]*['"]runtime['"]\s*,\s*['"]tmp['"]/

/**
 * Gate 10: Owned maintenance/check/probe scripts keep temporary artifacts inside `runtime/tmp/`,
 * never writing directly to `/tmp/` or bare `os.tmpdir()`, and never bypassing `tools/dev/tmp.ts`
 * with ad-hoc `join(..., 'runtime', 'tmp', ...)` paths.
 */
export function scratchPathProblems(files: readonly SourceFileInput[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    const normalized = file.path.replaceAll('\\', '/')
    if (
      normalized.endsWith('tools/dev/tmp.ts')
      || normalized.endsWith('tools/maintenance/sweep.ts')
      || normalized.endsWith('checks/gates/safety-isolation.ts')
    ) {
      continue
    }
    const code = stripCodeComments(file.text, file.path)
    if (/\btmpdir\s*\(\s*\)/.test(code)) {
      problems.push(`${file.path}: calls os.tmpdir() — use tools/dev/tmp.ts (runtime/tmp/<purpose>/) instead`)
    }
    if (/(^|[^\w/])\/tmp\//m.test(code)) {
      problems.push(`${file.path}: hardcodes /tmp/ — use tools/dev/tmp.ts (runtime/tmp/<purpose>/) instead`)
    }
    if (![...TMP_ROOT_OWNER_ALLOWLIST].some(allowed => normalized.endsWith(allowed)) && MANUAL_RUNTIME_TMP_JOIN.test(code)) {
      problems.push(`${file.path}: constructs runtime/tmp/ directly — use tmpDir()/mkTmpDir()/scratchDir() from tools/dev/tmp.ts instead`)
    }
  }
  return problems
}

/**
 * Gate 11b: Tracked text/data/code files must not embed machine-local home paths.
 */
export function machineLocalPathProblems(files: readonly SourceFileInput[]): string[] {
  const problems: string[] = []
  for (const file of files) {
    if (file.path.endsWith('safety-isolation.ts') || file.path.endsWith('handoff-core.ts')) continue
    if (HOST_ABS_PATH.test(file.text)) {
      problems.push(`${file.path}: embeds a machine-local absolute home path`)
    }
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
