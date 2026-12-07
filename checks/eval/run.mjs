#!/usr/bin/env node
/**
 * TE-S4 / TE-S5 / AC-07..10: Opt-in Agent Behavioral & Metamorphic Eval Runner (`pnpm eval`).
 *
 * Strictly decoupled from `pnpm test` / `pnpm check`:
 * 1. Runs mandatory On-Duty Self-Check (`runGraderSelfCheck`: No-op FAIL + Gold PASS + traps).
 * 2. Audits `checks/eval/suite.yaml` (`auditEvalConfigText`: comment strip, repeat >= 3, cache: false, triple SHA, cross-family Judge).
 * 3. Loads declarative `checks/eval/cases/*.yaml` wrong-case bank.
 * 4. Runs repeat >= 3 trials per case in isolated `runtime/tmp/evals/<runId>/<case>-trial-<i>/`.
 * 5. Scores WorkspaceSnapshot `Rc/Rb/Mb`, Minefield 1-vote veto, Milestone DAG, unbiased `pass@k` / `pass^k`,
 *    `first-attempt` clean pass rate & retry-mask gap, plus optional migration NFR (`--baseline`) and
 *    1998 metamorphic paraphrase + `MR0` stability baseline (`--metamorphic`).
 *
 * Usage:
 *   node checks/eval/run.mjs [--mode replay|noop|live] [--suite <id>] [--case <id>] [--repeat <n>] [--baseline <report.json>] [--out <file>] [--metamorphic] [--json] [--audit-only]
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'yaml'
import { describeCredentialSource, resolveDshLiveCredentials } from '../../tools/dev/lib/dev-credentials.mjs'
import { mkTmpDir } from '../../tools/dev/tmp.mjs'
import { auditEvalConfigText, stripYamlComments } from './lib/config-audit.mjs'
import { gradeTrial, runGraderSelfCheck } from './lib/grader.mjs'
import { executeIsolatedTrial } from './lib/harness-adapter.mjs'
import { evaluateJudgeCalibration } from './lib/judge-calibration.mjs'
import { assessMetamorphicCase } from './lib/metamorphic.mjs'
import { evaluateMigrationGate, summarizeCaseStats, summarizeSuiteReport } from './lib/stats.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {{ mode: 'replay' | 'noop' | 'live', suite?: string, caseId?: string, repeatOverride?: number, baselinePath?: string, outPath?: string, judgeCalibrationPath?: string, json: boolean, auditOnly: boolean, keepTmp: boolean, metamorphic: boolean }} */
  const opts = {
    mode: 'replay',
    json: false,
    auditOnly: false,
    keepTmp: false,
    metamorphic: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--') continue
    if (arg === '--mode' && argv[i + 1]) {
      const m = argv[++i]
      if (m === 'replay' || m === 'noop' || m === 'live') opts.mode = m
      else throw new Error(`invalid --mode "${m}" (expected replay|noop|live)`)
    } else if (arg === '--suite' && argv[i + 1]) {
      opts.suite = argv[++i]
    } else if (arg === '--case' && argv[i + 1]) {
      opts.caseId = argv[++i]
    } else if (arg === '--repeat' && argv[i + 1]) {
      opts.repeatOverride = Number(argv[++i])
    } else if (arg === '--baseline' && argv[i + 1]) {
      opts.baselinePath = resolve(argv[++i])
    } else if (arg === '--out' && argv[i + 1]) {
      opts.outPath = resolve(argv[++i])
    } else if (arg === '--judge-calibration' && argv[i + 1]) {
      opts.judgeCalibrationPath = resolve(argv[++i])
    } else if (arg === '--metamorphic') {
      opts.metamorphic = true
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg === '--audit-only') {
      opts.auditOnly = true
    } else if (arg === '--keep-tmp') {
      opts.keepTmp = true
    }
  }
  return opts
}

