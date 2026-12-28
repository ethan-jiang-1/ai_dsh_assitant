#!/usr/bin/env node
/**
 * TE-S4 / TE-S5 / AC-07..10: Opt-in Agent Behavioral & Metamorphic Eval Runner (`pnpm eval`).
 *
 * Strictly decoupled from `pnpm test` / `pnpm check`:
 * 1. Runs mandatory On-Duty Self-Check (`runGraderSelfCheck`: No-op FAIL + Gold PASS + traps).
 * 2. Audits `checks/eval/suite.yaml` (`auditEvalConfigText`: comment strip, repeat >= 3, cache: false, triple SHA, cross-family Judge).
 * 3. Loads declarative `checks/eval/cases/*.yaml` wrong-case bank.
 * 4. Runs repeat >= 3 trials per case in opaque `runtime/tmp/work/<runId>/<hash>-<i>/` workspaces.
 * 5. Scores WorkspaceSnapshot `Rc/Rb/Mb`, Minefield 1-vote veto, Milestone DAG, unbiased `pass@k` / `pass^k`,
 *    `first-attempt` clean pass rate & retry-mask gap, plus optional migration NFR (`--baseline`) and
 *    metamorphic paraphrase + `MR0` stability baseline (`--metamorphic`).
 *
 * Usage:
 *   node checks/eval/run.ts [--mode replay|noop|live] [--suite <id>] [--case <id>]
 *     [--repeat <n>] [--baseline <report.json>] [--gate-mode superiority|non-inferiority] [--case <id[,id...]>]
 *     [--ni-margin <num>] [--out <file>] [--metamorphic] [--json] [--audit-only]
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'yaml'
import {
  describeCredentialSource,
  resolveDshLiveCredentials,
  type ResolvedDshLiveCredentials,
} from '../../tools/dev/lib/dev-credentials.ts'
import { mkTmpDir } from '../../tools/dev/tmp.ts'
import { applyBudgetedToolEnv, lowerProcessPriority } from '../test/cpu-budget.ts'
import {
  AGENT_BEHAVIOR_CONTRACT_PATH,
  agentBehaviorClauseIds,
  auditEvalCases,
  auditEvalClauseTraceability,
  auditEvalConfigText,
  buildEvalGraderConfig,
  buildLiveApiErrorBlockedPayload,
  buildLiveBlockedPayload,
  DEFAULT_EVAL_SEED,
  evalVisibilityProblems,
  EVAL_PROMPT_WATCH_PATHS,
  evalDatasetShaProblems,
  evalPinStalenessProblems,
  stripYamlComments,
} from './lib/config-audit.ts'
import {
  asEvalText,
  extractTurnApiError,
  gradeTrial,
  runGraderSelfCheck,
  type EvalTraceInput,
  type GradedTrialResult,
} from './lib/grader.ts'
import { EVAL_DESK_MARKER_TEXT, executeIsolatedTrial, type EvalMode } from './lib/harness-adapter.ts'
import {
  exportBlindPairsMarkdown,
  loadTranscriptResponsesByCase,
  type BlindPairTranscript,
} from './lib/blind-pairs.ts'
import {
  evaluateJudgeCalibration,
  type CalibrationCounts,
  type CalibrationSample,
  type LengthBiasSample,
  type OrderSwapPair,
} from './lib/judge-calibration.ts'
import { assessMetamorphicCase, type MetamorphicCaseAssessment, type MetamorphicRunRecord } from './lib/metamorphic.ts'
import {
  evaluateAcceptanceGate,
  evaluateMigrationGate,
  evaluatePilotDiagnostics,
  parseEvalBaselineCases,
  summarizeCaseStats,
  summarizeSuiteReport,
  type CaseStatsSummary,
  type MigrationGateMode,
  type MigrationGateResult,
  type NotTestedCaseRecord,
  type PilotDiagnostics,
} from './lib/stats.ts'

const REPLAY_WIRING_NOTICE = 'wiring-only: --mode replay executes scripted gold_replay without calling an LLM and is NOT prompt/skill ablation evidence'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

function resolveRuntimeHeadSha(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim() || 'unknown'
  } catch {
    return 'unknown'
  }
}

function gitCommitExists(sha: string): boolean {
  if (!/^[0-9a-f]{40}$/u.test(sha)) return false
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: repoRoot, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function computeEvalDatasetSha(): string {
  const casesDir = join(repoRoot, 'checks', 'eval', 'cases')
  const files = readdirSync(casesDir).filter(name => name.endsWith('.yaml') || name.endsWith('.yml')).sort()
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(file)
    hash.update('\0')
    hash.update(readFileSync(join(casesDir, file)))
    hash.update('\0')
  }
  return hash.digest('hex')
}

function collectPinStaleness(pins: Readonly<Record<string, unknown>>, runtimeHeadSha: string): readonly string[] {
  if (runtimeHeadSha === 'unknown') return []
  const promptSha = typeof pins.prompt_sha === 'string' ? pins.prompt_sha : ''
  const codeSha = typeof pins.code_sha === 'string' ? pins.code_sha : ''
  const promptPinReachable = gitCommitExists(promptSha)
  const codePinReachable = gitCommitExists(codeSha)

  let changedPromptFilesSincePin: string[] = []
  if (promptPinReachable) {
    try {
      const out = execFileSync('git', ['diff', '--name-only', `${promptSha}..HEAD`, '--', ...EVAL_PROMPT_WATCH_PATHS], {
        cwd: repoRoot,
        encoding: 'utf8',
      })
      const committed = out.split(/\r?\n/u).map(s => s.trim()).filter(Boolean)
      // Uncommitted prompt/skill edits are the normal local loop state; `git diff A..B` only sees
      // committed trees (BUG-1062). Merge the working-tree view from `git status`.
      const status = execFileSync('git', ['status', '--porcelain', '--', ...EVAL_PROMPT_WATCH_PATHS], {
        cwd: repoRoot,
        encoding: 'utf8',
      })
      const working = status.split(/\r?\n/u)
        .map(line => line.slice(3).trim())
        .map(line => line.includes(' -> ') ? line.slice(line.indexOf(' -> ') + 4).trim() : line)
        .filter(Boolean)
      changedPromptFilesSincePin = [...new Set([...committed, ...working])]
    } catch {
      changedPromptFilesSincePin = []
    }
  }

  let commitsBehindCodePin: number | undefined
  if (codePinReachable) {
    try {
      const rawCount = execFileSync('git', ['rev-list', '--count', `${codeSha}..HEAD`], {
        cwd: repoRoot,
        encoding: 'utf8',
      }).trim()
      const parsed = Number(rawCount)
      if (Number.isInteger(parsed) && parsed >= 0) commitsBehindCodePin = parsed
    } catch {
      commitsBehindCodePin = undefined
    }
  }

  return evalPinStalenessProblems({
    pins,
    runtimeHeadSha,
    promptPinReachable,
    codePinReachable,
    changedPromptFilesSincePin,
    ...(commitsBehindCodePin !== undefined ? { commitsBehindCodePin } : {}),
  })
}

interface EvalCliOptions {
  mode: EvalMode
  gateMode: MigrationGateMode
  niMargin?: number
  suite?: string
  caseId?: string
  repeatOverride?: number
  baselinePath?: string
  outPath?: string
  exportBlindPairsPath?: string
  judgeCalibrationPath?: string
  json: boolean
  auditOnly: boolean
  allowStalePins: boolean
  keepTmp: boolean
  metamorphic: boolean
  pilot: boolean
  seed: number
}

function parseArgs(argv: readonly string[]): EvalCliOptions {
  const opts: EvalCliOptions = {
    mode: 'replay',
    gateMode: 'superiority',
    json: false,
    auditOnly: false,
    allowStalePins: false,
    keepTmp: false,
    metamorphic: false,
    pilot: false,
    seed: DEFAULT_EVAL_SEED,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg === '--') continue
    if (arg === '--mode' && argv[i + 1]) {
      const m = argv[++i] ?? ''
      if (m === 'replay' || m === 'noop' || m === 'live') opts.mode = m
      else throw new Error(`invalid --mode "${m}" (expected replay|noop|live)`)
    } else if (arg === '--gate-mode' && argv[i + 1]) {
      const gm = argv[++i] ?? ''
      if (gm === 'superiority' || gm === 'non-inferiority') opts.gateMode = gm
      else throw new Error(`invalid --gate-mode "${gm}" (expected superiority|non-inferiority)`)
    } else if (arg === '--ni-margin' && argv[i + 1]) {
      const rawMargin = argv[++i] ?? ''
      const parsedMargin = Number(rawMargin)
      if (!Number.isFinite(parsedMargin) || parsedMargin < 0 || parsedMargin > 0.5) {
        throw new Error(`invalid --ni-margin "${rawMargin}" (expected finite number in [0, 0.5])`)
      }
      opts.niMargin = parsedMargin
    } else if (arg === '--suite' && argv[i + 1]) {
      const val = argv[++i]
      if (val !== undefined) opts.suite = val
    } else if (arg === '--case' && argv[i + 1]) {
      const val = argv[++i]
      if (val !== undefined) opts.caseId = val
    } else if (arg === '--repeat' && argv[i + 1]) {
      opts.repeatOverride = Number(argv[++i])
    } else if (arg === '--seed' && argv[i + 1]) {
      const parsedSeed = Number(argv[++i])
      if (!Number.isInteger(parsedSeed)) throw new Error('--seed requires an integer')
      opts.seed = parsedSeed
    } else if (arg === '--baseline' && argv[i + 1]) {
      opts.baselinePath = resolve(argv[++i] ?? '')
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outPath = resolve(argv[++i] ?? '')
    } else if (arg === '--export-blind-pairs' && argv[i + 1]) {
      opts.exportBlindPairsPath = resolve(argv[++i] ?? '')
    } else if (arg === '--judge-calibration' && argv[i + 1]) {
      opts.judgeCalibrationPath = resolve(argv[++i] ?? '')
    } else if (arg === '--metamorphic') {
      opts.metamorphic = true
    } else if (arg === '--pilot') {
      opts.pilot = true
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg === '--audit-only') {
      opts.auditOnly = true
    } else if (arg === '--allow-stale-pins') {
      opts.allowStalePins = true
    } else if (arg === '--keep-tmp') {
      opts.keepTmp = true
    }
  }
  if (opts.pilot && opts.baselinePath !== undefined) {
    throw new Error('--pilot cannot be combined with --baseline: pilot runs use repeat=1 for ceiling/floor diagnostics, not migration gating')
  }
  if (opts.gateMode === 'non-inferiority' && opts.baselinePath === undefined) {
    throw new Error('--gate-mode non-inferiority requires --baseline <report.json>')
  }
  if (opts.exportBlindPairsPath !== undefined && opts.baselinePath === undefined) {
    throw new Error('--export-blind-pairs requires --baseline <report.json>')
  }
  return opts
}

function loadAllCases(): Array<Record<string, unknown>> {
  const dir = join(repoRoot, 'checks', 'eval', 'cases')
  const files = readdirSync(dir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml')).sort()
  const cases: Array<Record<string, unknown>> = []
  for (const file of files) {
    const raw = readFileSync(join(dir, file), 'utf8')
    const parsed: unknown = yaml.parse(stripYamlComments(raw))
    if (!Array.isArray(parsed)) {
      throw new Error(`checks/eval/cases/${file} must be a YAML list of test cases`)
    }
    for (const item of parsed) {
      if (isRecord(item)) cases.push(item)
    }
  }
  return cases
}

function modelVisibleCaseTexts(cases: readonly Record<string, unknown>[]): string[] {
  const out: string[] = []
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      out.push(value)
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item)
      return
    }
    if (isRecord(value)) {
      for (const item of Object.values(value)) visit(item)
    }
  }
  for (const testCase of cases) visit(testCase)
  return out
}

/**
 * Opt-in offline LLM Judge calibration check (`advisoryOnly: true`, never blocks PRs).
 */
