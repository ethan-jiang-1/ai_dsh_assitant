/**
 * Zero-dependency built-artifact staleness check shared by `checks/test/run.ts`
 * and the fast bare-Node TDD entry (`checks/test/tdd.ts`).
 */
import fs from 'node:fs'
import path from 'node:path'

export const BUILT_ARTIFACT_REL_PATHS = [
  'packages/dsh-smart-assistant/lib/index.js',
  'packages/dsh-smart-assistant/lib/index.d.ts',
  'packages/dsh-smart-assistant/lib/roster.js',
  'packages/dsh-smart-assistant/lib/roster.d.ts',
  'packages/dsh-smart-assistant/lib/client/index.js',
] as const

const BUILT_INPUT_FILES = [
  'packages/dsh-smart-assistant/package.json',
  'packages/dsh-smart-assistant/tsdown.config.ts',
  'packages/dsh-smart-assistant/tsdown.node.config.ts',
] as const

const BUILT_INPUT_DIRS = [
  'packages/dsh-smart-assistant/src',
] as const

function newestInputMtime(rootDir: string): number {
  let max = 0
  const visitDir = (dir: string): void => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visitDir(full)
      else max = Math.max(max, fs.statSync(full).mtimeMs)
    }
  }
  for (const rel of BUILT_INPUT_FILES) {
    const full = path.join(rootDir, rel)
    if (fs.existsSync(full)) max = Math.max(max, fs.statSync(full).mtimeMs)
  }
  for (const rel of BUILT_INPUT_DIRS) visitDir(path.join(rootDir, rel))
  return max
}

/**
 * Detect missing or stale built `lib/` outputs before running tests that load built artifacts
 * (`tests/composition/*`, `slot-runtime-integration.spec.ts`, and `assembled-web-boot.spec.ts`).
 */
export function builtPackageStalenessProblems(rootDir: string, targets: readonly string[]): string[] {
  const needsBuiltPackage = targets.some(
    rel => rel.startsWith('tests/composition/')
      || rel === 'tests/client/slot-runtime-integration.spec.ts'
      || rel === 'tests/client/assembled-web-boot.spec.ts',
  )
  if (!needsBuiltPackage) return []

  const problems: string[] = []
  let oldestBuilt = Number.POSITIVE_INFINITY
  for (const rel of BUILT_ARTIFACT_REL_PATHS) {
    const full = path.join(rootDir, rel)
    if (!fs.existsSync(full)) {
      problems.push(`${rel} is missing — run \`pnpm build\` first`)
      continue
    }
    oldestBuilt = Math.min(oldestBuilt, fs.statSync(full).mtimeMs)
  }
  if (problems.length > 0) return problems

  const srcNewest = newestInputMtime(rootDir)
  if (srcNewest > oldestBuilt) {
    problems.push('packages/dsh-smart-assistant/lib/ has stale artifacts older than src/ or build config — run `pnpm build` first')
  }
  return problems
}
