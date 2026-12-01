/**
 * Gate 8: YAML composition validity, core closure hygiene (zero non-closure experimental packages,
 * no duplicate directory-picker, no office-to-pdf in presets), override ledger parity, export-target
 * parity, and headless `cabinet-roster` disablement.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { guardDirectExecution, parseCordisYaml } from './shared.mjs'

const FORBIDDEN_CORE_PACKAGES = [
  '@deepseek-ai/dsh-tool-session-query',
  '@deepseek-ai/dsh-browser-use',
  '@deepseek-ai/dsh-experimental-browser-use-playwright-mcp',
  '@deepseek-ai/dsh-experimental-voice-input-bundle',
  '@deepseek-ai/dsh-directory-picker',
  '@deepseek-ai/dsh-directory-picker-auto',
  '@deepseek-ai/dsh-office-to-pdf',
]

/**
 * Gate 8: Validate all owned YAML compositions, core closure rules, override ledger, exports, and headless overlay.
 * @param {{
 *   yamlFiles: Array<{ path: string, text: string }>,
 *   patchText: string,
 *   headlessText: string,
 *   packageManifest: Record<string, any>,
 *   productDocText: string,
 *   packageDir: string,
 * }} input
 * @returns {string[]}
 */
export function compositionHygieneProblems({
  yamlFiles,
  patchText,
  headlessText,
  packageManifest,
  productDocText,
  packageDir,
}) {
  const problems = []
  for (const file of yamlFiles) {
    try {
      parseCordisYaml(file.text)
    } catch (error) {
      problems.push(`${file.path}: YAML parse error (${String(error)})`)
    }
  }

  for (const forbidden of FORBIDDEN_CORE_PACKAGES) {
    if (patchText.includes(forbidden)) {
      problems.push(`cordis.patch.yml: must not hardcode non-closure or host-managed package "${forbidden}"`)
    }
  }

  // Headless overlay must explicitly disable Web-only `cabinet-roster`.
  try {
    const headlessRows = parseCordisYaml(headlessText)
    const disablesRoster = Array.isArray(headlessRows)
      && headlessRows.some(r => r && typeof r === 'object' && r.id === 'cabinet-roster' && r.disabled === true)
    if (!disablesRoster) {
      problems.push('tools/dev/overlays/profile-patch-headless.yml: must explicitly set `cabinet-roster` `disabled: true`')
    }
  } catch { /* reported above */ }

  // Bare vendor overrides in cordis.patch.yml must be recorded in docs/contracts/product.md.
  try {
    const patchRows = parseCordisYaml(patchText)
    if (Array.isArray(patchRows)) {
      for (const row of patchRows) {
        if (row && typeof row === 'object' && typeof row.id === 'string' && !('insert' in row)) {
          if (!productDocText.includes(`\`${row.id}\``)) {
            problems.push(`cordis.patch.yml: bare vendor override "${row.id}" is missing from docs/contracts/product.md override ledger`)
          }
        }
      }
      // Subpath rows pointing at `dsh-smart-assistant/...` must match package.json exports.
      const inserted = patchRows.flatMap(r => (r && typeof r === 'object' && Array.isArray(r.insert) ? r.insert : []))
      const exportsMap = packageManifest.exports ?? {}
      for (const row of inserted) {
        if (row && typeof row === 'object' && typeof row.name === 'string' && row.name.startsWith('dsh-smart-assistant/')) {
          const key = `./${row.name.slice('dsh-smart-assistant/'.length)}`
          if (!(key in exportsMap)) {
            problems.push(`cordis.patch.yml: references "${row.name}" which is missing from package.json exports["${key}"]`)
          }
        }
      }
    }
  } catch { /* reported above */ }

  // Every declared non-wildcard export target in package.json must exist on disk (no silent skip when lib/ is missing).
  for (const [key, entry] of Object.entries(packageManifest.exports ?? {})) {
    if (key.includes('*')) continue
    const targets = typeof entry === 'string' ? [entry] : Object.values(entry ?? {}).filter(v => typeof v === 'string')
    for (const rel of targets) {
      if (!existsSync(join(packageDir, rel))) {
        problems.push(`package.json exports["${key}"] points at missing target ${rel} — run \`pnpm build\``)
      }
    }
  }

  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
