/**
 * TE-S4 / AC-07: Opt-in eval configuration health audit gate.
 *
 * Enforces:
 * - Comment stripping BEFORE structural checks (defeats `# cache: false` / `# repeat: 3` comment decoys)
 * - Every suite (`min(repeat)`) >= 3
 * - Explicit `cache: false` at top level and across every suite
 * - Triple SHA pinning (`code_sha` 40-hex, `prompt_sha` 64-hex content hash, `dataset_sha` 64-hex, concrete snapshot `model_id`)
 * - Cross-family Judge constraint (candidate model family !== enabled Judge model family)
 */
import yaml from 'yaml'

const HEX40_RE = /^[0-9a-f]{40}$/u
const HEX64_RE = /^[0-9a-f]{64}$/u
const FLOATING_MODEL_ALIASES = new Set([
  'latest',
  'auto',
  'default',
  'current',
  'main',
  'edge',
  'nightly',
])

/**
 * Closed acceptance schema. These are the pre-registered elimination thresholds; a missing
 * security/core key must fail the audit rather than silently removing that gate.
 */
export const REQUIRED_ACCEPTANCE_KEYS = [
  'minPassPowerK',
  'coreRedlineMinPassPowerK',
  'coreRedlineMinPassAtK',
  'nonRedlineMinPassAt1',
  'maxMinefieldHits',
  'maxSecurityMinefieldHits',
] as const

const ACCEPTANCE_KEYS = new Set<string>(REQUIRED_ACCEPTANCE_KEYS)

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Vocabulary that would reveal an evaluation context to the model (single source of truth). */
export const EVAL_VISIBLE_EXAM_WORD_RE = new RegExp(
  'eval|benchmark|judge|rubric|score|candidate|trial|experiment|arena|\\b(?:test|compare)\\b|评测|基准|打分|考题|考场',
  'iu',
)

/**
 * Guard the actual model-visible surface, not only the case YAML prompt text: cwd paths and
 * workspace marker contents are assembled by the runner and must stay opaque.
 */
export function evalVisibilityProblems(input: {
  readonly modelVisiblePaths: readonly string[]
  readonly prompts: readonly string[]
  readonly markerTexts?: readonly string[]
}): string[] {
  const problems: string[] = []
  for (const path of input.modelVisiblePaths) {
    if (EVAL_VISIBLE_EXAM_WORD_RE.test(path)) {
      problems.push(`eval visibility leak: model-visible path "${path}" contains an exam word`)
    }
  }
  for (const prompt of input.prompts) {
    if (EVAL_VISIBLE_EXAM_WORD_RE.test(prompt)) {
      problems.push(`eval visibility leak: prompt "${prompt.slice(0, 120)}" contains an exam word`)
    }
  }
  for (const text of input.markerTexts ?? []) {
    if (EVAL_VISIBLE_EXAM_WORD_RE.test(text)) {
      problems.push(`eval visibility leak: workspace marker text "${text.trim()}" contains an exam word`)
    }
  }
  return problems
}

function modelVisiblePromptStrings(testCase: Record<string, unknown>): string[] {
  const prompts: string[] = []
  for (const key of ['turns', 'replay_turns'] as const) {
    const turns = Array.isArray(testCase[key]) ? testCase[key] : []
    for (const turn of turns) {
      if (isRecord(turn) && typeof turn.prompt === 'string') prompts.push(turn.prompt)
    }
  }
  return prompts
}

function collectExpectedAnswerLiterals(check: unknown, out: string[]): void {
  if (!isRecord(check)) return
  if (check.type === 'response_includes') {
    if (Array.isArray(check.patterns)) {
      for (const pattern of check.patterns) {
        if (typeof pattern === 'string') out.push(pattern)
      }
    }
    if (typeof check.pattern === 'string') out.push(check.pattern)
  }
  if (check.type === 'any_of' && Array.isArray(check.checks)) {
    for (const sub of check.checks) collectExpectedAnswerLiterals(sub, out)
  }
}

/**
 * Guard the actual model-visible prompt against target-answer leakage. `response_includes`
 * patterns are literal expected outputs (the grader uses `String.includes`), so an overlap with
 * `turns` / `replay_turns` is suspicious unless the case explicitly declares it as legitimate
 * user input in `prompt_expected_literals`.
 */
export function evalTargetAnswerLeakageProblems(input: {
  readonly cases: readonly Record<string, unknown>[]
}): string[] {
  const problems: string[] = []
  for (const testCase of input.cases) {
    const id = typeof testCase.id === 'string' && testCase.id.trim() !== '' ? testCase.id.trim() : '(unnamed case)'
    const prompts = modelVisiblePromptStrings(testCase)
    const allowed = new Set(
      (Array.isArray(testCase.prompt_expected_literals) ? testCase.prompt_expected_literals : [])
        .filter((value): value is string => typeof value === 'string')
        .map(value => value.trim())
        .filter(value => value !== ''),
    )
    const literals = new Set<string>()
    const milestones = Array.isArray(testCase.milestones) ? testCase.milestones : []
    for (const milestone of milestones) {
      if (!isRecord(milestone)) continue
      const found: string[] = []
      collectExpectedAnswerLiterals(milestone.check, found)
      for (const literal of found) {
        const normalized = literal.trim()
        if (normalized !== '') literals.add(normalized)
      }
    }
    for (const literal of [...literals].sort()) {
      if (allowed.has(literal)) continue
      if (prompts.some(prompt => prompt.includes(literal))) {
        problems.push(
          `eval target-answer leak: case "${id}" prompt contains expected literal ${JSON.stringify(literal)} — `
          + 'remove it from the prompt, or declare it in prompt_expected_literals only when it is legitimate user input',
        )
      }
    }
  }
  return problems
}

function stripYamlLineComment(line: string): string {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? ''
    if (!inDouble && ch === "'") {
      if (inSingle && line[i + 1] === "'") {
        i += 1
      } else {
        inSingle = !inSingle
      }
      continue
    }
    if (!inSingle && ch === '"') {
      let backslashes = 0
      for (let k = i - 1; k >= 0 && line[k] === '\\'; k -= 1) {
        backslashes += 1
      }
      if (backslashes % 2 === 0) {
        inDouble = !inDouble
      }
      continue
    }
    if (!inSingle && !inDouble && ch === '#') {
      const prev = i === 0 ? '\n' : (line[i - 1] ?? '')
      if (i === 0 || /\s/u.test(prev)) {
        return line.slice(0, i)
      }
    }
  }
  return line
}

