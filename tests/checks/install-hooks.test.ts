/**
 * Unit and sandbox execution tests for `tools/maintenance/install-hooks.ts`.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MANAGED_HOOK_MARKER,
  checkCommitMsgHook,
  checkPreCommitHook,
  checkPrePushHook,
  classifyChangedSurfaces,
  installCommitMsgHook,
  installPreCommitHook,
  installPrePushHook,
  resolveHooksDir,
  uninstallCommitMsgHook,
  uninstallPreCommitHook,
  uninstallPrePushHook,
} from '../../tools/maintenance/install-hooks.ts'

const REPO_ROOT = resolve(import.meta.dirname, '..', '..')
const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

describe('classifyChangedSurfaces', () => {
  it('detects packaging, client/CDP, presets/eval, and gates/verify high-blast surfaces', () => {
    const advice = classifyChangedSurfaces([
      'packages/dsh-smart-assistant/src/client/index.ts',
      'packages/dsh-smart-assistant/bootstrap.mjs',
      'packages/dsh-smart-assistant/presets/assistant/skills/handoff/SKILL.md',
      'checks/gates/build-freshness.ts',
      'docs/README.md',
    ])
    const commands = advice.map((item: { readonly command: string }) => item.command)
    expect(commands).toContain('pnpm pack-parity && pnpm release-smoke')
    expect(commands).toContain('pnpm cdp:journeys && pnpm walk:dirty')
    expect(commands).toContain('pnpm eval -- --mode replay')
    expect(commands).toContain('pnpm probe:gates')
  })

  it('returns no supplemental advice for routine docs-only changes', () => {
    expect(classifyChangedSurfaces(['docs/policy.md', '_backlog/issues/README.md'])).toEqual([])
  })
})

describe('install-hooks lifecycle & foreign-hook protection', () => {
  it('installs, inspects, refuses foreign overwrite without --force, and cleanly uninstalls', () => {
    const fakeRoot = makeTempDir('hooks-repo-')
    mkdirSync(join(fakeRoot, '.git', 'hooks'), { recursive: true })

    expect(checkPrePushHook({ root: fakeRoot }).status).toBe('absent')

    const first = installPrePushHook({ root: fakeRoot })
    expect(first.status).toBe('installed')
    expect(first.overwritten).toBe(false)
    expect(checkPrePushHook({ root: fakeRoot })).toMatchObject({
      status: 'installed',
      executable: true,
    })

    const second = installPrePushHook({ root: fakeRoot })
    expect(second.status).toBe('installed')
    expect(second.overwritten).toBe(true)

    const removed = uninstallPrePushHook({ root: fakeRoot })
    expect(removed.status).toBe('removed')
    expect(checkPrePushHook({ root: fakeRoot }).status).toBe('absent')
    expect(uninstallPrePushHook({ root: fakeRoot }).status).toBe('absent')

    // Foreign hook protection
    const hookPath = join(fakeRoot, '.git', 'hooks', 'pre-push')
    writeFileSync(hookPath, '#!/usr/bin/env sh\necho custom hook\n', { mode: 0o755 })
    expect(checkPrePushHook({ root: fakeRoot }).status).toBe('unmanaged')
    expect(installPrePushHook({ root: fakeRoot }).status).toBe('refused-unmanaged')
    expect(uninstallPrePushHook({ root: fakeRoot }).status).toBe('refused-unmanaged')
    expect(readFileSync(hookPath, 'utf8')).toContain('custom hook')

    // Explicit --force overrides cleanly
    expect(installPrePushHook({ root: fakeRoot, force: true }).status).toBe('installed')
    expect(readFileSync(hookPath, 'utf8')).toContain(MANAGED_HOOK_MARKER)
    expect(uninstallPrePushHook({ root: fakeRoot, force: true }).status).toBe('removed')
  })

  it('resolves worktree gitdir file hooks paths', () => {
    const worktreeRoot = makeTempDir('hooks-wt-')
    const realGitDir = makeTempDir('hooks-gitdir-')
    writeFileSync(join(worktreeRoot, '.git'), `gitdir: ${realGitDir}\n`)
    expect(resolveHooksDir({ root: worktreeRoot })).toBe(join(realGitDir, 'hooks'))
    const res = installPrePushHook({ root: worktreeRoot })
    expect(res.path).toBe(join(realGitDir, 'hooks', 'pre-push'))
    expect(existsSync(res.path)).toBe(true)
  })

  it('defaults to the live repository root without throwing when options are omitted', () => {
    const status = checkPrePushHook()
    expect(['installed', 'absent', 'unmanaged', 'not-executable']).toContain(status.status)
    expect(status.path.endsWith('/hooks/pre-push')).toBe(true)
  })
})

describe('rendered pre-push hook execution', () => {
  it('sources the dev env before the baseline so a nvm-less shell still finds Node 24', () => {
    // The hook runs in a non-interactive shell: `nvm` is a function nobody sourced there, so a
    // pre-push that starts by calling `pnpm typecheck` reports Gate 6 red on the ambient Node 22
    // and blocks the push for the wrong reason (found while pushing the 0.3.4 release).
    const fakeRepo = makeTempDir('hooks-node-env-')
    mkdirSync(join(fakeRepo, '.git', 'hooks'), { recursive: true })
    symlinkSync(join(REPO_ROOT, 'tools'), join(fakeRepo, 'tools'))

    const { path: hookPath } = installPrePushHook({ root: fakeRepo })
    const text = readFileSync(hookPath, 'utf8')

    expect(text.startsWith('#!/usr/bin/env bash')).toBe(true)
    expect(text).toContain('. tools/dev/env.sh')
    // Order is the whole point: adopt first, then run the baseline.
    expect(text.indexOf('. tools/dev/env.sh')).toBeLessThan(text.indexOf('pnpm typecheck'))
  })

  function setupSandboxHook(binScripts: Record<string, string>) {
    const fakeRepo = makeTempDir('hooks-exec-repo-')
    const fakeBin = makeTempDir('hooks-exec-bin-')
    mkdirSync(join(fakeRepo, '.git', 'hooks'), { recursive: true })
    symlinkSync(join(REPO_ROOT, 'tools'), join(fakeRepo, 'tools'))
    const logFile = join(fakeRepo, 'pnpm-calls.log')

    for (const [name, content] of Object.entries(binScripts)) {
      const target = join(fakeBin, name)
      writeFileSync(target, content, { mode: 0o755 })
      chmodSync(target, 0o755)
    }

    const { path: hookPath } = installPrePushHook({ root: fakeRepo })
    const env = {
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
      FAKE_REPO_ROOT: fakeRepo,
      PNPM_LOG: logFile,
    }
    return { fakeRepo, hookPath, logFile, env }
  }

  it('fails closed when pnpm verify:fast fails, supports skip flag, and runs strict extra checks', () => {
    const pnpmStub = `#!/usr/bin/env sh
echo "$*" >> "$PNPM_LOG"
if [ "\${FAIL_VERIFY:-0}" = "1" ] && [ "$1" = "verify:fast" ]; then
  echo "simulated gate failure" >&2
  exit 1
fi
exit 0
`
    const gitStub = `#!/usr/bin/env sh
if [ "$1" = "rev-parse" ] && [ "$2" = "--show-toplevel" ]; then
  echo "$FAKE_REPO_ROOT"
  exit 0
fi
if [ "$1" = "diff" ] && [ "$2" = "--name-only" ]; then
  echo "packages/dsh-smart-assistant/src/client/panel.ts"
  exit 0
fi
exit 0
`
    const { hookPath, logFile, env } = setupSandboxHook({ pnpm: pnpmStub, git: gitStub })
    const pushStdin = 'refs/heads/main aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa refs/heads/main bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n'

    // 1. Fails when verify:fast fails
    expect(() =>
      execFileSync('sh', [hookPath], {
        input: pushStdin,
        env: { ...env, FAIL_VERIFY: '1' },
        encoding: 'utf8',
      }),
    ).toThrow()

    // 2. Advisory mode runs baseline + prints recommendation without executing cdp:journeys
    writeFileSync(logFile, '')
    const advisoryOut = execFileSync('sh', [hookPath], {
      input: pushStdin,
      env,
      encoding: 'utf8',
    })
    expect(advisoryOut).toContain('pnpm cdp:journeys')
    const callsAdvisory = readFileSync(logFile, 'utf8')
    expect(callsAdvisory).toContain('typecheck')
    expect(callsAdvisory).toContain('verify:fast')
    expect(callsAdvisory).not.toContain('cdp:journeys')

    // 3. Strict mode executes supplemental check too
    writeFileSync(logFile, '')
    execFileSync('sh', [hookPath], {
      input: pushStdin,
      env: { ...env, CABINET_HOOK_STRICT: '1' },
      encoding: 'utf8',
    })
    expect(readFileSync(logFile, 'utf8')).toContain('cdp:journeys')

    // 4. Bypass flag skips cleanly
    writeFileSync(logFile, '')
    // The skip branch exits before the hook reads stdin (`cat`), so feeding refs here races the
    // pipe: on Linux the child is gone before the parent writes and execFileSync raises EPIPE.
    const skipOut = execFileSync('sh', [hookPath], {
      env: { ...env, CABINET_SKIP_PRE_PUSH_HOOK: '1' },
      encoding: 'utf8',
    })
    expect(skipOut).toContain('CABINET_SKIP_PRE_PUSH_HOOK=1')
    expect(readFileSync(logFile, 'utf8')).toBe('')
  })

  it('blocks push before typecheck when vendor/dsh is dirty or on a local branch', () => {
    const pnpmStub = `#!/usr/bin/env sh
echo "$*" >> "$PNPM_LOG"
exit 0
`
    const gitStub = `#!/usr/bin/env sh
if [ "$1" = "rev-parse" ] && [ "$2" = "--show-toplevel" ]; then
  echo "$FAKE_REPO_ROOT"
  exit 0
fi
if [ "$1" = "-C" ] && [ "$2" = "vendor/dsh" ] && [ "$3" = "status" ]; then
  [ "\${VENDOR_DIRTY:-0}" = "1" ] && echo " M hacked.ts"
  exit 0
fi
if [ "$1" = "-C" ] && [ "$2" = "vendor/dsh" ] && [ "$3" = "symbolic-ref" ]; then
  if [ "\${VENDOR_BRANCH:-0}" = "1" ]; then
    echo "hack-branch"
    exit 0
  fi
  exit 1
fi
exit 0
`
    const { fakeRepo, hookPath, logFile, env } = setupSandboxHook({ pnpm: pnpmStub, git: gitStub })
    mkdirSync(join(fakeRepo, 'vendor', 'dsh', '.git'), { recursive: true })
    const pushStdin = 'refs/heads/main aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa refs/heads/main bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n'

    // Dirty vendor/dsh blocks without running pnpm
    writeFileSync(logFile, '')
    expect(() =>
      execFileSync('sh', [hookPath], {
        input: pushStdin,
        env: { ...env, VENDOR_DIRTY: '1' },
        encoding: 'utf8',
      }),
    ).toThrow()
    expect(readFileSync(logFile, 'utf8')).toBe('')

    // Local branch in vendor/dsh blocks without running pnpm
    writeFileSync(logFile, '')
    expect(() =>
      execFileSync('sh', [hookPath], {
        input: pushStdin,
        env: { ...env, VENDOR_BRANCH: '1' },
        encoding: 'utf8',
      }),
    ).toThrow()
    expect(readFileSync(logFile, 'utf8')).toBe('')
  })
})

describe('pre-commit hook lifecycle, CLI & sandbox execution', () => {
  it('installs, inspects, refuses foreign overwrite without --force, and uninstalls pre-commit', () => {
    const fakeRoot = makeTempDir('hooks-precommit-')
    mkdirSync(join(fakeRoot, '.git', 'hooks'), { recursive: true })

    expect(checkPreCommitHook({ root: fakeRoot }).status).toBe('absent')
    expect(installPreCommitHook({ root: fakeRoot })).toMatchObject({ status: 'installed', overwritten: false })
    expect(checkPreCommitHook({ root: fakeRoot })).toMatchObject({ status: 'installed', executable: true })
    expect(installPreCommitHook({ root: fakeRoot })).toMatchObject({ status: 'installed', overwritten: true })
    expect(uninstallPreCommitHook({ root: fakeRoot }).status).toBe('removed')
    expect(checkPreCommitHook({ root: fakeRoot }).status).toBe('absent')

    const hookPath = join(fakeRoot, '.git', 'hooks', 'pre-commit')
    writeFileSync(hookPath, '#!/usr/bin/env sh\necho custom pre-commit\n', { mode: 0o755 })
    expect(checkPreCommitHook({ root: fakeRoot }).status).toBe('unmanaged')
    expect(installPreCommitHook({ root: fakeRoot }).status).toBe('refused-unmanaged')
    expect(uninstallPreCommitHook({ root: fakeRoot }).status).toBe('refused-unmanaged')
    expect(installPreCommitHook({ root: fakeRoot, force: true }).status).toBe('installed')
    expect(readFileSync(hookPath, 'utf8')).toContain(MANAGED_HOOK_MARKER)
  })

  it('CLI --install, --check, and --uninstall manage pre-commit, commit-msg and pre-push atomically', () => {
    const fakeGitDir = makeTempDir('hooks-cli-gitdir-')
    const installer = join(REPO_ROOT, 'tools', 'maintenance', 'install-hooks.ts')

    // Foreign pre-commit refuses installing either hook
    mkdirSync(join(fakeGitDir, 'hooks'), { recursive: true })
    writeFileSync(join(fakeGitDir, 'hooks', 'pre-commit'), '#!/usr/bin/env sh\necho custom\n', { mode: 0o755 })
    expect(() =>
      execFileSync(process.execPath, [installer, '--install', '--git-dir', fakeGitDir], { encoding: 'utf8', stdio: 'pipe' }),
    ).toThrow()
    expect(existsSync(join(fakeGitDir, 'hooks', 'pre-push'))).toBe(false)

    // --force replaces and --check succeeds
    execFileSync(process.execPath, [installer, '--install', '--force', '--git-dir', fakeGitDir], { encoding: 'utf8' })
    expect(existsSync(join(fakeGitDir, 'hooks', 'pre-commit'))).toBe(true)
    expect(existsSync(join(fakeGitDir, 'hooks', 'commit-msg'))).toBe(true)
    expect(existsSync(join(fakeGitDir, 'hooks', 'pre-push'))).toBe(true)
    const checkOut = execFileSync(process.execPath, [installer, '--check', '--git-dir', fakeGitDir], { encoding: 'utf8' })
    expect(checkOut).toContain('pre-commit hook status is "installed"')
    expect(checkOut).toContain('commit-msg hook status is "installed"')
    expect(checkOut).toContain('pre-push hook status is "installed"')

    execFileSync(process.execPath, [installer, '--uninstall', '--git-dir', fakeGitDir], { encoding: 'utf8' })
    expect(existsSync(join(fakeGitDir, 'hooks', 'pre-commit'))).toBe(false)
    expect(existsSync(join(fakeGitDir, 'hooks', 'commit-msg'))).toBe(false)
    expect(existsSync(join(fakeGitDir, 'hooks', 'pre-push'))).toBe(false)
  })

  it('runs staged oxlint --fix + re-stage, blocks lint/whitespace/vendor violations, and honors skip flag in real git sandbox', () => {
    const fakeRepo = makeTempDir('hooks-precommit-git-')
    execFileSync('git', ['init'], { cwd: fakeRepo, stdio: 'pipe' })
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: fakeRepo, stdio: 'pipe' })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: fakeRepo, stdio: 'pipe' })

    // Link root config & node_modules so the real .oxlintrc.staged.json runs inside the temp git repo
    symlinkSync(join(REPO_ROOT, 'node_modules'), join(fakeRepo, 'node_modules'))
    symlinkSync(join(REPO_ROOT, '.oxlintrc.json'), join(fakeRepo, '.oxlintrc.json'))
    symlinkSync(join(REPO_ROOT, '.oxlintrc.staged.json'), join(fakeRepo, '.oxlintrc.staged.json'))
    mkdirSync(join(fakeRepo, 'packages', 'dsh-smart-assistant', 'src', 'core'), { recursive: true })
    writeFileSync(join(fakeRepo, 'README.md'), 'init\n')
    execFileSync('git', ['add', 'README.md'], { cwd: fakeRepo, stdio: 'pipe' })
    execFileSync('git', ['commit', '-m', 'init'], { cwd: fakeRepo, stdio: 'pipe' })

    const { path: hookPath } = installPreCommitHook({ root: fakeRepo })

    // 1. Staged TS with fixable stylistic issues gets auto-fixed & re-staged
    const targetRel = 'packages/dsh-smart-assistant/src/core/sample.ts'
    const targetAbs = join(fakeRepo, targetRel)
    writeFileSync(targetAbs, 'export const greeting = "hello";\n')
    execFileSync('git', ['add', targetRel], { cwd: fakeRepo, stdio: 'pipe' })
    execFileSync('sh', [hookPath], { cwd: fakeRepo, encoding: 'utf8', stdio: 'pipe' })
    const stagedContent = execFileSync('git', ['show', `:${targetRel}`], { cwd: fakeRepo, encoding: 'utf8' })
    expect(stagedContent).toBe("export const greeting = 'hello'\n")

    // 2. Unfixable semantic lint error blocks commit unless bypassed
    writeFileSync(targetAbs, "export const bad: any = 'oops'\n")
    execFileSync('git', ['add', targetRel], { cwd: fakeRepo, stdio: 'pipe' })
    expect(() => execFileSync('sh', [hookPath], { cwd: fakeRepo, encoding: 'utf8', stdio: 'pipe' })).toThrow()

    const skipOut = execFileSync('sh', [hookPath], {
      cwd: fakeRepo,
      env: { ...process.env, CABINET_SKIP_PRE_COMMIT_HOOK: '1' },
      encoding: 'utf8',
    })
    expect(skipOut).toContain('CABINET_SKIP_PRE_COMMIT_HOOK=1')

    // 3. Trailing whitespace fails git diff --cached --check (even in .md)
    writeFileSync(join(fakeRepo, 'README.md'), 'trailing   \n')
    execFileSync('git', ['add', 'README.md'], { cwd: fakeRepo, stdio: 'pipe' })
    expect(() => execFileSync('sh', [hookPath], { cwd: fakeRepo, encoding: 'utf8', stdio: 'pipe' })).toThrow()
  }, 90_000)

  it('blocks pre-commit when vendor/dsh is dirty or checked out onto a branch', () => {
    const fakeRepo = makeTempDir('hooks-precommit-vendor-')
    const fakeBin = makeTempDir('hooks-precommit-bin-')
    mkdirSync(join(fakeRepo, '.git', 'hooks'), { recursive: true })
    mkdirSync(join(fakeRepo, 'vendor', 'dsh', '.git'), { recursive: true })
    const { path: hookPath } = installPreCommitHook({ root: fakeRepo })

    const gitStub = `#!/usr/bin/env sh
if [ "$1" = "rev-parse" ] && [ "$2" = "--show-toplevel" ]; then
  echo "$FAKE_REPO_ROOT"
  exit 0
fi
if [ "$1" = "-C" ] && [ "$2" = "vendor/dsh" ] && [ "$3" = "status" ]; then
  [ "\${VENDOR_DIRTY:-0}" = "1" ] && echo " M dirty.ts"
  exit 0
fi
if [ "$1" = "-C" ] && [ "$2" = "vendor/dsh" ] && [ "$3" = "symbolic-ref" ]; then
  if [ "\${VENDOR_BRANCH:-0}" = "1" ]; then
    echo "feature-hack"
    exit 0
  fi
  exit 1
fi
exit 0
`
    writeFileSync(join(fakeBin, 'git'), gitStub, { mode: 0o755 })
    chmodSync(join(fakeBin, 'git'), 0o755)
    const env = { ...process.env, PATH: `${fakeBin}:${process.env.PATH ?? ''}`, FAKE_REPO_ROOT: fakeRepo }

    expect(() => execFileSync('sh', [hookPath], { env: { ...env, VENDOR_DIRTY: '1' }, stdio: 'pipe' })).toThrow()
    expect(() => execFileSync('sh', [hookPath], { env: { ...env, VENDOR_BRANCH: '1' }, stdio: 'pipe' })).toThrow()
  })
})

describe('commit-msg hook lifecycle & rendered hook', () => {
  it('installs, inspects, refuses foreign overwrite without --force, and uninstalls commit-msg', () => {
    const fakeRoot = makeTempDir('hooks-commit-msg-')
    mkdirSync(join(fakeRoot, '.git', 'hooks'), { recursive: true })

    expect(checkCommitMsgHook({ root: fakeRoot }).status).toBe('absent')
    expect(installCommitMsgHook({ root: fakeRoot })).toMatchObject({ status: 'installed', overwritten: false })
    expect(checkCommitMsgHook({ root: fakeRoot })).toMatchObject({ status: 'installed', executable: true })
    expect(uninstallCommitMsgHook({ root: fakeRoot }).status).toBe('removed')
    expect(checkCommitMsgHook({ root: fakeRoot }).status).toBe('absent')

    const hookPath = join(fakeRoot, '.git', 'hooks', 'commit-msg')
    writeFileSync(hookPath, '#!/usr/bin/env sh\necho custom commit-msg\n', { mode: 0o755 })
    expect(checkCommitMsgHook({ root: fakeRoot }).status).toBe('unmanaged')
    expect(installCommitMsgHook({ root: fakeRoot }).status).toBe('refused-unmanaged')
    expect(uninstallCommitMsgHook({ root: fakeRoot }).status).toBe('refused-unmanaged')
    expect(installCommitMsgHook({ root: fakeRoot, force: true }).status).toBe('installed')
  })

  it('sources the dev env and invokes commit-evidence-msg with the pending message file', () => {
    const fakeRoot = makeTempDir('hooks-commit-msg-env-')
    mkdirSync(join(fakeRoot, '.git', 'hooks'), { recursive: true })
    symlinkSync(join(REPO_ROOT, 'tools'), join(fakeRoot, 'tools'))

    const { path } = installCommitMsgHook({ root: fakeRoot })
    const text = readFileSync(path, 'utf8')
    expect(text.startsWith('#!/usr/bin/env bash')).toBe(true)
    expect(text).toContain('. tools/dev/env.sh')
    expect(text).toContain('commit-evidence-msg.ts "$1"')
  })
})
