/**
 * Gate 12: Published package self-containment & bare-ESM export integrity (upgraded for V2):
 *   1. `src/`, `presets/`, and `cordis.patch.yml` never import outside `packageDir` or reference `vendor/`.
 *   2. Built `lib/` JS and `.d.ts` files contain ZERO leftover `cabinet-core` import/export/require specifiers.
 *   3. Every named `@deepseek-ai/*` import in built Node `lib/` JS files exists in that package's
 *      actual runtime ESM exports (catches erased TypeScript `const enum` imports like `FiberState`).
 */
import { existsSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { guardDirectExecution, stripCodeComments } from './shared.mjs'

const CORE_SPECIFIER = /(?:from\s+|import\s*\(|require\s*\(|import\s+)['"]cabinet-core(?:\/[^'"]*)?['"]/
const RELATIVE_SPECIFIER = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g
export const DSH_NAMED_IMPORT = /\b(?:import|export)\s+(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]+)\}\s+from\s+['"](@deepseek-ai\/[^'"]+)['"]/g

/**
 * @param {{ repoRoot: string, packageDir: string, files: Array<{ path: string, text: string }>, libFiles?: Array<{ path: string, text: string }> }} inputs
 * @returns {string[]}
 */
export function selfContainmentProblems({ repoRoot, packageDir, files, libFiles = [] }) {
  const problems = []
  for (const file of files) {
    const where = relative(repoRoot, file.path)
    const code = stripCodeComments(file.text, file.path)
    for (const match of code.matchAll(RELATIVE_SPECIFIER)) {
      const target = resolve(dirname(file.path), match[1])
      if (target !== packageDir && !target.startsWith(`${packageDir}/`)) {
        problems.push(`${where} imports ${match[1]}, which escapes the package`)
      }
    }
    if (/\bvendor\//.test(code)) {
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

/**
 * Extract all named `@deepseek-ai/*` runtime imports from built Node JS files and check each
 * imported binding against the package's real runtime export list.
 * @param {{ libFiles: Array<{ path: string, text: string }>, resolvePackageExports: (specifier: string) => readonly string[] | undefined }} input
 * @returns {string[]}
 */
export function builtEsmExportProblems({ libFiles, resolvePackageExports }) {
  const problems = []
  const nodeJsFiles = libFiles.filter(f => /\.(?:m?js)$/.test(f.path) && !f.path.includes('/client/'))
  if (nodeJsFiles.length === 0) {
    return ['built Node JS artifacts are missing under lib/ — run `pnpm build` first']
  }
  const cache = new Map()
  for (const file of nodeJsFiles) {
    for (const match of file.text.matchAll(DSH_NAMED_IMPORT)) {
      const spec = match[2]
      if (!cache.has(spec)) cache.set(spec, resolvePackageExports(spec))
      const exportsList = cache.get(spec)
      if (exportsList === undefined) {
        problems.push(`${file.path}: cannot resolve runtime exports for ${spec}`)
        continue
      }
      const exportsSet = new Set(exportsList)
      for (const raw of match[1].split(',')) {
        const cleaned = raw.trim().replace(/^type\s+/, '')
        if (!cleaned) continue
        const exportedName = cleaned.split(/\s+as\s+/)[0]?.trim()
        if (exportedName && !exportsSet.has(exportedName)) {
          problems.push(`${file.path}: ${spec} does not export "${exportedName}" at runtime (erased const enum or missing export)`)
        }
      }
    }
  }
  return problems
}

/**
 * Publication closure check (DSH `publint-all` parity): every relative `import` / `export` /
 * `import()` / `require()` target in built `lib/*.js` must exist on disk and be covered by
 * `package.json`'s `files[]` publication closure.
 * @param {{
 *   packageDir: string,
 *   packageManifest: { files?: unknown },
 *   libFiles: Array<{ path: string, text: string }>,
 *   fileExists?: (absPath: string) => boolean,
 * }} input
 * @returns {string[]}
 */
export function publishedClosureProblems({ packageDir, packageManifest, libFiles, fileExists = existsSync }) {
  const problems = []
  const declaredFiles = Array.isArray(packageManifest.files) ? packageManifest.files.filter(f => typeof f === 'string') : []
  const positiveRoots = declaredFiles
    .filter(f => !f.startsWith('!'))
    .map(f => f.replace(/^\.\//, '').replace(/\/+$/, ''))
  const jsFiles = libFiles.filter(f => /\.(?:m?js|cjs)$/.test(f.path))
  for (const file of jsFiles) {
    const pkgRel = file.path.replaceAll('\\', '/').replace(/^packages\/dsh-smart-assistant\//, '')
    const absFile = isAbsolute(file.path) ? file.path : resolve(packageDir, pkgRel)
    const pre = ts.preProcessFile(file.text, true, true)
    /** @type {Set<string>} */
    const specs = new Set(pre.importedFiles.map(i => i.fileName))
    for (const m of stripCodeComments(file.text, file.path).matchAll(/\brequire\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
      if (m[1]) specs.add(m[1])
    }
    for (const spec of specs) {
      if (!spec.startsWith('./') && !spec.startsWith('../')) continue
      const targetAbs = resolve(dirname(absFile), spec)
      const rel = relative(packageDir, targetAbs).split(sep).join('/')
      if (rel.startsWith('..')) {
        problems.push(`${file.path}: relative import "${spec}" escapes package root`)
        continue
      }
      if (!fileExists(targetAbs)) {
        problems.push(`${file.path}: relative import "${spec}" points to missing file "${rel}"`)
        continue
      }
      const covered = positiveRoots.some(entry => rel === entry || rel.startsWith(`${entry}/`))
      if (!covered) {
        problems.push(`${file.path}: relative import "${spec}" -> "${rel}" is excluded from package.json files[] publication closure`)
      }
    }
  }
  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
