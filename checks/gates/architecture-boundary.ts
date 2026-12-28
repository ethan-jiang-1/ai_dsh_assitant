/**
 * V2 Group A — Architecture Boundary Gates (Gates 1–4):
 *   1. `src/core` zero `@deepseek-ai/*` imports + zero hardcoded showcase seat IDs in runtime code
 *      + host/client/tests reach core only through its `index.ts` / `types.ts` barrels.
 *   2. 4 DSH cross-version guardrails + anti-session-corruption + v4 `MessageSourceMap & ContextFormed`
 *      + 5th guardrail: function plugin entries named-export `name`/`inject`/`apply` and never `export default`.
 *   3. Native `ui-sidebar` preservation (never `disabled: true`).
 *   4. Three-tier capability preset physical isolation (`cabinet-general` / `cabinet-external` / `cabinet-sealed`).
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { isAbsolute, posix, relative, resolve, sep } from 'node:path'
import ts from 'typescript'
import {
  daysBetweenIsoDates,
  guardDirectExecution,
  isPlaceholderMetaValue,
  isValidIsoCalendarDate,
  MAX_EXEMPTION_TTL_DAYS,
  parseCordisYaml,
  parseCordisYamlWithJsMarkers,
  stripCodeComments,
  validateRatchetBaselineMeta,
  validateRatchetEntryApproval,
  type RatchetBaselineMeta,
  type RatchetEntryApproval,
  type SourceFileInput,
} from './shared.ts'
import { FS_BOUNDARY_OWNERS } from './boundary-owners.ts'
export { fingerprintRatchetGrowthProblems } from './ratchet-growth.ts'
import { collectCordisRows } from './composition.ts'
import { TIER_FORBIDDEN_PLUGIN_SLUGS } from '../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts'

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)


const SHOWCASE_SEAT_IDS = new Set(['chief', 'secretary', 'research', 'finance'])

function scriptKindFor(filePath: string): ts.ScriptKind {
  if (filePath.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (filePath.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.[cm]?js$/.test(filePath)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

function leadingStaticString(expr: ts.Expression): string | undefined {
  if (ts.isParenthesizedExpression(expr)) return leadingStaticString(expr.expression)
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text
  if (ts.isTemplateExpression(expr)) return expr.head.text
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = leadingStaticString(expr.left)
    const right = leadingStaticString(expr.right)
    if (left !== undefined && right !== undefined) return left + right
    return left
  }
  return undefined
}

const MODULE_SPECIFIERS = new Set(['module', 'node:module'])

function isCreateRequireCall(expr: ts.Expression, createReqBindings: ReadonlySet<string>): boolean {
  return ts.isCallExpression(expr)
    && ts.isIdentifier(expr.expression)
    && createReqBindings.has(expr.expression.text)
}

function hasDeepseekAiModuleRef(sourceText: string, filePath: string): boolean {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, scriptKindFor(filePath))
  const createReqBindings = new Set<string>()
  const requireBindings = new Set<string>(['require'])

  const collectModuleBindings = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node)
      && ts.isStringLiteral(node.moduleSpecifier)
      && MODULE_SPECIFIERS.has(node.moduleSpecifier.text)
      && node.importClause?.namedBindings !== undefined
      && ts.isNamedImports(node.importClause.namedBindings)
    ) {
      for (const el of node.importClause.namedBindings.elements) {
        if ((el.propertyName ?? el.name).text === 'createRequire') {
          createReqBindings.add(el.name.text)
        }
      }
    } else if (ts.isVariableDeclaration(node) && node.initializer !== undefined && ts.isIdentifier(node.name)) {
      if (ts.isIdentifier(node.initializer) && createReqBindings.has(node.initializer.text)) {
        createReqBindings.add(node.name.text)
      } else if (isCreateRequireCall(node.initializer, createReqBindings)) {
        requireBindings.add(node.name.text)
      } else if (ts.isIdentifier(node.initializer) && requireBindings.has(node.initializer.text)) {
        requireBindings.add(node.name.text)
      }
    }
    ts.forEachChild(node, collectModuleBindings)
  }
  collectModuleBindings(sf)

  let found = false
  const checkExpr = (expr: ts.Expression | undefined): void => {
    if (found || expr === undefined) return
    const text = leadingStaticString(expr)
    if (text !== undefined && text.startsWith('@deepseek-ai/')) found = true
  }
  const visit = (node: ts.Node): void => {
    if (found) return
    // Constant-assignment bypass: `const spec = '@deepseek-ai/dsh-agent'; await import(spec)`
    // hides the package name in a plain string literal that the call-site evaluator cannot see
    // (BUG-1077). Any string literal naming the package inside src/core is a purity violation.
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text.startsWith('@deepseek-ai')) {
      found = true
      return
    }
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined) {
      checkExpr(node.moduleSpecifier)
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      checkExpr(node.moduleReference.expression)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      if (node.argument.literal.text.startsWith('@deepseek-ai/')) found = true
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      const isDynImport = callee.kind === ts.SyntaxKind.ImportKeyword
      const isImportMetaResolve = ts.isPropertyAccessExpression(callee)
        && ts.isMetaProperty(callee.expression)
        && callee.expression.keywordToken === ts.SyntaxKind.ImportKeyword
        && callee.expression.name.text === 'meta'
        && callee.name.text === 'resolve'
      const isRequire = ts.isIdentifier(callee) && requireBindings.has(callee.text)
      const isRequireResolve = ts.isPropertyAccessExpression(callee)
        && ts.isIdentifier(callee.expression)
        && requireBindings.has(callee.expression.text)
        && callee.name.text === 'resolve'
      const isDirectCreateRequire = ts.isPropertyAccessExpression(callee)
        && isCreateRequireCall(callee.expression, createReqBindings)
        && callee.name.text === 'resolve'
      const isInlineCreateRequireCall = isCreateRequireCall(callee, createReqBindings)
      if (isDynImport || isImportMetaResolve || isRequire || isRequireResolve || isDirectCreateRequire || isInlineCreateRequireCall) {
        checkExpr(node.arguments[0])
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

/**
 * Gate 1: `src/core` has zero `@deepseek-ai/*` imports, and runtime code has zero hardcoded
 * showcase seat IDs (`chief`/`secretary`/`research`/`finance` belong only in `packs/executive-cabinet/`).
 *
 * Single-package merge: core no longer has its own `package.json`, so the old four-dependency-section
 * declaration scan is retired (the merged manifest legitimately carries `@deepseek-ai/*` peer deps for
 * the host). The import scan below is the load-bearing purity guard — core must stay 100% DSH-independent.
 */
export function corePurityAndSeatHardcodingProblems(input: {
  coreSources: readonly SourceFileInput[]
  runtimeSources: readonly SourceFileInput[]
  sharedSources?: readonly SourceFileInput[]
}): string[] {
  const { coreSources, runtimeSources } = input
  const problems: string[] = []
  for (const file of [...coreSources, ...(input.sharedSources ?? [])]) {
    if (hasDeepseekAiModuleRef(file.text, file.path)) {
      problems.push(`${file.path}: imports @deepseek-ai/* — src/core and src/shared must remain 100% DSH-independent`)
    }
  }
  for (const file of runtimeSources) {
    const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, scriptKindFor(file.path))
    const hits = new Set<string>()
    const visit = (node: ts.Node): void => {
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && SHOWCASE_SEAT_IDS.has(node.text)) {
        hits.add(`'${node.text}'`)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    if (hits.size > 0) {
      const msg = `hardcodes showcase seat ID(s) ${[...hits].join(', ')} — showcase names belong only in packs/executive-cabinet/`
      problems.push(`${file.path}: ${msg}`)
    }
  }
  return problems
}

const CORE_BARREL_ALIASES = new Set(['cabinet-core', 'cabinet-core/types'])
const CORE_TS_EXTENSION_RE = /\.(?:[cm]?[jt]s|[jt]sx)$/

function unwrapStaticExpression(expr: ts.Expression): ts.Expression {
  let cur = expr
  for (;;) {
    if (
      ts.isParenthesizedExpression(cur)
      || ts.isAsExpression(cur)
      || ts.isTypeAssertionExpression(cur)
      || ts.isNonNullExpression(cur)
      || ts.isSatisfiesExpression(cur)
    ) {
      cur = cur.expression
      continue
    }
    return cur
  }
}

/**
 * Resolve the subset of computed module specifiers a short-lived test refactor can write
 * without turning Gate 01 into a full JavaScript evaluator. The previous `ts.preProcessFile`
 * scan sees literals only; `const p = ['..', 'core', 'file.ts'].join('/'); import(p)` is a
 * `string`, but an unproven one. Every unresolvable dynamic import is rejected separately:
 * "not seen" is not the same as "proven not to touch core".
 */
function staticModuleSpecifierValue(
  expr: ts.Expression,
  initializers: ReadonlyMap<string, ts.Expression>,
  seen: Set<string> = new Set(),
): string | undefined {
  const cur = unwrapStaticExpression(expr)
  if (ts.isStringLiteral(cur) || ts.isNoSubstitutionTemplateLiteral(cur)) return cur.text
  if (ts.isTemplateExpression(cur)) {
    let text = cur.head.text
    for (const span of cur.templateSpans) {
      const value = staticModuleSpecifierValue(span.expression, initializers, seen)
      if (value === undefined) return undefined
      text += value + span.literal.text
    }
    return text
  }
  if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticModuleSpecifierValue(cur.left, initializers, seen)
    const right = staticModuleSpecifierValue(cur.right, initializers, seen)
    return left !== undefined && right !== undefined ? left + right : undefined
  }
  if (ts.isIdentifier(cur)) {
    if (seen.has(cur.text)) return undefined
    const initializer = initializers.get(cur.text)
    if (initializer === undefined) return undefined
    const nextSeen = new Set(seen)
    nextSeen.add(cur.text)
    return staticModuleSpecifierValue(initializer, initializers, nextSeen)
  }
  if (ts.isCallExpression(cur)) {
    const callee = cur.expression
    if (
      ts.isPropertyAccessExpression(callee)
      && callee.name.text === 'join'
      && ts.isArrayLiteralExpression(callee.expression)
    ) {
      const separator = cur.arguments[0] === undefined
        ? ','
        : staticModuleSpecifierValue(cur.arguments[0], initializers, seen)
      if (separator === undefined) return undefined
      const values: string[] = []
      for (const element of callee.expression.elements) {
        if (ts.isSpreadElement(element) || ts.isOmittedExpression(element)) return undefined
        const value = staticModuleSpecifierValue(element, initializers, seen)
        if (value === undefined) return undefined
        values.push(value)
      }
      return values.join(separator)
    }
    const isJoin = (ts.isIdentifier(callee) && callee.text === 'join')
      || (ts.isPropertyAccessExpression(callee) && callee.name.text === 'join')
    if (isJoin) {
      const parts: string[] = []
      for (const arg of cur.arguments) {
        const value = staticModuleSpecifierValue(arg, initializers, seen)
        if (value === undefined) return undefined
        parts.push(value)
      }
      return parts.length > 0 ? posix.join(...parts) : undefined
    }
  }
  return undefined
}

function staticStringInitializers(sf: ts.SourceFile): Map<string, ts.Expression> {
  const out = new Map<string, ts.Expression>()
  const bindingCounts = new Map<string, number>()
  const countName = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      bindingCounts.set(name.text, (bindingCounts.get(name.text) ?? 0) + 1)
      return
    }
    for (const element of name.elements) {
      if (!ts.isOmittedExpression(element)) countName(element.name)
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportSpecifier(node) || ts.isImportClause(node)) {
      if (node.name !== undefined) bindingCounts.set(node.name.text, (bindingCounts.get(node.name.text) ?? 0) + 1)
    } else if (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)) {
      if (node.name !== undefined) countName(node.name)
    } else if (ts.isCatchClause(node) && node.variableDeclaration !== undefined) {
      countName(node.variableDeclaration.name)
    }
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.initializer !== undefined
      && ts.isVariableDeclarationList(node.parent)
      && (node.parent.flags & ts.NodeFlags.Const) !== 0
    ) {
      out.set(node.name.text, node.initializer)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  for (const name of out.keys()) {
    if ((bindingCounts.get(name) ?? 0) !== 1) out.delete(name)
  }
  return out
}

/**
 * Gate 1 (barrel discipline, single-package merge): host/client/tests may reach `src/core` only through
 * its two barrels (`index.ts` / `types.ts`). Deep relative imports (`../core/roster/store.ts`) and alias
 * subpath imports (`cabinet-core/roster/store`) bypass the deep-module interface the directory seam
 * preserves. Static import syntax is checked by TS's preprocessor; computed `import()` expressions are
 * evaluated only for the literal/template/`join` subset and otherwise rejected as unproven rather than
 * silently assumed harmless.
 */
