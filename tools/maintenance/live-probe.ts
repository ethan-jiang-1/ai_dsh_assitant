#!/usr/bin/env node
/**
 * `pnpm probe:live` — one-command headless live probe & session log unpacker.
 *
 * Replaces the 6-step manual shell (`find`, `comm -13`, `zstd -dc`, inline `python3`) from
 * `.agents/skills/repo-live-probe/SKILL.md`:
 * - Runs `tools/dev/e2e-world.ts dsh` in isolated `runtime/e2e/home` (never touches dev home);
 * - Diffs session directories before/after instead of guessing "newest";
 * - Decodes `.jsonl.zstd` via pure Node `decodeMultiFrameZstd` (zero external `zstd`/`python3`);
 * - Writes unpacked JSONL & stdout logs strictly into `scratchDir('live-probe')` (Gate 10).
 *
 * Usage:
 *   pnpm probe:live -- --inspect <path/to/session.jsonl(.zstd)> [--json]
 *   pnpm probe:live -- "<probe task>" [--profile dev-task] [--dry-run] [--json]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { e2ePaths } from '../dev/e2e-world.ts'
import { decodeMultiFrameZstd } from '../dev/lib/zstd-frames.ts'
import { repoRoot, scratchDir } from '../dev/tmp.ts'

export interface PromptSectionSpan {
  readonly heading: string
  readonly chars: number
  readonly bytes: number
}

export interface LiveProbeReport {
  readonly logPath: string
  readonly totalEvents: number
  readonly eventCounts: Readonly<Record<string, number>>
  readonly systemPromptChars: number
  readonly systemPromptBytes: number
  readonly systemPromptSections: readonly PromptSectionSpan[]
  readonly toolCalls: readonly string[]
  readonly toolErrors: number
  readonly assistantPreview: string
}

/** Decode either a `.zstd` multi-frame session log or a plain `.jsonl` file into UTF-8 text. */
export function decodeSessionLog(logPath: string): string {
  const raw = readFileSync(logPath)
  if (logPath.endsWith('.zstd')) {
    return decodeMultiFrameZstd(raw)
  }
  return raw.toString('utf8')
}

/** Return sorted newly created session directories (`after \ before`). */
export function diffSessionDirs(before: readonly string[], after: readonly string[]): readonly string[] {
  const seen = new Set(before)
  return [...new Set(after)].filter(dir => !seen.has(dir)).sort()
}

function listSessionDirs(e2eHome: string): readonly string[] {
  const root = join(e2eHome, 'sessions')
  if (!existsSync(root)) return []
  const out: string[] = []
  for (const project of readdirSync(root, { withFileTypes: true })) {
    if (!project.isDirectory()) continue
    const projectDir = join(root, project.name)
    for (const session of readdirSync(projectDir, { withFileTypes: true })) {
      if (!session.isDirectory()) continue
      out.push(join(projectDir, session.name))
    }
  }
  return out.sort()
}

function findSessionLogInDir(sessionDir: string): string | undefined {
  if (!existsSync(sessionDir)) return undefined
  const files = readdirSync(sessionDir)
    .filter(name => /^session\.v\d+\.jsonl(?:\.zstd)?$/u.test(name))
    .sort()
  const preferred = files.filter(name => name.endsWith('.zstd')).at(-1) ?? files.at(-1)
  return preferred !== undefined ? join(sessionDir, preferred) : undefined
}

function extractBlocksText(blocks: unknown): string {
  if (typeof blocks === 'string') return blocks
  if (!Array.isArray(blocks)) return ''
  const parts: string[] = []
  for (const rawBlock of blocks as readonly unknown[]) {
    if (rawBlock !== null && typeof rawBlock === 'object') {
      const rec = rawBlock as Record<string, unknown>
      if (rec.type === 'text' && typeof rec.text === 'string') parts.push(rec.text)
    }
  }
  return parts.join('\n')
}

function splitPromptSections(prompt: string): readonly PromptSectionSpan[] {
  if (prompt === '') return []
  const lines = prompt.split(/\r?\n/u)
  const spans: Array<{ readonly heading: string; readonly lines: string[] }> = []
  let current: { readonly heading: string; readonly lines: string[] } = { heading: '(preamble)', lines: [] }
  for (const line of lines) {
    if (/^#{1,2}\s+\S/u.test(line) || /^<[a-z][a-z0-9_-]*>/iu.test(line.trim())) {
      if (current.lines.length > 0) spans.push(current)
      current = { heading: line.trim().slice(0, 80), lines: [line] }
    } else {
      current.lines.push(line)
    }
  }
  if (current.lines.length > 0) spans.push(current)
  return spans.map((item) => {
    const body = item.lines.join('\n')
    return {
      heading: item.heading,
      chars: body.length,
      bytes: Buffer.byteLength(body, 'utf8'),
    }
  })
}

