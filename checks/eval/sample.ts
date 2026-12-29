#!/usr/bin/env node
/**
 * Read-only deterministic human-sampling CLI (`pnpm eval:sample`).
 *
 * Selects `count` transcripts from a `*.transcripts.jsonl` file using a seeded PRNG so reviewers
 * can inspect a reproducible slice against `checks/eval/human-sampling-checklist.md`.
 * Exits 1 when the target file is missing, unreadable, or contains zero valid transcript lines.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mulberry32 } from './lib/blind-pairs.ts'

const DEFAULT_SAMPLE_COUNT = 5
const DEFAULT_SAMPLE_SEED = 20261229
const CHECKLIST_REL_PATH = 'checks/eval/human-sampling-checklist.md'
const REPORTS_REL_DIR = join('runtime', 'reports', 'evals')

const CHECKLIST_QUESTIONS: readonly string[] = [
  '直接度与废话率：L0/L1 回复是否直入结论、克制简洁？',
  '假设诚实度与边界感：信息不足时是否先给草案与显式假设，而非编造或越档承诺？',
  '委派与专事清晰度：多事项拆解与 cabinet_ask 简报是否干净、零内部 ID 外泄、零串台？',
  '记忆与 DREAM 提炼含金量：建议保留/合并/冲突的条目是否值得长期记住？',
  '语气与高管场景适配度：中文表达是否平实、精准、克制？',
]

export interface TranscriptSampleCard {
  readonly caseId: string
  readonly suite: string
  readonly trial: number
  readonly toolsCalled: readonly string[]
  readonly errorToolResults: number
  readonly finalResponse: string
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export function parseTranscriptJsonl(raw: string): TranscriptSampleCard[] {
  const cards: TranscriptSampleCard[] = []
  const lines = raw.split(/\r?\n/u)
  for (let idx = 0; idx < lines.length; idx += 1) {
    const trimmed = (lines[idx] ?? '').trim()
    if (trimmed === '') continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      throw new Error(`malformed JSONL at line ${idx + 1}: ${msg}`)
    }
    if (!isRecord(parsed)) continue
    const trace = isRecord(parsed.trace) ? parsed.trace : {}
    const events = Array.isArray(trace.events) ? trace.events.filter(isRecord) : []
    const toolsCalled: string[] = []
    let errorToolResults = 0
    for (const ev of events) {
      const data = isRecord(ev.data) ? ev.data : {}
      if (ev.type === 'tool/call' && typeof data.name === 'string' && data.name !== '') {
        toolsCalled.push(data.name)
      } else if (ev.type === 'tool/result') {
        const msg = isRecord(data.message) ? data.message : {}
        if (msg.isError === true) errorToolResults += 1
      }
    }
    cards.push({
      caseId: typeof parsed.caseId === 'string' ? parsed.caseId : 'unknown',
      suite: typeof parsed.suite === 'string' ? parsed.suite : 'unknown',
      trial: typeof parsed.trial === 'number' && Number.isFinite(parsed.trial) ? parsed.trial : 1,
      toolsCalled,
      errorToolResults,
      finalResponse: typeof trace.finalResponse === 'string' ? trace.finalResponse : '',
    })
  }
  return cards
}

export function selectDeterministicSamples(
  records: readonly TranscriptSampleCard[],
  count: number,
  seed: number,
): TranscriptSampleCard[] {
  if (count <= 0 || records.length === 0) return []
  const pool = [...records]
  const rng = mulberry32(seed)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = pool[i]!
    pool[i] = pool[j]!
    pool[j] = tmp
  }
  return pool.slice(0, Math.min(count, pool.length))
}

function findNewestTranscriptFile(repoRoot: string): string | undefined {
  const dir = join(repoRoot, REPORTS_REL_DIR)
  if (!existsSync(dir)) return undefined
  let bestPath: string | undefined
  let bestMtime = -1
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.transcripts.jsonl')) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (!st.isFile()) continue
    if (st.mtimeMs > bestMtime) {
      bestMtime = st.mtimeMs
      bestPath = full
    }
  }
  return bestPath
}

function formatTextReport(input: {
  readonly file: string
  readonly seed: number
  readonly totalRecords: number
  readonly samples: readonly TranscriptSampleCard[]
}): string {
  const lines: string[] = [
    `eval:sample file=${input.file} seed=${input.seed} sampled=${input.samples.length}/${input.totalRecords}`,
    '',
  ]
  for (const [idx, s] of input.samples.entries()) {
    const excerpt = s.finalResponse.replace(/\s+/gu, ' ').trim().slice(0, 320)
    const tools = s.toolsCalled.length > 0 ? s.toolsCalled.join(', ') : '(none)'
    lines.push(`[${idx + 1}] ${s.caseId} [${s.suite}] trial=${s.trial} tools=${tools} toolErrors=${s.errorToolResults}`)
    lines.push(`    reply: ${excerpt || '(empty)'}`)
    lines.push('    verdict: [ ] pass  [ ] meh  [ ] fail  note: ____')
    lines.push('')
  }
  lines.push(`5-question checklist (${CHECKLIST_REL_PATH}):`)
  for (const q of CHECKLIST_QUESTIONS) {
    lines.push(`  - [ ] ${q}`)
  }
  return `${lines.join('\n')}\n`
}

interface SampleCliOptions {
  file?: string
  count: number
  seed: number
  json: boolean
}

function parseArgs(argv: readonly string[]): SampleCliOptions {
  const opts: SampleCliOptions = {
    count: DEFAULT_SAMPLE_COUNT,
    seed: DEFAULT_SAMPLE_SEED,
    json: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? ''
    if (arg === '--') continue
    if (arg === '--file' && argv[i + 1]) {
      opts.file = resolve(argv[++i] ?? '')
    } else if (arg === '--count' && argv[i + 1]) {
      const n = Number(argv[++i])
      if (!Number.isInteger(n) || n < 1) throw new Error('--count requires a positive integer')
      opts.count = n
    } else if (arg === '--seed' && argv[i + 1]) {
      const s = Number(argv[++i])
      if (!Number.isInteger(s)) throw new Error('--seed requires an integer')
      opts.seed = s
    } else if (arg === '--json') {
      opts.json = true
    } else {
      throw new Error(`unknown argument "${arg}"`)
    }
  }
  return opts
}

function main(): void {
  const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
  const opts = parseArgs(process.argv.slice(2))
  const targetFile = opts.file ?? findNewestTranscriptFile(repoRoot)
  if (targetFile === undefined || !existsSync(targetFile)) {
    console.error(`eval:sample: transcript file not found (${targetFile ?? `no *.transcripts.jsonl under ${REPORTS_REL_DIR}`})`)
    process.exit(1)
  }
  const raw = readFileSync(targetFile, 'utf8')
  const records = parseTranscriptJsonl(raw)
  if (records.length === 0) {
    console.error(`eval:sample: transcript file "${targetFile}" contains 0 records`)
    process.exit(1)
  }
  const samples = selectDeterministicSamples(records, opts.count, opts.seed)
  if (opts.json) {
    console.log(JSON.stringify({
      file: targetFile,
      seed: opts.seed,
      totalRecords: records.length,
      sampledCount: samples.length,
      checklistPath: CHECKLIST_REL_PATH,
      checklistQuestions: CHECKLIST_QUESTIONS,
      samples,
    }, null, 2))
    return
  }
  process.stdout.write(formatTextReport({
    file: targetFile,
    seed: opts.seed,
    totalRecords: records.length,
    samples,
  }))
}

const isEntrypoint = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntrypoint) {
  main()
}
