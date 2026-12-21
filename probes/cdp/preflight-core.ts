/**
 * Pure extraction rules for the web preflight's Remote-namespace and boot-theme checks.
 */
import { asRecord } from './probe-utils.ts'

export interface ThemeBootInspection {
  readonly preference: string | null
  readonly followsBrowser: boolean
  readonly problems: string[]
}

export interface LocaleSettingsInspection {
  readonly preference: string | null
  readonly basePreference: string | null
  readonly userPreference: string | null
  readonly overriddenFromBase: boolean
  readonly problems: string[]
}

export interface RemoteNamespaceInspection {
  readonly namespaces: string[]
  readonly declared: string[]
  readonly problems: string[]
}

export interface PluginInventoryInactiveEntry {
  readonly entryId: string
  readonly moduleName: string
  readonly fiberPhase: string | null
  readonly diagnostic?: string
}

export interface BrokenPresetSummary {
  readonly id: string
  readonly broken: string
}

export interface PluginInventoryInspection {
  readonly totalEntries: number
  readonly activeCount: number
  readonly inactiveEnabled: PluginInventoryInactiveEntry[]
  readonly brokenPresets: BrokenPresetSummary[]
  readonly problems: string[]
}

/**
 * Boot theme contract carried by the served index: the appearance the Host
 * decided for this document, and whether first paint can follow the browser's
 * scheme at all. `preference === 'system'` is the only value that listens to
 * `prefers-color-scheme`; every other value locks one palette.
 */
export function inspectThemeBoot(html: string): ThemeBootInspection {
  const text = html
  const problems: string[] = []
  const preference = /const preference = "(light|dark|system)"/.exec(text)?.[1] ?? null
  if (preference === null) {
    const declared = /const preference = "([^"]*)"/.exec(text)?.[1]
    problems.push(declared === undefined
      ? 'boot theme: the index carries no `const preference = "…"` — the theme bootstrap contract changed'
      : `boot theme: unknown preference "${declared}" — expected light, dark, or system`)
  }
  const bootStyle = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    .map(match => match[1] ?? '')
    .find(css => css.includes('--dsh-boot-bg'))
  if (bootStyle === undefined) {
    problems.push('boot theme: the index carries no boot style (--dsh-boot-bg) — cannot prove which palette first paint uses')
  } else {
    const media = /@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/.test(bootStyle)
    if (preference === 'system' && !media) {
      problems.push('boot theme: preference is system but the boot style carries no @media(prefers-color-scheme:dark) — the page would paint one palette only')
    }
    if (preference !== null && preference !== 'system' && media) {
      problems.push(`boot theme: preference is ${preference} but the boot style still carries the dark media query — the fixed palette and the bootstrap disagree`)
    }
  }
  return { preference, followsBrowser: preference === 'system', problems }
}

/**
 * Distinct Remote namespaces from the generated remotes bundle.
 */
