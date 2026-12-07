/**
 * Gate 8: YAML composition validity, core closure hygiene (zero non-closure experimental packages,
 * no duplicate directory-picker, no office-to-pdf in presets), override ledger parity, export-target
 * parity, and headless `cabinet-roster` disablement.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Script } from 'node:vm'
import ts from 'typescript'
import { CordisJsExpr, guardDirectExecution, parseCordisYaml, parseCordisYamlWithJsMarkers, stripCodeComments } from './shared.mjs'

/**
 * Recursively normalize plain objects by sorted key order so YAML structural comparisons are
 * insensitive to map key ordering.
 * @param {unknown} value
 * @returns {unknown}
 */
function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (value !== null && typeof value === 'object') {
    const rec = /** @type {Record<string, unknown>} */ (value)
    /** @type {Record<string, unknown>} */
    const sorted = {}
    for (const key of Object.keys(rec).sort()) {
      sorted[key] = canonicalValue(rec[key])
    }
    return sorted
  }
  return value
}

/**
 * Structural equality for parsed Cordis YAML configs regardless of key order.
 * @param {unknown} left
 * @param {unknown} right
 * @returns {boolean}
 */
function canonicalEqual(left, right) {
  return JSON.stringify(canonicalValue(left)) === JSON.stringify(canonicalValue(right))
}

/**
 * Flatten Cordis patch rows recursively across `insert` arrays and nested `plugins` groups.
 * @param {unknown} rows
 * @returns {Record<string, unknown>[]}
 */
function collectCordisRows(rows) {
  if (!Array.isArray(rows)) return []
  /** @type {Record<string, unknown>[]} */
  const out = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const rec = /** @type {Record<string, unknown>} */ (row)
    if (Array.isArray(rec.insert)) {
      out.push(...collectCordisRows(rec.insert))
      continue
    }
    out.push(rec)
    const nested = rec.plugins
    if (Array.isArray(nested)) out.push(...collectCordisRows(nested))
    const cfg = rec.config
    if (cfg && typeof cfg === 'object' && Array.isArray(/** @type {Record<string, unknown>} */ (cfg).plugins)) {
      out.push(...collectCordisRows(/** @type {Record<string, unknown>} */ (cfg).plugins))
    }
  }
  return out
}

const FORBIDDEN_CORE_PACKAGES = [
  '@deepseek-ai/dsh-tool-session-query',
  '@deepseek-ai/dsh-browser-use',
  '@deepseek-ai/dsh-experimental-browser-use-playwright-mcp',
  '@deepseek-ai/dsh-experimental-voice-input-bundle',
  '@deepseek-ai/dsh-directory-picker',
  '@deepseek-ai/dsh-directory-picker-auto',
  '@deepseek-ai/dsh-office-kit',
  '@deepseek-ai/dsh-skill-office',
]

const NON_INTERPOLATED_METADATA_FIELDS = ['id', 'name', 'group', 'inject', 'intercept', 'isolate']

/** @param {unknown} value @param {string} prefix @param {string[]} out */
function collectJsExprPaths(value, prefix, out) {
  if (value instanceof CordisJsExpr) {
    out.push(prefix)
    return
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) collectJsExprPaths(value[i], `${prefix}[${i}]`, out)
    return
  }
  if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) collectJsExprPaths(v, `${prefix}.${k}`, out)
  }
}

