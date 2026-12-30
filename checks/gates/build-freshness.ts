/**
 * Gate 7: Dual-end `tsdown` build freshness (Node ESM + `.d.ts` bundling `src/core`, and
 * Browser classic-script module factory) compared byte-for-byte via `runtime/tmp/` scratch rebuilds,
 * plus classic-script browser bundle safety and structural purity.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { Script } from 'node:vm'
import ts from 'typescript'
import { guardDirectExecution, stripCodeComments, walk } from './shared.ts'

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
 * Whether a specifier stays a module-table `require` — mirrors upstream `coversRequest`
 * (`vendor/dsh/packages/client/tsdown.client.ts`): the module table resolves a `<specifier>/client`
 * it does not hold exactly through `stripClientSuffix`, so both spellings of a requested row
 * resolve to the same module-table entry (DSH 0.3.0 moved `declare module` targets to `/client`).
 */
export function coversClientPlatformRequest(specifier: string): boolean {
  if (CLIENT_PLATFORM_MODULES.has(specifier)) return true
  const stripped = specifier.endsWith('/client') ? specifier.slice(0, -'/client'.length) : specifier
  return CLIENT_PLATFORM_MODULES.has(stripped)
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  const visit = (current: string): void => {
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
 */
export function packageBuildFreshnessProblems(input: {
  packageDir: string
  scratchDir: string
  binDir?: string
  label?: string
}): string[] {
  const {
    packageDir,
    scratchDir,
    binDir = join(packageDir, 'node_modules', '.bin'),
    label = packageDir,
  } = input
  const libDir = join(packageDir, 'lib')
  if (!existsSync(libDir)) return [`\`${label}/lib\` is missing — run \`pnpm build\` first`]
  const tsdown = join(binDir, 'tsdown')
  const problems: string[] = []

  const nodeScratch = join(scratchDir, 'node')
  const clientScratch = join(scratchDir, 'client')
  rmSync(nodeScratch, { recursive: true, force: true })
  rmSync(clientScratch, { recursive: true, force: true })
  mkdirSync(nodeScratch, { recursive: true })
  mkdirSync(clientScratch, { recursive: true })

  if (existsSync(join(packageDir, 'tsdown.node.config.ts'))) {
    try {
      execFileSync(tsdown, ['-c', 'tsdown.node.config.ts', '--out-dir', nodeScratch, '--logLevel', 'silent'], {
        cwd: packageDir,
        stdio: 'ignore',
      })
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      problems.push(`\`${label}\`: Node tsdown rebuild failed (${msg.split('\n')[0] ?? msg})`)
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
    // BUG-865: the loop above is one-directional (scratch → lib). A leftover file in lib/ that
    // no fresh build produces must also be reported, otherwise a stale chunk still ships.
    if (nodeFiles.length > 0) {
      const scratchSet = new Set(nodeFiles)
      const libNodeFiles = listFiles(libDir).filter(rel =>
        !rel.startsWith('client/') && !rel.endsWith('.map') && !rel.endsWith('.tsbuildinfo'))
      for (const rel of libNodeFiles) {
        if (!scratchSet.has(rel)) {
          problems.push(`\`${label}/lib/${rel}\` is a stale extra file not produced by a fresh Node build — run \`pnpm build\``)
        }
      }
    }
  }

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
      problems.push(`\`${label}\`: browser tsdown rebuild failed (${msg.split('\n')[0] ?? msg})`)
    }
    const rebuilt = join(clientScratch, 'index.js')
    if (!existsSync(rebuilt)) {
      problems.push(`\`${label}\`: browser tsdown rebuild produced no index.js`)
    } else if (!existsSync(clientBuilt)) {
      problems.push(`\`${label}/lib/client/index.js\` is missing — run \`pnpm build\``)
    } else if (!readFileSync(rebuilt).equals(readFileSync(clientBuilt))) {
      problems.push(`\`${label}/lib/client/index.js\` is stale compared to fresh browser tsdown build — run \`pnpm build\``)
    }
    // BUG-865 (client half): compare the whole client output set, not only index.js.
    const clientScratchSet = new Set(listFiles(clientScratch).filter(rel => !rel.endsWith('.map')))
    for (const rel of listFiles(join(libDir, 'client')).filter(rel => !rel.endsWith('.map'))) {
      if (!clientScratchSet.has(rel)) {
        problems.push(`\`${label}/lib/client/${rel}\` is a stale extra file not produced by a fresh browser build — run \`pnpm build\``)
      }
    }
  } else {
    // BUG-865 (client half): leftover lib/client files are stale extras even when the source
    // client entry is gone (there is nothing to rebuild or compare against).
    for (const rel of listFiles(join(libDir, 'client')).filter(rel => !rel.endsWith('.map'))) {
      problems.push(`\`${label}/lib/client/${rel}\` is a stale extra file but src/client/index.ts is missing — run \`pnpm build\``)
    }
  }

  return problems
}

interface ClientImport {
  readonly specifier: string
  readonly typeOnly: boolean
  readonly line: number
}

/** Collect every import/export/dynamic-import specifier (relative included) for the Gate 7b scan. */
function collectClientImports(filePath: string, sourceText: string): ClientImport[] {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true)
  const out: ClientImport[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text
      const clause = node.importClause
      const typeOnly = clause !== undefined && (
        clause.phaseModifier === ts.SyntaxKind.TypeKeyword
        || (clause.name === undefined
          && clause.namedBindings !== undefined
          && ts.isNamedImports(clause.namedBindings)
          && clause.namedBindings.elements.length > 0
          && clause.namedBindings.elements.every(el => el.isTypeOnly))
      )
      const line = sf.getLineAndCharacterOfPosition(node.moduleSpecifier.getStart(sf)).line + 1
      out.push({ specifier: spec, typeOnly, line })
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text
      const line = sf.getLineAndCharacterOfPosition(node.moduleSpecifier.getStart(sf)).line + 1
      out.push({ specifier: spec, typeOnly: node.isTypeOnly, line })
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length > 0
      && node.arguments[0] !== undefined
      && ts.isStringLiteral(node.arguments[0])
    ) {
      const spec = node.arguments[0].text
      const line = sf.getLineAndCharacterOfPosition(node.arguments[0].getStart(sf)).line + 1
      out.push({ specifier: spec, typeOnly: false, line })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

function inspectBuiltClientBundle(bundlePath: string, bundleText: string): string[] {
  const problems: string[] = []
  try {
    new Script(bundleText)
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
  const visitReq = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node)
      && ts.isIdentifier(node.expression)
      && node.expression.text === 'require'
      && node.arguments.length === 1
      && node.arguments[0] !== undefined
      && ts.isStringLiteral(node.arguments[0])
    ) {
      const spec = node.arguments[0].text
      if (!coversClientPlatformRequest(spec)) {
        const line = sf.getLineAndCharacterOfPosition(node.arguments[0].getStart(sf)).line + 1
        problems.push(`${bundlePath}:${line}: built bundle require("${spec}") is not in PLATFORM_MODULES`)
      }
    }
    ts.forEachChild(node, visitReq)
  }
  visitReq(sf)
  return problems
}

