/**
 * Gate 7: Dual-end `tsdown` build freshness (Node ESM + `.d.ts` inlining `cabinet-core`, and
 * Browser classic-script IIFE) compared byte-for-byte via `runtime/tmp/` scratch rebuilds,
 * plus classic-script browser bundle safety.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { guardDirectExecution, stripCodeComments, walk } from './shared.mjs'

/**
 * Exact 11 shared browser platform externals synchronized with `packages/dsh-smart-assistant/tsdown.config.ts`
 * and `vendor/dsh/packages/client/modules`.
 */
export const CLIENT_PLATFORM_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
])

/**
 * Recursively list sorted relative POSIX file paths under `dir`.
 * @param {string} dir
 * @returns {string[]}
 */
function listFiles(dir) {
  if (!existsSync(dir)) return []
  /** @type {string[]} */
  const out = []
  /** @param {string} current */
  const visit = (current) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name)
      if (statSync(full).isDirectory()) visit(full)
      else out.push(relative(dir, full).replaceAll('\\', '/'))
    }
  }
  visit(dir)
  return out.sort()
}

/**
 * Gate 7a: Rebuild BOTH Node (`tsdown.node.config.ts`) and Browser (`tsdown.config.ts`) bundles
 * into scratch directories under `runtime/tmp/` and verify byte-for-byte parity against `lib/`.
 * @param {{ packageDir: string, scratchDir: string, binDir?: string, label?: string }} input
 * @returns {string[]}
 */
