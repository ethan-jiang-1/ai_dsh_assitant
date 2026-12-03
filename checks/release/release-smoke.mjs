#!/usr/bin/env node
/**
 * Real-install smoke (`pnpm release-smoke`):
 * Packs the V2 bundle via `pnpm pack`, verifies tarball inventory & zero `cabinet-core` leaks,
 * runs handoff scan, tests `engines.dsh` rejection, installs into clean headless + web profiles,
 * verifies bare-Node ESM loading on installed `lib/*.js`, verifies V2 composition, and boots
 * a clean Web profile to prove `cabinet-host` + `cabinet-roster` become genuinely ACTIVE.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const argv = process.argv.slice(2)
const keep = argv.includes('--keep')
const dshOverride = argv.includes('--dsh') ? argv[argv.indexOf('--dsh') + 1] : undefined
const profile = 'smoke'

const failures = []
const step = message => console.log(`\n▸ ${message}`)
const ok = message => console.log(`  ok   ${message}`)
const fail = message => {
  failures.push(message)
  console.log(`  FAIL ${message}`)
}

function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options })
}

function dshCommand() {
  if (dshOverride !== undefined) return { command: dshOverride, prefix: [] }
  const builtBin = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'lib', 'bin.js')
  if (existsSync(builtBin)) {
    return { command: process.execPath, prefix: [builtBin] }
  }
  const srcBin = join(repoRoot, 'vendor', 'dsh', 'apps', 'cli', 'src', 'bin.ts')
  if (!existsSync(srcBin)) {
    console.error(`vendor/dsh is not checked out (${srcBin} missing) — run \`git submodule update --init\``)
    process.exit(2)
  }
  return { command: process.execPath, prefix: ['--import', 'tsx/esm', srcBin] }
}

const home = mkTmpDir('release/release-smoke', 'cabinet-smoke-')
const env = {
  ...process.env,
  DSH_HOME: home,
  TSX_TSCONFIG_PATH: join(repoRoot, 'tsconfig.tsx.json'),
}
const { command, prefix } = dshCommand()
const dsh = args => run(command, [...prefix, ...args], { cwd: repoRoot, env })
let server

try {
  step(`packing ${packageDir}`)
  const packed = run('pnpm', ['pack', '--pack-destination', home], { cwd: packageDir })
    .trim().split('\n').filter(Boolean).pop()
  if (packed === undefined) throw new Error('pnpm pack printed no tarball path')
  const tarball = isAbsolute(packed) ? packed : join(home, packed)
  ok(`packed ${packed}`)

  step('inspecting tarball inventory, self-containment, and concrete peer ranges')
  const listing = run('tar', ['-tzf', tarball]).split('\n').filter(Boolean)
  for (const required of [
    'package/package.json',
    'package/cordis.patch.yml',
    'package/lib/index.js',
    'package/lib/index.d.ts',
    'package/lib/roster.js',
    'package/lib/roster.d.ts',
    'package/lib/client/index.js',
    'package/LICENSE',
    'package/README.md',
  ]) {
    if (!listing.includes(required)) fail(`tarball is missing ${required} — did \`pnpm build\` run?`)
  }
  if (listing.some(entry => entry.includes('/vendor/'))) fail('tarball contains a vendor/ path')
  if (listing.some(entry => entry.startsWith('package/seeds/management/'))) fail('tarball still ships dead seeds/management/ files')
  if (listing.includes('package/bootstrap.mjs')) fail('tarball still ships bootstrap.mjs — keep it as a separate release asset')

  const libFiles = listing.filter(entry => /^package\/lib\/.*\.(?:m?js|d\.m?ts)$/.test(entry))
  for (const libFile of libFiles) {
    const content = run('tar', ['-xzOf', tarball, libFile])
    if (/(?:from|import|require)\s*\(?\s*['"]cabinet-core(?:\/[^'"]*)?['"]/.test(content)) {
      fail(`${libFile} still references cabinet-core — tsdown must inline it completely`)
    }
  }

  const manifest = JSON.parse(run('tar', ['-xzOf', tarball, 'package/package.json']))
  for (const [name, range] of Object.entries(manifest.peerDependencies ?? {})) {
    if (String(range).startsWith('workspace:')) fail(`peerDependencies.${name} still says ${range}`)
    if (!/^[\^~]?\d/.test(String(range))) fail(`peerDependencies.${name} is "${range}", not a concrete semver range`)
  }
  if (Object.keys(manifest.dependencies ?? {}).includes('cabinet-core')) {
    fail('packed dependencies must not list private cabinet-core')
  }
  ok(`${listing.length} files; peer ranges concrete; zero cabinet-core leaks`)

  step('handoff scan')
  const handoff = spawnSync(process.execPath, [join(repoRoot, 'checks', 'release', 'handoff-scan.mjs'), tarball], { encoding: 'utf8' })
  if (handoff.status !== 0) fail(`handoff scan failed: ${String(handoff.stderr ?? handoff.stdout ?? '').trim().slice(-300)}`)
  else ok('handoff scan clean')

  step('refusing an incompatible engines.dsh range')
  const incompatibleDir = join(home, 'incompatible-package')
  mkdirSync(incompatibleDir, { recursive: true })
  run('tar', ['-xzf', tarball, '-C', incompatibleDir])
  const incompatibleManifestPath = join(incompatibleDir, 'package', 'package.json')
  const incompatibleManifest = JSON.parse(readFileSync(incompatibleManifestPath, 'utf8'))
  incompatibleManifest.engines = { ...incompatibleManifest.engines, dsh: '>=999.0.0' }
  writeFileSync(incompatibleManifestPath, `${JSON.stringify(incompatibleManifest, null, 2)}\n`, 'utf8')
  const incompatibleTarball = join(home, 'dsh-smart-assistant-incompatible.tgz')
  run('tar', ['-czf', incompatibleTarball, '-C', incompatibleDir, 'package'])
  const refused = spawnSync(command, [...prefix, 'plugin', '--profile', 'compat-smoke', 'add', incompatibleTarball], {
    cwd: repoRoot, env, encoding: 'utf8',
  })
  const output = `${refused.stdout ?? ''}${refused.stderr ?? ''}`
  if (refused.status === 0) fail('incompatible engines.dsh install was accepted')
  else if (!/incompatible|engines\.dsh/i.test(output)) fail(`incompatible install failed without naming compatibility: ${output.trim().slice(0, 300)}`)
  else ok('incompatible engines.dsh refused')

  step('clean headless profile + cabinet-roster disabled')
  dsh(['--profile', profile, '--from-default-profile', 'headless', '--dump-config'])
  dsh(['plugin', '--profile', profile, 'add', tarball])
  if (existsSync(join(home, 'cabinet'))) fail('install wrote cabinet data directory before boot')
  else ok('install wrote no user data')

  writeFileSync(join(home, 'profiles', profile, 'cordis.patch.yml'), `# Written by release-smoke.mjs
- insert:
    - id: agent-preset-registry
      name: '@deepseek-ai/dsh-agent-preset-registry'
      config:
        default: cabinet-general
- id: cabinet-roster
  disabled: true
`, 'utf8')
  const headlessDump = dsh(['--profile', profile, '--dump-config'])
  if (!headlessDump.includes('cabinet-host') || !headlessDump.includes('preset-cabinet-general')) {
    fail('headless dump missing cabinet-host or preset-cabinet-general')
  } else {
    ok('headless profile composes cabinet-host + presets cleanly')
  }

  step('clean web profile: tarball alone defaults to cabinet-general + bare Node ESM load')
  const webProfile = 'web-smoke'
  dsh(['--profile', webProfile, '--from-default-profile', 'web', '--dump-config'])
  dsh(['plugin', '--profile', webProfile, 'add', tarball])
  const webDump = dsh(['--profile', webProfile, '--dump-config'])
  if (!webDump.includes('cabinet-host') || !webDump.includes('cabinet-roster')) fail('web dump missing cabinet-host / cabinet-roster')
  else if (!webDump.includes('preset-cabinet-general') || !webDump.includes('preset-cabinet-external') || !webDump.includes('preset-cabinet-sealed')) {
    fail('web dump missing one of the three isolated cabinet presets')
  } else if (!/default:\s*cabinet-general/.test(webDump)) {
    fail('web profile did not default to cabinet-general')
  } else {
    ok('web profile: all 3 presets + cabinet-host + cabinet-roster + default cabinet-general')
  }

  const installedPkg = join(home, 'profiles', webProfile, 'node_modules', 'dsh-smart-assistant')
  const installedIndex = readFileSync(join(installedPkg, 'lib', 'index.js'), 'utf8')
  const installedRoster = readFileSync(join(installedPkg, 'lib', 'roster.js'), 'utf8')
  const workspaceIndex = readFileSync(join(packageDir, 'lib', 'index.js'), 'utf8')
  const workspaceRoster = readFileSync(join(packageDir, 'lib', 'roster.js'), 'utf8')
  if (installedIndex !== workspaceIndex || installedRoster !== workspaceRoster) {
    fail('installed lib/index.js or lib/roster.js differs from workspace built lib/')
  } else if (/\bFiberState\b/.test(installedIndex) || /\bFiberState\b/.test(installedRoster)) {
    fail('installed lib/ still references erased FiberState')
  } else {
    ok('installed package lib/index.js & lib/roster.js match built bundle with zero FiberState')
  }

  step('real web profile boot: proving cabinet-host & cabinet-roster are ACTIVE')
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

  let url
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    const text = existsSync(bootLog) ? readFileSync(bootLog, 'utf8') : ''
    url = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(text)?.[0]
    if (url !== undefined) break
    await new Promise(done => setTimeout(done, 400))
  }
  if (url === undefined) {
    fail(`web-smoke failed to print token URL within 45s; log tail:\n${existsSync(bootLog) ? readFileSync(bootLog, 'utf8').split('\n').slice(-12).join('\n') : '(empty)'}`)
  } else {
    const base = new URL('/', url)
    const bootRes = await fetch(url, { redirect: 'manual' })
    const cookies = bootRes.headers.getSetCookie().map(e => e.split(';')[0]).join('; ')
    const stateRes = await fetch(new URL('/api/cabinet.state', base), {
      headers: cookies.length > 0 ? { cookie: cookies } : {},
    })
    const stateJson = await stateRes.json().catch(() => undefined)
    if (stateRes.status !== 200 || stateJson?.ok !== true) {
      fail(`/api/cabinet.state returned ${stateRes.status}: ${JSON.stringify(stateJson)}`)
    } else {
      ok(`live web profile ACTIVE (/api/cabinet.state ok=true, seats=${String(stateJson?.manifest?.seats?.length ?? 0)})`)
    }
  }

  if (server?.pid !== undefined) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { /* already gone */ }
    await new Promise(done => setTimeout(done, 500))
    try { process.kill(-server.pid, 'SIGKILL') } catch { /* already gone */ }
    server = undefined
  }

  step('user profile patch still overrides default preset')
  writeFileSync(join(home, 'profiles', webProfile, 'cordis.patch.yml'), `- id: agent-preset-registry
  config:
    default: cabinet-sealed
`, 'utf8')
  const webOverridden = dsh(['--profile', webProfile, '--dump-config'])
  if (!/default:\s*cabinet-sealed/.test(webOverridden)) fail('profile patch did not override bundle default')
  else ok('profile patch overrides bundle default')
} catch (error) {
  fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  if (server?.pid !== undefined) {
    try { process.kill(-server.pid, 'SIGTERM') } catch { /* already gone */ }
    await new Promise(done => setTimeout(done, 500))
    try { process.kill(-server.pid, 'SIGKILL') } catch { /* already gone */ }
  }
  if (keep || failures.length > 0) console.log(`\nkept ${home}`)
  else rmSync(home, { recursive: true, force: true })
}

console.log('')
if (failures.length > 0) {
  console.log(`release-smoke: ${failures.length} failure(s)`)
  process.exit(1)
}
console.log('release-smoke: passed')
process.exit(0)
