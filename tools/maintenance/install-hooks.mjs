#!/usr/bin/env node
/**
 * Optional, reversible Git `pre-push` hook installer (`pnpm install-hooks`).
 *
 * Usage:
 *   pnpm install-hooks -- --install [--force] [--git-dir <dir>]
 *   pnpm install-hooks -- --uninstall [--force] [--git-dir <dir>]
 *   pnpm install-hooks -- --check [--git-dir <dir>]
 *
 * Hook behavior:
 *   1. Honors `CABINET_SKIP_PRE_PUSH_HOOK=1` as an explicit bypass.
 *   2. Runs `pnpm typecheck && pnpm verify:fast` before every push.
 *   3. Classifies changed paths in pushed refs and prints supplemental
 *      high-blast-radius commands (`pnpm cdp:journeys`, `pnpm pack-parity`, etc.).
 *      When `CABINET_HOOK_STRICT=1`, executes those supplemental commands too.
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
import { repoRoot } from '../dev/tmp.mjs'

export const MANAGED_HOOK_MARKER = '# Managed by dsh-smart-assistant tools/maintenance/install-hooks.mjs'

/**
 * @typedef {{ id: string, reason: string, command: string, files: string[] }} SurfaceAdvice
 */

const SURFACE_RULES = [
  {
    id: 'package-composition',
    reason: 'packaging / bootstrap / patch composition surface changed',
    command: 'pnpm pack-parity && pnpm release-smoke',
    /** @param {string} p */
    match: p =>
      p === 'package.json'
      || p === 'packages/dsh-smart-assistant/package.json'
      || p === 'packages/dsh-smart-assistant/cordis.patch.yml'
      || p === 'packages/dsh-smart-assistant/bootstrap.mjs'
      || p === 'packages/dsh-smart-assistant/src/index.ts'
      || p === 'packages/dsh-smart-assistant/src/roster.ts'
      || p.startsWith('packages/dsh-smart-assistant/src/host/'),
  },
  {
    id: 'client-cdp',
    reason: 'browser client UI or frozen CDP journey probes changed',
    command: 'pnpm cdp:journeys && pnpm walk:dirty',
    /** @param {string} p */
    match: p =>
      p.startsWith('packages/dsh-smart-assistant/src/client/')
      || p.startsWith('probes/cdp/'),
  },
  {
    id: 'presets-eval',
    reason: 'agent presets / skills or eval suite changed',
    command: 'pnpm eval -- --mode replay',
    /** @param {string} p */
    match: p =>
      p.startsWith('packages/dsh-smart-assistant/presets/')
      || p.startsWith('checks/eval/'),
  },
  {
    id: 'gates-verify',
    reason: 'mechanical gates or verify runner changed',
    command: 'pnpm probe:gates',
    /** @param {string} p */
    match: p =>
      p.startsWith('checks/gates/')
      || p.startsWith('checks/verify/'),
  },
]

/**
 * Classify repo-relative paths against high-blast-radius change surfaces.
 * @param {string[]} paths
 * @returns {SurfaceAdvice[]}
 */