export function packageBuildFreshnessProblems({
  packageDir,
  scratchDir,
  binDir = join(packageDir, 'node_modules', '.bin'),
  label = packageDir,
}) {
  const libDir = join(packageDir, 'lib')
  if (!existsSync(libDir)) return [`\`${label}/lib\` is missing — run \`pnpm build\` first`]
  const tsdown = join(binDir, 'tsdown')
  const problems = []

  const nodeScratch = join(scratchDir, 'node')
  const clientScratch = join(scratchDir, 'client')
  rmSync(nodeScratch, { recursive: true, force: true })
  rmSync(clientScratch, { recursive: true, force: true })
  mkdirSync(nodeScratch, { recursive: true })
  mkdirSync(clientScratch, { recursive: true })

  // 1. Node face (ESM + eager dts inlining cabinet-core)
  if (existsSync(join(packageDir, 'tsdown.node.config.ts'))) {
    try {
      execFileSync(tsdown, ['-c', 'tsdown.node.config.ts', '--out-dir', nodeScratch, '--logLevel', 'silent'], {
        cwd: packageDir,
        stdio: 'ignore',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      problems.push(`\`${label}\`: Node tsdown rebuild failed (${msg.split('\n')[0]})`)
    }
    const nodeFiles = listFiles(nodeScratch).filter(rel => !rel.endsWith('.map'))
    if (nodeFiles.length === 0) {
      problems.push(`\`${label}\`: Node tsdown rebuild produced no files in scratch`)
    }
    for (const rel of nodeFiles) {
      const target = join(libDir, rel)
      if (!existsSync(target)) {
        problems.push(`\`${label}/lib/${rel}\` is missing — run \`pnpm build\``)
        continue
      }
      if (!readFileSync(join(nodeScratch, rel)).equals(readFileSync(target))) {
        problems.push(`\`${label}/lib/${rel}\` is stale compared to fresh Node tsdown build — run \`pnpm build\``)
      }
    }
  }

  // 2. Browser face (classic-script IIFE)
  const clientEntry = join(packageDir, 'src', 'client', 'index.ts')
  const clientBuilt = join(libDir, 'client', 'index.js')
  if (existsSync(clientEntry)) {
    try {
      execFileSync(tsdown, ['--out-dir', clientScratch, '--logLevel', 'silent'], {
        cwd: packageDir,
        stdio: 'ignore',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      problems.push(`\`${label}\`: browser tsdown rebuild failed (${msg.split('\n')[0]})`)
    }
    const rebuilt = join(clientScratch, 'index.js')
    if (!existsSync(rebuilt)) {
      problems.push(`\`${label}\`: browser tsdown rebuild produced no index.js`)
    } else if (!existsSync(clientBuilt)) {
      problems.push(`\`${label}/lib/client/index.js\` is missing — run \`pnpm build\``)
    } else if (!readFileSync(rebuilt).equals(readFileSync(clientBuilt))) {
      problems.push(`\`${label}/lib/client/index.js\` is stale compared to fresh browser tsdown build — run \`pnpm build\``)
    }
  }

  return problems
}

/**
 * Collect runtime vs type-only non-relative module specifiers from a client TS/TSX file via TS AST.
 * @param {string} filePath
 * @param {string} sourceText
 * @returns {Array<{ specifier: string, typeOnly: boolean, line: number }>}
 */
function collectClientNonRelativeImports(filePath, sourceText) {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true)
  /** @type {Array<{ specifier: string, typeOnly: boolean, line: number }>} */
  const out = []
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text
      if (!spec.startsWith('.')) {
        const clause = node.importClause
        const typeOnly = clause !== undefined && (
          clause.isTypeOnly
          || (clause.name === undefined
            && clause.namedBindings !== undefined
            && ts.isNamedImports(clause.namedBindings)
            && clause.namedBindings.elements.length > 0
            && clause.namedBindings.elements.every(el => el.isTypeOnly))
        )
        const line = sf.getLineAndCharacterOfPosition(node.moduleSpecifier.getStart(sf)).line + 1
        out.push({ specifier: spec, typeOnly, line })
      }
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text
      if (!spec.startsWith('.')) {
        const line = sf.getLineAndCharacterOfPosition(node.moduleSpecifier.getStart(sf)).line + 1
        out.push({ specifier: spec, typeOnly: node.isTypeOnly, line })
      }
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length > 0
      && ts.isStringLiteral(node.arguments[0])
    ) {
      const spec = node.arguments[0].text
      if (!spec.startsWith('.')) {
        const line = sf.getLineAndCharacterOfPosition(node.arguments[0].getStart(sf)).line + 1
        out.push({ specifier: spec, typeOnly: false, line })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

/**
 * Inspect built classic-script client bundle (`lib/client/index.js`) via TS AST for stray ESM
 * top-level `import`/`export` statements and non-platform `require(...)` calls.
 * @param {string} bundlePath
 * @param {string} bundleText
 * @returns {string[]}
 */
function inspectBuiltClientBundle(bundlePath, bundleText) {
  const problems = []
  try {
    void new Function(bundleText)
  } catch (error) {
    problems.push(`${bundlePath}: does not parse as a classic script (${String(error)})`)
  }
  if (!/window\.__ModuleLoader__\.load\(\s*\{\s*id:\s*['"]dsh-smart-assistant['"]/.test(bundleText)) {
    problems.push(`${bundlePath}: must register via window.__ModuleLoader__.load({ id: "dsh-smart-assistant", ... })`)
  }
  const sf = ts.createSourceFile(bundlePath, bundleText, ts.ScriptTarget.ES2024, true)
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt) || ts.isExportAssignment(stmt)) {
      const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
      problems.push(`${bundlePath}:${line}: classic script contains forbidden top-level ESM import/export statement`)
    } else if (ts.canHaveModifiers(stmt) && (ts.getModifiers(stmt)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword) ?? false)) {
      const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
      problems.push(`${bundlePath}:${line}: classic script contains forbidden top-level ESM export modifier`)
    }
  }
  /** @param {ts.Node} node */
  const visitReq = (node) => {
    if (
      ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === 'require'
      && node.arguments.length === 1
      && ts.isStringLiteral(node.arguments[0])
    ) {
      const spec = node.arguments[0].text
      if (!CLIENT_PLATFORM_MODULES.has(spec)) {
        const line = sf.getLineAndCharacterOfPosition(node.arguments[0].getStart(sf)).line + 1
        problems.push(`${bundlePath}:${line}: built bundle require("${spec}") is not in PLATFORM_MODULES`)
      }
    }
    ts.forEachChild(node, visitReq)
  }
  visitReq(sf)
  return problems
}

/**
 * Gate 7b: Client source tree & built classic script structural purity guard:
 *   - Bans `theme-styles.ts` and `*.styles.ts` (styles live in `*.module.css` + `theme-surface.css`).
 *   - Bans `node:*` imports and restricts non-relative imports to exact `PLATFORM_MODULES` (plus `cabinet-core/types` for type-only imports).
 *   - Enforces `.css` hygiene (`<= 320` char lines, `0` `!important`, `0` host `[class*=...]`).
 *   - Enforces pure ESM `src/client/index.ts` (`inject`/`apply`, zero `export default` or `__ModuleLoader__`).
 *   - Verifies built `lib/client/index.js` parses cleanly, registers via `window.__ModuleLoader__.load`,
 *     has zero stray ESM `import`/`export`, and calls `require(...)` only on `PLATFORM_MODULES`.
 * @param {{
 *   clientDir: string,
 *   bundlePath: string,
 *   maxCssLineLength?: number,
 *   maxCssImportantCount?: number,
 *   maxHostAttrSelectors?: number,
 * }} input
 * @returns {string[]}
 */
export function clientScriptSafetyProblems({
  clientDir,
  bundlePath,
  maxCssLineLength = 320,
  maxCssImportantCount = 0,
  maxHostAttrSelectors = 0,
}) {
  const problems = []
  const tsSources = walk(clientDir, ['.ts', '.tsx'])
  const cssSources = walk(clientDir, ['.css'])
  let importantTotal = 0
  let hostAttrTotal = 0

  for (const file of tsSources) {
    const norm = file.replaceAll('\\', '/')
    if (norm.endsWith('/theme-styles.ts') || norm.endsWith('.styles.ts')) {
      problems.push(`${file}: legacy TS stylesheet module is forbidden — move rules into *.module.css or theme-surface.css`)
    }
    const raw = readFileSync(file, 'utf8')
    for (const imp of collectClientNonRelativeImports(file, raw)) {
      if (imp.specifier.startsWith('node:')) {
        problems.push(`${file}:${imp.line}: Node builtin import "${imp.specifier}" is forbidden in browser client`)
        continue
      }
      const allowed = imp.typeOnly
        ? (imp.specifier === 'cabinet-core/types' || CLIENT_PLATFORM_MODULES.has(imp.specifier))
        : CLIENT_PLATFORM_MODULES.has(imp.specifier)
      if (!allowed) {
        const kind = imp.typeOnly ? 'type-only' : 'runtime'
        problems.push(`${file}:${imp.line}: disallowed ${kind} import "${imp.specifier}" (must stay within PLATFORM_MODULES${imp.typeOnly ? ' or cabinet-core/types' : ''})`)
      }
    }
  }

  for (const file of cssSources) {
    const raw = readFileSync(file, 'utf8')
    const lines = raw.split('\n')
    let longest = 0
    let longestLineNo = 0
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].length > longest) {
        longest = lines[i].length
        longestLineNo = i + 1
      }
    }
    if (longest > maxCssLineLength) {
      problems.push(`${file}: line ${longestLineNo} is ${longest} chars (max ${maxCssLineLength}) — keep CSS formatted and diff-reviewable, never minified onto single lines`)
    }
    const cleanCss = raw.replace(/\/\*[\s\S]*?\*\//g, '')
    importantTotal += (cleanCss.match(/!important\b/g) ?? []).length
    hostAttrTotal += (cleanCss.match(/\[class\*=/g) ?? []).length
  }

  if (importantTotal > maxCssImportantCount) {
    problems.push(`client stylesheets contain ${importantTotal} !important overrides, exceeding the ceiling of ${maxCssImportantCount} — do not fight DSH host CSS`)
  }
  if (hostAttrTotal > maxHostAttrSelectors) {
    problems.push(`client stylesheets contain ${hostAttrTotal} host [class*=...] selectors, exceeding the ratchet ceiling of ${maxHostAttrSelectors} — prefer native slots/tokens over host class coupling`)
  }

  const entry = join(clientDir, 'index.ts')
  if (existsSync(entry)) {
    const entryText = readFileSync(entry, 'utf8')
    const entryCode = stripCodeComments(entryText, entry)
    if (/\b__ModuleLoader__\b/.test(entryCode)) {
      problems.push(`${entry}: must stay pure ESM without __ModuleLoader__ (tsdown emits the loader wrapper)`)
    }
    if (/\bexport\s+default\b/.test(entryCode)) {
      problems.push(`${entry}: forbids default export — export named inject and apply only`)
    }
    if (!/\bexport\s+(?:async\s+)?function\s+apply\b/.test(entryCode) && !/\bexport\s*\{[^}]*\bapply\b/.test(entryCode)) {
      problems.push(`${entry}: ESM client entry must export apply(ctx)`)
    }
    if (!/\bexport\s+(?:const|let)\s+inject\b/.test(entryCode) && !/\bexport\s*\{[^}]*\binject\b/.test(entryCode)) {
      problems.push(`${entry}: ESM client entry must export inject`)
    }
  }

  if (!existsSync(bundlePath)) {
    problems.push(`${bundlePath}: missing browser bundle — run \`pnpm build\``)
  } else {
    const text = readFileSync(bundlePath, 'utf8')
    problems.push(...inspectBuiltClientBundle(bundlePath, text))
  }
  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