/** @param {unknown} doc @param {string} filePath @returns {string[]} */
function cordisYamlMetadataProblems(doc, filePath) {
  if (!Array.isArray(doc)) return []
  /** @type {string[]} */
  const problems = []
  /** @param {unknown} entry @param {string} path */
  const visitEntry = (entry, path) => {
    if (!entry || typeof entry !== 'object') return
    const rec = /** @type {Record<string, unknown>} */ (entry)
    for (const field of NON_INTERPOLATED_METADATA_FIELDS) {
      if (field in rec) {
        /** @type {string[]} */
        const paths = []
        collectJsExprPaths(rec[field], `${path}.${field}`, paths)
        for (const p of paths) problems.push(`${filePath}${p}: !!js is not interpolated in metadata field "${field}"`)
      }
    }
    if ('disabled' in rec) {
      if (rec.disabled instanceof CordisJsExpr) {
        try {
          new Script(`(${rec.disabled.expr})`)
        } catch (err) {
          problems.push(`${filePath}${path}.disabled: !!js expression does not parse: ${err instanceof Error ? err.message : String(err)}`)
        }
      } else {
        /** @type {string[]} */
        const paths = []
        collectJsExprPaths(rec.disabled, `${path}.disabled`, paths)
        for (const p of paths) problems.push(`${filePath}${p}: nested !!js under disabled is not evaluated`)
      }
    }
    if (Array.isArray(rec.insert)) {
      rec.insert.forEach((child, i) => visitEntry(child, `${path}.insert[${i}]`))
    }
    const cfg = rec.config
    if (rec.group === true && Array.isArray(cfg)) {
      cfg.forEach((child, i) => visitEntry(child, `${path}.config[${i}]`))
    } else if (cfg && typeof cfg === 'object' && Array.isArray(/** @type {Record<string, unknown>} */ (cfg).plugins)) {
      /** @type {unknown[]} */ (/** @type {Record<string, unknown>} */ (cfg).plugins).forEach((child, i) => visitEntry(child, `${path}.config.plugins[${i}]`))
    }
  }
  doc.forEach((entry, i) => visitEntry(entry, `[${i}]`))
  return problems
}

/**
 * Gate 8: Validate all owned YAML compositions, core closure rules, override ledger, exports, and headless overlay.
 * @param {{
 *   yamlFiles: Array<{ path: string, text: string }>,
 *   vendorBundleYamlFiles?: Array<{ path: string, text: string }>,
 *   patchText: string,
 *   headlessText: string,
 *   shippedHeadlessText?: string,
 *   packageManifest: Record<string, any>,
 *   productDocText: string,
 *   packageDir: string,
 *   upstreamDocText?: string,
 * }} input
 * @returns {string[]}
 */