export function classifyChangedSurfaces(paths) {
  /** @type {SurfaceAdvice[]} */
  const matched = []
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
 * Render the POSIX sh script written to `.git/hooks/pre-push`.
 * @returns {string}
 */
export function renderPrePushHook() {
  return `#!/usr/bin/env sh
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

if [ -d "vendor/dsh/.git" ] || [ -f "vendor/dsh/.git" ]; then
  if [ -n "$(git -C vendor/dsh status --porcelain 2>/dev/null || true)" ]; then
    echo "[pre-push] BLOCKED: vendor/dsh is strictly read-only and has local modifications or untracked files." >&2
    exit 1
  fi
  if branch="$(git -C vendor/dsh symbolic-ref -q --short HEAD 2>/dev/null)"; then
    if [ -n "$branch" ]; then
      echo "[pre-push] BLOCKED: vendor/dsh must stay detached at its pinned tag, not on branch '$branch'." >&2
      exit 1
    fi
  fi
fi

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
  } | node tools/maintenance/install-hooks.mjs --advise-stdin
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
`
}

/**
 * Resolve `.git/hooks` directory for a repository root or explicit git dir (handles worktrees).
 * @param {{ root?: string, gitDir?: string }} [options]
 * @returns {string}
 */
export function resolveHooksDir(options = {}) {
  const rootDir = resolve(options.root ?? repoRoot)
  if (options.gitDir) {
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
  if (!match || !match[1]) {
    throw new Error(`Invalid .git file at ${dotGit}`)
  }
  const target = match[1].trim()
  const resolvedGitDir = isAbsolute(target) ? target : resolve(dirname(dotGit), target)
  return join(resolvedGitDir, 'hooks')
}

/**
 * Inspect whether the managed `pre-push` hook is present and executable.
 * @param {{ root?: string, gitDir?: string }} [options]
 * @returns {{ status: 'installed' | 'absent' | 'unmanaged' | 'not-executable', path: string, executable: boolean }}
 */
export function checkPrePushHook(options = {}) {
  const hooksDir = resolveHooksDir(options)
  const hookPath = join(hooksDir, 'pre-push')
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

/**
 * Install (or update) the managed `pre-push` hook without silently overwriting foreign hooks.
 * @param {{ root?: string, gitDir?: string, force?: boolean }} [options]
 * @returns {{ status: 'installed' | 'refused-unmanaged', path: string, overwritten: boolean }}
 */
export function installPrePushHook(options = {}) {
  const hooksDir = resolveHooksDir(options)
  const hookPath = join(hooksDir, 'pre-push')
  const exists = existsSync(hookPath)
  if (exists) {
    const current = readFileSync(hookPath, 'utf8')
    if (!current.includes(MANAGED_HOOK_MARKER) && options.force !== true) {
      return { status: 'refused-unmanaged', path: hookPath, overwritten: false }
    }
  }
  mkdirSync(hooksDir, { recursive: true })
  writeFileSync(hookPath, renderPrePushHook(), { encoding: 'utf8', mode: 0o755 })
  chmodSync(hookPath, 0o755)
  return { status: 'installed', path: hookPath, overwritten: exists }
}

/**
 * Uninstall the managed `pre-push` hook (refusing foreign hooks unless `--force` is set).
 * @param {{ root?: string, gitDir?: string, force?: boolean }} [options]
 * @returns {{ status: 'removed' | 'absent' | 'refused-unmanaged', path: string }}
 */
export function uninstallPrePushHook(options = {}) {
  const hooksDir = resolveHooksDir(options)
  const hookPath = join(hooksDir, 'pre-push')
  if (!existsSync(hookPath)) {
    return { status: 'absent', path: hookPath }
  }
  const current = readFileSync(hookPath, 'utf8')
  if (!current.includes(MANAGED_HOOK_MARKER) && options.force !== true) {
    return { status: 'refused-unmanaged', path: hookPath }
  }
  rmSync(hookPath)
  return { status: 'removed', path: hookPath }
}

/**
 * Parse CLI arguments for `install-hooks.mjs`.
 * @param {string[]} argv
 */
function parseArgs(argv) {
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

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(
      'Usage: node tools/maintenance/install-hooks.mjs [--install | --uninstall | --check] [--force] [--git-dir <dir>]',
    )
    process.exit(0)
  }

  if (args.adviseStdin) {
    const raw = readFileSync(0, 'utf8')
    const advice = classifyChangedSurfaces(raw.split(/\r?\n/))
    const seen = new Set()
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

  if (args.uninstall) {
    const res = uninstallPrePushHook({ gitDir: args.gitDir, force: args.force })
    if (res.status === 'refused-unmanaged') {
      console.error(`install-hooks: refused to remove unmanaged hook at ${res.path} (pass --force to override)`)
      process.exit(1)
    }
    console.log(`install-hooks: ${res.status} (${res.path})`)
    process.exit(0)
  }

  if (args.install) {
    const res = installPrePushHook({ gitDir: args.gitDir, force: args.force })
    if (res.status === 'refused-unmanaged') {
      console.error(`install-hooks: refused to overwrite existing custom hook at ${res.path} (pass --force to replace)`)
      process.exit(1)
    }
    console.log(`install-hooks: ${res.status}${res.overwritten ? ' (updated)' : ''} -> ${res.path}`)
    process.exit(0)
  }

  // Default action when neither --install nor --uninstall is supplied: non-mutating check.
  const status = checkPrePushHook({ gitDir: args.gitDir })
  console.log(`install-hooks: pre-push hook status is "${status.status}" (${status.path})`)
  process.exit(status.status === 'not-executable' || status.status === 'unmanaged' ? 1 : 0)
}

if (
  process.argv[1] !== undefined
  && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
) {
  main()
}
