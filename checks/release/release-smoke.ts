#!/usr/bin/env node
/**
 * Real-install smoke (`pnpm release-smoke`):
 * Packs the V2 bundle via `pnpm pack`, verifies tarball inventory & zero phantom `cabinet-core` specifiers,
 * runs handoff scan, tests `engines.dsh` rejection, installs into clean headless + web profiles,
 * verifies bare-Node ESM loading on installed `lib/*.js`, verifies V2 composition, and boots
 * a clean Web profile to prove `cabinet-host` + `cabinet-roster` become genuinely ACTIVE.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import {
  commandOutput,
  createSmokeReporter,
  packPluginTarball,
  parseSmokeCliArgs,
  readJsonFile,
  resolvePinnedDshCommand,
  runExec,
  runSpawn,
  stopDetachedServer,
  waitForTokenUrl,
  type PackageManifestJson,
} from './smoke-helpers.ts'

/** Relative path → sha256 for every regular file under `root`; used to prove uninstall is read-only. */
function snapshotTree(root: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const rel of readdirSync(root, { recursive: true }).map(String).sort()) {
    const abs = join(root, rel)
    if (!statSync(abs).isFile()) continue
    out.set(rel, createHash('sha256').update(readFileSync(abs)).digest('hex'))
  }
  return out
}

