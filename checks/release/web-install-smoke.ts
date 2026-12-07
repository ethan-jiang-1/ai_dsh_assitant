#!/usr/bin/env node
/**
 * Standard Web install smoke: fresh `HOME` + `DSH_HOME`, shipped `web` profile, real tarball,
 * then preflight + the agent-preset UI probe. This is the path a normal user follows; it is
 * deliberately separate from `standalone-smoke`, which exercises the bootstrap profile.
 *
 * Usage: pnpm web-install-smoke [--dsh <path>] [--tarball <tgz>] [--upgrade-tarball <tgz>] [--keep]
 * With --upgrade-tarball, after the first UI probe it installs the newer tarball while the
 * instance is running, restarts, and repeats preflight + preset UI. That is the standard-web
 * upgrade path, distinct from the headless upgrade-smoke.
 * Requires a prepared DSH CLI and Chrome (CHROME_PATH or the macOS default). No key is used.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  createIsolatedSmokeSandbox,
  createSmokeReporter,
  parseSmokeCliArgs,
  readJsonFile,
  runSpawn,
  stopDetachedServer,
  waitForTokenUrl,
} from './smoke-helpers.ts'

async function main(): Promise<void> {
  const { repoRoot, version, dshArgument, tarballArgument, keep, option } = parseSmokeCliArgs(import.meta.url)
  const dsh = dshArgument === undefined ? 'dsh' : resolve(dshArgument)
  const tarball = resolve(tarballArgument ?? join(repoRoot, '_dist', `dsh-smart-assistant-${version}.tgz`))
  const upgradeArgument = option('--upgrade-tarball')
  const upgradeTarball = upgradeArgument === undefined ? undefined : resolve(upgradeArgument)
  const chrome = process.env.CHROME_PATH
    ?? (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined)

  if (dshArgument !== undefined && !existsSync(dsh)) {
    console.error(`web-install-smoke: DSH CLI not found: ${dsh}`)
    process.exit(2)
  }
  if (!existsSync(tarball)) {
    console.error(`web-install-smoke: tarball not found: ${tarball}`)
    process.exit(2)
  }
  if (upgradeTarball !== undefined && !existsSync(upgradeTarball)) {
    console.error(`web-install-smoke: upgrade tarball not found: ${upgradeTarball}`)
    process.exit(2)
  }
  if (chrome === undefined || !existsSync(chrome)) {
    console.log('web-install-smoke: BLOCKED — no Chrome executable; set CHROME_PATH to run the UI path')
    process.exit(2)
  }

  const sandbox = createIsolatedSmokeSandbox('release/web-install-smoke', 'run-')
  const { root, dshHome, workspace, env } = sandbox
  const packagePath = join(dshHome, 'profiles', 'web', 'node_modules', 'dsh-smart-assistant')
  const reporter = createSmokeReporter('web-install-smoke')
  let server: ChildProcess | undefined

  const bootAndPreflight = async (logName: string): Promise<string | undefined> => {
    const logPath = join(root, logName)
    const fd = openSync(logPath, 'a')
    server = spawn(dsh, ['--profile', 'web', '--port', '0', '--no-open'], {
      cwd: workspace,
      env,
      detached: true,
      stdio: ['ignore', fd, fd],
    })
    closeSync(fd)
    server.unref()
    const bootedUrl = await waitForTokenUrl(logPath, 90_000, 500)
    if (bootedUrl === undefined) {
      reporter.fail(`no URL within 90s (${logName}); log tail:\n${readFileSync(logPath, 'utf8').split('\n').slice(-10).join('\n')}`)
      return undefined
    }
    reporter.ok(bootedUrl)
    const preflight = runSpawn(process.execPath, [join(repoRoot, 'probes', 'cdp', 'webui-preflight.ts'), bootedUrl], { timeout: 120_000 })
    if (preflight.status !== 0) reporter.fail(`preflight failed: ${(preflight.stderr || preflight.stdout).trim().split('\n').slice(-8).join(' | ')}`)
    else reporter.ok('preflight green')
    return bootedUrl
  }

  try {
    reporter.step('checking the DSH CLI')
    const versionRun = runSpawn(dsh, ['--version'], { env, cwd: workspace })
    if (versionRun.status !== 0) reporter.fail(`dsh --version failed: ${versionRun.stderr.trim()}`)
    else reporter.ok(versionRun.stdout.trim())

    reporter.step('creating the shipped web profile')
    const profile = runSpawn(dsh, ['--profile', 'web', '--dump-config'], { env, cwd: workspace })
    if (profile.status !== 0) {
      reporter.fail(`profile creation failed: ${(profile.stderr || profile.stdout).trim().slice(-400)}`)
      throw new Error('profile creation failed')
    } else reporter.ok('web profile ready')

    reporter.step('installing the tarball')
    const installed = runSpawn(dsh, ['plugin', '--profile', 'web', 'add', tarball], { env, cwd: workspace })
    if (installed.status !== 0) {
      reporter.fail(`install failed: ${(installed.stderr || installed.stdout).trim().slice(-600)}`)
      throw new Error('install failed')
    } else reporter.ok('installed')
    if (existsSync(join(dshHome, 'cabinet'))) reporter.fail('install created a cabinet data directory before boot')
    else reporter.ok('install wrote no cabinet data directory')

    reporter.step('starting the standard Web instance + preflight')
    const url = await bootAndPreflight('web.log')
    if (url !== undefined) {
      if (existsSync(join(packagePath, 'cabinet'))) reporter.fail('cabinet data was written into the package')
      else reporter.ok('package directory carries no user data')

      if (upgradeTarball !== undefined) {
        reporter.step('upgrading while the Web instance is running')
        const upgraded = runSpawn(dsh, ['plugin', '--profile', 'web', 'add', upgradeTarball], { env, cwd: workspace })
        if (upgraded.status !== 0) reporter.fail(`upgrade failed: ${(upgraded.stderr || upgraded.stdout).trim().slice(-600)}`)
        else reporter.ok('upgrade command succeeded')
        const installedVersion = (readJsonFile(join(packagePath, 'package.json')) as { readonly version?: string }).version
        if (installedVersion !== version) reporter.fail(`upgraded version is ${String(installedVersion)}, expected ${version}`)
        else reporter.ok(`upgraded to ${version}`)

        await stopDetachedServer(server, 800)
        server = undefined
        reporter.step('restarting after upgrade + preflight')
        await bootAndPreflight('web-upgrade.log')
      }
    }
  } catch (error) {
    reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await stopDetachedServer(server, 800)
    reporter.finalize(root, keep)
  }
}

await main()