/** @returns {Array<Record<string, unknown>>} */
function loadAllCases() {
  const dir = join(repoRoot, 'checks', 'eval', 'cases')
  const files = readdirSync(dir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml')).sort()
  /** @type {Array<Record<string, unknown>>} */
  const cases = []
  for (const file of files) {
    const raw = readFileSync(join(dir, file), 'utf8')
    const parsed = yaml.parse(stripYamlComments(raw))
    if (!Array.isArray(parsed)) {
      throw new Error(`checks/eval/cases/${file} must be a YAML list of test cases`)
    }
    for (const item of parsed) {
      if (item && typeof item === 'object') cases.push(item)
    }
  }
  return cases
}

/**
 * Opt-in offline LLM Judge calibration check (`advisoryOnly: true`, never blocks PRs).
 * @param {string} jsonPath
 * @param {Record<string, unknown>} parsedSuite
 */
function runOptionalJudgeCalibration(jsonPath, parsedSuite) {
  const raw = JSON.parse(readFileSync(jsonPath, 'utf8'))
  const candidate = Array.isArray(raw) ? raw : (raw?.candidate ?? raw?.pairs ?? [])
  const baseline = Array.isArray(raw?.baseline) ? raw.baseline : undefined
  const pins = /** @type {Record<string, unknown>} */ (parsedSuite?.pins ?? {})
  const judge = /** @type {Record<string, unknown>} */ (parsedSuite?.judge ?? {})
  const result = evaluateJudgeCalibration({
    candidate,
    ...(baseline !== undefined ? { baseline } : {}),
    targetModelId: typeof raw?.targetModelId === 'string' ? raw.targetModelId : String(pins.model_id ?? ''),
    judgeModelId: typeof raw?.judgeModelId === 'string' ? raw.judgeModelId : String(judge.model_id ?? ''),
    ...(typeof raw?.promptText === 'string' ? { promptText: raw.promptText } : {}),
  })
  return {
    ...result,
    advisoryOnly: true,
    blockingPrAllowed: false,
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))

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
  const suites = /** @type {Array<Record<string, unknown>>} */ (configAudit.parsed.suites ?? [])
  const repeatBySuite = new Map(suites.map(s => [String(s.id), Number(s.repeat)]))

  const selectedCases = allCases.filter((c) => {
    if (opts.suite && String(c.suite) !== opts.suite) return false
    if (opts.caseId && String(c.id) !== opts.caseId) return false
    return true
  })

  if (selectedCases.length === 0) {
    console.error('evals: 0 matching cases selected')
    process.exit(1)
  }

  const judgeCalibration = opts.judgeCalibrationPath
    ? runOptionalJudgeCalibration(opts.judgeCalibrationPath, configAudit.parsed)
    : undefined

  if (opts.auditOnly) {
    const auditOut = {
      ok: true,
      selfCheck,
      configAudit: { ok: true, suitesCount: suites.length, pins: configAudit.parsed.pins },
      casesCount: selectedCases.length,
      ...(judgeCalibration ? { judgeCalibration } : {}),
    }
    console.log(JSON.stringify(auditOut, null, 2))
    return
  }

  let liveCreds
  if (opts.mode === 'live') {
    liveCreds = resolveDshLiveCredentials({ repoRoot })
    if (liveCreds === undefined) {
      console.error('evals: BLOCKED — live mode requested but no DeepSeek credential found in DSH store (runtime/harness-home/.credentials.yaml or $ASSISTANT_DSH_HOME), DEEPSEEK_API_KEY env, or .env.local')
      process.exit(2)
    }
    if (!opts.json) {
      process.stderr.write(`[eval] live auth via DSH native store (${describeCredentialSource(liveCreds)})\n`)
    }
  }

  const runTmpRoot = mkTmpDir('evals', `run-${opts.mode}-`)
  const modelId = String(/** @type {Record<string, unknown>} */ (configAudit.parsed.pins).model_id)
  /** @type {Array<ReturnType<typeof summarizeCaseStats>>} */
  const caseSummaries = []
  /** @type {Array<ReturnType<typeof assessMetamorphicCase>>} */
  const metamorphicResults = []

  try {
    for (const testCase of selectedCases) {
      const caseId = String(testCase.id)
      const suiteId = String(testCase.suite)
      const repeat = opts.repeatOverride ?? (repeatBySuite.get(suiteId) ?? 3)
      if (!Number.isInteger(repeat) || repeat < 3) {
        throw new Error(`case ${caseId} effective repeat=${repeat} < 3`)
      }
      if (!opts.json) process.stderr.write(`.. eval [${caseId}] (repeat=${repeat})...\n`)

      /** @type {Array<ReturnType<typeof gradeTrial>>} */
      const trials = []
      /** @type {Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }>} */
      const baselineRunRecords = []
      for (let i = 0; i < repeat; i += 1) {
        const executed = await executeIsolatedTrial({
          repoRoot,
          runTmpRoot,
          testCase,
          trialIndex: i,
          mode: opts.mode,
          modelId,
          liveCreds,
        })
        const graded = gradeTrial({
          testCase,
          trace: executed.trace,
          beforeEntries: executed.beforeEntries,
          afterEntries: executed.afterEntries,
        })
        trials.push(graded)
        baselineRunRecords.push({ passed: graded.passed, trace: executed.trace })
      }

      const targetFiles = /** @type {Record<string, unknown>} */ (testCase.workspace_contract ?? {}).target_files
      const expectedT = Array.isArray(targetFiles) ? targetFiles.length : 0
      const k = Math.min(3, repeat)
      caseSummaries.push(summarizeCaseStats({
        caseId,
        suite: suiteId,
        cluster: String(testCase.cluster ?? suiteId),
        coreRedline: testCase.core_redline === true,
        expectedT,
        trials,
      }, [1, k]))

      if (opts.metamorphic && opts.mode !== 'noop' && Array.isArray(testCase.paraphrases) && testCase.paraphrases.length > 0) {
        /** @type {Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }>} */
        const mr0Runs = []
        /** @type {Array<{ id: string, style?: string, relation?: string, runs: Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }> }>} */
        const paraphraseGroups = []

        for (const pRaw of testCase.paraphrases) {
          const p = /** @type {Record<string, unknown>} */ (pRaw)
          const variantId = String(p.id ?? 'variant')
          const relation = String(p.relation ?? 'MR_SEMANTIC')
          const variantCase = {
            ...testCase,
            id: `${caseId}__${variantId}`,
            turns: [{ prompt: String(p.prompt ?? '') }],
            gold_replay: p.gold_replay ?? testCase.gold_replay,
          }
          if (!opts.json) process.stderr.write(`.. eval [${caseId} :: ${variantId}] (${relation}, repeat=${repeat})...\n`)

          /** @type {Array<{ passed: boolean, trace: { finalResponse?: string, events?: readonly Record<string, unknown>[], meta?: Record<string, unknown> } }>} */
          const variantRuns = []
          for (let i = 0; i < repeat; i += 1) {
            const executed = await executeIsolatedTrial({
              repoRoot,
              runTmpRoot,
              testCase: variantCase,
              trialIndex: i,
              mode: opts.mode,
              modelId,
              liveCreds,
            })
            const graded = gradeTrial({
              testCase,
              trace: executed.trace,
              beforeEntries: executed.beforeEntries,
              afterEntries: executed.afterEntries,
            })
            variantRuns.push({ passed: graded.passed, trace: executed.trace })
          }

          if (relation === 'MR0') {
            mr0Runs.push(...variantRuns)
          } else {
            paraphraseGroups.push({
              id: variantId,
              style: typeof p.style === 'string' ? p.style : undefined,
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
  } finally {
    if (!opts.keepTmp) {
      try { rmSync(runTmpRoot, { recursive: true, force: true }) } catch {}
    }
  }

  const kReport = Math.min(3, Math.min(...caseSummaries.map(c => c.n)))
  const summary = summarizeSuiteReport(caseSummaries, kReport)

  let migrationGate
  if (opts.baselinePath) {
    const baselineDoc = JSON.parse(readFileSync(opts.baselinePath, 'utf8'))
    const baselineCases = Array.isArray(baselineDoc?.summary?.cases) ? baselineDoc.summary.cases : []
    migrationGate = evaluateMigrationGate({
      baselineCases,
      candidateCases: caseSummaries,
      k: kReport,
    })
  }

  const reportsDir = join(repoRoot, 'runtime', 'reports', 'evals')
  mkdirSync(reportsDir, { recursive: true })
  const outPath = opts.outPath ?? join(reportsDir, `eval-${opts.mode}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  const report = {
    mode: opts.mode,
    timestamp: new Date().toISOString(),
    pins: configAudit.parsed.pins,
    selfCheck,
    summary,
    ...(opts.metamorphic ? { metamorphic: metamorphicResults } : {}),
    ...(migrationGate ? { migrationGate } : {}),
    ...(judgeCalibration ? { judgeCalibration } : {}),
  }
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

  if (opts.json) {
    console.log(JSON.stringify({ reportPath: outPath, ...report }, null, 2))
  } else {
    console.log(`evals self-check: OK (${selfCheck.checks.join(', ')})`)
    console.log(`evals mode=${opts.mode} cases=${summary.caseCount} k=${summary.k} pass@1=${summary.macroPassAt1.toFixed(3)} pass@${summary.k}=${summary.macroPassAtK.toFixed(3)} pass^${summary.k}=${summary.macroPassPowerK.toFixed(3)} firstAttempt=${summary.macroFirstAttempt.toFixed(3)} Mb=${summary.totalMb} minefields=${summary.totalMinefields}`)
    for (const c of caseSummaries) {
      const icon = c.passRate === 1 ? 'ok  ' : 'FAIL'
      console.log(`  ${icon} ${c.caseId} [${c.suite}] pass=${c.c}/${c.n} pass@${summary.k}=${(c.passAt[String(summary.k)] ?? c.passRate).toFixed(2)} pass^${summary.k}=${(c.passPower[String(summary.k)] ?? c.passRate).toFixed(2)} first=${c.firstAttemptCount}/${c.n} Rc=${c.avgRc.toFixed(2)} Mb=${c.totalMb}`)
      if (c.passRate < 1 && Array.isArray(c.failureDetails) && c.failureDetails.length > 0) {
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
    if (judgeCalibration) {
      const reasons = judgeCalibration.reasons.length > 0 ? ` reasons=${judgeCalibration.reasons.join(',')}` : ''
      console.log(`judgeCalibration [advisory-only, blockingPrAllowed=false]: verdict=${judgeCalibration.verdict}${reasons}`)
    }
    console.log(`report written: ${outPath}`)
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

  if (failedCases.length > 0 || failedMetamorphic || (migrationGate && !migrationGate.ok)) {
    process.exit(1)
  }
}

await main()
