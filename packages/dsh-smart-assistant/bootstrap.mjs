#!/usr/bin/env node
/**
 * Deployment wrapper for `dsh-smart-assistant`: turn an unpacked package into one web instance.
 *
 * Two modes share one profile/install/boot pipeline:
 *
 * - **product** (`--workspace <dir>` or `--product`): a product-owned home
 *   (`~/.dsh-smart-assistant` by default), profile `assistant`, and an optional clean desk or
 *   project directory as the boot cwd. The daily `~/.dsh` is untouched unless `--home` names it
 *   explicitly.
 * - **standalone** (no `--workspace`/`--product`): the original clean-room mode — home beside the
 *   package, profile `assistant-standalone`, an internally created workspace under the home.
 *
 * The launcher is a deployment wrapper, not an application runtime: it creates/reuses a profile
 * through the installed `dsh`, installs this package, starts `dsh --profile <name> --port 0`, and
 * hands over the URL. It never writes a profile manifest by hand; `--from-default-profile` only
 * runs when the profile does not exist, and `dsh plugin` owns dependencies and bundle membership.
 *
 * Usage:
 *   node bootstrap.mjs --workspace <dir> [--home <dir>] [--profile <name>] [--dsh <command>] [--offline]
 *   node bootstrap.mjs --product [--home <dir>] [--profile <name>] [--dsh <command>] [--offline]
 *   node bootstrap.mjs [--home <dir>] [--profile <name>] [--dsh <command>] [--offline]   # standalone
 *   node bootstrap.mjs --stop [--force] [--home <dir>] [--product]
 *   node bootstrap.mjs --no-start [--workspace <dir> | --product] [--home <dir>]
 *   node bootstrap.mjs --cleanup-legacy [--home <dir>] [--profile <name>]
 *
 * Prerequisites: a compatible `dsh` on PATH (or --dsh), Node's npm (packs this directory into a
 * tarball so the profile owns the package's `yaml` dependency), and that dependency obtainable
 * once (network or a warm pnpm store/cache; --offline makes that explicit). Moving a home is
 * supported by re-running the launcher: a stale `file:` dependency or corrupt profile manifest is
 * recreated while the data directories stay.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  accessSync,
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, parse, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// The pre-0.2.0 installer wrote this exact block into the profile patch. It outlives the bundle
// (the manager leaves user-authored patches untouched), and after removal it keeps a default
// preset whose definition left with the bundle: every new session then throws
// `agent-preset/not-found` while boot stays green. Remove exactly the block we authored; if a
// principal edited it, refuse and keep every byte rather than guessing.
const LEGACY_PATCH_MARKER = '# Written by dsh-smart-assistant bootstrap.mjs'
const LEGACY_PATCH_BLOCK = `${LEGACY_PATCH_MARKER}\n- id: agent-preset-registry\n  config:\n    default: assistant\n`
/**
 * Strip the pre-0.2.0 `bootstrap.mjs` default-preset block cleanly when unedited.
 * @param {string} text
 * @returns {{ text: string, action: 'none' | 'edited' | 'removed' }}
 */
export function stripLegacyPatchBlock(text) {
  if (!text.includes(LEGACY_PATCH_MARKER)) return { text, action: 'none' }
  if (!text.includes(LEGACY_PATCH_BLOCK)) return { text, action: 'edited' }
  const next = text.replace(LEGACY_PATCH_BLOCK, '')
  const hasRow = next.split('\n').some(line => line.trim() !== '' && !line.trim().startsWith('#'))
  // A comment-only patch parses as null, not as the array the loader expects. Keep the user's
  // comments and make the empty patch explicit; if other rows remain, leave every byte alone.
  return {
    text: hasRow ? next : `${next.trimEnd()}${next.trim() === '' ? '' : '\n'}[]\n`,
    action: 'removed',
  }
}

export const RETIRED_PRESET_IDS = ['assistant', 'standard', 'ptc', 'minimal', 'cordis']
export const OWNED_PRESET_IDS = ['assistant', 'cabinet-general', 'cabinet-external', 'cabinet-sealed']

export const DEFAULT_NODE_RANGE = '^24.22.3 || >=26.13.1'

/**
 * Pure dependency-free SemVer range check supporting `||`, whitespace AND comparators,
 * `^`, `~`, `>=`, `>`, `<=`, `<`, `=`, and exact `x.y.z` (matches Gate 6 / `package.json`).
 * @param {string} nodeVersion
 * @param {string} range
 * @returns {boolean}
 */
export function satisfiesNodeRange(nodeVersion, range) {
  const vm = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(nodeVersion).trim())
  const rangeText = String(range ?? '').trim()
  if (vm === null || rangeText === '') return false
  /** @param {readonly [number, number, number]} a @param {readonly [number, number, number]} b */
  const cmp = (a, b) => (a[0] !== b[0] ? a[0] - b[0] : (a[1] !== b[1] ? a[1] - b[1] : a[2] - b[2]))
  /** @type {readonly [number, number, number]} */
  const have = [Number(vm[1]), Number(vm[2]), Number(vm[3])]
  /** @param {string} token */
  const matchToken = (token) => {
    const t = token.trim()
    const cm = /^(\^|~|>=|<=|>|<|=)?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(t)
    if (cm === null) return false
    const op = cm[1] ?? '='
    /** @type {readonly [number, number, number]} */
    const v = [Number(cm[2]), Number(cm[3] ?? 0), Number(cm[4] ?? 0)]
    if (op === '>=') return cmp(have, v) >= 0
    if (op === '>') return cmp(have, v) > 0
    if (op === '<=') return cmp(have, v) <= 0
    if (op === '<') return cmp(have, v) < 0
    if (op === '=') return cmp(have, v) === 0
    if (op === '~') return have[0] === v[0] && have[1] === v[1] && cmp(have, v) >= 0
    if (op === '^') {
      if (cmp(have, v) < 0) return false
      if (v[0] > 0) return have[0] === v[0]
      if (v[1] > 0) return have[0] === 0 && have[1] === v[1]
      return cmp(have, v) === 0
    }
    return false
  }
  const branches = rangeText.split('||').map(b => b.trim())
  if (branches.some(b => b === '')) return false
  return branches.some(branch => branch.split(/\s+/).every(matchToken))
}

