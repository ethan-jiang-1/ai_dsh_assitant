/**
 * Gate 12: Published package self-containment (upgraded for V2):
 *   1. `src/`, `presets/`, and `cordis.patch.yml` never import outside `packageDir` or reference `vendor/`.
 *   2. Built `lib/` JS and `.d.ts` files contain ZERO leftover `cabinet-core` import/export/require specifiers.
 */
import { dirname, relative, resolve } from 'node:path'

const CORE_SPECIFIER = /(?:from\s+|import\s*\(|require\s*\(|import\s+)['"]cabinet-core(?:\/[^'"]*)?['"]/

/**
 * @param {{ repoRoot: string, packageDir: string, files: Array<{ path: string, text: string }>, libFiles?: Array<{ path: string, text: string }> }} inputs
 * @returns {string[]}
 */
export function selfContainmentProblems({ repoRoot, packageDir, files, libFiles = [] }) {
  const problems = []
  for (const file of files) {
    const where = relative(repoRoot, file.path)
    for (const match of file.text.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const target = resolve(dirname(file.path), match[1])
      if (target !== packageDir && !target.startsWith(`${packageDir}/`)) {
        problems.push(`${where} imports ${match[1]}, which escapes the package`)
      }
    }
    if (/\bvendor\//.test(file.text)) {
      problems.push(`${where} mentions vendor/ — the published package must not depend on the submodule`)
    }
  }
  for (const file of libFiles) {
    const where = relative(repoRoot, file.path)
    if (CORE_SPECIFIER.test(file.text)) {
      problems.push(`${where} still contains a leftover \`cabinet-core\` specifier — tsdown must inline cabinet-core completely`)
    }
  }
  return problems
}