export function coreBarrelAccessProblems(input: {
  repoRoot: string
  coreDir: string
  sources: readonly SourceFileInput[]
}): string[] {
  const { repoRoot, coreDir, sources } = input
  const problems: string[] = []
  const coreRel = relative(repoRoot, coreDir).split(sep).join('/')
  const barrelIndex = `${coreRel}/index`
  const barrelTypes = `${coreRel}/types`
  for (const file of sources) {
    const fileRel = (isAbsolute(file.path) ? relative(repoRoot, file.path) : file.path).split(sep).join('/')
    const sf = ts.createSourceFile(fileRel, file.text, ts.ScriptTarget.Latest, true, scriptKindFor(file.path))
    const initializers = staticStringInitializers(sf)
    const pre = ts.preProcessFile(file.text, true, true)
    const seen = new Set<string>()
    const checkSpecifier = (spec: string): void => {
      if (seen.has(spec)) return
      seen.add(spec)
      if (CORE_BARREL_ALIASES.has(spec)) return
      if (spec.startsWith('cabinet-core/')) {
        problems.push(`${file.path} -> ${spec}: alias subpath deep-import into src/core — reach core only via the index.ts/types.ts barrels (or the cabinet-core / cabinet-core/types aliases)`)
        return
      }
      if (!spec.startsWith('.') && !isAbsolute(spec)) return
      const target = isAbsolute(spec)
        ? posix.normalize(relative(repoRoot, spec).split(sep).join('/'))
        : posix.normalize(posix.join(posix.dirname(fileRel), spec))
      if (target !== coreRel && !target.startsWith(`${coreRel}/`)) return
      const stripped = target.replace(CORE_TS_EXTENSION_RE, '')
      const normalized = stripped === coreRel ? barrelIndex : stripped
      if (normalized !== barrelIndex && normalized !== barrelTypes) {
        problems.push(`${file.path} -> ${spec}: deep import into src/core — host/client/tests must reach core only through the index.ts/types.ts barrels`)
      }
    }
    for (const imp of pre.importedFiles) checkSpecifier(imp.fileName)
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const argument = node.arguments[0]
        const spec = argument === undefined ? undefined : staticModuleSpecifierValue(argument, initializers)
        if (spec === undefined) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
          problems.push(
            `${file.path}:${line}: dynamic import specifier is not statically resolvable — Gate 01 cannot prove the core barrel boundary; `
            + 'use a literal import or a statically-known string',
          )
        } else {
          checkSpecifier(spec)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return problems
}

/**
 * Gate 2: 4 DSH cross-version guardrails + anti-session-corruption.
 */
export function dshCrossVersionGuardrailProblems(input: { sources: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  for (const file of input.sources) {
    const code = stripCodeComments(file.text)
    if (/\bagents\s*\.\s*roots\s*\(/.test(code)) {
      problems.push(`${file.path}: calls agents.roots() — use ctx.agents.list() instead`)
    }
    if (/\bagents\s*\.\s*resume\s*\(/.test(code)) {
      problems.push(`${file.path}: calls agents.resume() — wake sessions through sessionController instead`)
    }
    if (/\bsettings\s*\.\s*register\s*\(/.test(code)) {
      problems.push(`${file.path}: calls settings.register() — declare config via Cordis Schema instead`)
    }
    if (/session\.v\d+\.jsonl/.test(code) && /\b(?:writeFile|appendFile|writeFileSync|appendFileSync)\b/.test(code)) {
      problems.push(`${file.path}: writes directly to DSH session JSONL — never write custom events into session logs`)
    }
    const msgMapStart = /interface\s+MessageSourceMap\s*\{/g
    for (const match of code.matchAll(msgMapStart)) {
      const startIdx = (match.index ?? 0) + match[0].length
      let depth = 1
      let pos = startIdx
      while (pos < code.length && depth > 0) {
        if (code[pos] === '{') depth += 1
        else if (code[pos] === '}') depth -= 1
        pos += 1
      }
      const body = code.slice(startIdx, Math.max(startIdx, pos - 1))
      if (body.trim() !== '' && !body.includes('ContextFormed')) {
        problems.push(`${file.path}: MessageSourceMap declaration must intersect & ContextFormed`)
      }
    }
  }
  return problems
}

function hasNamedExport(code: string, binding: string): boolean {
  const declaration = new RegExp(`^export\\s+(?:const|let|var|(?:async\\s+)?function)\\s+${binding}\\b`, 'm')
  if (declaration.test(code)) return true
  for (const match of code.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const clause of (match[1] ?? '').split(',')) {
      const parts = clause.trim().split(/\s+as\s+/)
      const exported = (parts[1] ?? parts[0] ?? '').trim().replace(/^type\s+/, '')
      if (exported === binding) return true
    }
  }
  return false
}

/**
 * Gate 2 (5th DSH guardrail): a function plugin entry must publish `name` / `inject` / `apply` as named
 * exports and must NOT have a default export.
 */
export function functionPluginExportShapeProblems(input: { entries: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  for (const file of input.entries) {
    const code = stripCodeComments(file.text)
    const hasDefault = /^export\s+default\b/m.test(code) || /^export\s*\{[^}]*\bas\s+default\b[^}]*\}/m.test(code)
    if (hasDefault) {
      problems.push(`${file.path}: function plugin entry must not have an export default — Loader.unwrapExports prefers .default over the named exports (DSH postmortem 0001)`)
    }
    for (const binding of ['name', 'inject', 'apply']) {
      if (!hasNamedExport(code, binding)) {
        problems.push(`${file.path}: function plugin entry must named-export ${binding}`)
      }
    }
  }
  return problems
}

/**
 * Gate 3: Native `ui-sidebar` must never be disabled in any composition patch.
 */
export function sidebarPreservationProblems(input: { yamlFiles: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  for (const file of input.yamlFiles) {
    let docs: unknown
    try {
      // BUG-711: keep `!!js` disabled values as markers. A truthy/dynamic expression is not a
      // booleans-false promise and must not slip past the `disabled === true` equality check.
      docs = parseCordisYamlWithJsMarkers(file.text)
    } catch {
      continue
    }
    for (const row of collectCordisRows(docs)) {
      if (row.id === 'ui-sidebar' && row.disabled !== undefined && row.disabled !== false) {
        problems.push(`${file.path}: disables native ui-sidebar — V2 must preserve native ui-sidebar/ui-workspace`)
      }
    }
  }
  return problems
}

function collectPresetPlugins(plugins: unknown): Record<string, unknown>[] {
  // A group can carry its children either as an array `config` or as `config.plugins`; the shared
  // flattener understands both and the same `insert` wrappers the runtime loader sees. Keep this
  // helper as the one gate-side collector so a new structural spelling cannot be invisible (BUG-711 family).
  return collectCordisRows(plugins)
}

/**
 * Gate 4: Three-tier capability preset physical isolation assertions across declared bundle patches.
 */
export function presetIsolationProblems(input: {
  patchText?: string
  patchFiles?: readonly SourceFileInput[]
  /** Vendor bundle patch sources; lets the cwd-mutation guard follow the upstream row's presence. */
  vendorPatchFiles?: readonly SourceFileInput[]
}): string[] {
  const sources: readonly SourceFileInput[] = input.patchFiles
    ?? (input.patchText !== undefined ? [{ path: 'cordis.patch.yml', text: input.patchText }] : [])
  if (sources.length === 0) {
    return ['bundle patches: no patch files provided to Gate 4']
  }
  const problems: string[] = []
  const rows: unknown[] = []
  for (const source of sources) {
    let parsed: unknown
    try {
      parsed = parseCordisYaml(source.text)
    } catch (error) {
      problems.push(`${source.path}: YAML parse error (${String(error)})`)
      continue
    }
    if (!Array.isArray(parsed)) {
      problems.push(`${source.path}: root document must be a YAML sequence`)
      continue
    }
    rows.push(...(parsed as unknown[]))
  }
  if (problems.length > 0) return problems

  // DSH 0.3.0 removed the `working_directory` model tool and its `tool-working-directory` bundle row
  // (upgrade guide `working-directory-tool-removed`), so there is nothing left to disable. Keep the
  // red-line only while the upstream row still exists, derived from the vendor bundle patches.
  const vendorRows: Record<string, unknown>[] = []
  for (const source of input.vendorPatchFiles ?? []) {
    try {
      const parsed = parseCordisYaml(source.text)
      if (Array.isArray(parsed)) vendorRows.push(...collectCordisRows(parsed))
    } catch { /* malformed vendor patch is reported by the vendor gate, not here */ }
  }
  const vendorHasCwdTool = vendorRows.some(r => r.id === 'tool-working-directory')
  const allRows = collectCordisRows(rows)
  const cwdDisabled = allRows.some(r => r.id === 'tool-working-directory' && r.disabled === true)
  if (vendorHasCwdTool && !cwdDisabled) {
    problems.push('bundle patches: must disable global `tool-working-directory` (`disabled: true`)')
  }

  const requiredTiers = ['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const
  const tierRowIds = new Map<string, string>(requiredTiers.map(t => [`preset-${t}`, t]))
  const presets = new Map<string, Record<string, unknown>[]>()
  const auditEntries: Array<{ readonly tier: string; readonly plugins: Record<string, unknown>[] }> = []

  const visitPresetTree = (items: unknown, insideInsert: boolean): void => {
    if (!Array.isArray(items)) return
    for (const item of items) {
      if (!isRecord(item)) continue
      if (Array.isArray(item.insert)) {
        visitPresetTree(item.insert, true)
        continue
      }
      const rowId = typeof item.id === 'string' ? item.id : undefined
      const cfgId = isRecord(item.config) && typeof item.config.id === 'string' ? item.config.id : undefined
      const isAgentPreset = item.name === '@deepseek-ai/dsh-agent-preset'
      const isCabinetPresetRow = (rowId !== undefined && (tierRowIds.has(rowId) || rowId.startsWith('preset-cabinet-')))
        || (isAgentPreset && cfgId !== undefined && cfgId.startsWith('cabinet-'))
      if (isCabinetPresetRow) {
        if (insideInsert && isAgentPreset && cfgId !== undefined) {
          const plugins = collectPresetPlugins(isRecord(item.config) ? item.config.plugins : undefined)
          if (presets.has(cfgId)) {
            problems.push(`bundle patches: duplicate agent-preset definition for "${cfgId}"`)
          } else {
            presets.set(cfgId, plugins)
          }
          auditEntries.push({ tier: cfgId, plugins })
        } else {
          const label = rowId ?? cfgId ?? 'unknown'
          problems.push(`bundle patches: cabinet preset "${label}" must not be defined or overridden outside insert:`)
          const matchedTier = cfgId ?? (rowId !== undefined ? tierRowIds.get(rowId) : undefined)
          if (matchedTier !== undefined && isRecord(item.config) && 'plugins' in item.config) {
            auditEntries.push({ tier: matchedTier, plugins: collectPresetPlugins(item.config.plugins) })
          }
        }
        continue
      }
      // Descending into a group's nested config/plugins exits the enclosing `insert:` context so
      // `insert: -> group: -> config:` overrides are caught, while `group: -> config: -> insert:`
      // re-enters `insideInsert = true` cleanly on the nested `insert:`.
      if (Array.isArray(item.plugins)) visitPresetTree(item.plugins, false)
      if (item.group === true && Array.isArray(item.config)) {
        visitPresetTree(item.config, false)
      } else if (isRecord(item.config) && Array.isArray(item.config.plugins)) {
        visitPresetTree(item.config.plugins, false)
      }
    }
  }
  visitPresetTree(rows, false)

  for (const tier of requiredTiers) {
    if (!presets.has(tier)) problems.push(`bundle patches: missing required tier preset "${tier}"`)
  }

  // BUG-770: cabinet-general also has a physical matrix (no tool-web / shell / goal / session query).
  const forbiddenByTier = new Map<string, { readonly slugs: ReadonlySet<string>; readonly reason: string }>([
    ['cabinet-general', {
      slugs: new Set([...TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-general']].map(s => `@deepseek-ai/${s}`)),
      reason: 'breaks physical capability isolation',
    }],
    ['cabinet-external', {
      slugs: new Set([...TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-external']].map(s => `@deepseek-ai/${s}`)),
      reason: 'breaks physical capability isolation',
    }],
    ['cabinet-sealed', {
      slugs: new Set([...TIER_FORBIDDEN_PLUGIN_SLUGS['cabinet-sealed']].map(s => `@deepseek-ai/${s}`)),
      reason: 'breaks sealed no-network isolation',
    }],
  ])

  for (const { tier, plugins } of auditEntries) {
    const rule = forbiddenByTier.get(tier)
    for (const plugin of plugins) {
      if (rule !== undefined && typeof plugin.name === 'string' && rule.slugs.has(plugin.name)) {
        problems.push(`${tier}: forbidden plugin ${plugin.name} ${rule.reason}`)
      }
      if (plugin.name === '@deepseek-ai/dsh-tool-subagent' && isRecord(plugin.config)) {
        if ('agentPreset' in plugin.config || 'allowedAgentPresets' in plugin.config) {
          problems.push(`${tier}: tool-subagent must not declare agentPreset/allowedAgentPresets (prevents tier escape)`)
        }
      }
      if (plugin.name === '@deepseek-ai/dsh-skill-filesystem' && isRecord(plugin.config)) {
        const dirs = Array.isArray(plugin.config.customSkillDirs) ? (plugin.config.customSkillDirs as unknown[]) : []
        for (const dir of dirs) {
          if (typeof dir === 'string' && /(?:['"]cabinet['"]\s*,\s*['"]skills['"]|cabinet[/\\]skills)/.test(dir)) {
            const msg = 'customSkillDirs must not mount cabinet/skills (bypasses cabinet-host tier/seat scoping and hot-reload, BUG-442)'
            problems.push(`${tier}: skill-filesystem ${msg}`)
          }
        }
      }
    }
  }

  return problems
}

/**
 * Gate 2 (protocol single-source guard, BUG-162): standalone probes that mirror durable
 * `MessageSourceMap` kind literals (such as `probes/diagnose/diagnose-core`) must include the
 * live `DISPATCH_RESULT_SOURCE_KIND` value declared in `packages/dsh-smart-assistant/src/core/roster/sources.ts`.
 */
export function protocolConstantSyncProblems(input: {
  sourcesTsText: string
  probeFiles: readonly SourceFileInput[]
}): string[] {
  const { sourcesTsText, probeFiles } = input
  const problems: string[] = []
  const match = /export\s+const\s+DISPATCH_RESULT_SOURCE_KIND\s*=\s*['"]([^'"]+)['"]/.exec(stripCodeComments(sourcesTsText))
  if (match === null) {
    return ['packages/dsh-smart-assistant/src/core/roster/sources.ts: missing exported string literal DISPATCH_RESULT_SOURCE_KIND']
  }
  const canonicalKind = match[1] ?? ''
  for (const file of probeFiles) {
    const code = stripCodeComments(file.text)
    if (!/DISPATCH_RESULT_SOURCE_KINDS?|cabinet-dispatch-result/.test(code)) continue
    if (!code.includes(`'${canonicalKind}'`) && !code.includes(`"${canonicalKind}"`)) {
      problems.push(`${file.path}: mirrors dispatch-result source.kind without live canonical '${canonicalKind}' from packages/dsh-smart-assistant/src/core/roster/sources.ts (BUG-162)`)
    }
  }
  return problems
}

const APP_ROUTE_PREFIX = '(?:api|plugins|open-in-app)(?:/|$)'
const ROOT_ABSOLUTE_APP_ROUTE_RE = new RegExp(`^/{1,2}${APP_ROUTE_PREFIX}`)
const ABSOLUTE_ORIGIN_APP_ROUTE_RE = new RegExp(`^(?:[A-Za-z][A-Za-z\\d+.-]*:)?//[^/]+/${APP_ROUTE_PREFIX}`)
const RELATIVE_APP_ROUTE_RE = new RegExp(`^(?:\\./)*${APP_ROUTE_PREFIX}`)
const LOCATION_EXPR_RE = /^(?:(?:window|self|globalThis|document|top|parent|frames)\.)?(?:defaultView\.)?location$/
const REQUEST_CONSTRUCTORS = new Set(['Request', 'EventSource', 'WebSocket', 'URL'])
const REQUEST_PROPERTIES = new Set(['href', 'src'])

function calleeName(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text
  return ts.isPropertyAccessExpression(expr) ? expr.name.text : undefined
}

function readsLocation(node: ts.Node): boolean {
  if (ts.isExpression(node)) {
    const compact = node.getText().replace(/\s+/g, '')
    if (LOCATION_EXPR_RE.test(compact)) return true
  }
  return node.forEachChild(readsLocation) === true
}

function literalFragments(node: ts.Expression): { node: ts.Node; text: string }[] {
  if (ts.isParenthesizedExpression(node)) return literalFragments(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    return [...literalFragments(node.left), ...literalFragments(node.right)]
  }
  if (ts.isConditionalExpression(node)) {
    return [...literalFragments(node.whenTrue), ...literalFragments(node.whenFalse)]
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [{ node, text: node.text }]
  }
  if (ts.isTemplateExpression(node)) {
    return [
      { node, text: node.head.text },
      ...node.templateSpans.map(span => ({ node, text: span.literal.text })),
    ]
  }
  return []
}

function requestTargetOf(node: ts.Node): ts.Expression | undefined {
  if (ts.isCallExpression(node)) {
    const name = calleeName(node.expression)
    if (name === 'callJson') return node.arguments[1]
    if (name === 'postRef' || name === 'postApply') return node.arguments[0]
    if (name !== undefined && /^(?:.*fetch(?:er|Fn)?)$/iu.test(name)) return node.arguments[0]
    if (node.expression.kind === ts.SyntaxKind.ImportKeyword) return node.arguments[0]
    return undefined
  }
  if (ts.isNewExpression(node)) {
    const name = calleeName(node.expression)
    return name !== undefined && REQUEST_CONSTRUCTORS.has(name) ? node.arguments?.[0] : undefined
  }
  if (
    ts.isBinaryExpression(node)
    && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && ts.isPropertyAccessExpression(node.left)
    && REQUEST_PROPERTIES.has(node.left.name.text)
  ) {
    return node.right
  }
  return undefined
}

function clientRouteResolutionProblems(filePath: string, text: string): string[] {
  const problems: string[] = []
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const visit = (node: ts.Node): void => {
    const target = requestTargetOf(node)
    if (target !== undefined) {
      const fragments = literalFragments(target)
      const locArg = ts.isNewExpression(node) && calleeName(node.expression) === 'URL' ? node.arguments?.[1] : undefined
      const hasLocationBase = readsLocation(target) || (locArg !== undefined && readsLocation(locArg))
      let reported = false
      for (const frag of fragments) {
        if (ROOT_ABSOLUTE_APP_ROUTE_RE.test(frag.text) || ABSOLUTE_ORIGIN_APP_ROUTE_RE.test(frag.text)) {
          const line = sf.getLineAndCharacterOfPosition(frag.node.getStart(sf)).line + 1
          problems.push(`${filePath}:${line}: root-absolute or hardcoded-origin app route ${JSON.stringify(frag.text)} breaks sub-path reverse proxies — write document-relative (e.g. 'api/...')`)
          reported = true
          break
        }
        if (hasLocationBase && (RELATIVE_APP_ROUTE_RE.test(frag.text) || /(?:^|\/)(?:api|plugins|open-in-app)(?:\/|$)/.test(frag.text))) {
          const line = sf.getLineAndCharacterOfPosition(target.getStart(sf)).line + 1
          problems.push(`${filePath}:${line}: resolves app route against window/document location — resolve document-relative against document.baseURI instead`)
          reported = true
          break
        }
      }
      if (!reported && hasLocationBase && ts.isNewExpression(node) && calleeName(node.expression) === 'URL' && fragments.some(f => RELATIVE_APP_ROUTE_RE.test(f.text))) {
        const line = sf.getLineAndCharacterOfPosition(target.getStart(sf)).line + 1
        problems.push(`${filePath}:${line}: resolves app route against window/document location — resolve document-relative against document.baseURI instead`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return problems
}

/**
 * Gate 2 (client anti-regression guard): XSS / route resolution / raw toISOString / crypto.randomUUID / single data-dsha-surface writer.
 */
function assertsNeverType(type: ts.TypeNode): boolean {
  if (ts.isParenthesizedTypeNode(type)) return assertsNeverType(type.type)
  if (type.kind === ts.SyntaxKind.NeverKeyword) return true
  if (ts.isIntersectionTypeNode(type)) return type.types.some(assertsNeverType)
  if (ts.isUnionTypeNode(type)) return type.types.length > 0 && type.types.every(assertsNeverType)
  return false
}

export function clientAntiPatternProblems(input: { clientSources: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  const surfaceWriters: string[] = []
  for (const file of input.clientSources) {
    const code = stripCodeComments(file.text)
    if (/\bdangerouslySetInnerHTML\b/.test(code)) {
      problems.push(`${file.path}: forbids dangerouslySetInnerHTML in client slots — render via React text nodes / MarkdownSafe`)
    }
    if (/\.innerHTML\s*=/.test(code)) {
      problems.push(`${file.path}: forbids .innerHTML assignment in client slots — render via React elements`)
    }
    if (/\bdocument\.write\s*\(/.test(code)) {
      problems.push(`${file.path}: forbids document.write() in client slots`)
    }
    if (/\b[A-Za-z0-9_$]*[sS]essionId[?!]?\s*\.\s*slice\s*\(\s*0\s*,\s*8\s*\)/.test(code)) {
      problems.push(`${file.path}: truncates a sessionId with .slice(0, 8) (yields literal "session-") — use readableSessionRef / strip "session-" first (BUG-127/153)`)
    }
    const backendErrorRegex = new RegExp(
      '/[^/\\n]*(?:not found|enoent|sessions\\s*目录|credentials\\s*目录)[^/\\n]*/[gimsuy]*\\s*\\.\\s*test\\s*\\(',
    )
    if (backendErrorRegex.test(code) || /\b(?:err|e)\s*\.\s*message\s*\.\s*(?:match|search)\s*\(/.test(code)) {
      problems.push(`${file.path}: matches backend error text via regex — branch on structured errorCode / forbiddenReason instead`)
    }
    if (/\.toISOString\s*\(/.test(code)) {
      problems.push(`${file.path}: formats timestamp via raw .toISOString() in client UI — use fmtLocalDateTime / locale formatter instead (BUG-430)`)
    }
    if (/\bcrypto\s*\.\s*randomUUID\s*\(/.test(code) || /\bfrom\s+['"](?:node:)?crypto['"]/.test(code)) {
      problems.push(`${file.path}: forbids crypto.randomUUID() / node:crypto in browser client (withheld outside HTTPS secure contexts) — use safe fallback ID helper`)
    }
    const surfaceRe = new RegExp(
      '(?:dataset\\.dshaSurface\\s*=|delete\\s+[^\\n;]*dataset\\.dshaSurface\\b'
      + '|setAttribute\\s*\\(\\s*[\'"]data-dsha-surface[\'"]|removeAttribute\\s*\\(\\s*[\'"]data-dsha-surface[\'"])',
    )
    if (surfaceRe.test(code)) {
      surfaceWriters.push(file.path)
    }
    const sfClient = ts.createSourceFile(
      file.path,
      file.text,
      ts.ScriptTarget.Latest,
      true,
      file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const visitNeverCast = (node: ts.Node): void => {
      if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && assertsNeverType(node.type)) {
        const line = sfClient.getLineAndCharacterOfPosition(node.type.getStart(sfClient)).line + 1
        problems.push(
          `${file.path}:${line}: forbids \`as never\` cast in client code — `
          + 'use SlotComponent or proper generic parameter typing instead',
        )
      }
      ts.forEachChild(node, visitNeverCast)
    }
    visitNeverCast(sfClient)
    problems.push(...clientRouteResolutionProblems(file.path, file.text))
  }
  if (surfaceWriters.length > 1) {
    problems.push(`multiple client files mutate data-dsha-surface (${surfaceWriters.join(', ')}) — keep single surface owner to prevent unmount races (BUG-387)`)
  }
  return problems
}

const ALLOWED_LEGACY_HOST_MOCK_FILES = new Set([
  'tests/host/cabinet-routes.spec.ts',
  'tests/host/route-invariants-matrix.spec.ts',
  'tests/host/helpers/real-cabinet-harness.ts',
  'tests/host/host-fs-gateway.spec.ts',
  'tests/host/matter-reconcile-and-routine-rmw.spec.ts',
])

const FORBIDDEN_ALWAYS_MOCK_SERVICES = new Set(['tools', 'agents', 'systemPrompt'])
const FORBIDDEN_CLIENT_UNIT_MOCK_SERVICES = new Set(['sessions', 'remote', 'modelDirectories'])
const FORBIDDEN_LEGACY_HOST_MOCK_SERVICES = new Set([
  'sessionController', 'workspaceRegistry', 'schedule', 'connection', 'sessionQuery',
])

/**
 * Gate 2 (anti-drift guard): forbid retired private brittle mocks across `tests/`.
 * Uses the TypeScript AST so aliased context receivers (e.g. `const host = ctx; host.provide(...)`)
 * and bracket calls (`ctx['provide'](...)`) cannot slip past a `ctx.provide` regex.
 */
export function privateMockRegressionProblems(input: { testSources: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  for (const file of input.testSources) {
    const norm = file.path.replaceAll('\\', '/')
    // The gate self-test suite embeds forbidden snippet strings as negative-control fixtures.
    if (norm === 'tests/checks/v2-gates.test.ts') continue
    const sf = ts.createSourceFile(norm, file.text, ts.ScriptTarget.Latest, true, scriptKindFor(norm))
    const constStrings = new Map<string, string>()
    const collectConstStrings = (n: ts.Node): void => {
      if (
        ts.isVariableDeclaration(n)
        && ts.isIdentifier(n.name)
        && n.initializer !== undefined
        && ts.isVariableDeclarationList(n.parent)
        && (n.parent.flags & ts.NodeFlags.Const) !== 0
      ) {
        const val = stringLiteralValue(n.initializer)
        if (val !== undefined) constStrings.set(n.name.text, val)
      }
      ts.forEachChild(n, collectConstStrings)
    }
    collectConstStrings(sf)
    const isClientUnitTest = norm.startsWith('tests/client/') && !norm.endsWith('/slot-runtime-integration.spec.ts') && !norm.includes('/helpers/')
    const checkLegacyHostMock = !ALLOWED_LEGACY_HOST_MOCK_FILES.has(norm)
    let reportedFakeAgent = false
    let reportedCoreMock = false
    let reportedClientMock = false
    let reportedLegacyHostMock = false

    const visit = (node: ts.Node): void => {
      if (!reportedFakeAgent) {
        if (ts.isInterfaceDeclaration(node) && node.name.text === 'FakeAgent') {
          reportedFakeAgent = true
          problems.push(`${file.path}: forbids private FakeAgent/makeFakeAgent stand-in — use createRealCabinetHarness / mountAgentLoopTestDependencies (docs/testing.md)`)
        } else if (ts.isIdentifier(node) && node.text === 'makeFakeAgent') {
          if (!(ts.isPropertyAssignment(node.parent) && node.parent.name === node)) {
            reportedFakeAgent = true
            problems.push(`${file.path}: forbids private FakeAgent/makeFakeAgent stand-in — use createRealCabinetHarness / mountAgentLoopTestDependencies (docs/testing.md)`)
          }
        }
      }

      if (ts.isCallExpression(node)) {
        const callee = unwrapParens(node.expression)
        const isProvideCall = (ts.isPropertyAccessExpression(callee) && callee.name.text === 'provide')
          || (ts.isElementAccessExpression(callee) && stringLiteralValue(callee.argumentExpression) === 'provide')
        if (isProvideCall && node.arguments.length >= 1) {
          const arg0 = unwrapParens(node.arguments[0]!)
          const serviceName = stringLiteralValue(arg0) ?? (ts.isIdentifier(arg0) ? constStrings.get(arg0.text) : undefined)
          if (serviceName !== undefined) {
            if (!reportedCoreMock && FORBIDDEN_ALWAYS_MOCK_SERVICES.has(serviceName)) {
              reportedCoreMock = true
              problems.push(`${file.path}: forbids private ctx.provide('tools'|'agents'|'systemPrompt', ...) stand-in — mount real DSH services via mountAgentLoopTestDependencies`)
            }
            if (isClientUnitTest && !reportedClientMock && FORBIDDEN_CLIENT_UNIT_MOCK_SERVICES.has(serviceName)) {
              reportedClientMock = true
              problems.push(`${file.path}: forbids ad-hoc ctx.provide('sessions'|'remote'|'modelDirectories', ...) in client unit tests — use dsh-client-contract-harness in slot-runtime-integration.spec.ts (Slice 4)`)
            }
            if (checkLegacyHostMock && !reportedLegacyHostMock && FORBIDDEN_LEGACY_HOST_MOCK_SERVICES.has(serviceName)) {
              reportedLegacyHostMock = true
              problems.push(`${file.path}: forbids new hand-mocked ctx.provide('sessionController'|'workspaceRegistry'|'schedule'|'connection'|'sessionQuery', ...) — mount real DSH services instead`)
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return problems
}

/**
 * AST check (DSH 0.2.2 `verify-no-top-level-await` parity): forbid module-scope `await`,
 * `for await`, and `await using` inside importable package sources (`packages/*\/src/`).
 */
export function topLevelAwaitProblems(input: { sources: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  const AWAIT_USING: number = ts.NodeFlags.AwaitUsing
  const startsFunctionScope = (node: ts.Node): boolean =>
    ts.isFunctionDeclaration(node)
    || ts.isFunctionExpression(node)
    || ts.isArrowFunction(node)
    || ts.isMethodDeclaration(node)
    || ts.isConstructorDeclaration(node)
    || ts.isGetAccessorDeclaration(node)
    || ts.isSetAccessorDeclaration(node)
    || ts.isClassStaticBlockDeclaration(node)
  const runsInsideScope = (scope: ts.Node, child: ts.Node): boolean => {
    if (ts.isClassStaticBlockDeclaration(scope)) return true
    if ('body' in scope && child === scope.body) return true
    if ('parameters' in scope && Array.isArray(scope.parameters)) {
      return scope.parameters.some(p => p === child)
    }
    return false
  }
  const atModuleScope = (node: ts.Node): boolean => {
    let child = node
    for (let parent = node.parent; parent !== undefined && !ts.isSourceFile(parent); child = parent, parent = parent.parent) {
      if (startsFunctionScope(parent) && runsInsideScope(parent, child)) return false
    }
    return true
  }

  for (const file of input.sources) {
    if (!file.text.includes('await')) continue
    if (file.text.startsWith('#!')) continue
    const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const visit = (node: ts.Node): void => {
      if (ts.isAwaitExpression(node) && atModuleScope(node)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        problems.push(`${file.path}:${line}: forbids module-scope top-level await expression`)
      } else if (ts.isForOfStatement(node) && node.awaitModifier !== undefined && atModuleScope(node)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        problems.push(`${file.path}:${line}: forbids module-scope top-level for-await loop`)
      } else if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.BlockScoped) === AWAIT_USING && atModuleScope(node)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        problems.push(`${file.path}:${line}: forbids module-scope top-level await using declaration`)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return problems
}

const HOST_RAW_FS_MUTATORS = [
  'writeFileSync', 'appendFileSync', 'rmSync', 'renameSync', 'unlinkSync',
  'rmdirSync', 'copyFileSync', 'truncateSync', 'writeFile', 'appendFile', 'copyFile',
] as const
const HOST_RAW_FS_MUTATOR_RE = new RegExp(`\\b(?:${HOST_RAW_FS_MUTATORS.join('|')})\\b`)

/**
 * Gate 2 (host single-capability FS & memory-write gateway guard, Slice 2).
 */
export function hostFsGatewayProblems(input: { hostSources: readonly SourceFileInput[] }): string[] {
  const problems: string[] = []
  for (const file of input.hostSources) {
    const code = stripCodeComments(file.text)
    const norm = file.path.replaceAll('\\', '/')
    if (norm.endsWith('/host/verify-tool.ts') || norm.includes('/host/tools/')) {
      if (/\b(?:readFileSync|lstatSync|writeFileSync|appendFileSync)\b/.test(code)) {
        problems.push(`${file.path}: must route fenced file/symlink checks through host-fs-gateway.ts instead of raw readFileSync/lstatSync/writeFileSync/appendFileSync`)
      }
    }
    const allowedRawWriters = norm.endsWith('/host/host-fs-gateway.ts') || norm.endsWith('/host/observability.ts')
    if (!allowedRawWriters && HOST_RAW_FS_MUTATOR_RE.test(code)) {
      problems.push(
        `${file.path}: forbids raw FS mutators `
        + '(writeFileSync/appendFileSync/rmSync/renameSync/unlinkSync/rmdirSync/copyFileSync/truncateSync/writeFile/appendFile/copyFile) '
        + 'outside host-fs-gateway.ts / observability.ts — route durable writes and deletes through src/core SafeBoundaryFs or host-fs-gateway.ts',
      )
    }
  }
  return problems
}

/**
 * Boundary owner list lives in `./boundary-owners.ts` so `commit-evidence.ts` shares the same
 * single source of truth without importing `typescript`.
 */

/** A `node:fs` / `node:fs/promises` module specifier, without matching `node:fs-extra` & friends. */
function isNodeFsSpecifier(specifier: string): boolean {
  return /^(?:node:)?fs(?:\/promises)?$/.test(specifier)
}

/** Imported binding names from `node:fs`, or `['<namespace>']` for `import * as fs`. */
function nodeFsImportBindings(stmt: ts.ImportDeclaration): string[] {
  if (!ts.isStringLiteral(stmt.moduleSpecifier) || !isNodeFsSpecifier(stmt.moduleSpecifier.text)) return []
  const clause = stmt.importClause
  if (clause === undefined) return []
  // `import type { Stats } from 'node:fs'` carries no runtime FS capability (BUG-1069).
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return []
  const names: string[] = []
  if (clause.name !== undefined) names.push(clause.name.text)
  const bindings = clause.namedBindings
  if (bindings !== undefined) {
    if (ts.isNamespaceImport(bindings)) names.push(`* as ${bindings.name.text}`)
    else {
      for (const element of bindings.elements) {
        if (element.isTypeOnly) continue
        names.push((element.propertyName ?? element.name).text)
      }
    }
  }
  return names
}

function fsRatchetFingerprint(names: readonly string[]): string {
  return createHash('sha256').update(JSON.stringify([...names].sort())).digest('hex')
}

/** One `node:fs` import site outside a boundary owner, with the fingerprint the ratchet keys on. */
export interface RawFsImport {
  /** Repo-relative POSIX path of the importing module. */
  readonly file: string
  /** Imported binding names, in source order. */
  readonly names: readonly string[]
  /** SHA-256 over the sorted names; the baseline key. */
  readonly fingerprint: string
}

function unwrapParens(expr: ts.Expression): ts.Expression {
  let cur = expr
  while (ts.isParenthesizedExpression(cur)) cur = cur.expression
  return cur
}

function stringLiteralValue(node: ts.Node | undefined): string | undefined {
  if (node === undefined) return undefined
  const cur = ts.isExpression(node) ? unwrapParens(node) : node
  if (ts.isStringLiteral(cur) || ts.isNoSubstitutionTemplateLiteral(cur)) return cur.text
  return undefined
}

/**
 * Collect every `node:fs` / `node:fs/promises` reference in `packages/dsh-smart-assistant/src/`
 * that is not in {@link FS_BOUNDARY_OWNERS}: static imports, re-exports, dynamic `import()`,
 * `require()`, `process.getBuiltinModule()` (including bracket & destructured aliases), and
 * `createRequire(...)()` bindings (including aliased imports and hoisted references). Shared by the
 * gate and by the baseline generator so the two can never disagree about what a fingerprint means.
 */
export function collectRawFsImports(sources: readonly SourceFileInput[]): RawFsImport[] {
  const srcPrefix = 'packages/dsh-smart-assistant/src/'
  const found: RawFsImport[] = []
  for (const file of sources) {
    const norm = file.path.replaceAll('\\', '/').replace(/^\.\//, '')
    if (!norm.startsWith(srcPrefix)) continue
    if (FS_BOUNDARY_OWNERS.includes(norm.slice(srcPrefix.length))) continue
    const sf = ts.createSourceFile(norm, file.text, ts.ScriptTarget.Latest, true, scriptKindFor(norm))
    const names: string[] = []
    const createRequireAliases = new Set<string>(['createRequire'])
    const createRequireVars = new Set<string>()
    const builtinLoaderVars = new Set<string>()
    const constInitializers = new Map<string, ts.Expression>()
    const ambiguousInitializers = new Set<string>()

    const isCreateRequireExpr = (expr: ts.Expression): boolean => {
      const cur = unwrapParens(expr)
      if (ts.isIdentifier(cur)) return createRequireAliases.has(cur.text)
      if (ts.isPropertyAccessExpression(cur)) return cur.name.text === 'createRequire'
      if (ts.isElementAccessExpression(cur)) return stringLiteralValue(cur.argumentExpression) === 'createRequire'
      return false
    }

    const isBuiltinModuleExpr = (expr: ts.Expression): boolean => {
      const cur = unwrapParens(expr)
      if (ts.isIdentifier(cur)) return builtinLoaderVars.has(cur.text)
      if (ts.isPropertyAccessExpression(cur)) return cur.name.text === 'getBuiltinModule'
      if (ts.isElementAccessExpression(cur)) return stringLiteralValue(cur.argumentExpression) === 'getBuiltinModule'
      return false
    }

    // Pass 1: gather import aliases and variable bindings (supports hoisted references).
    const collectBindings = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && node.importClause?.namedBindings !== undefined) {
        const nb = node.importClause.namedBindings
        if (ts.isNamedImports(nb)) {
          for (const el of nb.elements) {
            if ((el.propertyName ?? el.name).text === 'createRequire') createRequireAliases.add(el.name.text)
          }
        }
      } else if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
        const init = unwrapParens(node.initializer)
        if (ts.isIdentifier(node.name)) {
          const declarationList = node.parent
          const isConst = ts.isVariableDeclarationList(declarationList) && (declarationList.flags & ts.NodeFlags.Const) !== 0
          if (isConst) {
            if (constInitializers.has(node.name.text)) ambiguousInitializers.add(node.name.text)
            else constInitializers.set(node.name.text, node.initializer)
          }
          if (ts.isCallExpression(init) && isCreateRequireExpr(init.expression)) {
            createRequireVars.add(node.name.text)
          } else if (isBuiltinModuleExpr(init)) {
            builtinLoaderVars.add(node.name.text)
          } else if (isCreateRequireExpr(init)) {
            createRequireAliases.add(node.name.text)
          }
        } else if (ts.isObjectBindingPattern(node.name)) {
          for (const el of node.name.elements) {
            const prop = el.propertyName !== undefined ? el.propertyName.getText(sf).replaceAll(/['"]/gu, '') : el.name.getText(sf)
            if (prop === 'getBuiltinModule' && ts.isIdentifier(el.name)) builtinLoaderVars.add(el.name.text)
            if (prop === 'createRequire' && ts.isIdentifier(el.name)) createRequireAliases.add(el.name.text)
          }
        }
      }
      ts.forEachChild(node, collectBindings)
    }
    collectBindings(sf)

    // Static string evaluator: literal / no-substitution template / template with static spans /
    // `+` concatenation / a const-bound identifier (BUG-1068). Non-literal dynamic specifiers
    // still cannot be evaluated; the import must then be obvious to the caller.
    const staticStringValue = (expr: ts.Expression | undefined, seen: Set<string> = new Set()): string | undefined => {
      if (expr === undefined) return undefined
      const cur = unwrapParens(expr)
      if (ts.isStringLiteral(cur) || ts.isNoSubstitutionTemplateLiteral(cur)) return cur.text
      if (ts.isTemplateExpression(cur)) {
        let out = cur.head.text
        for (const span of cur.templateSpans) {
          const value = staticStringValue(span.expression, seen)
          if (value === undefined) return undefined
          out += value + span.literal.text
        }
        return out
      }
      if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = staticStringValue(cur.left, seen)
        const right = staticStringValue(cur.right, seen)
        return left !== undefined && right !== undefined ? left + right : undefined
      }
      if (ts.isIdentifier(cur)) {
        if (seen.has(cur.text) || ambiguousInitializers.has(cur.text)) return undefined
        const initializer = constInitializers.get(cur.text)
        if (initializer === undefined) return undefined
        seen.add(cur.text)
        const value = staticStringValue(initializer, seen)
        seen.delete(cur.text)
        return value
      }
      if (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isNonNullExpression(cur) || ts.isTypeAssertionExpression(cur)) {
        return staticStringValue(cur.expression, seen)
      }
      return undefined
    }

    // Pass 2: collect every static and dynamic `node:fs` module reference.
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        names.push(...nodeFsImportBindings(node))
      } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
        if (!node.isTypeOnly) {
          const spec = staticStringValue(node.moduleReference.expression)
          if (spec !== undefined && isNodeFsSpecifier(spec)) names.push(`import=require(${spec})`)
        }
      } else if (ts.isExportDeclaration(node)) {
        const spec = stringLiteralValue(node.moduleSpecifier)
        const named = node.exportClause !== undefined && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : undefined
        const onlyTypeExports = named !== undefined && named.length > 0 && named.every(element => element.isTypeOnly)
        if (spec !== undefined && isNodeFsSpecifier(spec) && !node.isTypeOnly && !onlyTypeExports) names.push(`export:${spec}`)
      } else if (ts.isCallExpression(node)) {
        const spec = staticStringValue(node.arguments[0])
        const callee = unwrapParens(node.expression)
        const isDynamicImport = callee.kind === ts.SyntaxKind.ImportKeyword
        const isRequireCall = ts.isIdentifier(callee) && (callee.text === 'require' || createRequireVars.has(callee.text))
        const isModuleRequire = ts.isPropertyAccessExpression(callee)
          && ts.isIdentifier(callee.expression)
          && callee.expression.text === 'module'
          && callee.name.text === 'require'
        const isBuiltin = isBuiltinModuleExpr(callee)
        const isCreateRequireCall = ts.isCallExpression(callee) && isCreateRequireExpr(callee.expression)
        if (spec !== undefined && isNodeFsSpecifier(spec)) {
          if (isDynamicImport) names.push(`import(${spec})`)
          else if (isRequireCall) names.push(`${callee.text}(${spec})`)
          else if (isModuleRequire) names.push(`module.require(${spec})`)
          else if (isBuiltin) names.push(`getBuiltinModule(${spec})`)
          else if (isCreateRequireCall) names.push(`createRequire(${spec})`)
        } else if (spec === undefined && (isDynamicImport || isRequireCall || isModuleRequire || isBuiltin || isCreateRequireCall)) {
          // A non-static module specifier cannot be proven not to be node:fs; fail closed
          // (BUG-1068 / review F4). Use a static literal or a const-bound string instead.
          names.push('unresolved-dynamic-module-specifier')
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    if (names.length === 0) continue
    found.push({ file: norm, names, fingerprint: fsRatchetFingerprint(names) })
  }
  return found
}

/**
 * Gate 2 (single-capability FS boundary, mistake class M3).
 *
 * Every `node:fs` import in `packages/dsh-smart-assistant/src/` outside {@link FS_BOUNDARY_OWNERS}
 * is a place where symlink refusal, ancestor containment and the five-state `ReadResult` can be
 * bypassed. The guard is a **ratchet**: the historical offenders live in
 * `checks/gates/raw-fs-imports.baseline.json` as `file → { fingerprint: count }`, new offenders
 * fail immediately, and a retired entry that no longer matches must be pruned.
 *
 * `nonEmptyCorpusProblems` on the caller side keeps an empty scan from passing as a clean one.
 */
/** On-disk shape of fingerprint ratchet baselines: optional `_meta` TTL + `file → { fingerprint: count }`. */
export type RatchetEntryApprovalTable = Readonly<
  Record<string, Readonly<Record<string, RatchetEntryApproval | undefined>>>
>
export type FingerprintRatchetBaseline = Readonly<
  Record<
    string,
    Readonly<Record<string, number>> | RatchetBaselineMeta | RatchetEntryApprovalTable | undefined
  >
>

export function rawFsImportRatchetProblems(input: {
  sources: readonly SourceFileInput[]
  baseline: FingerprintRatchetBaseline
  requireMeta?: boolean
  requireEntryMeta?: boolean
  today?: string
}): string[] {
  const problems: string[] = []
  const remaining = parseFingerprintBaseline('raw-fs-imports.baseline.json', input, problems)
  if (remaining === undefined) return problems

  for (const hit of collectRawFsImports(input.sources)) {
    const counts = remaining[hit.file]
    const allowance = counts?.[hit.fingerprint] ?? 0
    if (counts !== undefined && allowance > 0) {
      counts[hit.fingerprint] = allowance - 1
    } else {
      problems.push(
        `${hit.file}: imports ${hit.names.join(', ')} from node:fs outside a boundary owner — `
        + 'route it through SafeBoundaryFs / host-fs-gateway.ts, or add a boundary owner if this module genuinely owns a fence',
      )
    }
  }

  for (const [file, counts] of Object.entries(remaining)) {
    for (const [fingerprint, left] of Object.entries(counts)) {
      if (left > 0) {
        problems.push(`${file} (${fingerprint}): retired raw node:fs import still in checks/gates/raw-fs-imports.baseline.json (count ${left}) — prune stale entry`)
      }
    }
  }
  return problems
}

const NODE_LOADER_FIELDS = new Set(['name', 'inject', 'Config', 'reusable', 'apply'])
const CLIENT_FACTORY_FIELDS = new Set(['name', 'inject', 'Config', 'reusable', 'apply'])

/**
 * One site where a five-state {@link ReadResult} failure branch is collapsed to "empty"
 * (mistake class M4). The failure branch is the interesting half: `absent`, `corrupt`,
 * `unreadable` and `escaped` all become indistinguishable from "there is nothing here", which is
 * how a corrupted ledger gets overwritten with an empty one.
 */
export interface FailOpenCollapse {
  /** Repo-relative POSIX path. */
  readonly file: string
  /** 1-based line of the conditional expression. */
  readonly line: number
  /** The empty value the failure branch yields, as written. */
  readonly empty: string
  /** SHA-256 over the expression's token sequence; survives line moves, changes when the code does. */
  readonly fingerprint: string
  /** A valid, unexpired `fail-open-ok` exemption covering this site, if one is present. */
  readonly exemption: FailOpenExemption | undefined
  /** Why the exemption is rejected, when one is present but malformed or expired. */
  readonly exemptionProblem: string | undefined
  /** True when the enclosing function performs a durable write (`save*`/`writeText`/`writeBytes`/etc.). */
  readonly inDurableWriteFunction?: boolean
}

/** A parsed `// fail-open-ok: <reason> | owner: <who> | approver: <who> | expires: <YYYY-MM-DD>` directive. */
export interface FailOpenExemption {
  readonly reason: string
  readonly owner: string
  readonly approver: string
  readonly expires: string
}

const DURABLE_WRITE_CALL_RE = new RegExp(
  '^(?:writeText|writeTextSync|writeBytes|writeBytesSync|writeFile|writeFileSync|'
  + 'writeBoundedTextOrThrow|atomicWriteFileSync|writeJson\\w*|writeYaml\\w*|persist[A-Z]\\w*|'
  + 'unlink(?:Sync)?|rename(?:Sync)?|appendFile|appendFileSync|'
  + 'save[A-Z]\\w*|commit[A-Z]\\w*|replace(?!All\\b)[A-Z]\\w*|append(?!Child\\b)[A-Z]\\w*)$',
  'u',
)

function enclosingFunctionHasDurableWrite(node: ts.Node): boolean {
  let scope: ts.Node | undefined = node.parent
  let nearestFn: ts.Node | undefined
  while (scope !== undefined && !ts.isSourceFile(scope)) {
    if (ts.isFunctionLike(scope)) {
      nearestFn = scope
      if (!ts.isArrowFunction(scope) && !ts.isFunctionExpression(scope)) break
    }
    scope = scope.parent
  }
  const root = nearestFn
  if (root === undefined) return false
  let found = false
  const visit = (cur: ts.Node): void => {
    if (found) return
    if (ts.isCallExpression(cur)) {
      const callee = unwrapParens(cur.expression)
      const name = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : ts.isElementAccessExpression(callee)
            ? stringLiteralValue(callee.argumentExpression)
            : undefined
      if (name !== undefined && DURABLE_WRITE_CALL_RE.test(name)) {
        found = true
        return
      }
    }
    ts.forEachChild(cur, visit)
  }
  visit(root)
  return found
}

/** Literal spellings that mean "nothing here" in a failure branch, including local `const` aliases. */
function emptyBranchText(expr: ts.Expression, emptyAliases?: ReadonlyMap<string, string>): string | undefined {
  let unwrapped = unwrapParens(expr)
  // `[] as string[]`, `[] satisfies T`, `[]!` and `<T>[]` are the same empty value as `[]`
  // (BUG-1066). Strip the assertion wrappers before reading the literal.
  for (;;) {
    if (
      ts.isAsExpression(unwrapped)
      || ts.isSatisfiesExpression(unwrapped)
      || ts.isNonNullExpression(unwrapped)
      || ts.isTypeAssertionExpression(unwrapped)
    ) {
      unwrapped = unwrapParens(unwrapped.expression)
      continue
    }
    break
  }
  if (ts.isIdentifier(unwrapped) && emptyAliases !== undefined) {
    const aliased = emptyAliases.get(unwrapped.text)
    if (aliased !== undefined) return aliased
  }
  if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
    return unwrapped.text === '' ? "''" : undefined
  }
  const text = unwrapped.getText()
  if (text === '[]' || text === '{}' || text === 'undefined' || text === 'null') return text
  if (/^new (?:Map|Set)\(\)$/.test(text)) return text
  return undefined
}

/** Build a per-node lookup for single-assignment `const` bindings initialized to empty literals. */
function buildEmptyConstScopeMap(sf: ts.SourceFile): Map<ts.Node, ReadonlyMap<string, string>> {
  const scopeByNode = new Map<ts.Node, ReadonlyMap<string, string>>()
  const register = (node: ts.Node, inherited: ReadonlyMap<string, string>): void => {
    let current = inherited
    const extend = (name: string, value: string | undefined): void => {
      const next = new Map(current)
      if (value === undefined) next.delete(name)
      else next.set(name, value)
      current = next
    }
    if (ts.isFunctionLike(node)) {
      for (const param of node.parameters) {
        for (const id of bindingNames(param.name)) extend(id, undefined)
      }
    }
    if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isCaseClause(node)) {
      for (const stmt of node.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name !== undefined) extend(stmt.name.text, undefined)
        else if (ts.isClassDeclaration(stmt) && stmt.name !== undefined) extend(stmt.name.text, undefined)
        else if (ts.isImportDeclaration(stmt) && stmt.importClause !== undefined) {
          if (stmt.importClause.name !== undefined) extend(stmt.importClause.name.text, undefined)
          const bindings = stmt.importClause.namedBindings
          if (bindings !== undefined) {
            if (ts.isNamespaceImport(bindings)) extend(bindings.name.text, undefined)
            else {
              for (const el of bindings.elements) extend(el.name.text, undefined)
            }
          }
        }
        if (!ts.isVariableStatement(stmt)) continue
        const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            const empty = isConst && decl.initializer !== undefined ? emptyBranchText(decl.initializer, current) : undefined
            extend(decl.name.text, empty)
          } else {
            for (const id of bindingNames(decl.name)) extend(id, undefined)
          }
        }
      }
    }
    scopeByNode.set(node, current)
    ts.forEachChild(node, (child) => { register(child, current) })
  }
  register(sf, new Map())
  return scopeByNode
}

function isKindPropertyAccess(expr: ts.Expression): boolean {
  const cur = unwrapParens(expr)
  return ts.isPropertyAccessExpression(cur) && cur.name.text === 'kind'
}

function isKindReadResultExpression(expr: ts.Expression, kindAliases: ReadonlySet<string>): boolean {
  const cur = unwrapParens(expr)
  return isKindPropertyAccess(cur) || (ts.isIdentifier(cur) && kindAliases.has(cur.text))
}

/**
 * Resolve local aliases and object destructuring of a ReadResult `.kind` value. A gate that only
 * understands `r.kind` lets a short-sighted refactor hide the same decision behind `const kind = r.kind`.
 */
function collectKindAliases(sf: ts.SourceFile): Set<string> {
  const aliases = new Set<string>()
  const addBinding = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) aliases.add(name.text)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) {
      if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const property = element.propertyName
          const propertyIsKind = property === undefined
            ? ts.isIdentifier(element.name) && element.name.text === 'kind'
            : ts.isIdentifier(property) && property.text === 'kind'
          if (propertyIsKind) addBinding(element.name)
        }
      } else if (node.initializer !== undefined && isKindPropertyAccess(node.initializer)) {
        addBinding(node.name)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return aliases
}

/** Matches `x.kind === '<val>'` or `x.kind !== '<val>'` (single, double, or template literal). */
function kindComparison(
  expr: ts.Expression,
  kindAliases: ReadonlySet<string>,
): { readonly op: '===' | '!=='; readonly value: string } | undefined {
  const cur = unwrapParens(expr)
  if (!ts.isBinaryExpression(cur)) return undefined
  const op = cur.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
    || cur.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
    ? '==='
    : cur.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
      || cur.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
      ? '!=='
      : undefined
  if (op === undefined) return undefined
  if (isKindReadResultExpression(cur.left, kindAliases)) {
    const val = stringLiteralValue(cur.right)
    if (val !== undefined) return { op, value: val }
  }
  if (isKindReadResultExpression(cur.right, kindAliases)) {
    const val = stringLiteralValue(cur.left)
    if (val !== undefined) return { op, value: val }
  }
  return undefined
}

/** AST check: whether `condition` guards on a `ReadResult` `.kind === 'ok'` / `!== 'ok'` collapse. */
function testsReadResultOk(
  condition: ts.Expression,
  kindAliases: ReadonlySet<string> = new Set(),
): 'ok' | 'not-ok' | undefined {
  const cur = unwrapParens(condition)
  if (ts.isPrefixUnaryExpression(cur) && cur.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = testsReadResultOk(cur.operand, kindAliases)
    return inner === 'ok' ? 'not-ok' : inner === 'not-ok' ? 'ok' : undefined
  }
  const direct = kindComparison(cur, kindAliases)
  if (direct !== undefined && direct.value === 'ok') {
    return direct.op === '===' ? 'ok' : 'not-ok'
  }
  if (ts.isBinaryExpression(cur)) {
    const token = cur.operatorToken.kind
    if (token === ts.SyntaxKind.AmpersandAmpersandToken) {
      // `r.kind !== 'ok' && r.kind !== 'absent'` is still a `not-ok` guard: the branch that
      // follows it may `throw`/`quarantine` (safe) or `return undefined` (a real collapse). We
      // no longer blanket-exempt the compound condition (BUG-1067); the IfStatement walker
      // inspects the branch and only flags empty returns.
      const left = testsReadResultOk(cur.left, kindAliases)
      const right = testsReadResultOk(cur.right, kindAliases)
      if (left === 'not-ok' || right === 'not-ok') return 'not-ok'
      if (left === 'ok' || right === 'ok') return 'ok'
    } else if (token === ts.SyntaxKind.BarBarToken) {
      const left = testsReadResultOk(cur.left, kindAliases)
      const right = testsReadResultOk(cur.right, kindAliases)
      if (left === 'not-ok' || right === 'not-ok') return 'not-ok'
    }
  }
  return undefined
}

/** True when a statement always leaves the current function (so the following statements are a failure path). */
function statementAlwaysExits(stmt: ts.Statement): boolean {
  if (ts.isReturnStatement(stmt) || ts.isThrowStatement(stmt)) return true
  if (ts.isBlock(stmt)) {
    const last = stmt.statements[stmt.statements.length - 1]
    return last !== undefined && statementAlwaysExits(last)
  }
  if (ts.isIfStatement(stmt) && stmt.elseStatement !== undefined) {
    return statementAlwaysExits(stmt.thenStatement) && statementAlwaysExits(stmt.elseStatement)
  }
  return false
}

function isEnclosingVoidFunction(node: ts.Node): boolean {
  let cur: ts.Node | undefined = node.parent
  while (cur !== undefined) {
    if (ts.isFunctionLike(cur)) {
      const rt = cur.type
      if (rt === undefined) return false
      if (rt.kind === ts.SyntaxKind.VoidKeyword) return true
      if (
        ts.isTypeReferenceNode(rt)
        && ts.isIdentifier(rt.typeName)
        && rt.typeName.text === 'Promise'
        && rt.typeArguments?.length === 1
        && rt.typeArguments[0]?.kind === ts.SyntaxKind.VoidKeyword
      ) {
        return true
      }
      return false
    }
    cur = cur.parent
  }
  return false
}

/** Collect every empty-value `return` reachable inside a failure branch (including nested blocks/ifs). */
function returnedEmptiesInStatement(
  stmt: ts.Statement,
  kindAliases: ReadonlySet<string> = new Set(),
  emptyScopes?: ReadonlyMap<ts.Node, ReadonlyMap<string, string>>,
): readonly { readonly empty: string; readonly returnNode: ts.ReturnStatement }[] {
  const hits: Array<{ readonly empty: string; readonly returnNode: ts.ReturnStatement }> = []
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return
    if (ts.isReturnStatement(node)) {
      if (node.expression === undefined) {
        if (!isEnclosingVoidFunction(node)) hits.push({ empty: 'undefined', returnNode: node })
      } else {
        const aliases = emptyScopes?.get(node.expression) ?? emptyScopes?.get(node)
        const empty = emptyBranchText(node.expression, aliases)
        if (empty !== undefined) {
          hits.push({ empty, returnNode: node })
        } else {
          const conditionalEmpty = emptyConditionalFailure(node.expression, kindAliases, aliases)
          if (conditionalEmpty !== undefined) hits.push({ empty: conditionalEmpty, returnNode: node })
        }
      }
      return
    }
    ts.forEachChild(node, walk)
  }
  walk(stmt)
  return hits
}

function emptyConditionalFailure(
  expr: ts.Expression,
  kindAliases: ReadonlySet<string>,
  emptyAliases?: ReadonlyMap<string, string>,
): string | undefined {
  const cur = unwrapParens(expr)
  if (!ts.isConditionalExpression(cur)) return undefined
  const comparison = kindComparison(cur.condition, kindAliases)
  if (comparison === undefined) return undefined
  const failureBranch = comparison.value === 'ok'
    ? (comparison.op === '===' ? cur.whenFalse : cur.whenTrue)
    : (comparison.op === '===' ? cur.whenTrue : cur.whenFalse)
  return emptyBranchText(failureBranch, emptyAliases)
}

function readFailOpenExemption(
  lines: readonly string[],
  candidateLines: readonly number[],
  today: string,
): { readonly exemption?: FailOpenExemption; readonly exemptionProblem?: string } {
  for (const lineNo of candidateLines) {
    const candidate = lines[lineNo - 1]
    if (candidate === undefined || !candidate.includes('fail-open-ok')) continue
    const parsed = parseFailOpenExemption(candidate.slice(candidate.indexOf('fail-open-ok')))
    if (parsed.exemption !== undefined) {
      if (!isValidIsoCalendarDate(today)) {
        return { exemptionProblem: `invalid comparison date "${today}" — expected YYYY-MM-DD` }
      }
      if (parsed.exemption.expires < today) {
        return { exemptionProblem: `\`fail-open-ok\` expired on ${parsed.exemption.expires} — renew it or collapse no longer` }
      }
      if (daysBetweenIsoDates(today, parsed.exemption.expires) > MAX_EXEMPTION_TTL_DAYS) {
        return {
          exemptionProblem:
            `\`fail-open-ok\` expires on ${parsed.exemption.expires}, exceeding maximum TTL of ${MAX_EXEMPTION_TTL_DAYS} days from ${today}`,
        }
      }
      return { exemption: parsed.exemption }
    }
    return parsed.problem !== undefined ? { exemptionProblem: parsed.problem } : {}
  }
  return {}
}

const FAIL_OPEN_DIRECTIVE = new RegExp(
  String.raw`\bfail-open-ok:\s*(.+?)\s*\|\s*owner:\s*(\S+)\s*\|\s*approver:\s*(\S+)`
  + String.raw`\s*\|\s*expires:\s*(\d{4}-\d{2}-\d{2})\s*$`,
)

/** Parse one exemption directive body, or explain what is missing. */
export function parseFailOpenExemption(body: string): { readonly exemption?: FailOpenExemption; readonly problem?: string } {
  const match = FAIL_OPEN_DIRECTIVE.exec(body.trim())
  if (match === null) {
    return {
      problem:
        'a `fail-open-ok` directive must read '
        + '`fail-open-ok: <reason> | owner: <who> | approver: <who> | expires: <YYYY-MM-DD>`',
    }
  }
  const [, reason, owner, approver, expires] = match
  if (reason === undefined || isPlaceholderMetaValue(reason)) return { problem: '`fail-open-ok` is missing a real reason' }
  if (owner === undefined || isPlaceholderMetaValue(owner)) return { problem: '`fail-open-ok` owner must be a non-empty real value (not blank or placeholder)' }
  if (approver === undefined || isPlaceholderMetaValue(approver)) return { problem: '`fail-open-ok` approver must be a non-empty real value (not blank or placeholder)' }
  if (owner.trim().replace(/^@+/u, '').toLowerCase() === approver.trim().replace(/^@+/u, '').toLowerCase()) {
    return { problem: '`fail-open-ok` approver must differ from owner (no self-approval)' }
  }
  if (expires === undefined || !isValidIsoCalendarDate(expires)) {
    return { problem: '`fail-open-ok` needs a valid calendar `expires: YYYY-MM-DD` date' }
  }
  return { exemption: { reason: reason.trim(), owner: owner.trim(), approver: approver.trim(), expires } }
}

/** Return the receiver expression text (`r` from `r.kind === 'ok'`) when determinable. */
function readResultSubjectText(
  condition: ts.Expression,
  kindAliasToSubject: ReadonlyMap<string, string>,
): string | undefined {
  const cur = unwrapParens(condition)
  if (ts.isPrefixUnaryExpression(cur) && cur.operator === ts.SyntaxKind.ExclamationToken) {
    return readResultSubjectText(cur.operand, kindAliasToSubject)
  }
  if (!ts.isBinaryExpression(cur)) return undefined
  const checkSide = (side: ts.Expression): string | undefined => {
    const inner = unwrapParens(side)
    if (ts.isPropertyAccessExpression(inner) && inner.name.text === 'kind') return inner.expression.getText()
    if (ts.isIdentifier(inner)) return kindAliasToSubject.get(inner.text)
    return undefined
  }
  if (
    cur.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
    || cur.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
    || cur.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
    || cur.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
  ) {
    return checkSide(cur.left) ?? checkSide(cur.right)
  }
  return readResultSubjectText(cur.left, kindAliasToSubject) ?? readResultSubjectText(cur.right, kindAliasToSubject)
}

function collectKindAliasSubjects(sf: ts.SourceFile): Map<string, string> {
  const map = new Map<string, string>()
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
      const init = unwrapParens(node.initializer)
      if (ts.isObjectBindingPattern(node.name)) {
        for (const element of node.name.elements) {
          const prop = element.propertyName
          const isKind = prop === undefined
            ? ts.isIdentifier(element.name) && element.name.text === 'kind'
            : ts.isIdentifier(prop) && prop.text === 'kind'
          if (isKind && ts.isIdentifier(element.name)) map.set(element.name.text, init.getText())
        }
      } else if (ts.isIdentifier(node.name) && isKindPropertyAccess(init) && ts.isPropertyAccessExpression(init)) {
        map.set(node.name.text, init.expression.getText())
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return map
}

function collectAssignedIdentifiers(stmt: ts.Statement): Set<string> {
  const assigned = new Set<string>()
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return
    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(node.left)
    ) {
      assigned.add(node.left.text)
    }
    ts.forEachChild(node, walk)
  }
  walk(stmt)
  return assigned
}

/**
 * Collect every read-result collapse in `packages/dsh-smart-assistant/src/`, together with the
 * `fail-open-ok` exemption that covers it (same line or the line above). Shared by the gate and by
 * the baseline generator so the two cannot disagree about what a fingerprint means.
 */
export function collectFailOpenCollapses(
  sources: readonly SourceFileInput[],
  today: string,
): FailOpenCollapse[] {
  const srcPrefix = 'packages/dsh-smart-assistant/src/'
  const found: FailOpenCollapse[] = []
  for (const file of sources) {
    const norm = file.path.replaceAll('\\', '/').replace(/^\.\//, '')
    if (!norm.startsWith(srcPrefix)) continue
    const lines = file.text.split('\n')
    const sf = ts.createSourceFile(norm, file.text, ts.ScriptTarget.Latest, true, scriptKindFor(norm))
    const kindAliases = collectKindAliases(sf)
    const kindAliasToSubject = collectKindAliasSubjects(sf)
    const emptyScopes = buildEmptyConstScopeMap(sf)
    const recordedReturnStarts = new Set<number>()
    const recordedLetIfPairs = new Set<string>()
    const recordCollapse = (
      ret: { readonly empty: string; readonly returnNode: ts.ReturnStatement },
      ifLine: number,
    ): void => {
      const returnStart = ret.returnNode.getStart(sf)
      if (recordedReturnStarts.has(returnStart)) return
      recordedReturnStarts.add(returnStart)
      const retLine = sf.getLineAndCharacterOfPosition(returnStart).line + 1
      const { exemption, exemptionProblem } = readFailOpenExemption(lines, [retLine, retLine - 1, ifLine, ifLine - 1], today)
      found.push({
        file: norm,
        line: retLine,
        empty: ret.empty,
        fingerprint: unknownCastFingerprint(ret.returnNode, sf),
        exemption,
        exemptionProblem,
        inDurableWriteFunction: enclosingFunctionHasDurableWrite(ret.returnNode),
      })
    }
    const visit = (node: ts.Node): void => {
      if (ts.isConditionalExpression(node)) {
        const sense = testsReadResultOk(node.condition, kindAliases)
        if (sense !== undefined) {
          const failureBranch = sense === 'ok' ? node.whenFalse : node.whenTrue
          const empty = emptyBranchText(failureBranch, emptyScopes.get(failureBranch) ?? emptyScopes.get(node))
          if (empty !== undefined) {
            const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
            const { exemption, exemptionProblem } = readFailOpenExemption(lines, [line, line - 1], today)
            found.push({
              file: norm,
              line,
              empty,
              fingerprint: unknownCastFingerprint(node, sf),
              exemption,
              exemptionProblem,
              inDurableWriteFunction: enclosingFunctionHasDurableWrite(node),
            })
          }
        }
      } else if (ts.isIfStatement(node)) {
        const sense = testsReadResultOk(node.expression, kindAliases)
        const branch = sense === 'not-ok'
          ? node.thenStatement
          : sense === 'ok'
            ? node.elseStatement
            : undefined
        if (branch !== undefined) {
          const ifLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
          for (const ret of returnedEmptiesInStatement(branch, kindAliases, emptyScopes)) recordCollapse(ret, ifLine)
        } else if (
          sense === 'ok'
          && node.elseStatement === undefined
          && statementAlwaysExits(node.thenStatement)
          && ts.isBlock(node.parent)
        ) {
          // `if (r.kind === 'ok') return r.value; return []` — the failure path is the code after
          // the early return in the same block (BUG-1016). Only look past it when the then-branch
          // is guaranteed to leave the function, so ordinary ifs are not treated as collapses.
          const ifLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
          const siblings = node.parent.statements
          const index = siblings.indexOf(node)
          for (let i = index + 1; i < siblings.length; i += 1) {
            const sibling = siblings[i]
            if (sibling === undefined) continue
            for (const ret of returnedEmptiesInStatement(sibling, kindAliases, emptyScopes)) recordCollapse(ret, ifLine)
          }
        }
      } else if (ts.isSwitchStatement(node) && isKindReadResultExpression(node.expression, kindAliases)) {
        const hasOkCase = node.caseBlock.clauses.some(
          clause => ts.isCaseClause(clause) && stringLiteralValue(clause.expression) === 'ok',
        )
        if (hasOkCase) {
          for (const clause of node.caseBlock.clauses) {
            const caseVal = ts.isCaseClause(clause) ? stringLiteralValue(clause.expression) : undefined
            if (caseVal === 'ok' || caseVal === 'absent') continue
            const clauseLine = sf.getLineAndCharacterOfPosition(clause.getStart(sf)).line + 1
            for (const stmt of clause.statements) {
              for (const ret of returnedEmptiesInStatement(stmt, kindAliases, emptyScopes)) recordCollapse(ret, clauseLine)
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)

    // Detect `let x = <empty>` (or uninitialized `let x`) conditionally overwritten inside
    // `if (r.kind === 'ok') { ... x = ... }` with no `else` and no prior non-ok guard on `r`.
    interface LetDefaultEntry {
      readonly empty: string
      readonly declLine: number
      readonly declStart: number
      readonly node: ts.VariableDeclaration
    }
    const isAbsentExcludeFor = (expr: ts.Expression, expectedSubject: string | undefined): boolean => {
      const direct = kindComparison(expr, kindAliases)
      return direct !== undefined
        && direct.op === '!=='
        && direct.value === 'absent'
        && (expectedSubject === undefined || readResultSubjectText(expr, kindAliasToSubject) === expectedSubject)
    }
    const isUnconditionalNotOkGuard = (expr: ts.Expression, expectedSubject: string | undefined): boolean => {
      const cur = unwrapParens(expr)
      if (ts.isPrefixUnaryExpression(cur) && cur.operator === ts.SyntaxKind.ExclamationToken) {
        const direct = kindComparison(cur.operand, kindAliases)
        return direct !== undefined && direct.value === 'ok' && direct.op === '==='
      }
      const direct = kindComparison(cur, kindAliases)
      if (direct !== undefined) return direct.value === 'ok' && direct.op === '!=='
      if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        const leftOk = isUnconditionalNotOkGuard(cur.left, expectedSubject)
        const rightOk = isUnconditionalNotOkGuard(cur.right, expectedSubject)
        return (leftOk && (rightOk || isAbsentExcludeFor(cur.right, expectedSubject)))
          || (rightOk && isAbsentExcludeFor(cur.left, expectedSubject))
      }
      if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
        return isUnconditionalNotOkGuard(cur.left, expectedSubject) || isUnconditionalNotOkGuard(cur.right, expectedSubject)
      }
      return false
    }
    const toStmts = (s: ts.Statement): readonly ts.Statement[] => (ts.isBlock(s) ? s.statements : [s])
    const scanClosureFunctions = (
      root: ts.Node,
      lets: ReadonlyMap<string, LetDefaultEntry>,
      guarded: ReadonlySet<string>,
    ): void => {
      const walk = (node: ts.Node): void => {
        if (ts.isFunctionLike(node) && 'body' in node && node.body !== undefined && ts.isBlock(node.body)) {
          const innerLets = new Map(lets)
          const innerGuarded = new Set(guarded)
          for (const param of node.parameters) {
            for (const id of bindingNames(param.name)) {
              innerLets.delete(id)
              innerGuarded.delete(id)
            }
          }
          scanStatements(node.body.statements, innerLets, innerGuarded)
          return
        }
        ts.forEachChild(node, walk)
      }
      walk(root)
    }
    const scanStatements = (
      statements: readonly ts.Statement[],
      inheritedLets: ReadonlyMap<string, LetDefaultEntry>,
      inheritedGuarded: ReadonlySet<string>,
    ): void => {
      const lets = new Map(inheritedLets)
      const guarded = new Set(inheritedGuarded)
      for (const stmt of statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.body !== undefined) {
          scanClosureFunctions(stmt, lets, guarded)
          continue
        }
        if (ts.isVariableStatement(stmt) && (stmt.declarationList.flags & ts.NodeFlags.Let) !== 0) {
          for (const decl of stmt.declarationList.declarations) {
            if (decl.initializer !== undefined) scanClosureFunctions(decl.initializer, lets, guarded)
            if (!ts.isIdentifier(decl.name)) continue
            const aliases = emptyScopes.get(decl.initializer ?? decl) ?? emptyScopes.get(stmt)
            const empty = decl.initializer === undefined ? 'undefined' : emptyBranchText(decl.initializer, aliases)
            if (empty !== undefined) {
              const declStart = decl.getStart(sf)
              lets.set(decl.name.text, {
                empty,
                declLine: sf.getLineAndCharacterOfPosition(declStart).line + 1,
                declStart,
                node: decl,
              })
            } else {
              lets.delete(decl.name.text)
            }
          }
          continue
        }
        if (ts.isIfStatement(stmt)) {
          const sense = testsReadResultOk(stmt.expression, kindAliases)
          const subject = readResultSubjectText(stmt.expression, kindAliasToSubject)
          if (
            sense === 'not-ok'
            && subject !== undefined
            && isUnconditionalNotOkGuard(stmt.expression, subject)
            && statementAlwaysExits(stmt.thenStatement)
          ) {
            guarded.add(subject)
          } else if (
            sense === 'ok'
            && stmt.elseStatement !== undefined
            && subject !== undefined
            && statementAlwaysExits(stmt.elseStatement)
          ) {
            guarded.add(subject)
          } else if (sense === 'ok' && stmt.elseStatement === undefined) {
            if (subject === undefined || !guarded.has(subject)) {
              const assigned = collectAssignedIdentifiers(stmt.thenStatement)
              const ifLine = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
              for (const name of assigned) {
                const entry = lets.get(name)
                if (entry === undefined) continue
                const key = `${entry.declStart}:${stmt.getStart(sf)}`
                if (recordedLetIfPairs.has(key)) continue
                recordedLetIfPairs.add(key)
                const { exemption, exemptionProblem } = readFailOpenExemption(lines, [ifLine, ifLine - 1], today)
                found.push({
                  file: norm,
                  line: ifLine,
                  empty: entry.empty,
                  fingerprint: unknownCastFingerprint(stmt, sf),
                  exemption,
                  exemptionProblem,
                  inDurableWriteFunction: enclosingFunctionHasDurableWrite(stmt),
                })
              }
            }
          }
          scanStatements(toStmts(stmt.thenStatement), lets, guarded)
          if (stmt.elseStatement !== undefined) {
            scanStatements(toStmts(stmt.elseStatement), lets, guarded)
          }
          continue
        }
        if (ts.isBlock(stmt)) {
          scanStatements(stmt.statements, lets, guarded)
        } else if (ts.isSwitchStatement(stmt)) {
          for (const clause of stmt.caseBlock.clauses) scanStatements(clause.statements, lets, guarded)
        } else if (ts.isLabeledStatement(stmt)) {
          scanStatements(toStmts(stmt.statement), lets, guarded)
        } else if (
          ts.isForStatement(stmt)
          || ts.isForOfStatement(stmt)
          || ts.isForInStatement(stmt)
          || ts.isWhileStatement(stmt)
          || ts.isDoStatement(stmt)
        ) {
          scanStatements(toStmts(stmt.statement), lets, guarded)
        } else if (ts.isTryStatement(stmt)) {
          scanStatements(stmt.tryBlock.statements, lets, guarded)
          if (stmt.catchClause !== undefined) scanStatements(stmt.catchClause.block.statements, lets, guarded)
          if (stmt.finallyBlock !== undefined) scanStatements(stmt.finallyBlock.statements, lets, guarded)
        } else {
          // Catch inline closures such as `withLock(() => { if (r.kind === 'ok') rows = r.value })`.
          scanClosureFunctions(stmt, lets, guarded)
        }
      }
    }
    scanStatements(sf.statements, new Map(), new Set())
  }
  return found
}

/**
 * Gate 2 (no silent fail-open on a five-state read result, mistake class M4).
 *
 * Collapsing `corrupt` / `unreadable` / `escaped` / `absent` to "empty" is how a corrupted ledger
 * gets overwritten with an empty one — 69 cards across seven rounds, every round. The rule is
 * "justify it, do not merely allow it": a new collapse must carry a
 * `// fail-open-ok: <reason> | owner: <who> | approver: <who> | expires: <YYYY-MM-DD>` directive on its own line or
 * the line above, and an expired directive fails until it is renewed or the collapse is removed.
 *
 * The historical sites live in `checks/gates/fail-open-collapses.baseline.json` as
 * `file → { fingerprint: count }`, so the count can only fall and a retired entry must be pruned.
 */
export function failOpenCollapseRatchetProblems(input: {
  sources: readonly SourceFileInput[]
  baseline: FingerprintRatchetBaseline
  today: string
  requireMeta?: boolean
  requireEntryMeta?: boolean
}): string[] {
  const problems: string[] = []
  const remaining = parseFingerprintBaseline('fail-open-collapses.baseline.json', input, problems)
  if (remaining === undefined) return problems

  for (const hit of collectFailOpenCollapses(input.sources, input.today)) {
    if (hit.exemption !== undefined) {
      if (hit.inDurableWriteFunction === true) {
        problems.push(
          `${hit.file}:${hit.line}: \`fail-open-ok\` is forbidden inside a function that performs a durable write `
          + `(collapses a read-result failure to ${hit.empty}) — handle corrupt/unreadable/escaped explicitly or abort before writing`,
        )
      }
      continue
    }
    // A malformed or expired directive never buys an allowance from the baseline (BUG-1048):
    // TTL expiry must fail even when a historical allowance exists for the same fingerprint.
    if (hit.exemptionProblem !== undefined) {
      problems.push(
        `${hit.file}:${hit.line}: collapses a read-result failure to ${hit.empty} without an exemption (${hit.exemptionProblem}) — `
        + 'handle corrupt/unreadable/escaped explicitly, or renew the '
        + '`// fail-open-ok: <why this cannot lose data> | owner: <who> | approver: <who> | expires: <YYYY-MM-DD>` directive',
      )
      continue
    }
    const counts = remaining[hit.file]
    const allowance = counts?.[hit.fingerprint] ?? 0
    if (counts !== undefined && allowance > 0) {
      counts[hit.fingerprint] = allowance - 1
      continue
    }
    problems.push(
      `${hit.file}:${hit.line}: collapses a read-result failure to ${hit.empty} without an exemption`
      + ' (no `fail-open-ok` directive on this line or the line above) — '
      + 'handle corrupt/unreadable/escaped explicitly, or add '
      + '`// fail-open-ok: <why this cannot lose data> | owner: <who> | approver: <who> | expires: <YYYY-MM-DD>`',
    )
  }

  for (const [file, counts] of Object.entries(remaining)) {
    for (const [fingerprint, left] of Object.entries(counts)) {
      if (left > 0) {
        problems.push(`${file} (${fingerprint}): retired fail-open collapse still in checks/gates/fail-open-collapses.baseline.json (count ${left}) — prune stale entry`)
      }
    }
  }
  return problems
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some(m => m.kind === kind) ?? false)
}

function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap(el => ts.isOmittedExpression(el) ? [] : bindingNames(el.name))
}

function isTypeOnlyAlias(symbol: ts.Symbol, checker: ts.TypeChecker): boolean {
  const seen = new Set<ts.Symbol>()
  let current: ts.Symbol | undefined = symbol
  while (current !== undefined && !seen.has(current)) {
    seen.add(current)
    if (current.declarations?.some(d => ts.isTypeOnlyImportOrExportDeclaration(d)) === true) return true
    if ((current.flags & ts.SymbolFlags.Alias) === 0) return false
    current = checker.getImmediateAliasedSymbol(current)
  }
  return false
}

function resolveAliasSafe(symbol: ts.Symbol, checker: ts.TypeChecker): ts.Symbol {
  return (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
}

function resolvedTarget(symbol: ts.Symbol, checker: ts.TypeChecker): ts.Symbol | undefined {
  const target = resolveAliasSafe(symbol, checker)
  return (target.declarations ?? []).length === 0 ? undefined : target
}

interface RuntimeExportEntry {
  readonly node: ts.Node | undefined
  readonly symbol: ts.Symbol | undefined
}
type RuntimeExportCache = Map<ts.Symbol, Map<string, RuntimeExportEntry>>

function runtimeExportsOfModule(
  moduleSymbol: ts.Symbol,
  checker: ts.TypeChecker,
  cache: RuntimeExportCache,
): Map<string, RuntimeExportEntry> {
  const cached = cache.get(moduleSymbol)
  if (cached !== undefined) return cached
  const result = new Map<string, RuntimeExportEntry>()
  cache.set(moduleSymbol, result)
  const file = moduleSymbol.valueDeclaration
  if (file === undefined || !ts.isSourceFile(file) || file.isDeclarationFile) {
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      if (isTypeOnlyAlias(exported, checker)) continue
      const target = resolvedTarget(exported, checker)
      if (target === undefined || (target.flags & ts.SymbolFlags.Value) !== 0) {
        result.set(exported.name, { node: undefined, symbol: target })
      }
    }
    return result
  }
  const table = new Map(checker.getExportsOfModule(moduleSymbol).map(sym => [sym.name, sym]))
  const own = (exportName: string): ts.Symbol | undefined => {
    const sym = table.get(exportName)
    return sym === undefined ? undefined : resolvedTarget(sym, checker)
  }
  const add = (exportName: string, node: ts.Node, symbol: ts.Symbol | undefined): void => {
    if (!result.has(exportName)) result.set(exportName, { node, symbol })
  }
  const stars: ts.ExportDeclaration[] = []
  const moduleRuntimeExports = (specifier: ts.Expression): Map<string, RuntimeExportEntry> | undefined => {
    const sym = checker.getSymbolAtLocation(specifier)
    return sym === undefined ? undefined : runtimeExportsOfModule(sym, checker, cache)
  }
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue
      const clause = statement.exportClause
      const specifier = statement.moduleSpecifier
      if (clause === undefined) {
        stars.push(statement)
      } else if (ts.isNamespaceExport(clause)) {
        add(clause.name.text, clause, specifier === undefined ? undefined : checker.getSymbolAtLocation(specifier))
      } else {
        for (const el of clause.elements) {
          if (el.isTypeOnly) continue
          if (specifier === undefined) {
            const local = checker.getExportSpecifierLocalTargetSymbol(el)
            if (local !== undefined && isTypeOnlyAlias(local, checker)) continue
            const target = local === undefined ? undefined : resolvedTarget(local, checker)
            if (target === undefined || (target.flags & ts.SymbolFlags.Value) !== 0) add(el.name.text, el, target)
          } else {
            const srcExports = moduleRuntimeExports(specifier)
            const reexp = srcExports?.get((el.propertyName ?? el.name).text)
            if (srcExports === undefined || reexp !== undefined) add(el.name.text, el, reexp?.symbol)
          }
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      if (statement.isExportEquals !== true) add('default', statement, own('default'))
    } else if (hasModifier(statement, ts.SyntaxKind.ExportKeyword) && !hasModifier(statement, ts.SyntaxKind.DeclareKeyword)) {
      const asDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? 'default' : undefined
      if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) {
        const exportName = asDefault ?? statement.name?.text
        if (exportName !== undefined) add(exportName, statement, own(exportName))
      } else if (ts.isVariableStatement(statement)) {
        for (const decl of statement.declarationList.declarations) {
          for (const exportName of bindingNames(decl.name)) add(exportName, decl, own(exportName))
        }
      } else if (ts.isEnumDeclaration(statement)) {
        if (!hasModifier(statement, ts.SyntaxKind.ConstKeyword)) add(statement.name.text, statement, own(statement.name.text))
      } else if (ts.isModuleDeclaration(statement) && ts.isIdentifier(statement.name)) {
        const ns = own(statement.name.text)
        if (ns !== undefined && (ns.flags & ts.SymbolFlags.ValueModule) !== 0) {
          add(statement.name.text, statement, ns)
        }
      }
    }
  }
  const explicit = new Set(result.keys())
  for (const star of stars) {
    const srcExports = star.moduleSpecifier === undefined ? undefined : moduleRuntimeExports(star.moduleSpecifier)
    if (srcExports === undefined) {
      add('*', star, undefined)
      continue
    }
    for (const [exportName, { symbol }] of srcExports) {
      if (exportName !== 'default' && !explicit.has(exportName)) add(exportName, star, symbol)
    }
  }
  return result
}

function resolveCordisServiceSymbol(program: ts.Program, checker: ts.TypeChecker, repoRoot: string): ts.Symbol | undefined {
  const resolved = ts.resolveModuleName(
    '@deepseek-ai/cordis',
    resolve(repoRoot, 'package.json'),
    program.getCompilerOptions(),
    ts.sys,
  ).resolvedModule
  const sf = resolved === undefined ? undefined : program.getSourceFile(resolved.resolvedFileName)
  const modSym = sf === undefined ? undefined : checker.getSymbolAtLocation(sf)
  if (modSym === undefined) return undefined
  const serviceSym = checker.getExportsOfModule(modSym).find(s => s.name === 'Service')
  return serviceSym === undefined ? undefined : resolveAliasSafe(serviceSym, checker)
}

function reachesAllowedClassRoot(
  type: ts.Type,
  checker: ts.TypeChecker,
  isRoot: (sym: ts.Symbol) => boolean,
  seen: Set<ts.Type>,
): boolean {
  if (seen.has(type)) return false
  seen.add(type)
  if (type.isIntersection()) return type.types.some(part => reachesAllowedClassRoot(part, checker, isRoot, seen))
  const isRef = (type.flags & ts.TypeFlags.Object) !== 0 && ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0
  const declared = isRef ? (type as ts.TypeReference).target : type
  const sym = declared.getSymbol()
  if (sym !== undefined && isRoot(sym)) return true
  return declared.isClassOrInterface()
    && checker.getBaseTypes(declared).some(base => reachesAllowedClassRoot(base, checker, isRoot, seen))
}

function astExtendsNamedBase(symbol: ts.Symbol, checker: ts.TypeChecker, allowedNames: ReadonlySet<string>): boolean {
  for (const decl of symbol.declarations ?? []) {
    if (!ts.isClassDeclaration(decl) && !ts.isClassExpression(decl)) continue
    for (const clause of decl.heritageClauses ?? []) {
      for (const exprType of clause.types) {
        if (ts.isIdentifier(exprType.expression) && allowedNames.has(exprType.expression.text)) {
          const baseSym = checker.getSymbolAtLocation(exprType.expression)
          const srcText = decl.getSourceFile().getFullText()
          if (exprType.expression.text === 'Error') return true
          if (srcText.includes('@deepseek-ai/cordis')) return true
          if (baseSym !== undefined && astExtendsNamedBase(resolveAliasSafe(baseSym, checker), checker, allowedNames)) return true
        }
      }
    }
  }
  return false
}

/**
 * Gate 2 (DSH `verify-plugin-entry-exports` parity).
 */
export function pluginEntryExtraExportProblems(input: {
  repoRoot?: string
  entries: readonly SourceFileInput[]
  clientEntry?: SourceFileInput
}): string[] {
  const { repoRoot = process.cwd(), entries, clientEntry } = input
  const problems: string[] = []
  if (entries.length > 0) {
    let options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2024,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      noEmit: true,
      skipLibCheck: true,
    }
    const cfgPath = resolve(repoRoot, 'tsconfig.base.json')
    if (existsSync(cfgPath)) {
      const cfg = ts.readConfigFile(cfgPath, p => ts.sys.readFile(p))
      if (cfg.config !== undefined) {
        const parsed = ts.parseJsonConfigFileContent(cfg.config as Record<string, unknown>, ts.sys, repoRoot)
        options = {
          ...parsed.options,
          noEmit: true,
          composite: false,
          declaration: false,
          declarationMap: false,
          sourceMap: false,
          incremental: false,
        }
      }
    }
    const overrides = new Map(entries.map(e => [resolve(repoRoot, e.path), e.text]))
    const baseHost = ts.createCompilerHost(options, true)
    const host: ts.CompilerHost = {
      ...baseHost,
      fileExists: file => overrides.has(resolve(file)) || baseHost.fileExists(file),
      readFile: file => overrides.get(resolve(file)) ?? baseHost.readFile(file),
      getSourceFile: (fileName, lang, onErr, shouldCreate) => {
        const overrideText = overrides.get(resolve(fileName))
        if (overrideText !== undefined) return ts.createSourceFile(fileName, overrideText, lang, true)
        return baseHost.getSourceFile(fileName, lang, onErr, shouldCreate)
      },
    }
    const rootNames = entries.map(e => resolve(repoRoot, e.path))
    const program = ts.createProgram(rootNames, options, host)
    const checker = program.getTypeChecker()
    const cordisSym = resolveCordisServiceSymbol(program, checker, repoRoot)
    const cache: RuntimeExportCache = new Map()
    const isRoot = (sym: ts.Symbol): boolean => sym === cordisSym
      || (sym.name === 'Error' && (sym.declarations ?? []).some(d => program.isSourceFileDefaultLibrary(d.getSourceFile())))

    for (const entry of entries) {
      const abs = resolve(repoRoot, entry.path)
      const sf = program.getSourceFile(abs)
      const modSym = sf === undefined ? undefined : checker.getSymbolAtLocation(sf)
      if (sf === undefined || modSym === undefined) continue
      const exportsMap = runtimeExportsOfModule(modSym, checker, cache)
      const isFunctionPlugin = exportsMap.get('apply')?.symbol !== undefined
      const pluginDefaultSym = exportsMap.get('default')?.symbol
      for (const [exportName, { node, symbol }] of exportsMap) {
        if (isFunctionPlugin && NODE_LOADER_FIELDS.has(exportName)) continue
        if (!isFunctionPlugin && pluginDefaultSym !== undefined && symbol === pluginDefaultSym) continue
        if (exportName !== 'default' && symbol !== undefined) {
          const sigs = checker.getTypeOfSymbol(symbol).getConstructSignatures()
          const constructsRoot = sigs.length > 0
            && sigs.every(sig => reachesAllowedClassRoot(sig.getReturnType(), checker, isRoot, new Set()))
          const fallbackService = cordisSym === undefined && astExtendsNamedBase(symbol, checker, new Set(['Service', 'Error']))
          if (constructsRoot || fallbackService) continue
        }
        const line = node === undefined ? 1 : sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
        problems.push(`${entry.path}:${line}: forbids extra runtime export "${exportName}" from plugin entry (keep only name/inject/Config/reusable/apply, types, and Service/Error classes)`)
      }
    }
  }

  if (clientEntry !== undefined) {
    const sf = ts.createSourceFile(clientEntry.path, clientEntry.text, ts.ScriptTarget.Latest, true)
    const exportedValues = new Set<string>()
    const recordExport = (exportName: string): void => {
      if (exportName === 'default') {
        problems.push(`${clientEntry.path}: forbids default export — client entry must export protocol keys (name/inject/Config/reusable/apply) via ESM named exports`)
      } else if (!CLIENT_FACTORY_FIELDS.has(exportName)) {
        problems.push(`${clientEntry.path}: client entry forbids extra export "${exportName}" (keep only name/inject/Config/reusable/apply)`)
      } else {
        exportedValues.add(exportName)
      }
    }
    for (const stmt of sf.statements) {
      if (ts.isExportAssignment(stmt)) {
        const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
        problems.push(`${clientEntry.path}:${line}: forbids default/export= assignment — use ESM named exports`)
        continue
      }
      if (ts.isExportDeclaration(stmt)) {
        if (stmt.isTypeOnly) continue
        const clause = stmt.exportClause
        if (clause === undefined) {
          const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
          problems.push(`${clientEntry.path}:${line}: forbids star re-export (export *) in client entry`)
          continue
        }
        if (ts.isNamespaceExport(clause)) {
          recordExport(clause.name.text)
          continue
        }
        for (const spec of clause.elements) {
          if (!spec.isTypeOnly) recordExport(spec.name.text)
        }
        continue
      }
      if (ts.isTypeAliasDeclaration(stmt) || ts.isInterfaceDeclaration(stmt)) continue
      if (hasModifier(stmt, ts.SyntaxKind.DefaultKeyword)) {
        const line = sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1
        problems.push(`${clientEntry.path}:${line}: forbids export default — use ESM named exports`)
      }
      if (!hasModifier(stmt, ts.SyntaxKind.ExportKeyword)) continue
      if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) recordExport(decl.name.text)
        }
      } else if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name !== undefined) {
        recordExport(stmt.name.text)
      }
    }
    if (!exportedValues.has('apply')) {
      problems.push(`${clientEntry.path}: client entry must export named apply(ctx) function`)
    }
    const entryCode = stripCodeComments(clientEntry.text, clientEntry.path)
    if (/\b__ModuleLoader__\b|\bclientFactory\b/.test(entryCode)) {
      problems.push(`${clientEntry.path}: must stay pure ESM (do not hand-write __ModuleLoader__ or clientFactory — tsdown injects the loader wrapper)`)
    }
  }
  return problems
}

function unknownCastFingerprint(node: ts.Node, sf: ts.SourceFile): string {
  const tokens: string[] = []
  const visit = (child: ts.Node): void => {
    if (ts.isJSDoc(child)) return
    if (ts.isToken(child)) tokens.push(child.getText(sf))
    else child.getChildren(sf).forEach(visit)
  }
  visit(node)
  return createHash('sha256').update(JSON.stringify(tokens)).digest('hex')
}

function assertsUnknownType(type: ts.TypeNode): boolean {
  if (ts.isParenthesizedTypeNode(type)) return assertsUnknownType(type.type)
  return type.kind === ts.SyntaxKind.UnknownKeyword
    || (ts.isUnionTypeNode(type) && type.types.some(assertsUnknownType))
}

function findUnknownCastsInFiles(files: readonly SourceFileInput[]): { file: string; line: number; fingerprint: string }[] {
  const casts: { file: string; line: number; fingerprint: string }[] = []
  for (const f of files) {
    const file = f.path.replaceAll('\\', '/').replace(/^\.\//, '')
    const sf = ts.createSourceFile(file, f.text, ts.ScriptTarget.Latest, true)
    const visit = (node: ts.Node): void => {
      if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && assertsUnknownType(node.type)) {
        casts.push({
          file,
          line: sf.getLineAndCharacterOfPosition(node.type.getStart(sf)).line + 1,
          fingerprint: unknownCastFingerprint(node, sf),
        })
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return casts
}

/**
 * Validate a `file → { fingerprint: count }` baseline (plus optional/required `_meta` TTL block)
 * and return a mutable working copy. All four ratchets in gate 2 share this shape.
 */
function parseFingerprintBaseline(
  label: string,
  input: {
    readonly baseline: FingerprintRatchetBaseline
    readonly requireMeta?: boolean
    readonly requireEntryMeta?: boolean
    readonly today?: string
  },
  problems: string[],
): Record<string, Record<string, number>> | undefined {
  const { baseline, requireMeta, requireEntryMeta, today } = input
  if (!isRecord(baseline)) {
    problems.push(`${label} must be a file-to-counts object`)
    return undefined
  }
  const remaining = Object.create(null) as Record<string, Record<string, number>>
  const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype'])
  let entryCount = 0
  for (const [file, counts] of Object.entries(baseline)) {
    if (file === '_meta' || file === '_approvals') continue
    entryCount += 1
    if (forbiddenKeys.has(file) || file.startsWith('/') || file.includes('\\') || file.split('/').includes('..')
      || !isRecord(counts) || Object.keys(counts).length === 0) {
      problems.push(`${label}: invalid entry for "${file}"`)
      continue
    }
    const bucket = Object.create(null) as Record<string, number>
    for (const [fingerprint, count] of Object.entries(counts)) {
      if (!/^[a-f0-9]{64}$/u.test(fingerprint) || typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0) {
        problems.push(`${label}: invalid count for ${file}:${fingerprint}`)
      } else {
        bucket[fingerprint] = count
      }
    }
    remaining[file] = bucket
  }
  const rawMeta = baseline._meta
  if (rawMeta !== undefined || (requireMeta === true && entryCount > 0)) {
    problems.push(...validateRatchetBaselineMeta(label, rawMeta, today))
  }
  if (requireEntryMeta === true && entryCount > 0) {
    const rawApprovals = (baseline as Record<string, unknown>)._approvals
    if (!isRecord(rawApprovals)) {
      problems.push(
        `${label}: missing or invalid _approvals block — every remaining fingerprint must declare `
        + '{ reason, approver, expires: "YYYY-MM-DD" }',
      )
    } else {
      for (const [file, counts] of Object.entries(remaining)) {
        const fileApprovals = rawApprovals[file]
        for (const fingerprint of Object.keys(counts)) {
          const approval = isRecord(fileApprovals) ? fileApprovals[fingerprint] : undefined
          problems.push(...validateRatchetEntryApproval(
            `${label}: ${file}:${fingerprint.slice(0, 12)}…`,
            approval,
            today,
          ))
        }
      }
      for (const [file, fileApprovals] of Object.entries(rawApprovals)) {
        if (!isRecord(fileApprovals)) {
          problems.push(`${label}: invalid _approvals entry for "${file}"`)
          continue
        }
        for (const fingerprint of Object.keys(fileApprovals)) {
          if (remaining[file]?.[fingerprint] === undefined) {
            problems.push(`${label}: approval for non-baselined ${file}:${fingerprint.slice(0, 12)}… — prune the stale _approvals entry`)
          }
        }
      }
    }
  }
  return remaining
}

/**
 * Monotonic ratchet growth comparison lives in `./ratchet-growth.ts` so `commit-evidence.ts`
 * shares the same implementation without pulling `typescript` into the pre-push CLI.
 */

/**
 * Gate 2 (DSH `verify-no-unknown-casts` parity): ratchets direct casts to `unknown` against baseline.
 */
export function unknownCastRatchetProblems(input: {
  files: readonly SourceFileInput[]
  baseline: FingerprintRatchetBaseline
  requireMeta?: boolean
  requireEntryMeta?: boolean
  today?: string
}): string[] {
  const problems: string[] = []
  const remaining = parseFingerprintBaseline('unknown-casts.baseline.json', input, problems)
  if (remaining === undefined) return problems

  const casts = findUnknownCastsInFiles(input.files)
  for (const cast of casts) {
    const counts = remaining[cast.file]
    const allowance = counts?.[cast.fingerprint] ?? 0
    if (counts !== undefined && allowance > 0) {
      counts[cast.fingerprint] = allowance - 1
    } else {
      problems.push(`${cast.file}:${cast.line}: new cast to unknown (${cast.fingerprint}) is forbidden — narrow or type the value cleanly`)
    }
  }
  for (const [file, counts] of Object.entries(remaining)) {
    for (const [fp, left] of Object.entries(counts)) {
      if (left > 0) {
        problems.push(`${file} (${fp}): retired unknown cast still in checks/gates/unknown-casts.baseline.json (count ${left}) — prune stale entry`)
      }
    }
  }
  return problems
}

/**
 * Gate 2 (test/production type-escape ratchet): `as never` is an unconstrained assertion,
 * not a generic parameter. Production source is zero; legacy test fixture uses are frozen
 * by fingerprint and may only fall. New casts must use a typed fixture instead.
 */
export function asNeverCastRatchetProblems(input: {
  files: readonly SourceFileInput[]
  baseline: FingerprintRatchetBaseline
  requireMeta?: boolean
  requireEntryMeta?: boolean
  today?: string
}): string[] {
  const problems: string[] = []
  const remaining = parseFingerprintBaseline('as-never-casts.baseline.json', input, problems)
  if (remaining === undefined) return problems

  for (const source of input.files) {
    const file = source.path.replaceAll('\\', '/').replace(/^\.\//, '')
    const sf = ts.createSourceFile(file, source.text, ts.ScriptTarget.Latest, true, scriptKindFor(file))
    const visit = (node: ts.Node): void => {
      if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && assertsNeverType(node.type)) {
        const line = sf.getLineAndCharacterOfPosition(node.type.getStart(sf)).line + 1
        const fingerprint = unknownCastFingerprint(node, sf)
        const counts = remaining[file]
        const allowance = counts?.[fingerprint] ?? 0
        if (counts !== undefined && allowance > 0) {
          counts[fingerprint] = allowance - 1
        } else {
          problems.push(
            `${file}:${line}: new \`as never\` escape is forbidden (${fingerprint}) — `
            + 'type the fixture or use a narrow typed adapter',
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }

  for (const [file, counts] of Object.entries(remaining)) {
    for (const [fingerprint, left] of Object.entries(counts)) {
      if (left > 0) {
        problems.push(
          `${file} (${fingerprint}): retired as-never cast still in checks/gates/as-never-casts.baseline.json `
          + `(count ${left}) — prune stale entry`,
        )
      }
    }
  }
  return problems
}

/**
 * The directive that tells Oxlint to swallow a `typescript/no-deprecated` error on the next line.
 * Kept as a pattern (not a literal) so this module never matches itself when the working-tree
 * corpus is scanned.
 */
/**
 * Normalize one TS comment token (// or /* … *\/) into one directive body string: per-line
 * leading `*` decoration is stripped and lines are joined with a space, so a multi-line block
 * directive's rule list is evaluated as one list (BUG-864).
 */
function normalizedCommentBody(raw: string): string {
  const inner = raw.startsWith('//') ? raw.slice(2) : raw.replace(/^\/\*/u, '').replace(/\*\/$/u, '')
  return inner.split(/\r?\n/u).map(line => line.replace(/^\s*\*?\s?/u, '').trim()).filter(Boolean).join(' ')
}

/**
 * Collect every comment range in a source text via the TypeScript parser (robust to template
 * literals, strings and regexes, unlike a bare token scanner). Dedupes leading/trailing ranges.
 */
function collectCommentRanges(text: string, tsx = false): readonly { readonly pos: number; readonly raw: string }[] {
  const sf = ts.createSourceFile(
    tsx ? 'source.tsx' : 'source.ts',
    text,
    ts.ScriptTarget.Latest,
    true,
    tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const seen = new Map<number, string>()
  const add = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) seen.set(range.pos, text.slice(range.pos, range.end))
  }
  const visit = (node: ts.Node): void => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()))
    add(ts.getTrailingCommentRanges(text, node.getEnd()))
    // `getChildren(sf)` includes punctuation tokens (e.g. a `}` whose leading trivia carries a
    // comment before a closing brace) which `forEachChild` skips.
    for (const child of node.getChildren(sf)) visit(child)
  }
  visit(sf)
  return [...seen.entries()].map(([pos, raw]) => ({ pos, raw })).sort((a, b) => a.pos - b.pos)
}

/** Collapse whitespace so indentation and spacing changes do not move a fingerprint. */
function normalizeSuppressedCode(code: string): string {
  return code.replace(/\s+/gu, ' ').trim()
}

/**
 * The first line after a suppression directive that could be the suppressed expression: skips
 * blanks, and skips comment lines (a second directive or a note is not the call we are ratcheting).
 */
function nextSuppressedCodeLine(lines: readonly string[], from: number): { text: string; line: number } | undefined {
  for (let index = from; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''
    const trimmed = raw.trim()
    if (trimmed === '') continue
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue
    return { text: raw, line: index + 1 }
  }
  return undefined
}

/**
 * Enumerate every swallowed deprecation: file, 1-based directive line, and the fingerprint of the
 * call it hides. Exported so the baseline generator and the negative tests share one definition of
 * "which call is being suppressed" instead of re-deriving it.
 */
export function deprecatedSuppressionFingerprints(
  files: readonly SourceFileInput[],
): { file: string; line: number; fingerprint: string }[] {
  const found: { file: string; line: number; fingerprint: string }[] = []
  for (const f of files) {
    const file = f.path.replaceAll('\\', '/').replace(/^\.\//, '')
    const lines = f.text.split(/\r?\n/u)
    for (const comment of collectCommentRanges(f.text, f.path.endsWith('.tsx'))) {
      const body = normalizedCommentBody(comment.raw)
      const directive = /^(?:eslint|oxlint)-disable-next-line\b(.*)$/u.exec(body)
      if (directive === null) continue
      const rules = (directive[1] ?? '').split('--')[0] ?? ''
      if (!/(?:^|[,\s])typescript\/no-deprecated(?=$|[,\s])/u.test(rules)) continue
      const endLineZero = f.text.slice(0, comment.pos + comment.raw.length).split('\n').length - 1
      const target = nextSuppressedCodeLine(lines, endLineZero + 1)
      if (target === undefined) continue
      found.push({
        file,
        line: f.text.slice(0, comment.pos).split('\n').length,
        fingerprint: createHash('sha256').update(normalizeSuppressedCode(target.text)).digest('hex'),
      })
    }
  }
  return found
}

/**
 * Gate 2 (deprecation ratchet): the pinned upstream allows *existing* unmigrated readers but states
 * "new calls are prohibited" — a contract only prose could enforce, because the escape hatch is a
 * copy-pasteable suppression comment. Every suppressed deprecation therefore carries a baseline
 * fingerprint: a sixteenth copy turns red, and pruning the baseline is required once the code is
 * migrated. Fingerprints, not line numbers, so moving or reformatting the call stays quiet; counts
 * per fingerprint, so "delete two, add two" cannot cancel out.
 */
export function deprecatedSuppressionProblems(input: {
  files: readonly SourceFileInput[]
  baseline: FingerprintRatchetBaseline
  requireMeta?: boolean
  requireEntryMeta?: boolean
  today?: string
}): string[] {
  const { files } = input
  const problems: string[] = []
  const remaining = parseFingerprintBaseline('deprecated-suppressions.baseline.json', input, problems)
  if (remaining === undefined) return problems

  // BUG-864: oxlint also honours file-level, inline and `-line` disable comments for this rule.
  // Only the fingerprinted next-line spelling is allowed; use the TS scanner so prose in
  // comments / string literals never counts.
  for (const file of files) {
    const rel = file.path.replaceAll('\\', '/').replace(/^\.\//u, '')
    const text = file.text
    for (const comment of collectCommentRanges(text, file.path.endsWith('.tsx'))) {
      const lineNo = text.slice(0, comment.pos).split('\n').length
      const body = normalizedCommentBody(comment.raw)
      const directive = /^(?:eslint|oxlint)-disable(?:-(next-line|line))?\b(.*)$/u.exec(body)
      if (directive === null) continue
      const mode = directive[1]
      const ruleList = ((directive[2] ?? '').split('--')[0] ?? '').trim()
      const mentionsDeprecated = /(?:^|[,\s])typescript\/no-deprecated(?=$|[,\s])/u.test(ruleList)
      if (!(mode === 'next-line' && mentionsDeprecated) && (mentionsDeprecated || ruleList === '')) {
        problems.push(
          `${rel}:${lineNo}: file-level eslint/oxlint disable suppression is forbidden — `
            + 'use a per-line suppression with a baseline fingerprint instead',
        )
      }
    }
  }

  for (const suppressed of deprecatedSuppressionFingerprints(files)) {
    const counts = remaining[suppressed.file]
    const allowance = counts?.[suppressed.fingerprint] ?? 0
    if (counts !== undefined && allowance > 0) {
      counts[suppressed.fingerprint] = allowance - 1
    } else {
      problems.push(
        `${suppressed.file}:${suppressed.line}: new suppressed deprecated call (${suppressed.fingerprint.slice(0, 12)}…) — `
          + 'the pinned upstream prohibits new calls to @deprecated APIs; migrate to the supported reader instead of adding a suppression',
      )
    }
  }
  for (const [file, counts] of Object.entries(remaining)) {
    for (const [fingerprint, left] of Object.entries(counts)) {
      if (left > 0) {
        problems.push(
          `${file} (${fingerprint.slice(0, 12)}…): retired deprecated-suppression still listed in `
            + `checks/gates/deprecated-suppressions.baseline.json (count ${left}) — prune the stale entry`,
        )
      }
    }
  }
  return problems
}

/**
 * Gate 2 (DSH `verify-client-domain-graph` parity): enforces 3-layer directory isolation inside `src/client/`.
 */
export function clientDomainGraphProblems(input: {
  clientSources: readonly SourceFileInput[]
  sharedDirs?: ReadonlySet<string>
  assemblyFiles?: ReadonlySet<string>
}): string[] {
  const {
    clientSources,
    sharedDirs = new Set(['contract']),
    assemblyFiles = new Set(['apply.ts', 'index.ts', 'index.tsx']),
  } = input
  const problems: string[] = []
  const toClientRel = (rawPath: string): string => {
    const norm = rawPath.replaceAll('\\', '/')
    const marker = '/src/client/'
    const idx = norm.indexOf(marker)
    if (idx >= 0) return norm.slice(idx + marker.length)
    return norm.startsWith('src/client/') ? norm.slice('src/client/'.length) : norm
  }
  const domainOf = (rel: string): string => {
    const ix = rel.indexOf('/')
    return ix === -1 ? '' : rel.slice(0, ix)
  }

  for (const file of clientSources) {
    const rel = toClientRel(file.path)
    const fromDomain = domainOf(rel)
    if (fromDomain === '' && assemblyFiles.has(rel)) continue
    const pre = ts.preProcessFile(file.text, true, true)
    for (const imp of pre.importedFiles) {
      const spec = imp.fileName
      if (!spec.startsWith('.')) continue
      const target = posix.normalize(posix.join(posix.dirname(rel), spec))
      if (target === '..' || target.startsWith('../')) continue
      const toDomain = domainOf(target)
      if (toDomain === '' || sharedDirs.has(toDomain) || fromDomain === toDomain) continue
      const reason = fromDomain === ''
        ? `top-level non-assembly file imports domain "${toDomain}" (only index.ts / apply.ts may assemble)`
        : `domain "${fromDomain}" imports sibling domain "${toDomain}" (route shared helpers through shared contract layer)`
      problems.push(`${file.path} -> ${spec}: ${reason}`)
    }
  }
  return problems
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)

/**
 * The client contract mirror, and where each of its interfaces also exists upstream.
 *
 * `contract/contracts.ts` is a hand-written type-only projection of the host surface. Eight of its
 * interfaces have no upstream counterpart at all (they are this plugin's own description of what it
 * consumes); these seven do, and their members must stay faithful to it:
 *
 *   - mirror member absent upstream        → the mirror promises a field the host does not provide;
 *   - mirror optional, upstream required   → consumer code is allowed to read it as `undefined`
 *                                            when the host always supplies it, which is how a
 *                                            "defensive" null-check silently rots into a real bug.
 *
 * The reverse cases (mirror required, upstream optional; mirror declares fewer members than
 * upstream) are deliberate — the mirror is a projection, not a copy.
 */
export const CONTRACT_MIRROR_UPSTREAM: Readonly<Record<string, readonly string[]>> = {
  SidebarRightGuideEntry: ['vendor/dsh/packages/client/ui-sidebar-right/lib/types/client/tab-registry.d.ts'],
  SidebarRightTabDefinition: ['vendor/dsh/packages/client/ui-sidebar-right/lib/types/client/tab-registry.d.ts'],
  SidebarRightTabActions: ['vendor/dsh/packages/client/ui-sidebar-right/lib/types/client/contract/slots.d.ts'],
  SidebarRightTabInfo: ['vendor/dsh/packages/client/ui-sidebar-right/lib/types/client/contract/slots.d.ts'],
  CommandContribution: ['vendor/dsh/packages/client/ui-commands/lib/types/client/contract.d.ts'],
  CommandUiContract: ['vendor/dsh/packages/client/ui-commands/lib/types/client/contract.d.ts'],
  SessionStatus: ['vendor/dsh/packages/client/ui-session-status/lib/types/client/status.d.ts'],
}

/** `interfaceName -> member -> isOptional`, read off an interface declaration. */
function interfaceMembers(
  text: string,
  wanted: ReadonlySet<string>,
): Map<string, Map<string, boolean>> {
  const found = new Map<string, Map<string, boolean>>()
  const source = ts.createSourceFile('probe.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const collect = (members: ts.NodeArray<ts.TypeElement>, into: Map<string, boolean>): void => {
    for (const member of members) {
      if (!ts.isPropertySignature(member) && !ts.isMethodSignature(member)) continue
      const name = member.name.getText().replaceAll(/['"]/g, '')
      into.set(name, member.questionToken !== undefined)
    }
  }
  const visit = (node: ts.Node): void => {
    if (ts.isInterfaceDeclaration(node) && wanted.has(node.name.text)) {
      const into = found.get(node.name.text) ?? new Map<string, boolean>()
      collect(node.members, into)
      found.set(node.name.text, into)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/**
 * Gate 2: the client contract mirror stays faithful to the upstream declarations it projects.
 * @param input.mirrorText - Source of `packages/dsh-smart-assistant/src/client/contract/contracts.ts`.
 * @param input.readUpstream - Upstream `.d.ts` texts for one mirrored interface, or `undefined` when
 * the vendor artifacts are absent. Absence is a problem, not a skip: a silent skip would turn this
 * gate into decoration exactly where it matters.
 */
export function contractMirrorProblems(input: {
  mirrorText: string
  readUpstream: (interfaceName: string) => readonly string[] | undefined
}): string[] {
  const problems: string[] = []
  const names = new Set(Object.keys(CONTRACT_MIRROR_UPSTREAM))
  const mirror = interfaceMembers(input.mirrorText, names)
  for (const name of names) {
    const declared = mirror.get(name)
    if (declared === undefined) {
      problems.push(`contracts.ts: no longer declares ${name}, so this guard is stale — update CONTRACT_MIRROR_UPSTREAM`)
      continue
    }
    const texts = input.readUpstream(name)
    if (texts === undefined || texts.length === 0) {
      problems.push(`${name}: upstream declaration not found under vendor/dsh (run \`bash tools/dev/prepare.sh\`)`)
      continue
    }
    const upstream = new Map<string, boolean>()
    for (const text of texts) {
      for (const [member, optional] of interfaceMembers(text, new Set([name])).get(name) ?? []) {
        // A member is required upstream when ANY declaring file requires it.
        upstream.set(member, (upstream.get(member) ?? true) && optional)
      }
    }
    if (upstream.size === 0) {
      problems.push(`${name}: declared upstream file has no such interface — update CONTRACT_MIRROR_UPSTREAM`)
      continue
    }
    for (const [member, optional] of declared) {
      if (!upstream.has(member)) {
        problems.push(`${name}.${member}: contracts.ts declares a member the host does not provide`)
        continue
      }
      if (optional && upstream.get(member) === false) {
        problems.push(
          `${name}.${member}: contracts.ts marks it optional but the host always supplies it — `
            + 'a mirror looser than upstream invites code to handle a case that cannot happen',
        )
      }
    }
  }
  return problems
}
