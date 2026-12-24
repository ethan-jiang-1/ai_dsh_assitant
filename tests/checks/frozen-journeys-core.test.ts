/**
 * Unit + negative-control checks for `probes/cdp/frozen-journeys-core.ts` (`TE-S3` / `AC-06`).
 */
import { createServer } from 'node:http'
import { connect as netConnect } from 'node:net'
import type { Duplex } from 'node:stream'
import { Script } from 'node:vm'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSessionLog } from '@deepseek-ai/dsh-llm-replay'
import { afterEach, describe, expect, it } from 'vitest'
import {
  acknowledgeReloadConnectionLoss,
  buildFrozenReplayPatch,
  buildPinnedClockScript,
  buildProjectedChildSessionJsonl,
  buildReplayTextChunks,
  buildReplayToolCallChunks,
  classifyConsoleEvent,
  filterUnexpectedFailedRequests,
  stageIsolatedDevProfile,
  verifyFrozenJourneyDiskAndLogs,
  writeFrozenJourneyFailureEvidence,
} from '../../probes/cdp/frozen-journeys-core.ts'
import { startPrefixProxy } from '../../probes/cdp/prefix-proxy.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const TMP_BASE = join(REPO_ROOT, 'runtime', 'tmp', 'tests-frozen-journeys')

const tempDirs: string[] = []
afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