/**
 * Verify Node.js satisfies `engines.node` (read from `packageManifest` when provided, else `DEFAULT_NODE_RANGE`).
 * Exported so unit tests can prove-it-red without spawning old Node runtimes.
 * @param {string} [nodeVersion]
 * @param {string} [requiredRange]
 * @returns {{ ok: boolean, message?: string }}
 */
export function checkNodeFloor(nodeVersion = process.versions.node, requiredRange = DEFAULT_NODE_RANGE) {
  const effectiveRange = typeof requiredRange === 'string' && requiredRange.trim() !== ''
    ? requiredRange.trim()
    : DEFAULT_NODE_RANGE
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(nodeVersion).trim())
  if (match === null) {
    return { ok: false, message: `Node.js ${String(nodeVersion)} is unparseable; required engines.node range is ${effectiveRange}.` }
  }
  if (!satisfiesNodeRange(String(nodeVersion), effectiveRange)) {
    return { ok: false, message: `Node.js ${String(nodeVersion)} is outside required engines.node range ${effectiveRange}.` }
  }
  return { ok: true }
}

const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const RESERVED_PROFILES = new Set(['web', 'headless', 'sdk', 'sdk-minimal', 'acp', 'desktop'])

/**
 * True when `child` equals `parent` or sits beneath it.
 * @param {string} parent
 * @param {string} child
 */
function isInsideOrEqual(parent, child) {
  const nested = relative(parent, child)
  return nested === '' || (!nested.startsWith('..') && !isAbsolute(nested))
}

/**
 * Validate profile name and containment under `<home>/profiles`.
 * Shared between `--cleanup-legacy` early branch and main install pipeline (BUG-950).
 * @param {string} profileName
 * @param {string} homePath
 * @returns {{ ok: true, profilesRoot: string, profileDir: string } | { ok: false, message: string }}
 */
export function validateProfileTarget(profileName, homePath) {
  if (!PROFILE_NAME.test(profileName)) {
    return {
      ok: false,
      message: `invalid profile name ${JSON.stringify(profileName)}; use letters, digits, dot, dash, underscore, starting with a letter or digit`,
    }
  }
  if (RESERVED_PROFILES.has(profileName)) {
    return { ok: false, message: `refusing shipped profile "${profileName}" — the product owns a custom profile` }
  }
  const profilesRoot = join(homePath, 'profiles')
  const profileDir = resolve(profilesRoot, profileName)
  if (!isInsideOrEqual(profilesRoot, profileDir) || profilesRoot === profileDir) {
    return { ok: false, message: `profile path escapes the home: ${profileDir}` }
  }
  try {
    if (lstatSync(profilesRoot).isSymbolicLink()) {
      return { ok: false, message: `refusing symlinked profiles root: ${profilesRoot}` }
    }
  } catch { /* absent */ }
  try {
    if (lstatSync(profileDir).isSymbolicLink()) {
      return { ok: false, message: `refusing symlinked profile directory: ${profileDir}` }
    }
  } catch { /* absent */ }
  return { ok: true, profilesRoot, profileDir }
}

const WIN_CMD_UNSAFE_RE = /[&|<>^%!"\r\n]/u

/**
 * Build a safe Windows spawn invocation (BUG-951):
 * - Direct `.js`/`.cjs`/`.mjs` entrypoints bypass `cmd.exe` completely (`shell: false`).
 * - `.cmd` shims strictly reject `cmd.exe` metacharacters (`&|<>^%!"\r\n`) in both command and args.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {string} [execPath]
 * @returns {{ command: string, args: string[], shell: boolean }}
 */
export function buildWindowsSpawnSpec(command, args, execPath = process.execPath) {
  const cmdStr = String(command)
  if (/\.(?:js|cjs|mjs)$/iu.test(cmdStr)) {
    return { command: execPath, args: [cmdStr, ...args.map(String)], shell: false }
  }
  if (WIN_CMD_UNSAFE_RE.test(cmdStr)) {
    throw new Error(`Refusing unsafe Windows command token: ${JSON.stringify(cmdStr)}`)
  }
  const quoted = args.map((argument) => {
    const s = String(argument)
    if (WIN_CMD_UNSAFE_RE.test(s)) {
      throw new Error(`Refusing unsafe Windows argument containing cmd.exe metacharacters: ${JSON.stringify(s)}`)
    }
    // Double trailing backslashes so cmd/CRT argv parsing never treats the closing quote as escaped.
    return `"${s.replace(/\\+$/u, '$&$&')}"`
  })
  return { command: cmdStr, args: quoted, shell: true }
}

/**
 * Atomically write `content` to `filePath` without following an existing symlink.
 * @param {string} filePath
 * @param {string} content
 */
function writePatchAtomically(filePath, content) {
  let isSymlink = false
  try { isSymlink = lstatSync(filePath).isSymbolicLink() } catch { /* absent */ }
  if (isSymlink) {
    throw new Error(`refusing to write symlinked profile patch at ${filePath}`)
  }
  const tmpPath = `${filePath}.${process.pid}.tmp`
  try {
    writeFileSync(tmpPath, content, { encoding: 'utf8', flag: 'w' })
    renameSync(tmpPath, filePath)
  } finally {
    if (existsSync(tmpPath)) rmSync(tmpPath, { force: true })
  }
}

/**
 * Detect whether any dependency map uses `workspace:` protocol specifiers.
 * @param {unknown} manifest
 * @returns {boolean}
 */
export function hasWorkspaceProtocol(manifest) {
  if (manifest === null || typeof manifest !== 'object') return false
  const rec = /** @type {Record<string, unknown>} */ (manifest)
  for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    const group = rec[field]
    if (group === null || typeof group !== 'object') continue
    for (const range of Object.values(group)) {
      if (typeof range === 'string' && range.trim().startsWith('workspace:')) return true
    }
  }
  return false
}

