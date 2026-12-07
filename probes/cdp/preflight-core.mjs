/**
 * Pure extraction rules for the web preflight's Remote-namespace and boot-theme checks.
 */

/**
 * Boot theme contract carried by the served index: the appearance the Host
 * decided for this document, and whether first paint can follow the browser's
 * scheme at all. `preference === 'system'` is the only value that listens to
 * `prefers-color-scheme`; every other value locks one palette.
 * @param {string} html - the served index document.
 * @returns {{ preference: string | null, followsBrowser: boolean, problems: string[] }}
 */
export function inspectThemeBoot(html) {
  const text = String(html)
  const problems = []
  const preference = /const preference = "(light|dark|system)"/.exec(text)?.[1] ?? null
  if (preference === null) {
    const declared = /const preference = "([^"]*)"/.exec(text)?.[1]
    problems.push(declared === undefined
      ? 'boot theme: the index carries no `const preference = "…"` — the theme bootstrap contract changed'
      : `boot theme: unknown preference "${declared}" — expected light, dark, or system`)
  }
  const bootStyle = [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    .map(match => match[1])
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
 * @param {string} text - the served remotes client bundle.
 * @returns {string[]} distinct namespace prefixes, sorted.
 */
export function remoteNamespacesFromBundle(text) {
  const namespaces = new Set()
  for (const match of String(text).matchAll(/"([A-Za-z][A-Za-z0-9]*)\/[A-Za-z0-9_.-]+"\s*:\s*\{/g)) {
    namespaces.add(match[1])
  }
  return [...namespaces].sort()
}

/**
 * Remote namespaces this package's client bundle injects.
 * @param {string[]} bundleTexts - served client bundles belonging to this package.
 * @returns {string[]} distinct `remote.<ns>` suffixes, sorted.
 */
export function declaredRemoteNamespaces(bundleTexts) {
  const declared = new Set()
  for (const text of bundleTexts) {
    const literal = /const inject = \[([\s\S]*?)\]/.exec(String(text))?.[1]
    if (literal === undefined) continue
    for (const match of literal.matchAll(/["']remote\.([A-Za-z0-9_]+)["']/g)) declared.add(match[1])
  }
  return [...declared].sort()
}

/**
 * Validate every declared `remote.<ns>` against the served Remote manifest.
 * @param {{ manifestText: string, bundleTexts: string[] }} input
 * @returns {{ namespaces: string[], declared: string[], problems: string[] }}
 */
export function inspectRemoteNamespaces({ manifestText, bundleTexts }) {
  const namespaces = remoteNamespacesFromBundle(manifestText)
  const declared = declaredRemoteNamespaces(bundleTexts)
  const problems = []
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
 * @param {unknown} snapshot
 * @param {readonly string[]} [requiredIds]
 * @returns {{ totalEntries: number, activeCount: number, inactiveEnabled: Array<{ entryId: string, moduleName: string, fiberPhase: string | null, diagnostic?: string }>, brokenPresets: Array<{ id: string, broken: string }>, problems: string[] }}
 */
export function inspectPluginInventory(snapshot, requiredIds = ['cabinet-host', 'cabinet-roster']) {
  const problems = []
  /** @type {Array<{ entryId: string, moduleName: string, fiberPhase: string | null, diagnostic?: string }>} */
  const inactiveEnabled = []
  /** @type {Array<{ id: string, broken: string }>} */
  const brokenPresets = []
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(/** @type {{ entries?: unknown }} */ (snapshot).entries)) {
    return {
      totalEntries: 0,
      activeCount: 0,
      inactiveEnabled,
      brokenPresets,
      problems: ['pluginInventory/list: malformed snapshot (missing entries array)'],
    }
  }
  const entries = /** @type {Array<{ entryId?: unknown, moduleName?: unknown, enabled?: unknown, fiberPhase?: unknown, diagnostic?: unknown }>} */ (
    /** @type {{ entries: unknown[] }} */ (snapshot).entries
  )
  let activeCount = 0
  /** @type {Map<string, { entryId: string, moduleName: string, enabled: boolean, fiberPhase: string | null, diagnostic?: string }>} */
  const byId = new Map()
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue
    const entryId = String(raw.entryId ?? '')
    const moduleName = String(raw.moduleName ?? '')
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
  const presets = /** @type {{ agentPresets?: unknown }} */ (snapshot).agentPresets
  if (Array.isArray(presets)) {
    for (const group of presets) {
      if (!group || typeof group !== 'object') continue
      const id = String(/** @type {{ id?: unknown }} */ (group).id ?? '')
      const broken = /** @type {{ broken?: unknown }} */ (group).broken
      if (typeof broken === 'string' && broken.trim() !== '') {
        brokenPresets.push({ id, broken: broken.trim() })
        problems.push(`pluginInventory: agent preset "${id}" is broken (${broken.trim()})`)
      }
    }
  }
  return { totalEntries: entries.length, activeCount, inactiveEnabled, brokenPresets, problems }
}
