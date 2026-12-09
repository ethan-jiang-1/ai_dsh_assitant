#!/usr/bin/env node
/**
 * Usage: pnpm exec tsx checks/release/upgrade-smoke.ts [--keep] [--old <previous-release tarball>]
 *
 * Without --old the predecessor is synthetic (current bytes, version rewritten); with --old a
 * real previous-release tarball is used, and its version is read from the tarball.
 *
 * Upgrade/uninstall smoke: prove that installing a newer tarball over an older one, and removing
 * the plugin, leave the two plugin-owned data directories alone.
 *
 * Exit 0 = old installed, new installed, data survived, remove left data and no plugin row.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  createSmokeReporter,
  parseSmokeCliArgs,
  readJsonFile,
  runSpawn,
} from './smoke-helpers.ts'

const { repoRoot, packageDir, packageName, version, argv, keep, option } = parseSmokeCliArgs(import.meta.url)
const hasOldFlag = argv.includes('--old')
const suppliedOld = option('--old')
if (hasOldFlag && (suppliedOld === undefined || !existsSync(suppliedOld))) {
  console.error('upgrade-smoke: --old needs an existing tarball path')
  process.exit(2)
}

const root = mkTmpDir('release/upgrade-smoke', 'run-')
const home = join(root, 'home')
const profile = 'upgrade-smoke'
const env: NodeJS.ProcessEnv = { ...process.env, DSH_HOME: home, TSX_TSCONFIG_PATH: join(repoRoot, 'tsconfig.tsx.json') }
const cli = ['--import', 'tsx/esm', join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'src', 'bin.ts')]
const dsh = (args: readonly string[]) => runSpawn(process.execPath, [...cli, ...args], { cwd: repoRoot, env })
const reporter = createSmokeReporter('upgrade-smoke')

try {
  reporter.step('packing the current tarball and a synthetic predecessor')
  const packed = runSpawn('pnpm', ['--dir', packageDir, 'pack', '--pack-destination', root])
  const newTarball = join(root, `${packageName}-${version}.tgz`)
  if (packed.status !== 0 || !existsSync(newTarball)) reporter.fail(`pack failed: ${packed.stderr.trim().slice(0, 300)}`)
  let oldTarball = suppliedOld
  let oldVersion = '0.1.0'
  if (oldTarball !== undefined) {
    const probe = runSpawn('tar', ['-xOzf', oldTarball, 'package/package.json'])
    try {
      const probedManifest = JSON.parse(probe.stdout) as { readonly version?: string }
      oldVersion = probedManifest.version ?? oldVersion
    } catch {
      reporter.fail('cannot read the supplied predecessor manifest')
    }
    if (probe.status !== 0) reporter.fail('cannot read the supplied predecessor manifest')
    else reporter.ok(`real predecessor ${oldVersion} ready`)
  } else {
    const oldRoot = join(root, 'old')
    mkdirSync(oldRoot, { recursive: true })
    const unpack = runSpawn('tar', ['-xzf', newTarball, '-C', oldRoot])
    if (unpack.status !== 0) reporter.fail('cannot unpack the current tarball')
    const oldManifestPath = join(oldRoot, 'package', 'package.json')
    const oldManifest = readJsonFile(oldManifestPath) as Record<string, unknown>
    oldManifest.version = oldVersion
    writeFileSync(oldManifestPath, `${JSON.stringify(oldManifest, null, 2)}\n`, 'utf8')
    oldTarball = join(root, `${packageName}-${oldVersion}-synthetic.tgz`)
    const repack = runSpawn('tar', ['-czf', oldTarball, '-C', oldRoot, 'package'])
    if (repack.status !== 0) reporter.fail('cannot repack the synthetic predecessor')
    else reporter.ok(`synthetic ${oldVersion} predecessor ready`)
  }

  reporter.step('installing the predecessor into a clean profile')
  dsh(['--profile', profile, '--from-default-profile', 'web', '--dump-config'])
  dsh(['plugin', '--profile', profile, 'add', oldTarball])
  const installedOld = readJsonFile(
    join(home, 'profiles', profile, 'node_modules', packageName, 'package.json'),
  ) as { readonly version?: string }
  if (installedOld.version !== oldVersion) reporter.fail(`expected ${oldVersion} installed, got ${String(installedOld.version)}`)
  else reporter.ok('predecessor installed')

  reporter.step('writing user data in cabinet home directory')
  mkdirSync(join(home, 'cabinet', 'shared'), { recursive: true })
  writeFileSync(join(home, 'cabinet', 'shared', 'MEMORY.md'), '# probe before upgrade\n', 'utf8')
  reporter.ok('probe data written')

  if (suppliedOld === undefined) {
    reporter.step('deleting the predecessor tarball before the upgrade')
    rmSync(oldTarball, { force: true })
    if (existsSync(oldTarball)) reporter.fail('could not delete the predecessor tarball')
    else reporter.ok('predecessor tarball deleted')
  } else {
    reporter.ok('supplied predecessor kept in place (real-fixture mode)')
  }

  reporter.step(`upgrading to ${version}`)
  dsh(['plugin', '--profile', profile, 'add', newTarball])
  const installedNew = readJsonFile(
    join(home, 'profiles', profile, 'node_modules', packageName, 'package.json'),
  ) as { readonly version?: string }
  if (installedNew.version !== version) reporter.fail(`expected ${version} installed, got ${String(installedNew.version)}`)
  else reporter.ok(`upgraded to ${version}`)
  if (readFileSync(join(home, 'cabinet', 'shared', 'MEMORY.md'), 'utf8') !== '# probe before upgrade\n') reporter.fail('cabinet data changed across upgrade')
  else reporter.ok('cabinet data survived the upgrade')
  const afterUpgrade = dsh(['--profile', profile, '--dump-config'])
  if (!afterUpgrade.stdout.includes('preset-cabinet-general')) reporter.fail('dump after upgrade does not show preset-cabinet-general')
  else reporter.ok('composition still carries preset-cabinet-general')

  reporter.step('removing the plugin')
  dsh(['plugin', '--profile', profile, 'remove', packageName])
  const afterRemove = dsh(['--profile', profile, '--dump-config'])
  if (afterRemove.stdout.includes(packageName)) reporter.fail('dump still mentions the package after remove')
  else if (/default:\s*cabinet-general/.test(afterRemove.stdout)) reporter.fail('remove left cabinet-general as profile default without preset definition')
  else if (readFileSync(join(home, 'cabinet', 'shared', 'MEMORY.md'), 'utf8') !== '# probe before upgrade\n') reporter.fail('remove deleted cabinet data')
  else reporter.ok('remove left cabinet data intact')

  reporter.step('re-adding the plugin (re-enable)')
  dsh(['plugin', '--profile', profile, 'add', newTarball])
  const afterReadd = dsh(['--profile', profile, '--dump-config'])
  if (!afterReadd.stdout.includes('preset-cabinet-general')) reporter.fail('dump after re-add does not show preset-cabinet-general')
  else if (readFileSync(join(home, 'cabinet', 'shared', 'MEMORY.md'), 'utf8') !== '# probe before upgrade\n') reporter.fail('re-add changed cabinet data')
  else reporter.ok('re-add restored presets and left cabinet data intact')

  reporter.step('recording a Settings default-preset pick (V1 assistant + V2 cabinet), then removing and cleaning up')
  const profilePatch = join(home, 'profiles', profile, 'cordis.patch.yml')
  const beforePick = existsSync(profilePatch) ? readFileSync(profilePatch, 'utf8') : ''
  const seeded = beforePick.replace(/^\[\]\s*$/m, '').trimEnd()
  const pickedRow = '- id: agent-preset-registry\n  config:\n    default: cabinet-general\n    selectedDefault: cabinet-general\n'
  writeFileSync(profilePatch, `${seeded === '' ? '' : `${seeded}\n`}${pickedRow}`, 'utf8')
  dsh(['plugin', '--profile', profile, 'remove', packageName])
  const afterPickedRemove = dsh(['--profile', profile, '--dump-config'])
  if (!/selectedDefault:\s*cabinet-general/.test(afterPickedRemove.stdout)) reporter.fail('the Settings pick vanished from the profile patch without the documented cleanup')
  else if (readFileSync(join(home, 'cabinet', 'shared', 'MEMORY.md'), 'utf8') !== '# probe before upgrade\n') reporter.fail('the second remove deleted cabinet data')
  else reporter.ok('the Settings pick survives removal as documented, and data is still intact')

  reporter.step('repairing the leftover selection with bootstrap --cleanup-legacy')
  const cleanup = runSpawn(process.execPath, [join(packageDir, 'bootstrap.mjs'), '--cleanup-legacy', '--home', home, '--profile', profile])
  if (cleanup.status !== 0) reporter.fail(`bootstrap --cleanup-legacy exited ${String(cleanup.status)}: ${cleanup.stderr.trim().slice(0, 300)}`)
  const afterCleanup = dsh(['--profile', profile, '--dump-config'])
  if (/selectedDefault:\s*(?:assistant|cabinet-)/.test(afterCleanup.stdout)) reporter.fail('the documented cleanup left the dangling preset selection behind')
  else reporter.ok('the documented cleanup cleared the dangling selection (vendor default applies again)')
} catch (error) {
  reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  reporter.finalize(root, keep)
}
