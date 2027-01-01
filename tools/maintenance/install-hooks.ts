#!/usr/bin/env node
/**
 * Optional, reversible Git `pre-commit`, `commit-msg` & `pre-push` hook installer (`pnpm install-hooks`).
 *
 * Usage:
 *   pnpm install-hooks -- --install [--force] [--git-dir <dir>]
 *   pnpm install-hooks -- --uninstall [--force] [--git-dir <dir>]
 *   pnpm install-hooks -- --check [--git-dir <dir>]
 *
 * `pre-commit` behavior:
 *   1. Honors `CABINET_SKIP_PRE_COMMIT_HOOK=1` as an explicit bypass.
 *   2. Blocks if `vendor/dsh` has local modifications, untracked files, or non-detached HEAD.
 *   3. Runs `git diff --cached --check` to catch whitespace/conflict markers.
 *   4. Runs fast staged `oxlint --config .oxlintrc.staged.json --fix` on staged TS/TSX/MTS/CTS files
 *      outside `vendor/` (up to 2 passes) and re-stages auto-fixed files via `git add --`.
 *
 * `commit-msg` behavior:
 *   1. Honors `CABINET_SKIP_COMMIT_MSG_HOOK=1` as an explicit bypass.
 *   2. Sources the dev env and runs `tools/maintenance/commit-evidence-msg.ts` against the pending
 *      message and staged files, so high-risk / Contract / Card trailer problems fail at commit
 *      time instead of only at pre-push.
 *
 * `pre-push` behavior:
 *   1. Honors `CABINET_SKIP_PRE_PUSH_HOOK=1` as an explicit bypass.
 *   2. Runs `pnpm typecheck && pnpm verify:fast` before every push.
 *   3. Classifies changed paths in pushed refs and prints supplemental
 *      high-blast-radius commands (`pnpm cdp:journeys`, `pnpm pack-parity`, etc.).
 *      When `CABINET_HOOK_STRICT=1`, executes those supplemental commands too.
 *   4. Feeds every pushed commit to `tools/maintenance/commit-evidence-cli.ts`, which blocks a
 *      commit that touches a high-risk surface without an `Adversarial-Review:` trailer, or that
 *      changes both `src/` and `tests/` without a `Contract:` trailer.
 */
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { repoRoot } from '../dev/tmp.ts'

export const MANAGED_HOOK_MARKER = '# Managed by dsh-smart-assistant tools/maintenance/install-hooks.ts'
export const LEGACY_MANAGED_HOOK_MARKER = '# Managed by dsh-smart-assistant tools/maintenance/install-hooks.mjs'

export interface SurfaceAdvice {
  readonly id: string
  readonly reason: string
  readonly command: string
  readonly files: string[]
}

interface SurfaceRule {
  readonly id: string
  readonly reason: string
  readonly command: string
  readonly match: (p: string) => boolean
}

const SURFACE_RULES: readonly SurfaceRule[] = [
  {
    id: 'package-composition',
    reason: 'packaging / bootstrap / patch composition surface changed',
    command: 'pnpm pack-parity && pnpm release-smoke',
    match: p =>
      p === 'package.json'
      || p === 'packages/dsh-smart-assistant/package.json'
      || p.startsWith('packages/dsh-smart-assistant/patches/')
      || p === 'packages/dsh-smart-assistant/headless.patch.yml'
      || p === 'tools/dev/overlays/power-user.overlay.yml'
      || p === 'packages/dsh-smart-assistant/bootstrap.mjs'
      || p === 'packages/dsh-smart-assistant/src/index.ts'
      || p === 'packages/dsh-smart-assistant/src/roster.ts'
      || p.startsWith('packages/dsh-smart-assistant/src/host/'),
  },
  {
    id: 'client-cdp',
    reason: 'browser client UI or frozen CDP journey probes changed',
    command: 'pnpm cdp:journeys && pnpm walk:dirty',
    match: p =>
      p.startsWith('packages/dsh-smart-assistant/src/client/')
      || p.startsWith('probes/cdp/'),
  },
  {
    id: 'presets-eval',
    reason: 'agent presets / skills or eval suite changed',
    command: 'pnpm eval -- --mode replay',
    match: p =>
      p.startsWith('packages/dsh-smart-assistant/presets/')
      || p.startsWith('checks/eval/'),
  },
  {
    id: 'gates-verify',
    reason: 'mechanical gates or verify runner changed',
    command: 'pnpm probe:gates',
    match: p =>
      p.startsWith('checks/gates/')
      || p.startsWith('checks/verify/'),
  },
]

