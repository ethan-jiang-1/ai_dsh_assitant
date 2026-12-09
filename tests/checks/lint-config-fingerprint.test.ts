/**
 * Entry-side weld: the Lint rule set cannot be loosened quietly.
 *
 * Why this file exists: `--deny-warnings` already means "error downgraded to warn" stops being a
 * downgrade — but that is an accident of the runner, not a guard. Turning a rule `off`, dropping it,
 * narrowing `overrides.files`, or appending a directory to `ignorePatterns` all leave every existing
 * check green, and "just turn the rule off" is exactly the cheapest move for an agent facing a red
 * line (upstream FAQ 32 §2: the constraint is `fix cost ÷ bypass cost`).
 *
 * The fingerprint is deliberately blunt: any semantic change to the rule set must edit this
 * constant in the same diff, which is the point — a loosened Linter becomes a visible line in a
 * diff instead of a silent one in a config nobody rereads.
 *
 * Not covered, on purpose: `.jscpd.json` (zero clones today, no pressure to weaken it) and the
 * `tsconfig` graph (gate 6 already checks both directions). Adding them here would turn "entry-side
 * weld" into a second, parallel config-governance system.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const read = (relativePath: string): string => readFileSync(join(repoRoot, relativePath), 'utf8')

/**
 * The pinned fingerprint of `.oxlintrc.json`. Update it only together with a change you intend,
 * and say why in the change description (which rule, which profile, why the project is looser now).
 */
const EXPECTED_ROOT_FINGERPRINT = '66fa44ccbd1c62f4b8d22a29da0c9ba3b5211adf19605d1f9bd4736116ea288b'

const SEVERITY_ALIASES: Readonly<Record<string, string>> = {
  '0': 'off',
  '1': 'warn',
  '2': 'error',
  off: 'off',
  warn: 'warn',
  error: 'error',
}

/** Sort object keys recursively so serialization does not depend on declaration order. */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted = Object.keys(record).sort((a, b) => a.localeCompare(b))
    return Object.fromEntries(sorted.map(key => [key, canonicalize(record[key])]))
  }
  return value
}

/** `2` / `"error"` / `["error", opts]` are the same severity; normalize before hashing. */
function normalizeSeverity(value: unknown): unknown {
  if (typeof value === 'string' || typeof value === 'number') {
    return SEVERITY_ALIASES[String(value)] ?? value
  }
  if (Array.isArray(value)) {
    return [normalizeSeverity(value[0]), ...value.slice(1).map(item => canonicalize(item))]
  }
  return canonicalize(value)
}

function normalizeRules(rules: unknown): unknown {
  if (rules === null || typeof rules !== 'object' || Array.isArray(rules)) return canonicalize(rules)
  const record = rules as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(record)
      .sort((a, b) => a.localeCompare(b))
      .map(key => [key, normalizeSeverity(record[key])]),
  )
}

interface OverrideShape {
  readonly files?: unknown
  readonly rules?: unknown
  readonly plugins?: unknown
}

/**
 * Reduce `.oxlintrc.json` to what actually decides whether a file is reported: the categories,
 * the env/options, the ignore list, the plugin set, and per-override file globs + rule severities.
 * `$schema` is documentation, not policy, so it is dropped.
 */
function configFingerprint(rawText: string): { fingerprint: string; config: Record<string, unknown> } {
  const parsed: unknown = JSON.parse(rawText)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('.oxlintrc.json must be a JSON object')
  }
  const source = parsed as Record<string, unknown>
  const overrides = Array.isArray(source.overrides) ? (source.overrides as OverrideShape[]) : []
  const normalized: Record<string, unknown> = {
    categories: canonicalize(source.categories),
    env: canonicalize(source.env),
    ignorePatterns: canonicalize(source.ignorePatterns),
    options: canonicalize(source.options),
    overrides: overrides
      .map(override => ({
        files: canonicalize(override.files),
        plugins: canonicalize(override.plugins),
        rules: normalizeRules(override.rules),
      }))
      .sort((a, b) => JSON.stringify(a.files).localeCompare(JSON.stringify(b.files))),
    plugins: canonicalize(source.plugins),
  }
  const fingerprint = createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
  return { fingerprint, config: normalized }
}

describe('entry-side weld: Lint rule set', () => {
  it('pins .oxlintrc.json to the reviewed rule set', () => {
    const { fingerprint } = configFingerprint(read('.oxlintrc.json'))
    expect(
      fingerprint,
      'the Lint rule set changed without updating EXPECTED_ROOT_FINGERPRINT — '
        + 'if the change is intended, update the constant and say which rule/profile moved and why',
    ).toBe(EXPECTED_ROOT_FINGERPRINT)
  })

  it('keeps the two options that make the rules real', () => {
    const { config } = configFingerprint(read('.oxlintrc.json'))
    const options = config.options as Record<string, unknown>
    // `typeAware` false would turn every `typescript/*` type-aware rule into a no-op while the config
    // still reads as if they were enabled.
    expect(options.typeAware).toBe(true)
    // `off` here would stop `pnpm lint` reporting disable directives that no longer suppress anything.
    expect(options.reportUnusedDisableDirectives).not.toBe('off')
  })

  it('keeps the staged fast-path config extending the root rule set', () => {
    const staged: unknown = JSON.parse(read('.oxlintrc.staged.json'))
    const record = staged as Record<string, unknown>
    const extendsField = record.extends
    const parents = Array.isArray(extendsField) ? extendsField : [extendsField]
    expect(parents).toContain('./.oxlintrc.json')
    // The pre-commit config may relax the *runner* (no type info for speed) but must never carry its
    // own rules: a rule here would silently diverge from the fingerprint above.
    expect(record.rules).toBeUndefined()
  })
})