function mkHome(name: string): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const dir = join(TMP_BASE, `${name}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  mkdirSync(join(dir, 'cabinet', 'shared'), { recursive: true })
  mkdirSync(join(dir, 'cabinet', 'desk', 'deliverables', 'q4-audit'), { recursive: true })
  mkdirSync(join(dir, 'sessions', 'bucket-1'), { recursive: true })
  tempDirs.push(dir)
  return dir
}

describe('frozen CDP journeys core', () => {
  it('stages an isolated dev profile without writing back into the source profile', () => {
    const fakeRepo = join(TMP_BASE, `stage-repo-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    tempDirs.push(fakeRepo)
    const sourceProfile = join(fakeRepo, 'runtime', 'harness-home', 'profiles', 'dev')
    const sourceModules = join(sourceProfile, 'node_modules')
    mkdirSync(sourceModules, { recursive: true })
    writeFileSync(join(sourceProfile, 'package.json'), JSON.stringify({ name: 'fake-profile', dsh: { profile: { bundles: [] } } }), 'utf8')
    const probeHome = join(fakeRepo, 'probe-home')
    mkdirSync(probeHome, { recursive: true })

    const result = stageIsolatedDevProfile({ repoRoot: fakeRepo, probeHome, requireReplay: true })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.blockedReason).toContain('setup.sh')
    expect(existsSync(join(sourceModules, '@deepseek-ai', 'dsh-llm-replay'))).toBe(false)
  })

  it('emits valid v4 projected child JSONL parsed cleanly by @deepseek-ai/dsh-llm-replay', () => {
    const jsonl = buildProjectedChildSessionJsonl({
      id: 'child-check',
      createdAt: 1_783_953_000_005,
      calls: [
        buildReplayToolCallChunks('call-1', 'cabinet_calc', { expression: '1+2' }),
        buildReplayTextChunks('核验结论已落盘。'),
      ],
    })
    const events = parseSessionLog(jsonl)
    const assistantMessages = events.filter(e => e.type === 'assistant/message')
    expect(assistantMessages).toHaveLength(2)
  })

  it('builds isolated --patch overlay disabling live adapters and forcing compression=none JSONL', () => {
    const patch = buildFrozenReplayPatch({
      probeHome: '/probe/home',
      primaryScriptPath: '/probe/primary.json',
      childFiles: ['/probe/child.jsonl'],
    })
    expect(patch.find(r => r.id === 'llm-deepseek')).toMatchObject({ disabled: true })
    expect(patch.find(r => r.id === 'llm-deepseek-account')).toMatchObject({ disabled: true })
    expect(patch.find(r => r.id === 'session-title-llm')).toMatchObject({ disabled: true })
    expect(patch.find(r => r.id === 'session-persistence-jsonl')).toMatchObject({
      config: { root: '/probe/home/sessions', compression: 'none' },
    })
    const insertRow = patch.find(r => Array.isArray(r.insert))
    const inserted = insertRow?.insert as Array<{ id: string; config: { file: string; overrideFile: string } }> | undefined
    expect(inserted?.[0]?.id).toBe('llm-replay')
    expect(inserted?.[0]?.config.file).toBe('/probe/primary.json')
    expect(inserted?.[0]?.config.overrideFile).toBe('/probe/primary.json')
  })

  it('verifies complete UI+disk+session state and catches unarchived/missing mutations (negative control)', () => {
    const home = mkHome('disk-audit')
    const write = (rel: string, data: unknown): void => {
      writeFileSync(join(home, rel), typeof data === 'string' ? data : JSON.stringify(data), 'utf8')
    }

    write('cabinet/shared/matters.json', [{ matterId: 'm1', title: 'Q4预算复盘', status: 'archived', sessionId: 's-m1' }])
    write('cabinet/USER.md', '- 季度汇报偏好：先给差异矩阵\n')
    write('cabinet/shared/memory-proposals.json', [{ id: 'p1', status: 'applied' }])
    write('cabinet/shared/routines.json', [{ id: 'r1', enabled: true, lastRunAt: '2026-11-29T10:00:00Z', lastStatus: 'ok' }])
    write('cabinet/desk/deliverables/q4-audit/verify.json', { summary: 'ok' })
    write('sessions/bucket-1/s1.jsonl', [
      JSON.stringify({ type: 'session', version: 4, id: 's1' }),
      JSON.stringify({ type: 'user/message', data: { content: [{ type: 'text', text: '[Turn Intent Guidance]\n- deep' }] } }),
      JSON.stringify({ type: 'assistant/message' }),
      JSON.stringify({ type: 'assistant/message' }),
    ].join('\n'))
    write('sessions/bucket-1/s2.jsonl', [
      JSON.stringify({ type: 'session', version: 4, id: 's2' }),
      JSON.stringify({ type: 'assistant/message' }),
      JSON.stringify({ type: 'user/message', data: { source: { kind: 'user-question-reply' }, content: [{ type: 'text', text: '{"kind":"answer_to_pending_question"}' }] } }),
    ].join('\n'))

    const green = verifyFrozenJourneyDiskAndLogs({
      probeHome: home,
      expectedMatterTitle: 'Q4预算复盘',
      expectedMatterStatus: 'archived',
      expectedMemoryBullet: '先给差异矩阵',
      expectedProposalId: 'p1',
      expectedRoutineId: 'r1',
      expectedDeliverableDirName: 'q4-audit',
      expectedExactAssistantCalls: 3,
      expectedMinSessions: 2,
      requireTurnIntentGuidanceOnStep1: true,
      requireAnswerToPendingQuestion: true,
    })
    expect(green.ok).toBe(true)
    expect(green.problems).toEqual([])
    expect(existsSync(join(home, 'cabinet', 'USER.md'))).toBe(true)

    // Negative control: unarchived matter + replay call underrun + missing Step-1 turn-intent / pending-question reply fail loudly
    write('cabinet/shared/matters.json', [{ matterId: 'm1', title: 'Q4预算复盘', status: 'active', sessionId: 's-m1' }])
    write('sessions/bucket-1/s1.jsonl', [
      JSON.stringify({ type: 'session', version: 4, id: 's1' }),
      JSON.stringify({ type: 'assistant/message' }),
      JSON.stringify({ type: 'user/message', data: { content: [{ type: 'text', text: '[Turn Intent Guidance] too late (Step 2)' }] } }),
      JSON.stringify({ type: 'assistant/message' }),
    ].join('\n'))
    write('sessions/bucket-1/s2.jsonl', [
      JSON.stringify({ type: 'session', version: 4, id: 's2' }),
      JSON.stringify({ type: 'assistant/message' }),
    ].join('\n'))
    const red = verifyFrozenJourneyDiskAndLogs({
      probeHome: home,
      expectedMatterTitle: 'Q4预算复盘',
      expectedMatterStatus: 'archived',
      expectedMemoryBullet: '先给差异矩阵',
      expectedProposalId: 'p1',
      expectedRoutineId: 'r1',
      expectedDeliverableDirName: 'q4-audit',
      expectedExactAssistantCalls: 4,
      expectedMinSessions: 2,
      requireTurnIntentGuidanceOnStep1: true,
      requireAnswerToPendingQuestion: true,
    })
    expect(red.ok).toBe(false)
    expect(red.problems.some((p: string) => p.includes('expected archived'))).toBe(true)
    expect(red.problems.some((p: string) => p.includes('expected exact replay budget 4'))).toBe(true)
    expect(red.problems.some((p: string) => p.includes('[Turn Intent Guidance]'))).toBe(true)
    expect(red.problems.some((p: string) => p.includes('answer_to_pending_question'))).toBe(true)
  })

  it('fails the zero-approval invariant when any session log records approval/asked (静默运行铁律)', () => {
    const home = mkHome('approval-asks')
    const write = (rel: string, data: unknown): void => {
      writeFileSync(join(home, rel), typeof data === 'string' ? data : JSON.stringify(data), 'utf8')
    }

    write('cabinet/shared/matters.json', [{ matterId: 'm1', title: 'Q4预算复盘', status: 'archived' }])
    write('cabinet/USER.md', '- 季度汇报偏好：先给差异矩阵\n')
    write('cabinet/shared/memory-proposals.json', [{ id: 'p1', status: 'applied' }])
    write('cabinet/shared/routines.json', [{ id: 'r1', enabled: true, lastRunAt: '2026-11-29T10:00:00Z', lastStatus: 'ok' }])
    write('cabinet/desk/deliverables/q4-audit/verify.json', { summary: 'ok' })
    const sessionLines = [
      JSON.stringify({ type: 'session', version: 4, id: 's1' }),
      JSON.stringify({ type: 'assistant/message' }),
    ]
    const approvalLine = JSON.stringify({ type: 'approval/asked', data: { id: 'a1', toolName: 'write' } })
    const baseExpected = {
      probeHome: home,
      expectedMatterTitle: 'Q4预算复盘',
      expectedMatterStatus: 'archived',
      expectedMemoryBullet: '先给差异矩阵',
      expectedProposalId: 'p1',
      expectedRoutineId: 'r1',
      expectedDeliverableDirName: 'q4-audit',
      expectedExactAssistantCalls: 1,
      expectedMinSessions: 1,
    }

    // Positive control: a normal replay session carries zero native approval asks.
    write('sessions/bucket-1/s1.jsonl', sessionLines.join('\n'))
    const green = verifyFrozenJourneyDiskAndLogs(baseExpected)
    expect(green.ok).toBe(true)
    expect(green.summary.approvalAsks).toBe(0)

    // Negative control: one persisted approval/asked event must fail loudly and name the session.
    write('sessions/bucket-1/s1.jsonl', [...sessionLines, approvalLine].join('\n'))
    const red = verifyFrozenJourneyDiskAndLogs(baseExpected)
    expect(red.ok).toBe(false)
    expect(red.problems.some((p: string) => p.includes('approval/asked') && p.includes('静默运行铁律'))).toBe(true)
    expect(red.problems.some((p: string) => p.includes('s1'))).toBe(true)
    expect(red.summary.approvalAsks).toBe(1)
  })

  it('BUG-267: stopStaleProbeServices ignores empty/zero/negative PID files without killing process group', async () => {
    const { stopStaleProbeServices } = await import('../../probes/cdp/probe-service.ts')
    const home = mkHome('empty-pid')
    writeFileSync(join(home, '.cabinet-probe-service.pid'), '', 'utf8')
    writeFileSync(join(home, 'zero.pid'), '0\n', 'utf8')
    writeFileSync(join(home, 'neg.pid'), '-1\n', 'utf8')
    expect(() => { stopStaleProbeServices(home, ['zero.pid', 'neg.pid']) }).not.toThrow()
    expect(existsSync(join(home, '.cabinet-probe-service.pid'))).toBe(false)
    expect(existsSync(join(home, 'zero.pid'))).toBe(false)
    expect(existsSync(join(home, 'neg.pid'))).toBe(false)
  })

  it('catches all 4 DSH watchConsole degradation warning patterns and scopes reload acknowledgement to connection lost only', () => {
    expect(classifyConsoleEvent('error', 'boom')).toBe('error')
    expect(classifyConsoleEvent('warning', 'web boot: warning: optional plugin foo did not activate')).toBe('degradation-warning')
    expect(classifyConsoleEvent('warning', 'WS connection lost, reconnecting')).toBe('degradation-warning')
    expect(classifyConsoleEvent('warning', 'session stream gap repair triggered')).toBe('degradation-warning')
    expect(classifyConsoleEvent('warning', 'discontinuous sequence detected')).toBe('degradation-warning')
    expect(classifyConsoleEvent('warning', 'ordinary non-fatal deprecation notice')).toBeNull()
    expect(classifyConsoleEvent('log', 'web boot: warning')).toBeNull()

    const problems = [
      'console.warn: pre-reload connection lost',
      'console.warn: post-reload connection lost',
      'console.warn: post-reload gap repair triggered',
      'console.warn: web boot: warning: plugin inactive',
    ]
    acknowledgeReloadConnectionLoss(problems, 1)
    expect(problems).toEqual([
      'console.warn: pre-reload connection lost',
      'console.warn: post-reload gap repair triggered',
      'console.warn: web boot: warning: plugin inactive',
    ])

    const clockSrc = buildPinnedClockScript(Date.parse('2026-11-29T10:00:00.000Z'))
    expect(() => { new Script(clockSrc) }).not.toThrow()
    expect(clockSrc).toContain('1795946400000')
  })

  it('startPrefixProxy strips /dsh/ mount prefix, rejects outside paths with 404, and rewrites Set-Cookie Path=/', async () => {
    const upstream = createServer((req, res) => {
      if (req.url === '/api/cabinet.state?x=1') {
        res.writeHead(200, {
          'content-type': 'application/json',
          'set-cookie': 'dsh_auth=tok; Path=/; HttpOnly',
        })
        res.end(JSON.stringify({ ok: true, url: req.url }))
        return
      }
      res.writeHead(404)
      res.end('upstream-404')
    })
    await new Promise<void>((resolve) => { upstream.listen(0, '127.0.0.1', () => { resolve() }) })
    const upAddr = upstream.address()
    const upPort = typeof upAddr === 'object' && upAddr !== null ? upAddr.port : 0
    const proxy = await startPrefixProxy({ prefix: '/dsh/', targetPort: upPort })
    try {
      const miss = await fetch(`http://127.0.0.1:${proxy.port}/api/cabinet.state`)
      expect(miss.status).toBe(404)

      const hit = await fetch(`http://127.0.0.1:${proxy.port}/dsh/api/cabinet.state?x=1`)
      expect(hit.status).toBe(200)
      expect(hit.headers.get('set-cookie')).toContain('Path=/dsh/')
      expect(await hit.json()).toEqual({ ok: true, url: '/api/cabinet.state?x=1' })
    } finally {
      await proxy.close()
      await new Promise<void>((resolve) => { upstream.close(() => { resolve() }) })
    }
  })

  it('startPrefixProxy dropWebSockets() forcibly closes active upgraded sockets and filterUnexpectedFailedRequests keeps product errors', async () => {
    expect(filterUnexpectedFailedRequests([
      'http 404: http://127.0.0.1:9999/dsh/api/changes.summary?id=1',
      'http 404: http://127.0.0.1:9999/dsh/api/pluginInventory/list',
      'http 500: http://127.0.0.1:9999/dsh/api/cabinet.state',
      'network net::ERR_CONNECTION_REFUSED: http://127.0.0.1:9999/dsh/api/remote.mux',
    ])).toEqual([
      'http 404: http://127.0.0.1:9999/dsh/api/pluginInventory/list',
      'http 500: http://127.0.0.1:9999/dsh/api/cabinet.state',
      'network net::ERR_CONNECTION_REFUSED: http://127.0.0.1:9999/dsh/api/remote.mux',
    ])

    const upSockets = new Set<Duplex>()
    const upstream = createServer()
    upstream.on('upgrade', (_req, socket) => {
      upSockets.add(socket)
      socket.once('close', () => upSockets.delete(socket))
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    })
    await new Promise<void>((resolve) => { upstream.listen(0, '127.0.0.1', () => { resolve() }) })
    const upAddr = upstream.address()
    const upPort = typeof upAddr === 'object' && upAddr !== null ? upAddr.port : 0
    const proxy = await startPrefixProxy({ prefix: '/dsh/', targetPort: upPort })
    try {
      const client = netConnect({ host: '127.0.0.1', port: proxy.port })
      const upgraded = new Promise<void>((resolve, reject) => {
        let buf = ''
        client.on('data', (chunk) => {
          buf += chunk.toString('utf8')
          if (buf.includes('101 Switching Protocols')) resolve()
        })
        client.once('error', reject)
      })
      const closed = new Promise<void>(resolve => client.once('close', () => { resolve() }))
      client.write(`GET /dsh/api/remote.mux HTTP/1.1\r\nHost: 127.0.0.1:${proxy.port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`)
      await upgraded
      expect(proxy.wsUpgradeCount()).toBe(1)
      expect(proxy.dropWebSockets()).toBe(1)
      await closed
      expect(proxy.dropWebSockets()).toBe(0)
    } finally {
      for (const s of upSockets) s.destroy()
      await proxy.close()
      await new Promise<void>((resolve) => { upstream.close(() => { resolve() }) })
    }
  })

  it('writeFrozenJourneyFailureEvidence persists capped diagnostics JSON and optional screenshot PNG', () => {
    const home = mkHome('failure-evidence')
    const manyRequests = Array.from({ length: 210 }, (_, idx) => ({
      url: `http://127.0.0.1:9999/dsh/api/req-${idx}`,
      method: 'GET',
      timestamp: 1_700_000_000_000 + idx,
    }))
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    const withPng = writeFrozenJourneyFailureEvidence({
      probeHome: home,
      error: 'boom on J5',
      journeys: [{ id: 'J1', title: 'first', ok: true, detail: 'ok' }],
      problems: ['p1'],
      consoleProblems: ['c1'],
      exceptions: ['e1'],
      failedRequests: ['http 500: /dsh/api/cabinet.state'],
      requests: manyRequests,
      domDiag: '{"title":"Cabinet"}',
      diskSummary: { approvalAsks: 0 },
      screenshotPng: pngBytes,
    })
    expect(existsSync(withPng.diagnosticsPath)).toBe(true)
    expect(withPng.screenshotPath).toBeDefined()
    expect(existsSync(withPng.screenshotPath!)).toBe(true)
    expect(readFileSync(withPng.screenshotPath!)).toEqual(pngBytes)
    const parsed = JSON.parse(readFileSync(withPng.diagnosticsPath, 'utf8')) as {
      readonly error?: string
      readonly requests: readonly { readonly url: string }[]
      readonly domDiag?: string
      readonly diskSummary?: { readonly approvalAsks: number }
    }
    expect(parsed.error).toBe('boom on J5')
    expect(parsed.requests).toHaveLength(200)
    expect(parsed.requests[0]?.url).toContain('req-10')
    expect(parsed.domDiag).toBe('{"title":"Cabinet"}')
    expect(parsed.diskSummary?.approvalAsks).toBe(0)

    const noPngHome = mkHome('failure-evidence-no-png')
    const withoutPng = writeFrozenJourneyFailureEvidence({
      probeHome: noPngHome,
      journeys: [],
      consoleProblems: [],
      exceptions: [],
      failedRequests: [],
      requests: [],
    })
    expect(existsSync(withoutPng.diagnosticsPath)).toBe(true)
    expect(withoutPng.screenshotPath).toBeUndefined()
    expect(existsSync(join(withoutPng.dir, 'failure-screenshot.png'))).toBe(false)
  })
})
