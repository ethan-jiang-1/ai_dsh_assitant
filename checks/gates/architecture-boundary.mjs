/**
 * V2 Group A — Architecture Boundary Gates (Gates 1–4):
 *   1. `cabinet-core` zero `@deepseek-ai/*` dependency + zero hardcoded showcase seat IDs in runtime code.
 *   2. 4 DSH cross-version guardrails + anti-session-corruption + v4 `MessageSourceMap & ContextFormed`
 *      + 5th guardrail: function plugin entries named-export `name`/`inject`/`apply` and never `export default`.
 *   3. Native `ui-sidebar` preservation (never `disabled: true`).
 *   4. Three-tier capability preset physical isolation (`cabinet-general` / `cabinet-external` / `cabinet-sealed`).
 */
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
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
