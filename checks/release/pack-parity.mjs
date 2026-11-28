#!/usr/bin/env node
/**
 * Prove that `pnpm pack` (canonical published tarball) and `npm pack` produce the same
 * package file inventory and identical file bytes for every non-manifest artifact.
 *
 * `pnpm pack` rewrites `workspace:^` peerDependencies into concrete semver ranges while `npm pack`
 * leaves `workspace:*` untouched; therefore `package.json` is compared semantically (matching
 * metadata/exports/engines/dependencies/peer keys, plus concrete resolved ranges on `pnpm pack`).
 *
 * Usage: node checks/release/pack-parity.mjs [--keep]
 * Exit 0 = content and normalized manifest parity hold; 1 = difference printed.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'

const root = mkTmpDir('pack-parity', 'run-')
const keep = process.argv.includes('--keep')
const repoRoot = join(import.meta.dirname, '..', '..')
const packageDir = join(repoRoot, 'packages', 'dsh-smart-assistant')
const failures = []
const ok = message => console.log(`  ok   ${message}`)
const fail = message => { failures.push(message); console.log(`  FAIL ${message}`) }

function run(command, args, cwd) {
  return spawnSync(command, args, { cwd, encoding: 'utf8' })
}

function listFiles(dir, prefix = '') {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const rel = prefix === '' ? name : `${prefix}/${name}`
    if (statSync(path).isDirectory()) out.push(...listFiles(path, rel))
    else out.push(rel)
  }
  return out.sort()
}

function hashTree(dir) {
  return new Map(listFiles(dir).map(rel => [rel, createHash('sha256').update(readFileSync(join(dir, rel))).digest('hex')]))
}

function stableJson(value) {
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value !== null && typeof value === 'object') {
    const sorted = Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]))
    return JSON.stringify(sorted)
  }
  return JSON.stringify(value)
}

try {
  const pnpmDir = join(root, 'pnpm')
  const npmDir = join(root, 'npm')
  mkdirSync(pnpmDir, { recursive: true })
  mkdirSync(npmDir, { recursive: true })
  const pnpmPack = run('pnpm', ['pack', '--pack-destination', pnpmDir], packageDir)
  const npmPack = run('npm', ['pack', '--pack-destination', npmDir, '--cache', join(repoRoot, 'runtime', 'tmp', 'npm-cache')], packageDir)
  if (pnpmPack.status !== 0) fail(`pnpm pack failed: ${(pnpmPack.stderr ?? '').trim().slice(0, 300)}`)
  if (npmPack.status !== 0) fail(`npm pack failed: ${(npmPack.stderr ?? '').trim().slice(0, 300)}`)

  const pnpmTar = readdirSync(pnpmDir).find(name => name.endsWith('.tgz'))
  const npmTar = readdirSync(npmDir).find(name => name.endsWith('.tgz'))
  if (pnpmTar === undefined) fail('pnpm pack produced no tarball')
  if (npmTar === undefined) fail('npm pack produced no tarball')
  if (pnpmTar !== undefined && npmTar !== undefined) {
    const pnpmTree = join(root, 'pnpm-tree')
    const npmTree = join(root, 'npm-tree')
    mkdirSync(pnpmTree, { recursive: true })
    mkdirSync(npmTree, { recursive: true })
    const pnpmUnpack = run('tar', ['-xzf', join(pnpmDir, pnpmTar), '-C', pnpmTree], root)
    const npmUnpack = run('tar', ['-xzf', join(npmDir, npmTar), '-C', npmTree], root)
    if (pnpmUnpack.status !== 0) fail('cannot unpack pnpm tarball')
    if (npmUnpack.status !== 0) fail('cannot unpack npm tarball')
    const a = hashTree(join(pnpmTree, 'package'))
    const b = hashTree(join(npmTree, 'package'))
    const names = new Set([...a.keys(), ...b.keys()])
    let differences = 0
    for (const name of [...names].sort()) {
      if (name === 'package.json') {
        if (!a.has(name) || !b.has(name)) {
          differences += 1
          fail(`package.json: pnpm=${a.get(name) ?? '(missing)'} npm=${b.get(name) ?? '(missing)'}`)
        }
        continue
      }
      if (a.get(name) !== b.get(name)) {
        differences += 1
        fail(`${name}: pnpm=${a.get(name) ?? '(missing)'} npm=${b.get(name) ?? '(missing)'}`)
      }
    }

    // Semantic parity + workspace:* resolution check on package.json
    const pnpmPkg = JSON.parse(readFileSync(join(pnpmTree, 'package', 'package.json'), 'utf8'))
    const npmPkg = JSON.parse(readFileSync(join(npmTree, 'package', 'package.json'), 'utf8'))
    for (const key of ['name', 'version', 'main', 'types', 'exports', 'files', 'dsh', 'engines', 'dependencies']) {
      if (stableJson(pnpmPkg[key]) !== stableJson(npmPkg[key])) {
        differences += 1
        fail(`package.json.${key} differs between pnpm pack and npm pack`)
      }
    }
    const pnpmPeers = Object.keys(pnpmPkg.peerDependencies ?? {}).sort()
    const npmPeers = Object.keys(npmPkg.peerDependencies ?? {}).sort()
    if (JSON.stringify(pnpmPeers) !== JSON.stringify(npmPeers)) {
      differences += 1
      fail('package.json.peerDependencies keys differ between pnpm pack and npm pack')
    }
    for (const [peer, range] of Object.entries(pnpmPkg.peerDependencies ?? {})) {
      if (String(range).startsWith('workspace:') || !/^[\^~]?\d/.test(String(range))) {
        differences += 1
        fail(`pnpm package.json peerDependencies.${peer} was not resolved to concrete semver: ${String(range)}`)
      }
    }
    for (const [dep, range] of Object.entries(pnpmPkg.dependencies ?? {})) {
      if (String(range).startsWith('workspace:')) {
        differences += 1
        fail(`pnpm package.json dependencies.${dep} still uses workspace protocol: ${String(range)}`)
      }
    }

    if (differences === 0) ok(`${String(a.size)} files, identical non-manifest content + normalized manifest parity`)
    else fail(`${String(differences)} parity difference(s) between packers`)
  }
} catch (error) {
  fail(`threw: ${error instanceof Error ? error.message : String(error)}`)
} finally {
  if (keep || failures.length > 0) console.log(`\nkept ${root}`)
  else rmSync(root, { recursive: true, force: true })
}

console.log('')
if (failures.length === 0) {
  console.log('pack-parity: passed')
  process.exit(0)
}
console.log(`pack-parity: ${failures.length} failure(s)`)
process.exit(1)