async function main(): Promise<void> {
  const { repoRoot, packageDir, dshArgument, keep } = parseSmokeCliArgs(import.meta.url)
  const profile = 'smoke'
  const home = mkTmpDir('release/release-smoke', 'cabinet-smoke-')
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DSH_HOME: home,
    TSX_TSCONFIG_PATH: join(repoRoot, 'tsconfig.tsx.json'),
  }
  const { command, prefix } = resolvePinnedDshCommand(repoRoot, dshArgument, { preferBuilt: true })
  const dsh = (args: readonly string[]): string => runExec(command, [...prefix, ...args], { cwd: repoRoot, env })
  const reporter = createSmokeReporter('release-smoke')
  let server: ChildProcess | undefined

  try {
    reporter.step(`packing ${packageDir}`)
    const tarball = packPluginTarball(packageDir, home)
    reporter.ok(`packed ${tarball}`)

    reporter.step('inspecting tarball inventory, self-containment, and concrete peer ranges')
    const listing = runExec('tar', ['-tzf', tarball]).split('\n').filter(Boolean)
    for (const required of [
      'package/package.json',
      'package/patches/cabinet-core.patch.yml',
      'package/patches/executive-shell.patch.yml',
      'package/headless.patch.yml',
      'package/lib/index.js',
      'package/lib/index.d.ts',
      'package/lib/roster.js',
      'package/lib/roster.d.ts',
      'package/lib/client/index.js',
      'package/LICENSE',
      'package/README.md',
    ]) {
      if (!listing.includes(required)) reporter.fail(`tarball is missing ${required} — did \`pnpm build\` run?`)
    }
    if (listing.some(entry => entry.includes('/vendor/'))) reporter.fail('tarball contains a vendor/ path')
    if (listing.includes('package/bootstrap.mjs')) reporter.fail('tarball still ships bootstrap.mjs — keep it as a separate release asset')

    const libFiles = listing.filter(entry => /^package\/lib\/.*\.(?:m?js|d\.m?ts)$/.test(entry))
    for (const libFile of libFiles) {
      const content = runExec('tar', ['-xzOf', tarball, libFile])
      if (/(?:from|import|require)\s*\(?\s*['"]cabinet-core(?:\/[^'"]*)?['"]/.test(content)) {
        reporter.fail(`${libFile} references a phantom cabinet-core specifier — the merged single package must not revive the retired workspace package`)
      }
    }

    const manifest = JSON.parse(runExec('tar', ['-xzOf', tarball, 'package/package.json'])) as PackageManifestJson
    for (const [name, range] of Object.entries(manifest.peerDependencies ?? {})) {
      if (range.startsWith('workspace:')) reporter.fail(`peerDependencies.${name} still says ${range}`)
      if (!/^[\^~]?\d/.test(range)) reporter.fail(`peerDependencies.${name} is "${range}", not a concrete semver range`)
    }
    if (Object.keys(manifest.dependencies ?? {}).includes('cabinet-core')) {
      reporter.fail('packed dependencies must not list the retired cabinet-core workspace package')
    }
    reporter.ok(`${listing.length} files; peer ranges concrete; zero phantom cabinet-core specifiers`)

    reporter.step('handoff scan')
    const handoff = runSpawn(process.execPath, [join(repoRoot, 'checks', 'release', 'handoff-scan.ts'), tarball])
    if (handoff.status !== 0) reporter.fail(`handoff scan failed: ${(handoff.stderr || handoff.stdout).trim().slice(-300)}`)
    else reporter.ok('handoff scan clean')

    reporter.step('refusing an incompatible engines.dsh range')
    const incompatibleDir = join(home, 'incompatible-package')
    mkdirSync(incompatibleDir, { recursive: true })
    runExec('tar', ['-xzf', tarball, '-C', incompatibleDir])
    const incompatibleManifestPath = join(incompatibleDir, 'package', 'package.json')
    const incompatibleManifest = readJsonFile(incompatibleManifestPath) as PackageManifestJson
    const patchedManifest = {
      ...incompatibleManifest,
      engines: { ...incompatibleManifest.engines, dsh: '>=999.0.0' },
    }
    writeFileSync(incompatibleManifestPath, `${JSON.stringify(patchedManifest, null, 2)}\n`, 'utf8')
    const incompatibleTarball = join(home, 'dsh-smart-assistant-incompatible.tgz')
    runExec('tar', ['-czf', incompatibleTarball, '-C', incompatibleDir, 'package'])
    const refused = runSpawn(command, [...prefix, 'plugin', '--profile', 'compat-smoke', 'add', incompatibleTarball], {
      cwd: repoRoot,
      env,
    })
    const refusedOut = commandOutput(refused)
    if (refused.status === 0) reporter.fail('incompatible engines.dsh install was accepted')
    else if (!/incompatible|engines\.dsh/i.test(refusedOut)) reporter.fail(`incompatible install failed without naming compatibility: ${refusedOut.trim().slice(0, 300)}`)
    else reporter.ok('incompatible engines.dsh refused')

    reporter.step('clean headless profile: install the SHIPPED headless.patch.yml')
    dsh(['--profile', profile, '--from-default-profile', 'headless', '--dump-config'])
    dsh(['plugin', '--profile', profile, 'add', tarball])
    if (existsSync(join(home, 'cabinet'))) reporter.fail('install wrote cabinet data directory before boot')
    else reporter.ok('install wrote no user data')

    const installedHeadless = join(home, 'profiles', profile, 'node_modules', 'dsh-smart-assistant', 'headless.patch.yml')
    if (!existsSync(installedHeadless)) {
      reporter.fail('installed package is missing headless.patch.yml — the manual tells users to copy it')
    } else {
      // Exercise the exact path the install manual documents, not a hand-written stub.
      writeFileSync(join(home, 'profiles', profile, 'cordis.patch.yml'), readFileSync(installedHeadless, 'utf8'), 'utf8')
      const headlessDump = dsh(['--profile', profile, '--dump-config'])
      if (!headlessDump.includes('cabinet-host') || !headlessDump.includes('preset-cabinet-general')) {
        reporter.fail('headless dump missing cabinet-host or preset-cabinet-general')
      }
      const disabledId = (dump: string, id: string): boolean => {
        const block = new RegExp(`(?:^|\\n)- id: ${id}\\n([\\s\\S]*?)(?=\\n- id: |$)`).exec(dump)?.[1] ?? ''
        return /^\s+disabled: true$/m.test(block)
      }
      const mustRemainDisabled = [
        'cabinet-roster',
        'tool-bash',
        'tool-pwsh',
        'tool-jobs',
        'tool-web',
        'tool-goal',
        'command-goal',
        'command-compact',
        'tool-agent-team',
        'tool-subagent-control',
      ]
      const stillEnabled = mustRemainDisabled.filter(id => !disabledId(headlessDump, id))
      if (stillEnabled.length > 0) {
        reporter.fail(`shipped headless.patch.yml did not disable: ${stillEnabled.join(', ')}`)
      } else {
        reporter.ok('headless profile composes cabinet-host + presets from the shipped overlay; coding tools disabled')
      }
    }

    reporter.step('clean web profile: tarball alone defaults to cabinet-general + bare Node ESM load')
    const webProfile = 'web-smoke'
    dsh(['--profile', webProfile, '--from-default-profile', 'web', '--dump-config'])
    dsh(['plugin', '--profile', webProfile, 'add', tarball])
    const webDump = dsh(['--profile', webProfile, '--dump-config'])
    if (!webDump.includes('cabinet-host') || !webDump.includes('cabinet-roster')) reporter.fail('web dump missing cabinet-host / cabinet-roster')
    else if (!webDump.includes('preset-cabinet-general') || !webDump.includes('preset-cabinet-external') || !webDump.includes('preset-cabinet-sealed')) {
      reporter.fail('web dump missing one of the three isolated cabinet presets')
    } else if (!/default:\s*cabinet-general/.test(webDump)) {
      reporter.fail('web profile did not default to cabinet-general')
    } else {
      reporter.ok('web profile: all 3 presets + cabinet-host + cabinet-roster + default cabinet-general')
    }

    const installedPkg = join(home, 'profiles', webProfile, 'node_modules', 'dsh-smart-assistant')
    const installedIndex = readFileSync(join(installedPkg, 'lib', 'index.js'), 'utf8')
    const installedRoster = readFileSync(join(installedPkg, 'lib', 'roster.js'), 'utf8')
    const workspaceIndex = readFileSync(join(packageDir, 'lib', 'index.js'), 'utf8')
    const workspaceRoster = readFileSync(join(packageDir, 'lib', 'roster.js'), 'utf8')
    if (installedIndex !== workspaceIndex || installedRoster !== workspaceRoster) {
      reporter.fail('installed lib/index.js or lib/roster.js differs from workspace built lib/')
    } else if (/\bFiberState\b/.test(installedIndex) || /\bFiberState\b/.test(installedRoster)) {
      reporter.fail('installed lib/ still references erased FiberState')
    } else {
      reporter.ok('installed package lib/index.js & lib/roster.js match built bundle with zero FiberState')
    }

    reporter.step('real web profile boot: proving cabinet-host & cabinet-roster are ACTIVE')
    const bootLog = join(home, 'web-boot.log')
    const logFd = openSync(bootLog, 'a')
    server = spawn(command, [...prefix, '--profile', webProfile, '--port', '0', '--no-open'], {
      cwd: repoRoot,
      env,
      detached: true,
      stdio: ['ignore', logFd, logFd],
    })
    closeSync(logFd)
    server.unref()

    const url = await waitForTokenUrl(bootLog, 45_000, 400)
    if (url === undefined) {
      reporter.fail(`web-smoke failed to print token URL within 45s; log tail:\n${existsSync(bootLog) ? readFileSync(bootLog, 'utf8').split('\n').slice(-12).join('\n') : '(empty)'}`)
    } else {
      const base = new URL('/', url)
      const bootRes = await fetch(url, { redirect: 'manual' })
      const cookies = bootRes.headers.getSetCookie().map(e => e.split(';')[0]).join('; ')
      const stateRes = await fetch(new URL('/api/cabinet.state', base), {
        headers: cookies.length > 0 ? { cookie: cookies } : {},
      })
      const stateJson = (await stateRes.json().catch(() => undefined)) as {
        readonly ok?: boolean
        readonly manifest?: { readonly seats?: unknown[] }
      } | undefined
      if (stateRes.status !== 200 || stateJson?.ok !== true) {
        reporter.fail(`/api/cabinet.state returned ${stateRes.status}: ${JSON.stringify(stateJson)}`)
      } else {
        reporter.ok(`live web profile ACTIVE (/api/cabinet.state ok=true, seats=${String(stateJson?.manifest?.seats?.length ?? 0)})`)
      }
    }

    await stopDetachedServer(server)
    server = undefined

    reporter.step('uninstall preserves <cabinetHome> byte-for-byte')
    const cabinetHome = join(home, 'cabinet')
    if (!existsSync(cabinetHome)) {
      reporter.fail('boot did not seed <cabinetHome> — cannot assert uninstall data preservation')
    } else {
      const before = snapshotTree(cabinetHome)
      if (before.size === 0) {
        reporter.fail('<cabinetHome> was empty after boot — cannot assert uninstall data preservation')
      } else {
        dsh(['plugin', '--profile', webProfile, 'remove', 'dsh-smart-assistant'])
        const after = snapshotTree(cabinetHome)
        const missing = [...before.keys()].filter(rel => !after.has(rel))
        const changed = [...before.keys()].filter(rel => after.has(rel) && after.get(rel) !== before.get(rel))
        if (missing.length > 0 || changed.length > 0) {
          reporter.fail(`uninstall mutated <cabinetHome>: missing=${missing.join(',') || '-'} changed=${changed.join(',') || '-'}`)
        } else if (/(?:^|\n)\s*[-[]?[^\n]*dsh-smart-assistant/m.test(dsh(['--profile', webProfile, '--dump-config']))) {
          reporter.fail('uninstall left dsh-smart-assistant composed in the profile')
        } else {
          reporter.ok(`uninstall kept all ${String(before.size)} cabinet files intact and removed the composition row`)
        }
      }
    }

    reporter.step('user profile patch still overrides default preset')
    writeFileSync(join(home, 'profiles', webProfile, 'cordis.patch.yml'), `- id: agent-preset-registry
  config:
    default: cabinet-sealed
`, 'utf8')
    const webOverridden = dsh(['--profile', webProfile, '--dump-config'])
    if (!/default:\s*cabinet-sealed/.test(webOverridden)) reporter.fail('profile patch did not override bundle default')
    else reporter.ok('profile patch overrides bundle default')
  } catch (error) {
    reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await stopDetachedServer(server)
    reporter.finalize(home, keep)
  }
}

await main()