function stripCssCommentsAndStrings(cssText: string): string {
  let out = ''
  for (let i = 0; i < cssText.length; i += 1) {
    const ch = cssText[i]
    const next = cssText[i + 1]
    if (ch === '/' && next === '*') {
      const end = cssText.indexOf('*/', i + 2)
      i = end === -1 ? cssText.length : end + 1
      continue
    }
    if (ch === '"' || ch === "'") {
      out += ' '
      i += 1
      while (i < cssText.length) {
        if (cssText[i] === '\\') { i += 2; continue }
        if (cssText[i] === ch) break
        i += 1
      }
      continue
    }
    if (ch !== undefined) out += ch
  }
  return out
}

function collectClassesFromSelector(selector: string, classes: Set<string>): void {
  // Drop `[...]` attribute selectors so quoted/unquoted values like `[href=a.b]` never register `.b`.
  const noAttr = selector.replace(/\[[^\]]*\]/g, ' ')
  for (const match of noAttr.matchAll(/\.([A-Za-z_][A-Za-z0-9_-]*)/g)) {
    const name = match[1]
    if (name !== undefined) classes.add(name)
  }
}

function collectCssModuleClasses(cssText: string): Set<string> {
  const clean = stripCssCommentsAndStrings(cssText)
  const classes = new Set<string>()
  const NESTED_AT_RULE_RE = /^@(?:media|container|supports|layer|scope|starting-style)\b/i
  // Track each open block: `rule` skips declarations; `group` recurses into nested selectors.
  const stack: Array<'group' | 'skip'> = ['group']
  let buf = ''
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]
    const mode = stack.at(-1) ?? 'group'
    if (ch === '{') {
      const preamble = buf.trim()
      buf = ''
      if (mode === 'group') {
        if (preamble.startsWith('@')) {
          stack.push(NESTED_AT_RULE_RE.test(preamble) ? 'group' : 'skip')
        } else {
          collectClassesFromSelector(preamble, classes)
          stack.push('skip')
        }
      } else {
        stack.push('skip')
      }
    } else if (ch === '}') {
      if (stack.length > 1) stack.pop()
      buf = ''
    } else if (ch === ';') {
      buf = ''
    } else if (mode === 'group' && ch !== undefined) {
      buf += ch
    }
  }
  return classes
}

