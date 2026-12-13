#!/usr/bin/env node
/**
 * Dev-loop parity lane: the user's install breakpoint on real tarball bytes.
 *
 * The dev fast loop installs this package as a pnpm link and runs vendor source, so the `files`
 * whitelist, the packed manifest and the profile's dependency closure are never exercised there —
 * a package that works from the symlink can still fail the way a user installs it. The release
 * smokes do cross that boundary, but they run at release time (this repo has no in-repo CI).
 * This lane is the cheap half: build self-check → `pnpm pack` → clean web profile →
 * `dsh plugin add <tgz>` → read the composition back. No boot, no browser, no model.
 *
 * What it cannot prove: boot, client rendering, data boundaries, upgrade/remove, or end-to-end
 * runtime behavior. Those stay with `release-smoke` and `web-install-smoke` (see docs/testing.md).
 *
 * Usage: pnpm exec tsx checks/release/install-parity.ts [--keep] [--dsh <command>]
 * Exit 0 = tarball shape + clean-home install + composition assertions pass.
 * Exit 1 = a check failed. Exit 2 = the lane could not run (no vendor checkout / no pnpm).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  createSmokeReporter,
  packPluginTarball,
  parseSmokeCliArgs,
  resolvePinnedDshCommand,
  runExec,
  runSpawn,
  type PackageManifestJson,
} from './smoke-helpers.ts'

const { repoRoot, packageDir, packageName, version, dshArgument, keep } = parseSmokeCliArgs(import.meta.url)
const profile = 'parity'
const home = mkTmpDir('release/install-parity', 'run-')
const env: NodeJS.ProcessEnv = {
  ...process.env,
  DSH_HOME: home,
  TSX_TSCONFIG_PATH: join(repoRoot, 'tsconfig.tsx.json'),
}
const { command, prefix } = resolvePinnedDshCommand(repoRoot, dshArgument)
const dsh = (args: readonly string[]): string => runExec(command, [...prefix, ...args], { cwd: repoRoot, env })
const reporter = createSmokeReporter('install-parity')

try {
  reporter.step('build self-check (lib/ matches src/)')
  const buildCheck = runSpawn(process.execPath, [join(repoRoot, 'tools', 'dev', 'ensure-build.ts')])
  if (buildCheck.status !== 0) {
    reporter.fail(`build self-check failed: ${`${buildCheck.stdout ?? ''}${buildCheck.stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ')}`)
  } else {
    reporter.ok('packed artifacts are current')
  }

  reporter.step(`packing ${packageDir}`)
  const tarball = packPluginTarball(packageDir, home)
  reporter.ok(`packed ${tarball}`)

  reporter.step('tarball carries the runtime surface (files whitelist)')
  const listing = runExec('tar', ['-tzf', tarball]).split('\n').filter(Boolean)
  const required = [
    'package/package.json',
    'package/patches/cabinet-core.patch.yml',
    'package/patches/executive-shell.patch.yml',
    'package/headless.patch.yml',
    'package/lib/index.js',
    'package/lib/roster.js',
    'package/lib/client/index.js',
    'package/presets/assistant/skills/first-conversation/SKILL.md',
    'package/locale/en.json',
    'package/locale/zh.json',
    'package/icon.svg',
    'package/LICENSE',
    'package/README.md',
  ]
  const missing = required.filter(entry => !listing.includes(entry))
  if (missing.length > 0) reporter.fail(`tarball is missing ${missing.join(', ')} — did \`pnpm build\` run?`)
  else reporter.ok(`${listing.length} files; the runtime surface is inside the whitelist`)

  const shippedSource = listing.filter(entry => entry.endsWith('.map') || /(^|\/)src\//.test(entry))
  if (shippedSource.length > 0) reporter.fail(`tarball ships source payload: ${shippedSource.slice(0, 3).join(', ')}`)
  else reporter.ok('no sourcemaps or src/ payloads')

  if (listing.includes('package/bootstrap.mjs')) reporter.fail('tarball still ships bootstrap.mjs — the installer is a separate release asset')
  else reporter.ok('the installer is not inside the bundle')

  reporter.step('packed manifest keeps the install gate and concrete ranges')
  const manifest = JSON.parse(runExec('tar', ['-xzOf', tarball, 'package/package.json'])) as PackageManifestJson
  const workspaceRanges = [...Object.entries(manifest.peerDependencies ?? {}), ...Object.entries(manifest.dependencies ?? {})]
    .filter(([, range]) => range.startsWith('workspace:'))
  if (workspaceRanges.length > 0) reporter.fail(`packed manifest still carries workspace: ranges (${workspaceRanges.slice(0, 3).map(([name]) => name).join(', ')})`)
  else if (manifest.private === true) reporter.fail('packed manifest is still private — npm publish would refuse')
  else if (typeof manifest.engines?.dsh !== 'string' || manifest.engines.dsh.trim() === '') reporter.fail('packed manifest declares no engines.dsh')
  else if (manifest.dsh?.bundle?.patch === undefined) reporter.fail('packed manifest declares no dsh.bundle.patch')
  else if (manifest.name !== packageName || manifest.version !== version) reporter.fail(`packed manifest is ${manifest.name}@${manifest.version}, expected ${packageName}@${version}`)
  else reporter.ok('name/version, engines.dsh, bundle patch and peer ranges all survive packing')

  reporter.step('clean web profile: the same init command a user runs')
  const profileDir = join(home, 'profiles', profile)
  const profilePatchPath = join(profileDir, 'cordis.patch.yml')
  dsh(['--profile', profile, '--from-default-profile', 'web', '--dump-config'])
  if (!existsSync(join(profileDir, 'package.json'))) throw new Error('the profile was not created from the shipped web template')
  const patchBefore = existsSync(profilePatchPath) ? readFileSync(profilePatchPath, 'utf8') : undefined
  reporter.ok('profile created from the shipped web template')

  reporter.step('installing the tarball (the same install command a user runs)')
  dsh(['plugin', '--profile', profile, 'add', tarball])
  const installedDir = join(profileDir, 'node_modules', packageName)
  const rawPatchDecl = manifest.dsh?.bundle?.patch
  const declaredPatches = typeof rawPatchDecl === 'string'
    ? [rawPatchDecl]
    : (Array.isArray(rawPatchDecl) ? rawPatchDecl.filter((p): p is string => typeof p === 'string') : [])
  const missingPatchFiles = declaredPatches
    .map(rel => join(installedDir, rel.replace(/^\.\//, '')))
    .filter(abs => !existsSync(abs))
  if (declaredPatches.length === 0) {
    reporter.fail('packed manifest declares empty dsh.bundle.patch')
  } else if (missingPatchFiles.length > 0) {
    reporter.fail(`installed package is missing declared bundle patch file(s): ${missingPatchFiles.join(', ')}`)
  } else {
    const combinedPatchText = declaredPatches
      .map(rel => readFileSync(join(installedDir, rel.replace(/^\.\//, '')), 'utf8'))
      .join('\n')
    if (!combinedPatchText.includes('preset-cabinet-general')) {
      reporter.fail('installed bundle patches declare no preset-cabinet-general row')
    } else {
      reporter.ok(`dsh plugin add installed the bundle with ${String(declaredPatches.length)} patch layer(s) & V2 preset rows`)
    }
  }

  const yamlResolved = existsSync(join(profileDir, 'node_modules', 'yaml', 'package.json'))
    || existsSync(join(installedDir, 'node_modules', 'yaml', 'package.json'))
  if (!yamlResolved) reporter.fail('the profile did not get the package runtime dependency (yaml) — the dependency closure is not installable')
  else reporter.ok('the profile owns the runtime dependency (yaml)')

  if (existsSync(join(installedDir, 'src'))) reporter.fail('the installed package carries src/ — the whitelist leaked')
  else reporter.ok('the installed package has no source tree')

  reporter.step('composition: the tarball alone lights the product (no profile patch)')
  const dump = dsh(['--profile', profile, '--dump-config'])
  if (!dump.includes('preset-cabinet-general')) reporter.fail('dump has no preset-cabinet-general row')
  else if (!/default:\s*cabinet-general/.test(dump)) reporter.fail('dump does not default to cabinet-general (the bundle lost its agent-preset-registry override)')
  else if (!dump.includes('cabinet-host') || !dump.includes('cabinet-roster')) reporter.fail('dump has no host-plane rows (cabinet-host / cabinet-roster)')
  else reporter.ok('preset-cabinet-general + default: cabinet-general + cabinet-host/cabinet-roster are in the composition')

  const patchAfter = existsSync(profilePatchPath) ? readFileSync(profilePatchPath, 'utf8') : undefined
  if (patchAfter !== patchBefore) reporter.fail(`install wrote the profile user layer: ${String(patchAfter).slice(0, 120)}`)
  else reporter.ok('install did not write the profile user layer')
} catch (error) {
  if (reporter.failures.length === 0) reporter.fail(error instanceof Error ? error.message : String(error))
} finally {
  reporter.finalize(home, keep)
}