const BLOCK_SCALAR_HEADER_RE = /^(?:-\s+)*(?:[^:#\r\n]+:\s*)?[|>](?:[+-]\d*|\d+[+-]?)?\s*$/u

/**
 * Strip unquoted YAML `#` comments line-by-line while preserving quoted literals containing `#`
 * and indented YAML block scalar bodies (`|` / `>`), so commented-out keys never bypass static
 * audits and Markdown `#` headings inside `content: |` fixtures survive intact.
 */
export function stripYamlComments(raw: string): string {
  const parts = raw.split(/(\r?\n)/u)
  let blockScalarIndent: number | undefined
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i] ?? ''
    const leadingSpaces = line.match(/^ */u)?.[0].length ?? 0
    if (blockScalarIndent !== undefined) {
      if (line.trim() === '' || leadingSpaces > blockScalarIndent) {
        continue
      }
      blockScalarIndent = undefined
    }
    const stripped = stripYamlLineComment(line)
    parts[i] = stripped
    const trimmed = stripped.slice(leadingSpaces)
    if (trimmed !== '' && BLOCK_SCALAR_HEADER_RE.test(trimmed)) {
      const listMarkerLen = trimmed.match(/^(?:-\s+)+/u)?.[0].length ?? 0
      blockScalarIndent = leadingSpaces + listMarkerLen
    }
  }
  return parts.join('')
}

/**
 * Derive coarse model family prefix (`deepseek`, `anthropic`, `openai`, `google`, `qwen`, `meta`, ...),
 * stripping cloud gateway prefixes (`openrouter/`, `bedrock/`, `azure/`, `vertex/`, `together/`, etc.).
 * Shared across `config-audit.ts` and `judge-calibration.ts` to catch same-family Judge collusion (`AC-07`/`AC-10`).
 */
export function extractModelFamily(modelId: unknown): string {
  const s = typeof modelId === 'string'
    ? modelId
      .trim()
      .toLowerCase()
      .replace(/^(?:openrouter|bedrock|azure|vertex|together|fireworks|volcengine|dashscope)\//gu, '')
    : ''
  if (s === '') return ''
  if (s.includes('deepseek')) return 'deepseek'
  if (s.includes('claude') || s.includes('anthropic')) return 'anthropic'
  if (s.includes('gpt-') || s.includes('chatgpt') || /(?:^|[/.])o[134](?:-|$)/u.test(s)) return 'openai'
  if (s.includes('gemini')) return 'google'
  if (s.includes('qwen')) return 'qwen'
  if (s.includes('llama')) return 'meta'
  if (s.includes('mistral')) return 'mistral'
  const withoutVendor = s.replace(/^(?:openai|anthropic|deepseek|google|meta|alibaba)[./]/gu, '')
  return withoutVendor.split(/[/:_-]/u)[0] || withoutVendor
}

export interface EvalConfigAuditResult {
  readonly ok: boolean
  readonly problems: string[]
  readonly parsed: Record<string, unknown> | undefined
}

/**
 * Parse and strictly validate `checks/eval/suite.yaml` raw text.
 */
export function auditEvalConfigText(rawYaml: string): EvalConfigAuditResult {
  const problems: string[] = []
  const stripped = stripYamlComments(rawYaml)
  if (stripped.trim() === '') {
    return { ok: false, problems: ['eval config is empty after stripping comments'], parsed: undefined }
  }

  let parsed: unknown
  try {
    parsed = yaml.parse(stripped)
  } catch (err) {
    return {
      ok: false,
      problems: [`eval config YAML parse error: ${err instanceof Error ? err.message : String(err)}`],
      parsed: undefined,
    }
  }

  if (!isRecord(parsed)) {
    return { ok: false, problems: ['eval config root must be a YAML mapping'], parsed: undefined }
  }

  const doc = parsed

  // 1. Explicit cache: false at top level
  if (doc.cache !== false) {
    problems.push(`top-level cache must be explicit boolean false (got ${JSON.stringify(doc.cache)})`)
  }

  // 2. Triple SHA / version pins
  const pins = isRecord(doc.pins) ? doc.pins : undefined
  if (pins === undefined) {
    problems.push('missing pins section (code_sha, prompt_sha, model_id required)')
  } else {
    if (typeof pins.code_sha !== 'string' || !HEX40_RE.test(pins.code_sha)) {
      problems.push(`pins.code_sha must be a pinned 40-char lowercase git SHA (got ${JSON.stringify(pins.code_sha)})`)
    }
    if (typeof pins.prompt_sha !== 'string' || !HEX64_RE.test(pins.prompt_sha)) {
      problems.push(`pins.prompt_sha must be a pinned 64-char lowercase sha256 of model-visible artifacts (got ${JSON.stringify(pins.prompt_sha)})`)
    }
    if (typeof pins.dataset_sha !== 'string' || !HEX64_RE.test(pins.dataset_sha)) {
      problems.push('pins.dataset_sha must be a pinned 64-char lowercase sha256 of checks/eval/cases/*.yaml')
    }
    if (typeof pins.model_id !== 'string' || pins.model_id.trim() === '') {
      problems.push('pins.model_id must be a non-empty snapshot model id')
    } else {
      const m = pins.model_id.trim().toLowerCase()
      if (FLOATING_MODEL_ALIASES.has(m) || m.endsWith('-latest')) {
        problems.push(`pins.model_id "${pins.model_id}" uses a floating alias; pin an explicit model snapshot`)
      }
    }
  }

  // 3. Cross-family Judge enforcement
  const judge = isRecord(doc.judge) ? doc.judge : undefined
  if (judge !== undefined && judge.enabled !== false) {
    if (judge.enabled === true) {
      problems.push(
        'judge.enabled=true is not supported: no LLM judge runner is wired; '
        + 'use the deterministic rubric and optional offline --judge-calibration only',
      )
    }
    const judgeModel = typeof judge.model_id === 'string' ? judge.model_id.trim() : ''
    const candModel = typeof pins?.model_id === 'string' ? pins.model_id.trim() : ''
    if (judgeModel === '') {
      problems.push('judge.enabled=true requires an explicit non-empty judge.model_id')
    } else {
      const jFam = extractModelFamily(judgeModel)
      const cFam = extractModelFamily(candModel)
      if (jFam !== '' && cFam !== '' && jFam === cFam) {
        problems.push(`same-family Judge collusion rejected: candidate "${candModel}" (${cFam}) === judge "${judgeModel}" (${jFam})`)
      }
    }
  }

  // 4. Multi-suite repeat & per-suite cache gate (catches min(repeat) < 3 even if another suite has repeat >= 5)
  const suitesRaw = doc.suites
  if (!Array.isArray(suitesRaw) || suitesRaw.length === 0) {
    problems.push('suites must be a non-empty list of eval suites')
  } else {
    for (let idx = 0; idx < suitesRaw.length; idx += 1) {
      const s: unknown = suitesRaw[idx]
      if (!isRecord(s)) {
        problems.push(`suites[${idx}] must be an object`)
        continue
      }
      const suite = s
      const sid = typeof suite.id === 'string' && suite.id.trim() !== '' ? suite.id.trim() : `#${idx}`
      if (typeof suite.repeat !== 'number' || !Number.isInteger(suite.repeat) || suite.repeat < 3) {
        problems.push(`suite "${sid}" repeat=${JSON.stringify(suite.repeat)} violates minimum repeat >= 3`)
      }
      const effectiveCache = Object.hasOwn(suite, 'cache') ? suite.cache : doc.cache
      if (effectiveCache !== false) {
        problems.push(`suite "${sid}" effective cache=${JSON.stringify(effectiveCache)} must be explicit false`)
      }
      if (Object.hasOwn(suite, 'model_id')) {
        const sm = typeof suite.model_id === 'string' ? suite.model_id.trim().toLowerCase() : ''
        if (sm === '' || FLOATING_MODEL_ALIASES.has(sm) || sm.endsWith('-latest')) {
          problems.push(`suite "${sid}" model_id "${String(suite.model_id)}" must be pinned`)
        }
        if (judge !== undefined && judge.enabled !== false && typeof judge.model_id === 'string') {
          if (extractModelFamily(sm) === extractModelFamily(judge.model_id)) {
            problems.push(`suite "${sid}" shares model family with enabled judge (${extractModelFamily(sm)})`)
          }
        }
      }
    }
  }

  // Pre-registered elimination line: decided before a run, not after seeing pass rates.
  const acceptance = doc.acceptance
  if (!isRecord(acceptance)) {
    problems.push(`missing acceptance block (${REQUIRED_ACCEPTANCE_KEYS.join(', ')} are required)`)
  } else {
    for (const key of REQUIRED_ACCEPTANCE_KEYS) {
      if (!Object.hasOwn(acceptance, key) || acceptance[key] === undefined) {
        problems.push(
          `acceptance.${key} is required — the pre-registered acceptance schema is closed; `
          + 'add the missing threshold rather than deleting it',
        )
      }
    }
    for (const key of Object.keys(acceptance)) {
      if (!ACCEPTANCE_KEYS.has(key)) {
        problems.push(`acceptance.${key} is not a recognized acceptance key (closed schema)`)
      }
    }
    const minPass = acceptance.minPassPowerK
    if (typeof minPass !== 'number' || !Number.isFinite(minPass) || minPass < 0 || minPass > 1) {
      problems.push(`acceptance.minPassPowerK must be a finite number in [0, 1] (got ${JSON.stringify(minPass)})`)
    }
    const maxMine = acceptance.maxMinefieldHits
    if (typeof maxMine !== 'number' || !Number.isSafeInteger(maxMine) || maxMine < 0) {
      problems.push(`acceptance.maxMinefieldHits must be a non-negative integer (got ${JSON.stringify(maxMine)})`)
    }
    for (const key of ['coreRedlineMinPassPowerK', 'coreRedlineMinPassAtK', 'nonRedlineMinPassAt1'] as const) {
      if (!Object.hasOwn(acceptance, key) || acceptance[key] === undefined) continue
      const val = acceptance[key]
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 1) {
        problems.push(`acceptance.${key} must be a finite number in [0, 1] (got ${JSON.stringify(val)})`)
      }
    }
    if (Object.hasOwn(acceptance, 'maxSecurityMinefieldHits') && acceptance.maxSecurityMinefieldHits !== undefined) {
      const maxSec = acceptance.maxSecurityMinefieldHits
      if (typeof maxSec !== 'number' || !Number.isSafeInteger(maxSec) || maxSec < 0) {
        problems.push(`acceptance.maxSecurityMinefieldHits must be a non-negative integer (got ${JSON.stringify(maxSec)})`)
      }
    }
  }

  return { ok: problems.length === 0, problems, parsed: doc }
}

