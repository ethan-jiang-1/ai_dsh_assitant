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