/**
 * Classify repo-relative paths against high-blast-radius change surfaces.
 */
export function classifyChangedSurfaces(paths: readonly string[]): SurfaceAdvice[] {
  const matched: SurfaceAdvice[] = []
  const normalized = paths
    .map(p => p.trim().replaceAll('\\', '/').replace(/^\.\//, ''))
    .filter(Boolean)

  for (const rule of SURFACE_RULES) {
    const files = [...new Set(normalized.filter(rule.match))]
    if (files.length > 0) {
      matched.push({
        id: rule.id,
        reason: rule.reason,
        command: rule.command,
        files,
      })
    }
  }
  return matched
}

/**
 * Shared POSIX sh snippet enforcing the read-only `vendor/dsh` iron rule.
 */
function renderVendorCleanGuard(hookLabel: 'pre-commit' | 'pre-push'): string {
  return `if [ -d "vendor/dsh/.git" ] || [ -f "vendor/dsh/.git" ]; then
  if [ -n "$(git -C vendor/dsh status --porcelain 2>/dev/null || true)" ]; then
    echo "[${hookLabel}] BLOCKED: vendor/dsh is strictly read-only and has local modifications or untracked files." >&2
    exit 1
  fi
  if branch="$(git -C vendor/dsh symbolic-ref -q --short HEAD 2>/dev/null)"; then
    if [ -n "$branch" ]; then
      echo "[${hookLabel}] BLOCKED: vendor/dsh must stay detached at its pinned tag, not on branch '$branch'." >&2
      exit 1
    fi
  fi
fi`
}

/**
 * Render the POSIX sh script written to `.git/hooks/pre-commit`.
 */
export function renderPreCommitHook(): string {
  return `#!/usr/bin/env sh
${MANAGED_HOOK_MARKER}
set -eu

if [ "\${CABINET_SKIP_PRE_COMMIT_HOOK:-0}" = "1" ]; then
  echo "[pre-commit] skipped because CABINET_SKIP_PRE_COMMIT_HOOK=1"
  exit 0
fi

root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$root"

${renderVendorCleanGuard('pre-commit')}

if ! git diff --cached --check; then
  echo "[pre-commit] BLOCKED: git diff --cached --check found whitespace errors or conflict markers." >&2
  exit 1
fi

staged_all="$(git diff --cached --name-only --diff-filter=ACM)"
staged_ts="$(printf '%s\\n' "$staged_all" | grep -E '\\.(ts|tsx|mts|cts)$' | grep -v '^vendor/' || true)"
if [ -n "$staged_ts" ]; then
  oxlint_bin="./node_modules/.bin/oxlint"
  if [ ! -x "$oxlint_bin" ]; then
    oxlint_bin="$(command -v oxlint 2>/dev/null || true)"
  fi
  if [ -z "$oxlint_bin" ]; then
    echo "[pre-commit] BLOCKED: oxlint binary not found (run pnpm install)." >&2
    exit 1
  fi
  OLD_IFS="$IFS"
  IFS='
'
  set -f
  # shellcheck disable=SC2086
  set -- $staged_ts
  set +f
  IFS="$OLD_IFS"
  pass1=0
  "$oxlint_bin" --config .oxlintrc.staged.json --disable-nested-config --no-error-on-unmatched-pattern --fix "$@" || pass1=$?
  changed_by_fix="$(git diff --name-only -- "$@" || true)"
  if [ "$pass1" -ne 0 ] || [ -n "$changed_by_fix" ]; then
    git add -- "$@"
    "$oxlint_bin" --config .oxlintrc.staged.json --disable-nested-config --no-error-on-unmatched-pattern --fix "$@"
  fi
  git add -- "$@"
fi
`
}

/**
 * Render the bash script written to `.git/hooks/commit-msg`.
 */
export function renderCommitMsgHook(): string {
  return `#!/usr/bin/env bash
${MANAGED_HOOK_MARKER}
set -eu

if [ "\${CABINET_SKIP_COMMIT_MSG_HOOK:-0}" = "1" ]; then
  echo "[commit-msg] skipped because CABINET_SKIP_COMMIT_MSG_HOOK=1"
  exit 0
fi

root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$root"

# Node floor: adopt the repo's Node 24 before invoking the TypeScript entrypoint.
# shellcheck source=tools/dev/env.sh
. tools/dev/env.sh

node tools/maintenance/commit-evidence-msg.ts "$1"
`
}

/**
 * Render the bash script written to `.git/hooks/pre-push`.
 *
 * Bash, not POSIX sh: the hook sources `tools/dev/env.sh` so a push from a non-interactive shell
 * (agent one-shot, CI run step — `nvm` is a shell function nobody sourced) still finds Node 24
 * instead of reporting Gate 6 red on the ambient Node 22. Same single source of truth as
 * `prepare.sh` / `setup.sh` / `start.sh`.
 */
export function renderPrePushHook(): string {
  return `#!/usr/bin/env bash
${MANAGED_HOOK_MARKER}
set -eu

if [ "\${CABINET_SKIP_PRE_PUSH_HOOK:-0}" = "1" ]; then
  echo "[pre-push] skipped because CABINET_SKIP_PRE_PUSH_HOOK=1"
  exit 0
fi

# Capture git pre-push stdin refs before pnpm commands can consume stdin.
push_refs="$(cat || true)"

root="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$root"

# Node floor: a hook runs in a non-interactive shell where \`nvm\` is not a function. Adopt or
# refuse through the same entry the dev scripts use (it only moves PATH / exports the dev home).
# shellcheck source=tools/dev/env.sh
. tools/dev/env.sh

${renderVendorCleanGuard('pre-push')}

echo "[pre-push] running fast pre-push baseline: pnpm typecheck && pnpm verify:fast"
pnpm typecheck
pnpm verify:fast

zero_sha="0000000000000000000000000000000000000000"
extra_cmds="$(
  printf '%s\\n' "$push_refs" | {
    changed_files=""
    while IFS=' ' read -r local_ref local_sha remote_ref remote_sha; do
      [ -n "\${local_sha:-}" ] || continue
      [ "$local_sha" = "$zero_sha" ] && continue
      if [ "\${remote_sha:-$zero_sha}" = "$zero_sha" ]; then
        range_files="$(git diff-tree --no-commit-id --name-only -r "$local_sha" 2>/dev/null || true)"
      else
        range_files="$(git diff --name-only "$remote_sha..$local_sha" 2>/dev/null || true)"
      fi
      if [ -n "$range_files" ]; then
        changed_files="$changed_files
$range_files"
      fi
    done
    [ -n "$changed_files" ] && printf '%s\\n' "$changed_files"
  } | node tools/maintenance/install-hooks.ts --advise-stdin
)"

if [ -n "$extra_cmds" ]; then
  echo "[pre-push] high-blast-radius surfaces detected — recommended supplemental checks:"
  printf '%s\\n' "$extra_cmds" | while IFS= read -r cmd; do
    [ -n "$cmd" ] || continue
    echo "  -> $cmd"
    if [ "\${CABINET_HOOK_STRICT:-0}" = "1" ]; then
      echo "[pre-push] CABINET_HOOK_STRICT=1: executing $cmd"
      sh -c "$cmd" </dev/null
    fi
  done
  if [ "\${CABINET_HOOK_STRICT:-0}" != "1" ]; then
    echo "[pre-push] hint: set CABINET_HOOK_STRICT=1 to auto-run supplemental checks on push"
  fi
fi

# Commit-shape evidence: a high-risk surface needs a fresh-context review record, and a commit that
# changes behaviour while re-aligning an existing test must name the contract that wins.
evidence_input="$(
  printf '%s\n' "$push_refs" | {
    while IFS=' ' read -r local_ref local_sha remote_ref remote_sha; do
      [ -n "\${local_sha:-}" ] || continue
      [ "$local_sha" = "$zero_sha" ] && continue
      if [ "\${remote_sha:-$zero_sha}" = "$zero_sha" ]; then
        range="$local_sha"
      else
        range="$remote_sha..$local_sha"
      fi
      git rev-list --reverse "$range" 2>/dev/null || true
    done
  } | sort -u
)"
if [ -n "$evidence_input" ]; then
  if ! printf '%s\n' "$evidence_input" | node tools/maintenance/commit-evidence-cli.ts; then
    echo "[pre-push] BLOCKED: commit evidence is missing (see the messages above)." >&2
    exit 1
  fi
fi
`
}

export interface HookTargetOptions {
  readonly root?: string
  readonly gitDir?: string
  readonly force?: boolean
}

type ManagedHookName = 'pre-commit' | 'commit-msg' | 'pre-push'

function isManagedOrLegacyHook(text: string): boolean {
  return text.includes(MANAGED_HOOK_MARKER) || text.includes(LEGACY_MANAGED_HOOK_MARKER)
}

/**
 * Resolve `.git/hooks` directory for a repository root or explicit git dir (handles worktrees).
 */
export function resolveHooksDir(options: HookTargetOptions = {}): string {
  const rootDir = resolve(options.root ?? repoRoot)
  if (options.gitDir !== undefined) {
    const absGit = isAbsolute(options.gitDir) ? options.gitDir : resolve(rootDir, options.gitDir)
    return join(absGit, 'hooks')
  }
  const dotGit = join(rootDir, '.git')
  if (!existsSync(dotGit)) {
    throw new Error(`No .git entry found under ${rootDir}`)
  }
  const st = statSync(dotGit)
  if (st.isDirectory()) {
    return join(dotGit, 'hooks')
  }
  const raw = readFileSync(dotGit, 'utf8')
  const match = /^gitdir:\s*(.+)$/m.exec(raw)
  const target = match?.[1]?.trim()
  if (target === undefined || target === '') {
    throw new Error(`Invalid .git file at ${dotGit}`)
  }
  const resolvedGitDir = isAbsolute(target) ? target : resolve(dirname(dotGit), target)
  return join(resolvedGitDir, 'hooks')
}

export interface HookStatus {
  readonly status: 'installed' | 'absent' | 'unmanaged' | 'not-executable'
  readonly path: string
  readonly executable: boolean
}

function checkManagedHook(hookName: ManagedHookName, options: HookTargetOptions = {}): HookStatus {
  const hooksDir = resolveHooksDir(options)
  const hookPath = join(hooksDir, hookName)
  if (!existsSync(hookPath)) {
    return { status: 'absent', path: hookPath, executable: false }
  }
  const text = readFileSync(hookPath, 'utf8')
  let executable = false
  try {
    accessSync(hookPath, constants.X_OK)
    executable = true
  } catch {
    executable = false
  }
  if (!text.includes(MANAGED_HOOK_MARKER)) {
    return { status: 'unmanaged', path: hookPath, executable }
  }
  return { status: executable ? 'installed' : 'not-executable', path: hookPath, executable }
}

function installManagedHook(
  hookName: ManagedHookName,
  render: () => string,
  options: HookTargetOptions = {},
): { readonly status: 'installed' | 'refused-unmanaged'; readonly path: string; readonly overwritten: boolean } {
  const hooksDir = resolveHooksDir(options)
  const hookPath = join(hooksDir, hookName)
  const exists = existsSync(hookPath)
  if (exists) {
    const current = readFileSync(hookPath, 'utf8')
    if (!isManagedOrLegacyHook(current) && options.force !== true) {
      return { status: 'refused-unmanaged', path: hookPath, overwritten: false }
    }
  }
  mkdirSync(hooksDir, { recursive: true })
  writeFileSync(hookPath, render(), { encoding: 'utf8', mode: 0o755 })
  chmodSync(hookPath, 0o755)
  return { status: 'installed', path: hookPath, overwritten: exists }
}

function uninstallManagedHook(
  hookName: ManagedHookName,
  options: HookTargetOptions = {},
): { readonly status: 'removed' | 'absent' | 'refused-unmanaged'; readonly path: string } {
  const hooksDir = resolveHooksDir(options)
  const hookPath = join(hooksDir, hookName)
  if (!existsSync(hookPath)) {
    return { status: 'absent', path: hookPath }
  }
  const current = readFileSync(hookPath, 'utf8')
  if (!isManagedOrLegacyHook(current) && options.force !== true) {
    return { status: 'refused-unmanaged', path: hookPath }
  }
  rmSync(hookPath)
  return { status: 'removed', path: hookPath }
}

/**
 * Inspect whether the managed `pre-commit` hook is present and executable.
 */
export function checkPreCommitHook(options: HookTargetOptions = {}): HookStatus {
  return checkManagedHook('pre-commit', options)
}

/**
 * Install (or update) the managed `pre-commit` hook without silently overwriting foreign hooks.
 */
export function installPreCommitHook(options: HookTargetOptions = {}): ReturnType<typeof installManagedHook> {
  return installManagedHook('pre-commit', renderPreCommitHook, options)
}

/**
 * Uninstall the managed `pre-commit` hook (refusing foreign hooks unless `--force` is set).
 */
export function uninstallPreCommitHook(options: HookTargetOptions = {}): ReturnType<typeof uninstallManagedHook> {
  return uninstallManagedHook('pre-commit', options)
}

/**
 * Inspect whether the managed `pre-push` hook is present and executable.
 */
export function checkPrePushHook(options: HookTargetOptions = {}): HookStatus {
  return checkManagedHook('pre-push', options)
}

/**
 * Install (or update) the managed `pre-push` hook without silently overwriting foreign hooks.
 */
export function installPrePushHook(options: HookTargetOptions = {}): ReturnType<typeof installManagedHook> {
  return installManagedHook('pre-push', renderPrePushHook, options)
}

/**
 * Uninstall the managed `pre-push` hook (refusing foreign hooks unless `--force` is set).
 */
export function uninstallPrePushHook(options: HookTargetOptions = {}): ReturnType<typeof uninstallManagedHook> {
  return uninstallManagedHook('pre-push', options)
}

/**
 * Inspect whether the managed `commit-msg` hook is present and executable.
 */
export function checkCommitMsgHook(options: HookTargetOptions = {}): HookStatus {
  return checkManagedHook('commit-msg', options)
}

/**
 * Install (or update) the managed `commit-msg` hook without silently overwriting foreign hooks.
 */
export function installCommitMsgHook(options: HookTargetOptions = {}): ReturnType<typeof installManagedHook> {
  return installManagedHook('commit-msg', renderCommitMsgHook, options)
}

/**
 * Uninstall the managed `commit-msg` hook (refusing foreign hooks unless `--force` is set).
 */
export function uninstallCommitMsgHook(options: HookTargetOptions = {}): ReturnType<typeof uninstallManagedHook> {
  return uninstallManagedHook('commit-msg', options)
}

interface ParsedHookArgs {
  readonly install: boolean
  readonly uninstall: boolean
  readonly check: boolean
  readonly adviseStdin: boolean
  readonly force: boolean
  readonly help: boolean
  readonly gitDir: string | undefined
}

/**
 * Parse CLI arguments for `install-hooks.ts`.
 */
function parseArgs(argv: readonly string[]): ParsedHookArgs {
  const install = argv.includes('--install')
  const uninstall = argv.includes('--uninstall')
  const check = argv.includes('--check')
  const adviseStdin = argv.includes('--advise-stdin')
  const force = argv.includes('--force')
  const help = argv.includes('--help') || argv.includes('-h')
  const gitDirIdx = argv.indexOf('--git-dir')
  const gitDir = gitDirIdx >= 0 ? argv[gitDirIdx + 1] : undefined
  return { install, uninstall, check, adviseStdin, force, help, gitDir }
}

function main(): void {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(
      'Usage: node tools/maintenance/install-hooks.ts [--install | --uninstall | --check] [--force] [--git-dir <dir>]',
    )
    process.exit(0)
  }

  if (args.adviseStdin) {
    const raw = readFileSync(0, 'utf8')
    const advice = classifyChangedSurfaces(raw.split(/\r?\n/))
    const seen = new Set<string>()
    for (const item of advice) {
      if (seen.has(item.command)) continue
      seen.add(item.command)
      console.log(item.command)
    }
    process.exit(0)
  }

  const modeCount = [args.install, args.uninstall, args.check].filter(Boolean).length
  if (modeCount > 1) {
    console.error('install-hooks: specify only one of --install, --uninstall, or --check')
    process.exit(2)
  }

  const targetOpts: HookTargetOptions = {
    ...(args.gitDir !== undefined ? { gitDir: args.gitDir } : {}),
    ...(args.force ? { force: true } : {}),
  }
  const canUpgradeManaged = (hookName: ManagedHookName): HookStatus => {
    const status = checkManagedHook(hookName, targetOpts)
    if (status.status !== 'unmanaged') return status
    const raw = readFileSync(status.path, 'utf8')
    return raw.includes(LEGACY_MANAGED_HOOK_MARKER)
      ? { ...status, status: status.executable ? 'installed' : 'not-executable' }
      : status
  }

  if (args.uninstall) {
    const statuses = [canUpgradeManaged('pre-commit'), canUpgradeManaged('commit-msg'), canUpgradeManaged('pre-push')]
    const blocked = statuses.find(s => s.status === 'unmanaged' && ! args.force)
    if (blocked !== undefined) {
      console.error(`install-hooks: refused to remove unmanaged hook at ${blocked.path} (pass --force to override)`)
      process.exit(1)
    }
    for (const res of [
      uninstallPreCommitHook(targetOpts),
      uninstallCommitMsgHook(targetOpts),
      uninstallPrePushHook(targetOpts),
    ]) {
      console.log(`install-hooks: ${res.status} (${res.path})`)
    }
    process.exit(0)
  }

  if (args.install) {
    const statuses = [canUpgradeManaged('pre-commit'), canUpgradeManaged('commit-msg'), canUpgradeManaged('pre-push')]
    const blocked = statuses.find(s => s.status === 'unmanaged' && ! args.force)
    if (blocked !== undefined) {
      console.error(`install-hooks: refused to overwrite existing custom hook at ${blocked.path} (pass --force to replace)`)
      process.exit(1)
    }
    for (const res of [
      installPreCommitHook(targetOpts),
      installCommitMsgHook(targetOpts),
      installPrePushHook(targetOpts),
    ]) {
      console.log(`install-hooks: ${res.status}${res.overwritten ? ' (updated)' : ''} -> ${res.path}`)
    }
    process.exit(0)
  }

  // Default action when neither --install nor --uninstall is supplied: non-mutating check.
  const preCommit = checkPreCommitHook(targetOpts)
  const commitMsg = checkCommitMsgHook(targetOpts)
  const prePush = checkPrePushHook(targetOpts)
  console.log(`install-hooks: pre-commit hook status is "${preCommit.status}" (${preCommit.path})`)
  console.log(`install-hooks: commit-msg hook status is "${commitMsg.status}" (${commitMsg.path})`)
  console.log(`install-hooks: pre-push hook status is "${prePush.status}" (${prePush.path})`)
  const bad = (s: HookStatus): boolean => s.status === 'not-executable' || s.status === 'unmanaged'
  process.exit(bad(preCommit) || bad(commitMsg) || bad(prePush) ? 1 : 0)
}

if (
  process.argv[1] !== undefined
  && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
) {
  main()
}
