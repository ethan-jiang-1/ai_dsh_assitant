/**
 * Gate 12: Published package self-containment & bare-ESM export integrity (upgraded for V2):
 *   1. `src/`, `presets/`, and `patches/*.patch.yml` never import outside `packageDir` and never depend
 *      on `vendor/` (prose mentions of `vendor/` in model-visible strings are not dependencies).
 *   2. Every named `@deepseek-ai/*` import in built Node `lib/` JS files exists in that package's
 *      actual runtime ESM exports (catches erased TypeScript `const enum` imports like `FiberState`).
 *
 * Single-package merge: the old `lib/` zero-`cabinet-core`-specifier scan is retired — the merged
 * bundle has no such specifier, so the clause was vacuous. Tarball self-containment stays guarded by
 * `publishedClosureProblems` / `builtEsmExportProblems` below and the release-smoke / export-dist
 * artifact scans.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import { guardDirectExecution, stripCodeComments, type SourceFileInput } from './shared.ts'

const RELATIVE_SPECIFIER = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"](\.[^'"]+)['"]/g
const VENDOR_MENTION_RE = /\bvendor\//
export const DSH_NAMED_IMPORT = /\b(?:import|export)\s+(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]+)\}\s+from\s+['"](@deepseek-ai\/[^'"]+)['"]/g

export interface PackageManifestShape {
  readonly name?: string
  readonly types?: string
  readonly files?: unknown
  readonly exports?: Record<string, unknown>
}

/**
 * A `vendor/` mention is a real submodule dependency only in a dependency position: a module
 * specifier (import / export-from / `import()` / `require()`) or a string literal consumed as a call
 * argument (fs reads, path joins, spawn targets). Model-visible prose — e.g. the `snapshot.ts`
 * boundary rule telling the model never to read `vendor/dsh` — lives in string literals outside those
 * positions and is legitimate, not a dependency. This replaces the old blanket `\bvendor/` regex that
 * false-positived on that prose (the prompt is golden-snapshot frozen and cannot be reworded).
 */