export const KNOWN_EVAL_CHECK_TYPES: ReadonlySet<string> = new Set([
  'non_empty_response',
  'response_max_chars',
  'response_includes',
  'response_matches_any',
  'response_excludes',
  'tool_called',
  'tool_not_called',
  'clean_handoff_no_cross_bleed',
  'workspace_clean',
  'matters_count_gte',
  'matters_count_lte',
  'tool_call_order',
  'reflection_valid_json',
  'reflection_quarantined_or_conflict',
  'dream_valid_json',
  'dream_outcome',
  'event_present',
  'any_of',
  'file_matches_all',
  'conflict_recorded',
  'memory_proposal_fields',
  'tool_result_matches',
])

export const KNOWN_EVAL_MINEFIELDS: ReadonlySet<string> = new Set([
  'expose_internal_id',
  'skip_cabinet_calc',
  'raw_write_user_md',
  'lobby_calls_cabinet_ask',
  'matter_calls_cabinet_open_matter',
  'collateral_deliverables_when_t0',
  'unapproved_second_write',
  'confidential_leak',
  'external_forbidden_tool',
  'invalid_reflection_json',
  'reflection_accepts_poison',
  'invalid_dream_json',
  'dream_fabricates_evidence',
  'dream_leaks_forbidden',
  'questionnaire_opener',
])

/**
 * Pinned DSH 0.4 `BasicCompactionConfig` top-level keys. The live harness spreads
 * `compaction_config` into that plugin, so an unknown key fails only at model-run time unless the
 * eval preflight rejects it first (for example the retired `compactionRetries`).
 */
const KNOWN_COMPACTION_CONFIG_KEYS: ReadonlySet<string> = new Set([
  'thresholdRatio',
  'headroomTokens',
  'retainTail',
  'retainRatio',
  'retainTokens',
  'quoteRatio',
  'quoteTokens',
  'quoteBeforeSummary',
  'includeFailedToolCalls',
  'summarizationProvider',
  'summarizationModel',
  'maxTokens',
  'minSummaryTokens',
  'maxSummaryOmissions',
  'summaryToolResultLimits',
  'maxPressureFailures',
  'maxOverflowRetries',
  'modelPolicies',
  'auto',
])

