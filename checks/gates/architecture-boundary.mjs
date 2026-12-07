/**
 * V2 Group A — Architecture Boundary Gates (Gates 1–4):
 *   1. `cabinet-core` zero `@deepseek-ai/*` dependency + zero hardcoded showcase seat IDs in runtime code.
 *   2. 4 DSH cross-version guardrails + anti-session-corruption + v4 `MessageSourceMap & ContextFormed`
 *      + 5th guardrail: function plugin entries named-export `name`/`inject`/`apply` and never `export default`.
 *   3. Native `ui-sidebar` preservation (never `disabled: true`).
 *   4. Three-tier capability preset physical isolation (`cabinet-general` / `cabinet-external` / `cabinet-sealed`).
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { posix, resolve } from 'node:path'
import ts from 'typescript'
import { guardDirectExecution, parseCordisYaml, stripCodeComments } from './shared.mjs'

const SHOWCASE_SEAT_LITERAL = /['"](?:chief|secretary|research|finance)['"]/g

/**
 * Gate 1: `cabinet-core` has zero `@deepseek-ai/*` deps/imports, and runtime core code has zero
 * hardcoded showcase seat IDs (`chief`/`secretary`/`research`/`finance` belong only in `packs/executive-cabinet/`).
 * @param {{ corePkgText: string, coreSources: Array<{ path: string, text: string }>, runtimeSources: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function corePurityAndSeatHardcodingProblems({ corePkgText, coreSources, runtimeSources }) {
  const problems = []
  try {
    const pkg = JSON.parse(corePkgText)
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies']) {
      for (const name of Object.keys(pkg[field] ?? {})) {
        if (name.startsWith('@deepseek-ai/')) {
          problems.push(`packages/cabinet-core/package.json: forbidden ${field}.${name} (cabinet-core must have zero @deepseek-ai/* dependencies)`)
        }
      }
    }
  } catch (error) {
    problems.push(`packages/cabinet-core/package.json: invalid JSON (${String(error)})`)
  }
  for (const file of coreSources) {
    const code = stripCodeComments(file.text)
    if (/['"]@deepseek-ai\/[^'"]+['"]/.test(code)) {
      problems.push(`${file.path}: imports @deepseek-ai/* — cabinet-core must remain 100% DSH-independent`)
    }
  }
  for (const file of runtimeSources) {
    const code = stripCodeComments(file.text)
    const hits = [...new Set([...code.matchAll(SHOWCASE_SEAT_LITERAL)].map(m => m[0]))]
    if (hits.length > 0) {
      problems.push(`${file.path}: hardcodes showcase seat ID(s) ${hits.join(', ')} — showcase names belong only in packs/executive-cabinet/`)
    }
  }
  return problems
}

/**
 * Gate 2: 4 DSH cross-version guardrails + anti-session-corruption.
 * Forbids: `agents.roots()`, `agents.resume()`, `settings.register()`, writing custom session JSONL
 * files/events, and `interface MessageSourceMap` entries lacking `& ContextFormed`.
 * @param {{ sources: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function dshCrossVersionGuardrailProblems({ sources }) {
  const problems = []
  for (const file of sources) {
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

/**
 * True when `code` publishes `binding` as a named export (declaration or `export { … }` list).
 * @param {string} code
 * @param {string} binding
 * @returns {boolean}
 */
function hasNamedExport(code, binding) {
  const declaration = new RegExp(`^export\\s+(?:const|let|var|(?:async\\s+)?function)\\s+${binding}\\b`, 'm')
  if (declaration.test(code)) return true
  for (const match of code.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const clause of match[1].split(',')) {
      const parts = clause.trim().split(/\s+as\s+/)
      const exported = (parts[1] ?? parts[0] ?? '').trim().replace(/^type\s+/, '')
      if (exported === binding) return true
    }
  }
  return false
}

