#!/usr/bin/env node
/**
 * Guard smoke for the shipped `bootstrap.mjs`: invalid profile names must never reach the
 * profile-repair `rmSync`, shipped profile names (including Desktop's reserved `desktop`) must be
 * refused, and the pnpm/npm prerequisites must fail before the home is created.
 *
 * The test packs the package, extracts it, and runs the *release-asset* bootstrap against it with
 * `--package <extracted>` (the installer no longer rides inside the bundle — S5, 2026-11-02). Every
 * case uses a stub `dsh` that exits 97, so reaching the launcher is observable: the guards must
 * stop before it. POSIX only (the stubs are shell scripts); Windows behaviour is a separate,
 * explicitly unverified matrix.
 *
 * Usage: pnpm bootstrap-guards-smoke [--keep]
 * Exit 0 = every guard refused the input without touching the victim or creating the home.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  commandOutput,
  createSmokeReporter,
  parseSmokeCliArgs,
  runSpawn,
} from './smoke-helpers.ts'

if (process.platform === 'win32') {
  console.log('bootstrap-guards-smoke: skipped — POSIX shell stubs; Windows is a separate unverified matrix')
  process.exit(0)
}

const { repoRoot, packageDir, packageName, version, keep } = parseSmokeCliArgs(import.meta.url)
const root = mkTmpDir('release/bootstrap-guards-smoke', 'run-')
const reporter = createSmokeReporter('bootstrap-guards-smoke')

try {
  reporter.step('packing and extracting the shipped package')
  const packed = runSpawn('pnpm', ['--dir', packageDir, 'pack', '--pack-destination', root])
  const tarball = join(root, `${packageName}-${version}.tgz`)
  if (packed.status !== 0 || !existsSync(tarball)) {
    reporter.fail(`pack failed: ${commandOutput(packed).trim().slice(0, 300)}`)
  } else {
    const extracted = join(root, 'pkg')
    mkdirSync(extracted, { recursive: true })
    runSpawn('tar', ['-xzf', tarball, '-C', extracted])
    if (existsSync(join(extracted, 'package', 'bootstrap.mjs'))) {
      reporter.fail('the bundle still ships bootstrap.mjs — the installer is a separate asset')
    } else {
      reporter.ok('bundle ships no installer')
    }

    const bootstrap = join(root, 'bootstrap.mjs')
    copyFileSync(join(repoRoot, 'packages', 'dsh-smart-assistant', 'bootstrap.mjs'), bootstrap)
    const packageArg = join(extracted, 'package')
    if (!existsSync(bootstrap)) reporter.fail('could not stage the installer asset')
    else reporter.ok('installer asset staged beside the extracted package')

    const stubDir = join(root, 'stub-bin')
    mkdirSync(stubDir, { recursive: true })
    const stub = join(stubDir, 'dsh')
    writeFileSync(stub, '#!/bin/sh\necho "stub dsh reached: $*" >&2\nexit 97\n', 'utf8')
    chmodSync(stub, 0o755)

    const call = (home: string, profile: string, envOverrides: NodeJS.ProcessEnv = {}) =>
      runSpawn(
        process.execPath,
        [bootstrap, '--package', packageArg, '--home', home, '--profile', profile, '--no-start', '--dsh', stub],
        { cwd: root, env: { ...process.env, ...envOverrides } },
      )

    const assertGuard = (
      title: string,
      home: string,
      profile: string,
      pattern: RegExp,
      errorLabel: string,
      envOverrides: NodeJS.ProcessEnv = {},
      extraCheck?: () => string | undefined,
    ): void => {
      reporter.step(title)
      const res = call(home, profile, envOverrides)
      const out = commandOutput(res)
      if (res.status === 0) reporter.fail(`${errorLabel}: was accepted`)
      else if (!pattern.test(out)) reporter.fail(`${errorLabel}: unclear message: ${out.trim().slice(0, 300)}`)
      else if (existsSync(home)) reporter.fail(`${errorLabel}: home created before guard`)
      else {
        const extraProblem = extraCheck?.()
        if (extraProblem !== undefined) reporter.fail(extraProblem)
        else reporter.ok(`${errorLabel} refused cleanly`)
      }
    }

    const victim = join(root, 'victim')
    mkdirSync(victim, { recursive: true })
    writeFileSync(join(victim, 'package.json'), '{ broken\n', 'utf8')
    writeFileSync(join(victim, 'keep.txt'), 'do not delete me\n', 'utf8')
    assertGuard(
      'a traversal profile name refuses before the profile repair can delete outside the home',
      join(root, 'home-traversal'),
      '../../victim',
      /invalid profile name/i,
      'traversal profile',
      {},
      () => (!existsSync(join(victim, 'keep.txt')) ? 'profile repair deleted outside the home' : undefined),
    )

    assertGuard(
      'the reserved desktop profile is refused',
      join(root, 'home-desktop'),
      'desktop',
      /shipped profile/i,
      'reserved desktop profile',
    )

    assertGuard(
      'a home inside the package is refused',
      join(root, 'pkg', 'package', 'data'),
      'guards-ok',
      /outside the package/i,
      'inside-package home',
    )

    const emptyBin = join(root, 'empty-bin')
    mkdirSync(emptyBin, { recursive: true })
    assertGuard(
      'missing pnpm fails before the home is created',
      join(root, 'home-no-pnpm'),
      'guards-ok',
      /pnpm was not found/i,
      'missing pnpm',
      { PATH: emptyBin },
    )

    const oldBin = join(root, 'old-pnpm-bin')
    mkdirSync(oldBin, { recursive: true })
    const oldPnpm = join(oldBin, 'pnpm')
    writeFileSync(oldPnpm, '#!/bin/sh\necho 10.4.0\n', 'utf8')
    chmodSync(oldPnpm, 0o755)
    assertGuard(
      'pnpm older than 10.6 fails with the version floor',
      join(root, 'home-old-pnpm'),
      'guards-ok',
      /10\.6\.0|too old/i,
      'old pnpm',
      { PATH: `${oldBin}:/usr/bin:/bin` },
    )

    const npmBin = join(root, 'pnpm-only-bin')
    mkdirSync(npmBin, { recursive: true })
    const fakePnpm = join(npmBin, 'pnpm')
    writeFileSync(fakePnpm, '#!/bin/sh\necho 11.28.5\n', 'utf8')
    chmodSync(fakePnpm, 0o755)
    assertGuard(
      'missing npm fails before the home is created',
      join(root, 'home-no-npm'),
      'guards-ok',
      /npm was not found/i,
      'missing npm',
      { PATH: npmBin },
    )

    reporter.step('a valid profile name still reaches the launcher (the guard is not over-broad)')
    const valid = call(join(root, 'home-valid'), 'guards-ok')
    const validOut = commandOutput(valid)
    if (!/stub dsh reached/i.test(validOut)) {
      reporter.fail(`a valid profile did not reach the launcher: ${validOut.trim().slice(0, 400)}`)
    } else {
      reporter.ok('valid profile reached the stub launcher')
    }
  }
} catch (error) {
  reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  reporter.finalize(root, keep)
}