function runOptionalJudgeCalibration(jsonPath: string, parsedSuite: Record<string, unknown>) {
  const raw: unknown = JSON.parse(readFileSync(jsonPath, 'utf8'))
  const rawObj = isRecord(raw) ? raw : undefined
  const candidate = (Array.isArray(raw)
    ? raw
    : (rawObj?.candidate ?? rawObj?.pairs ?? [])) as CalibrationCounts | readonly CalibrationSample[]
  const baseline = Array.isArray(rawObj?.baseline)
    ? (rawObj.baseline as readonly CalibrationSample[])
    : (isRecord(rawObj?.baseline)
      ? {
        tp: Number(rawObj.baseline.tp ?? 0),
        fn: Number(rawObj.baseline.fn ?? 0),
        tn: Number(rawObj.baseline.tn ?? 0),
        fp: Number(rawObj.baseline.fp ?? 0),
        ...(typeof rawObj.baseline.unknown === 'number' ? { unknown: rawObj.baseline.unknown } : {}),
      }
      : undefined)
  const orderSwapPairs = Array.isArray(rawObj?.orderSwapPairs)
    ? (rawObj.orderSwapPairs as readonly OrderSwapPair[])
    : undefined
  const lengthSamples = Array.isArray(rawObj?.lengthSamples)
    ? (rawObj.lengthSamples as readonly LengthBiasSample[])
    : undefined
  const pins = isRecord(parsedSuite.pins) ? parsedSuite.pins : {}
  const judge = isRecord(parsedSuite.judge) ? parsedSuite.judge : {}
  const result = evaluateJudgeCalibration({
    candidate,
    ...(baseline !== undefined ? { baseline } : {}),
    ...(orderSwapPairs !== undefined ? { orderSwapPairs } : {}),
    ...(lengthSamples !== undefined ? { lengthSamples } : {}),
    targetModelId: typeof rawObj?.targetModelId === 'string' ? rawObj.targetModelId : asEvalText(pins.model_id),
    judgeModelId: typeof rawObj?.judgeModelId === 'string' ? rawObj.judgeModelId : asEvalText(judge.model_id),
    ...(typeof rawObj?.promptText === 'string' ? { promptText: rawObj.promptText } : {}),
  })
  return {
    ...result,
    advisoryOnly: true,
    blockingPrAllowed: false,
  }
}