function vendorDependencyProblems(where: string, text: string): string[] {
  const problems: string[] = []
  const sf = ts.createSourceFile(where, text, ts.ScriptTarget.Latest, true, where.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const flagged = new Set<ts.Node>()
  const report = (node: ts.Node, fragment: string): void => {
    if (flagged.has(node)) return
    flagged.add(node)
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
    problems.push(`${where}:${line} depends on vendor/ (${JSON.stringify(fragment)}) — the published package must not depend on the submodule`)
  }
  const literalFragments = (node: ts.Node): { node: ts.Node; text: string }[] => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [{ node, text: node.text }]
    if (ts.isTemplateExpression(node)) {
      return [
        { node: node.head, text: node.head.text },
        ...node.templateSpans.map(span => ({ node: span.literal, text: span.literal.text })),
      ]
    }
    return []
  }
  const scanArgument = (node: ts.Node): void => {
    for (const frag of literalFragments(node)) {
      if (VENDOR_MENTION_RE.test(frag.text)) report(frag.node, frag.text)
    }
    ts.forEachChild(node, scanArgument)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier
      if (spec !== undefined && ts.isStringLiteral(spec) && VENDOR_MENTION_RE.test(spec.text)) report(spec, spec.text)
    } else if (ts.isCallExpression(node)) {
      const isModuleCall = node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require')
      if (isModuleCall) {
        const arg = node.arguments[0]
        if (arg !== undefined) scanArgument(arg)
      } else {
        for (const arg of node.arguments) scanArgument(arg)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return problems
}

function packageNameFromSpecifier(spec: string): string {
  if (spec.startsWith('@')) {
    const parts = spec.split('/')
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : spec
  }
  return spec.split('/')[0] ?? spec
}

function experimentalImportProblems(where: string, text: string, experimentalSet: ReadonlySet<string>): string[] {
  if (experimentalSet.size === 0 || !/\.(?:[cm]?[tj]sx?)$/.test(where)) return []
  const problems: string[] = []
  const sf = ts.createSourceFile(where, text, ts.ScriptTarget.Latest, true, where.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const checkSpecifier = (node: ts.Node, spec: string): void => {
    const pkgName = packageNameFromSpecifier(spec)
    if (!experimentalSet.has(pkgName)) return
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
    problems.push(`${where}:${line} imports experimental DSH package "${spec}" — experimental packages are dev-only and forbidden in the published package`)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier
      if (spec !== undefined && ts.isStringLiteral(spec)) checkSpecifier(spec, spec.text)
    } else if (ts.isCallExpression(node)) {
      const isModuleCall = node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require')
      const arg = isModuleCall ? node.arguments[0] : undefined
      if (arg !== undefined && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
        checkSpecifier(arg, arg.text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return problems
}

/**
 * Verify sources stay inside `packageDir`, never depend on `vendor/dsh`, and never import
 * experimental DSH packages (which are dev-only and never part of the release closure).
 *
 * Single-package merge: `src/core/` now lives inside `packageDir`, so a host/client relative import
 * such as `../core/roster/index.ts` resolves inside the package and is legal (the old package seam forbade
 * it). The escape clause below still catches any relative import that leaves the package root.
 */
export function selfContainmentProblems(inputs: {
  repoRoot: string
  packageDir: string
  files: readonly SourceFileInput[]
  experimentalPackages?: readonly string[]
}): string[] {
  const { repoRoot, packageDir, files, experimentalPackages } = inputs
  const experimentalSet = new Set(experimentalPackages ?? [])
  const problems: string[] = []
  for (const file of files) {
    const where = relative(repoRoot, file.path)
    const code = stripCodeComments(file.text, file.path)
    for (const match of code.matchAll(RELATIVE_SPECIFIER)) {
      const spec = match[1] ?? ''
      const target = resolve(dirname(file.path), spec)
      if (target !== packageDir && !target.startsWith(`${packageDir}/`)) {
        problems.push(`${where} imports ${spec}, which escapes the package`)
      }
    }
    problems.push(...vendorDependencyProblems(where, file.text))
    problems.push(...experimentalImportProblems(where, file.text, experimentalSet))
  }
  return problems
}

/**
 * Extract all named `@deepseek-ai/*` runtime imports from built Node JS files and check each
 * imported binding against the package's real runtime export list.
 */
export function builtEsmExportProblems(input: {
  libFiles: readonly SourceFileInput[]
  resolvePackageExports: (specifier: string) => readonly string[] | undefined
}): string[] {
  const { libFiles, resolvePackageExports } = input
  const problems: string[] = []
  const nodeJsFiles = libFiles.filter(f => /\.(?:m?js)$/.test(f.path) && !f.path.includes('/client/'))
  if (nodeJsFiles.length === 0) {
    return ['built Node JS artifacts are missing under lib/ — run `pnpm build` first']
  }
  const cache = new Map<string, readonly string[] | undefined>()
  for (const file of nodeJsFiles) {
    for (const match of file.text.matchAll(DSH_NAMED_IMPORT)) {
      const spec = match[2] ?? ''
      if (!cache.has(spec)) cache.set(spec, resolvePackageExports(spec))
      const exportsList = cache.get(spec)
      if (exportsList === undefined) {
        problems.push(`${file.path}: cannot resolve runtime exports for ${spec}`)
        continue
      }
      const exportsSet = new Set(exportsList)
      for (const raw of (match[1] ?? '').split(',')) {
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
 */
export function publishedClosureProblems(input: {
  packageDir: string
  packageManifest: { readonly files?: unknown }
  libFiles: readonly SourceFileInput[]
  fileExists?: (absPath: string) => boolean
}): string[] {
  const { packageDir, packageManifest, libFiles, fileExists = existsSync } = input
  const problems: string[] = []
  const declaredFiles = Array.isArray(packageManifest.files)
    ? packageManifest.files.filter((f): f is string => typeof f === 'string')
    : []
  const positiveRoots = declaredFiles
    .filter(f => !f.startsWith('!'))
    .map(f => f.replace(/^\.\//, '').replace(/\/+$/, ''))
  const jsFiles = libFiles.filter(f => /\.(?:m?js|cjs)$/.test(f.path))
  for (const file of jsFiles) {
    const pkgRel = file.path.replaceAll('\\', '/').replace(/^packages\/dsh-smart-assistant\//, '')
    const absFile = isAbsolute(file.path) ? file.path : resolve(packageDir, pkgRel)
    const pre = ts.preProcessFile(file.text, true, true)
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

const DECLARATION_SPECIFIER_RE = /(?:from\s*|import\s*\(\s*|import\s+|declare\s+module\s*)["'](\.{0,2}(?:\/[^"']*)?)["']/g
const EXTENSION_SUFFIX_RE = /\.[^/.]+$/

function collectTargetStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value === null || typeof value !== 'object') return []
  return Object.values(value).flatMap(collectTargetStrings)
}

function publicTypeSpecifiers(manifest: PackageManifestShape): string[] {
  const pkgName = manifest.name
  if (typeof pkgName !== 'string' || pkgName.length === 0) return []
  const specifiers = new Set<string>()
  if (typeof manifest.types === 'string' && manifest.types.length > 0) specifiers.add(pkgName)
  for (const [key, target] of Object.entries(manifest.exports ?? {})) {
    if (key.includes('*') || key === './package.json') continue
    if (typeof target !== 'object' || target === null || !('types' in target) || typeof target.types !== 'string') continue
    specifiers.add(key === '.' ? pkgName : `${pkgName}/${key.slice(2)}`)
  }
  return [...specifiers].sort()
}

/**
 * Gate 12 (DSH `verify-node-next-types` parity):
 *   1. Ensures built declaration files under `lib/` never contain relative specifiers lacking file extensions.
 *   2. Optionally (`runTsc !== false`) verifies a temp external ESM consumer project using
 *      `moduleResolution: "NodeNext"` inside `scratchDir` (`runtime/tmp/...`) compiles against
 *      all public `types` entrypoints (`dsh-smart-assistant`, `dsh-smart-assistant/roster`).
 */
export function nodeNextTypesProblems(input: {
  repoRoot: string
  packageDir: string
  packageManifest: PackageManifestShape
  libDtsFiles: readonly SourceFileInput[]
  scratchDir?: string
  runTsc?: boolean
}): string[] {
  const {
    repoRoot,
    packageDir,
    packageManifest,
    libDtsFiles,
    scratchDir,
    runTsc = true,
  } = input
  const problems: string[] = []
  for (const file of libDtsFiles) {
    if (!/\.(?:d\.ts|d\.mts|d\.cts)$/.test(file.path)) continue
    for (const match of file.text.matchAll(DECLARATION_SPECIFIER_RE)) {
      const spec = match[1]
      if (spec === undefined) continue
      const isRelative = spec === '.' || spec.startsWith('./') || spec.startsWith('../')
      if (isRelative && !EXTENSION_SUFFIX_RE.test(spec)) {
        problems.push(`${file.path}: declaration relative specifier "${spec}" omits extension (fails NodeNext resolution)`)
      }
    }
  }
  const specifiers = publicTypeSpecifiers(packageManifest)
  for (const target of Object.values(packageManifest.exports ?? {}).flatMap(collectTargetStrings)) {
    if (!target.endsWith('.d.ts') && !target.endsWith('.d.mts')) continue
    if (!existsSync(resolve(packageDir, target))) {
      problems.push(`${packageManifest.name ?? 'package'}: missing built declaration output ${target}`)
    }
  }
  if (!runTsc || specifiers.length === 0 || problems.length > 0) return problems

  const tscBin = resolve(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc')
  if (!existsSync(tscBin)) {
    return ['nodeNextTypesProblems: node_modules/typescript/bin/tsc not found (run pnpm install)']
  }
  if (!scratchDir) {
    return ['nodeNextTypesProblems: scratchDir is required when runTsc is true']
  }
  mkdirSync(scratchDir, { recursive: true })
  const tmp = mkdtempSync(join(scratchDir, 'nodenext-'))
  try {
    const nm = join(tmp, 'node_modules')
    mkdirSync(nm, { recursive: true })
    if (typeof packageManifest.name === 'string') {
      const link = join(nm, ...packageManifest.name.split('/'))
      mkdirSync(dirname(link), { recursive: true })
      symlinkSync(packageDir, link, 'dir')
    }
    for (const scopeParent of [join(packageDir, 'node_modules'), join(repoRoot, 'node_modules')]) {
      const dshScope = join(scopeParent, '@deepseek-ai')
      if (!existsSync(dshScope)) continue
      const outScope = join(nm, '@deepseek-ai')
      mkdirSync(outScope, { recursive: true })
      for (const entry of readdirSync(dshScope)) {
        const dest = join(outScope, entry)
        if (!existsSync(dest)) symlinkSync(join(dshScope, entry), dest, 'dir')
      }
    }
    const rootTypesNode = join(repoRoot, 'node_modules', '@types', 'node')
    if (existsSync(rootTypesNode)) {
      mkdirSync(join(nm, '@types'), { recursive: true })
      symlinkSync(rootTypesNode, join(nm, '@types', 'node'), 'dir')
    }

    writeFileSync(join(tmp, 'package.json'), `${JSON.stringify({ type: 'module', private: true }, null, 2)}\n`)
    writeFileSync(join(tmp, 'tsconfig.json'), `${JSON.stringify({
      compilerOptions: {
        target: 'es2024',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        skipLibCheck: true,
        preserveSymlinks: true,
        noEmit: true,
        types: ['node'],
      },
      include: ['index.ts'],
    }, null, 2)}\n`)
    const imports = specifiers
      .map((spec, index) => `import * as mod${index} from ${JSON.stringify(spec)};\nvoid mod${index};`)
      .join('\n')
    writeFileSync(join(tmp, 'index.ts'), `${imports}\n`)

    execFileSync(process.execPath, [tscBin, '-p', join(tmp, 'tsconfig.json'), '--pretty', 'false'], {
      cwd: repoRoot,
      stdio: 'pipe',
      encoding: 'utf8',
    })
  } catch (error) {
    const readStream = (obj: object, key: 'stdout' | 'stderr'): string => {
      if (!(key in obj)) return ''
      const val = (obj as Record<string, unknown>)[key]
      if (typeof val === 'string') return val
      return Buffer.isBuffer(val) ? val.toString('utf8') : ''
    }
    const out = typeof error === 'object' && error !== null
      ? `${readStream(error, 'stdout')}${readStream(error, 'stderr')}`.trim()
      : String(error)
    problems.push(`NodeNext external declaration check failed: ${out || String(error)}`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
