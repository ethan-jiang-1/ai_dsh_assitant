/**
 * Safe boundary loader for `<cabinetHome>/tool-policies.yaml`.
 *
 * Returns `ok([])` when the file is absent, and typed `corrupt`/`escaped`/`unreadable` results when
 * symlinked or malformed (never throws). Zero `@deepseek-ai/*` dependencies.
 *
 * @module src/core/ifc/tool-policy-store
 */
import { existsSync } from 'node:fs'
import { SafeBoundaryFs } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'
import { ok, type ReadResult } from '../safety/result.ts'
import {
  parseAndValidateToolPoliciesYaml,
  TOOL_POLICIES_FILE,
  type ToolPolicyRuleInput,
} from './tool-policy.ts'

/**
 * Load optional `<dataDir>/tool-policies.yaml` strictly through {@link SafeBoundaryFs}.
 * @param dataDir - Canonical or relative `<cabinetHome>` path.
 * @returns Validated rules list (empty when `dataDir` or `tool-policies.yaml` does not exist).
 */
export function loadHomeToolPolicies(dataDir: string): ReadResult<readonly ToolPolicyRuleInput[]> {
  if (!existsSync(dataDir)) return ok([])
  const boundary = SafeBoundaryFs.open({ root: dataDir, label: 'cabinet dataDir' })
  if (boundary.kind !== 'ok') return boundary
  const rel = asRelativePath(TOOL_POLICIES_FILE)
  if (rel.kind !== 'ok') return rel
  const text = boundary.value.readText(rel.value)
  if (text.kind === 'absent') return ok([])
  if (text.kind !== 'ok') return text
  return parseAndValidateToolPoliciesYaml(text.value)
}