export function compositionHygieneProblems({
  yamlFiles,
  vendorBundleYamlFiles,
  patchText,
  headlessText,
  shippedHeadlessText,
  packageManifest,
  productDocText,
  packageDir,
  upstreamDocText,
}) {
  const problems = []
  for (const file of yamlFiles) {
    try {
      const parsedWithMarkers = parseCordisYamlWithJsMarkers(file.text)
      problems.push(...cordisYamlMetadataProblems(parsedWithMarkers, file.path))
    } catch (error) {
      problems.push(`${file.path}: YAML parse error (${String(error)})`)
    }
  }

  for (const forbidden of FORBIDDEN_CORE_PACKAGES) {
    if (patchText.includes(forbidden)) {
      problems.push(`cordis.patch.yml: must not hardcode non-closure or host-managed package "${forbidden}"`)
    }
  }

  /** @type {Set<string> | undefined} */
  let vendorIds
  if (Array.isArray(vendorBundleYamlFiles) && vendorBundleYamlFiles.length > 0) {
    vendorIds = new Set()
    for (const file of vendorBundleYamlFiles) {
      try {
        for (const row of collectCordisRows(parseCordisYaml(file.text))) {
          if (typeof row.id === 'string') vendorIds.add(row.id)
        }
      } catch { /* vendor YAML errors are outside repo control */ }
    }
  }

  // Headless overlay must explicitly disable Web-only `cabinet-roster`.
  /** @type {unknown} */
  let headlessRows
  try {
    headlessRows = parseCordisYaml(headlessText)
    const disablesRoster = Array.isArray(headlessRows)
      && headlessRows.some(r => r && typeof r === 'object' && r.id === 'cabinet-roster' && r.disabled === true)
    if (!disablesRoster) {
      problems.push('packages/dsh-smart-assistant/headless.patch.yml: must explicitly set `cabinet-roster` `disabled: true`')
    }
    if (shippedHeadlessText !== undefined) {
      const shippedRows = parseCordisYaml(shippedHeadlessText)
      if (!canonicalEqual(shippedRows, headlessRows)) {
        problems.push('packages/dsh-smart-assistant/headless.patch.yml has drifted from the headless overlay')
      }
      if (!Array.isArray(packageManifest.files) || !packageManifest.files.includes('headless.patch.yml')) {
        problems.push('package.json files[] must include "headless.patch.yml"')
      }
      if (packageManifest.exports?.['./headless.patch.yml'] === undefined) {
        problems.push('package.json exports must expose "./headless.patch.yml"')
      }
    }
  } catch { /* reported above */ }

  // Bare vendor overrides in cordis.patch.yml and docs/contracts/product.md override ledger must match in BOTH directions.
  try {
    const patchRows = parseCordisYaml(patchText)
    if (Array.isArray(patchRows)) {
      const bareIds = new Set()
      for (const row of patchRows) {
        if (row && typeof row === 'object' && typeof row.id === 'string' && !('insert' in row)) {
          bareIds.add(row.id)
          if (!productDocText.includes(`\`${row.id}\``)) {
            problems.push(`cordis.patch.yml: bare vendor override "${row.id}" is missing from docs/contracts/product.md override ledger`)
          }
          if (vendorIds !== undefined && !vendorIds.has(row.id)) {
            problems.push(`cordis.patch.yml: bare vendor override "${row.id}" does not exist in vendor/dsh bundles — upstream rename or typo would silently fail to apply`)
          }
        }
      }
      for (const match of productDocText.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gm)) {
        const ledgerId = match[1]
        if (ledgerId !== undefined && !bareIds.has(ledgerId)) {
          problems.push(`docs/contracts/product.md: override ledger row "${ledgerId}" does not match any bare override in cordis.patch.yml`)
        }
      }
      if (upstreamDocText !== undefined) {
        const countMatch = /(\d+)\s*条裸\s*`?- id:`?/.exec(upstreamDocText)
        if (countMatch !== null && Number(countMatch[1]) !== bareIds.size) {
          problems.push(`vendor/UPSTREAM.md: declares ${countMatch[1]} bare overrides, but cordis.patch.yml has ${bareIds.size}`)
        }
      }
      // Subpath rows pointing at `dsh-smart-assistant/...` must match package.json exports.
      /** @type {unknown[]} */
      const inserted = patchRows.flatMap(r => (r && typeof r === 'object' && Array.isArray(r.insert) ? r.insert : []))
      const exportsMap = packageManifest.exports ?? {}
      for (const row of inserted) {
        if (row && typeof row === 'object' && 'name' in row && typeof row.name === 'string' && row.name.startsWith('dsh-smart-assistant/')) {
          const key = `./${row.name.slice('dsh-smart-assistant/'.length)}`
          if (!(key in exportsMap)) {
            problems.push(`cordis.patch.yml: references "${row.name}" which is missing from package.json exports["${key}"]`)
          }
        }
      }

      // When `cordis.patch.yml` defines `preset-cabinet-general`, the headless overlay must mirror its core config.
      /** @param {Record<string, unknown>[]} rows @param {string} id */
      const findRow = (rows, id) => rows.find(r => r.id === id)
      const allPatchRows = collectCordisRows(patchRows)
      const generalPreset = findRow(allPatchRows, 'preset-cabinet-general')
      if (generalPreset !== undefined && Array.isArray(headlessRows)) {
        const presetCfg = generalPreset.config && typeof generalPreset.config === 'object'
          ? /** @type {Record<string, unknown>} */ (generalPreset.config)
          : undefined
        const presetPlugins = collectCordisRows(presetCfg?.plugins)
        const allHeadlessRows = collectCordisRows(headlessRows)
        const headlessInserted = collectCordisRows(headlessRows.flatMap(r => (r && typeof r === 'object' && Array.isArray(r.insert) ? r.insert : [])))
        const presetReg = findRow(headlessInserted, 'agent-preset-registry')
        const presetRegDefault = presetReg?.config && typeof presetReg.config === 'object'
          ? /** @type {Record<string, unknown>} */ (presetReg.config).default
          : undefined
        if (presetRegDefault !== 'cabinet-general') {
          problems.push('headless overlay: must insert `agent-preset-registry` with `default: cabinet-general` matching `preset-cabinet-general`')
        }
        /** @param {Record<string, unknown> | undefined} row */
        const rowConfig = row => (row?.config && typeof row.config === 'object'
          ? /** @type {Record<string, unknown>} */ (row.config)
          : undefined)
        const presetPrefix = rowConfig(findRow(presetPlugins, 'persona'))?.prefix
        const headlessPrefix = rowConfig(findRow(allHeadlessRows, 'system-prompt'))?.personaPrefix
        if (typeof presetPrefix !== 'string' || presetPrefix.trim() === '' || presetPrefix !== headlessPrefix) {
          problems.push('headless overlay: `system-prompt.config.personaPrefix` has drifted from `preset-cabinet-general` `persona.config.prefix`')
        }
        for (const sectionId of ['agent-instructions', 'skill-filesystem']) {
          const left = rowConfig(findRow(presetPlugins, sectionId))
          const right = rowConfig(findRow(allHeadlessRows, sectionId))
          if (left === undefined || right === undefined || !canonicalEqual(left, right)) {
            problems.push(`headless overlay: \`${sectionId}.config\` has drifted from \`preset-cabinet-general\``)
          }
        }
        for (const removedId of ['tool-goal', 'command-goal', 'command-compact', 'tool-agent-team']) {
          const presetHasIt = presetPlugins.some(r => r.id === removedId && r.disabled !== true)
          if (!presetHasIt && !allHeadlessRows.some(r => r.id === removedId && r.disabled === true)) {
            problems.push(`headless overlay: must disable "${removedId}" to match preset-cabinet-general`)
          }
        }
      }
      if (vendorIds !== undefined && Array.isArray(headlessRows)) {
        for (const row of headlessRows) {
          if (row && typeof row === 'object' && !('insert' in row) && typeof row.id === 'string' && row.id !== 'cabinet-roster' && row.id !== 'cabinet-host' && !vendorIds.has(row.id)) {
            problems.push(`headless overlay: override id "${row.id}" does not exist in vendor/dsh bundles`)
          }
        }
      }
      // Host-plane vs preset-plane ID separation inside cordis.patch.yml (DSH verify-cordis-config parity).
      const hostPlaneActiveIds = new Set()
      for (const row of patchRows) {
        if (!row || typeof row !== 'object') continue
        const items = Array.isArray(row.insert) ? row.insert : [row]
        for (const item of items) {
          if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue
          if (item.id.startsWith('preset-cabinet-') || item.disabled === true) continue
          hostPlaneActiveIds.add(item.id)
        }
      }
      for (const row of allPatchRows) {
        if (typeof row.id === 'string' && row.id.startsWith('preset-cabinet-')) {
          const cfg = row.config && typeof row.config === 'object' ? /** @type {Record<string, unknown>} */ (row.config) : undefined
          for (const pluginRow of collectCordisRows(cfg?.plugins)) {
            if (typeof pluginRow.id === 'string' && typeof pluginRow.name === 'string' && hostPlaneActiveIds.has(pluginRow.id)) {
              problems.push(`cordis.patch.yml#${row.id}: preset plugin row "${pluginRow.id}" collides with active host-plane row`)
            }
          }
        }
      }
    }
  } catch { /* reported above */ }

  // ./client export <-> dsh.client declaration parity (DSH verify-cordis-config parity).
  const exportsObj = packageManifest.exports ?? {}
  const shipsClient = typeof exportsObj === 'object' && exportsObj !== null && './client' in exportsObj
  const declaresClient = packageManifest.dsh?.client !== undefined
  if (shipsClient && !declaresClient) {
    problems.push('package.json: exports "./client" but declares no dsh.client block')
  } else if (!shipsClient && declaresClient) {
    problems.push('package.json: declares dsh.client but exports no "./client" entry')
  }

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

