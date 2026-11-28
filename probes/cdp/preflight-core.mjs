/**
 * Pure extraction rules for the web preflight's Remote-namespace check.
 */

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
