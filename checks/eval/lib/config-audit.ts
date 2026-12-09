/**
 * TE-S4 / AC-07: Opt-in eval configuration health audit gate.
 *
 * Enforces:
 * - Comment stripping BEFORE structural checks (defeats `# cache: false` / `# repeat: 3` comment decoys)
 * - Every suite (`min(repeat)`) >= 3
 * - Explicit `cache: false` at top level and across every suite
 * - Triple SHA pinning (`code_sha` 40-hex, `prompt_sha` 40-hex, concrete snapshot `model_id`)
 * - Cross-family Judge constraint (candidate model family !== enabled Judge model family)
 */
import yaml from 'yaml'

const HEX40_RE = /^[0-9a-f]{40}$/u
const FLOATING_MODEL_ALIASES = new Set([
  'latest',
  'auto',
  'default',
  'current',
  'main',
  'edge',
  'nightly',
])

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Strip unquoted YAML `#` comments character-by-character so quoted literals
 * containing `#` stay intact while commented-out keys never bypass static audits.
 */
export function stripYamlComments(raw: string): string {
  let out = ''
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i] ?? ''
    if (ch === '\n' || ch === '\r') {
      inSingle = false
      inDouble = false
      out += ch
      continue
    }
    if (!inDouble && ch === "'") {
      if (inSingle && raw[i + 1] === "'") {
        out += "''"
        i += 1
      } else {
        inSingle = !inSingle
        out += ch
      }
      continue
    }
    if (!inSingle && ch === '"') {
      if (inDouble && i > 0 && raw[i - 1] === '\\') {
        out += ch
      } else {
        inDouble = !inDouble
        out += ch
      }
      continue
    }
    if (!inSingle && !inDouble && ch === '#') {
      const prev = i === 0 ? '\n' : (raw[i - 1] ?? '')
      if (i === 0 || /\s/u.test(prev)) {
        while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') i += 1
        if (i < raw.length) out += raw[i] ?? ''
        continue
      }
    }
    out += ch
  }
  return out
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
    if (typeof pins.prompt_sha !== 'string' || !HEX40_RE.test(pins.prompt_sha)) {
      problems.push(`pins.prompt_sha must be a pinned 40-char lowercase git SHA (got ${JSON.stringify(pins.prompt_sha)})`)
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

  return { ok: problems.length === 0, problems, parsed: doc }
}