/**
 * Gate 8b (RE-02 Fitness Function): Validate shipped blueprint packs (`packs/executive-cabinet/`)
 * via the single-source-of-truth `cabinet-core` validator (`tools/maintenance/cabinet-cli.mjs`) —
 * zero shadow schema — enforcing schema, physical tier ceilings, skill tool/tier compatibility,
 * and knowledge classification ceilings with actionable remediation hints.
 * @param {{ repoRoot: string, packDir: string }} input
 * @returns {string[]}
 */
export function blueprintPackIntegrityProblems({ repoRoot, packDir }) {
  if (!existsSync(packDir)) {
    return [`blueprint pack missing at ${packDir} — restore packages/dsh-smart-assistant/packs/executive-cabinet/`]
  }
  const cliPath = join(repoRoot, 'tools', 'maintenance', 'cabinet-cli.mjs')
  if (!existsSync(cliPath)) {
    return [`blueprint pack validator CLI missing at ${cliPath}`]
  }
  const res = spawnSync(
    process.execPath,
    ['--import', 'tsx/esm', cliPath, 'validate', '--json', packDir],
    {
      cwd: repoRoot,
      env: { ...process.env, TSX_TSCONFIG_PATH: 'tsconfig.tsx.json' },
      encoding: 'utf8',
    },
  )
  const raw = (res.stdout ?? '').trim()
  if (raw === '') {
    const errOut = (res.stderr ?? '').trim() || `exit ${String(res.status)}`
    return [`blueprint pack validator failed to run (${errOut}) — run \`pnpm cabinet:validate\` to diagnose`]
  }
  try {
    const report = /** @type {{ ok?: boolean, errors?: string[] }} */ (JSON.parse(raw))
    if (report.ok === true) return []
    const errs = Array.isArray(report.errors) && report.errors.length > 0
      ? report.errors
      : [`blueprint pack validation returned ok=false (exit ${String(res.status)})`]
    return errs.map(e => `blueprint pack (${packDir}): ${e} — fix in pack.yaml / advisors/<id>/seat.yaml and verify with \`pnpm cabinet:validate\``)
  } catch {
    return [`blueprint pack validator produced non-JSON output — run \`pnpm cabinet:validate\` to inspect`]
  }
}

