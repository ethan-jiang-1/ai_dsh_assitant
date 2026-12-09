#!/usr/bin/env node
/**
 * Clean-room proof for the standalone directory mode:
 * pack → extract without .git → `bootstrap.mjs` with a wrapper `dsh` → preflight → stop.
 *
 * The wrapper exists only because this checkout's `dsh` is the pinned source CLI; a real user has
 * `dsh` on PATH. The test never starts the repo's normal dev stack, and keeps the bootstrap's home
 * under `runtime/tmp/` so the daily `~/.dsh` is not involved.
 *
 * Usage: pnpm exec tsx checks/release/standalone-smoke.ts [--keep]
 * Exit 0 = instance started, preflight green, data under the chosen home, stop left no process.
 */
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  createSmokeReporter,
  parseSmokeCliArgs,
  readJsonFile,
  runSpawn,
} from './smoke-helpers.ts'

async function main(): Promise<void> {
  const { repoRoot, packageDir, packageName, version, keep } = parseSmokeCliArgs(import.meta.url)
  const root = mkTmpDir('release/standalone-smoke', 'run-')
  const reporter = createSmokeReporter('standalone-smoke')

  const installer = join(root, 'release', 'bootstrap.mjs')
  let stagedPackage = ''

  const bootstrap = (args: readonly string[]) =>
    runSpawn(process.execPath, [installer, '--package', stagedPackage, ...args], { cwd: root, timeout: 300_000 })

  const home = join(root, 'data')
  const profile = 'assistant-standalone'
  const wrapperDir = join(root, 'bin')
  const wrapper = join(wrapperDir, 'dsh')

  try {
    reporter.step(`packing into ${root}`)
    const packed = runSpawn('pnpm', ['--dir', packageDir, 'pack', '--pack-destination', root])
    const tarball = join(root, `${packageName}-${version}.tgz`)
    if (packed.status !== 0 || !existsSync(tarball)) reporter.fail(`pack failed: ${packed.stderr.trim().slice(0, 300)}`)
    else reporter.ok(`packed ${tarball}`)

    const extracted = join(root, 'pkg')
    mkdirSync(extracted, { recursive: true })
    const untar = runSpawn('tar', ['-xzf', tarball, '-C', extracted])
    const pkg = join(extracted, 'package')
    mkdirSync(dirname(installer), { recursive: true })
    copyFileSync(join(packageDir, 'bootstrap.mjs'), installer)
    stagedPackage = pkg
    if (untar.status !== 0) reporter.fail(`extraction failed: ${untar.stderr.trim().slice(0, 300)}`)
    else if (existsSync(join(pkg, 'bootstrap.mjs'))) reporter.fail('extracted package carries bootstrap.mjs — the installer is a separate release asset')
    else if (existsSync(join(pkg, '.git'))) reporter.fail('extracted package unexpectedly carries .git')
    else if (!existsSync(installer)) reporter.fail('the staged installer is missing beside the package')
    else reporter.ok('extracted package has no .git and no installer; the installer sits beside it')

    mkdirSync(wrapperDir, { recursive: true })
    const tsx = fileURLToPath(import.meta.resolve('tsx/esm'))
    const cli = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'src', 'bin.ts')
    writeFileSync(wrapper, `#!/bin/sh\nexport TSX_TSCONFIG_PATH="${join(repoRoot, 'tsconfig.tsx.json')}"\nexec "${process.execPath}" --import "${tsx}" "${cli}" "$@"\n`, 'utf8')
    chmodSync(wrapper, 0o755)

    reporter.step('refusing a data home inside the package')
    const inside = bootstrap(['--home', join(pkg, 'data'), '--no-start', '--dsh', wrapper])
    if (inside.status === 0) reporter.fail('bootstrap accepted a data home inside the package')
    else reporter.ok('inside-package home refused')

    reporter.step('refusing a symlinked data home inside the package')
    const linkedHome = join(root, 'package-link')
    try {
      symlinkSync(pkg, linkedHome, 'dir')
      const linked = bootstrap(['--home', linkedHome, '--no-start', '--dsh', wrapper])
      if (linked.status === 0) reporter.fail('bootstrap accepted a symlinked home that resolves inside the package')
      else reporter.ok('symlinked inside-package home refused')
    } catch (error) {
      console.log(`  skip cannot create a directory symlink: ${error instanceof Error ? error.message : String(error)}`)
    }

    reporter.step('bootstrapping the extracted directory with an isolated home')
    const started = bootstrap(['--home', home, '--dsh', wrapper])
    if (started.status !== 0) {
      reporter.fail(`bootstrap failed (exit ${String(started.status)}):\n${(started.stderr || started.stdout).trim().split('\n').slice(-12).join('\n')}`)
    } else {
      reporter.ok('bootstrap exited after handing over a URL')
    }

    let state: { readonly url?: string; readonly pid?: number } | undefined
    try {
      state = readJsonFile(join(home, 'bootstrap.json')) as { readonly url?: string; readonly pid?: number }
    } catch {
      reporter.fail(`no bootstrap.json under ${home}`)
    }

    if (state !== undefined) {
      if (typeof state.url !== 'string' || !state.url.startsWith('http://127.0.0.1:')) reporter.fail('bootstrap.json has no loopback URL')
      else reporter.ok(`URL ${state.url}`)
      const stateMode = statSync(join(home, 'bootstrap.json')).mode & 0o777
      if (stateMode !== 0o600) reporter.fail(`bootstrap.json mode is ${stateMode.toString(8)}, expected 600`)
      else reporter.ok('bootstrap.json is owner-only')
      const bootstrapLog = readFileSync(join(home, 'logs', 'bootstrap.log'), 'utf8')
      if (/\?token=[A-Za-z0-9_-]+/.test(bootstrapLog)) reporter.fail('bootstrap.log leaks the launch token')
      else reporter.ok('bootstrap.log carries no launch token')
      if (!existsSync(join(home, 'profiles', profile, 'package.json'))) reporter.fail('profile manifest is missing')
      else reporter.ok(`profile ${profile} is in ${home}`)
      if (!existsSync(join(home, 'profiles', profile, 'node_modules', 'dsh-smart-assistant', 'package.json'))) reporter.fail('the package is not installed in the profile')
      else reporter.ok('package installed into the isolated profile')
      const installedPackage = join(home, 'profiles', profile, 'node_modules', 'dsh-smart-assistant')
      if (lstatSync(installedPackage).isSymbolicLink()) reporter.fail('bootstrap installed a symlink; a real machine outside the repo would lose its yaml dependency')
      else if (!existsSync(join(home, 'profiles', profile, 'node_modules', 'yaml'))) reporter.fail('the profile has no yaml dependency')
      else reporter.ok('bootstrap installs a tarball copy with its yaml dependency')
      const profileManifest = readJsonFile(join(home, 'profiles', profile, 'package.json')) as {
        readonly dependencies?: Record<string, string>
      }
      const recorded = profileManifest.dependencies?.['dsh-smart-assistant']
      if (typeof recorded !== 'string' || !recorded.startsWith('file:')) reporter.fail('profile does not record the installed tarball')
      else if (!existsSync(recorded.slice(5))) reporter.fail('profile dependency points at a removed tarball')
      else reporter.ok('profile dependency points at the retained tarball')
      if (!existsSync(join(home, 'workspace')) || !existsSync(join(home, 'agents-home'))) reporter.fail('workspace/agents-home missing')
      else reporter.ok('workspace and agents-home live under the chosen home')

      if (typeof state.url === 'string') {
        reporter.step('preflight against the standalone instance')
        const preflight = runSpawn(process.execPath, [join(repoRoot, 'probes', 'cdp', 'webui-preflight.ts'), state.url], { timeout: 120_000 })
        if (preflight.status !== 0) reporter.fail(`preflight failed: ${(preflight.stderr || preflight.stdout).trim().split('\n').slice(-10).join(' | ')}`)
        else reporter.ok('preflight green')
      }

      reporter.step('stopping the standalone instance')
      const stopped = bootstrap(['--stop', '--home', home])
      if (stopped.status !== 0) reporter.fail(`stop failed: ${stopped.stderr.trim()}`)
      else reporter.ok('stop command returned')
      await new Promise(done => setTimeout(done, 800))
      let alive = false
      try { process.kill(Number(state.pid), 0); alive = true } catch { /* expected */ }
      if (alive) reporter.fail(`process ${String(state.pid)} is still alive after stop`)
      else reporter.ok('the service process is gone')
      if (existsSync(join(home, 'bootstrap.pid'))) reporter.fail('bootstrap.pid still exists after stop')
      else reporter.ok('bootstrap.pid removed')

      reporter.step('restarting the same home (URL must not be stale)')
      const restarted = bootstrap(['--home', home, '--dsh', wrapper])
      if (restarted.status !== 0) {
        reporter.fail(`restart failed: ${(restarted.stderr || restarted.stdout).trim().split('\n').slice(-10).join('\n')}`)
      } else {
        const second = readJsonFile(join(home, 'bootstrap.json')) as { readonly url?: string; readonly pid?: number }
        if (typeof second.url !== 'string' || second.url === state.url) reporter.fail('restart reused the previous URL')
        else reporter.ok(`restart URL ${second.url}`)
        if (typeof second.url === 'string') {
          const secondPreflight = runSpawn(process.execPath, [join(repoRoot, 'probes', 'cdp', 'webui-preflight.ts'), second.url], { timeout: 120_000 })
          if (secondPreflight.status !== 0) reporter.fail(`restart preflight failed: ${(secondPreflight.stderr || secondPreflight.stdout).trim().split('\n').slice(-10).join(' | ')}`)
          else reporter.ok('restart preflight green')
        }
        const secondStop = bootstrap(['--stop', '--home', home])
        if (secondStop.status !== 0) reporter.fail(`restart stop failed: ${secondStop.stderr.trim()}`)
        else reporter.ok('restart stop returned')
        await new Promise(done => setTimeout(done, 800))
        let secondAlive = false
        try { process.kill(Number(second.pid), 0); secondAlive = true } catch { /* expected */ }
        if (secondAlive) reporter.fail(`restart process ${String(second.pid)} is still alive after stop`)
        else reporter.ok('restart service process is gone')
      }

      const verifyRepairedHome = (targetHome: string, label: string): void => {
        const repairedManifest = readJsonFile(join(targetHome, 'profiles', profile, 'package.json')) as {
          readonly dependencies?: Record<string, string>
        }
        const dep = repairedManifest.dependencies?.['dsh-smart-assistant']
        if (typeof dep !== 'string' || !dep.startsWith('file:')) reporter.fail(`${label} did not record the repacked tarball`)
        else if (!existsSync(dep.slice(5))) reporter.fail(`${label} points at a missing profile tarball`)
        else reporter.ok(`${label} recreated the profile and kept user data`)
      }

      reporter.step('moving the home and repairing the profile')
      const movedHome = join(root, 'data-moved')
      renameSync(home, movedHome)
      const repaired = bootstrap(['--home', movedHome, '--dsh', wrapper, '--no-start'])
      if (repaired.status !== 0) {
        reporter.fail(`moved-home bootstrap failed: ${(repaired.stderr || repaired.stdout).trim().split('\n').slice(-8).join(' | ')}`)
      } else {
        verifyRepairedHome(movedHome, 'moved home')
      }

      reporter.step('recovering a corrupt profile manifest')
      writeFileSync(join(movedHome, 'profiles', profile, 'package.json'), '{broken\n', 'utf8')
      const recovered = bootstrap(['--home', movedHome, '--dsh', wrapper, '--no-start'])
      if (recovered.status !== 0) {
        reporter.fail(`corrupt-profile bootstrap failed: ${(recovered.stderr || recovered.stdout).trim().split('\n').slice(-8).join(' | ')}`)
      } else {
        verifyRepairedHome(movedHome, 'corrupt-profile repair')
      }
    }
  } catch (error) {
    reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    reporter.finalize(root, keep)
  }
}

await main()