/**
 * Parse a recorded pid file (BUG-173): an empty or non-integer file is NOT pid 0 — `kill(0, 0)`
 * signals our own process group and always succeeds, which used to brick every start.
 * @param {string} raw
 * @returns {number | undefined}
 */
export function recordedPid(raw) {
  const pid = Number(String(raw).trim())
  return Number.isInteger(pid) && pid > 0 ? pid : undefined
}

/** Env var carrying the per-launch identity token into the detached dsh child (BUG-1027). */
export const INSTANCE_TOKEN_ENV = 'DSH_BOOTSTRAP_INSTANCE_TOKEN'

/**
 * Parse the identity-bearing part of `bootstrap.json` (BUG-1027). Only a record that carries both
 * a positive integer pid and a non-empty launch token can authorize `--stop` to signal a process;
 * anything else is treated as stale/unverified rather than as a reason to kill.
 * @param {string} raw
 * @returns {{ pid: number, instanceToken: string } | undefined}
 */
export function parseBootstrapState(raw) {
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const record = /** @type {Record<string, unknown>} */ (parsed)
  const pid = typeof record.pid === 'number' && Number.isInteger(record.pid) && record.pid > 0 ? record.pid : undefined
  const instanceToken = typeof record.instanceToken === 'string' && record.instanceToken !== '' ? record.instanceToken : undefined
  return pid !== undefined && instanceToken !== undefined ? { pid, instanceToken } : undefined
}

/**
 * True when a process environment block (NUL-separated from `/proc`, whitespace-separated from
 * `ps eww`) carries the exact per-launch token recorded for this instance.
 * @param {string} environ
 * @param {string} instanceToken
 * @returns {boolean}
 */
export function environmentCarriesInstanceToken(environ, instanceToken) {
  if (instanceToken === '') return false
  return environ.split(/[\0\s]+/u).includes(`${INSTANCE_TOKEN_ENV}=${instanceToken}`)
}

/**
 * Inspect an existing profile `package.json` without crashing on JSON primitives like `null`
 * or `[]` (BUG-207), returning whether it is corrupt, missing its linked tarball, foreign, or owned.
 * @param {string} raw
 * @param {(path: string) => boolean} [pathExists]
 * @returns {{ status: 'corrupt' | 'missing-tarball' | 'foreign' | 'owned', manifest?: Record<string, unknown> }}
 */
export function inspectProfileManifest(raw, pathExists = existsSync) {
  let manifest
  try {
    manifest = JSON.parse(raw)
  } catch {
    return { status: 'corrupt' }
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { status: 'corrupt' }
  }
  const recorded = manifest.dependencies?.['dsh-smart-assistant']
  const recordedPath = typeof recorded === 'string' && (recorded.startsWith('file:') || recorded.startsWith('link:'))
    ? recorded.slice(recorded.indexOf(':') + 1)
    : undefined
  if (recordedPath !== undefined && !pathExists(recordedPath)) {
    return { status: 'missing-tarball' }
  }
  const bundles = manifest.dsh?.profile?.bundles
  const owns = (Array.isArray(bundles) && bundles.includes('dsh-smart-assistant')) || recorded !== undefined
  return owns ? { status: 'owned', manifest } : { status: 'foreign', manifest }
}

/**
 * Remove retired or package-owned preset ids from the profile patch's `agent-preset-registry` row.
 *
 * - Default (`presetIds = OWNED_PRESET_IDS`, used by `--cleanup-legacy`): removes `assistant` and
 *   `cabinet-{general,external,sealed}` from `selectedDefault` / `default`.
 * - Upgrade mode (`presetIds = RETIRED_PRESET_IDS`, run during install/upgrade): strips only the
 *   retired V1 `assistant` id so upgrading an existing V1 profile smoothly falls back to the V2
 *   bundle default (`cabinet-general`) without hitting `agent-preset/not-found`.
 *
 * @param {string} text - Profile patch text.
 * @param {{ readonly presetIds?: readonly string[] }} [options]
 * @returns {{ text: string, action: 'none' | 'removed' }}
 */
