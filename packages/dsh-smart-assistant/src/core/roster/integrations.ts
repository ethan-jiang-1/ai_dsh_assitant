/**
 * Validation and sanitization for credential-free `recommendedIntegrations` metadata on packs and seats.
 *
 * Ensures declarative templates never embed raw secrets, non-symbolic credential tokens, or
 * machine-local filesystem paths when stored or exported/cloned safely.
 *
 * Pure JS module (zero `node:*`, zero `@deepseek-ai/*`, zero hardcoded showcase seat IDs).
 *
 * @module src/core/roster/integrations
 */
import { validateToolPolicyRuleInput } from '../ifc/tool-policy.ts'
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import type { RecommendedIntegrationSpec } from './types.ts'

const INTEGRATION_KEYS = new Set(['server', 'summary', 'credentialRefs', 'suggestedPolicies'])
const SERVER_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/iu
const CREDENTIAL_REF_RE = /^[A-Z][A-Z0-9_]{1,63}$/u
const LOCAL_PATH_RE = /(?:^|[\s"'`(])(?:\/Users\/|\/home\/|~\/|[A-Za-z]:\\|file:\/\/)/u
const LITERAL_SECRET_RE = new RegExp(
  String.raw`\b(?:sk-[a-z0-9_-]{12,}|ghp_[a-z0-9]{12,}|xox[bpas]-[a-z0-9-]{10,}|aiza[0-9a-z_-]{20,}|bearer\s+\S{8,})\b`,
  'iu',
)

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasUnsafeValue(text: string): string | undefined {
  if (LOCAL_PATH_RE.test(text)) return 'must not embed local filesystem or file:// paths'
  if (LITERAL_SECRET_RE.test(text)) return 'must not embed literal secrets or bearer tokens'
  return undefined
}

/**
 * Validate `recommendedIntegrations` arrays declared in `pack.yaml` or `seat.yaml`.
 * @param raw - Raw parsed array value (or `undefined`).
 * @param label - Context label for validation diagnostics.
 * @returns Normalized `RecommendedIntegrationSpec` array (or `undefined` when absent).
 */
export function validateRecommendedIntegrations(
  raw: unknown,
  label: string,
): ReadResult<readonly RecommendedIntegrationSpec[] | undefined> {
  if (raw === undefined) return ok(undefined)
  if (!Array.isArray(raw)) return corrupt(`${label}.recommendedIntegrations must be an array`)
  const entries: readonly unknown[] = raw
  const out: RecommendedIntegrationSpec[] = []
  const seenServers = new Set<string>()

  for (let i = 0; i < entries.length; i += 1) {
    const item = entries[i]
    const itemLabel = `${label}.recommendedIntegrations[${String(i)}]`
    if (!isPlainRecord(item)) return corrupt(`${itemLabel} must be a mapping`)
    for (const key of Object.keys(item)) {
      if (!INTEGRATION_KEYS.has(key)) return corrupt(`${itemLabel} has unknown key "${key}"`)
    }
    if (typeof item.server !== 'string' || !SERVER_ID_RE.test(item.server.trim())) {
      return corrupt(`${itemLabel}.server must match ${String(SERVER_ID_RE)}`)
    }
    const server = item.server.trim()
    if (seenServers.has(server)) return corrupt(`${label}.recommendedIntegrations duplicates server "${server}"`)
    seenServers.add(server)

    if (typeof item.summary !== 'string' || item.summary.trim() === '') {
      return corrupt(`${itemLabel}.summary must be a non-empty string`)
    }
    const summaryUnsafe = hasUnsafeValue(item.summary)
    if (summaryUnsafe !== undefined) return corrupt(`${itemLabel}.summary ${summaryUnsafe}`)

    let credentialRefs: string[] | undefined
    if (item.credentialRefs !== undefined) {
      if (!Array.isArray(item.credentialRefs)) return corrupt(`${itemLabel}.credentialRefs must be an array`)
      credentialRefs = []
      const rawRefs: readonly unknown[] = item.credentialRefs
      for (let j = 0; j < rawRefs.length; j += 1) {
        const ref = rawRefs[j]
        if (typeof ref !== 'string' || !CREDENTIAL_REF_RE.test(ref.trim())) {
          return corrupt(`${itemLabel}.credentialRefs[${String(j)}] must be symbolic UPPER_SNAKE_CASE (never raw secrets)`)
        }
        credentialRefs.push(ref.trim())
      }
    }

    let suggestedPolicies: RecommendedIntegrationSpec['suggestedPolicies'] | undefined
    if (item.suggestedPolicies !== undefined) {
      if (!Array.isArray(item.suggestedPolicies)) return corrupt(`${itemLabel}.suggestedPolicies must be an array`)
      const policies = []
      const rawPolicies: readonly unknown[] = item.suggestedPolicies
      for (let j = 0; j < rawPolicies.length; j += 1) {
        const pRes = validateToolPolicyRuleInput(rawPolicies[j], `${itemLabel}.suggestedPolicies[${String(j)}]`)
        if (pRes.kind !== 'ok') return pRes
        policies.push(pRes.value)
      }
      suggestedPolicies = policies
    }

    out.push({
      server,
      summary: item.summary.trim(),
      ...(credentialRefs !== undefined && credentialRefs.length > 0 ? { credentialRefs } : {}),
      ...(suggestedPolicies !== undefined && suggestedPolicies.length > 0 ? { suggestedPolicies } : {}),
    })
  }
  return ok(out.length > 0 ? out : undefined)
}

/**
 * Strip any unsafe credential literals or local paths when safely cloning or exporting a seat template.
 * @param list - Source recommended integrations array.
 * @returns Sanitized array safe for portable seat templates.
 */
export function sanitizeRecommendedIntegrations(
  list: readonly RecommendedIntegrationSpec[] | undefined,
): readonly RecommendedIntegrationSpec[] | undefined {
  if (list === undefined || list.length === 0) return undefined
  const out: RecommendedIntegrationSpec[] = []
  for (const item of list) {
    const server = item.server.trim()
    if (!SERVER_ID_RE.test(server)) continue
    if (hasUnsafeValue(item.summary) !== undefined) continue
    const safeRefs = item.credentialRefs
      ?.map(r => r.trim())
      .filter(r => CREDENTIAL_REF_RE.test(r))
    const safePolicies = item.suggestedPolicies
      ?.filter((rule) => {
        if (hasUnsafeValue(rule.match) !== undefined) return false
        if (rule.description !== undefined && hasUnsafeValue(rule.description) !== undefined) return false
        return true
      })
      .map(rule => ({ ...rule, allowedTiers: [...rule.allowedTiers] }))
    out.push({
      server,
      summary: item.summary.trim(),
      ...(safeRefs !== undefined && safeRefs.length > 0 ? { credentialRefs: safeRefs } : {}),
      ...(safePolicies !== undefined && safePolicies.length > 0 ? { suggestedPolicies: safePolicies } : {}),
    })
  }
  return out.length > 0 ? out : undefined
}