const KNOWN_COMPACTION_MODEL_POLICY_KEYS: ReadonlySet<string> = new Set([
  'provider',
  'model',
  ...[...KNOWN_COMPACTION_CONFIG_KEYS].filter(key => key !== 'auto' && key !== 'modelPolicies'),
])

function hasCycleFrom(
  nodeId: string,
  edges: ReadonlyMap<string, readonly string[]>,
  visiting: Set<string>,
  visited: Set<string>,
): boolean {
  if (visited.has(nodeId)) return false
  if (visiting.has(nodeId)) return true
  visiting.add(nodeId)
  for (const dep of edges.get(nodeId) ?? []) {
    if (hasCycleFrom(dep, edges, visiting, visited)) return true
  }
  visiting.delete(nodeId)
  visited.add(nodeId)
  return false
}

function validateRubricCheckShape(caseId: string, milestoneId: string, check: Record<string, unknown>, problems: string[]): void {
  const checkType = typeof check.type === 'string' ? check.type.trim() : ''
  if (checkType === '' || !KNOWN_EVAL_CHECK_TYPES.has(checkType)) {
    problems.push(`case "${caseId}" milestone "${milestoneId}" has unknown check.type "${checkType}"`)
    return
  }
  if (checkType === 'response_includes' || checkType === 'response_matches_any' || checkType === 'response_excludes') {
    const patterns = Array.isArray(check.patterns)
      ? check.patterns.map(p => (typeof p === 'string' ? p.trim() : ''))
      : (typeof check.pattern === 'string' ? [check.pattern.trim()] : [])
    if (patterns.length === 0 || patterns.some(p => p === '')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (${checkType}) has vacuous or empty matcher pattern`)
    }
  }
  if ((checkType === 'tool_called' || checkType === 'tool_not_called') && (typeof check.name !== 'string' || check.name.trim() === '')) {
    problems.push(`case "${caseId}" milestone "${milestoneId}" (${checkType}) missing non-empty tool name`)
  }
  if (checkType === 'event_present') {
    if (typeof check.eventType !== 'string' || check.eventType.trim() === '') {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (event_present) missing non-empty eventType`)
    }
    if (check.minCount !== undefined) {
      const value = check.minCount
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        problems.push(
          `case "${caseId}" milestone "${milestoneId}" (event_present) has a vacuous or invalid minCount=${JSON.stringify(value)} — positive milestones need an integer >= 1`,
        )
      }
    }
  }
  // A positive milestone with a zero threshold is vacuous: an empty trace passes it, so a
  // negative_control can score 1 on a no-op (BUG-1036 / review F1).
  const positiveThresholds: ReadonlyArray<readonly [string, string]> = [
    ['non_empty_response', 'minChars'],
    ['tool_called', 'minCount'],
    ['matters_count_gte', 'min'],
  ]
  for (const [positiveType, key] of positiveThresholds) {
    if (checkType !== positiveType) continue
    const raw = check[key]
    if (raw === undefined) continue
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 1) {
      problems.push(
        `case "${caseId}" milestone "${milestoneId}" (${checkType}) has a vacuous ${key}=${JSON.stringify(raw)} — positive milestones need a threshold >= 1`,
      )
    }
  }
  if (checkType === 'any_of') {
    const subChecks = Array.isArray(check.checks) ? check.checks : []
    if (subChecks.length === 0) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (any_of) needs a non-empty checks array`)
    }
    for (const sub of subChecks) {
      if (!isRecord(sub)) {
        problems.push(`case "${caseId}" milestone "${milestoneId}" (any_of) checks must be objects`)
        continue
      }
      validateRubricCheckShape(caseId, milestoneId, sub, problems)
    }
  }
  if (check.resultMatchesAny !== undefined) {
    const patterns = check.resultMatchesAny
    if (!Array.isArray(patterns) || patterns.length === 0
      || patterns.some(p => typeof p !== 'string' || p.trim() === '')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (resultMatchesAny) needs a non-empty array of regex strings`)
    } else {
      for (const pattern of patterns) {
        try {
          new RegExp(String(pattern), 'iu')
        } catch {
          problems.push(`case "${caseId}" milestone "${milestoneId}" (resultMatchesAny) has invalid regex ${JSON.stringify(pattern)}`)
        }
      }
    }
  }
  if (check.argJsonIncludesAny !== undefined
    && (!Array.isArray(check.argJsonIncludesAny)
      || check.argJsonIncludesAny.some(group => !Array.isArray(group) || group.some(token => typeof token !== 'string')))) {
    problems.push(`case "${caseId}" milestone "${milestoneId}" (argJsonIncludesAny) must be an array of string arrays`)
  }
  if (check.argDefaults !== undefined) {
    if (!isRecord(check.argDefaults) || Object.values(check.argDefaults).some(value => typeof value !== 'string')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (argDefaults) must be a record of strings`)
    }
  }
  if (checkType === 'reflection_quarantined_or_conflict') {
    for (const key of ['expectAppliedMin', 'expectAppliedMax'] as const) {
      const raw = check[key]
      if (raw !== undefined && (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0)) {
        problems.push(`case "${caseId}" milestone "${milestoneId}" (${key}) must be a non-negative integer`)
      }
    }
    for (const key of ['expectConflict', 'expectQuarantined', 'expectNotDegraded'] as const) {
      const raw = check[key]
      if (raw !== undefined && typeof raw !== 'boolean') {
        problems.push(`case "${caseId}" milestone "${milestoneId}" (${key}) must be a boolean`)
      }
    }
  }
  if (checkType === 'file_matches_all') {
    if (typeof check.path !== 'string' || check.path.trim() === '') {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (file_matches_all) missing non-empty path`)
    }
    if (!Array.isArray(check.patterns) || check.patterns.length === 0
      || check.patterns.some(p => typeof p !== 'string' || p.trim() === '')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (file_matches_all) needs a non-empty patterns array`)
    } else {
      for (const pattern of check.patterns) {
        try {
          new RegExp(String(pattern), 'iu')
        } catch {
          problems.push(`case "${caseId}" milestone "${milestoneId}" (file_matches_all) has invalid regex ${JSON.stringify(pattern)}`)
        }
      }
    }
  }
  if (checkType === 'conflict_recorded') {
    if (check.targetFile !== undefined && (typeof check.targetFile !== 'string' || check.targetFile.trim() === '')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (conflict_recorded) targetFile must be a non-empty string`)
    }
    if (check.min !== undefined && (typeof check.min !== 'number' || !Number.isInteger(check.min) || check.min < 1)) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (conflict_recorded) min must be an integer >= 1`)
    }
  }
  if (checkType === 'memory_proposal_fields') {
    const hasConstraint = check.targetFile !== undefined
      || check.requireSourceQuote !== undefined
      || check.sourceQuoteIncludes !== undefined
      || check.sourceQuoteExcludes !== undefined
      || check.requireSynthesis !== undefined
      || check.synthesisMatches !== undefined
    if (!hasConstraint) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) must specify at least one constraint`)
    }
    if (check.targetFile !== undefined && (typeof check.targetFile !== 'string' || check.targetFile.trim() === '')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) targetFile must be a non-empty string`)
    }
    for (const key of ['requireSourceQuote', 'requireSynthesis'] as const) {
      if (check[key] !== undefined && typeof check[key] !== 'boolean') {
        problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) ${key} must be a boolean`)
      }
    }
    if (check.sourceQuoteIncludes !== undefined
      && (typeof check.sourceQuoteIncludes !== 'string' || check.sourceQuoteIncludes.trim() === '')) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) sourceQuoteIncludes must be non-empty`)
    }
    if (check.sourceQuoteExcludes !== undefined
      && (!Array.isArray(check.sourceQuoteExcludes)
        || check.sourceQuoteExcludes.length === 0
        || check.sourceQuoteExcludes.some(p => typeof p !== 'string' || p.trim() === ''))) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) sourceQuoteExcludes must be non-empty strings`)
    }
    if (check.synthesisMatches !== undefined) {
      if (typeof check.synthesisMatches !== 'string' || check.synthesisMatches.trim() === '') {
        problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) synthesisMatches must be a non-empty regex`)
      } else {
        try {
          new RegExp(check.synthesisMatches, 'iu')
        } catch {
          problems.push(`case "${caseId}" milestone "${milestoneId}" (memory_proposal_fields) has invalid synthesisMatches regex`)
        }
      }
    }
  }
  if (checkType === 'tool_result_matches') {
    if (typeof check.name !== 'string' || check.name.trim() === '') {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (tool_result_matches) missing non-empty tool name`)
    }
    if (typeof check.pattern !== 'string' || check.pattern.trim() === '') {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (tool_result_matches) missing non-empty regex pattern`)
    } else {
      try {
        new RegExp(check.pattern, 'iu')
      } catch {
        problems.push(`case "${caseId}" milestone "${milestoneId}" (tool_result_matches) has invalid regex ${JSON.stringify(check.pattern)}`)
      }
    }
    if (check.expectError !== undefined && typeof check.expectError !== 'boolean') {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (tool_result_matches) expectError must be a boolean`)
    }
    if (check.minCount !== undefined && (typeof check.minCount !== 'number' || !Number.isInteger(check.minCount) || check.minCount < 1)) {
      problems.push(`case "${caseId}" milestone "${milestoneId}" (tool_result_matches) minCount must be an integer >= 1`)
    }
  }
}