/**
 * Gate 2 (5th DSH guardrail): a function plugin entry must publish `name` / `inject` / `apply` as named
 * exports and must NOT have a default export. `Loader.unwrapExports` prefers `.default`, so a default
 * export beside the named ones becomes the only thing the Loader sees in production while tests import
 * the named exports — the two definitions can drift, and a bare `export default apply` drops `inject`
 * outright (vendor/dsh postmortem 0001; `vendor/dsh/packages/AGENTS.md` "Plugin exports").
 * @param {{ entries: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function functionPluginExportShapeProblems({ entries }) {
  const problems = []
  for (const file of entries) {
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
 * @param {{ yamlFiles: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function sidebarPreservationProblems({ yamlFiles }) {
  const problems = []
  for (const file of yamlFiles) {
    let docs
    try {
      docs = parseCordisYaml(file.text)
    } catch {
      continue
    }
    if (!Array.isArray(docs)) continue
    for (const row of docs) {
      if (row && typeof row === 'object' && row.id === 'ui-sidebar' && row.disabled === true) {
        problems.push(`${file.path}: disables native ui-sidebar — V2 must preserve native ui-sidebar/ui-workspace`)
      }
    }
  }
  return problems
}

/**
 * Collect all plugin rows recursively inside a preset's `config.plugins` array.
 * @param {unknown} plugins
 * @returns {Array<Record<string, unknown>>}
 */
function collectPresetPlugins(plugins) {
  /** @type {Array<Record<string, unknown>>} */
  const out = []
  if (!Array.isArray(plugins)) return out
  for (const entry of plugins) {
    if (!entry || typeof entry !== 'object') continue
    out.push(entry)
    if (Array.isArray(entry.config)) out.push(...collectPresetPlugins(entry.config))
  }
  return out
}

/**
 * Gate 4: Three-tier capability preset physical isolation assertions on `cordis.patch.yml`.
 * @param {{ patchText: string }} input
 * @returns {string[]}
 */
