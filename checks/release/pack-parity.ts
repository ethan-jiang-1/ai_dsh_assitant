#!/usr/bin/env node
/**
 * Prove that `pnpm pack` (canonical published tarball) and `npm pack` produce the same
 * package file inventory and identical file bytes for every non-manifest artifact.
 *
 * `pnpm pack` rewrites `workspace:^` peerDependencies into concrete semver ranges while `npm pack`
 * leaves `workspace:*` untouched; therefore `package.json` is compared semantically (matching
 * metadata/exports/engines/dependencies/peer keys, plus concrete resolved ranges on `pnpm pack`).
 * The npm probe explicitly bypasses the prepack guard; it is the only caller allowed to do so.
 *
 * Usage: pnpm exec tsx checks/release/pack-parity.ts [--keep]
 * Exit 0 = content and normalized manifest parity hold; 1 = difference printed.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { mkTmpDir, tmpDir } from '../../tools/dev/tmp.ts'
import {
  createSmokeReporter,
  parseSmokeCliArgs,
  readJsonFile,
  runSpawn,
} from './smoke-helpers.ts'

const { packageDir, keep } = parseSmokeCliArgs(import.meta.url)
const root = mkTmpDir('release/pack-parity', 'run-')
const reporter = createSmokeReporter('pack-parity')

function listFiles(dir: string, prefix = ''): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const entryPath = join(dir, name)
    const rel = prefix === '' ? name : `${prefix}/${name}`
    if (statSync(entryPath).isDirectory()) out.push(...listFiles(entryPath, rel))
    else out.push(rel)
  }
  return out.sort()
}

function hashTree(dir: string): Map<string, string> {
  return new Map(listFiles(dir).map(rel => [rel, createHash('sha256').update(readFileSync(join(dir, rel))).digest('hex')]))
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const sorted = Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]]))
    return JSON.stringify(sorted)
  }
  return JSON.stringify(value)
}

try {
  const pnpmDir = join(root, 'pnpm')
  const npmDir = join(root, 'npm')
  mkdirSync(pnpmDir, { recursive: true })
  mkdirSync(npmDir, { recursive: true })
  const pnpmPack = runSpawn('pnpm', ['pack', '--pack-destination', pnpmDir], { cwd: packageDir })
  const npmPack = runSpawn('npm', ['pack', '--pack-destination', npmDir, '--cache', tmpDir('npm-cache')], {
    cwd: packageDir,
    env: { ...process.env, DSH_ALLOW_NPM_PACK: '1' },
  })
  if (pnpmPack.status !== 0) reporter.fail(`pnpm pack failed: ${pnpmPack.stderr.trim().slice(0, 300)}`)
  if (npmPack.status !== 0) reporter.fail(`npm pack failed: ${npmPack.stderr.trim().slice(0, 300)}`)

  const pnpmTar = readdirSync(pnpmDir).find(name => name.endsWith('.tgz'))
  const npmTar = readdirSync(npmDir).find(name => name.endsWith('.tgz'))
  if (pnpmTar === undefined) reporter.fail('pnpm pack produced no tarball')
  if (npmTar === undefined) reporter.fail('npm pack produced no tarball')
  if (pnpmTar !== undefined && npmTar !== undefined) {
    const pnpmTree = join(root, 'pnpm-tree')
    const npmTree = join(root, 'npm-tree')
    mkdirSync(pnpmTree, { recursive: true })
    mkdirSync(npmTree, { recursive: true })
    const pnpmUnpack = runSpawn('tar', ['-xzf', join(pnpmDir, pnpmTar), '-C', pnpmTree], { cwd: root })
    const npmUnpack = runSpawn('tar', ['-xzf', join(npmDir, npmTar), '-C', npmTree], { cwd: root })
    if (pnpmUnpack.status !== 0) reporter.fail('cannot unpack pnpm tarball')
    if (npmUnpack.status !== 0) reporter.fail('cannot unpack npm tarball')
    const a = hashTree(join(pnpmTree, 'package'))
    const b = hashTree(join(npmTree, 'package'))
    const names = new Set([...a.keys(), ...b.keys()])
    let differences = 0
    for (const name of [...names].sort()) {
      if (name === 'package.json') {
        if (!a.has(name) || !b.has(name)) {
          differences += 1
          reporter.fail(`package.json: pnpm=${a.get(name) ?? '(missing)'} npm=${b.get(name) ?? '(missing)'}`)
        }
        continue
      }
      if (a.get(name) !== b.get(name)) {
        differences += 1
        reporter.fail(`${name}: pnpm=${a.get(name) ?? '(missing)'} npm=${b.get(name) ?? '(missing)'}`)
      }
    }

    const pnpmPkg = readJsonFile(join(pnpmTree, 'package', 'package.json')) as Record<string, unknown>
    const npmPkg = readJsonFile(join(npmTree, 'package', 'package.json')) as Record<string, unknown>
    for (const key of ['name', 'version', 'main', 'types', 'exports', 'files', 'dsh', 'engines', 'dependencies']) {
      if (stableJson(pnpmPkg[key]) !== stableJson(npmPkg[key])) {
        differences += 1
        reporter.fail(`package.json.${key} differs between pnpm pack and npm pack`)
      }
    }
    const pnpmPeerMap = (pnpmPkg.peerDependencies ?? {}) as Record<string, unknown>
    const npmPeerMap = (npmPkg.peerDependencies ?? {}) as Record<string, unknown>
    const pnpmPeers = Object.keys(pnpmPeerMap).sort()
    const npmPeers = Object.keys(npmPeerMap).sort()
    if (JSON.stringify(pnpmPeers) !== JSON.stringify(npmPeers)) {
      differences += 1
      reporter.fail('package.json.peerDependencies keys differ between pnpm pack and npm pack')
    }
    for (const [peer, range] of Object.entries(pnpmPeerMap)) {
      if (String(range).startsWith('workspace:') || !/^[\^~]?\d/.test(String(range))) {
        differences += 1
        reporter.fail(`pnpm package.json peerDependencies.${peer} was not resolved to concrete semver: ${String(range)}`)
      }
    }
    const pnpmDepMap = (pnpmPkg.dependencies ?? {}) as Record<string, unknown>
    for (const [dep, range] of Object.entries(pnpmDepMap)) {
      if (String(range).startsWith('workspace:')) {
        differences += 1
        reporter.fail(`pnpm package.json dependencies.${dep} still uses workspace protocol: ${String(range)}`)
      }
    }

    if (differences === 0) reporter.ok(`${String(a.size)} files, identical non-manifest content + normalized manifest parity`)
    else reporter.fail(`${String(differences)} parity difference(s) between packers`)
  }
} catch (error) {
  reporter.fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  reporter.finalize(root, keep)
}