function collectLocalBindings(node: ts.Node, out: Set<string>): void {
  if (ts.isIdentifier(node)) { out.add(node.text); return }
  if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) {
    for (const el of node.elements) {
      if (ts.isBindingElement(el)) collectLocalBindings(el.name, out)
    }
  }
}

function staticCssKey(node: ts.Expression | undefined): string | undefined {
  if (node === undefined) return undefined
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  return undefined
}

function checkCssModuleKeyReferences(
  file: string,
  sourceText: string,
  cssClassesByFile: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true)
  const localImports = new Map<string, { readonly target: string; readonly classes: ReadonlySet<string> }>()
  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt)
      && ts.isStringLiteral(stmt.moduleSpecifier)
      && stmt.moduleSpecifier.text.startsWith('.')
      && stmt.moduleSpecifier.text.endsWith('.module.css')
    ) {
      const target = resolve(dirname(file), stmt.moduleSpecifier.text)
      const classes = cssClassesByFile.get(target)
      if (classes === undefined) continue
      if (stmt.importClause?.name !== undefined) {
        localImports.set(stmt.importClause.name.text, { target, classes })
      } else if (stmt.importClause?.namedBindings !== undefined && ts.isNamespaceImport(stmt.importClause.namedBindings)) {
        localImports.set(stmt.importClause.namedBindings.name.text, { target, classes })
      }
    }
  }
  if (localImports.size === 0) return []
  const problems: string[] = []
  const visit = (node: ts.Node, shadowed: ReadonlySet<string>): void => {
    let nextShadowed = shadowed
    if (ts.isFunctionLike(node) || ts.isBlock(node) || ts.isCatchClause(node)) {
      const added = new Set<string>()
      if (ts.isFunctionLike(node)) {
        for (const p of node.parameters) collectLocalBindings(p.name, added)
      } else if (ts.isBlock(node)) {
        for (const st of node.statements) {
          if (ts.isVariableStatement(st)) {
            for (const decl of st.declarationList.declarations) collectLocalBindings(decl.name, added)
          }
        }
      } else if (ts.isCatchClause(node) && node.variableDeclaration !== undefined) {
        collectLocalBindings(node.variableDeclaration.name, added)
      }
      if (added.size > 0) {
        nextShadowed = new Set([...shadowed, ...added])
      }
    }
    if (ts.isIdentifier(node) && !nextShadowed.has(node.text) && localImports.has(node.text)) {
      const parent = node.parent
      const isDirectAccess = (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent))
        && parent.expression === node
      const isDeclarationOrPropertyName = (ts.isPropertyAccessExpression(parent) && parent.name === node)
        || (ts.isPropertyAssignment(parent) && parent.name === node)
        || (ts.isPropertySignature(parent) && parent.name === node)
        || (ts.isMethodDeclaration(parent) && parent.name === node)
        || ts.isImportClause(parent)
        || ts.isNamespaceImport(parent)
        || ts.isImportSpecifier(parent)
        || ts.isTypeQueryNode(parent)
      if (!isDirectAccess && !isDeclarationOrPropertyName) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        problems.push(
          `${file}:${line}: CSS Module namespace "${node.text}" is used through an alias/destructuring/value — `
          + `use direct static property access (${node.text}.key) so Gate 7b can verify it`,
        )
      }
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && !nextShadowed.has(node.expression.text)) {
      const entry = localImports.get(node.expression.text)
      if (entry !== undefined && !entry.classes.has(node.name.text)) {
        const line = sf.getLineAndCharacterOfPosition(node.name.getStart(sf)).line + 1
        problems.push(
          `${file}:${line}: CSS Module key "${node.expression.text}.${node.name.text}" is not defined in ${entry.target}`,
        )
      }
    } else if (
      ts.isElementAccessExpression(node)
      && ts.isIdentifier(node.expression)
      && !nextShadowed.has(node.expression.text)
    ) {
      const entry = localImports.get(node.expression.text)
      if (entry !== undefined) {
        const key = staticCssKey(node.argumentExpression)
        if (key === undefined) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
          problems.push(
            `${file}:${line}: CSS Module key "${node.expression.text}[…]" is dynamic — `
            + 'use a static property access so Gate 7b can verify it',
          )
          ts.forEachChild(node, (child) => { visit(child, nextShadowed) })
          return
        }
        if (entry.classes.has(key)) {
          ts.forEachChild(node, (child) => { visit(child, nextShadowed) })
          return
        }
        const line = sf.getLineAndCharacterOfPosition(node.argumentExpression.getStart(sf)).line + 1
        problems.push(
          `${file}:${line}: CSS Module key "${node.expression.text}[${JSON.stringify(key)}]" is not defined in ${entry.target}`,
        )
      }
    }
    ts.forEachChild(node, (child) => { visit(child, nextShadowed) })
  }
  visit(sf, new Set())
  return problems
}

