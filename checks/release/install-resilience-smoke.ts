#!/usr/bin/env node
/**
 * Install-failure smoke: a corrupt tarball must leave an empty profile, and the same profile
 * must accept a valid tarball on retry. This is the package-manager failure boundary that a
 * clean-home happy-path smoke cannot see.
 *
 * Usage: pnpm install-resilience-smoke [--dsh <path>] [--tarball <tgz>] [--keep]
 */
import { copyFileSync, existsSync, truncateSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  createIsolatedSmokeSandbox,
  createSmokeReporter,
  parseSmokeCliArgs,
  readJsonFile,
  runAsync,
  runSpawn,
  type PackageManifestJson,
} from './smoke-helpers.ts'

async function main(): Promise<void> {
  const { repoRoot, version, dshArgument, tarballArgument, keep } = parseSmokeCliArgs(import.meta.url)
  const dsh = dshArgument === undefined ? 'dsh' : resolve(dshArgument)
  const goodTarball = resolve(tarballArgument ?? join(repoRoot, '_dist', `dsh-smart-assistant-${version}.tgz`))

  if (dshArgument !== undefined && !existsSync(dsh)) {
    console.error(`install-resilience-smoke: DSH CLI not found: ${dsh}`)
    process.exit(2)
  }
  if (!existsSync(goodTarball)) {
    console.error(`install-resilience-smoke: tarball not found: ${goodTarball}`)
    process.exit(2)
  }

  const sandbox = createIsolatedSmokeSandbox('release/install-resilience-smoke', 'run-')
  const { root, dshHome, workspace, env } = sandbox
  const profileDir = join(dshHome, 'profiles', 'web')
  const badTarball = join(root, 'corrupt.tgz')
  const reporter = createSmokeReporter('install-resilience-smoke')

  try {
    reporter.step('creating the shipped web profile')
    const profile = runSpawn(dsh, ['--profile', 'web', '--dump-config'], { env, cwd: workspace })
    if (profile.status !== 0) reporter.fail(`profile creation failed: ${(profile.stderr || profile.stdout).trim().slice(-400)}`)
    else reporter.ok('profile ready')

    reporter.step('installing a truncated tarball')
    copyFileSync(goodTarball, badTarball)
    truncateSync(badTarball, 4096)
    const bad = runSpawn(dsh, ['plugin', '--profile', 'web', 'add', badTarball], { env, cwd: workspace })
    if (bad.status === 0) reporter.fail('truncated tarball was accepted')
    else reporter.ok('truncated tarball rejected')
    const manifest = readJsonFile(join(profileDir, 'package.json')) as PackageManifestJson
    if (manifest.dependencies?.['dsh-smart-assistant'] !== undefined) reporter.fail('failed install left a profile dependency')
    else reporter.ok('failed install left no profile dependency')
    if (existsSync(join(profileDir, 'node_modules', 'dsh-smart-assistant'))) reporter.fail('failed install left package files')
    else reporter.ok('failed install left no package files')

    reporter.step('retrying with the valid tarball')
    const good = runSpawn(dsh, ['plugin', '--profile', 'web', 'add', goodTarball], { env, cwd: workspace })
    if (good.status !== 0) reporter.fail(`retry failed: ${(good.stderr || good.stdout).trim().slice(-600)}`)
    else reporter.ok('retry installed')
    const installed = readJsonFile(join(profileDir, 'node_modules', 'dsh-smart-assistant', 'package.json')) as PackageManifestJson
    if (installed.version !== version) reporter.fail(`retry installed ${String(installed.version)}, expected ${version}`)
    else reporter.ok(`retry installed ${version}`)
    if (existsSync(join(dshHome, 'assistant'))) reporter.fail('install created a working folder')
    else reporter.ok('install wrote no working folder')

    reporter.step('two concurrent adds are serialized by the profile lock')
    const concurrentProfile = 'concurrent'
    const [firstAdd, secondAdd] = await Promise.all([
      runAsync(dsh, ['plugin', '--profile', concurrentProfile, 'add', goodTarball], { env, cwd: workspace }),
      runAsync(dsh, ['plugin', '--profile', concurrentProfile, 'add', goodTarball], { env, cwd: workspace }),
    ])
    if (firstAdd.status !== 0 || secondAdd.status !== 0) {
      reporter.fail(`concurrent adds did not both succeed: ${String(firstAdd.status)} / ${String(secondAdd.status)}; ${(firstAdd.stderr + secondAdd.stderr).trim().slice(-500)}`)
    } else {
      const concurrentManifest = readJsonFile(join(dshHome, 'profiles', concurrentProfile, 'package.json')) as PackageManifestJson
      const dependencyCount = Object.keys(concurrentManifest.dependencies ?? {}).filter(name => name === 'dsh-smart-assistant').length
      const bundleCount = (concurrentManifest.dsh?.profile?.bundles ?? []).filter(name => name === 'dsh-smart-assistant').length
      if (dependencyCount !== 1 || bundleCount !== 1) {
        reporter.fail(`concurrent adds left ${String(dependencyCount)} dependency and ${String(bundleCount)} bundle row(s)`)
      } else {
        const dump = runSpawn(dsh, ['--profile', concurrentProfile, '--dump-config'], { env, cwd: workspace })
        if (dump.status !== 0 || !dump.stdout.includes('preset-cabinet-general')) {
          reporter.fail(`concurrent-add composition is broken: ${(dump.stderr || dump.stdout).trim().slice(-400)}`)
        } else {
          reporter.ok('both adds completed; one dependency, one bundle row, composition intact')
        }
      }
    }
  } catch (error) {
    reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    reporter.finalize(root, keep)
  }
}

await main()