export function stripPresetSelection(text, options = {}) {
  const targetIds = options.presetIds ?? OWNED_PRESET_IDS
  if (targetIds.length === 0) return { text, action: 'none' }
  const escaped = targetIds.map(id => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const lines = text.split('\n')
  const start = lines.findIndex(line => /^-\s+id:\s*agent-preset-registry\s*$/.test(line))
  if (start === -1) return { text, action: 'none' }
  let end = lines.findIndex((line, index) => index > start && /^-\s/.test(line))
  if (end === -1) end = lines.length
  const block = lines.slice(start, end)
  const configIndex = block.findIndex(line => /^\s+config:\s*$/.test(line))
  if (configIndex === -1) return { text, action: 'none' }
  /** @param {string} name */
  const stale = (name) => new RegExp(`^\\s+${name}:\\s*['"]?(?:${escaped})['"]?\\s*$`)
  const hits = block.map((line, index) => (stale('selectedDefault').test(line) || stale('default').test(line)) ? index : -1).filter(index => index !== -1)
  if (hits.length === 0) return { text, action: 'none' }
  for (const index of hits.reverse()) block.splice(index, 1)
  const hasOtherKey = block.slice(configIndex + 1).some(line => /^\s{4,}\S/.test(line))
  const next = [...lines.slice(0, start), ...(hasOtherKey ? block : []), ...lines.slice(end)]
  const joined = next.join('\n')
  return { text: text.endsWith('\n') && !joined.endsWith('\n') ? `${joined}\n` : joined, action: 'removed' }
}

async function main() {
// The installer ships as its own release asset (`_dist/bootstrap.mjs`, S5 2026-11-02), so it can no
// longer assume the package sits beside it: `--package <dir>` names the unpacked package it should
// install. Without the flag the historical layout (script inside the package root) still works.
const argvEarly = process.argv.slice(2)
/** @param {string} name */
const earlyValue = (name) => {
  const index = argvEarly.indexOf(name)
  return index === -1 ? undefined : argvEarly[index + 1]
}
// Standalone cleanup for the pre-0.2.0 profile block. This mode deliberately runs before any
// package/profile work: after `dsh plugin remove` the package is gone, but the installer asset
// still sits in the release directory and can remove the block it once wrote.
if (argvEarly.includes('--cleanup-legacy')) {
  const profile = earlyValue('--profile') ?? 'assistant'
  const home = resolve(earlyValue('--home') ?? join(homedir(), '.dsh-smart-assistant'))
  const validated = validateProfileTarget(profile, home)
  if (!validated.ok) {
    console.error(`bootstrap: ${validated.message}`)
    process.exit(2)
  }
  const patchPath = join(validated.profileDir, 'cordis.patch.yml')
  let patchIsSymlink = false
  try { patchIsSymlink = lstatSync(patchPath).isSymbolicLink() } catch { /* absent */ }
  if (patchIsSymlink) {
    console.error(`bootstrap: refusing symlinked profile patch at ${patchPath}`)
    process.exit(2)
  }
  if (!existsSync(patchPath)) {
    console.error(`bootstrap: no profile patch at ${patchPath}; pass --home/--profile or check the install path`)
    process.exit(2)
  }
  const result = stripLegacyPatchBlock(readFileSync(patchPath, 'utf8'))
  if (result.action === 'edited') {
    console.error(`bootstrap: ${patchPath} carries a marked block that does not match the exact legacy bytes; remove it by hand (README uninstall section)`)
    process.exit(1)
  }
  const selection = stripPresetSelection(result.text, { presetIds: OWNED_PRESET_IDS })
  if (result.action === 'none' && selection.action === 'none') {
    console.log(`bootstrap: no pre-0.2.0 default-preset block and no package-owned preset selection in ${patchPath}`)
    process.exit(0)
  }
  const patched = selection.text
  const hasRow = patched.split('\n').some(line => line.trim() !== '' && !line.trim().startsWith('#'))
  writePatchAtomically(patchPath, hasRow ? patched : `${patched.trimEnd()}${patched.trim() === '' ? '' : '\n'}[]\n`)
  if (result.action === 'removed') console.log(`bootstrap: removed the pre-0.2.0 default-preset block from ${patchPath}`)
  if (selection.action === 'removed') console.log(`bootstrap: removed package-owned preset selection (assistant / cabinet-*) from ${patchPath}`)
  process.exit(0)
}

const packageRoot = resolve(earlyValue('--package') ?? dirname(fileURLToPath(import.meta.url)))
let packageManifest
try {
  packageManifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'))
} catch {
  console.error(`bootstrap: no readable package.json under ${packageRoot} — pass --package <unpacked package dir> or run the copy that sits beside the package`)
  process.exit(2)
}
const isWindows = process.platform === 'win32'

/**
 * npm and the npm-installed `dsh` are `.cmd` shims on Windows; CreateProcess cannot launch them
 * directly. Shell mode resolves the shim, and every argument is quoted first so paths with
 * spaces survive. POSIX keeps the direct spawn (no shell, no quoting ambiguity). Windows with a
 * space-containing `--dsh` path is not claimed: use a PATH command or a wrapper.
 */
/**
 * @param {string} command
 * @param {readonly string[]} args
 * @param {import('node:child_process').SpawnSyncOptionsWithStringEncoding | import('node:child_process').SpawnSyncOptions} [options]
 */
function spawnToolSync(command, args, options = {}) {
  if (isWindows) {
    const spec = buildWindowsSpawnSpec(command, args)
    return spawnSync(spec.command, spec.args, { ...options, shell: spec.shell, windowsHide: true })
  }
  return spawnSync(command, [...args], options)
}

/**
 * @param {string} command
 * @param {readonly string[]} args
 * @param {import('node:child_process').SpawnOptions} [options]
 */
function spawnTool(command, args, options = {}) {
  if (isWindows) {
    const spec = buildWindowsSpawnSpec(command, args)
    return spawn(spec.command, spec.args, { ...options, shell: spec.shell, windowsHide: true })
  }
  return spawn(command, [...args], options)
}

/**
 * Terminate the detached tree: a POSIX process group, or Windows' taskkill /T.
 * @param {number} pid
 */
function terminateTree(pid) {
  if (isWindows) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  try {
    process.kill(-pid, 'SIGTERM')
  } catch {
    try { process.kill(pid, 'SIGTERM') } catch { /* already gone */ }
  }
}
const argv = process.argv.slice(2)
/** @param {string} name */
const option = (name) => {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}
/** @param {string} name */
const flag = (name) => argv.includes(name)
const usage = `usage:
  node bootstrap.mjs --workspace <dir> [--home <dir>] [--profile <name>] [--dsh <command>] [--offline]
  node bootstrap.mjs --product [--home <dir>] [--profile <name>] [--dsh <command>] [--offline]
  node bootstrap.mjs [--home <dir>] [--profile <name>] [--dsh <command>] [--offline]   # standalone
  node bootstrap.mjs --stop [--force] [--home <dir>] [--product]
  node bootstrap.mjs --no-start [--workspace <dir> | --product] [--home <dir>]`

if (flag('--help')) {
  console.log(usage)
  process.exit(0)
}

const stop = flag('--stop')
const noStart = flag('--no-start')
const requestedWorkspace = option('--workspace')
const product = flag('--product') || requestedWorkspace !== undefined
const daily = resolve(join(homedir(), '.dsh'))
const home = resolve(option('--home') ?? (product ? join(homedir(), '.dsh-smart-assistant') : join(dirname(packageRoot), 'assistant-data')))

if (product && home === daily) {
  console.error('bootstrap: warning: --home names the daily ~/.dsh; the product will share that home')
} else if (!product && home === daily) {
  console.error('bootstrap: refusing to use the daily ~/.dsh as a standalone home')
  process.exit(2)
}
if (home === resolve(homedir()) || dirname(home) === home) {
  console.error(`bootstrap: refusing to use ${home} as a home; choose a dedicated subdirectory`)
  process.exit(2)
}

// Compare real paths: a symlink outside the package can still point into it. If the home does
// not exist yet, resolve its nearest existing ancestor and append the missing tail.
/** @param {string} target */
function realPathOf(target) {
  let probe = resolve(target)
  /** @type {string[]} */
  const tail = []
  while (!existsSync(probe)) {
    tail.unshift(basename(probe))
    probe = dirname(probe)
  }
  return join(realpathSync(probe), ...tail)
}
// The data root is never inside the package: an upgrade replaces that directory, and a handoff
// copy of the agent directory must stay clean.
const insidePackage = relative(realpathSync(packageRoot), realPathOf(home))
if (insidePackage === '' || (!insidePackage.startsWith('..') && !isAbsolute(insidePackage))) {
  console.error(`bootstrap: home must be outside the package directory (${packageRoot})`)
  process.exit(2)
}

const profile = option('--profile') ?? (product ? 'assistant' : 'assistant-standalone')
const profilesRoot = join(home, 'profiles')
const profileDir = resolve(profilesRoot, profile)

if (!stop) {
  const validated = validateProfileTarget(profile, home)
  if (!validated.ok) {
    console.error(`bootstrap: ${validated.message}`)
    process.exit(2)
  }
}

const dsh = option('--dsh') ?? 'dsh'
const legacyWorkspace = join(home, 'workspace')
const pidFile = join(home, 'bootstrap.pid')
const stateFile = join(home, 'bootstrap.json')
const logFile = join(home, 'logs', 'bootstrap.log')

/**
 * The first pnpm release whose profile settings (`nodeLinker`, `autoInstallPeers`) are read from
 * `pnpm-workspace.yaml`. Older releases either refuse to add to the workspace root or silently
 * install an isolated tree, so the profile needs this floor.
 */
const MIN_PNPM = [10, 6, 0]

/**
 * Read a tool's `--version`; undefined when the executable is missing or does not answer.
 * @param {string} command
 */
function toolVersion(command) {
  const result = spawnToolSync(command, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (result.error !== undefined || result.status !== 0) return undefined
  return String(result.stdout ?? '').trim()
}

/**
 * Parse the numeric prefix of a version string; undefined when it has no `major.minor.patch`.
 * @param {string} text
 * @returns {readonly [number, number, number] | undefined}
 */
function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(text.trim())
  return match === null ? undefined : [Number(match[1]), Number(match[2]), Number(match[3])]
}

/**
 * True when `version` is at least `minimum`, comparing the numeric triple.
 * @param {readonly number[]} version
 * @param {readonly number[]} minimum
 */
function versionAtLeast(version, minimum) {
  for (let index = 0; index < minimum.length; index += 1) {
    const a = version[index] ?? 0
    const b = minimum[index] ?? 0
    if (a !== b) return a > b
  }
  return true
}

if (!stop) {
  const requiredNodeRange = typeof packageManifest?.engines?.node === 'string' && packageManifest.engines.node.trim() !== ''
    ? packageManifest.engines.node.trim()
    : DEFAULT_NODE_RANGE
  const nodeFloor = checkNodeFloor(process.versions.node, requiredNodeRange)
  if (!nodeFloor.ok) fail(nodeFloor.message ?? `Node.js matching ${requiredNodeRange} is required`)
  const pnpmVersion = toolVersion('pnpm')
  if (pnpmVersion === undefined) {
    fail('pnpm was not found on PATH; install pnpm >= 10.6.0 (or enable corepack) and retry')
  }
  const parsed = parseVersion(pnpmVersion)
  if (parsed === undefined || !versionAtLeast(parsed, MIN_PNPM)) {
    fail(`pnpm ${pnpmVersion} is too old; this profile needs pnpm >= 10.6.0. Older pnpm fails with ERR_PNPM_ADDING_TO_ROOT or ignores the profile linker settings.`)
  }
  if (toolVersion('npm') === undefined) {
    fail("Node's npm was not found on PATH; bootstrap uses it to pack this directory before installing")
  }
}

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(`bootstrap: ${message}`)
  process.exit(1)
}

/**
 * Validate the workspace the product will bind. The host row re-validates with the shipped pure
 * policy; this pre-check keeps a bad path from creating a home/profile first.
 * @param {string} input - Absolute or resolvable user directory.
 * @returns {string} canonical directory.
 */
function validateWorkspace(input) {
  if (typeof input !== 'string' || input.trim() === '') fail('--workspace needs a directory')
  const requested = resolve(input)
  let info
  try {
    info = statSync(requested)
  } catch {
    fail(`workspace directory does not exist: ${requested}`)
  }
  if (!info.isDirectory()) fail(`workspace path is not a directory: ${requested}`)
  const canonical = realpathSync(requested)
  if (canonical === parse(canonical).root) fail('the filesystem root is not a product workspace')
  const userHome = realpathSync(homedir())
  if (canonical === userHome) fail('the user home directory is not a product workspace')
  if (isInsideOrEqual(realPathOf(home), canonical)) {
    fail('a workspace inside the product home would mix data planes')
  }
  if (isInsideOrEqual(realpathSync(packageRoot), canonical)) {
    fail('the installed package directory is not a product workspace')
  }
  try {
    accessSync(requested, fsConstants.R_OK | fsConstants.W_OK)
  } catch {
    fail(`workspace directory is not readable and writable: ${requested}`)
  }
  return canonical
}

/** Validate `--workspace` before the home exists; the product row owns persistence. */
const providedWorkspace = requestedWorkspace === undefined ? undefined : validateWorkspace(requestedWorkspace)

/** @param {number} pid */
function processAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'EPERM'
  }
}