const SLOTS_MODULE_SPECIFIER = '@deepseek-ai/dsh-client-ui-slots'

/**
 * Extract all declared `SlotMap` property keys from a TS/TSX source file (both
 * `declare module '@deepseek-ai/dsh-client-ui-slots' { interface SlotMap { ... } }` merges and
 * top-level `interface SlotMap { ... }` definitions).
 * @param {string} filePath
 * @param {string} text
 * @returns {string[]}
 */
function extractDeclaredSlotKeys(filePath, text) {
  if (!/\binterface\s+SlotMap\b/.test(text)) return []
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  /** @type {string[]} */
  const keys = []
  /** @param {ts.InterfaceDeclaration} iface */
  const collectMembers = (iface) => {
    for (const member of iface.members) {
      if (!ts.isPropertySignature(member)) continue
      if (ts.isStringLiteral(member.name) || ts.isNoSubstitutionTemplateLiteral(member.name) || ts.isIdentifier(member.name)) {
        keys.push(member.name.text)
      }
    }
  }
  for (const stmt of sf.statements) {
    if (ts.isInterfaceDeclaration(stmt) && stmt.name.text === 'SlotMap') {
      collectMembers(stmt)
      continue
    }
    if (
      ts.isModuleDeclaration(stmt)
      && ts.isStringLiteral(stmt.name)
      && stmt.name.text === SLOTS_MODULE_SPECIFIER
      && stmt.body !== undefined
      && ts.isModuleBlock(stmt.body)
    ) {
      for (const inner of stmt.body.statements) {
        if (ts.isInterfaceDeclaration(inner) && inner.name.text === 'SlotMap') {
          collectMembers(inner)
        }
      }
    }
  }
  return keys
}