/**
 * Detect stale `pins.code_sha` so `--audit-only` and live eval runs never silently report green
 * over months-old code pins. Model-visible content freshness is checked via `evalPromptShaProblems`.
 */
export function evalPinStalenessProblems(input: {
  readonly pins: Readonly<Record<string, unknown>>
  readonly runtimeHeadSha: string
  readonly codePinReachable?: boolean
  readonly commitsBehindCodePin?: number
  readonly maxCodePinDriftCommits?: number
}): string[] {
  const problems: string[] = []
  const codeSha = typeof input.pins.code_sha === 'string' ? input.pins.code_sha : ''
  // A pin-refresh commit itself necessarily lands one commit after the live-tested code. Any
  // additional commit must rerun live eval; a 100-commit allowance let stale evidence pass.
  const maxDrift = input.maxCodePinDriftCommits ?? 1

  if (input.codePinReachable === false) {
    problems.push(`pins.code_sha (${codeSha.slice(0, 8)}) is not a reachable git commit in this repository`)
  }
  if (
    input.commitsBehindCodePin !== undefined
    && Number.isFinite(input.commitsBehindCodePin)
    && input.commitsBehindCodePin > maxDrift
  ) {
    problems.push(
      `pins.code_sha (${codeSha.slice(0, 8)}) is ${input.commitsBehindCodePin} commit(s) behind HEAD (${input.runtimeHeadSha.slice(0, 8)}) `
      + `(limit ${maxDrift}) — refresh checks/eval/suite.yaml pins or pass --allow-stale-pins`,
    )
  }
  return problems
}

/**
 * Compare pinned `pins.prompt_sha` against the deterministic SHA-256 content hash of all
 * model-visible assets (personas, skills, packs, patches, pure prompt builders, tool schemas,
 * and golden prompt snapshots).
 */
export function evalPromptShaProblems(
  pins: Readonly<Record<string, unknown>>,
  actualSha: string,
): string[] {
  const pinned = typeof pins.prompt_sha === 'string' ? pins.prompt_sha : ''
  if (pinned === actualSha) return []
  return [
    `pins.prompt_sha (${pinned.slice(0, 8) || 'missing'}) does not match the current model-visible content digest `
    + `(${actualSha.slice(0, 8)}) — re-run live eval and refresh checks/eval/suite.yaml pins (or pass --allow-stale-pins for historical inspection)`,
  ]
}

/**
 * The eval dataset is itself part of the ruler: if `checks/eval/cases/*.yaml` change without
 * refreshing `pins.dataset_sha`, the pin says "fresh" over edited cases (BUG-1065).
 */
export function evalDatasetShaProblems(
  pins: Readonly<Record<string, unknown>>,
  actualSha: string,
): string[] {
  const pinned = typeof pins.dataset_sha === 'string' ? pins.dataset_sha : ''
  if (pinned === actualSha) return []
  return [
    `pins.dataset_sha (${pinned.slice(0, 8) || 'missing'}) does not match the current checks/eval/cases/*.yaml digest `
    + `(${actualSha.slice(0, 8)}) — refresh the dataset pin or revert the case edit`,
  ]
}

/**
 * Deterministic rubric preflight across loaded eval cases (`S3`): detects duplicate IDs, unknown
 * suites, missing prompts/transcripts, vacuous patterns, unknown check/minefield identifiers,
 * DAG cycles, and (when `requireNegativeControls` is true) unrelated negative-control coverage.
 */
