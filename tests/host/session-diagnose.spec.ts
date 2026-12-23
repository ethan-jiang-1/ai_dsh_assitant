import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { constants as zlibConstants, zstdCompressSync } from 'node:zlib'
import { KNOWN_SESSION_EVENT_TYPES } from '@deepseek-ai/dsh-session'
import { DISPATCH_RESULT_SOURCE_KIND } from 'cabinet-core'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildDiagnosisReport,
  DiagnosisInputError,
  encodeBucketDir,
  exportSessionAsMarkdown,
  findSessionLogFilesInDir,
  formatDiagnosisText,
  loadBucketSessions,
  readManifestLite,
  readSessionLogFile,
  redactDiagnosticText,
  resolveSessionLogFile,
  sanitizeMatters,
  summarizeCabinetFederation,
  summarizeCabinetSession,
} from '../../probes/diagnose/diagnose-core.ts'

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
      // Own events after fork seed (real DSH v4 request/header + system/message schema)
      { type: 'request/header', time: 2000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'low' } }, reason: 'initial' } },
      { type: 'system/message', time: 2002, data: { turn: 2, step: 1, message: { id: 'sys-1', role: 'system', content: [{ type: 'text', text: 'Clean executive advisor prompt' }], source: { kind: 'system-prompt' } } } },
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
    // Concatenate multiple independent zstd frames WITH content checksums + an RFC 8878 §3.1.2 skippable frame
    const zstdOpts = { params: { [zlibConstants.ZSTD_c_checksumFlag]: 1 } }
    const frame1 = zstdCompressSync(Buffer.from(`${events.slice(0, 5).map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8'), zstdOpts)
    const skippable = Buffer.alloc(12)
    skippable.writeUInt32LE(0x184D2A50, 0)
    skippable.writeUInt32LE(4, 4)
    skippable.writeUInt32LE(0xDEADBEEF, 8)
    const frame2 = zstdCompressSync(Buffer.from(`${events.slice(5).map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8'), zstdOpts)
    writeFileSync(zstdPath, Buffer.concat([frame1, skippable, frame2]))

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

  it('detects native DSH 0.2.2 repeat-tool-reminder injections as dsh-repeat-tool-loop smell', () => {
    const summary = summarizeCabinetSession([
      { type: 'session', version: 4, id: 'sess-loop-1', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'user/message', time: 1010, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'check file' }] } },
      {
        type: 'user/message',
        time: 1050,
        data: {
          source: { kind: 'repeat-tool-reminder', form: 'notice', summary: 'cabinet_ask × 3' },
          content: [{ type: 'text', text: 'You have called cabinet_ask with identical arguments 3 times.' }],
        },
      },
    ])
    expect(summary.smells.some(s => s.code === 'dsh-repeat-tool-loop' && s.detail.includes('cabinet_ask × 3'))).toBe(true)
  })

  it('reconstructs multi-seat V3 federation (primary + specialist + subagent), correlates logs, and catches all 5 V3 smells with real DSH v4 schema', () => {
    const primaryEvents = [
      { type: 'session', version: 4, id: 'sess-primary', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 10_000 },
      // Smell 1: B8 header drift (reason: 'change') + Smell 2: context leak inside real DSH v4 system/message
      { type: 'request/header', time: 10_010, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'low' } }, reason: 'initial' } },
      { type: 'system/message', time: 10_015, data: { turn: 1, step: 1, message: { id: 'sys-1', role: 'system', content: [{ type: 'text', text: 'prompt with dev-startup skill leaked' }], source: { kind: 'system-prompt' } } } },
      { type: 'request/header', time: 10_020, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'low' } }, reason: 'change' } },
      // Smell 3: casual short turn writing under deliverables/
      { type: 'user/message', time: 10_030, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '牙疼怎么办' }] } },
      { type: 'step/start', time: 10_040, data: { turn: 1, step: 1 } },
      // Smell 4: raw write to USER.md + deliverables/
      { type: 'tool/call', time: 10_050, data: { callId: 't1', name: 'edit', arguments: { file_path: '/cabinet/USER.md' } } },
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
      { type: 'request/header', time: 10_120, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' } }, reason: 'initial' } },
      { type: 'system/message', time: 10_122, data: { turn: 1, step: 1, message: { id: 'sys-2', role: 'system', content: [{ type: 'text', text: 'Clean sealed specialist prompt' }], source: { kind: 'system-prompt' } } } },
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

  it('federates every workspace root, so matters opened from a `+ 新会话` topic are never silently missed (BUG-132)', () => {
    const primaryEvents = [
      { type: 'session', version: 4, id: 'sess-primary', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'assistant/message', time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 10 }, message: { content: [{ type: 'text', text: '客厅正常' }] } } },
    ]
    const topicEvents = [
      { type: 'session', version: 4, id: 'sess-topic', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 2000 },
      { type: 'assistant/message', time: 2100, data: { turn: 1, step: 1, usage: { inputTokens: 200, outputTokens: 20 }, message: { content: [{ type: 'text', text: '分话题里派的活' }] } } },
    ]
    const matterEvents = [
      { type: 'session', version: 4, id: 'sess-matter', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 3000 },
      { type: 'assistant/message', time: 3100, data: { turn: 1, step: 1, usage: { inputTokens: 300, outputTokens: 30 }, message: { content: [{ type: 'text', text: '方案已出' }] } } },
    ]
    const sessionsById = new Map<string, readonly Record<string, unknown>[]>([
      ['sess-primary', primaryEvents],
      ['sess-topic', topicEvents],
      ['sess-matter', matterEvents],
    ])
    const manifest = { deskDir: '/desk', seats: [{ id: 'chief', displayName: '私人主理人', preset: 'cabinet-general', primary: true, currentSessionId: 'sess-primary' }] }
    const matters = [{
      matterId: 'mtr-topic-1', title: '分话题开立的专事', sessionId: 'sess-matter', originSessionId: 'sess-topic',
      status: 'delivered', deliverableState: 'draft', deliverableDirs: [], summary: '分两处看，我说明白：',
    }]
    const dispatches = [{ dispatchId: 'dsp-topic-1', fromSeatId: 'chief', fromSessionId: 'sess-topic', toSeatId: 'chief', toSessionId: 'sess-matter', title: '开专事', status: 'done' }]

    // Old behaviour: one root (the Lobby) cannot reach a matter opened from another root.
    const single = summarizeCabinetFederation({ rootSessionId: 'sess-primary', sessionsById, manifest, matters, dispatches })
    expect(single.totals.sessions).toBe(1)
    expect(single.totals.matters).toBe(0)

    const fed = summarizeCabinetFederation({ rootSessionId: 'sess-primary', rootSessionIds: ['sess-topic'], sessionsById, manifest, matters, dispatches })
    expect(fed.totals.sessions).toBe(3)
    expect(fed.totals.matters).toBe(1)
    expect(fed.matters[0]?.matterId).toBe('mtr-topic-1')
    const codes = new Set(fed.smells.map(s => s.code))
    expect(codes.has('matter-delivered-contradicts-contract')).toBe(true)
    expect(codes.has('matter-delivered-without-deliverables')).toBe(true)
    expect(codes.has('matter-summary-fragment')).toBe(true)

    const text = formatDiagnosisText(fed)
    expect(text).toContain('roots=2')
    expect(text).toContain('ROOTS: sess-primary, sess-topic')
    expect(text).toContain('Matters (1)')
  })

  it('avoids false positives on multi-turn greeting -> formal deliverable & resume headers, and tolerates corrupt trailing zstd frames', () => {
    const dir = makeTemp()
    const multiTurnEvents = [
      { type: 'session', version: 4, id: 'sess-long', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'request/header', time: 1010, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'low' } }, reason: 'initial' } },
      { type: 'system/message', time: 1012, data: { turn: 1, step: 1, message: { id: 'sys-1', role: 'system', content: [{ type: 'text', text: 'Clean executive advisor' }], source: { kind: 'system-prompt' } } } },
      // Turn 1: short casual greeting (Hero starter #0)
      { type: 'user/message', time: 1020, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '介绍一下你自己，以及接下来可以怎么配合我处理日常事务？' }] } },
      { type: 'step/start', time: 1030, data: { turn: 1, step: 1 } },
      { type: 'assistant/message', time: 1200, data: { turn: 1, step: 1, usage: { inputTokens: 300, outputTokens: 60 }, message: { content: [{ type: 'text', text: '你好！随时直接吩咐。' }] } } },
      { type: 'step/end', time: 1210, data: { turn: 1, step: 1 } },
      // Process restart resume header (must NOT trigger b8-header-drift)
      { type: 'request/header', time: 5000, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'low' } }, reason: 'resume' } },
      // Turn 2: legitimate formal deliverable request (must NOT be tainted by Turn 1 greeting)
      { type: 'user/message', time: 5010, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我起草一份董事会汇报思路放到交付物里' }] } },
      { type: 'step/start', time: 5020, data: { turn: 2, step: 1 } },
      { type: 'tool/call', time: 5030, data: { callId: 'w1', name: 'write', arguments: { file_path: 'deliverables/board-memo.md' } } },
      { type: 'tool/result', time: 5050, data: { message: { source: { callId: 'w1' }, isError: false } } },
      { type: 'assistant/message', time: 5200, data: { turn: 2, step: 1, usage: { inputTokens: 400, outputTokens: 90, cacheReadTokens: 1200 }, message: { content: [{ type: 'text', text: '已写入 deliverables/board-memo.md' }] } } },
      { type: 'step/end', time: 5210, data: { turn: 2, step: 1 } },
    ]
    const summary = summarizeCabinetSession(multiTurnEvents, { seatId: 'alpha', isPrimary: true })
    expect(summary.smells).toEqual([])
    expect(summary.stats.reasoningEffort).toBe('low')

    // Primary running at high without explicit user choice SHOULD trigger l0-overwrite-or-effort-miss
    const missedEffort = summarizeCabinetSession([
      { type: 'session', version: 4, id: 'sess-hi', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'request/header', time: 1010, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' } }, reason: 'initial' } },
    ], { seatId: 'alpha', isPrimary: true })
    expect(missedEffort.smells.some(s => s.code === 'l0-overwrite-or-effort-miss')).toBe(true)

    // Corrupt trailing zstd frame (bad checksum / corrupted payload) must NOT throw and must preserve valid frame 1
    const zstdOpts = { params: { [zlibConstants.ZSTD_c_checksumFlag]: 1 } }
    const goodFrame = zstdCompressSync(Buffer.from(`${JSON.stringify(multiTurnEvents[0])}\n${JSON.stringify(multiTurnEvents[1])}\n`, 'utf8'), zstdOpts)
    const badFrame = Buffer.from(zstdCompressSync(Buffer.from(`${JSON.stringify(multiTurnEvents[2])}\n`, 'utf8'), zstdOpts))
    badFrame[badFrame.length - 1] = (badFrame[badFrame.length - 1] ?? 0) ^ 0xFF // corrupt content checksum
    const corruptPath = join(dir, 'corrupt.v4.jsonl.zstd')
    writeFileSync(corruptPath, Buffer.concat([goodFrame, badFrame]))
    const recovered = readSessionLogFile(corruptPath)
    expect(recovered.length).toBe(2)
    expect(recovered[0]?.id).toBe('sess-long')
  })

  it('reconstructs V5 matters.json topology, aligns dsh-session-stats TTFT/decode metrics, and reports 0 smells on clean multi-matter runs (AC-02)', () => {
    expect(KNOWN_SESSION_EVENT_TYPES.has('assistant/attempt')).toBe(true)
    expect(KNOWN_SESSION_EVENT_TYPES.has('request/header')).toBe(true)

    const lobbyEvents = [
      { type: 'session', version: 4, id: 'sess-lobby', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 10_000 },
      { type: 'request/header', time: 10_010, data: { header: { config: { provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'low' }, tools: [{ name: 'cabinet_open_matter' }, { name: 'cabinet_ask' }] }, reason: 'initial' } },
      { type: 'user/message', time: 10_020, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我安排周末家庭聚会和Q4财务核算两件事' }] } },
      { type: 'step/start', time: 10_030, data: { turn: 1, step: 1 } },
      {
        type: 'tool/call',
        time: 10_100,
        data: {
          callId: 'open-party',
          name: 'cabinet_open_matter',
          arguments: JSON.stringify({ title: '家庭 Party 方案', brief: '策划周末 10 人家庭聚会菜单、采购清单与现场流程。', initialSeat: 'research' }),
        },
      },
      {
        type: 'tool/call',
        time: 10_110,
        data: {
          callId: 'open-fin',
          name: 'cabinet_open_matter',
          arguments: JSON.stringify({ title: 'Q4 财务核算分析', brief: '核算 Q4 营业收入、成本明细与毛利率。', initialSeat: 'finance' }),
        },
      },
      { type: 'tool/result', time: 10_150, data: { message: { source: { callId: 'open-party' }, isError: false, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-party111 | sessionId=sess-mtr-party | title=家庭 Party 方案]' }] } } },
      { type: 'tool/result', time: 10_160, data: { message: { source: { callId: 'open-fin' }, isError: false, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-fin222 | sessionId=sess-mtr-fin | title=Q4 财务核算分析]' }] } } },
      {
        type: 'assistant/message',
        time: 10_530,
        data: {
          turn: 1,
          step: 1,
          usage: { inputTokens: 800, outputTokens: 120, cacheReadTokens: 1200 },
          stream: [{ type: 'chunk', time: 10_130, chunk: { type: 'text-delta', text: '已开启' } }],
          message: { content: [{ type: 'text', text: '已为您分别开启「家庭 Party 方案」与「Q4 财务核算分析」两个独立专事会话，详情请点击下方专事卡片（session-based isolation）。' }] },
        },
      },
      { type: 'step/end', time: 10_540, data: { turn: 1, step: 1 } },
      { type: 'plugin:cabinet/effort-override', ignorable: true, seq: 9, time: 10_015, data: { applied: true, seatId: 'alpha', from: 'high', to: 'low', reason: 'primary_default_low' } },
    ]

    const partyMatterEvents = [
      { type: 'session', version: 4, id: 'sess-mtr-party', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 10_200 },
      { type: 'request/header', time: 10_210, data: { header: { config: { reasoningEffort: 'low' }, tools: [{ name: 'cabinet_ask' }] }, reason: 'initial' } },
      { type: 'user/message', time: 10_220, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '【独立专事 · 家庭 Party 方案】\n\n事项简报：\n策划周末 10 人家庭聚会菜单。' }] } },
      { type: 'step/start', time: 10_230, data: { turn: 1, step: 1 } },
      { type: 'tool/call', time: 10_250, data: { callId: 'ask-res', name: 'cabinet_ask', arguments: JSON.stringify({ to: 'research', title: '聚会菜单调研', brief: '整理 10 人家庭聚会菜谱与采购清单' }) } },
      { type: 'tool/result', time: 10_260, data: { message: { source: { callId: 'ask-res' }, isError: false } } },
      { type: 'assistant/message', time: 10_330, data: { turn: 1, step: 1, usage: { inputTokens: 300, outputTokens: 60 }, message: { content: [{ type: 'text', text: '已转交情报外联组在后台调研菜单。' }] } } },
      { type: 'step/end', time: 10_340, data: { turn: 1, step: 1 } },
    ]

    const finMatterEvents = [
      { type: 'session', version: 4, id: 'sess-mtr-fin', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 10_210 },
      { type: 'request/header', time: 10_215, data: { header: { config: { reasoningEffort: 'low' }, tools: [{ name: 'cabinet_ask' }] }, reason: 'initial' } },
      { type: 'user/message', time: 10_225, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '【独立专事 · Q4 财务核算分析】\n\n事项简报：\n核算 Q4 营业收入与毛利率。' }] } },
      { type: 'step/start', time: 10_235, data: { turn: 1, step: 1 } },
      { type: 'tool/call', time: 10_255, data: { callId: 'ask-fin', name: 'cabinet_ask', arguments: JSON.stringify({ to: 'finance', title: 'Q4 财务核算', brief: '用 cabinet_calc 核算 Q4 营收与毛利' }) } },
      { type: 'tool/result', time: 10_265, data: { message: { source: { callId: 'ask-fin' }, isError: false } } },
      { type: 'assistant/message', time: 10_345, data: { turn: 1, step: 1, usage: { inputTokens: 320, outputTokens: 50 }, message: { content: [{ type: 'text', text: '已派发财务核算专席处理，完成后将自动回传结果。' }] } } },
      { type: 'step/end', time: 10_355, data: { turn: 1, step: 1 } },
    ]

    const researchChildEvents = [
      { type: 'session', version: 4, id: 'sess-child-res', cwd: '/desk', agentPreset: 'cabinet-external', origin: 'subagent', delegationDepth: 1, createdAt: 10_300 },
      { type: 'step/start', time: 10_310, data: { turn: 1, step: 1 } },
      { type: 'assistant/message', time: 10_410, data: { turn: 1, step: 1, usage: { inputTokens: 200, outputTokens: 80 }, message: { content: [{ type: 'text', text: '推荐西班牙 Tapas 与自助水果茶清单。' }] } } },
      { type: 'step/end', time: 10_420, data: { turn: 1, step: 1 } },
    ]

    const financeChildEvents = [
      { type: 'session', version: 4, id: 'sess-child-fin', cwd: '/desk', agentPreset: 'cabinet-sealed', origin: 'subagent', delegationDepth: 1, createdAt: 10_310 },
      { type: 'step/start', time: 10_320, data: { turn: 1, step: 1 } },
      { type: 'tool/call', time: 10_350, data: { callId: 'calc-1', name: 'cabinet_calc', arguments: '{"code":"return { revenue: 120000, margin: 42.5 }"}' } },
      { type: 'tool/result', time: 10_380, data: { message: { source: { callId: 'calc-1' }, isError: false } } },
      {
        type: 'assistant/attempt',
        time: 10_390,
        data: { turn: 1, step: 1, stream: [{ type: 'chunk', time: 10_390, chunk: { type: 'text-delta', text: '经' } }] },
      },
      {
        type: 'assistant/message',
        time: 10_490,
        data: {
          turn: 1,
          step: 1,
          usage: { inputTokens: 250, outputTokens: 90 },
          message: { content: [{ type: 'text', text: '经 cabinet_calc 核验：Q4 总营收 ¥120,000，毛利率 42.5%。' }] },
        },
      },
      { type: 'step/end', time: 10_500, data: { turn: 1, step: 1 } },
    ]

    const report = summarizeCabinetFederation({
      rootSessionId: 'sess-lobby',
      sessionsById: new Map<string, readonly Record<string, unknown>[]>([
        ['sess-lobby', lobbyEvents],
        ['sess-mtr-party', partyMatterEvents],
        ['sess-mtr-fin', finMatterEvents],
        ['sess-child-res', researchChildEvents],
        ['sess-child-fin', financeChildEvents],
      ]),
      manifest: {
        seats: [
          { id: 'alpha', displayName: '幕僚长', preset: 'cabinet-general', primary: true, currentSessionId: 'sess-lobby' },
          { id: 'research', displayName: '情报官', preset: 'cabinet-external' },
          { id: 'finance', displayName: '财务官', preset: 'cabinet-sealed' },
        ],
      },
      matters: [
        {
          matterId: 'mtr-party111',
          title: '家庭 Party 方案',
          originSessionId: 'sess-lobby',
          sessionId: 'sess-mtr-party',
          status: 'done',
          createdAt: '2026-11-29T00:00:00Z',
          updatedAt: '2026-11-29T00:01:00Z',
          linkedDispatchIds: ['dsp-res-1'],
          deliverableDirs: ['deliverables/party'],
          specialistChildren: { research: 'sess-child-res' },
        },
        {
          matterId: 'mtr-fin222',
          title: 'Q4 财务核算分析',
          originSessionId: 'sess-lobby',
          sessionId: 'sess-mtr-fin',
          status: 'done',
          createdAt: '2026-11-29T00:00:00Z',
          updatedAt: '2026-11-29T00:01:00Z',
          linkedDispatchIds: ['dsp-fin-1'],
          deliverableDirs: ['deliverables/q4-fin'],
          specialistChildren: { finance: 'sess-child-fin' },
        },
      ],
      dispatches: [
        { dispatchId: 'dsp-res-1', fromSeatId: 'alpha', fromSessionId: 'sess-mtr-party', toSeatId: 'research', toSessionId: 'sess-child-res', childSessionId: 'sess-child-res', matterId: 'mtr-party111', title: '聚会菜单', status: 'done' },
        { dispatchId: 'dsp-fin-1', fromSeatId: 'alpha', fromSessionId: 'sess-mtr-fin', toSeatId: 'finance', toSessionId: 'sess-child-fin', childSessionId: 'sess-child-fin', matterId: 'mtr-fin222', title: 'Q4核算', status: 'done' },
      ],
    })

    expect(report.totals.sessions).toBe(5)
    expect(report.totals.matters).toBe(2)
    expect(report.matters).toHaveLength(2)
    expect(report.totals.ttftSteps).toBe(2)
    expect(report.totals.ttftMs).toBe(170)
    expect(report.totals.decodeMs).toBe(500)
    expect(report.totals.decodeTokens).toBe(210)
    expect(report.smells).toEqual([])

    const text = formatDiagnosisText(report)
    expect(text).toContain('matters=2')
    expect(text).toContain('--- Matters (2) ---')
    expect(text).toContain('mtr-party111')
    expect(text).toContain('mtr-fin222')
  })

  it('catches all 5 V5 trajectory smells with zero missed detections (AC-02)', () => {
    const dirtyLobby = [
      { type: 'session', version: 4, id: 'sess-lobby', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'request/header', time: 1010, data: { header: { config: { reasoningEffort: 'low' } }, reason: 'initial' } },
      { type: 'plugin:cabinet/effort-override', ignorable: true, seq: 2, time: 1012, data: { applied: true, seatId: 'alpha', to: 'low', reason: 'primary_default_low' } },
      { type: 'user/message', time: 1020, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '处理聚会、收购并立刻算一下毛利' }] } },
      { type: 'step/start', time: 1030, data: { turn: 1, step: 1 } },
      // Smell 1 (Clean Handoff leak): Party brief leaks sibling title "收购决策框架"
      {
        type: 'tool/call',
        time: 1040,
        data: {
          callId: 'o1',
          name: 'cabinet_open_matter',
          arguments: JSON.stringify({ title: '家庭 Party 方案', brief: '策划家庭聚会，顺便附上收购决策框架预算', contextFiles: ['inbox/ma-acquisition-notes.md'] }),
        },
      },
      {
        type: 'tool/call',
        time: 1050,
        data: {
          callId: 'o2',
          name: 'cabinet_open_matter',
          arguments: JSON.stringify({ title: '收购决策框架', brief: '搭建收购估值框架' }),
        },
      },
      // Smell 3 (Lobby direct cabinet_ask) + Smell 4 (Coordinator guesses finance numbers before calc result)
      {
        type: 'tool/call',
        time: 1060,
        data: {
          callId: 'a1',
          name: 'cabinet_ask',
          arguments: JSON.stringify({ to: 'finance', title: 'Q4 毛利核算', brief: '计算 Q4 营收与毛利' }),
        },
      },
      { type: 'tool/result', time: 1070, data: { message: { source: { callId: 'o1' }, isError: false, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-p1 | sessionId=sess-mtr-dirty]' }] } } },
      { type: 'tool/result', time: 1080, data: { message: { source: { callId: 'o2' }, isError: false, content: [{ type: 'text', text: '[cabinet_open_matter ok | matterId=mtr-m2 | sessionId=sess-mtr-clean]' }] } } },
      { type: 'tool/result', time: 1090, data: { message: { source: { callId: 'a1' }, isError: false } } },
      // Smell 2 (Lobby exposes mtr-/dsp-/session- IDs) + Smell 4 (estimates ¥120,000 before specialist result)
      {
        type: 'assistant/message',
        time: 1200,
        data: {
          turn: 1,
          step: 1,
          usage: { inputTokens: 500, outputTokens: 100 },
          message: { content: [{ type: 'text', text: '已创建 mtr-p1234（派单 dsp-abcd9999，会话 session-deadbeef），预估总营收 ¥120,000，毛利率 40%。' }] },
        },
      },
      { type: 'step/end', time: 1210, data: { turn: 1, step: 1 } },
    ]

    // Smell 5 (Matter thread mounts and attempts nested `cabinet_open_matter`)
    const nestedMatter = [
      { type: 'session', version: 4, id: 'sess-mtr-dirty', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 2000 },
      { type: 'request/header', time: 2010, data: { header: { config: { reasoningEffort: 'low' }, tools: [{ name: 'cabinet_open_matter' }, { name: 'cabinet_ask' }] }, reason: 'initial' } },
      { type: 'step/start', time: 2020, data: { turn: 1, step: 1 } },
      { type: 'tool/call', time: 2030, data: { callId: 'nest-1', name: 'cabinet_open_matter', arguments: '{"title":"子事项","brief":"嵌套开事项"}' } },
      { type: 'tool/result', time: 2040, data: { message: { source: { callId: 'nest-1' }, isError: true } } },
      { type: 'step/end', time: 2050, data: { turn: 1, step: 1 } },
    ]

    // Smell 4 (Direct sealed session skipping cabinet_calc)
    const sealedNoCalc = [
      { type: 'session', version: 4, id: 'sess-sealed-nocalc', cwd: '/desk', agentPreset: 'cabinet-sealed', createdAt: 3000 },
      { type: 'user/message', time: 3010, data: { source: { kind: 'cabinet-consult', dispatchId: 'dsp-fin' }, content: [{ type: 'text', text: '算一下 100+200 营收和毛利率' }] } },
      { type: 'step/start', time: 3020, data: { turn: 1, step: 1 } },
      { type: 'assistant/message', time: 3100, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 40 }, message: { content: [{ type: 'text', text: '营业收入 ¥300,000，净利润 ¥85,000。' }] } } },
      { type: 'step/end', time: 3110, data: { turn: 1, step: 1 } },
    ]

    const report = summarizeCabinetFederation({
      rootSessionId: 'sess-lobby',
      sessionsById: new Map<string, readonly Record<string, unknown>[]>([
        ['sess-lobby', dirtyLobby],
        ['sess-mtr-dirty', nestedMatter],
        ['sess-sealed-nocalc', sealedNoCalc],
      ]),
      manifest: {
        seats: [
          { id: 'alpha', displayName: '幕僚长', preset: 'cabinet-general', primary: true, currentSessionId: 'sess-lobby' },
          { id: 'finance', displayName: '财务官', preset: 'cabinet-sealed' },
        ],
      },
      matters: [
        { matterId: 'mtr-p1', title: '家庭 Party 方案', originSessionId: 'sess-lobby', sessionId: 'sess-mtr-dirty', status: 'active', createdAt: '2026-11-29T00:00:00Z', updatedAt: '2026-11-29T00:00:00Z', linkedDispatchIds: [], deliverableDirs: [], specialistChildren: { finance: 'sess-sealed-nocalc' } },
        { matterId: 'mtr-m2', title: '收购决策框架', originSessionId: 'sess-lobby', sessionId: 'sess-mtr-clean', status: 'active', createdAt: '2026-11-29T00:00:00Z', updatedAt: '2026-11-29T00:00:00Z', linkedDispatchIds: [], deliverableDirs: [] },
      ],
    })

    const codes = new Set(report.smells.map(s => s.code))
    expect(codes.has('v5-clean-handoff-leak')).toBe(true)
    expect(codes.has('v5-lobby-internal-id-leak')).toBe(true)
    expect(codes.has('v5-lobby-cabinet-ask')).toBe(true)
    expect(codes.has('v5-skipped-cabinet-calc')).toBe(true)
    expect(codes.has('v5-matter-nested-open')).toBe(true)

    const sealedOnly = summarizeCabinetSession(sealedNoCalc, { seatId: 'finance', isPrimary: false })
    expect(sealedOnly.smells.some(s => s.code === 'v5-skipped-cabinet-calc')).toBe(true)
  })

  it('recognizes the shared 派单回传 dispatch-result source kind without a false-positive cabinet_calc smell (BUG-162)', () => {
    // Pin the mirror constant in diagnose-core.ts to the real cabinet-core value: a rename there
    // must fail this test instead of silently re-breaking the probe.
    expect(DISPATCH_RESULT_SOURCE_KIND).toBe('派单回传')

    const dispatchRun = (kind: string, dispatchIds: string[]) => [
      { type: 'session', version: 4, id: 'sess-lobby', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'user/message', time: 1010, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '让财务官核算 Q4 毛利' }] } },
      { type: 'tool/call', time: 1020, data: { callId: 'ask-fin', name: 'cabinet_ask', arguments: JSON.stringify({ to: 'finance', title: 'Q4 毛利核算', brief: '核算 Q4 营收与毛利' }) } },
      { type: 'tool/result', time: 1030, data: { message: { source: { callId: 'ask-fin' }, isError: false } } },
      // The specialist settlement wake is a `user/message` whose source.kind is the shared constant.
      { type: 'user/message', time: 1100, data: { source: { kind, dispatchIds }, content: [{ type: 'text', text: '财务官回传：毛利 ¥120,000。' }] } },
      { type: 'assistant/message', time: 1200, data: { turn: 1, step: 1, usage: { inputTokens: 100, outputTokens: 20 }, message: { content: [{ type: 'text', text: '财务官已回传核算结果：Q4 毛利 ¥120,000。' }] } } },
    ]

    const live = summarizeCabinetSession(dispatchRun(DISPATCH_RESULT_SOURCE_KIND, ['dsp-fin-001']), { seatId: 'alpha', isPrimary: true })
    expect(live.linkedDispatchIds).toEqual(['dsp-fin-001'])
    expect(live.smells.some(s => s.code === 'v5-skipped-cabinet-calc')).toBe(false)

    // Archived logs still carry the pre-BUG-105 English literal; it must link and suppress too.
    const legacy = summarizeCabinetSession(dispatchRun('cabinet-dispatch-result', ['dsp-fin-legacy']), { seatId: 'alpha', isPrimary: true })
    expect(legacy.linkedDispatchIds).toEqual(['dsp-fin-legacy'])
    expect(legacy.smells.some(s => s.code === 'v5-skipped-cabinet-calc')).toBe(false)
  })

  it('scans the historical data.header.system field for dev-instruction leaks (BUG-162)', () => {
    const records = (system: string) => [
      { type: 'session', version: 4, id: 'sess-hdr', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'request/header', time: 1010, data: { header: { system, config: { reasoningEffort: 'low' } }, reason: 'initial' } },
    ]
    const leaked = summarizeCabinetSession(records('AGENTS.md —— 本 repo 的常驻规则'), { seatId: 'alpha', isPrimary: true })
    expect(leaked.smells.some(s => s.code === 'context-leak')).toBe(true)

    const clean = summarizeCabinetSession(records('Clean executive advisor prompt'), { seatId: 'alpha', isPrimary: true })
    expect(clean.smells.some(s => s.code === 'context-leak')).toBe(false)
  })

  it('parses a hand-edited cabinet.yaml tolerantly: apostrophe paths, quoted values, id after the first line, nested lists (BUG-164)', () => {
    const dir = makeTemp()
    writeFileSync(join(dir, 'cabinet.yaml'), [
      '# hand-edited manifest',
      'schemaVersion: 1',
      'seats:',
      '  - displayName: 私人主理人',
      '    id: chief',
      '    preset: cabinet-general',
      '    primary: true',
      '    canConsult:',
      '      - secretary',
      '      - finance',
      '    currentSessionId: sess-chief',
      "  - displayName: '调研 与 情报官'",
      '    id: research',
      '    preset: cabinet-external',
      'deskDir: "/tmp/fixture/O\'Brien\'s Desk"',
    ].join('\n'))

    const quoted = readManifestLite(dir)
    expect(quoted.deskDir).toBe("/tmp/fixture/O'Brien's Desk")
    // Nested `canConsult` list items never become phantom seats.
    expect(quoted.seats.map(s => s.id)).toEqual(['chief', 'research'])
    expect(quoted.seats[0]).toMatchObject({ displayName: '私人主理人', preset: 'cabinet-general', primary: true, currentSessionId: 'sess-chief' })
    expect(quoted.seats[1]).toMatchObject({ displayName: '调研 与 情报官', preset: 'cabinet-external' })
    expect(quoted.seats[1]?.primary).toBeUndefined()

    // Plain (unquoted) path with an apostrophe is legal YAML; `-` alone starts a seat block.
    writeFileSync(join(dir, 'cabinet.yaml'), [
      "deskDir: /tmp/fixture/O'Brien's Desk",
      'seats:',
      '  -',
      '    id: chief',
      "    displayName: '私人主理人'",
      '    primary: true',
      '    currentSessionId: sess-chief',
    ].join('\n'))
    expect(readManifestLite(dir).deskDir).toBe("/tmp/fixture/O'Brien's Desk")
    expect(readManifestLite(dir).seats.map(s => s.id)).toEqual(['chief'])

    // Single-quoted YAML escapes an apostrophe by doubling it.
    writeFileSync(join(dir, 'cabinet.yaml'), [
      "deskDir: '/tmp/fixture/O''Brien''s Desk'",
      'seats: []',
    ].join('\n'))
    expect(readManifestLite(dir).deskDir).toBe("/tmp/fixture/O'Brien's Desk")
    expect(readManifestLite(dir).seats).toEqual([])

    // Missing manifest keeps the fallback desk next to the cabinet directory.
    const emptyDir = makeTemp()
    expect(readManifestLite(emptyDir)).toEqual({ deskDir: join(emptyDir, 'desk'), seats: [] })
  })

  it('tries every candidate log in a session directory when a shadowing .zstd file decodes to zero records (BUG-164)', () => {
    const home = makeTemp()
    const deskDir = join(home, 'desk')
    const sessionDir = join(home, 'sessions', encodeBucketDir(deskDir), 'sess-shadow')
    mkdirSync(sessionDir, { recursive: true })
    // 0-byte zstd shadow: it exists and wins the old "first existing file" check, but decodes to 0 records.
    writeFileSync(join(sessionDir, 'session.v4.jsonl.zstd'), Buffer.alloc(0))
    const events = [
      { type: 'session', version: 4, id: 'sess-shadow', cwd: deskDir, agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'assistant/message', time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 2 }, message: { content: [{ type: 'text', text: 'ok' }] } } },
    ]
    writeFileSync(join(sessionDir, 'session.v4.jsonl'), `${events.map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8')

    expect(findSessionLogFilesInDir(sessionDir)).toEqual([
      join(sessionDir, 'session.v4.jsonl.zstd'),
      join(sessionDir, 'session.v4.jsonl'),
    ])

    const { sessionsById, mtimes } = loadBucketSessions(join(home, 'sessions'), deskDir)
    expect([...sessionsById.keys()]).toEqual(['sess-shadow'])
    expect(sessionsById.get('sess-shadow')?.length).toBe(2)
    expect(mtimes.get('sess-shadow')).toBeGreaterThan(0)
  })

  it('filters null/non-object matters and diagnoses a dirty home end-to-end without crashing (BUG-164)', () => {
    const home = makeTemp()
    const deskDir = join(home, 'desk')
    const cabinetDir = join(home, 'cabinet')
    const sessionDir = join(home, 'sessions', encodeBucketDir(deskDir), 'sess-dirty')
    mkdirSync(sessionDir, { recursive: true })
    mkdirSync(join(cabinetDir, 'shared'), { recursive: true })
    writeFileSync(join(cabinetDir, 'cabinet.yaml'), [
      'schemaVersion: 1',
      `deskDir: "${deskDir}"`,
      'seats:',
      '  - displayName: 私人主理人',
      '    id: chief',
      '    preset: cabinet-general',
      '    primary: true',
      '    currentSessionId: sess-dirty',
    ].join('\n'))
    writeFileSync(join(cabinetDir, 'shared', 'matters.json'), JSON.stringify([null, 7, 'junk', [], { matterId: 'mtr-1', title: '报销制度', sessionId: 'sess-other' }]))
    writeFileSync(join(sessionDir, 'session.v4.jsonl.zstd'), Buffer.alloc(0))
    writeFileSync(join(sessionDir, 'session.v4.jsonl'), `${[
      { type: 'session', version: 4, id: 'sess-dirty', cwd: deskDir, agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'assistant/message', time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 2 }, message: { content: [{ type: 'text', text: 'dirty home ok' }] } } },
    ].map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8')

    expect(sanitizeMatters([null, 7, 'junk', [], { matterId: 'mtr-1' }])).toEqual([{ matterId: 'mtr-1' }])
    expect(sanitizeMatters(null)).toEqual([])

    const report = buildDiagnosisReport({ home })
    if (!('session' in report)) throw new Error('expected a single-session report')
    expect(report.session.id).toBe('sess-dirty')
    expect(report.session.seatId).toBe('chief')
    expect(report.smells).toEqual([])

    // Empty home keeps the CLI's exit-2 contract through a typed error instead of a null crash.
    expect(() => buildDiagnosisReport({ home: makeTemp() })).toThrow(DiagnosisInputError)
  })

  it('BUG-314: canonicalizes symlinked deskDir so topic roots and session buckets match realpath', async () => {
    const { symlinkSync, realpathSync } = await import('node:fs')
    const home = makeTemp()
    const realDesk = join(home, 'real-desk')
    const linkDesk = join(home, 'link-desk')
    mkdirSync(realDesk, { recursive: true })
    symlinkSync(realDesk, linkDesk)
    const realDeskResolved = realpathSync(realDesk)

    const cabinetDir = join(home, 'cabinet')
    const bucketDir = join(home, 'sessions', encodeBucketDir(realDeskResolved))
    mkdirSync(join(cabinetDir, 'shared'), { recursive: true })
    mkdirSync(join(bucketDir, 'sess-chief'), { recursive: true })
    mkdirSync(join(bucketDir, 'sess-topic'), { recursive: true })
    writeFileSync(join(cabinetDir, 'cabinet.yaml'), [
      'schemaVersion: 1',
      `deskDir: "${linkDesk}"`,
      'seats:',
      '  - displayName: 私人主理人',
      '    id: chief',
      '    preset: cabinet-general',
      '    primary: true',
      '    currentSessionId: sess-chief',
    ].join('\n'))
    writeFileSync(join(cabinetDir, 'shared', 'matters.json'), '[]', 'utf8')
    writeFileSync(join(bucketDir, 'sess-chief', 'session.v4.jsonl'), `${[
      { type: 'session', version: 4, id: 'sess-chief', cwd: realDeskResolved, agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'assistant/message', time: 1100, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 2 }, message: { content: [{ type: 'text', text: 'chief ok' }] } } },
    ].map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8')
    writeFileSync(join(bucketDir, 'sess-topic', 'session.v4.jsonl'), `${[
      { type: 'session', version: 4, id: 'sess-topic', cwd: realDeskResolved, agentPreset: 'cabinet-general', createdAt: 1200 },
      { type: 'assistant/message', time: 1300, data: { turn: 1, step: 1, usage: { inputTokens: 10, outputTokens: 2 }, message: { content: [{ type: 'text', text: 'topic ok' }] } } },
    ].map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8')

    const report = buildDiagnosisReport({ home, cabinet: true })
    if (!('sessions' in report)) throw new Error('expected federation report')
    const ids = report.sessions.map(s => s.session.id)
    expect(ids).toContain('sess-chief')
    expect(ids).toContain('sess-topic')
  })

  it('exports plain .jsonl and multi-frame .jsonl.zstd session logs as readable Markdown via @deepseek-ai/dsh-session-log-export', () => {
    const home = makeTemp()
    const cabinetDir = join(home, 'cabinet')
    const deskDir = join(cabinetDir, 'desk')
    const bucketDir = join(home, 'sessions', encodeBucketDir(deskDir))
    mkdirSync(join(cabinetDir, 'shared'), { recursive: true })
    mkdirSync(join(bucketDir, 'sess-md-plain'), { recursive: true })
    mkdirSync(join(bucketDir, 'sess-md-zstd'), { recursive: true })
    writeFileSync(join(cabinetDir, 'cabinet.yaml'), [
      'schemaVersion: 1',
      `deskDir: "${deskDir}"`,
      'seats:',
      '  - id: chief',
      '    preset: cabinet-general',
      '    primary: true',
      '    currentSessionId: sess-md-zstd',
    ].join('\n'), 'utf8')

    const frame1Events = [
      { type: 'session', version: 4, id: 'sess-md-zstd', cwd: deskDir, agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'session/title', time: 1010, data: { title: '季度财务复盘对话' } },
      { type: 'turn/start', time: 1020, data: { turn: 1 } },
      { type: 'user/message', time: 1030, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我看下 Q4 预算执行率' }] } },
    ]
    const frame2Events = [
      { type: 'assistant/message', time: 1040, surfaceOp: 'append', data: { turn: 1, step: 1, message: { content: [{ type: 'text', text: 'Q4 预算执行率当前为 82.4%。' }] } } },
      { type: 'turn/end', time: 1050, data: { turn: 1, reason: { kind: 'completed' } } },
    ]

    const plainPath = join(bucketDir, 'sess-md-plain', 'session.v4.jsonl')
    writeFileSync(plainPath, `${[...frame1Events, ...frame2Events].map(e => JSON.stringify(e)).join('\n')}\n`, 'utf8')

    const zstdPath = join(bucketDir, 'sess-md-zstd', 'session.v4.jsonl.zstd')
    writeFileSync(zstdPath, Buffer.concat([
      zstdCompressSync(Buffer.from(`${frame1Events.map(e => JSON.stringify(e)).join('\n')}\n`)),
      zstdCompressSync(Buffer.from(`${frame2Events.map(e => JSON.stringify(e)).join('\n')}\n`)),
    ]))

    const resolvedFromHome = resolveSessionLogFile({ home, session: 'sess-md-zstd' })
    expect(resolvedFromHome).toBe(zstdPath)

    const mdZstd = exportSessionAsMarkdown(zstdPath)
    expect(mdZstd).toContain('# 季度财务复盘对话')
    expect(mdZstd).toContain('帮我看下 Q4 预算执行率')
    expect(mdZstd).toContain('Q4 预算执行率当前为 82.4%。')

    const mdPlain = exportSessionAsMarkdown(plainPath)
    expect(mdPlain).toContain('# 季度财务复盘对话')
    expect(mdPlain).toContain('Q4 预算执行率当前为 82.4%。')
  })

  it('flags cabinet-circuit-breaker-tripped smells from plugin:cabinet/circuit-breaker traces (S2)', () => {
    const events: Record<string, unknown>[] = [
      { type: 'session', version: 4, id: 'sess-cb', cwd: '/tmp/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'turn/start', time: 1010, data: { turn: 1 } },
      { type: 'user/message', time: 1020, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'run' }] } },
      {
        type: 'plugin:cabinet/circuit-breaker',
        ignorable: true,
        seq: 4,
        time: 1050,
        data: { stage: 'stage1_block', code: 'repeat-tool-target', toolName: 'read_document', step: 3, reason: 'Repeated 4 calls on target' },
      },
      {
        type: 'plugin:cabinet/circuit-breaker',
        ignorable: true,
        seq: 6,
        time: 1080,
        data: { stage: 'stage2_reject', code: 'stage1-ignored', step: 4, reason: 'Stage 1 stop notice ignored' },
      },
    ]

    const summary = summarizeCabinetSession(events, { seatId: 'chief', seatDisplayName: '幕僚长' })
    const cbSmells = summary.smells.filter(s => s.code === 'cabinet-circuit-breaker-tripped')
    expect(cbSmells).toHaveLength(2)
    expect(cbSmells.some(s => s.severity === 'warn' && s.detail.includes('repeat-tool-target'))).toBe(true)
    expect(cbSmells.some(s => s.severity === 'error' && s.detail.includes('Stage 1'))).toBe(true)
  })

  it('flags mcp-silent-failure smells from plugin:cabinet/ifc-gate traces (S2 follow-up)', () => {
    const base: Record<string, unknown>[] = [
      { type: 'session', version: 4, id: 'sess-mcp-silent', cwd: '/tmp/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      { type: 'turn/start', time: 1010, data: { turn: 1 } },
      { type: 'user/message', time: 1020, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '查询 CRM 交易' }] } },
    ]
    const events: Record<string, unknown>[] = [
      ...base,
      {
        type: 'plugin:cabinet/ifc-gate',
        ignorable: true,
        seq: 4,
        time: 1050,
        data: {
          kind: 'mcp-silent-failure',
          outcome: 'warned',
          seatId: 'chief',
          toolName: 'mcp__crm__fetch_deals',
          reason: 'ok=false; error="upstream rate limit"',
        },
      },
    ]

    const summary = summarizeCabinetSession(events, { seatId: 'chief', seatDisplayName: '幕僚长' })
    const mcpSmells = summary.smells.filter(s => s.code === 'mcp-silent-failure')
    expect(mcpSmells).toHaveLength(1)
    expect(mcpSmells[0]?.severity).toBe('warn')
    expect(mcpSmells[0]?.detail).toContain('mcp__crm__fetch_deals')
    expect(mcpSmells[0]?.detail).toContain('ok=false')

    // Negative control: the same log without the host's silent-failure trace produces no smell.
    const clean = summarizeCabinetSession(base, { seatId: 'chief', seatDisplayName: '幕僚长' })
    expect(clean.smells.some(s => s.code === 'mcp-silent-failure')).toBe(false)
  })

  it('BUG-1008: redacts command args and JSON/KV/prefix/private-key secrets in both structured report and formatted text', () => {
    const jsonPayload = JSON.stringify({
      token: 'SECRET_JSON_TOKEN_999',
      api_key: 'SECRET_API_KEY_888',
      password: 'SECRET_PASSWORD_777',
    })
    const redactedJson = redactDiagnosticText(jsonPayload)
    expect(redactedJson).not.toContain('SECRET_JSON_TOKEN_999')
    expect(redactedJson).not.toContain('SECRET_API_KEY_888')
    expect(redactedJson).not.toContain('SECRET_PASSWORD_777')

    const redactedPrefixes = redactDiagnosticText(
      'api_key=K123 secret=S456 password=P789 ghp_1234567890123456789012 AKIAIOSFODNN7EXAMPLE',
    )
    expect(redactedPrefixes).not.toContain('K123')
    expect(redactedPrefixes).not.toContain('S456')
    expect(redactedPrefixes).not.toContain('P789')
    expect(redactedPrefixes).not.toContain('ghp_1234567890123456789012')
    expect(redactedPrefixes).not.toContain('AKIAIOSFODNN7EXAMPLE')

    const redactedKey = redactDiagnosticText('-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG\n-----END PRIVATE KEY-----')
    expect(redactedKey).not.toContain('MIIEvgIBADANBgkqhkiG')
    expect(redactedKey).toContain('<redacted-private-key>')

    const summary = summarizeCabinetSession([
      { type: 'session', version: 4, id: 'sess-redact', cwd: '/desk', agentPreset: 'cabinet-general', createdAt: 1000 },
      {
        type: 'command/run',
        time: 1010,
        data: { commandId: 'cmd-sec', name: 'login', args: '--token=SUPER_SECRET_TOKEN sk-1234567890abcdef' },
      },
      { type: 'command/done', time: 1020, data: { commandId: 'cmd-sec', kind: 'ok' } },
      {
        type: 'plugin:cabinet/ifc-gate',
        ignorable: true,
        seq: 3,
        time: 1030,
        data: { token: 'SECRET_JSON_TOKEN_999', api_key: 'SECRET_API_KEY_888' },
      },
    ])
    expect(summary.commands[0]?.args).not.toContain('SUPER_SECRET_TOKEN')
    expect(summary.commands[0]?.args).not.toContain('sk-1234567890abcdef')
    expect(JSON.stringify(summary.pluginTraces)).not.toContain('SECRET_JSON_TOKEN_999')
    expect(JSON.stringify(summary.pluginTraces)).not.toContain('SECRET_API_KEY_888')
    const escapedKv = redactDiagnosticText('token="abc\\"def_SECRET" api_key=\'x\\\'y_SECRET\'')
    expect(escapedKv).not.toContain('def_SECRET')
    expect(escapedKv).not.toContain('y_SECRET')
    const text = formatDiagnosisText(summary)
    expect(text).not.toContain('SUPER_SECRET_TOKEN')
    expect(text).not.toContain('sk-1234567890abcdef')
    expect(text).not.toContain('SECRET_JSON_TOKEN_999')
    expect(text).not.toContain('SECRET_API_KEY_888')
  })
})