/**
 * Read another process's environment block when the OS allows it: `/proc/<pid>/environ` on Linux,
 * `ps eww` on macOS/BSD. Returns undefined when the platform/OS refuses, so the caller can fall
 * back to a weaker handle-based identity rather than treating "unreadable" as "matched".
 * @param {number} pid
 * @returns {string | undefined}
 */
function readProcessEnvironment(pid) {
  if (isWindows) return undefined
  if (process.platform === 'linux') {
    try {
      return readFileSync(`/proc/${pid}/environ`, 'utf8')
    } catch {
      return undefined
    }
  }
  const result = spawnToolSync('ps', ['eww', '-p', String(pid)], { encoding: 'utf8', timeout: 5_000, maxBuffer: 1024 * 1024 })
  if (result.error !== undefined || result.status !== 0) return undefined
  return String(result.stdout ?? '')
}

/**
 * Weaker identity used when the environment cannot be read: the detached child owns this home's
 * bootstrap log as its stdout/stderr, so a live pid that still holds that file open is ours.
 * @param {number} pid
 * @returns {boolean}
 */
function processHoldsBootstrapLog(pid) {
  if (isWindows) return false
  let canonicalLog = logFile
  try {
    canonicalLog = realpathSync(logFile)
  } catch { /* the log is written at startup; a missing file just means "no match" */ }
  const matchesLog = (/** @type {string} */ path) => path === logFile || path === canonicalLog
  if (process.platform === 'linux') {
    try {
      for (const entry of readdirSync(`/proc/${pid}/fd`)) {
        try {
          if (matchesLog(readlinkSync(`/proc/${pid}/fd/${entry}`))) return true
        } catch { /* fd closed while scanning */ }
      }
    } catch { /* unreadable /proc */ }
    return false
  }
  const result = spawnToolSync('lsof', ['-p', String(pid), '-Fn'], { encoding: 'utf8', timeout: 5_000, maxBuffer: 1024 * 1024 })
  if (result.error !== undefined || result.status !== 0) return false
  return String(result.stdout ?? '').split('\n').some(line => line.startsWith('n') && matchesLog(line.slice(1)))
}

