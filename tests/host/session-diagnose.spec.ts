import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  formatDiagnosisText,
  readSessionLogFile,
  redactDiagnosticText,
  summarizeCabinetFederation,
  summarizeCabinetSession,
} from '../../probes/diagnose/diagnose-core.mjs'

const tmpRoot = join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'diag-'))
  temps.push(d)
  return d
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('Offline multi-seat diagnosis & incident reconstruction (O3)', () => {
  it('reads both plain .jsonl and native .jsonl.zstd logs and aligns session-stats metrics & fork ownOnly prefix skipping', () => {
    const dir = makeTemp()
    const events = [
      { type: 'session', version: 4, id: 'sess-fork-1', cwd: dir, agentPreset: 'cabinet-general', createdAt: 1000 },
      // Inherited prefix before session/end-seed (must be skipped when ownOnly=true)
      { type: 'step/start', time: 1100, data: { turn: 1, step: 1 } },
      { type: 'assistant/message', time: 1300, data: { turn: 1, step: 1, usage: { inputTokens: 5000, outputTokens: 200, cacheReadTokens: 10000 }, message: { content: [{ type: 'text', text: 'inherited reply' }] } } },
      { type: 'step/end', time: 1310, data: { turn: 1, step: 1 } },
      { type: 'session/end-seed', time: 1320, data: { inherited: true } },
      // Own events after fork seed
      { type: 'request/header', time: 2000, data: { reasoningEffort: 'low', system: 'Clean executive advisor prompt' } },
      { type: 'user/message', time: 2010, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我汇总一下本季度重点事项' }] } },
      { type: 'step/start', time: 2020, data: { turn: 2, step: 1 } },
      { type: 'tool/call', time: 2100, data: { callId: 'c1', name: 'read_document', arguments: '{"file_path":"inbox/q4.csv"}' } },
      { type: 'tool/result', time: 2250, data: { message: { source: { callId: 'c1' }, isError: false } } },
      { type: 'assistant/message', time: 2520, data: { turn: 2, step: 1, usage: { inputTokens: 1000, outputTokens: 150, cacheReadTokens: 9000 }, message: { content: [{ type: 'text', text: '汇总完成 http://127.0.0.1/?token=secretXYZ' }] } } },
      { type: 'step/end', time: 2530, data: { turn: 2, step: 1 } },
      { type: 'command/run', time: 2600, data: { commandId: 'cmd-1', name: 'cabinet-diagnostics', args: 'status' } },
      { type: 'command/done', time: 2645, data: { commandId: 'cmd-1', kind: 'success' } },
      { type: 'plugin:cabinet/effort-override', ignorable: true, seq: 14, time: 2005, data: { applied: true, seatId: 'alpha', from: 'high', to: 'low', reason: 'primary_default_low' } },
    ]
    const jsonlText = `${events.map(e => JSON.stringify(e)).join('\n')}\n`
    const plainPath = join(dir, 'session.v4.jsonl')
    const zstdPath = join(dir, 'session.v4.jsonl.zstd')
    writeFileSync(plainPath, jsonlText, 'utf8')
    // Concatenate multiple independent zstd frames just like real DSH session persistence!
    const frame1 = zstdCompressSync(Buffer.from(`${events.slice(0, 5).map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8'))
    const frame2 = zstdCompressSync(Buffer.from(`${events.slice(5).map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8'))
    writeFileSync(zstdPath, Buffer.concat([frame1, frame2]))

    const fromPlain = readSessionLogFile(plainPath)
    const fromZstd = readSessionLogFile(zstdPath)
    expect(fromPlain.length).toBe(events.length)
    expect(fromZstd.length).toBe(events.length)

    // With ownOnly=true, inherited prefix (5000 inTok / 10000 cacheRead) is excluded!
    const ownSummary = summarizeCabinetSession(fromZstd, { ownOnly: true, seatId: 'alpha', isPrimary: true })
    expect(ownSummary.turns).toBe(1)
    expect(ownSummary.stats.steps).toBe(1)
    expect(ownSummary.stats.llmMs).toBe(500)
    expect(ownSummary.stats.toolMs).toBe(150)
    expect(ownSummary.stats.inTok).toBe(1000)
    expect(ownSummary.stats.outTok).toBe(150)
    expect(ownSummary.stats.cacheRead).toBe(9000)
    expect(ownSummary.stats.cacheHitRate).toBe(90)
    expect(ownSummary.stats.maxContext).toBe(10000)
    expect(ownSummary.stats.reasoningEffort).toBe('low')
    expect(ownSummary.commands).toEqual([{ commandId: 'cmd-1', name: 'cabinet-diagnostics', args: 'status', kind: 'success', durationMs: 45 }])
    expect(ownSummary.pluginTraces.length).toBe(1)
    expect(ownSummary.recentAssistant[0]).toContain('token=<redacted>')
    expect(ownSummary.smells).toEqual([])
    expect(redactDiagnosticText('Bearer abcdefgh12345 sk-test12345678')).toBe('Bearer <redacted> sk-<redacted>')
  })

  it('reconstructs multi-seat V3 federation (primary + specialist + subagent), correlates logs, and catches all 5 V3 smells with zero false positives on clean fixtures', () => {
    const primaryEvents = [
      { type: 'session', version: 4, id: 'sess-primary', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 10_000 },
      // Smell 1: B8 header drift (>1 request/header) + Smell 2: context leak (dev-startup skill)
      { type: 'request/header', time: 10_010, data: { reasoningEffort: 'low', system: 'prompt with dev-startup skill leaked' } },
      { type: 'request/header', time: 10_020, data: { reasoningEffort: 'low', system: 'drifted second header' } },
      // Smell 3: casual short turn writing under deliverables/
      { type: 'user/message', time: 10_030, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '牙疼怎么办' }] } },
      { type: 'step/start', time: 10_040, data: { turn: 1, step: 1 } },
      // Smell 4: raw write to USER.md + deliverables/
      { type: 'tool/call', time: 10_050, data: { callId: 't1', name: 'edit', arguments: { file_path: '/home/cabinet/USER.md' } } },
      { type: 'tool/result', time: 10_060, data: { message: { source: { callId: 't1' }, isError: true } } },
      { type: 'tool/call', time: 10_070, data: { callId: 't2', name: 'write', arguments: { file_path: 'deliverables/blank/memo.md' } } },
      { type: 'tool/result', time: 10_080, data: { message: { source: { callId: 't2' }, isError: false } } },
      // Smell 5: circuit_break dispatch anomaly + links specialist root session
      { type: 'plugin:cabinet/dispatch', ignorable: true, seq: 9, time: 10_100, data: { phase: 'enqueue', dispatchId: 'dsp-1', fromSeatId: 'alpha', toSeatId: 'beta', toSessionId: 'sess-spec', mode: 'async' } },
      { type: 'plugin:cabinet/dispatch', ignorable: true, seq: 10, time: 10_900, data: { phase: 'circuit_break', dispatchId: 'dsp-1', fromSeatId: 'alpha', toSeatId: 'beta', reason: 'maxConsecutiveWakes=3' } },
      { type: 'assistant/message', time: 10_200, data: { turn: 1, step: 1, usage: { inputTokens: 400, outputTokens: 80, cacheReadTokens: 1600 }, message: { content: [{ type: 'text', text: '已转交后台处理' }] } } },
      { type: 'step/end', time: 10_210, data: { turn: 1, step: 1 } },
    ]

    const specialistEvents = [
      { type: 'session', version: 4, id: 'sess-spec', cwd: '/desk', agentPreset: 'cabinet-sealed', createdAt: 10_110 },
      { type: 'request/header', time: 10_120, data: { system: 'Clean sealed specialist prompt' } },
      { type: 'user/message', time: 10_130, data: { source: { kind: 'cabinet-consult', dispatchId: 'dsp-1' }, content: [{ type: 'text', text: 'Calc revenue' }] } },
      { type: 'step/start', time: 10_140, data: { turn: 1, step: 1 } },
      { type: 'approval/asked', time: 10_150, data: { id: 'app-unanswered', toolName: 'write' } },
      { type: 'assistant/message', time: 10_400, data: { turn: 1, step: 1, usage: { inputTokens: 600, outputTokens: 120, cacheReadTokens: 2400 }, message: { content: [{ type: 'text', text: 'Waiting approval' }] } } },
      { type: 'step/end', time: 10_410, data: { turn: 1, step: 1 } },
    ]

    const subagentEvents = [
      { type: 'session', version: 4, id: 'sess-sub', cwd: '/desk', agentPreset: 'cabinet-sealed', parentSession: 'sess-spec', delegationDepth: 1, createdAt: 10_200 },
      { type: 'step/start', time: 10_210, data: { turn: 1, step: 1 } },
      { type: 'assistant/message', time: 10_310, data: { turn: 1, step: 1, usage: { inputTokens: 200, outputTokens: 50, cacheReadTokens: 800 }, message: { content: [{ type: 'text', text: 'sub done' }] } } },
      { type: 'step/end', time: 10_320, data: { turn: 1, step: 1 } },
    ]

    const sessionsById = new Map<string, readonly Record<string, unknown>[]>([
      ['sess-primary', primaryEvents],
      ['sess-spec', specialistEvents],
      ['sess-sub', subagentEvents],
    ])

    const report = summarizeCabinetFederation({
      rootSessionId: 'sess-primary',
      sessionsById,
      manifest: {
        seats: [
          { id: 'alpha', displayName: 'Primary', preset: 'cabinet-general', primary: true, currentSessionId: 'sess-primary' },
          { id: 'beta', displayName: 'Sealed', preset: 'cabinet-sealed', currentSessionId: 'sess-spec' },
        ],
      },
      dispatches: [
        { dispatchId: 'dsp-1', fromSeatId: 'alpha', fromSessionId: 'sess-primary', toSeatId: 'beta', toSessionId: 'sess-spec', title: 'Calc', status: 'interrupted' },
      ],
      hostLogs: [
        { ts: new Date(10_500).toISOString(), level: 'warn', name: 'cabinet:dispatch', message: 'in-window warning token=secret1' },
        { ts: new Date(99_999_999).toISOString(), level: 'warn', name: 'cabinet:dispatch', message: 'out-of-window warning' },
      ],
      ifcAudit: [
        { timestamp: new Date(10_500).toISOString(), sessionId: 'sess-primary', kind: 'hard-deny', outcome: 'denied', toolName: 'edit' },
      ],
    })

    // Federation linked all 3 sessions: primary + specialist root + specialist subagent
    expect(report.totals.sessions).toBe(3)
    expect(report.totals.steps).toBe(3)
    expect(report.totals.inTok).toBe(1200)
    expect(report.totals.outTok).toBe(250)
    expect(report.totals.cacheRead).toBe(4800)
    expect(report.totals.cacheHitRate).toBe(80)
    expect(report.totals.toolErrors).toBe(1)

    // All 5 V3 smell codes detected!
    const smellCodes = new Set(report.smells.map(s => s.code))
    expect(smellCodes).toEqual(new Set([
      'b8-header-drift',
      'context-leak',
      'l0-overwrite-or-effort-miss',
      'memory-raw-fs-attempt',
      'dispatch-anomaly',
    ]))

    // Time-window filtered host logs (only the in-window entry survives, redacted)
    expect(report.hostLogs.length).toBe(1)
    expect(report.hostLogs[0]?.message).toContain('token=<redacted>')
    expect(report.ifcAudit.length).toBe(1)

    const formatted = formatDiagnosisText(report)
    expect(formatted).toContain('Cabinet Federated Diagnosis')
    expect(formatted).toContain('alpha (Primary)')
    expect(formatted).toContain('beta (Sealed)')
    expect(formatted).toContain('b8-header-drift')
    expect(formatted).toContain('context-leak')
  })
})
