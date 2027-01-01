/**
 * Gate 8: YAML composition validity, core closure hygiene (zero non-closure experimental packages,
 * no duplicate directory-picker, no office-to-pdf in presets), override ledger parity, export-target
 * parity, and headless `cabinet-roster` disablement.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { Script } from 'node:vm'
import ts from 'typescript'
import { HEADLESS_CODING_ROWS } from '../../packages/dsh-smart-assistant/src/core/ifc/index.ts'
import {
  CordisJsExpr,
  guardDirectExecution,
  parseCordisYaml,
  parseCordisYamlWithJsMarkers,
  stripCodeComments,
  type SourceFileInput,
} from './shared.ts'

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (value !== null && typeof value === 'object') {
    const rec = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(rec).sort()) {
      sorted[key] = canonicalValue(rec[key])
    }
    return sorted
  }
  return value
}

function canonicalEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(canonicalValue(left)) === JSON.stringify(canonicalValue(right))
}

/**
 * The closing "Probing honesty" rule is hand-copied into all three capability presets and the
 * headless overlay. The general/headless persona blocks are generated from `personas/general.md`
 * and checked by `generatedPersonaProblems`; this constant additionally pins the remaining tiers to
 * the same text so editing one tier cannot silently fork the other three. A document that never
 * carries the rule (test fixtures, future renames) is not flagged.
 */
const PERSONA_SHARED_RULE_PREFIX = 'Probing honesty:'

function personaSharedRule(prefix: string): string | undefined {
  for (const paragraph of prefix.split(/\n\s*\n/)) {
    const trimmed = paragraph.trim()
    if (trimmed.startsWith(PERSONA_SHARED_RULE_PREFIX)) return trimmed
  }
  return undefined
}