/**
 * Windows cannot expose another process's environment (`/proc` and `ps eww` do not exist). Fall
 * back to the process command line: our detached child always carries this profile's
 * `--profile <name> --port 0 --no-open` invocation. This keeps `--stop` working on Windows while
 * still refusing an unrelated PID (review F1).
 * @param {number} pid
 * @returns {boolean}
 */
function windowsCommandLineLooksLikeOurInstance(pid) {
  if (!isWindows) return false
  const script = `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`
  const result = spawnToolSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    timeout: 5_000,
    maxBuffer: 1024 * 1024,
  })
  if (result.error !== undefined || result.status !== 0) return false
  const commandLine = String(result.stdout ?? '')
  return commandLine.includes('--profile') && commandLine.includes(profile)
    && commandLine.includes('--port') && commandLine.includes('--no-open')
}

/** Read the recorded launch identity; undefined when the state file is absent or malformed. */
function readRecordedState() {
  if (!existsSync(stateFile)) return undefined
  try {
    return parseBootstrapState(readFileSync(stateFile, 'utf8'))
  } catch {
    return undefined
  }
}

/**
 * True when the recorded pid is alive AND provably the instance this home launched (BUG-1027):
 * the per-launch token in its environment, or (when the OS will not expose the environment) the
 * home's bootstrap log held open by that pid. A reused PID matches neither and is never signalled.
 * @param {number} pid
 * @returns {boolean}
 */
function recordedInstanceMatches(pid) {
  if (!processAlive(pid)) return false
  const state = readRecordedState()
  if (state === undefined || state.pid !== pid) return false
  const environ = readProcessEnvironment(pid)
  if (environ !== undefined) return environmentCarriesInstanceToken(environ, state.instanceToken)
  // On Windows the environment block is not readable; use the command line (profile + port args).
  if (isWindows) return windowsCommandLineLooksLikeOurInstance(pid)
  return processHoldsBootstrapLog(pid)
}

/** A launch token in a URL is a secret; logs and error tails carry its redacted form. */
const URL_TOKEN = /(\?token=)[A-Za-z0-9_-]+/g

/** @param {string} text */
function redactToken(text) {
  return text.replace(URL_TOKEN, '$1[redacted]')
}

/**
 * Rewrite the log with the launch token redacted. Called on success and on every failure path:
 * a failed boot must not leave a live-token log behind for a support thread to copy.
 */
function redactLogFile() {
  try {
    if (!existsSync(logFile)) return
    const text = readFileSync(logFile, 'utf8')
    const redacted = redactToken(text)
    if (redacted !== text) writeFileSync(logFile, redacted, { encoding: 'utf8', mode: 0o600 })
  } catch { /* the log is best-effort; the failure being reported is the real one */ }
}

async function stopInstance() {
  if (!existsSync(pidFile)) {
    console.log(`bootstrap: no running instance recorded at ${pidFile}`)
    return
  }
  const pid = recordedPid(readFileSync(pidFile, 'utf8'))
  if (pid === undefined) {
    // BUG-173: an empty/corrupt pid file is exactly what --stop has to clean up.
    rmSync(pidFile, { force: true })
    rmSync(stateFile, { force: true })
    console.log(`bootstrap: removed invalid pid file ${pidFile}`)
    return
  }
  if (flag('--force')) {
    console.log(`bootstrap: --force skips instance identity verification for pid ${pid}`)
  } else if (!recordedInstanceMatches(pid)) {
    // BUG-1027: a live pid can be a recycled PID unrelated to this home. Never signal it; drop
    // the stale record so the next start is not blocked by it either.
    rmSync(pidFile, { force: true })
    rmSync(stateFile, { force: true })
    if (processAlive(pid)) {
      console.log(`bootstrap: pid ${pid} is not the recorded instance (stale pid file); not signalling it`)
    } else {
      console.log(`bootstrap: removed stale pid file ${pidFile} (process ${pid} is no longer running)`)
    }
    return
  }
  terminateTree(pid)
  // Do not hand the home to the next instance while the old one still owns data locks.
  for (let attempt = 0; attempt < 50 && processAlive(pid); attempt += 1) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  if (processAlive(pid)) fail(`process ${pid} did not exit within 5s after SIGTERM; run with --stop again or inspect it`)
  rmSync(pidFile, { force: true })
  rmSync(stateFile, { force: true })
  console.log(`bootstrap: stopped process group ${pid}`)
}

