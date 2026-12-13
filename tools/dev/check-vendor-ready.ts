#!/usr/bin/env node
/**
 * Fail-fast clean-clone guard before `pnpm typecheck`:
 * Delegates completeness checking to the single-source vendored artifact scanner
 * (`checks/release/vendor-artifacts.ts`) so `typecheck` never relies on a two-file shadow check.
 */
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  ENVIRONMENT_GAP_NOTICE,
  hostLibc,
  scanVendorArtifacts,
} from '../../checks/release/vendor-artifacts.ts'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const vendorRoot = join(repoRoot, 'vendor', 'dsh')

const result = scanVendorArtifacts(vendorRoot, {
  platform: process.platform,
  arch: process.arch,
  libc: hostLibc(process.platform),
})

if (result.problems.length > 0) {
  const previewLimit = 10
  for (const problem of result.problems.slice(0, previewLimit)) {
    console.error(`FAIL ${problem}`)
  }
  if (result.problems.length > previewLimit) {
    console.error(`... and ${result.problems.length - previewLimit} more missing vendored entry/entries`)
  }
  console.error(`\n${ENVIRONMENT_GAP_NOTICE}`)
  console.error('typecheck: run `bash tools/dev/prepare.sh` once after `pnpm install`, then retry.')
  process.exit(1)
}
