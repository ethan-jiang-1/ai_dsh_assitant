#!/usr/bin/env node
/**
 * One pnpm version in the install-environment matrix: prepare that pnpm with Corepack in a
 * throwaway home, install the packed plugin into a clean DSH home, and prove the expected outcome.
 *
 *   pnpm pnpm-matrix -- --pnpm 10.4.0 --expect reject
 *   pnpm pnpm-matrix -- --pnpm 10.6.0 --expect install
 *   pnpm pnpm-matrix -- --pnpm 11.28.5 --expect install
 *   pnpm pnpm-matrix -- --pnpm 12.15.0 --expect install
 *
 * This is release evidence, not a default gate: Corepack needs the network to fetch the requested
 * pnpm, and V8/registry conditions vary by machine. The supported floor is 10.6.0 (the first pnpm
 * that reads `nodeLinker`/`autoInstallPeers` from the profile's pnpm-workspace.yaml); 10.4 and
 * older fail the add with ERR_PNPM_ADDING_TO_ROOT. Reports land under runtime/tmp/release/pnpm-matrix/reports/.
 *
 * Usage: pnpm pnpm-matrix -- --pnpm <version> --expect install|reject [--dsh <path>] [--keep]
 * Exit 0 = the expected install/reject outcome, and for install the composition carries the preset.
 */
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpDir } from '../../tools/dev/tmp.ts'
import {
  commandOutput,
  createSmokeReporter,
  parseSmokeCliArgs,
  runSpawn,
} from './smoke-helpers.ts'

const { repoRoot, packageDir, packageName, version, dshArgument, keep, option } = parseSmokeCliArgs(import.meta.url)
const pnpmVersion = option('--pnpm')
const expectMode = option('--expect')
const dsh = dshArgument === undefined ? 'dsh' : resolve(dshArgument)

if (pnpmVersion === undefined || !['install', 'reject'].includes(expectMode ?? '')) {
  console.error('usage: pnpm pnpm-matrix -- --pnpm <version> --expect install|reject [--dsh <path>] [--keep]')
  process.exit(2)
}
if (process.platform === 'win32') {
  console.log('pnpm-matrix: skipped — the Corepack shim is a POSIX shell script; Windows is a separate unverified matrix')
  process.exit(0)
}
if (dshArgument !== undefined && !existsSync(dsh)) {
  console.error(`pnpm-matrix: DSH CLI not found: ${dsh}`)
  process.exit(2)
}

const root = tmpDir('release/pnpm-matrix')
const corepackHome = join(root, 'corepack')
const versionDir = join(root, `pnpm-${pnpmVersion}`)
const home = join(versionDir, 'dsh-home')
const workspace = join(versionDir, 'workspace')
mkdirSync(root, { recursive: true })
mkdirSync(versionDir, { recursive: true })
mkdirSync(home, { recursive: true })
mkdirSync(workspace, { recursive: true })
// Stop pnpm's project-root search at this throwaway workspace: the repo root carries a
// packageManager pin for the development pnpm, and pnpm 12 refuses to run under a different one.
writeFileSync(join(workspace, 'package.json'), '{\n  "name": "pnpm-matrix-workspace",\n  "private": true\n}\n', 'utf8')

const env: NodeJS.ProcessEnv = {
  ...process.env,
  DSH_HOME: home,
  DSH_AGENTS_HOME: join(versionDir, 'agents-home'),
  COREPACK_HOME: corepackHome,
}
const reporter = createSmokeReporter(`pnpm-matrix (${pnpmVersion}, ${expectMode})`)

