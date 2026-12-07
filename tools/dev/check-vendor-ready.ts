#!/usr/bin/env node
/**
 * Fail-fast clean-clone guard before `pnpm typecheck`:
 * Ensures `vendor/dsh` is checked out and its `.d.ts` build artifacts exist (via `prepare.sh`),
 * so a fresh clone never hits mysterious module-not-found errors.
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const vendorSrc = join(repoRoot, 'vendor', 'dsh', 'packages', 'core', 'tools', 'src', 'index.ts')
if (!existsSync(vendorSrc)) {
  console.error('typecheck: vendor/dsh is not checked out — run `git submodule update --init && pnpm install && bash tools/dev/prepare.sh` first.')
  process.exit(1)
}

const requiredLibs = [
  join(repoRoot, 'vendor', 'dsh', 'vendor', 'cordis', 'lib', 'index.js'),
  join(repoRoot, 'vendor', 'dsh', 'packages', 'core', 'tools', 'lib', 'types', 'index.d.ts'),
]
for (const path of requiredLibs) {
  if (!existsSync(path)) {
    console.error('typecheck: vendor/dsh build artifacts are missing — run `bash tools/dev/prepare.sh` once after `pnpm install`, then retry.')
    process.exit(1)
  }
}