if (stop) {
  await stopInstance()
  process.exit(0)
}

try {
  mkdirSync(home, { recursive: true, mode: 0o700 })
} catch (error) {
  fail(`cannot create home ${home}: ${error instanceof Error ? error.message : String(error)}`)
}
// Product mode without --workspace is valid: the product row shows the first-run chooser and
// persists the chosen directory in the profile Config. The launcher only supplies a one-shot
// override; it never writes the binding.
const workspace = product ? (providedWorkspace ?? home) : legacyWorkspace
if (!product) mkdirSync(workspace, { recursive: true, mode: 0o700 })
mkdirSync(join(home, 'tmp'), { recursive: true, mode: 0o700 })
mkdirSync(join(home, 'agents-home'), { recursive: true, mode: 0o700 })
mkdirSync(join(home, 'logs'), { recursive: true, mode: 0o700 })

const env = {
  ...process.env,
  DSH_HOME: home,
  DSH_AGENTS_HOME: join(home, 'agents-home'),
  DSH_TELEMETRY_DISABLED: process.env.DSH_TELEMETRY_DISABLED ?? '1',
  TMPDIR: join(home, 'tmp'),
  TMP: join(home, 'tmp'),
  TEMP: join(home, 'tmp'),
  ...(product && providedWorkspace !== undefined ? { ASSISTANT_WORKSPACE: providedWorkspace } : {}),
  ...(flag('--offline') ? { npm_config_offline: 'true', pnpm_config_offline: 'true' } : {}),
}

/**
 * @param {readonly string[]} args
 * @param {string} label
 */
function runDsh(args, label) {
  const result = spawnToolSync(dsh, args, { cwd: workspace, env, encoding: 'utf8', timeout: 180_000 })
  if (result.error !== undefined) fail(`${label}: cannot run ${dsh}: ${result.error.message}`)
  if (result.status !== 0) {
    const detail = `${String(result.stderr ?? '')}${String(result.stdout ?? '')}`.trim().split('\n').slice(-8).join('\n')
    fail(`${label} failed (exit ${String(result.status)}):\n${detail}`)
  }
  return String(result.stdout ?? '')
}

console.log(`bootstrap: mode ${product ? 'product' : 'standalone'}`)
console.log(`bootstrap: home ${home}`)
console.log(`bootstrap: profile ${profile}; dsh ${dsh}`)
console.log(`bootstrap: workspace ${providedWorkspace ?? (product ? 'unbound (the product will ask)' : workspace)}`)
const profileManifestPath = join(profileDir, 'package.json')
let profileExisted = existsSync(profileManifestPath)
if (profileExisted) {
  // A moved home leaves the profile manifest pointing at the old absolute tarball path, and a
  // truncated/primitive JSON value like `null` is not a usable object manifest (BUG-207).
  const check = inspectProfileManifest(readFileSync(profileManifestPath, 'utf8'))
  if (check.status === 'corrupt' || check.status === 'missing-tarball') {
    // Never rm -rf a profile: it also owns the documented hand-edit cordis.patch.yml and config.
    const quarantine = `${profileDir}.corrupt-${new Date().toISOString().replace(/[:.]/gu, '-')}`
    console.log(`bootstrap: profile manifest is ${check.status === 'corrupt' ? 'corrupt' : 'pointing at a missing tarball'}; quarantining the whole profile to ${quarantine} before recreating it`)
    renameSync(profileDir, quarantine)
    profileExisted = false
  } else if (check.status === 'foreign') {
    fail(`profile "${profile}" exists but is not owned by dsh-smart-assistant; choose another --profile or remove it`)
  }
}
if (!existsSync(profileManifestPath)) {
  console.log('bootstrap: creating the profile from the shipped web template')
  runDsh(['--profile', profile, '--from-default-profile', 'web', '--dump-config'], 'create profile')
}

const installedManifestPath = join(profileDir, 'node_modules', 'dsh-smart-assistant', 'package.json')
let installedVersion
try {
  installedVersion = JSON.parse(readFileSync(installedManifestPath, 'utf8')).version
} catch {
  installedVersion = undefined
}
const needInstall = installedVersion !== packageManifest.version
if (needInstall) {
  console.log(`bootstrap: packing this directory and installing the tarball (${installedVersion ?? 'not installed'} → ${packageManifest.version})`)
  // `dsh plugin add <directory>` installs a link, and pnpm does not install a linked
  // package's dependencies into the profile. Outside a repo checkout the ONLY runtime
  // dependency (`yaml`) is then missing. Pack first, install the tarball, so the profile
  // owns the dependency closure and `--offline` has something concrete to resolve.
  const packDir = join(home, '.bootstrap')
  mkdirSync(packDir, { recursive: true })
  const usePnpmPack = hasWorkspaceProtocol(packageManifest)
  const packCmd = usePnpmPack ? 'pnpm' : 'npm'
  const packArgs = usePnpmPack
    ? ['pack', '--pack-destination', packDir]
    : ['pack', '--ignore-scripts', '--silent', '--cache', join(packDir, 'npm-cache'), '--pack-destination', packDir]
  const packed = spawnToolSync(packCmd, packArgs, { cwd: packageRoot, encoding: 'utf8' })
  if (packed.error !== undefined) fail(`cannot pack ${packageRoot}: ${packed.error.message} (${packCmd} is required)`)
  if (packed.status !== 0) fail(`${packCmd} pack failed (exit ${String(packed.status)}): ${String(packed.stderr ?? '').trim().slice(-400)}`)
  const packedOut = String(packed.stdout ?? '').trim().split('\n').filter(Boolean).pop() ?? ''
  const tarball = isAbsolute(packedOut) ? packedOut : join(packDir, packedOut)
  if (!existsSync(tarball)) fail(`${packCmd} pack produced no tarball under ${packDir}`)
  runDsh(['plugin', '--profile', profile, 'add', tarball, ...(flag('--offline') ? ['--offline'] : [])], 'install package')
  // Keep the tarball: the profile manifest records it as the dependency's file: source. Removing
  // it leaves a manifest that a later `dsh plugin`/pnpm repair cannot resolve. Drop only the
  // private npm cache used for packing.
  rmSync(join(packDir, 'npm-cache'), { recursive: true, force: true })
} else {
  console.log(`bootstrap: install is current (${installedVersion})`)
}