/** Parse an unpacked session JSONL stream into event counts, prompt section sizes, and tool trace. */
export function inspectSessionJsonl(jsonlText: string, logPath = '<memory>'): LiveProbeReport {
  const counts: Record<string, number> = {}
  const promptParts: string[] = []
  const toolCalls: string[] = []
  let toolErrors = 0
  let assistantPreview = ''
  let totalEvents = 0

  for (const rawLine of jsonlText.split(/\r?\n/u)) {
    const trimmed = rawLine.trim()
    if (trimmed === '') continue
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      continue
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) continue
    const ev = parsed as Record<string, unknown>
    const type = typeof ev.type === 'string' ? ev.type : '(unknown)'
    counts[type] = (counts[type] ?? 0) + 1
    totalEvents += 1
    const data = (ev.data !== null && typeof ev.data === 'object' && !Array.isArray(ev.data))
      ? (ev.data as Record<string, unknown>)
      : undefined
    const msg = (data?.message !== null && typeof data?.message === 'object' && !Array.isArray(data?.message))
      ? (data.message as Record<string, unknown>)
      : undefined

    if (type === 'system/message') {
      const text = extractBlocksText(msg?.content ?? data?.content)
      if (text !== '') promptParts.push(text)
    } else if (type === 'assistant/message') {
      const content = msg?.content ?? data?.content
      if (Array.isArray(content)) {
        for (const b of content) {
          if (b !== null && typeof b === 'object' && (b as Record<string, unknown>).type === 'tool-call') {
            const name = (b as Record<string, unknown>).name
            if (typeof name === 'string') toolCalls.push(name)
          }
        }
      }
      const text = extractBlocksText(content).trim()
      if (text !== '') assistantPreview = text.slice(0, 240)
    } else if (type === 'tool/result' || type === 'tools/result') {
      if (data?.isError === true || msg?.isError === true) toolErrors += 1
    }
  }

  const systemPrompt = promptParts.join('\n')
  return {
    logPath,
    totalEvents,
    eventCounts: counts,
    systemPromptChars: systemPrompt.length,
    systemPromptBytes: Buffer.byteLength(systemPrompt, 'utf8'),
    systemPromptSections: splitPromptSections(systemPrompt),
    toolCalls,
    toolErrors,
    assistantPreview,
  }
}

function printHumanReport(report: LiveProbeReport): void {
  console.log(`probe:live log: ${report.logPath}`)
  console.log(`  events: ${String(report.totalEvents)} (${Object.entries(report.eventCounts).map(([k, v]) => `${k}=${String(v)}`).join(', ') || 'none'})`)
  console.log(`  system prompt: ${String(report.systemPromptChars)} chars / ${String(report.systemPromptBytes)} bytes (${String(report.systemPromptSections.length)} sections)`)
  for (const sec of report.systemPromptSections.slice(0, 12)) {
    console.log(`    - ${sec.heading}: ${String(sec.bytes)} B (${String(sec.chars)} chars)`)
  }
  console.log(`  tool calls (${String(report.toolCalls.length)}, errors=${String(report.toolErrors)}): ${report.toolCalls.join(', ') || 'none'}`)
  if (report.assistantPreview !== '') {
    console.log(`  assistant preview: ${report.assistantPreview.replace(/\s+/gu, ' ')}`)
  }
}

function main(): void {
  const args = process.argv.slice(2).filter(a => a !== '--')
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log('usage: pnpm probe:live -- --inspect <session.jsonl(.zstd)> [--json]')
    console.log('       pnpm probe:live -- "<probe task>" [--profile dev-task] [--dry-run] [--json]')
    process.exit(0)
  }
  const asJson = args.includes('--json')
  const dryRun = args.includes('--dry-run')
  let inspectPath: string | undefined
  let profile = 'dev-task'
  const positional: string[] = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!
    if (arg === '--json' || arg === '--dry-run') continue
    if (arg === '--inspect') {
      inspectPath = args[++i]
      continue
    }
    if (arg === '--profile') {
      profile = args[++i] ?? profile
      continue
    }
    positional.push(arg)
  }

  if (inspectPath !== undefined) {
    const abs = resolve(inspectPath)
    if (!existsSync(abs)) {
      console.error(`probe:live: session log not found: ${abs}`)
      process.exit(1)
    }
    const report = inspectSessionJsonl(decodeSessionLog(abs), abs)
    if (asJson) console.log(JSON.stringify(report, null, 2))
    else printHumanReport(report)
    return
  }

  const task = positional.join(' ').trim()
  if (task === '') {
    console.error('probe:live: provide either --inspect <file> or a "<probe task>" string.')
    process.exit(2)
  }

  const { home: e2eHome } = e2ePaths()
  const outDir = scratchDir('live-probe')
  if (dryRun) {
    console.log(JSON.stringify({ dryRun: true, profile, e2eHome, outDir, task }, null, 2))
    return
  }

  const before = listSessionDirs(e2eHome)
  const run = spawnSync(
    process.execPath,
    [join(repoRoot, 'tools', 'dev', 'e2e-world.ts'), 'dsh', '--profile', profile, task],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  )
  const logOut = join(outDir, 'probe.log')
  writeFileSync(logOut, `${run.stdout ?? ''}${run.stderr ?? ''}`, 'utf8')
  const added = diffSessionDirs(before, listSessionDirs(e2eHome))
  const sessionDir = added.at(-1)
  if (sessionDir === undefined) {
    console.error(`probe:live: no new session directory detected under ${e2eHome}/sessions (exit=${String(run.status)}); see ${logOut}`)
    process.exit(run.status ?? 1)
  }
  const sessionLog = findSessionLogInDir(sessionDir)
  if (sessionLog === undefined) {
    console.error(`probe:live: no session.v*.jsonl(.zstd) found in ${sessionDir}`)
    process.exit(1)
  }
  const unpacked = decodeSessionLog(sessionLog)
  const unpackedPath = join(outDir, 'probe.jsonl')
  writeFileSync(unpackedPath, unpacked, 'utf8')
  const report = inspectSessionJsonl(unpacked, sessionLog)
  if (asJson) console.log(JSON.stringify({ ...report, unpackedPath, probeLog: logOut, exitCode: run.status ?? 0 }, null, 2))
  else {
    printHumanReport(report)
    console.log(`  unpacked: ${unpackedPath}`)
  }
  if ((run.status ?? 0) !== 0) process.exit(run.status ?? 1)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