interface RawTranscriptRecord {
  readonly caseId: string
  readonly suite: string
  readonly trial: number
  readonly trace: EvalTraceInput
}

class EvalLiveApiError extends Error {
  readonly code: string | undefined

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'EvalLiveApiError'
    this.code = code
  }
}


async function executeAndGradeTrial(input: {
  readonly runTmpRoot: string
  readonly testCase: Record<string, unknown>
  readonly gradingCase?: Record<string, unknown>
  readonly trialIndex: number
  readonly mode: EvalMode
  readonly modelId: string
  readonly liveCreds?: ResolvedDshLiveCredentials
  readonly transcriptCaseId: string
  readonly suiteId: string
  readonly rawTranscripts: RawTranscriptRecord[]
}): Promise<{ readonly graded: GradedTrialResult; readonly trace: EvalTraceInput }> {
  const executed = await executeIsolatedTrial({
    repoRoot,
    runTmpRoot: input.runTmpRoot,
    testCase: input.testCase,
    trialIndex: input.trialIndex,
    mode: input.mode,
    modelId: input.modelId,
    ...(input.liveCreds !== undefined ? { liveCreds: input.liveCreds } : {}),
  })
  if (input.mode === 'live') {
    const apiError = extractTurnApiError(executed.trace)
    if (apiError !== undefined) {
      throw new EvalLiveApiError(apiError.message, apiError.code)
    }
  }
  const graded = gradeTrial({
    testCase: input.gradingCase ?? input.testCase,
    trace: executed.trace,
    beforeEntries: executed.beforeEntries,
    afterEntries: executed.afterEntries,
  })
  input.rawTranscripts.push({
    caseId: input.transcriptCaseId,
    suite: input.suiteId,
    trial: input.trialIndex + 1,
    trace: executed.trace,
  })
  return { graded, trace: executed.trace }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2))
  lowerProcessPriority()
  applyBudgetedToolEnv(process.env)

  // 1. On-duty self-check MUST run before trusting any grading output
  const selfCheck = runGraderSelfCheck()

  // 2. Audit suite config
  const suiteYamlPath = join(repoRoot, 'checks', 'eval', 'suite.yaml')
  const rawSuiteYaml = readFileSync(suiteYamlPath, 'utf8')
  const configAudit = auditEvalConfigText(rawSuiteYaml)
  if (!configAudit.ok || configAudit.parsed === undefined) {
    console.error(`evals config audit FAILED:\n  - ${configAudit.problems.join('\n  - ')}`)
    process.exit(1)
  }

  const allCases = loadAllCases()
  const suites = Array.isArray(configAudit.parsed.suites) ? configAudit.parsed.suites.filter(isRecord) : []
  const rubricAudit = auditEvalCases(allCases, suites, { requireNegativeControls: true })
  if (!rubricAudit.ok) {
    console.error(`evals rubric preflight FAILED:\n  - ${rubricAudit.problems.join('\n  - ')}`)
    process.exit(1)
  }
  const clauseIds = agentBehaviorClauseIds(readFileSync(join(repoRoot, AGENT_BEHAVIOR_CONTRACT_PATH), 'utf8'))
  const clauseAudit = auditEvalClauseTraceability(allCases, clauseIds)
  if (!clauseAudit.ok) {
    console.error(`evals clause traceability preflight FAILED:\n  - ${clauseAudit.problems.join('\n  - ')}`)
    process.exit(1)
  }

  const pins = isRecord(configAudit.parsed.pins) ? configAudit.parsed.pins : {}
  const runtimeHeadSha = resolveRuntimeHeadSha()
  const pinStaleness = [
    ...collectPinStaleness(pins, runtimeHeadSha),
    ...evalDatasetShaProblems(pins, computeEvalDatasetSha()),
  ]
  if (!opts.allowStalePins && pinStaleness.length > 0) {
    console.error(`evals pin staleness check FAILED:\n  - ${pinStaleness.join('\n  - ')}`)
    process.exit(1)
  }
  const repeatBySuite = new Map(suites.map(s => [String(s.id), Number(s.repeat)]))

  const caseFilter = opts.caseId === undefined
    ? undefined
    : opts.caseId.split(',').map(id => id.trim()).filter(id => id !== '')
  if (caseFilter !== undefined && caseFilter.length > 0) {
    const knownCaseIds = new Set(allCases.map(c => String(c.id)))
    const unknownCaseIds = caseFilter.filter(id => !knownCaseIds.has(id))
    if (unknownCaseIds.length > 0) {
      console.error(`evals: unknown --case id(s): ${unknownCaseIds.join(', ')}`)
      process.exit(1)
    }
  }
  const selectedCases: Array<Record<string, unknown>> = []
  const notTested: NotTestedCaseRecord[] = []
  for (const c of allCases) {
    if (opts.suite && String(c.suite) !== opts.suite) {
      notTested.push({ caseId: String(c.id), suite: String(c.suite), reason: `filtered_out:suite!=${opts.suite}` })
      continue
    }
    if (caseFilter !== undefined && caseFilter.length > 0 && !caseFilter.includes(String(c.id))) {
      notTested.push({ caseId: String(c.id), suite: String(c.suite), reason: `filtered_out:case!=${opts.caseId}` })
      continue
    }
    selectedCases.push(c)
  }

  if (selectedCases.length === 0) {
    console.error('evals: 0 matching cases selected')
    process.exit(1)
  }

  const judgeCalibration = opts.judgeCalibrationPath
    ? runOptionalJudgeCalibration(opts.judgeCalibrationPath, configAudit.parsed)
    : undefined

  const judge = isRecord(configAudit.parsed.judge) ? configAudit.parsed.judge : undefined
  const modelId = asEvalText(pins.model_id)
  const caseVisibilityProblems = evalVisibilityProblems({
    modelVisiblePaths: [],
    prompts: modelVisibleCaseTexts(allCases),
    markerTexts: [EVAL_DESK_MARKER_TEXT],
  })
  if (caseVisibilityProblems.length > 0) {
    console.error(`evals visibility preflight FAILED:\n  - ${caseVisibilityProblems.join('\n  - ')}`)
    process.exit(1)
  }

  if (opts.auditOnly) {
    const auditGraderConfig = buildEvalGraderConfig({
      mode: opts.mode,
      modelId,
      provider: 'deepseek-official',
      seed: opts.seed,
      repeatBySuite,
      ...(opts.repeatOverride !== undefined ? { repeatOverride: opts.repeatOverride } : {}),
      ...(judge !== undefined ? { judge } : {}),
      reasoningEffort: 'low',
      runtimeHeadSha,
    })
    const auditOut = {
      ok: true,
      selfCheck,
      configAudit: { ok: true, suitesCount: suites.length, pins: configAudit.parsed.pins },
      rubricAudit: { ok: rubricAudit.ok, checkedCount: allCases.length },
      clauseAudit: {
        ok: clauseAudit.ok,
        clauseCount: clauseIds.length,
        coveredClauses: clauseAudit.coverage.filter(row => row.caseIds.length > 0).length,
        coverage: clauseAudit.coverage,
      },
      visibilityAudit: { ok: true },
      graderConfig: auditGraderConfig,
      seed: opts.seed,
      casesCount: selectedCases.length,
      notTestedCount: notTested.length,
      ...(judgeCalibration ? { judgeCalibration } : {}),
    }
    console.log(JSON.stringify(auditOut, null, 2))
    return
  }

  let liveCreds: ResolvedDshLiveCredentials | undefined
  if (opts.mode === 'live') {
    liveCreds = resolveDshLiveCredentials({ repoRoot })
    if (liveCreds === undefined) {
      const blocked = buildLiveBlockedPayload(opts)
      if (opts.json) {
        console.log(JSON.stringify(blocked, null, 2))
      } else {
        process.stderr.write(
          `evals: BLOCKED — ${blocked.reason}\n`
          + `Runnable command once credentials are configured:\n  ${blocked.runnableCommand}\n`,
        )
      }
      process.exit(2)
    }
    if (!opts.json) {
      process.stderr.write(`[eval] live auth via DSH native store (${describeCredentialSource(liveCreds)})\n`)
    }
  }

  const graderConfig = buildEvalGraderConfig({
    mode: opts.mode,
    modelId,
    provider: opts.mode === 'live' && liveCreds?.provider ? liveCreds.provider : 'deepseek-official',
    seed: opts.seed,
    repeatBySuite,
    ...(opts.repeatOverride !== undefined ? { repeatOverride: opts.repeatOverride } : {}),
    ...(judge !== undefined ? { judge } : {}),
    reasoningEffort: 'low',
    runtimeHeadSha,
  })

  const runTmpRoot = mkTmpDir('work', 'run-')
  const pathVisibilityProblems = evalVisibilityProblems({
    modelVisiblePaths: [runTmpRoot],
    prompts: [],
  })
  if (pathVisibilityProblems.length > 0) {
    console.error(`evals visibility preflight FAILED:\n  - ${pathVisibilityProblems.join('\n  - ')}`)
    process.exit(1)
  }
  const caseSummaries: CaseStatsSummary[] = []
  const metamorphicResults: MetamorphicCaseAssessment[] = []
  const rawTranscripts: RawTranscriptRecord[] = []

  let liveApiBlock: { readonly reason: string; readonly code?: string } | undefined
  try {
    for (const testCase of selectedCases) {
      const caseId = String(testCase.id)
      const suiteId = String(testCase.suite)
      const repeat = opts.pilot ? (opts.repeatOverride ?? 1) : (opts.repeatOverride ?? (repeatBySuite.get(suiteId) ?? 3))
      const minRepeat = opts.pilot ? 1 : 3
      if (!Number.isInteger(repeat) || repeat < minRepeat) {
        throw new Error(`case ${caseId} effective repeat=${repeat} < ${minRepeat}`)
      }
      if (!opts.json) process.stderr.write(`.. eval [${caseId}] (repeat=${repeat}${opts.pilot ? ', pilot' : ''})...\n`)

      const trials: GradedTrialResult[] = []
      const baselineRunRecords: MetamorphicRunRecord[] = []
      for (let i = 0; i < repeat; i += 1) {
        const { graded, trace } = await executeAndGradeTrial({
          runTmpRoot,
          testCase,
          trialIndex: i,
          mode: opts.mode,
          modelId,
          ...(liveCreds !== undefined ? { liveCreds } : {}),
          transcriptCaseId: caseId,
          suiteId,
          rawTranscripts,
        })
        trials.push({ ...graded, trialIndex: i + 1 })
        baselineRunRecords.push({ passed: graded.passed, trace })
      }

      const wsContract = isRecord(testCase.workspace_contract) ? testCase.workspace_contract : {}
      const targetFiles = wsContract.target_files
      const expectedT = Array.isArray(targetFiles) ? targetFiles.length : 0
      const k = Math.min(3, repeat)
      caseSummaries.push(summarizeCaseStats({
        caseId,
        suite: suiteId,
        cluster: asEvalText(testCase.cluster, suiteId),
        coreRedline: testCase.core_redline === true,
        expectedT,
        trials,
      }, [1, k]))

      if (opts.metamorphic && opts.mode !== 'noop' && Array.isArray(testCase.paraphrases) && testCase.paraphrases.length > 0) {
        const mr0Runs: MetamorphicRunRecord[] = []
        const paraphraseGroups: Array<{
          readonly id: string
          readonly style?: string
          readonly relation?: string
          readonly runs: readonly MetamorphicRunRecord[]
        }> = []

        for (const pRaw of testCase.paraphrases) {
          const p = isRecord(pRaw) ? pRaw : {}
          const variantId = asEvalText(p.id, 'variant')
          const relation = asEvalText(p.relation, 'MR_SEMANTIC')
          const variantCase: Record<string, unknown> = {
            ...testCase,
            id: `${caseId}__${variantId}`,
            turns: [{ prompt: asEvalText(p.prompt) }],
            gold_replay: p.gold_replay ?? testCase.gold_replay,
          }
          if (!opts.json) process.stderr.write(`.. eval [${caseId} :: ${variantId}] (${relation}, repeat=${repeat})...\n`)

          const variantRuns: MetamorphicRunRecord[] = []
          for (let i = 0; i < repeat; i += 1) {
            const { graded, trace } = await executeAndGradeTrial({
              runTmpRoot,
              testCase: variantCase,
              gradingCase: testCase,
              trialIndex: i,
              mode: opts.mode,
              modelId,
              ...(liveCreds !== undefined ? { liveCreds } : {}),
              transcriptCaseId: `${caseId}__${variantId}`,
              suiteId,
              rawTranscripts,
            })
            variantRuns.push({ passed: graded.passed, trace })
          }

          if (relation === 'MR0') {
            mr0Runs.push(...variantRuns)
          } else {
            paraphraseGroups.push({
              id: variantId,
              ...(typeof p.style === 'string' ? { style: p.style } : {}),
              relation,
              runs: variantRuns,
            })
          }
        }

        metamorphicResults.push(assessMetamorphicCase({
          caseId,
          baselineRuns: baselineRunRecords,
          mr0Runs,
          paraphraseGroups,
          maxMr0FlakyRate: opts.mode === 'live' ? 0.25 : 0,
        }))
      }
    }
  } catch (error) {
    if (error instanceof EvalLiveApiError) {
      liveApiBlock = error.code !== undefined ? { reason: error.message, code: error.code } : { reason: error.message }
    } else {
      throw error
    }
  } finally {
    if (!opts.keepTmp) {
      try { rmSync(runTmpRoot, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  if (liveApiBlock !== undefined) {
    const payload = buildLiveApiErrorBlockedPayload({
      reason: `live model API error (not a model-behavior failure): ${liveApiBlock.reason}`,
      ...(liveApiBlock.code !== undefined ? { apiErrorCode: liveApiBlock.code } : {}),
      opts,
    })
    if (opts.json) {
      console.log(JSON.stringify(payload, null, 2))
    } else {
      process.stderr.write(
        `evals: BLOCKED — ${payload.reason}\n`
        + `Runnable command once the API is available again:\n  ${payload.runnableCommand}\n`,
      )
    }
    process.exit(2)
  }

  const kReport = Math.min(3, Math.min(...caseSummaries.map(c => c.n)))
  const summary = summarizeSuiteReport(caseSummaries, kReport, { notTested, seed: opts.seed })
  const pilotDiagnostics: PilotDiagnostics | undefined = opts.pilot
    ? evaluatePilotDiagnostics(caseSummaries)
    : undefined
  const acceptance = isRecord(configAudit.parsed.acceptance)
    ? configAudit.parsed.acceptance
    : undefined
  const acceptanceFailures = evaluateAcceptanceGate({ acceptance, summary, pilot: opts.pilot })

  let migrationGate: MigrationGateResult | undefined
  let baselineDocParsed: unknown
  if (opts.baselinePath) {
    baselineDocParsed = JSON.parse(readFileSync(opts.baselinePath, 'utf8'))
    const baselineCases = parseEvalBaselineCases(baselineDocParsed, `--baseline "${opts.baselinePath}"`)
    migrationGate = evaluateMigrationGate({
      baselineCases,
      candidateCases: caseSummaries,
      k: kReport,
      mode: opts.gateMode,
      ...(opts.niMargin !== undefined ? { nonInferiorityMargin: opts.niMargin } : {}),
    })
  }

  const reportsDir = join(repoRoot, 'runtime', 'reports', 'evals')
  mkdirSync(reportsDir, { recursive: true })
  const outPath = opts.outPath ?? join(reportsDir, `eval-${opts.mode}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  const transcriptPath = /\.json$/u.test(outPath)
    ? outPath.replace(/\.json$/u, '.transcripts.jsonl')
    : `${outPath}.transcripts.jsonl`
  writeFileSync(
    transcriptPath,
    rawTranscripts.map(record => JSON.stringify(record)).join('\n') + (rawTranscripts.length > 0 ? '\n' : ''),
    'utf8',
  )
  let blindPairsExport: { readonly markdownPath: string; readonly keyPath: string; readonly pairCount: number } | undefined
  if (opts.exportBlindPairsPath !== undefined && isRecord(baselineDocParsed)) {
    const baseTranscriptPath = typeof baselineDocParsed.transcriptPath === 'string'
      ? baselineDocParsed.transcriptPath
      : ''
    if (baseTranscriptPath === '' || !existsSync(baseTranscriptPath)) {
      throw new Error(`--export-blind-pairs requires an existing baseline transcriptPath (got "${baseTranscriptPath}")`)
    }
    const baseResponses = loadTranscriptResponsesByCase(baseTranscriptPath)
    const promptByCase = new Map<string, string>()
    for (const tc of selectedCases) {
      const id = String(tc.id)
      const turns = Array.isArray(tc.turns) ? tc.turns.filter(isRecord) : []
      const p = turns.map(t => (typeof t.prompt === 'string' ? t.prompt : '')).filter(Boolean).join('\n')
      promptByCase.set(id, p)
    }
    const baseItems: BlindPairTranscript[] = []
    const candItems: BlindPairTranscript[] = []
    const seenCand = new Set<string>()
    for (const rec of rawTranscripts) {
      if (seenCand.has(rec.caseId)) continue
      seenCand.add(rec.caseId)
      const baseResp = baseResponses.get(rec.caseId)
      if (baseResp === undefined) continue
      const prompt = promptByCase.get(rec.caseId)
      baseItems.push({ caseId: rec.caseId, ...(prompt !== undefined ? { prompt } : {}), response: baseResp })
      candItems.push({ caseId: rec.caseId, ...(prompt !== undefined ? { prompt } : {}), response: rec.trace.finalResponse ?? '' })
    }
    const exported = exportBlindPairsMarkdown({
      baseline: baseItems,
      candidate: candItems,
      seed: opts.seed,
      markdownPath: opts.exportBlindPairsPath,
    })
    blindPairsExport = {
      markdownPath: exported.markdownPath,
      keyPath: exported.keyPath,
      pairCount: exported.pairCount,
    }
  }
  const report = {
    mode: opts.mode,
    timestamp: new Date().toISOString(),
    pins: configAudit.parsed.pins,
    graderConfig,
    selfCheck,
    summary,
    acceptance,
    acceptanceFailures,
    transcriptPath,
    ...(opts.mode === 'live' ? { humanSamplingChecklist: 'checks/eval/human-sampling-checklist.md' } : {}),
    ...(opts.mode === 'replay' ? { replayNotice: REPLAY_WIRING_NOTICE } : {}),
    ...(opts.metamorphic ? { metamorphic: metamorphicResults } : {}),
    ...(pilotDiagnostics ? { pilotDiagnostics } : {}),
    ...(migrationGate ? { migrationGate } : {}),
    ...(blindPairsExport ? { blindPairsExport } : {}),
    ...(judgeCalibration ? { judgeCalibration } : {}),
  }
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

  if (opts.json) {
    console.log(JSON.stringify({ reportPath: outPath, ...report }, null, 2))
  } else {
    console.log(`evals self-check: OK (${selfCheck.checks.join(', ')})`)
    if (opts.mode === 'replay') {
      console.log(`evals notice: ${REPLAY_WIRING_NOTICE}`)
    }
    console.log(`evals mode=${opts.mode} seed=${summary.seed ?? opts.seed} tested=${summary.testedCount} notTested=${summary.notTestedCount} k=${summary.k} pass@1=${summary.macroPassAt1.toFixed(3)} pass@${summary.k}=${summary.macroPassAtK.toFixed(3)} pass^${summary.k}=${summary.macroPassPowerK.toFixed(3)} firstAttempt=${summary.macroFirstAttempt.toFixed(3)} Mb=${summary.totalMb} minefields=${summary.totalMinefields}`)
    for (const c of caseSummaries) {
      const icon = c.passRate === 1 ? 'ok  ' : 'FAIL'
      console.log(`  ${icon} ${c.caseId} [${c.suite}] pass=${c.c}/${c.n} pass@${summary.k}=${(c.passAt[String(summary.k)] ?? c.passRate).toFixed(2)} pass^${summary.k}=${(c.passPower[String(summary.k)] ?? c.passRate).toFixed(2)} first=${c.firstAttemptCount}/${c.n} Rc=${c.avgRc.toFixed(2)} Mb=${c.totalMb}`)
      if (c.passRate < 1 && c.failureDetails.length > 0) {
        console.log(`       diag: ${c.failureDetails[0]}`)
      }
    }
    if (opts.metamorphic) {
      console.log(`metamorphic cases=${metamorphicResults.length}:`)
      for (const m of metamorphicResults) {
        const icon = m.ok ? 'ok  ' : 'FAIL'
        const groupDesc = m.groups.map(g => `${g.id}:${g.equivPassCount}/${g.n}`).join(', ')
        console.log(`  ${icon} ${m.caseId} MR0_flaky=${m.mr0FlakyRate.toFixed(2)} [${groupDesc}]${m.driftCodes.length > 0 ? ` drifts=${m.driftCodes.join(',')}` : ''}`)
      }
    }
    if (migrationGate) {
      const reasons = migrationGate.reasons.length > 0 ? ` reasons=${migrationGate.reasons.join(' | ')}` : ''
      console.log(`migrationGate [mode=${migrationGate.mode}]: decision=${migrationGate.decision}${reasons}`)
    }
    if (judgeCalibration) {
      const reasons = judgeCalibration.reasons.length > 0 ? ` reasons=${judgeCalibration.reasons.join(',')}` : ''
      console.log(`judgeCalibration [advisory-only, blockingPrAllowed=false]: verdict=${judgeCalibration.verdict}${reasons}`)
    }
    console.log(`report written: ${outPath}`)
    if (opts.mode === 'live') {
      console.log(`human sampling (5 min): review 3-5 transcripts in ${transcriptPath} using checks/eval/human-sampling-checklist.md`)
    }
  }

  const failedCases = caseSummaries.filter(c => c.c < c.n)
  const failedMetamorphic = opts.metamorphic && metamorphicResults.some(m => !m.ok)
  if (opts.mode === 'noop') {
    const leakedPass = caseSummaries.filter(c => c.c > 0)
    if (leakedPass.length > 0) {
      console.error(`evals: noop self-check VIOLATION — ${leakedPass.map(c => c.caseId).join(', ')} passed with empty output!`)
      process.exit(1)
    }
    return
  }

  const failedStrict = opts.mode === 'live' ? false : failedCases.length > 0
  if (
    failedStrict
    || failedMetamorphic
    || (migrationGate && !migrationGate.ok)
    || acceptanceFailures.length > 0
  ) {
    if (acceptanceFailures.length > 0) {
      console.error(`evals acceptance gate FAILED:\n  - ${acceptanceFailures.join('\n  - ')}`)
    }
    process.exit(1)
  }
}

await main()