export function collectCordisRows(rows: unknown): Record<string, unknown>[] {
  if (!Array.isArray(rows)) return []
  const out: Record<string, unknown>[] = []
  for (const row of rows) {
    if (!isRecord(row)) continue
    if (Array.isArray(row.insert)) {
      out.push(...collectCordisRows(row.insert))
      continue
    }
    out.push(row)
    if (Array.isArray(row.plugins)) out.push(...collectCordisRows(row.plugins))
    if (row.group === true && Array.isArray(row.config)) {
      out.push(...collectCordisRows(row.config))
    } else if (isRecord(row.config) && Array.isArray(row.config.plugins)) {
      out.push(...collectCordisRows(row.config.plugins))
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

function collectJsExprPaths(value: unknown, prefix: string, out: string[]): void {
  if (value instanceof CordisJsExpr) {
    out.push(prefix)
    return
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) collectJsExprPaths(value[i], `${prefix}[${i}]`, out)
    return
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) collectJsExprPaths(v, `${prefix}.${k}`, out)
  }
}

function cordisYamlMetadataProblems(doc: unknown, filePath: string): string[] {
  if (!Array.isArray(doc)) return []
  const problems: string[] = []
  const visitEntry = (entry: unknown, entryPath: string): void => {
    if (!isRecord(entry)) return
    for (const field of NON_INTERPOLATED_METADATA_FIELDS) {
      if (field in entry) {
        const paths: string[] = []
        collectJsExprPaths(entry[field], `${entryPath}.${field}`, paths)
        for (const p of paths) problems.push(`${filePath}${p}: !!js is not interpolated in metadata field "${field}"`)
      }
    }
    if ('disabled' in entry) {
      if (entry.disabled instanceof CordisJsExpr) {
        try {
          new Script(`(${entry.disabled.expr})`)
        } catch (err) {
          problems.push(`${filePath}${entryPath}.disabled: !!js expression does not parse: ${err instanceof Error ? err.message : String(err)}`)
        }
      } else {
        const paths: string[] = []
        collectJsExprPaths(entry.disabled, `${entryPath}.disabled`, paths)
        for (const p of paths) problems.push(`${filePath}${p}: nested !!js under disabled is not evaluated`)
      }
    }
    if (Array.isArray(entry.insert)) {
      entry.insert.forEach((child, i) => { visitEntry(child, `${entryPath}.insert[${i}]`) })
    }
    const cfg = entry.config
    if (entry.group === true && Array.isArray(cfg)) {
      cfg.forEach((child, i) => { visitEntry(child, `${entryPath}.config[${i}]`) })
    } else if (isRecord(cfg) && Array.isArray(cfg.plugins)) {
      cfg.plugins.forEach((child, i) => { visitEntry(child, `${entryPath}.config.plugins[${i}]`) })
    }
  }
  doc.forEach((entry, i) => { visitEntry(entry, `[${i}]`) })
  return problems
}

export interface CompositionManifestShape {
  readonly files?: unknown
  readonly exports?: Record<string, unknown>
  readonly dsh?: {
    readonly bundle?: { readonly patch?: unknown }
    readonly client?: unknown
  }
}

/** Security & config red-line bare overrides that must stay locked in `cabinet-core.patch.yml`. */
export const CORE_SECURITY_REDLINE_OVERRIDE_IDS: readonly string[] = [
  'permission',
  'message-feedback',
  'skill-office',
  'cua-runtime',
  'ui-cua',
  'desktop-product-telemetry',
  'product-analytics',
  'session-log-deepseek',
  'session-environment',
  'action-cards',
  'client-ui-action-cards',
  'creation-recommendations',
  'client-ui-creation-recommendations',
  'plugin-recommendations',
  'client-ui-plugin-recommendations',
]

function normalizePatchDecl(patchDecl: unknown): string[] | undefined {
  if (typeof patchDecl === 'string') {
    return patchDecl.trim() === '' ? [] : [patchDecl.trim().replace(/^\.\//, '')]
  }
  if (Array.isArray(patchDecl)) {
    const out: string[] = []
    for (const item of patchDecl) {
      if (typeof item !== 'string' || item.trim() === '') return undefined
      out.push(item.trim().replace(/^\.\//, ''))
    }
    return out
  }
  return undefined
}

/**
 * Every upstream `@deepseek-ai/dsh-agent-preset` row is a model-visible coding preset. A new upstream
 * preset that is neither disabled by a bare bundle override nor explicitly classified would leak into
 * the picker and fall back to an unintended role (BUG-708 preset-chat was exactly this after the 0.3.0
 * upgrade). Derive the set from vendor rows at gate time; never hand-copy it.
 */
export function upstreamPresetCoverageProblems(
  vendorPresetIds: readonly string[],
  disabledBareIds: readonly string[],
): string[] {
  const classified = new Set(disabledBareIds)
  return [...new Set(vendorPresetIds)].filter(id => !classified.has(id)).sort().map(id =>
    `bundle patches: upstream preset "${id}" is not explicitly classified — add a bare disabled override (every non-cabinet upstream preset) after an upgrade`,
  )
}

/**
 * Gate 8: Validate all owned YAML compositions, core closure rules, override ledger, exports, and headless overlay.
 */
export function compositionHygieneProblems(input: {
  yamlFiles: readonly SourceFileInput[]
  vendorBundleYamlFiles?: readonly SourceFileInput[]
  experimentalPackages?: readonly string[]
  patchText?: string
  patchFiles?: readonly SourceFileInput[]
  headlessText: string
  shippedHeadlessText?: string
  packageManifest: CompositionManifestShape
  productDocText: string
  packageDir: string
  upstreamDocText?: string
}): string[] {
  const {
    yamlFiles,
    vendorBundleYamlFiles,
    experimentalPackages,
    patchText,
    patchFiles,
    headlessText,
    shippedHeadlessText,
    packageManifest,
    productDocText,
    packageDir,
    upstreamDocText,
  } = input
  const effectivePatchFiles: readonly SourceFileInput[] = patchFiles
    ?? (patchText !== undefined ? [{ path: 'cordis.patch.yml', text: patchText }] : [])
  const problems: string[] = []
  for (const file of yamlFiles) {
    try {
      const parsedWithMarkers = parseCordisYamlWithJsMarkers(file.text)
      problems.push(...cordisYamlMetadataProblems(parsedWithMarkers, file.path))
    } catch (error) {
      problems.push(`${file.path}: YAML parse error (${String(error)})`)
    }
  }

  const forbiddenPackages = new Set([...FORBIDDEN_CORE_PACKAGES, ...(experimentalPackages ?? [])])
  const checkForbiddenRows = (label: string, rows: unknown): void => {
    const reported = new Set<string>()
    for (const row of collectCordisRows(rows)) {
      if (typeof row.name === 'string' && forbiddenPackages.has(row.name) && !reported.has(row.name)) {
        reported.add(row.name)
        problems.push(`${label}: must not hardcode non-closure or host-managed package "${row.name}"`)
      }
    }
  }
  const parsedPatchDocs: { readonly path: string; readonly rows: unknown[] }[] = []
  for (const pf of effectivePatchFiles) {
    try {
      const parsed = parseCordisYaml(pf.text)
      checkForbiddenRows(pf.path, parsed)
      if (Array.isArray(parsed)) parsedPatchDocs.push({ path: pf.path, rows: parsed as unknown[] })
    } catch { /* YAML parse errors are surfaced by the yamlFiles loop */ }
  }

  if (patchFiles !== undefined || packageManifest.dsh?.bundle !== undefined) {
    const decls = normalizePatchDecl(packageManifest.dsh?.bundle?.patch)
    if (decls === undefined || decls.length === 0) {
      problems.push('package.json: dsh.bundle.patch must be a non-empty string or non-empty string[]')
    } else {
      const declaredFiles = Array.isArray(packageManifest.files)
        ? packageManifest.files.filter((f): f is string => typeof f === 'string').map(f => f.replace(/^\.\//, '').replace(/\/+$/, ''))
        : undefined
      const exportsMap = packageManifest.exports ?? {}
      for (const rel of decls) {
        if (!existsSync(join(packageDir, rel))) {
          problems.push(`package.json dsh.bundle.patch target "${rel}" is missing under ${packageDir}`)
        }
        if (declaredFiles !== undefined) {
          const covered = declaredFiles.some(root => rel === root || rel.startsWith(`${root}/`))
          if (!covered) {
            problems.push(`package.json files[] must include bundle patch "${rel}"`)
          }
        }
        if (!(`./${rel}` in exportsMap)) {
          problems.push(`package.json exports must expose "./${rel}"`)
        }
      }
    }
  }

  let vendorIds: Set<string> | undefined
  let vendorPresetIds: Set<string> | undefined
  if (vendorBundleYamlFiles !== undefined && vendorBundleYamlFiles.length > 0) {
    vendorIds = new Set()
    vendorPresetIds = new Set()
    for (const file of vendorBundleYamlFiles) {
      try {
        for (const row of collectCordisRows(parseCordisYaml(file.text))) {
          if (typeof row.id === 'string') vendorIds.add(row.id)
          if (typeof row.id === 'string' && row.id.startsWith('preset-') && row.name === '@deepseek-ai/dsh-agent-preset') {
            vendorPresetIds.add(row.id)
          }
        }
      } catch { /* vendor YAML errors are outside repo control */ }
    }
  }

  let headlessRows: unknown
  try {
    headlessRows = parseCordisYaml(headlessText)
    checkForbiddenRows('headless.patch.yml', headlessRows)
    const disablesRoster = Array.isArray(headlessRows)
      && headlessRows.some(r => isRecord(r) && r.id === 'cabinet-roster' && r.disabled === true)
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

  try {
    if (parsedPatchDocs.length > 0) {
      const patchRows: unknown[] = []
      const bareIds = new Set<string>()
      const bareOwner = new Map<string, string>()
      const disabledBareIds = new Set<string>()
      for (const doc of parsedPatchDocs) {
        for (const row of doc.rows) {
          patchRows.push(row)
          if (isRecord(row) && typeof row.id === 'string' && !('insert' in row)) {
            if (bareOwner.has(row.id)) {
              problems.push(`${doc.path}: duplicate bare vendor override "${row.id}" already declared in ${bareOwner.get(row.id)}`)
              continue
            }
            bareOwner.set(row.id, doc.path)
            bareIds.add(row.id)
            if (row.disabled === true) disabledBareIds.add(row.id)
            if (!productDocText.includes(`\`${row.id}\``)) {
              problems.push(`${doc.path}: bare vendor override "${row.id}" is missing from docs/contracts/product.md override ledger`)
            }
            if (vendorIds !== undefined && !vendorIds.has(row.id)) {
              problems.push(`${doc.path}: bare vendor override "${row.id}" does not exist in vendor/dsh bundles — upstream rename or typo would silently fail to apply`)
            }
          }
        }
      }
      if (vendorPresetIds !== undefined) {
        problems.push(...upstreamPresetCoverageProblems([...vendorPresetIds], [...disabledBareIds]))
      }
      for (const match of productDocText.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gm)) {
        const ledgerId = match[1]
        if (ledgerId !== undefined && !bareIds.has(ledgerId)) {
          problems.push(`docs/contracts/product.md: override ledger row "${ledgerId}" does not match any bare override in bundle patches`)
        }
      }
      if (upstreamDocText !== undefined) {
        const countMatch = /(\d+)\s*条裸\s*`?- id:`?/.exec(upstreamDocText)
        const patchLabel = effectivePatchFiles.length === 1
          ? basename(effectivePatchFiles[0]?.path ?? 'cordis.patch.yml')
          : 'bundle patches (patches/*.patch.yml)'
        if (countMatch !== null && Number(countMatch[1]) !== bareIds.size) {
          problems.push(`vendor/UPSTREAM.md: declares ${countMatch[1]} bare overrides, but ${patchLabel} has ${bareIds.size}`)
        }
      }
      const inserted = patchRows.flatMap(r => (isRecord(r) && Array.isArray(r.insert) ? (r.insert as unknown[]) : []))
      const exportsMap = packageManifest.exports ?? {}
      for (const row of inserted) {
        if (isRecord(row) && typeof row.name === 'string' && row.name.startsWith('dsh-smart-assistant/')) {
          const key = `./${row.name.slice('dsh-smart-assistant/'.length)}`
          if (!(key in exportsMap)) {
            problems.push(`bundle patches: references "${row.name}" which is missing from package.json exports["${key}"]`)
          }
        }
      }

      const findRow = (rows: readonly Record<string, unknown>[], id: string): Record<string, unknown> | undefined =>
        rows.find(r => r.id === id)
      const allPatchRows = collectCordisRows(patchRows)
      const generalPreset = findRow(allPatchRows, 'preset-cabinet-general')
      if (generalPreset !== undefined && Array.isArray(headlessRows)) {
        const presetCfg = isRecord(generalPreset.config) ? generalPreset.config : undefined
        const presetPlugins = collectCordisRows(presetCfg?.plugins)
        const allHeadlessRows = collectCordisRows(headlessRows)
        const presetReg = findRow(allHeadlessRows, 'agent-preset-registry')
        const presetRegDefault = isRecord(presetReg?.config) ? presetReg.config.default : undefined
        if (presetRegDefault !== 'cabinet-general') {
          problems.push('headless overlay: must set `agent-preset-registry` `default: cabinet-general` matching `preset-cabinet-general`')
        }
        const rowConfig = (row: Record<string, unknown> | undefined): Record<string, unknown> | undefined =>
          (isRecord(row?.config) ? row.config : undefined)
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
        for (const removedId of HEADLESS_CODING_ROWS) {
          const presetHasIt = presetPlugins.some(r => r.id === removedId && r.disabled !== true)
          if (!presetHasIt && !allHeadlessRows.some(r => r.id === removedId && r.disabled === true)) {
            problems.push(`headless overlay: must disable "${removedId}" to match preset-cabinet-general`)
          }
        }

        // Cross-tier persona single-source (see PERSONA_SHARED_RULE_PREFIX).
        const personaRules: { label: string; rule: string | undefined }[] = []
        for (const row of allPatchRows) {
          if (typeof row.id !== 'string' || !row.id.startsWith('preset-cabinet-')) continue
          const plugins = isRecord(row.config) && Array.isArray(row.config.plugins) ? row.config.plugins : undefined
          const personaRow = findRow(collectCordisRows(plugins), 'persona')
          const personaPrefix = isRecord(personaRow?.config) ? personaRow.config.prefix : undefined
          if (typeof personaPrefix === 'string') {
            personaRules.push({ label: row.id, rule: personaSharedRule(personaPrefix) })
          }
        }
        personaRules.push({
          label: 'headless system-prompt',
          rule: typeof headlessPrefix === 'string' ? personaSharedRule(headlessPrefix) : undefined,
        })
        const carryingRule = personaRules.filter(entry => entry.rule !== undefined)
        if (carryingRule.length > 0) {
          const missingRule = personaRules.filter(entry => entry.rule === undefined).map(entry => entry.label)
          if (missingRule.length > 0) {
            problems.push(
              `persona shared rule "${PERSONA_SHARED_RULE_PREFIX}" is missing from ${missingRule.join(', ')} `
              + '— keep the closing honesty rule identical across 3 tiers + headless',
            )
          }
          if (new Set(carryingRule.map(entry => entry.rule)).size > 1) {
            problems.push(
              `persona shared rule "${PERSONA_SHARED_RULE_PREFIX}" has drifted across tiers `
              + '— one editable source or byte-identical text required',
            )
          }
        }
      }
      if (vendorIds !== undefined && Array.isArray(headlessRows)) {
        for (const row of headlessRows) {
          if (
            isRecord(row)
            && !('insert' in row)
            && typeof row.id === 'string'
            && row.id !== 'cabinet-roster'
            && row.id !== 'cabinet-host'
            && !vendorIds.has(row.id)
          ) {
            problems.push(`headless overlay: override id "${row.id}" does not exist in vendor/dsh bundles`)
          }
        }
      }
      const hostPlaneActiveIds = new Set<string>()
      for (const row of patchRows) {
        if (!isRecord(row)) continue
        const items: unknown[] = Array.isArray(row.insert) ? row.insert : [row]
        for (const item of items) {
          if (!isRecord(item) || typeof item.id !== 'string') continue
          if (item.id.startsWith('preset-cabinet-') || item.disabled === true) continue
          hostPlaneActiveIds.add(item.id)
        }
      }
      for (const row of allPatchRows) {
        if (typeof row.id === 'string' && row.id.startsWith('preset-cabinet-')) {
          const cfg = isRecord(row.config) ? row.config : undefined
          for (const pluginRow of collectCordisRows(cfg?.plugins)) {
            if (typeof pluginRow.id === 'string' && typeof pluginRow.name === 'string' && hostPlaneActiveIds.has(pluginRow.id)) {
              problems.push(`bundle patches#${row.id}: preset plugin row "${pluginRow.id}" collides with active host-plane row`)
            }
          }
        }
      }
    }
  } catch { /* reported above */ }

  const exportsObj = packageManifest.exports ?? {}
  const shipsClient = typeof exportsObj === 'object' && './client' in exportsObj
  const declaresClient = packageManifest.dsh?.client !== undefined
  if (shipsClient && !declaresClient) {
    problems.push('package.json: exports "./client" but declares no dsh.client block')
  } else if (!shipsClient && declaresClient) {
    problems.push('package.json: declares dsh.client but exports no "./client" entry')
  }

  for (const [key, entry] of Object.entries(exportsObj)) {
    if (key.includes('*')) continue
    const targets = typeof entry === 'string'
      ? [entry]
      : (isRecord(entry) ? Object.values(entry).filter((v): v is string => typeof v === 'string') : [])
    for (const rel of targets) {
      if (!existsSync(join(packageDir, rel))) {
        problems.push(`package.json exports["${key}"] points at missing target ${rel} — run \`pnpm build\``)
      }
    }
  }

  return problems
}

function validateSinglePackDir(repoRoot: string, cliPath: string, dir: string): string[] {
  const res = spawnSync(
    process.execPath,
    ['--import', 'tsx/esm', cliPath, 'validate', '--json', dir],
    {
      cwd: repoRoot,
      env: { ...process.env, TSX_TSCONFIG_PATH: 'tsconfig.tsx.json' },
      encoding: 'utf8',
    },
  )
  const raw = (res.stdout ?? '').trim()
  if (raw === '') {
    const errOut = (res.stderr ?? '').trim() || `exit ${String(res.status)}`
    return [`blueprint pack validator failed to run for ${dir} (${errOut}) — run \`pnpm cabinet:validate\` to diagnose`]
  }
  try {
    const report = JSON.parse(raw) as { ok?: boolean; errors?: string[] }
    if (report.ok === true) return []
    const errs = Array.isArray(report.errors) && report.errors.length > 0
      ? report.errors
      : [`blueprint pack validation returned ok=false (exit ${String(res.status)})`]
    return errs.map(e => `blueprint pack (${dir}): ${e} — fix in pack.yaml / advisors/<id>/seat.yaml and verify with \`pnpm cabinet:validate\``)
  } catch {
    return [`blueprint pack validator produced non-JSON output for ${dir} — run \`pnpm cabinet:validate\` to inspect`]
  }
}

/**
 * Gate 8b (RE-02 Fitness Function): Validate all shipped blueprint packs under `packs/`
 * (requiring `executive-cabinet` at minimum) via the single-source-of-truth `cabinet-core`
 * validator (`tools/maintenance/cabinet-cli.ts`) — zero shadow schema.
 */
export function blueprintPackIntegrityProblems(input: {
  repoRoot: string
  packDir?: string
  packsRoot?: string
}): string[] {
  const { repoRoot, packDir, packsRoot } = input
  const cliPath = join(repoRoot, 'tools', 'maintenance', 'cabinet-cli.ts')
  if (!existsSync(cliPath)) {
    return [`blueprint pack validator CLI missing at ${cliPath}`]
  }
  if (packDir !== undefined) {
    if (!existsSync(packDir)) {
      return [`blueprint pack missing at ${packDir} — restore packages/dsh-smart-assistant/packs/executive-cabinet/`]
    }
    return validateSinglePackDir(repoRoot, cliPath, packDir)
  }
  if (packsRoot === undefined || !existsSync(packsRoot)) {
    return [`blueprint packs root missing at ${String(packsRoot)} — restore packages/dsh-smart-assistant/packs/executive-cabinet/`]
  }
  const defaultPack = join(packsRoot, 'executive-cabinet')
  if (!existsSync(defaultPack)) {
    return [`default blueprint pack missing at ${defaultPack} — restore packages/dsh-smart-assistant/packs/executive-cabinet/`]
  }
  const packDirs = readdirSync(packsRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => join(packsRoot, entry.name))
    .sort()
  if (packDirs.length === 0) {
    return [`no blueprint pack directories found under ${packsRoot}`]
  }
  const problems: string[] = []
  for (const dir of packDirs) {
    problems.push(...validateSinglePackDir(repoRoot, cliPath, dir))
  }
  return problems
}

const SLOTS_MODULE_SPECIFIER = '@deepseek-ai/dsh-client-ui-slots'
/** DSH 0.3.0 moves the dynamic slot package's `declare module` target to its `/client` subpath. */
const SLOTS_MODULE_SPECIFIER_CLIENT = '@deepseek-ai/dsh-client-ui-slots/client'

function extractDeclaredSlotKeys(filePath: string, text: string): string[] {
  if (!/\binterface\s+SlotMap\b/.test(text)) return []
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const keys: string[] = []
  const collectMembers = (iface: ts.InterfaceDeclaration): void => {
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
      && (stmt.name.text === SLOTS_MODULE_SPECIFIER || stmt.name.text === SLOTS_MODULE_SPECIFIER_CLIENT)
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

interface ClientSlotTarget {
  readonly key: string
  readonly line: number
}

export function extractClientSlotTargets(filePath: string, text: string): ClientSlotTarget[] {
  if (!/\.(?:register|registerFactory|inject)\s*\(/.test(text)) return []
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const targets: ClientSlotTarget[] = []
  const tupleArraySlotNames = new Map<string, ClientSlotTarget[]>()

  const collectTupleArrays = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.initializer !== undefined
      && ts.isArrayLiteralExpression(node.initializer)
    ) {
      const entries: ClientSlotTarget[] = []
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

  const visit = (node: ts.Node): void => {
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
 * `packages/dsh-smart-assistant/src/client/` must exist in upstream `SlotMap` declarations.
 */
export function clientSlotTargetProblems(input: {
  clientSources: readonly SourceFileInput[]
  vendorSlotSources: readonly SourceFileInput[]
}): string[] {
  const { clientSources, vendorSlotSources } = input
  const declared = new Set<string>()
  for (const file of [...vendorSlotSources, ...clientSources]) {
    for (const key of extractDeclaredSlotKeys(file.path, file.text)) declared.add(key)
  }
  if (declared.size === 0) {
    return ['Gate 8c: zero SlotMap keys discovered in vendor/dsh/packages/client/ — verify vendor/dsh submodule is initialized']
  }
  const problems: string[] = []
  const seen = new Set<string>()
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

const ALLOWED_BRITTLE_CSS_SELECTORS = new Map<string, ReadonlySet<string>>([
  ['packages/dsh-smart-assistant/src/client/board/brand-and-home.tsx', new Set(['[class*="railMark"]'])],
])

/**
 * Extract all `--dsw-*` CSS variables declared in vendor DSH styles/themes.
 */
export function extractDefinedDswTokens(vendorThemeSources: readonly SourceFileInput[]): Set<string> {
  const definedTokens = new Set<string>()
  for (const file of vendorThemeSources) {
    for (const m of file.text.matchAll(/(--dsw-[a-z0-9-]+)\s*:/g)) {
      if (m[1]) definedTokens.add(m[1])
    }
    for (const m of file.text.matchAll(/name:\s*['"](--dsw-[a-z0-9-]+)['"]/g)) {
      if (m[1]) definedTokens.add(m[1])
    }
  }
  return definedTokens
}

/**
 * Extract all `--dsw-*` CSS variables referenced across client `.ts` / `.tsx` / `.css` sources.
 */
export function extractReferencedDswTokens(clientSources: readonly SourceFileInput[]): Map<string, string[]> {
  const byToken = new Map<string, Set<string>>()
  for (const file of clientSources) {
    const code = stripCodeComments(file.text, file.path)
    const norm = file.path.replaceAll('\\', '/')
    for (const m of code.matchAll(/--dsw-[a-z0-9-]+/g)) {
      const tok = m[0]
      let files = byToken.get(tok)
      if (files === undefined) {
        files = new Set<string>()
        byToken.set(tok, files)
      }
      files.add(norm)
    }
  }
  return new Map([...byToken.entries()].map(([k, v]) => [k, [...v].sort()]))
}

/**
 * Gate 8d: Reconcile all `--dsw-*` theme tokens referenced in `src/client/` against vendor DSH
 * CSS/Theme definitions (`BUG-463`/`BUG-487`), and ban new fragile `[class*="..."]` CSS-module selectors.
 */
export function clientStyleTokenProblems(input: {
  clientSources: readonly SourceFileInput[]
  vendorThemeSources: readonly SourceFileInput[]
}): string[] {
  const { clientSources, vendorThemeSources } = input
  const definedTokens = extractDefinedDswTokens(vendorThemeSources)
  if (definedTokens.size === 0) {
    return ['Gate 8d: zero --dsw-* theme tokens discovered in vendor/dsh — verify vendor/dsh submodule is initialized']
  }
  const problems: string[] = []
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

/**
 * Gate 8e: Enforce core/shell override separation and keep `power-user.overlay.yml` strictly confined
 * to toggling zero-config UI rows declared in `executive-shell.patch.yml` (never weakening security
 * red-lines or wiping upstream `config:` blocks).
 */
export function powerUserOverlaySafetyProblems(input: {
  readonly overlayFile: SourceFileInput
  readonly corePatchText: string
  readonly shellPatchText: string
}): string[] {
  const { overlayFile, corePatchText, shellPatchText } = input
  const problems: string[] = []
  let coreRows: unknown
  let shellRows: unknown
  let overlayRows: unknown
  try { coreRows = parseCordisYaml(corePatchText) } catch (err) {
    return [`cabinet-core.patch.yml: YAML parse error (${String(err)})`]
  }
  try { shellRows = parseCordisYaml(shellPatchText) } catch (err) {
    return [`executive-shell.patch.yml: YAML parse error (${String(err)})`]
  }
  try { overlayRows = parseCordisYaml(overlayFile.text) } catch (err) {
    return [`${overlayFile.path}: YAML parse error (${String(err)})`]
  }
  if (!Array.isArray(coreRows)) return ['cabinet-core.patch.yml: root document must be a YAML sequence']
  if (!Array.isArray(shellRows)) return ['executive-shell.patch.yml: root document must be a YAML sequence']
  if (!Array.isArray(overlayRows)) return [`${overlayFile.path}: root document must be a YAML sequence`]

  const redlineSet = new Set(CORE_SECURITY_REDLINE_OVERRIDE_IDS)
  const coreBareMap = new Map<string, Record<string, unknown>>()
  for (const row of coreRows) {
    if (isRecord(row) && typeof row.id === 'string' && !('insert' in row)) {
      coreBareMap.set(row.id, row)
    }
  }
  for (const redId of CORE_SECURITY_REDLINE_OVERRIDE_IDS) {
    const coreRow = coreBareMap.get(redId)
    if (coreRow === undefined || coreRow.disabled !== true) {
      problems.push(`cabinet-core.patch.yml: missing mandatory disabled security red-line override "${redId}"`)
    }
  }

  const shellIds = new Set<string>()
  for (const row of shellRows) {
    if (!isRecord(row)) continue
    if ('insert' in row) {
      problems.push('executive-shell.patch.yml: must not insert plugins (only bare UI overrides belong here)')
      continue
    }
    if (typeof row.id === 'string') {
      if (redlineSet.has(row.id)) {
        problems.push(`executive-shell.patch.yml: must not declare core security red-line "${row.id}"`)
      }
      if ('config' in row) {
        problems.push(`executive-shell.patch.yml: bare override "${row.id}" must stay zero-config`)
      }
      shellIds.add(row.id)
    }
  }

  for (const row of overlayRows) {
    if (!isRecord(row)) {
      problems.push(`${overlayFile.path}: every entry must be a YAML mapping`)
      continue
    }
    if ('insert' in row) {
      problems.push(`${overlayFile.path}: must not declare - insert: blocks (only re-enable executive-shell rows)`)
      continue
    }
    if (typeof row.id !== 'string' || row.id.trim() === '') {
      problems.push(`${overlayFile.path}: every row must declare a string id`)
      continue
    }
    if (row.id === 'ui-sidebar') {
      problems.push(`${overlayFile.path}: must never override ui-sidebar`)
    } else if (redlineSet.has(row.id)) {
      problems.push(`${overlayFile.path}: cannot override core security red-line "${row.id}"`)
    } else if (!shellIds.has(row.id)) {
      problems.push(`${overlayFile.path}: target "${row.id}" is not declared in executive-shell.patch.yml`)
    }
    if ('config' in row) {
      problems.push(`${overlayFile.path}: row "${row.id}" must not declare config: (bare config replaces entire upstream block)`)
    }
    if (row.disabled !== false) {
      problems.push(`${overlayFile.path}: row "${row.id}" must set disabled: false`)
    }
  }
  return problems
}

/**
 * Gate 8f: Ensure `docs/reference/customization-atlas.generated.md` exists and matches the exact
 * deterministic output of `renderCustomizationAtlas(repoRoot)` (`pnpm docs:atlas`).
 */
export function customizationAtlasFreshnessProblems(input: {
  readonly actualText: string | undefined
  readonly expectedText: string
  readonly atlasRelPath?: string
}): string[] {
  const { actualText, expectedText, atlasRelPath = 'docs/reference/customization-atlas.generated.md' } = input
  if (actualText === undefined) {
    return [`${atlasRelPath}: missing generated Customization Atlas — run \`pnpm docs:atlas\``]
  }
  if (actualText !== expectedText) {
    return [`${atlasRelPath}: drifted from source/schema/patch truth — run \`pnpm docs:atlas\` to regenerate`]
  }
  return []
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