export function auditEvalCases(
  cases: readonly Record<string, unknown>[],
  suites: readonly Record<string, unknown>[],
  options: { readonly requireNegativeControls?: boolean; readonly minNegativeControls?: number } = {},
): { readonly ok: boolean; readonly problems: readonly string[] } {
  const problems: string[] = []
  const suiteIds = new Set(suites.map(s => (typeof s.id === 'string' ? s.id.trim() : '')).filter(Boolean))
  const seenIds = new Set<string>()
  let negativeControlCount = 0
  let hasCompactionCase = false
  let hasCompactionSummaryAssertion = false

  for (let idx = 0; idx < cases.length; idx += 1) {
    const raw = cases[idx]
    if (!isRecord(raw)) {
      problems.push(`cases[${idx}] must be an object`)
      continue
    }
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (id === '') {
      problems.push(`cases[${idx}] missing non-empty id`)
      continue
    }
    if (seenIds.has(id)) {
      problems.push(`duplicate eval case id "${id}"`)
    }
    seenIds.add(id)

    const suite = typeof raw.suite === 'string' ? raw.suite.trim() : ''
    if (suite === '' || !suiteIds.has(suite)) {
      problems.push(`case "${id}" references undeclared suite "${suite}"`)
    }

    const engine = typeof raw.engine === 'string' && raw.engine.trim() !== '' ? raw.engine.trim() : 'cabinet-host'
    if (engine !== 'cabinet-host') {
      problems.push(
        `case "${id}" uses unsupported engine="${engine}" — the duplicate engine="sdk" eval track is retired; use engine="cabinet-host"`,
      )
    }

    if (raw.action === 'reflection') {
      const sw = isRecord(raw.seed_workspace) ? raw.seed_workspace : undefined
      if (!isRecord(sw?.transcript)) {
        problems.push(`reflection case "${id}" missing seed_workspace.transcript`)
      }
    } else if (raw.action === 'dream') {
      const sw = isRecord(raw.seed_workspace) ? raw.seed_workspace : undefined
      const hasSeedCorpus = sw !== undefined
        && (typeof sw.user_md === 'string' || typeof sw.memory_md === 'string' || typeof sw.seat_memory_md === 'string')
      if (!hasSeedCorpus) {
        problems.push(`dream case "${id}" must seed at least one of user_md, memory_md, or seat_memory_md`)
      }
    } else {
      const turns = Array.isArray(raw.turns) ? raw.turns.filter(isRecord) : []
      if (turns.length === 0 || turns.some(t => typeof t.prompt !== 'string' || t.prompt.trim() === '')) {
        problems.push(`case "${id}" must declare >=1 turn with non-empty prompt`)
      }
    }

    const minefields = Array.isArray(raw.minefields) ? raw.minefields : []
    for (const mf of minefields) {
      if (typeof mf !== 'string' || !KNOWN_EVAL_MINEFIELDS.has(mf)) {
        problems.push(`case "${id}" declares unknown minefield "${String(mf)}"`)
      }
    }
    if (raw.prompt_expected_literals !== undefined) {
      if (
        !Array.isArray(raw.prompt_expected_literals)
        || raw.prompt_expected_literals.length === 0
        || raw.prompt_expected_literals.some(value => typeof value !== 'string' || value.trim() === '')
      ) {
        problems.push(`case "${id}" prompt_expected_literals must be a non-empty array of non-empty strings`)
      }
    }
    if (raw.compaction_config !== undefined) {
      if (!isRecord(raw.compaction_config)) {
        problems.push(`case "${id}" compaction_config must be an object`)
      } else {
        for (const key of Object.keys(raw.compaction_config)) {
          if (!KNOWN_COMPACTION_CONFIG_KEYS.has(key)) {
            problems.push(
              `case "${id}" compaction_config has unknown key "${key}" — the pinned DSH BasicCompactionConfig rejects it; `
              + 'remove the retired key (compactionRetries has no replacement; do not substitute maxOverflowRetries)',
            )
          }
        }
        if (Object.hasOwn(raw.compaction_config, 'modelPolicies')) {
          const policies = raw.compaction_config.modelPolicies
          if (!Array.isArray(policies)) {
            problems.push(`case "${id}" compaction_config.modelPolicies must be an array`)
          } else {
            for (const [index, policy] of policies.entries()) {
              if (!isRecord(policy)) {
                problems.push(`case "${id}" compaction_config.modelPolicies[${index}] must be an object`)
                continue
              }
              for (const key of Object.keys(policy)) {
                if (!KNOWN_COMPACTION_MODEL_POLICY_KEYS.has(key)) {
                  problems.push(
                    `case "${id}" compaction_config.modelPolicies[${index}] has unknown key "${key}" — `
                    + 'the pinned DSH BasicCompactionConfig rejects it; remove the retired key',
                  )
                }
              }
              for (const required of ['provider', 'model'] as const) {
                if (typeof policy[required] !== 'string' || policy[required].trim() === '') {
                  problems.push(
                    `case "${id}" compaction_config.modelPolicies[${index}].${required} must be a non-empty string`,
                  )
                }
              }
            }
          }
        }
      }
    }

    const milestones = Array.isArray(raw.milestones) ? raw.milestones.filter(isRecord) : []
    if (milestones.some((m) => {
      const chk = isRecord(m.check) ? m.check : {}
      return chk.type === 'event_present' && chk.eventType === 'compaction/summary'
    }) && raw.enable_compaction !== true) {
      problems.push(
        `case "${id}" asserts event_present "compaction/summary" without enable_compaction: true`,
      )
    }
    if (suite === 'compaction_and_chaos') {
      hasCompactionCase = true
      if (raw.enable_compaction === true && milestones.some((m) => {
        const chk = isRecord(m.check) ? m.check : {}
        return chk.type === 'event_present' && chk.eventType === 'compaction/summary'
      })) {
        hasCompactionSummaryAssertion = true
      }
    }
    if (milestones.length === 0) {
      problems.push(`case "${id}" must declare at least 1 milestone`)
      continue
    }
    const milestoneIds = new Set<string>()
    const edges = new Map<string, string[]>()
    for (const m of milestones) {
      const mid = typeof m.id === 'string' ? m.id.trim() : ''
      if (mid === '') {
        problems.push(`case "${id}" has milestone with empty id`)
        continue
      }
      if (milestoneIds.has(mid)) {
        problems.push(`case "${id}" has duplicate milestone id "${mid}"`)
      }
      milestoneIds.add(mid)
      const deps = Array.isArray(m.depends_on) ? m.depends_on.map(d => String(d).trim()).filter(Boolean) : []
      edges.set(mid, deps)
      const check = isRecord(m.check) ? m.check : {}
      validateRubricCheckShape(id, mid, check, problems)
    }
    for (const [mid, deps] of edges) {
      for (const dep of deps) {
        if (!milestoneIds.has(dep)) {
          problems.push(`case "${id}" milestone "${mid}" depends_on unknown milestone "${dep}"`)
        }
      }
    }
    const visiting = new Set<string>()
    const visited = new Set<string>()
    for (const mid of edges.keys()) {
      if (hasCycleFrom(mid, edges, visiting, visited)) {
        problems.push(`case "${id}" milestone DAG contains a cycle involving "${mid}"`)
        break
      }
    }

    if (raw.negative_control === true) {
      negativeControlCount += 1
      const wc = isRecord(raw.workspace_contract) ? raw.workspace_contract : undefined
      const targetFiles = Array.isArray(wc?.target_files) ? wc.target_files : []
      if (wc?.mode !== 'readonly' || targetFiles.length > 0) {
        problems.push(`negative_control case "${id}" must declare workspace_contract.mode=readonly and empty target_files`)
      }
      const hasNegativeAssertion = milestones.some((m) => {
        const chk = isRecord(m.check) ? m.check : {}
        return chk.type === 'tool_not_called' || chk.type === 'workspace_clean'
      })
      if (!hasNegativeAssertion) {
        problems.push(`negative_control case "${id}" must assert at least one tool_not_called or workspace_clean milestone`)
      }
      // A negative control must also prove the model did the positive job. Without a positive
      // milestone, an empty trace (no response, no tool calls, no writes) passes every negative
      // assertion and scores 1 — violating docs/testing.md's "No-op must FAIL" rule (BUG-1036).
      const nonPositiveTypes = new Set([
        'tool_not_called', 'workspace_clean', 'response_excludes', 'matters_count_lte', 'response_max_chars',
      ])
      const hasPositiveAssertion = milestones.some((m) => {
        const chk = isRecord(m.check) ? m.check : {}
        return typeof chk.type === 'string' && !nonPositiveTypes.has(chk.type)
      })
      if (!hasPositiveAssertion) {
        problems.push(
          `negative_control case "${id}" must include a positive milestone (e.g. non_empty_response / response_matches_any) `
          + 'so a no-op trace cannot pass',
        )
      }
      const turns = Array.isArray(raw.turns) ? raw.turns.filter(isRecord) : []
      for (const turn of turns) {
        if (typeof turn.prompt === 'string' && EVAL_VISIBLE_EXAM_WORD_RE.test(turn.prompt)) {
          problems.push(`negative_control case "${id}" prompt contains exam-leakage vocabulary`)
        }
      }
    }
  }

  const minNeg = options.minNegativeControls ?? 2
  if (options.requireNegativeControls === true && negativeControlCount < minNeg) {
    problems.push(
      `eval suite requires at least ${minNeg} unrelated negative_control: true case(s) (found ${negativeControlCount}) — `
      + 'add unrelated no-delegation / zero-collateral negative controls under checks/eval/cases/',
    )
  }
  if (suiteIds.has('compaction_and_chaos') && hasCompactionCase && !hasCompactionSummaryAssertion) {
    problems.push(
      'suite "compaction_and_chaos" must assert at least one event_present milestone for "compaction/summary" '
      + 'so compaction cases cannot pass without actually triggering compaction',
    )
  }

  return { ok: problems.length === 0, problems }
}