// The default preset is NOT written here any more (2026-11-02, bundle-first). It ships in the
// bundle patch (`- id: agent-preset-registry` in patches/cabinet-core.patch.yml), so every install channel —
// the Plugins page, `dsh plugin add`, the market — delivers the product without a second profile
// writer. This installer therefore only builds the profile, installs the tarball, verifies, and
// launches; if the composition does not already default to the product, that is a packaging bug
// worth failing on rather than papering over with a hand-written profile patch.
const patchPath = join(profileDir, 'cordis.patch.yml')
const currentPatch = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : ''
const legacy = stripLegacyPatchBlock(currentPatch)
if (legacy.action === 'edited') {
  fail('bootstrap: the profile patch carries a marked pre-0.2.0 block that does not match the exact legacy bytes; remove it by hand (see README)')
}
const retiredSelection = stripPresetSelection(legacy.text, { presetIds: RETIRED_PRESET_IDS })
if (legacy.action === 'removed' || retiredSelection.action === 'removed') {
  const cleaned = retiredSelection.text
  const hasRow = cleaned.split('\n').some(line => line.trim() !== '' && !line.trim().startsWith('#'))
  writePatchAtomically(patchPath, hasRow ? cleaned : `${cleaned.trimEnd()}${cleaned.trim() === '' ? '' : '\n'}[]\n`)
  if (legacy.action === 'removed') console.log('bootstrap: removed the pre-0.2.0 default-preset block; the bundle patch owns the default now')
  if (retiredSelection.action === 'removed') console.log('bootstrap: stripped retired V1 "assistant" preset selection so V2 default (cabinet-general) applies cleanly')
}

const dump = runDsh(['--profile', profile, '--dump-config'], 'verify composition')
if (!dump.includes('cabinet-host')) fail('the profile dump has no cabinet-host row; rebuild/reinstall this package')
if (!dump.includes('cabinet-roster')) fail('the profile dump has no cabinet-roster row; rebuild/reinstall this package')
if (!dump.includes('preset-cabinet-general')) fail('the profile dump has no preset-cabinet-general row')
if (!/default:\s*cabinet-general/.test(dump)) {
  fail('the profile default is not cabinet-general; this package\'s bundle patch should set it — reinstall the package instead of patching the profile by hand')
}

if (noStart) {
  console.log(`bootstrap: profile ready (--no-start); not starting the web server`)
  process.exit(0)
}

if (existsSync(pidFile)) {
  const old = recordedPid(readFileSync(pidFile, 'utf8'))
  if (old !== undefined && recordedInstanceMatches(old)) {
    fail(`another instance is already recorded at ${pidFile}; run --stop first`)
  }
  rmSync(pidFile, { force: true })
  rmSync(stateFile, { force: true })
}

// Reset the log on every start: URL discovery reads the whole file, and an append-only log made
// the previous instance's URL match first after a stop/restart. The file carries the launch
// token until it is redacted below, so it is owner-only from the first byte.
writeFileSync(logFile, '', { encoding: 'utf8', mode: 0o600 })
chmodSync(logFile, 0o600)
const logFd = openSync(logFile, 'a')
const instanceToken = randomBytes(16).toString('hex')
const child = spawnTool(dsh, ['--profile', profile, '--port', '0', '--no-open'], {
  cwd: workspace,
  env: { ...env, [INSTANCE_TOKEN_ENV]: instanceToken },
  detached: true,
  stdio: ['ignore', logFd, logFd],
})
closeSync(logFd)
if (child.pid === undefined) fail('the dsh process did not start')
child.unref()
writeFileSync(pidFile, `${child.pid}\n`, { encoding: 'utf8', mode: 0o600 })
chmodSync(pidFile, 0o600)

const deadline = Date.now() + 90_000
let url
while (Date.now() < deadline) {
  const text = existsSync(logFile) ? readFileSync(logFile, 'utf8') : ''
  url = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/.exec(text)?.[0]
  if (url !== undefined) break
  try {
    if (child.pid === undefined) throw new Error('spawned dsh has no pid')
    process.kill(child.pid, 0)
  } catch {
    redactLogFile()
    rmSync(pidFile, { force: true })
    fail(`the dsh process exited before printing a URL; log tail:\n${redactToken(text).split('\n').slice(-12).join('\n')}`)
  }
  await new Promise(resolve => setTimeout(resolve, 500))
}
if (url === undefined) {
  redactLogFile()
  // BUG-173: a wedged child must not keep the home locked behind a pid file.
  if (child.pid !== undefined) {
    try { process.kill(-child.pid, 'SIGTERM') } catch { try { process.kill(child.pid, 'SIGTERM') } catch { /* gone */ } }
  }
  rmSync(pidFile, { force: true })
  fail(`no URL within 90s; see ${logFile}`)
}

// The URL is needed once to hand the address to the owner (and to the stop/restart path); the
// log is not. Redact it in place so a log copied into a support thread carries no live token.
redactLogFile()

writeFileSync(stateFile, `${JSON.stringify({ pid: child.pid, url, profile, home, mode: product ? 'product' : 'standalone', startedAt: new Date().toISOString(), instanceToken }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
chmodSync(stateFile, 0o600)
console.log('')
console.log(`✅ ${product ? 'product' : 'standalone'} instance ready`)
console.log(`   ${url}`)
console.log(`   home: ${home}`)
console.log(`   workspace: ${providedWorkspace ?? (product ? 'unbound (choose in the product first screen)' : workspace)}`)
console.log(`   logs: ${logFile}`)
console.log(`   stop: node bootstrap.mjs --stop --home ${home}${product ? ' --product' : ''}`)
console.log('   model: configure the provider in the Web UI if this home has no credential yet')
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