try {
  reporter.step(`preparing pnpm ${pnpmVersion} with Corepack`)
  const prepared = runSpawn('corepack', ['prepare', `pnpm@${pnpmVersion}`, '--activate'], { env, cwd: repoRoot })
  if (prepared.status !== 0) {
    reporter.fail(`corepack prepare failed: ${commandOutput(prepared).trim().slice(-500)}`)
  } else {
    reporter.ok('prepared')
    const pnpmBin = [join(corepackHome, 'v1', 'pnpm', pnpmVersion, 'bin', 'pnpm.cjs'), join(corepackHome, 'v1', 'pnpm', pnpmVersion, 'bin', 'pnpm.mjs')]
      .find(candidate => existsSync(candidate))
    if (pnpmBin === undefined) {
      reporter.fail(`Corepack did not expose a pnpm entry point under ${join(corepackHome, 'v1', 'pnpm', pnpmVersion)}`)
    } else {
      const shimDir = join(versionDir, 'bin')
      mkdirSync(shimDir, { recursive: true })
      const shim = join(shimDir, 'pnpm')
      writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${pnpmBin}" "$@"\n`, 'utf8')
      chmodSync(shim, 0o755)
      let versionCheck = runSpawn(shim, ['--version'], { env, cwd: workspace })
      if (versionCheck.status !== 0 || versionCheck.stdout.trim() !== pnpmVersion) {
        versionCheck = runSpawn(shim, ['--version'], { env, cwd: workspace })
      }
      if (versionCheck.status !== 0 || versionCheck.stdout.trim() !== pnpmVersion) {
        reporter.fail(`the pnpm shim did not report ${pnpmVersion}: status ${String(versionCheck.status)} error ${versionCheck.error?.message ?? 'none'}; stdout ${JSON.stringify(versionCheck.stdout)}; stderr ${JSON.stringify(versionCheck.stderr.slice(0, 400))}`)
      } else {
        reporter.ok(`pnpm ${pnpmVersion} on PATH`)

        reporter.step('packing the current plugin')
        const packed = runSpawn('pnpm', ['--dir', packageDir, 'pack', '--pack-destination', versionDir], { cwd: repoRoot })
        const tarball = join(versionDir, `${packageName}-${version}.tgz`)
        if (packed.status !== 0 || !existsSync(tarball)) {
          reporter.fail(`pack failed: ${packed.stderr.trim().slice(0, 300)}`)
        } else {
          reporter.ok(`packed ${tarball}`)

          reporter.step(`installing with pnpm ${pnpmVersion} (expected: ${expectMode})`)
          const installEnv: NodeJS.ProcessEnv = { ...env, PATH: `${shimDir}:${process.env.PATH ?? ''}` }
          const added = runSpawn(dsh, ['plugin', '--profile', 'web', 'add', tarball], { env: installEnv, cwd: workspace })
          const text = commandOutput(added)
          if (expectMode === 'reject') {
            if (added.status === 0) reporter.fail(`pnpm ${pnpmVersion} accepted the install but rejection was expected`)
            else if (!/ERR_PNPM_ADDING_TO_ROOT|engines\.pnpm|incompatible/i.test(text)) {
              reporter.fail(`rejection did not name the pnpm floor: ${text.trim().slice(-500)}`)
            } else {
              reporter.ok('rejected with a pnpm-floor diagnostic')
            }
          } else if (added.status !== 0) {
            reporter.fail(`install failed: ${text.trim().slice(-700)}`)
          } else {
            reporter.ok('installed')
            const dump = runSpawn(dsh, ['--profile', 'web', '--dump-config'], { env: installEnv, cwd: workspace })
            if (dump.status !== 0) reporter.fail(`dump failed: ${(dump.stderr || dump.stdout).trim().slice(-500)}`)
            else if (!dump.stdout.includes('preset-cabinet-general')) reporter.fail('composition has no preset-cabinet-general row')
            else reporter.ok('composition carries preset-cabinet-general')
          }

          const report = {
            generatedAt: new Date().toISOString(),
            pnpm: pnpmVersion,
            expect: expectMode,
            status: reporter.failures.length === 0 ? 'passed' : 'failed',
            installExit: added.status,
            failures: [...reporter.failures],
          }
          mkdirSync(join(root, 'reports'), { recursive: true })
          writeFileSync(join(root, 'reports', `pnpm-${pnpmVersion}.json`), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
          console.log(`\nreport: ${join(root, 'reports', `pnpm-${pnpmVersion}.json`)}`)
        }
      }
    }
  }
} catch (error) {
  reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  reporter.finalize(versionDir, keep)
}