/**
 * Gate 7b: Client source tree & built classic script structural purity guard.
 */
export function clientScriptSafetyProblems(input: {
  clientDir: string
  bundlePath: string
  maxCssLineLength?: number
  maxCssImportantCount?: number
  maxHostAttrSelectors?: number
}): string[] {
  const {
    clientDir,
    bundlePath,
    maxCssLineLength = 320,
    maxCssImportantCount = 0,
    maxHostAttrSelectors = 0,
  } = input
  const problems: string[] = []
  const tsSources = walk(clientDir, ['.ts', '.tsx'])
  const cssSources = walk(clientDir, ['.css'])
  const cssClassesByFile = new Map<string, ReadonlySet<string>>()
  for (const cssFile of cssSources) {
    if (cssFile.endsWith('.module.css')) {
      cssClassesByFile.set(resolve(cssFile), collectCssModuleClasses(readFileSync(cssFile, 'utf8')))
    }
  }
  // Single-package merge: core is the sibling directory `src/core`, not a workspace package. The old
  // `cabinet-core/types` specifier whitelist becomes a directory-level rule — ANY import reaching core
  // (relative `../../core/...` or the `cabinet-core` alias) must be type-only, so the browser bundle
  // never pulls Node-only core runtime code. Deep-import discipline is Gate 1's barrel guard.
  const coreDir = resolve(clientDir, '..', 'core')
  let importantTotal = 0
  let hostAttrTotal = 0

  for (const file of tsSources) {
    const norm = file.replaceAll('\\', '/')
    if (norm.endsWith('/theme-styles.ts') || norm.endsWith('.styles.ts')) {
      problems.push(`${file}: legacy TS stylesheet module is forbidden — move rules into *.module.css or theme-surface.css`)
    }
    const raw = readFileSync(file, 'utf8')
    problems.push(...checkCssModuleKeyReferences(file, raw, cssClassesByFile))
    for (const imp of collectClientImports(file, raw)) {
      if (imp.specifier.startsWith('node:')) {
        problems.push(`${file}:${imp.line}: Node builtin import "${imp.specifier}" is forbidden in browser client`)
        continue
      }
      const intoCore = imp.specifier.startsWith('.')
        ? (() => {
          const target = resolve(dirname(file), imp.specifier)
          return target === coreDir || target.startsWith(`${coreDir}/`)
        })()
        : (imp.specifier === 'cabinet-core' || imp.specifier.startsWith('cabinet-core/'))
      if (intoCore) {
        if (!imp.typeOnly) {
          problems.push(`${file}:${imp.line}: client runtime import "${imp.specifier}" from src/core — browser client may only import type-only from core`)
        }
        continue
      }
      if (imp.specifier.startsWith('.')) continue
      if (!coversClientPlatformRequest(imp.specifier)) {
        const kind = imp.typeOnly ? 'type-only' : 'runtime'
        problems.push(
          `${file}:${imp.line}: disallowed ${kind} import "${imp.specifier}" (must stay within PLATFORM_MODULES)`,
        )
      }
    }
  }

  for (const file of cssSources) {
    const raw = readFileSync(file, 'utf8')
    const lines = raw.split('\n')
    let longest = 0
    let longestLineNo = 0
    for (let i = 0; i < lines.length; i += 1) {
      const lineLen = (lines[i] ?? '').length
      if (lineLen > longest) {
        longest = lineLen
        longestLineNo = i + 1
      }
    }
    if (longest > maxCssLineLength) {
      problems.push(
        `${file}: line ${longestLineNo} is ${longest} chars (max ${maxCssLineLength}) — keep CSS formatted and diff-reviewable, never minified onto single lines`,
      )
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