export function remoteNamespacesFromBundle(text: string): string[] {
  const namespaces = new Set<string>()
  for (const match of text.matchAll(/"([A-Za-z][A-Za-z0-9]*)\/[A-Za-z0-9_.-]+"\s*:\s*\{/g)) {
    const ns = match[1]
    if (ns !== undefined) namespaces.add(ns)
  }
  return [...namespaces].sort()
}

/**
 * Remote namespaces this package's client bundle injects.
 */
export function declaredRemoteNamespaces(bundleTexts: readonly string[]): string[] {
  const declared = new Set<string>()
  for (const text of bundleTexts) {
    const literal = /const inject = \[([\s\S]*?)\]/.exec(text)?.[1]
    if (literal === undefined) continue
    for (const match of literal.matchAll(/["']remote\.([A-Za-z0-9_]+)["']/g)) {
      const ns = match[1]
      if (ns !== undefined) declared.add(ns)
    }
  }
  return [...declared].sort()
}

/**
 * Validate every declared `remote.<ns>` against the served Remote manifest.
 */
export function inspectRemoteNamespaces({
  manifestText,
  bundleTexts,
}: {
  readonly manifestText: string
  readonly bundleTexts: readonly string[]
}): RemoteNamespaceInspection {
  const namespaces = remoteNamespacesFromBundle(manifestText)
  const declared = declaredRemoteNamespaces(bundleTexts)
  const problems: string[] = []
  if (namespaces.length === 0) {
    problems.push('Remote manifest: parsed 0 namespaces from the remotes bundle — extraction shape changed')
  }
  for (const namespace of declared) {
    if (namespaces.length > 0 && !namespaces.includes(namespace)) {
      problems.push(`our bundle injects remote.${namespace}, but the Remote manifest has no such namespace — this entry will stay pending in the browser`)
    }
  }
  return { namespaces, declared, problems }
}

/**
 * Validate a live `pluginInventory/list` snapshot from DSH 0.2.2 (`@deepseek-ai/dsh-host-plugin-inventory`):
 * - every required entry id (e.g. `cabinet-host`, `cabinet-roster`) must be enabled with `fiberPhase === 'active'`;
 * - any enabled entry with `fiberPhase === 'failed'` or `'pending'` is reported with its diagnostic;
 * - any `agentPresets` group with a non-empty `broken` diagnostic is reported.
 */
export function inspectPluginInventory(
  snapshot: unknown,
  requiredIds: readonly string[] = ['cabinet-host', 'cabinet-roster'],
): PluginInventoryInspection {
  const problems: string[] = []
  const inactiveEnabled: PluginInventoryInactiveEntry[] = []
  const brokenPresets: BrokenPresetSummary[] = []
  const snapObj = asRecord(snapshot)
  if (snapObj === undefined || !Array.isArray(snapObj.entries)) {
    return {
      totalEntries: 0,
      activeCount: 0,
      inactiveEnabled,
      brokenPresets,
      problems: ['pluginInventory/list: malformed snapshot (missing entries array)'],
    }
  }
  const entries = snapObj.entries
  let activeCount = 0
  const byId = new Map<string, {
    readonly entryId: string
    readonly moduleName: string
    readonly enabled: boolean
    readonly fiberPhase: string | null
    readonly diagnostic?: string
  }>()
  for (const rawItem of entries) {
    const raw = asRecord(rawItem)
    if (raw === undefined) continue
    const entryId = typeof raw.entryId === 'string' ? raw.entryId : ''
    const moduleName = typeof raw.moduleName === 'string' ? raw.moduleName : ''
    const enabled = raw.enabled === true
    const fiberPhase = typeof raw.fiberPhase === 'string' ? raw.fiberPhase : null
    const diagnostic = typeof raw.diagnostic === 'string' && raw.diagnostic.trim() !== '' ? raw.diagnostic.trim() : undefined
    const row = { entryId, moduleName, enabled, fiberPhase, ...(diagnostic !== undefined ? { diagnostic } : {}) }
    if (entryId !== '') byId.set(entryId, row)
    if (fiberPhase === 'active') activeCount += 1
    if (enabled && fiberPhase !== 'active') {
      inactiveEnabled.push({ entryId, moduleName, fiberPhase, ...(diagnostic !== undefined ? { diagnostic } : {}) })
      if (fiberPhase === 'failed') {
        problems.push(`pluginInventory: enabled entry "${entryId || moduleName}" failed (${diagnostic ?? 'no diagnostic'})`)
      }
    }
  }
  for (const reqId of requiredIds) {
    const found = byId.get(reqId)
      ?? [...byId.values()].find(e => e.entryId.endsWith(`:${reqId}`) || e.entryId.endsWith(`/${reqId}`) || e.moduleName === reqId)
    if (found === undefined) {
      const sample = [...byId.values()].slice(0, 6).map(e => `${e.entryId}(${e.moduleName})`).join(', ')
      problems.push(`pluginInventory: required entry "${reqId}" is missing from Loader entries (total=${entries.length}, sample=[${sample}])`)
    } else if (!found.enabled) {
      problems.push(`pluginInventory: required entry "${reqId}" is disabled`)
    } else if (found.fiberPhase !== 'active') {
      problems.push(`pluginInventory: required entry "${reqId}" is ${String(found.fiberPhase)} (expected active)${found.diagnostic ? ` — ${found.diagnostic}` : ''}`)
    }
  }
  if (Array.isArray(snapObj.agentPresets)) {
    for (const rawGroup of snapObj.agentPresets) {
      const group = asRecord(rawGroup)
      if (group === undefined) continue
      const id = typeof group.id === 'string' ? group.id : ''
      const broken = group.broken
      if (typeof broken === 'string' && broken.trim() !== '') {
        brokenPresets.push({ id, broken: broken.trim() })
        problems.push(`pluginInventory: agent preset "${id}" is broken (${broken.trim()})`)
      }
    }
  }
  return { totalEntries: entries.length, activeCount, inactiveEnabled, brokenPresets, problems }
}

function readPreferenceField(obj: unknown): string | null {
  const rec = asRecord(obj)
  const raw = rec?.preference
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null
}

/**
 * Extract effective/base/user locale preferences from a `settings/describe` snapshot
 * so `webui-preflight` and `start.sh` surface silent profile overrides (e.g. `en` overriding `zh`).
 */
export function inspectLocaleSettings(snapshot: unknown): LocaleSettingsInspection {
  const snapObj = asRecord(snapshot)
  if (snapObj === undefined || !Array.isArray(snapObj.namespaces)) {
    return {
      preference: null,
      basePreference: null,
      userPreference: null,
      overriddenFromBase: false,
      problems: ['settings/describe: malformed snapshot (missing namespaces array)'],
    }
  }
  const localeNs = snapObj.namespaces
    .map(item => asRecord(item))
    .find(ns => ns?.ns === 'locale')
  if (localeNs === undefined) {
    return {
      preference: null,
      basePreference: null,
      userPreference: null,
      overriddenFromBase: false,
      problems: ['settings/describe: missing locale namespace'],
    }
  }
  const preference = readPreferenceField(localeNs.value)
  const basePreference = readPreferenceField(localeNs.base)
  const userPreference = readPreferenceField(localeNs.user)
  const overriddenFromBase = basePreference !== null && userPreference !== null && userPreference !== basePreference
  return { preference, basePreference, userPreference, overriddenFromBase, problems: [] }
}
