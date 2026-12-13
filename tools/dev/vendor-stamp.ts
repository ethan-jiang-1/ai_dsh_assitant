#!/usr/bin/env node
/**
 * Content-addressed build stamp for `vendor/dsh` artifacts (`runtime/state/vendor-artifacts.stamp.json`).
 *
 * Why this exists: mtime comparisons against `vendor/UPSTREAM.md` break whenever `actions/checkout`
 * runs after `actions/cache` or git resets checkout timestamps, causing `tools/dev/prepare.sh` to
 * discard a freshly restored cache and `tools/dev/launch-mode.ts` to silently fall back to source
 * mode. This stamp binds the prepared tree to the five inputs that determine its bytes:
 * `vendorSha`, `vendorLockSha256`, `platform`, `arch`, and `nodeMajor`.
 *
 * Lives in `tools/dev/` (operate) rather than `checks/` (judge), and writes ONLY under
 * `runtime/state/` so `vendor/dsh/` remains strictly read-only and `pnpm sweep` never deletes it.
 *
 * Usage:
 *   node tools/dev/vendor-stamp.ts --check [--root <repoRoot>]
 *   node tools/dev/vendor-stamp.ts --check-lock [--root <repoRoot>]
 *   node tools/dev/vendor-stamp.ts --write [--root <repoRoot>]
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface VendorArtifactsStamp {
  readonly schemaVersion: 1
  readonly vendorSha: string
  readonly vendorLockSha256: string
  readonly platform: string
  readonly arch: string
  readonly nodeMajor: number
}

export type VendorStampIdentity = Omit<VendorArtifactsStamp, 'schemaVersion'>

const SHA1_RE = /^[0-9a-f]{40}$/
const SHA256_RE = /^[0-9a-f]{64}$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Path to the content-addressed vendor artifact stamp inside `runtime/state/`. */
export function stampPath(repoRoot: string): string {
  return join(repoRoot, 'runtime', 'state', 'vendor-artifacts.stamp.json')
}

/** Parse and validate a serialized vendor artifact stamp; returns `undefined` on corruption or schema drift. */
export function parseVendorStamp(raw: string): VendorArtifactsStamp | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (!isRecord(parsed)) return undefined
  if (parsed.schemaVersion !== 1) return undefined
  if (typeof parsed.vendorSha !== 'string' || !SHA1_RE.test(parsed.vendorSha)) return undefined
  if (typeof parsed.vendorLockSha256 !== 'string' || !SHA256_RE.test(parsed.vendorLockSha256)) return undefined
  if (typeof parsed.platform !== 'string' || parsed.platform === '') return undefined
  if (typeof parsed.arch !== 'string' || parsed.arch === '') return undefined
  if (typeof parsed.nodeMajor !== 'number' || !Number.isInteger(parsed.nodeMajor) || parsed.nodeMajor <= 0) {
    return undefined
  }
  return {
    schemaVersion: 1,
    vendorSha: parsed.vendorSha,
    vendorLockSha256: parsed.vendorLockSha256,
    platform: parsed.platform,
    arch: parsed.arch,
    nodeMajor: parsed.nodeMajor,
  }
}

/** Read and validate the current stamp from `runtime/state/vendor-artifacts.stamp.json`. */
export function readVendorStamp(repoRoot: string): VendorArtifactsStamp | undefined {
  const file = stampPath(repoRoot)
  if (!existsSync(file)) return undefined
  try {
    return parseVendorStamp(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

/** Compute the SHA-256 hex digest of `vendorRoot/pnpm-lock.yaml`, or `undefined` when absent. */
export function computeVendorLockSha256(vendorRoot: string): string | undefined {
  const lockPath = join(vendorRoot, 'pnpm-lock.yaml')
  if (!existsSync(lockPath)) return undefined
  return createHash('sha256').update(readFileSync(lockPath)).digest('hex')
}

/** Resolve the running host + pinned `vendor/dsh` identity used to key and validate the stamp. */
export function currentVendorIdentity(
  repoRoot: string,
  overrides: Partial<VendorStampIdentity> = {},
): VendorStampIdentity | undefined {
  const vendorRoot = join(repoRoot, 'vendor', 'dsh')
  let vendorSha = overrides.vendorSha
  if (vendorSha === undefined) {
    try {
      vendorSha = execFileSync('git', ['-C', vendorRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
    } catch {
      return undefined
    }
  }
  if (!SHA1_RE.test(vendorSha)) return undefined

  const vendorLockSha256 = overrides.vendorLockSha256 ?? computeVendorLockSha256(vendorRoot)
  if (vendorLockSha256 === undefined || !SHA256_RE.test(vendorLockSha256)) return undefined

  const platform = overrides.platform ?? process.platform
  const arch = overrides.arch ?? process.arch
  const nodeMajor = overrides.nodeMajor ?? Number(process.versions.node.split('.')[0])
  if (platform === '' || arch === '' || !Number.isInteger(nodeMajor) || nodeMajor <= 0) return undefined

  return { vendorSha, vendorLockSha256, platform, arch, nodeMajor }
}

/** True iff `stamp` exists and matches every field of `expected`. */
export function isStampCurrent(
  stamp: VendorArtifactsStamp | undefined,
  expected: VendorStampIdentity,
): boolean {
  if (stamp === undefined) return false
  return (
    stamp.vendorSha === expected.vendorSha
    && stamp.vendorLockSha256 === expected.vendorLockSha256
    && stamp.platform === expected.platform
    && stamp.arch === expected.arch
    && stamp.nodeMajor === expected.nodeMajor
  )
}

/** Persist the content-addressed stamp to `runtime/state/vendor-artifacts.stamp.json`. */
export function writeVendorStamp(repoRoot: string, identity: VendorStampIdentity): void {
  const file = stampPath(repoRoot)
  mkdirSync(dirname(file), { recursive: true })
  const payload: VendorArtifactsStamp = { schemaVersion: 1, ...identity }
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

function parseRootFlag(argv: readonly string[], defaultRoot: string): string {
  const idx = argv.indexOf('--root')
  if (idx < 0) return defaultRoot
  const value = argv[idx + 1]
  if (value === undefined || value.startsWith('--')) {
    throw new Error('vendor-stamp: --root requires a directory path')
  }
  return resolve(value)
}

function main(): void {
  const argv = process.argv.slice(2)
  const defaultRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  let root: string
  try {
    root = parseRootFlag(argv, defaultRoot)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(2)
  }

  const check = argv.includes('--check')
  const checkLock = argv.includes('--check-lock')
  const write = argv.includes('--write')
  const modeCount = [check, checkLock, write].filter(Boolean).length
  if (modeCount !== 1) {
    console.error('usage: node tools/dev/vendor-stamp.ts <--check | --check-lock | --write> [--root <repoRoot>]')
    process.exit(2)
  }

  if (checkLock) {
    const lockSha = computeVendorLockSha256(join(root, 'vendor', 'dsh'))
    if (lockSha === undefined) process.exit(1)
    const file = stampPath(root)
    if (!existsSync(file)) process.exit(0)
    const stamp = readVendorStamp(root)
    process.exit(stamp !== undefined && stamp.vendorLockSha256 === lockSha ? 0 : 1)
  }

  const identity = currentVendorIdentity(root)
  if (identity === undefined) {
    console.error('vendor-stamp: cannot resolve pinned vendor/dsh identity (HEAD or pnpm-lock.yaml missing)')
    process.exit(1)
  }

  if (check) {
    process.exit(isStampCurrent(readVendorStamp(root), identity) ? 0 : 1)
  }

  writeVendorStamp(root, identity)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