/**
 * Extract every target slot key passed to `slots.register({ name: '...' })`,
 * `slots.registerFactory({ name: '...' })`, `slots.inject('...', ...)`, or a local tuple array
 * `const defs = [['slot.key', ...], ...]` iterated into `slots.inject(name, ...)`.
 * @param {string} filePath
 * @param {string} text
 * @returns {Array<{ key: string, line: number }>}
 */
function extractClientSlotTargets(filePath, text) {
  if (!/\.(?:register|registerFactory|inject)\s*\(/.test(text)) return []
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  /** @type {Array<{ key: string, line: number }>} */
  const targets = []
  /** @type {Map<string, Array<{ key: string, line: number }>>} */
  const tupleArraySlotNames = new Map()

  /** @param {ts.Node} node */
  const collectTupleArrays = (node) => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.initializer !== undefined
      && ts.isArrayLiteralExpression(node.initializer)
    ) {
      /** @type {Array<{ key: string, line: number }>} */
      const entries = []
      for (const el of node.initializer.elements) {
        if (!ts.isArrayLiteralExpression(el) || el.elements.length === 0) continue
        const first = el.elements[0]
        if (first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
          entries.push({
            key: first.text,
            line: sf.getLineAndCharacterOfPosition(first.getStart(sf)).line + 1,
          })
        }
      }
      if (entries.length > 0) tupleArraySlotNames.set(node.name.text, entries)
    }
    ts.forEachChild(node, collectTupleArrays)
  }
  collectTupleArrays(sf)

  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text
      const receiver = node.expression.expression
      const receiverName = ts.isIdentifier(receiver)
        ? receiver.text
        : (ts.isPropertyAccessExpression(receiver) ? receiver.name.text : '')
      if (receiverName === 'slots' && method === 'inject') {
        const arg0 = node.arguments[0]
        if (arg0 !== undefined && (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0))) {
          targets.push({
            key: arg0.text,
            line: sf.getLineAndCharacterOfPosition(arg0.getStart(sf)).line + 1,
          })
        }
      } else if (receiverName === 'slots' && (method === 'register' || method === 'registerFactory')) {
        const arg0 = node.arguments[0]
        if (arg0 !== undefined && ts.isObjectLiteralExpression(arg0)) {
          for (const prop of arg0.properties) {
            if (
              ts.isPropertyAssignment(prop)
              && ((ts.isIdentifier(prop.name) && prop.name.text === 'name') || (ts.isStringLiteral(prop.name) && prop.name.text === 'name'))
              && (ts.isStringLiteral(prop.initializer) || ts.isNoSubstitutionTemplateLiteral(prop.initializer))
            ) {
              targets.push({
                key: prop.initializer.text,
                line: sf.getLineAndCharacterOfPosition(prop.initializer.getStart(sf)).line + 1,
              })
            }
          }
        }
      } else if (method === 'map' && ts.isIdentifier(receiver)) {
        const tupleEntries = tupleArraySlotNames.get(receiver.text)
        const cb = node.arguments[0]
        if (tupleEntries !== undefined && cb !== undefined && /\bslots\.(?:inject|register)\b/.test(cb.getText(sf))) {
          targets.push(...tupleEntries)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return targets
}

/**
 * Gate 8c (DSH 0.2.2 `slot-walk` AST parity): every client slot target registered or injected by
 * `packages/dsh-smart-assistant/src/client/` must exist in upstream `SlotMap` declarations under
 * `vendor/dsh/packages/client/` (or local `SlotMap` merges), catching silent slot renames before
 * runtime.
 * @param {{
 *   clientSources: Array<{ path: string, text: string }>,
 *   vendorSlotSources: Array<{ path: string, text: string }>,
 * }} input
 * @returns {string[]}
 */
export function clientSlotTargetProblems({ clientSources, vendorSlotSources }) {
  /** @type {Set<string>} */
  const declared = new Set()
  for (const file of [...vendorSlotSources, ...clientSources]) {
    for (const key of extractDeclaredSlotKeys(file.path, file.text)) declared.add(key)
  }
  if (declared.size === 0) {
    return ['Gate 8c: zero SlotMap keys discovered in vendor/dsh/packages/client/ — verify vendor/dsh submodule is initialized']
  }
  /** @type {string[]} */
  const problems = []
  /** @type {Set<string>} */
  const seen = new Set()
  for (const file of clientSources) {
    for (const target of extractClientSlotTargets(file.path, file.text)) {
      if (declared.has(target.key)) continue
      const dedupeKey = `${file.path}:${String(target.line)}:${target.key}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      problems.push(`${file.path}:${String(target.line)}: targets unknown SlotMap key "${target.key}" (not declared in vendor/dsh SlotMap — upstream rename or typo would silently fail to mount)`)
    }
  }
  return problems
}

const ALLOWED_BRITTLE_CSS_SELECTORS = new Map([
  ['packages/dsh-smart-assistant/src/client/board/brand-and-home.tsx', new Set(['[class*="railMark"]'])],
])

/**
 * Gate 8d: Reconcile all `--dsw-*` theme tokens referenced in `src/client/` against vendor DSH
 * CSS/Theme definitions (`BUG-463`/`BUG-487`), and ban new fragile `[class*="..."]` CSS-module
 * selectors outside the shrinking allowlist.
 * @param {{
 *   clientSources: Array<{ path: string, text: string }>,
 *   vendorThemeSources: Array<{ path: string, text: string }>,
 * }} input
 * @returns {string[]}
 */
export function clientStyleTokenProblems({ clientSources, vendorThemeSources }) {
  /** @type {Set<string>} */
  const definedTokens = new Set()
  for (const file of vendorThemeSources) {
    for (const m of file.text.matchAll(/(--dsw-[a-z0-9-]+)\s*:/g)) {
      if (m[1]) definedTokens.add(m[1])
    }
    for (const m of file.text.matchAll(/name:\s*['"](--dsw-[a-z0-9-]+)['"]/g)) {
      if (m[1]) definedTokens.add(m[1])
    }
  }
  if (definedTokens.size === 0) {
    return ['Gate 8d: zero --dsw-* theme tokens discovered in vendor/dsh — verify vendor/dsh submodule is initialized']
  }
  /** @type {string[]} */
  const problems = []
  for (const file of clientSources) {
    const code = stripCodeComments(file.text, file.path)
    const norm = file.path.replaceAll('\\', '/')
    for (const m of code.matchAll(/--dsw-[a-z0-9-]+/g)) {
      const tok = m[0]
      if (!definedTokens.has(tok)) {
        problems.push(`${file.path}: references unknown/retired DSH CSS variable "${tok}" (absent in vendor/dsh ui-theme/web)`)
      }
    }
    const allowed = ALLOWED_BRITTLE_CSS_SELECTORS.get(norm)
    for (const m of code.matchAll(/\[class\*=\s*\\?['"][^'"\\]+\\?['"]\s*\]/g)) {
      const sel = m[0].replace(/\\(?=['"])/g, '').replace(/\s+/g, '')
      if (allowed?.has(sel)) continue
      problems.push(`${file.path}: forbids fragile CSS-module substring selector ${m[0]} — use stable data-* attributes instead`)
    }
  }
  return problems
}
// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