export function presetIsolationProblems({ patchText }) {
  const problems = []
  let rows
  try {
    rows = parseCordisYaml(patchText)
  } catch (error) {
    return [`cordis.patch.yml: YAML parse error (${String(error)})`]
  }
  if (!Array.isArray(rows)) return ['cordis.patch.yml: root document must be a YAML sequence']

  const cwdDisabled = rows.some(r => r && typeof r === 'object' && r.id === 'tool-working-directory' && r.disabled === true)
  if (!cwdDisabled) {
    problems.push('cordis.patch.yml: must disable global `tool-working-directory` (`disabled: true`)')
  }

  const inserted = rows.flatMap(r => (r && typeof r === 'object' && Array.isArray(r.insert) ? r.insert : []))
  const presets = new Map()
  for (const row of inserted) {
    if (row && typeof row === 'object' && row.name === '@deepseek-ai/dsh-agent-preset' && typeof row.config?.id === 'string') {
      presets.set(row.config.id, collectPresetPlugins(row.config.plugins))
    }
  }

  for (const tier of ['cabinet-general', 'cabinet-external', 'cabinet-sealed']) {
    if (!presets.has(tier)) problems.push(`cordis.patch.yml: missing required tier preset "${tier}"`)
  }

  const externalForbidden = ['@deepseek-ai/dsh-tool-bash', '@deepseek-ai/dsh-tool-pwsh', '@deepseek-ai/dsh-tool-session-query', '@deepseek-ai/dsh-browser-use', '@deepseek-ai/dsh-tool-goal', '@deepseek-ai/dsh-command-goal', '@deepseek-ai/dsh-tool-schedule']
  for (const plugin of presets.get('cabinet-external') ?? []) {
    if (externalForbidden.includes(plugin.name)) {
      problems.push(`cabinet-external: forbidden plugin ${plugin.name} breaks physical capability isolation`)
    }
  }

  const sealedForbidden = ['@deepseek-ai/dsh-tool-web', '@deepseek-ai/dsh-tool-bash', '@deepseek-ai/dsh-tool-pwsh', '@deepseek-ai/dsh-tool-session-query', '@deepseek-ai/dsh-browser-use', '@deepseek-ai/dsh-tool-goal', '@deepseek-ai/dsh-command-goal', '@deepseek-ai/dsh-tool-schedule']
  for (const plugin of presets.get('cabinet-sealed') ?? []) {
    if (sealedForbidden.includes(plugin.name)) {
      problems.push(`cabinet-sealed: forbidden plugin ${plugin.name} breaks sealed no-network isolation`)
    }
  }

  for (const [tier, plugins] of presets) {
    for (const plugin of plugins) {
      if (plugin.name === '@deepseek-ai/dsh-tool-subagent' && plugin.config && typeof plugin.config === 'object') {
        if ('agentPreset' in plugin.config || 'allowedAgentPresets' in plugin.config) {
          problems.push(`${tier}: tool-subagent must not declare agentPreset/allowedAgentPresets (prevents tier escape)`)
        }
      }
      if (plugin.name === '@deepseek-ai/dsh-skill-filesystem' && plugin.config && typeof plugin.config === 'object') {
        const dirs = Array.isArray(plugin.config.customSkillDirs) ? plugin.config.customSkillDirs : []
        for (const dir of dirs) {
          if (typeof dir === 'string' && /(?:['"]cabinet['"]\s*,\s*['"]skills['"]|cabinet[/\\]skills)/.test(dir)) {
            problems.push(`${tier}: skill-filesystem customSkillDirs must not mount cabinet/skills (bypasses cabinet-host tier/seat scoping and hot-reload, BUG-442)`)
          }
        }
      }
    }
  }

  return problems
}

/**
 * Gate 2 (protocol single-source guard, BUG-162): standalone `.mjs` probes that mirror durable
 * `MessageSourceMap` kind literals (such as `probes/diagnose/diagnose-core.mjs`) must include the
 * live `DISPATCH_RESULT_SOURCE_KIND` value declared in `packages/cabinet-core/src/roster/sources.ts`.
 * @param {{ sourcesTsText: string, probeFiles: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function protocolConstantSyncProblems({ sourcesTsText, probeFiles }) {
  const problems = []
  const match = /export\s+const\s+DISPATCH_RESULT_SOURCE_KIND\s*=\s*['"]([^'"]+)['"]/.exec(stripCodeComments(sourcesTsText))
  if (match === null) {
    return ['packages/cabinet-core/src/roster/sources.ts: missing exported string literal DISPATCH_RESULT_SOURCE_KIND']
  }
  const canonicalKind = match[1]
  for (const file of probeFiles) {
    const code = stripCodeComments(file.text)
    if (!/DISPATCH_RESULT_SOURCE_KINDS?|cabinet-dispatch-result/.test(code)) continue
    if (!code.includes(`'${canonicalKind}'`) && !code.includes(`"${canonicalKind}"`)) {
      problems.push(`${file.path}: mirrors dispatch-result source.kind without live canonical '${canonicalKind}' from packages/cabinet-core/src/roster/sources.ts (BUG-162)`)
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

/**
 * @param {ts.Expression} expr
 * @returns {string | undefined}
 */
function calleeName(expr) {
  if (ts.isIdentifier(expr)) return expr.text
  return ts.isPropertyAccessExpression(expr) ? expr.name.text : undefined
}

/**
 * @param {ts.Node} node
 * @returns {boolean}
 */
function readsLocation(node) {
  if (ts.isExpression(node)) {
    const compact = node.getText().replace(/\s+/g, '')
    if (LOCATION_EXPR_RE.test(compact)) return true
  }
  return node.forEachChild(readsLocation) === true
}

/**
 * Extract literal string fragments from string literals, templates, `+` concat, and conditionals.
 * @param {ts.Expression} node
 * @returns {Array<{ node: ts.Node, text: string }>}
 */
function literalFragments(node) {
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

/**
 * Extract the request-target expression of a fetch / wrapper / Request / EventSource / WebSocket / URL / href / src node.
 * @param {ts.Node} node
 * @returns {ts.Expression | undefined}
 */
function requestTargetOf(node) {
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

/**
 * AST check (DSH 0.2.2 `verify-client-route-resolution` parity): every app-owned browser route
 * (`/api/*`, `/plugins/*`, `/open-in-app/*`) in request targets must stay document-relative so
 * sub-path reverse proxies never break client fetches or asset loads.
 * @param {string} filePath
 * @param {string} text
 * @returns {string[]}
 */
function clientRouteResolutionProblems(filePath, text) {
  /** @type {string[]} */
  const problems = []
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  /** @param {ts.Node} node */
  const visit = (node) => {
    const target = requestTargetOf(node)
    if (target !== undefined) {
      const fragments = literalFragments(target)
      const hasLocationBase = readsLocation(target) || (ts.isNewExpression(node) && calleeName(node.expression) === 'URL' && node.arguments?.[1] !== undefined && readsLocation(node.arguments[1]))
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
 * Gate 2 (client anti-regression guard, BUG-127 / BUG-153 / XSS floor + DSH 0.2.2 document-relative route AST guard):
 * browser client source must never introduce `dangerouslySetInnerHTML`, `.innerHTML =`, `document.write(`,
 * bare `.slice(0, 8)` on a `*sessionId` / `*SessionId`, or root-absolute `/api/...` / `location`-based request targets.
 * @param {{ clientSources: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function clientAntiPatternProblems({ clientSources }) {
  const problems = []
  /** @type {string[]} */
  const surfaceWriters = []
  for (const file of clientSources) {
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
    if (/\/[^/\n]*(?:not found|enoent|sessions\s*目录|credentials\s*目录)[^/\n]*\/[gimsuy]*\s*\.\s*test\s*\(/.test(code) || /\b(?:err|e)\s*\.\s*message\s*\.\s*(?:match|search)\s*\(/.test(code)) {
      problems.push(`${file.path}: matches backend error text via regex — branch on structured errorCode / forbiddenReason instead`)
    }
    if (/\.toISOString\s*\(/.test(code)) {
      problems.push(`${file.path}: formats timestamp via raw .toISOString() in client UI — use fmtLocalDateTime / locale formatter instead (BUG-430)`)
    }
    if (/\bcrypto\s*\.\s*randomUUID\s*\(/.test(code) || /\bfrom\s+['"](?:node:)?crypto['"]/.test(code)) {
      problems.push(`${file.path}: forbids crypto.randomUUID() / node:crypto in browser client (withheld outside HTTPS secure contexts) — use safe fallback ID helper`)
    }
    if (/(?:dataset\.dshaSurface\s*=|delete\s+[^\n;]*dataset\.dshaSurface\b|setAttribute\s*\(\s*['"]data-dsha-surface['"]|removeAttribute\s*\(\s*['"]data-dsha-surface['"])/.test(code)) {
      surfaceWriters.push(file.path)
    }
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

/**
 * Gate 2 (anti-drift guard): forbid retired private brittle mocks (`FakeAgent` / `makeFakeAgent` and
 * `ctx.provide('tools' | 'agents' | 'systemPrompt', ...)`) across `tests/`, and block new
 * `ctx.provide('sessionController'|'workspaceRegistry'|'schedule'|'connection'|'sessionQuery', ...)`
 * mocks outside the shrinking legacy allowlist.
 * @param {{ testSources: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function privateMockRegressionProblems({ testSources }) {
  const problems = []
  for (const file of testSources) {
    const code = stripCodeComments(file.text)
    const norm = file.path.replaceAll('\\', '/')
    if (/\bmakeFakeAgent\b|\binterface\s+FakeAgent\b/.test(code)) {
      problems.push(`${file.path}: forbids private FakeAgent/makeFakeAgent stand-in — use createRealCabinetHarness / mountAgentLoopTestDependencies (docs/testing.md)`)
    }
    if (/\bctx\d*\s*\.\s*provide\s*\(\s*['"](?:tools|agents|systemPrompt)['"]/.test(code)) {
      problems.push(`${file.path}: forbids private ctx.provide('tools'|'agents'|'systemPrompt', ...) stand-in — mount real DSH services via mountAgentLoopTestDependencies`)
    }
    const isClientUnitTest = norm.startsWith('tests/client/') && !norm.endsWith('/slot-runtime-integration.spec.ts') && !norm.includes('/helpers/')
    if (isClientUnitTest && /\bctx\d*\s*\.\s*provide\s*\(\s*['"](?:sessions|remote|modelDirectories)['"]/.test(code)) {
      problems.push(`${file.path}: forbids ad-hoc ctx.provide('sessions'|'remote'|'modelDirectories', ...) in client unit tests — use dsh-client-contract-harness in slot-runtime-integration.spec.ts (Slice 4)`)
    }
    if (!ALLOWED_LEGACY_HOST_MOCK_FILES.has(norm) && /\bctx\d*\s*\.\s*provide\s*\(\s*['"](?:sessionController|workspaceRegistry|schedule|connection|sessionQuery)['"]/.test(code)) {
      problems.push(`${file.path}: forbids new hand-mocked ctx.provide('sessionController'|'workspaceRegistry'|'schedule'|'connection'|'sessionQuery', ...) — mount real DSH services instead`)
    }
  }
  return problems
}

/**
 * AST check (DSH 0.2.2 `verify-no-top-level-await` parity): forbid module-scope `await`,
 * `for await`, and `await using` inside importable package sources (`packages/*\/src/`).
 * @param {{ sources: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function topLevelAwaitProblems({ sources }) {
  /** @type {string[]} */
  const problems = []
  const AWAIT_USING = ts.NodeFlags.AwaitUsing
  /** @param {ts.Node} node */
  const startsFunctionScope = node =>
    ts.isFunctionDeclaration(node)
    || ts.isFunctionExpression(node)
    || ts.isArrowFunction(node)
    || ts.isMethodDeclaration(node)
    || ts.isConstructorDeclaration(node)
    || ts.isGetAccessorDeclaration(node)
    || ts.isSetAccessorDeclaration(node)
    || ts.isClassStaticBlockDeclaration(node)
  /** @param {ts.Node} scope @param {ts.Node} child */
  const runsInsideScope = (scope, child) => {
    if (ts.isClassStaticBlockDeclaration(scope)) return true
    if ('body' in scope && child === scope.body) return true
    if ('parameters' in scope && Array.isArray(scope.parameters)) {
      return scope.parameters.some(p => p === child)
    }
    return false
  }
  /** @param {ts.Node} node */
  const atModuleScope = (node) => {
    let child = node
    for (let parent = node.parent; parent !== undefined && !ts.isSourceFile(parent); child = parent, parent = parent.parent) {
      if (startsFunctionScope(parent) && runsInsideScope(parent, child)) return false
    }
    return true
  }

  for (const file of sources) {
    if (!file.text.includes('await')) continue
    if (file.text.startsWith('#!')) continue
    const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, file.path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    /** @param {ts.Node} node */
    const visit = (node) => {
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

/**
 * Gate 2 (host single-capability FS & memory-write gateway guard, Slice 2):
 * - `src/host/verify-tool.ts` must route deliverable file reads and symlink checks through
 *   `host-fs-gateway.ts` (forbids direct `readFileSync`/`lstatSync`/`writeFileSync`/`appendFileSync`).
 * - No file under `src/host/` other than `host-fs-gateway.ts` and `observability.ts` may call raw
 *   `writeFileSync` / `appendFileSync` (prevents bypassing `withBrainWriteLock` + `normalizeMemoryBullet`
 *   / `atomicWriteFile`).
 * @param {{ hostSources: Array<{ path: string, text: string }> }} input
 * @returns {string[]}
 */
export function hostFsGatewayProblems({ hostSources }) {
  const problems = []
  for (const file of hostSources) {
    const code = stripCodeComments(file.text)
    const norm = file.path.replaceAll('\\', '/')
    if (norm.endsWith('/host/verify-tool.ts')) {
      if (/\b(?:readFileSync|lstatSync|writeFileSync|appendFileSync)\b/.test(code)) {
        problems.push(`${file.path}: must route fenced file/symlink checks through host-fs-gateway.ts instead of raw readFileSync/lstatSync/writeFileSync/appendFileSync`)
      }
    }
    const allowedRawWriters = norm.endsWith('/host/host-fs-gateway.ts') || norm.endsWith('/host/observability.ts')
    if (!allowedRawWriters && /\b(?:writeFileSync|appendFileSync)\b/.test(code)) {
      problems.push(`${file.path}: forbids raw writeFileSync/appendFileSync outside host-fs-gateway.ts / observability.ts — route durable writes through cabinet-core or host-fs-gateway.ts`)
    }
  }
  return problems
}

const NODE_LOADER_FIELDS = new Set(['name', 'inject', 'Config', 'reusable', 'apply'])
const CLIENT_FACTORY_FIELDS = new Set(['name', 'inject', 'Config', 'reusable', 'apply'])

/** @param {ts.Node} node @param {ts.SyntaxKind} kind */
function hasModifier(node, kind) {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some(m => m.kind === kind) ?? false)
}

/** @param {ts.BindingName} name @returns {string[]} */
function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap(el => ts.isOmittedExpression(el) ? [] : bindingNames(el.name))
}

/** @param {ts.Symbol} symbol @param {ts.TypeChecker} checker */
function isTypeOnlyAlias(symbol, checker) {
  /** @type {Set<ts.Symbol>} */
  const seen = new Set()
  /** @type {ts.Symbol | undefined} */
  let current = symbol
  while (current !== undefined && !seen.has(current)) {
    seen.add(current)
    if (current.declarations?.some(d => ts.isTypeOnlyImportOrExportDeclaration(d)) === true) return true
    if ((current.flags & ts.SymbolFlags.Alias) === 0) return false
    current = checker.getImmediateAliasedSymbol(current)
  }
  return false
}

/** @param {ts.Symbol} symbol @param {ts.TypeChecker} checker */
function resolveAliasSafe(symbol, checker) {
  return (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
}

/** @param {ts.Symbol} symbol @param {ts.TypeChecker} checker */
function resolvedTarget(symbol, checker) {
  const target = resolveAliasSafe(symbol, checker)
  return (target.declarations ?? []).length === 0 ? undefined : target
}

/**
 * @typedef {{ node: ts.Node | undefined, symbol: ts.Symbol | undefined }} RuntimeExportEntry
 * @typedef {Map<ts.Symbol, Map<string, RuntimeExportEntry>>} RuntimeExportCache
 */

/**
 * @param {ts.Symbol} moduleSymbol
 * @param {ts.TypeChecker} checker
 * @param {RuntimeExportCache} cache
 * @returns {Map<string, RuntimeExportEntry>}
 */
function runtimeExportsOfModule(moduleSymbol, checker, cache) {
  const cached = cache.get(moduleSymbol)
  if (cached !== undefined) return cached
  /** @type {Map<string, RuntimeExportEntry>} */
  const result = new Map()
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
  /** @param {string} exportName */
  const own = (exportName) => {
    const sym = table.get(exportName)
    return sym === undefined ? undefined : resolvedTarget(sym, checker)
  }
  /** @param {string} exportName @param {ts.Node} node @param {ts.Symbol | undefined} symbol */
  const add = (exportName, node, symbol) => {
    if (!result.has(exportName)) result.set(exportName, { node, symbol })
  }
  /** @type {ts.ExportDeclaration[]} */
  const stars = []
  /** @param {ts.Expression} specifier */
  const moduleRuntimeExports = (specifier) => {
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

/** @param {ts.Program} program @param {ts.TypeChecker} checker @param {string} repoRoot */
function resolveCordisServiceSymbol(program, checker, repoRoot) {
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

/**
 * @param {ts.Type} type
 * @param {ts.TypeChecker} checker
 * @param {(sym: ts.Symbol) => boolean} isRoot
 * @param {Set<ts.Type>} seen
 * @returns {boolean}
 */
function reachesAllowedClassRoot(type, checker, isRoot, seen) {
  if (seen.has(type)) return false
  seen.add(type)
  if (type.isIntersection()) return type.types.some(part => reachesAllowedClassRoot(part, checker, isRoot, seen))
  const isRef = (type.flags & ts.TypeFlags.Object) !== 0 && ((/** @type {ts.ObjectType} */ (type)).objectFlags & ts.ObjectFlags.Reference) !== 0
  const declared = isRef ? (/** @type {ts.TypeReference} */ (type)).target : type
  const sym = declared.getSymbol()
  if (sym !== undefined && isRoot(sym)) return true
  return declared.isClassOrInterface()
    && checker.getBaseTypes(declared).some(base => reachesAllowedClassRoot(base, checker, isRoot, seen))
}

/**
 * @param {ts.Symbol} symbol
 * @param {ts.TypeChecker} checker
 * @param {ReadonlySet<string>} allowedNames
 * @returns {boolean}
 */
function astExtendsNamedBase(symbol, checker, allowedNames) {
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
 * Gate 2 (DSH `verify-plugin-entry-exports` parity):
 *   1. Every Node plugin entry (`src/index.ts`, `src/roster.ts`) must export ONLY protocol
 *      slots (`{ name, inject, Config, reusable, apply }`), types, and classes constructing
 *      Cordis `Service` or `Error`. Any extra runtime export (helpers, loggers, handlers) fails.
 *   2. Browser client entry (`src/client/index.ts`) must export ONLY ESM named protocol keys
 *      (`{ name, inject, Config, reusable, apply }`), require `apply`, forbid `export default`
 *      and `export *`, and leave `window.__ModuleLoader__.load` generation to `tsdown.config.ts`.
 * @param {{ repoRoot?: string, entries: Array<{ path: string, text: string }>, clientEntry?: { path: string, text: string } }} input
 * @returns {string[]}
 */
export function pluginEntryExtraExportProblems({ repoRoot = process.cwd(), entries, clientEntry }) {
  /** @type {string[]} */
  const problems = []
  if (entries.length > 0) {
    /** @type {ts.CompilerOptions} */
    let options = {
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
        const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, repoRoot)
        options = { ...parsed.options, noEmit: true, composite: false, declaration: false, declarationMap: false, sourceMap: false, incremental: false }
      }
    }
    const overrides = new Map(entries.map(e => [resolve(repoRoot, e.path), e.text]))
    const baseHost = ts.createCompilerHost(options, true)
    /** @type {ts.CompilerHost} */
    const host = {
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
    /** @type {RuntimeExportCache} */
    const cache = new Map()
    /** @param {ts.Symbol} sym */
    const isRoot = sym => sym === cordisSym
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
          const constructsRoot = sigs.length > 0 && sigs.every(sig => reachesAllowedClassRoot(sig.getReturnType(), checker, isRoot, new Set()))
          // Fallback ONLY when @deepseek-ai/cordis is absent in isolated unit sandboxes or unpopulated submodule clones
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
    /** @type {Set<string>} */
    const exportedValues = new Set()
    /** @param {string} exportName */
    const recordExport = (exportName) => {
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

/** @param {ts.Node} node @param {ts.SourceFile} sf */
function unknownCastFingerprint(node, sf) {
  /** @type {string[]} */
  const tokens = []
  /** @param {ts.Node} child */
  const visit = (child) => {
    if (ts.isJSDoc(child)) return
    if (ts.isToken(child)) tokens.push(child.getText(sf))
    else child.getChildren(sf).forEach(visit)
  }
  visit(node)
  return createHash('sha256').update(JSON.stringify(tokens)).digest('hex')
}

/** @param {ts.TypeNode} type @returns {boolean} */
function assertsUnknownType(type) {
  if (ts.isParenthesizedTypeNode(type)) return assertsUnknownType(type.type)
  return type.kind === ts.SyntaxKind.UnknownKeyword
    || (ts.isUnionTypeNode(type) && type.types.some(assertsUnknownType))
}

/**
 * Scan authored TS/TSX files for direct assertions to `unknown` (`as unknown`, `<unknown>`, or
 * unions containing `unknown`) matching `vendor/dsh/scripts/verify-no-unknown-casts.ts`.
 * @param {Array<{ path: string, text: string }>} files
 * @returns {Array<{ file: string, line: number, fingerprint: string }>}
 */
function findUnknownCastsInFiles(files) {
  /** @type {Array<{ file: string, line: number, fingerprint: string }>} */
  const casts = []
  for (const f of files) {
    const file = f.path.replaceAll('\\', '/').replace(/^\.\//, '')
    const sf = ts.createSourceFile(file, f.text, ts.ScriptTarget.Latest, true)
    /** @param {ts.Node} node */
    const visit = (node) => {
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
 * Gate 2 (DSH `verify-no-unknown-casts` parity):
 * Ratchets direct casts to `unknown` against `checks/gates/unknown-casts.baseline.json`.
 * Forbids new or increased casts AND flags retired baseline entries that should be pruned.
 * @param {{ files: Array<{ path: string, text: string }>, baseline: Record<string, Record<string, number>> }} input
 * @returns {string[]}
 */
export function unknownCastRatchetProblems({ files, baseline }) {
  /** @type {string[]} */
  const problems = []
  if (typeof baseline !== 'object' || baseline === null || Array.isArray(baseline)) {
    return ['unknown-casts.baseline.json must be a file-to-counts object']
  }
  /** @type {Record<string, Record<string, number>>} */
  const remaining = {}
  for (const [file, counts] of Object.entries(baseline)) {
    if (file.startsWith('/') || file.includes('\\') || file.split('/').includes('..')
      || typeof counts !== 'object' || counts === null || Array.isArray(counts) || Object.keys(counts).length === 0) {
      problems.push(`unknown-casts.baseline.json: invalid entry for "${file}"`)
      continue
    }
    /** @type {Record<string, number>} */
    const bucket = {}
    for (const [fp, count] of Object.entries(counts)) {
      if (!/^[a-f0-9]{64}$/u.test(fp) || typeof count !== 'number' || !Number.isSafeInteger(count) || count <= 0) {
        problems.push(`unknown-casts.baseline.json: invalid count for ${file}:${fp}`)
      } else {
        bucket[fp] = count
      }
    }
    remaining[file] = bucket
  }

  const casts = findUnknownCastsInFiles(files)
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
 * Gate 2 (DSH `verify-client-domain-graph` parity):
 * Enforces 3-layer directory isolation inside `src/client/`:
 *   - Layer 0 (`sharedDirs`, default `contract/`): shared infrastructure/contracts.
 *   - Layer 1 (domain subdirs `board/`, `reader/`, `panels/`, `conversation/`): domain subdirs
 *     must not import sibling domains; non-assembly top-level modules must not import domain subdirs.
 *   - Layer 2 (`assemblyFiles`, default `index.ts`, `index.tsx`, `apply.ts`): may assemble across domains.
 * @param {{ clientSources: Array<{ path: string, text: string }>, sharedDirs?: ReadonlySet<string>, assemblyFiles?: ReadonlySet<string> }} input
 * @returns {string[]}
 */
export function clientDomainGraphProblems({
  clientSources,
  sharedDirs = new Set(['contract']),
  assemblyFiles = new Set(['apply.ts', 'index.ts', 'index.tsx']),
}) {
  /** @type {string[]} */
  const problems = []
  /** @param {string} rawPath */
  const toClientRel = (rawPath) => {
    const norm = rawPath.replaceAll('\\', '/')
    const marker = '/src/client/'
    const idx = norm.indexOf(marker)
    if (idx >= 0) return norm.slice(idx + marker.length)
    return norm.startsWith('src/client/') ? norm.slice('src/client/'.length) : norm
  }
  /** @param {string} rel */
  const domainOf = (rel) => {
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
