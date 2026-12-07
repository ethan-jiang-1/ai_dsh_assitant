#!/usr/bin/env node
/**
 * Run the real DSH compatibility matrix against one prepared CLI:
 *
 *   pnpm compat-matrix -- --dsh /path/to/dsh --version 0.2.2-rc.5 --expect install
 *   pnpm compat-matrix -- --dsh /path/to/dsh --version 0.2.0-rc.2 --expect reject
 *
 * The script packs the current plugin, creates a clean home/profile with the target DSH, then
 * either proves install + composition (`preset-cabinet-general`) or proves the target rejects the range
 * without changing the profile. It does not install DSH itself and does not call a model: that is
 * the difference between this matrix and the range test / release smoke.
 *
 * Reports go to runtime/tmp/release/compat-matrix/<version>.json; a failed run keeps its home for inspection.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { mkTmpDir, tmpDir } from '../../tools/dev/tmp.ts'
import {
  createSmokeReporter,
  parseSmokeCliArgs,
  runExec,
  runSpawn,
} from './smoke-helpers.ts'

const { repoRoot, packageDir, packageName, version, dshArgument, keep, option } = parseSmokeCliArgs(import.meta.url)
const expectedVersion = option('--version')
const expectMode = option('--expect')
if (dshArgument === undefined || expectedVersion === undefined || !['install', 'reject'].includes(expectMode ?? '')) {
  console.error('usage: pnpm compat-matrix -- --dsh <path> --version <dsh-version> --expect install|reject [--keep]')
  process.exit(2)
}
const dshPath = resolve(dshArgument)
if (!existsSync(dshPath)) {
  console.error(`compat-matrix: DSH CLI not found: ${dshPath}`)
  process.exit(2)
}

const root = tmpDir('release/compat-matrix')
const home = mkTmpDir('release/compat-matrix', 'home-')
const agentsHome = join(home, 'agents-home')
const env: NodeJS.ProcessEnv = { ...process.env, DSH_HOME: home, DSH_AGENTS_HOME: agentsHome }
const reporter = createSmokeReporter('compat-matrix')
const runDsh = (args: readonly string[]) => runSpawn(dshPath, args, { cwd: repoRoot, env, timeout: 180_000 })

try {
  reporter.step(`checking the target DSH (${expectedVersion})`)
  const versionRun = runDsh(['--version'])
  if (versionRun.status !== 0 || versionRun.stdout.trim() !== expectedVersion) {
    reporter.fail(`dsh --version returned ${JSON.stringify(versionRun.stdout.trim())}, expected ${expectedVersion}`)
  } else {
    reporter.ok(versionRun.stdout.trim())
  }

  reporter.step('packing the current plugin')
  runExec('pnpm', ['--dir', packageDir, 'pack', '--pack-destination', home])
  const tarball = join(home, `${packageName}-${version}.tgz`)
  if (!existsSync(tarball)) reporter.fail(`pack did not produce ${tarball}`)
  else reporter.ok(tarball.replace(`${repoRoot}/`, ''))

  reporter.step('creating a clean headless profile')
  const created = runDsh(['--profile', 'matrix', '--from-default-profile', 'headless', '--dump-config'])
  if (created.status !== 0) reporter.fail(`profile creation failed: ${(created.stderr || created.stdout).trim().slice(0, 400)}`)
  else reporter.ok('profile created')

  reporter.step(`installing with expected outcome: ${expectMode}`)
  const added = runDsh(['plugin', '--profile', 'matrix', 'add', tarball])
  const text = `${added.stdout}\n${added.stderr}`
  if (expectMode === 'reject') {
    if (added.status === 0) reporter.fail('target accepted the plugin but rejection was expected')
    else if (!/incompatible|engines\.dsh|peerDependencies/i.test(text)) reporter.fail('rejection message does not name compatibility')
    else {
      reporter.ok('target rejected the range with a compatibility diagnostic')
      const restored = runDsh(['--profile', 'matrix', '--dump-config'])
      if (restored.status !== 0) reporter.fail(`dump after rejection failed: ${(restored.stderr || restored.stdout).trim().slice(0, 400)}`)
      else if (restored.stdout.includes('dsh-smart-assistant')) reporter.fail('profile still mentions the plugin after rejection')
      else reporter.ok('profile restored after rejection')
    }
  } else if (added.status !== 0) {
    reporter.fail(`install failed: ${text.trim().slice(-600)}`)
  } else {
    reporter.ok('target installed the plugin')
    const dump = runDsh(['--profile', 'matrix', '--dump-config'])
    if (dump.status !== 0) reporter.fail(`dump failed: ${(dump.stderr || dump.stdout).trim().slice(0, 400)}`)
    else if (!dump.stdout.includes('preset-cabinet-general')) reporter.fail('composition has no preset-cabinet-general row')
    else reporter.ok('composition carries preset-cabinet-general')
    if (existsSync(join(home, 'cabinet'))) reporter.fail('install created a cabinet data dir before boot')
    else reporter.ok('install wrote no cabinet data dir')
  }

  const report = {
    generatedAt: new Date().toISOString(),
    dsh: expectedVersion,
    expect: expectMode,
    status: reporter.failures.length === 0 ? 'passed' : 'failed',
    installExit: added.status,
    failures: reporter.failures,
  }
  mkdirSync(join(root, 'reports'), { recursive: true })
  writeFileSync(join(root, 'reports', `${expectedVersion}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  console.log(`\nreport: ${join(root, 'reports', `${expectedVersion}.json`)}`)
} catch (error) {
  reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  reporter.finalize(home, keep)
}