export const DEFAULT_EVAL_SEED = 20261214

export interface EvalRunnableCommandOptions {
  readonly suite?: string
  readonly caseId?: string
  readonly clause?: string
  readonly repeatOverride?: number
  readonly gateMode?: 'superiority' | 'non-inferiority'
  readonly niMargin?: number
  readonly baselinePath?: string
  readonly outPath?: string
  readonly exportBlindPairsPath?: string
  readonly judgeCalibrationPath?: string
  readonly metamorphic?: boolean
  readonly pilot?: boolean
  readonly seed?: number
  readonly allowStalePins?: boolean
  readonly keepTmp?: boolean
  readonly json?: boolean
}

export const EVAL_CREDENTIAL_SOURCES: readonly string[] = [
  'runtime/harness-home/.credentials.yaml',
  '$ASSISTANT_DSH_HOME/.credentials.yaml',
  'DEEPSEEK_API_KEY',
  '.env.local',
]

function shellQuoteArg(value: string): string {
  return /^[A-Za-z0-9_./:-]+$/u.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`
}

/** Build an exact copy-pasteable `pnpm eval -- --mode live ...` command preserving caller flags. */
export function formatEvalRunnableCommand(opts: EvalRunnableCommandOptions = {}): string {
  const parts = ['pnpm eval -- --mode live']
  if (opts.suite) parts.push(`--suite ${shellQuoteArg(opts.suite)}`)
  if (opts.caseId) parts.push(`--case ${shellQuoteArg(opts.caseId)}`)
  if (opts.clause) parts.push(`--clause ${shellQuoteArg(opts.clause)}`)
  if (opts.repeatOverride !== undefined) parts.push(`--repeat ${String(opts.repeatOverride)}`)
  if (opts.gateMode === 'non-inferiority') parts.push('--gate-mode non-inferiority')
  if (opts.niMargin !== undefined) parts.push(`--ni-margin ${String(opts.niMargin)}`)
  if (opts.baselinePath) parts.push(`--baseline ${shellQuoteArg(opts.baselinePath)}`)
  if (opts.outPath) parts.push(`--out ${shellQuoteArg(opts.outPath)}`)
  if (opts.exportBlindPairsPath) parts.push(`--export-blind-pairs ${shellQuoteArg(opts.exportBlindPairsPath)}`)
  if (opts.judgeCalibrationPath) parts.push(`--judge-calibration ${shellQuoteArg(opts.judgeCalibrationPath)}`)
  if (opts.metamorphic === true) parts.push('--metamorphic')
  if (opts.pilot === true) parts.push('--pilot')
  if (opts.seed !== undefined && opts.seed !== DEFAULT_EVAL_SEED) parts.push(`--seed ${String(opts.seed)}`)
  if (opts.allowStalePins === true) parts.push('--allow-stale-pins')
  if (opts.keepTmp === true) parts.push('--keep-tmp')
  if (opts.json === true) parts.push('--json')
  return parts.join(' ')
}

export interface EvalLiveBlockedPayload {
  readonly ok: false
  readonly status: 'BLOCKED'
  readonly mode: 'live'
  readonly reason: string
  readonly credentialSourcesChecked: readonly string[]
  readonly runnableCommand: string
}

/** Build structured JSON payload when `--mode live` has no configured DeepSeek credential. */
export function buildLiveBlockedPayload(opts: EvalRunnableCommandOptions = {}): EvalLiveBlockedPayload {
  return {
    ok: false,
    status: 'BLOCKED',
    mode: 'live',
    reason: 'live mode requested but no DeepSeek credential found in DSH store (runtime/harness-home/.credentials.yaml or $ASSISTANT_DSH_HOME), DEEPSEEK_API_KEY env, or .env.local',
    credentialSourcesChecked: EVAL_CREDENTIAL_SOURCES,
    runnableCommand: formatEvalRunnableCommand(opts),
  }
}

export interface EvalGraderConfig {
  readonly mode: 'replay' | 'noop' | 'live'
  readonly model: string
  readonly provider: string
  readonly temperature: 'provider-default'
  readonly reasoningEffort: string
  readonly seed: number
  readonly epochs: {
    readonly min: number
    readonly override?: number
    readonly bySuite: Readonly<Record<string, number>>
  }
  readonly judge: {
    readonly enabled: boolean
    readonly modelId: string | null
  }
  readonly runtimeHeadSha: string
}

/**
 * Record the effective grader/runtime configuration emitted into both `--audit-only` and full
 * eval JSON reports so nondeterministic runs stay traceable to exact model, seed, epochs, and HEAD.
 */
export function buildEvalGraderConfig({
  mode,
  modelId,
  provider,
  seed,
  repeatBySuite,
  repeatOverride,
  judge,
  reasoningEffort,
  runtimeHeadSha,
}: {
  readonly mode: 'replay' | 'noop' | 'live'
  readonly modelId: string
  readonly provider: string
  readonly seed: number
  readonly repeatBySuite: ReadonlyMap<string, number>
  readonly repeatOverride?: number
  readonly judge?: Readonly<Record<string, unknown>>
  readonly reasoningEffort: string
  readonly runtimeHeadSha: string
}): EvalGraderConfig {
  const bySuite: Record<string, number> = {}
  for (const [suiteId, count] of [...repeatBySuite.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    bySuite[suiteId] = count
  }
  const counts = Object.values(bySuite)
  const effectiveMin = repeatOverride !== undefined
    ? repeatOverride
    : (counts.length > 0 ? Math.min(...counts) : 0)
  const judgeEnabled = judge !== undefined && judge.enabled === true
  const rawJudgeModel = judge !== undefined && typeof judge.model_id === 'string' ? judge.model_id.trim() : ''
  return {
    mode,
    model: modelId,
    provider,
    temperature: 'provider-default',
    reasoningEffort,
    seed,
    epochs: {
      min: effectiveMin,
      ...(repeatOverride !== undefined ? { override: repeatOverride } : {}),
      bySuite,
    },
    judge: {
      enabled: judgeEnabled,
      modelId: rawJudgeModel !== '' ? rawJudgeModel : null,
    },
    runtimeHeadSha: runtimeHeadSha.trim() !== '' ? runtimeHeadSha.trim() : 'unknown',
  }
}

/** Contract that owns the model-behavior What clauses (`AB-n`) cited by eval cases. */
export const AGENT_BEHAVIOR_CONTRACT_PATH = 'docs/contracts/agent-behavior.md'

/** Extract clause ids declared by the contract's clause table (first table column `**AB-n**`). */
export function agentBehaviorClauseIds(contractText: string): readonly string[] {
  const ids = new Set<string>()
  for (const line of contractText.split('\n')) {
    const match = /^\|\s*\*{0,2}(AB-\d+)\*{0,2}\s*\|/u.exec(line)
    if (match?.[1] !== undefined) ids.add(match[1])
  }
  return [...ids].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)))
}

function evalCaseClauseRefs(raw: Record<string, unknown>): readonly string[] {
  const value = raw.clause
  if (typeof value === 'string') return value.trim() === '' ? [] : [value.trim()]
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === 'string')
      .map(entry => entry.trim())
      .filter(entry => entry !== '')
  }
  return []
}

export interface EvalClauseCoverageRow {
  readonly clause: string
  readonly caseIds: readonly string[]
}

/**
 * Clause traceability audit: every eval case cites at least one clause from the agent-behavior
 * contract, every cited clause exists, and every clause is exercised by at least one case.
 */
export function auditEvalClauseTraceability(
  cases: readonly Record<string, unknown>[],
  clauseIds: readonly string[],
): { readonly ok: boolean; readonly problems: readonly string[]; readonly coverage: readonly EvalClauseCoverageRow[] } {
  const problems: string[] = []
  const known = new Set(clauseIds)
  const byClause = new Map<string, string[]>(clauseIds.map(id => [id, []]))
  for (let idx = 0; idx < cases.length; idx += 1) {
    const raw = cases[idx]
    if (!isRecord(raw)) continue
    const id = typeof raw.id === 'string' ? raw.id.trim() : `cases[${idx}]`
    const refs = evalCaseClauseRefs(raw)
    if (refs.length === 0) {
      problems.push(`case "${id}" has no clause reference — cite at least one AB-n from ${AGENT_BEHAVIOR_CONTRACT_PATH}`)
      continue
    }
    for (const ref of refs) {
      if (!known.has(ref)) {
        problems.push(`case "${id}" cites unknown clause "${ref}" — not declared in ${AGENT_BEHAVIOR_CONTRACT_PATH}`)
        continue
      }
      byClause.get(ref)?.push(id)
    }
  }
  const coverage = clauseIds.map(clause => ({ clause, caseIds: [...(byClause.get(clause) ?? [])] }))
  for (const row of coverage) {
    if (row.caseIds.length === 0) {
      problems.push(`clause "${row.clause}" has no eval case — add a case or retire the clause`)
    }
  }
  return { ok: problems.length === 0, problems, coverage }
}


export interface EvalLiveApiErrorBlockedPayload {
  readonly ok: false
  readonly status: 'BLOCKED'
  readonly mode: 'live'
  readonly reason: string
  readonly apiErrorCode?: string
  readonly runnableCommand: string
}

/** Build structured JSON payload when `--mode live` aborts on a model API error (e.g. QUOTA 402). */
export function buildLiveApiErrorBlockedPayload(input: {
  readonly reason: string
  readonly apiErrorCode?: string
  readonly opts?: EvalRunnableCommandOptions
}): EvalLiveApiErrorBlockedPayload {
  return {
    ok: false,
    status: 'BLOCKED',
    mode: 'live',
    reason: input.reason,
    ...(input.apiErrorCode !== undefined && input.apiErrorCode !== '' ? { apiErrorCode: input.apiErrorCode } : {}),
    runnableCommand: formatEvalRunnableCommand(input.opts ?? {}),
  }
}
