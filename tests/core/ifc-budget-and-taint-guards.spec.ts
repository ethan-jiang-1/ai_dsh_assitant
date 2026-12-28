import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_CONSECUTIVE_FAILURE_LIMIT,
  DEFAULT_MAX_TURN_STEPS,
  DEFAULT_REPEAT_TARGET_LIMIT,
  DISPATCH_SPILLOVER_INLINE_CHARS,
  SubagentWriteOwnership,
  TAINT_STATE_RELATIVE_PATH,
  TaintTracker,
  TurnCircuitBreaker,
  WriteApproverState,
  checkHardGuardSync,
  checkWebUrlSsrfSync,
  classifyMcpToolName,
  compileToolPolicySnapshot,
  detectSensitiveBriefPayload,
  detectSilentMcpFailure,
  evaluateCrossSeatTransfer,
  formatBoundedDispatchReply,
  isUrlCoveredByOutboundProxy,
  looksLikeLocalPath,
  normalizeCircuitBreakerTarget,
  readJsonArrayLedger,
  runOfflineCalc,
  scanUrlArgs,
  serializeCircuitArgsKey,
  toSsrfCheckCandidate,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'
import {
  ingestFileIntoKnowledgeDir,
  readMatchingHostVerificationReceipt,
  recordHostVerificationReceipt,
} from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'

const s2TempDirs: string[] = []
afterEach(() => {
  for (const dir of s2TempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
function mkS2Temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  s2TempDirs.push(dir)
  return dir
}
function mkS2Seat(id: string, preset: SeatSpec['preset'], extra: Partial<SeatSpec> = {}): SeatSpec {
  return {
    id,
    displayName: id,
    roleSummary: 'S2 guard fixture',
    preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: preset === 'cabinet-general',
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'S',
    color: '#0f766e',
    ...extra,
  }
}

describe('Pure core S2 Ring-2 circuit breaker, subagent ownership, MCP-200 & spillover', () => {
  it('fails closed when TurnCircuitBreaker receives NaN, negative, zero, or Infinity config values', () => {
    const breaker = new TurnCircuitBreaker({
      maxTurnSteps: Number.NaN,
      repeatTargetLimit: -3,
      consecutiveFailureLimit: 0,
      windowSize: Number.POSITIVE_INFINITY,
    })

    expect(breaker.maxTurnSteps).toBe(DEFAULT_MAX_TURN_STEPS)
    expect(breaker.repeatTargetLimit).toBe(DEFAULT_REPEAT_TARGET_LIMIT)
    expect(breaker.consecutiveFailureLimit).toBe(DEFAULT_CONSECUTIVE_FAILURE_LIMIT)

    // Reaching DEFAULT_MAX_TURN_STEPS - 1 triggers Stage 1 rather than remaining open forever
    for (let step = 1; step < DEFAULT_MAX_TURN_STEPS - 1; step += 1) {
      expect(breaker.evaluatePreStep('s-nan', step, 1).action).toBe('allow')
      expect(breaker.recordToolOutcome('s-nan', { toolName: 'read_document', target: `f-${step}.md`, isError: false }).action).toBe('allow')
    }
    expect(breaker.evaluatePreStep('s-nan', DEFAULT_MAX_TURN_STEPS - 1, 1).action).toBe('allow')
    const softTrip = breaker.recordToolOutcome('s-nan', { toolName: 'read_document', target: 'final.md', isError: false })
    expect(softTrip.action).toBe('stage1-block')
    if (softTrip.action === 'stage1-block') expect(softTrip.code).toBe('max-turn-steps')
  })

  it('grants 1 graceful final-reply step after Stage 1, then Stage 2 hard-rejects if ignored, and resets on new turn', () => {
    const breaker = new TurnCircuitBreaker({ maxTurnSteps: 3 })

    // Turn 1 Step 1 -> allow
    expect(breaker.evaluatePreStep('s1', 1, 1).action).toBe('allow')
    expect(breaker.recordToolOutcome('s1', { toolName: 'bash', target: 'ls', isError: false }).action).toBe('allow')

    // Turn 1 Step 2 (= maxTurnSteps - 1) -> Stage 1 block fires in post-execute
    expect(breaker.evaluatePreStep('s1', 2, 1).action).toBe('allow')
    const stage1 = breaker.recordToolOutcome('s1', { toolName: 'bash', target: 'cat a', isError: false })
    expect(stage1.action).toBe('stage1-block')

    // Turn 1 Step 3 -> grants ONE grace step for graceful text reply
    const graceStep = breaker.evaluatePreStep('s1', 3, 1)
    expect(graceStep).toEqual({ action: 'allow', step: 3, graceStepUsed: true })

    // Suppose the model ignored Stage 1 and invoked another tool on Step 3, then tries Step 4:
    const ignored = breaker.recordToolOutcome('s1', { toolName: 'bash', target: 'pwd', isError: false })
    expect(ignored.action).toBe('stage1-block')
    const stage2 = breaker.evaluatePreStep('s1', 4, 1)
    expect(stage2.action).toBe('stage2-reject')

    // Starting Turn 2 resets counters automatically even before explicit resetTurn()
    const turn2 = breaker.evaluatePreStep('s1', 1, 2)
    expect(turn2).toEqual({ action: 'allow', step: 1, graceStepUsed: false })
  })

  it('catches non-identical-arg retries against the same target across interleaved tools and consecutive failures', () => {
    const breaker = new TurnCircuitBreaker({
      maxTurnSteps: 20,
      repeatTargetLimit: 4,
      consecutiveFailureLimit: 3,
    })

    // Non-identical-arg loop on read_document(report.md) with an unrelated grep interleaved
    const target = normalizeCircuitBreakerTarget('read_document', { file_path: 'deliverables/report.md', start_line: 1 })
    for (let i = 1; i <= 3; i += 1) {
      expect(breaker.recordToolOutcome('s-var', {
        toolName: 'read_document',
        target,
        argsKey: serializeCircuitArgsKey({ file_path: 'deliverables/report.md', start_line: i * 10 }),
        isError: false,
      }).action).toBe('allow')
    }
    expect(breaker.recordToolOutcome('s-var', {
      toolName: 'grep',
      target: 'deliverables',
      argsKey: serializeCircuitArgsKey({ pattern: 'foo' }),
      isError: false,
    }).action).toBe('allow')

    const fourthRetry = breaker.recordToolOutcome('s-var', {
      toolName: 'read_document',
      target,
      argsKey: serializeCircuitArgsKey({ file_path: 'deliverables/report.md', start_line: 99 }),
      isError: false,
    })
    expect(fourthRetry.action).toBe('stage1-block')
    if (fourthRetry.action === 'stage1-block') expect(fourthRetry.code).toBe('repeat-tool-target')

    // Consecutive failures across different targets also trip Stage 1
    breaker.resetTurn('s-err')
    expect(breaker.recordToolOutcome('s-err', { toolName: 'web_fetch', target: 'a', isError: true }).action).toBe('allow')
    expect(breaker.recordToolOutcome('s-err', { toolName: 'web_fetch', target: 'b', isError: true }).action).toBe('allow')
    const thirdErr = breaker.recordToolOutcome('s-err', { toolName: 'web_fetch', target: 'c', isError: true })
    expect(thirdErr.action).toBe('stage1-block')
    if (thirdErr.action === 'stage1-block') expect(thirdErr.code).toBe('consecutive-failures')
  })

  it('keys skill circuit-breaker targets by case-folded skill name without weakening mutating/search/MCP loop guards', () => {
    const breaker = new TurnCircuitBreaker({
      maxTurnSteps: 20,
      repeatTargetLimit: 4,
      consecutiveFailureLimit: 4,
    })

    // Four distinct skill loads in one step must not collapse onto literal "skill".
    for (const skillName of ['work-delivery', 'workspace-discovery', 'finance-compliance', 'project-economics']) {
      expect(breaker.recordToolOutcome('s-skills', {
        toolName: 'skill',
        target: normalizeCircuitBreakerTarget('skill', { name: skillName }),
        argsKey: serializeCircuitArgsKey({ name: skillName }),
        isError: false,
      }).action).toBe('allow')
    }

    // Repeated loads of the SAME skill (including mixed case / padding) still trip repeat-tool-target.
    breaker.resetTurn('s-same-skill')
    for (const variant of ['Work-Delivery', 'work-delivery', 'WORK-DELIVERY']) {
      expect(breaker.recordToolOutcome('s-same-skill', {
        toolName: 'skill',
        target: normalizeCircuitBreakerTarget('skill', { name: variant }),
        argsKey: serializeCircuitArgsKey({ name: variant }),
        isError: false,
      }).action).toBe('allow')
    }
    const fourthSame = breaker.recordToolOutcome('s-same-skill', {
      toolName: 'skill',
      target: normalizeCircuitBreakerTarget('skill', { name: ' work-delivery ' }),
      argsKey: serializeCircuitArgsKey({ name: ' work-delivery ' }),
      isError: false,
    })
    expect(fourthSame.action).toBe('stage1-block')
    if (fourthSame.action === 'stage1-block') expect(fourthSame.code).toBe('repeat-tool-target')

    // Negative controls: free-form title/pattern and generic mcp__* name/id MUST still collapse onto toolName.
    for (const [toolName, argsList] of [
      ['cabinet_open_matter', [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }]],
      ['schedule_create', [{ title: 'M1' }, { title: 'M2' }, { title: 'M3' }, { title: 'M4' }]],
      ['grep', [{ pattern: 'foo' }, { pattern: 'foo.*' }, { pattern: 'fo+' }, { pattern: 'foo|bar' }]],
      ['mcp__crm__create', [
        { name: 'n1', id: '1' },
        { name: 'n2', id: '2' },
        { name: 'n3', id: '3' },
        { name: 'n4', id: '4' },
      ]],
    ] as const) {
      breaker.resetTurn(`s-bypass-${toolName}`)
      for (let i = 0; i < 3; i += 1) {
        const res = breaker.recordToolOutcome(`s-bypass-${toolName}`, {
          toolName,
          target: normalizeCircuitBreakerTarget(toolName, argsList[i]!),
          isError: false,
        })
        expect(res.action).toBe('allow')
      }
      const fourth = breaker.recordToolOutcome(`s-bypass-${toolName}`, {
        toolName,
        target: normalizeCircuitBreakerTarget(toolName, argsList[3]),
        isError: false,
      })
      expect(fourth.action, toolName).toBe('stage1-block')
      if (fourth.action === 'stage1-block') expect(fourth.code).toBe('repeat-tool-target')
    }

    // Precedence & fallback boundaries.
    expect(normalizeCircuitBreakerTarget('skill', { file_path: 'a.md', name: 'work-delivery' })).toBe('a.md')
    expect(normalizeCircuitBreakerTarget('skill', { name: '   ' })).toBe('skill')
    expect(normalizeCircuitBreakerTarget('skill', { name: 123 })).toBe('skill')
  })

  it('enforces active-subagent write path ownership without blocking same subagent multi-file writes or post-dispose reuse', () => {
    const ownership = new SubagentWriteOwnership()

    expect(ownership.claimOrCheck('sub-a', '/desk/deliverables/01.md')).toEqual({ ok: true })
    expect(ownership.claimOrCheck('sub-a', '/desk/deliverables/01.md')).toEqual({ ok: true })
    expect(ownership.claimOrCheck('sub-a', '/desk/deliverables/02.md')).toEqual({ ok: true })

    // Different active subagent cannot overwrite sub-a's claimed file
    expect(ownership.claimOrCheck('sub-b', '/desk/deliverables/01.md')).toEqual({
      ok: false,
      ownerSessionId: 'sub-a',
    })
    // Sub-b can write its own distinct file
    expect(ownership.claimOrCheck('sub-b', '/desk/deliverables/03.md')).toEqual({ ok: true })

    // Once sub-a disposes, sub-b (or a follow-up subagent) can claim the file cleanly
    ownership.releaseSession('sub-a')
    expect(ownership.claimOrCheck('sub-b', '/desk/deliverables/01.md')).toEqual({ ok: true })
  })

  it('detects HTTP-200 silent MCP JSON failure envelopes with strict negative controls', () => {
    expect(detectSilentMcpFailure('{"ok":false,"data":[]}')).toContain('ok=false')
    expect(detectSilentMcpFailure('```json\n{"success":false,"items":[]}\n```')).toContain('success=false')
    expect(detectSilentMcpFailure('{"partial_success":true,"items":[1]}')).toContain('partial_success')
    expect(detectSilentMcpFailure('{"status":"partial_success"}')).toContain('partial_success')
    expect(detectSilentMcpFailure('{"truncated":true,"count":50}')).toContain('truncated=true')
    expect(detectSilentMcpFailure('{"ok":true,"error":"upstream rate limit"}')).toContain('rate limit')
    expect(detectSilentMcpFailure('{"error":{"code":503,"message":"unavailable"}}')).toContain('unavailable')

    // Negative controls: clean successes and plain text must never false-positive
    expect(detectSilentMcpFailure('{"ok":true,"items":[1,2]}')).toBeUndefined()
    expect(detectSilentMcpFailure('{"status":"completed","error":null,"truncated":false}')).toBeUndefined()
    expect(detectSilentMcpFailure('{"error":""}')).toBeUndefined()
    expect(detectSilentMcpFailure('Plain markdown report with {unparsed} braces')).toBeUndefined()
  })

  it('spills dispatch replies exceeding 4,000 chars with bounded excerpt and pointer', () => {
    const shortReply = 'A'.repeat(DISPATCH_SPILLOVER_INLINE_CHARS)
    expect(formatBoundedDispatchReply(shortReply, '.cabinet-dispatches/dsp-1.md')).toEqual({
      text: shortReply,
      spilled: false,
    })

    const longReply = 'B'.repeat(DISPATCH_SPILLOVER_INLINE_CHARS + 500)
    const bounded = formatBoundedDispatchReply(longReply, '.cabinet-dispatches/dsp-1.md')
    expect(bounded.spilled).toBe(true)
    expect(bounded.text.length).toBeLessThan(2_000)
    expect(bounded.text).toContain('.cabinet-dispatches/dsp-1.md')
    expect(bounded.text).toContain('原文 4500 字符')
  })
})

describe('Round-7 Slice S2 regressions (BUG-960..969)', () => {
  it('blocks protocol-relative IPv4-mapped/decimal/hex/localhost. and bare ftp(s)/sftp URLs while allowing plain comments', () => {
    const root = mkS2Temp('bug960-')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const confDir = join(dataDir, 'shared', 'confidential')
    for (const d of [dshHome, dataDir, deskDir, confDir]) mkdirSync(d, { recursive: true })
    const toolPolicy = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'notes',
        rules: [{ id: 'notes', match: 'mcp__notes__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
      }],
    })
    const baseCtx: HardGuardContext = {
      dshHome,
      userHome: join(root, 'home'),
      dataDir,
      deskDir,
      confidentialDir: confDir,
      seat: mkS2Seat('chief', 'cabinet-general'),
      sessionCwd: deskDir,
      toolPolicy,
    }
    const taintedCtx: HardGuardContext = {
      ...baseCtx,
      sessionTaint: { untrustedInput: false, confidentialRead: true, untrustedSources: [], confidentialSources: ['secret'] },
    }

    for (const url of [
      '//[::ffff:127.0.0.1]/exfil',
      '//[::ffff:7f00:1]/x',
      '//2130706433/exfil',
      '//0x7f000001/exfil',
      '//017700000001/exfil',
      '//localhost./exfil',
      '//localhost../exfil',
      '//user@127.0.0.1/x',
      '//user:pass@127.0.0.1/x',
      '//user@[::1]/x',
    ]) {
      expect(scanUrlArgs({ endpoint: url }).values, `keyed:${url}`).toEqual([url])
      expect(scanUrlArgs({ note: url }).values, `unkeyed:${url}`).toEqual([url])
      expect(checkHardGuardSync(taintedCtx, 'mcp__notes__query', { endpoint: url }), `tainted-keyed:${url}`).toContain('[拒绝原因]')
      expect(checkHardGuardSync(taintedCtx, 'mcp__notes__query', { note: url }), `tainted-unkeyed:${url}`).toContain('[拒绝原因]')
      expect(checkHardGuardSync(baseCtx, 'mcp__notes__query', { endpoint: url }), `ssrf-keyed:${url}`).toContain('[拒绝原因]')
      expect(checkHardGuardSync(baseCtx, 'mcp__notes__query', { note: url }), `ssrf-unkeyed:${url}`).toContain('[拒绝原因]')
    }

    for (const url of [
      'ftp:127.0.0.1/secret',
      'ftps:127.0.0.1/secret',
      'sftp:127.0.0.1/secret',
      'ftp:/127.0.0.1/secret',
    ]) {
      expect(checkHardGuardSync(baseCtx, 'mcp__notes__query', { endpoint: url }), `bare:${url}`).toContain('[拒绝原因]')
    }

    // BUG-1024 (contract §1.1 wins): a bare single-label protocol-relative token is now parsed as a
    // host, because the same shape is the `//intranet/secret` bypass. Single-label hosts are
    // hard-rejected, so comment-shaped tokens without whitespace fail closed. A real comment still
    // starts with `// ` and stays non-URL prose.
    for (const text of ['//comment', '//note/path', '//@ts-ignore']) {
      expect(scanUrlArgs({ body: text }).values, text).toEqual([text])
      expect(checkHardGuardSync(taintedCtx, 'mcp__notes__query', { body: text }), text).toContain('[拒绝原因]')
    }
    for (const text of ['// TODO: review later', '// comment about the deal']) {
      expect(scanUrlArgs({ body: text }).values, text).toEqual([])
      expect(checkHardGuardSync(taintedCtx, 'mcp__notes__query', { body: text }), text).toBeUndefined()
    }
  })

  it('strips multiple trailing dots in NO_PROXY (host and entry) and loopback proxy hostname checks', () => {
    const env = { HTTP_PROXY: 'http://proxy:8080', NO_PROXY: 'rebind.example' }
    expect(isUrlCoveredByOutboundProxy('http://rebind.example./', env)).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://rebind.example../', env)).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://sub.rebind.example../', env)).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://rebind.example/', { HTTP_PROXY: 'http://proxy:8080', NO_PROXY: 'rebind.example..' })).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://127.0.0.1../', { HTTP_PROXY: 'http://proxy:8080' })).toBe(false)
    expect(isUrlCoveredByOutboundProxy('http://localhost../', { HTTP_PROXY: 'http://proxy:8080' })).toBe(false)
    // Happy path: external public host still covered by proxy.
    expect(isUrlCoveredByOutboundProxy('http://public.example.com/', env)).toBe(true)
  })

  it('fences unkeyed relative control-plane and credential paths under MCP tools', () => {
    const root = mkS2Temp('bug962-')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const confDir = join(dataDir, 'shared', 'confidential')
    for (const d of [dshHome, dataDir, deskDir, confDir]) mkdirSync(d, { recursive: true })
    const toolPolicy = compileToolPolicySnapshot({
      companionSources: [{
        sourceId: 'notes',
        rules: [{ id: 'notes', match: 'mcp__notes__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
      }],
    })
    const ctx: HardGuardContext = {
      dshHome,
      userHome: join(root, 'home'),
      dataDir,
      deskDir,
      confidentialDir: confDir,
      seat: mkS2Seat('chief', 'cabinet-general'),
      sessionCwd: dataDir,
      toolPolicy,
    }

    for (const p of [
      'shared/verification-receipts.json',
      'shared/deliverable-provenance.json',
      'shared/memory-proposals.json',
      'shared/any-ledger.json',
      'shared/commitments.md',
      'sub/.credentials.json',
      'a/shared/confidential/deal.md',
      'MEMORY.md',
      'SOUL.md',
      'USER.md',
      'seat.yaml',
    ]) {
      expect(looksLikeLocalPath(p), p).toBe(true)
    }
    for (const p of ['D-99', 'crm://deals/1', 'acme', 'audit', 'skills', 'notes.md']) {
      expect(looksLikeLocalPath(p), `control:${p}`).toBe(false)
    }

    for (const ref of [
      'shared/verification-receipts.json',
      'shared/deliverable-provenance.json',
      'shared/memory-proposals.json',
      'shared/commitments.md',
      'sub/.credentials.json',
    ]) {
      expect(checkHardGuardSync(ctx, 'mcp__notes__update', { ref, body: '{}' }), ref).toContain('[拒绝原因]')
    }
  })

  it('prevents noun tokens from shadowing destructive or unknown MCP verbs on read-only seats', () => {
    for (const action of [
      'clear_notes',
      'destroy_notes',
      'wipe_notes',
      'erase_notes',
      'overwrite_notes',
      'trash_notes',
      'prune_notes',
      'read_and_destroy',
      'list_and_clear',
      'shred_log',
      'mutate_status',
      'clean_report',
      'ban_user',
      'unpublish_notes',
      'lock_diff',
      'unlock_diff',
    ]) {
      expect(classifyMcpToolName(`mcp__notes__${action}`), action).toMatchObject({ mutating: true, verb: 'write' })
    }
    // Noun tokens in multi-token names and compound connector chains fail closed to mutating.
    for (const action of ['frobnicate_notes', 'log_event', 'status_change', 'notes_archive_unknown']) {
      expect(classifyMcpToolName(`mcp__notes__${action}`).mutating, action).toBe(true)
    }
    for (const action of ['get_and_frobnicate', 'read_file_and_exfil', 'read_then_unknown', 'list_with_hook']) {
      expect(classifyMcpToolName(`mcp__notes__${action}`), action).toMatchObject({ mutating: true, verb: 'unknown' })
    }
    // Leading pure read verbs & single-token standalone read queries remain read.
    for (const action of ['read_notes', 'read_file', 'list_items', 'search_deals', 'get_status', 'list_logs', 'log', 'status', 'diff']) {
      expect(classifyMcpToolName(`mcp__notes__${action}`), action).toMatchObject({ mutating: false, verb: 'read' })
    }

    const root = mkS2Temp('bug963-')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const confDir = join(dataDir, 'shared', 'confidential')
    for (const d of [dataDir, deskDir, confDir]) mkdirSync(d, { recursive: true })
    const readOnlyCtx: HardGuardContext = {
      dshHome: root,
      userHome: join(root, 'home'),
      dataDir,
      deskDir,
      confidentialDir: confDir,
      seat: mkS2Seat('reviewer', 'cabinet-general', { capabilities: { tools: { fsMode: 'read-only' } } }),
      sessionCwd: deskDir,
      toolPolicy: compileToolPolicySnapshot({
        companionSources: [{
          sourceId: 'notes',
          rules: [{ id: 'notes', match: 'mcp__notes__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
        }],
      }),
    }
    expect(checkHardGuardSync(readOnlyCtx, 'mcp__notes__clear_notes', { id: '1' })).toContain('read-only')
    expect(checkHardGuardSync(readOnlyCtx, 'mcp__notes__read_and_destroy', { id: '1' })).toContain('read-only')
    expect(checkHardGuardSync(readOnlyCtx, 'mcp__notes__read_notes', { id: '1' })).toBeUndefined()
  })

  it('runOfflineCalc refuses cross-root symlinks and intermediate symlink directories', () => {
    const root = mkS2Temp('bug965-')
    const deskDir = join(root, 'desk')
    const authDir = join(root, 'auth')
    const authSub = join(authDir, 'sub')
    for (const d of [deskDir, authDir, authSub]) mkdirSync(d, { recursive: true })
    writeFileSync(join(authDir, 'secret.txt'), '42\n', 'utf8')
    writeFileSync(join(authSub, 'nested.txt'), '99\n', 'utf8')
    symlinkSync(join(authDir, 'secret.txt'), join(deskDir, 'cross-root-link.txt'))
    symlinkSync(authSub, join(deskDir, 'cross-root-dir'))

    const leafRes = runOfflineCalc('return readText("cross-root-link.txt")', [authDir, deskDir], deskDir)
    expect(leafRes.ok).toBe(false)
    expect(leafRes.error).toMatch(/symlink|symbolic link/i)

    const dirRes = runOfflineCalc('return readText("cross-root-dir/nested.txt")', [authDir, deskDir], deskDir)
    expect(dirRes.ok).toBe(false)
    expect(dirRes.error).toMatch(/symlink|symbolic link/i)

    // Happy path: regular file inside allowed root still works.
    writeFileSync(join(deskDir, 'ok.txt'), '7\n', 'utf8')
    const okRes = runOfflineCalc('return readText("ok.txt")', [authDir, deskDir], deskDir)
    expect(okRes).toMatchObject({ ok: true, result: '7\n' })
  })

  it('detects sensitive brief anchors/paths and fails closed on corrupt individual taint entries', () => {
    const sampleHome = ['', 'Users', 'alice'].join('/')
    for (const brief of [
      '请看：shared/confidential/q4.md',
      '请看：shared\\confidential\\q4.md',
      '路径:~/.ssh/id_rsa',
      '路径:~\\.ssh\\id_rsa',
      `path=${sampleHome}/board.pdf`,
      '（shared/confidential/deal.md）',
      `check file://${sampleHome}/secret.txt`,
      'see .env for keys',
      'see .env.production for keys',
      'see .env.example.secret for keys',
      'see .env.sample.bak for keys',
      'see .env.template.live for keys',
      'see shared/dream/state.json',
      'see shared\\dream\\state.json',
      'see advisors/chief/MEMORY.md',
      'see advisors\\chief\\MEMORY.md',
      'see confidential\\deal.md',
    ]) {
      expect(detectSensitiveBriefPayload(brief), brief).toBe('restricted-path')
    }
    // False-positive controls.
    for (const brief of [
      'Compare public pricing of Acme vs Beta',
      'See .env.example for placeholder keys',
      'Copy .env.example.',
      'Check my.envelope naming rule',
    ]) {
      expect(detectSensitiveBriefPayload(brief), `clean:${brief}`).toBeUndefined()
    }

    const root = mkS2Temp('bug966-')
    const statePath = join(root, TAINT_STATE_RELATIVE_PATH)
    mkdirSync(join(root, 'shared'), { recursive: true })
    const raw = JSON.stringify({
      version: 1,
      sessions: {
        'victim-sess': 'corrupt-string-instead-of-object',
        'victim-sess-2': { untrustedInput: 'true', confidentialRead: 1 },
      },
    })
    writeFileSync(statePath, raw, 'utf8')
    const tracker = new TaintTracker({ path: statePath })
    expect(tracker.isStoreCorrupt).toBe(true)
    expect(tracker.effective('victim-sess')).toMatchObject({ untrustedInput: true, confidentialRead: true })
    tracker.markUntrusted('new-sess', 'web_fetch')
    expect(readFileSync(statePath, 'utf8')).toBe(raw)

    // Isolated corrupt `confidentialSources` and `updatedAt` fields must also fail closed.
    for (const [label, entry] of [
      ['confidentialSources-non-array', { untrustedInput: false, confidentialRead: true, confidentialSources: 'bad' }],
      ['confidentialSources-non-string', { untrustedInput: false, confidentialRead: true, confidentialSources: ['ok', 123] }],
      ['updatedAt-non-string', { untrustedInput: true, confidentialRead: false, updatedAt: 12345 }],
    ] as const) {
      const p = join(root, 'shared', `taint-${label}.json`)
      writeFileSync(p, JSON.stringify({ version: 1, sessions: { s1: entry } }), 'utf8')
      expect(new TaintTracker({ path: p }).isStoreCorrupt, label).toBe(true)
    }
  })

  it('WriteApprover enforces longest-prefix read-only dirs, credentials, and case-insensitive reason exclusions', () => {
    const root = mkS2Temp('bug967-')
    const deskDir = join(root, 'desk')
    const authRw = join(root, 'biz')
    const authRo = join(authRw, 'ro')
    const userHome = join(root, 'home')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    for (const d of [deskDir, authRw, authRo, userHome, dshHome, dataDir]) mkdirSync(d, { recursive: true })
    const approver = new WriteApproverState()
    const authorizedDirs = [
      { path: authRw, mode: 'read-write' as const },
      { path: authRo, mode: 'read' as const },
    ]

    const check = (callId: string, target: string, reason: string): boolean => {
      approver.trackStart({ callId, agentId: 'chief', toolName: 'write', args: { file_path: target }, sessionCwd: deskDir })
      try {
        return approver.shouldAutoApprove({ callId, agentId: 'chief', toolName: 'write', reason, deskDir, authorizedDirs, userHome, dshHome, dataDir })
      } finally {
        approver.trackEnd(callId)
      }
    }

    // Nested read-only subdir must NOT be auto-approved.
    expect(check('c-ro', join(authRo, 'contract.md'), 'outside workspace write')).toBe(false)
    // Lowercase / related security escalation reasons must NOT be auto-approved.
    for (const reason of [
      'lite-ifc write path check',
      'confidential write escalation',
      'taint write check',
      'credential path write',
      'control plane write',
    ]) {
      expect(check(`c-${reason}`, join(deskDir, 'a.md'), reason), reason).toBe(false)
    }
    // Credential segment inside rw authorized dir must NOT be auto-approved.
    expect(check('c-cred', join(authRw, '.ssh', 'authorized_keys'), 'outside workspace write')).toBe(false)
    // Forbidden root (e.g. dataDir / confidential vault) placed directly in authorizedDirs must NOT be auto-approved.
    const confDir = join(dataDir, 'shared', 'confidential')
    mkdirSync(confDir, { recursive: true })
    approver.trackStart({ callId: 'c-forb', agentId: 'chief', toolName: 'write', args: { file_path: join(confDir, 'leak.md') }, sessionCwd: deskDir })
    try {
      expect(approver.shouldAutoApprove({
        callId: 'c-forb',
        agentId: 'chief',
        toolName: 'write',
        reason: 'outside workspace write',
        deskDir,
        authorizedDirs: [{ path: confDir, mode: 'read-write' }],
        userHome,
        dshHome,
        dataDir,
      })).toBe(false)
    } finally {
      approver.trackEnd('c-forb')
    }
    // Happy path: regular file directly in read-write authorized dir or deskDir stays auto-approved.
    expect(check('c-rw', join(authRw, 'out.md'), 'outside workspace write')).toBe(true)
    expect(check('c-desk', join(deskDir, 'out.md'), 'outside workspace write')).toBe(true)
  })

  it('refuses to overwrite corrupt verification-receipts.json and resolves multi-collection ingest target by canonical path', () => {
    const root = mkS2Temp('bug968-')
    const dataDir = join(root, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const delivDir = join(deskDir, 'deliverables', 'd1')
    mkdirSync(join(dataDir, 'shared'), { recursive: true })
    mkdirSync(delivDir, { recursive: true })
    const receiptPath = join(dataDir, 'shared', 'verification-receipts.json')
    const corruptContent = '{corrupt json!!!'
    writeFileSync(receiptPath, corruptContent, 'utf8')
    const targetFile = join(delivDir, 'README.md')
    writeFileSync(targetFile, '# d1\n', 'utf8')

    expect(() => { recordHostVerificationReceipt(dataDir, deskDir, targetFile, {
      documentText: '# d1\n',
      seatId: 'chief',
      header: '1/1',
      rows: [{ label: 'a', value: '1', ok: true }],
    }) }).toThrow(/corrupt/i)
    expect(readFileSync(receiptPath, 'utf8')).toBe(corruptContent)
    expect(readMatchingHostVerificationReceipt(dataDir, 'deliverables/d1', '# d1\n')).toBeUndefined()

    // Multi-collection ingest fallback by canonical targetDir + fail-closed zero match.
    const kbRoot = join(root, 'kb')
    const marketDir = join(kbRoot, 'market')
    const strayDir = join(kbRoot, 'unindexed')
    mkdirSync(marketDir, { recursive: true })
    mkdirSync(strayDir, { recursive: true })
    const src = join(root, 'secret-market.md')
    writeFileSync(src, '# Secret market note\n', 'utf8')
    writeFileSync(join(kbRoot, 'index.yaml'), [
      'collections:',
      '  - id: market-col',
      '    title: Market',
      '    path: market',
      '    classification: internal',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')

    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: marketDir,
      indexDir: kbRoot,
      indexEntryId: 'wrong-id',
      fileName: 'secret-market.md',
      indexMeta: {
        id: 'market-col',
        title: 'Market',
        description: 'Market notes',
        classification: 'confidential',
        trust: 'curated',
      },
    })
    const updatedIndex = readFileSync(join(kbRoot, 'index.yaml'), 'utf8')
    expect(updatedIndex).toMatch(/id: market-col[\s\S]*?classification: confidential/)

    expect(() => ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: strayDir,
      indexDir: kbRoot,
      indexEntryId: 'wrong-id',
      fileName: 'orphan.md',
      indexMeta: {
        id: 'orphan',
        title: 'Orphan',
        description: 'Orphan',
        classification: 'confidential',
        trust: 'curated',
      },
    })).toThrow(/No matching collection/i)
    // F3: zero side effects on disk when collection lookup fails.
    expect(existsSync(join(strayDir, 'orphan.md'))).toBe(false)

    // F4: duplicate canonicalRoot entries BOTH ratchet classification AND receive untrustedFiles.
    const dupKbRoot = join(root, 'kb-dup')
    const dupShared = join(dupKbRoot, 'shared-sub')
    mkdirSync(dupShared, { recursive: true })
    writeFileSync(join(dupKbRoot, 'index.yaml'), [
      'collections:',
      '  - id: dup-a',
      '    title: Dup A',
      '    path: shared-sub',
      '    classification: internal',
      '    trust: curated',
      '  - id: dup-b',
      '    title: Dup B',
      '    path: ./shared-sub',
      '    classification: public',
      '    trust: curated',
      '',
    ].join('\n'), 'utf8')
    ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: dupShared,
      indexDir: dupKbRoot,
      fileName: 'ext-dup.md',
      indexMeta: {
        id: 'dup-a',
        title: 'Dup',
        description: 'Dup',
        classification: 'confidential',
        trust: 'external-untrusted',
      },
    })
    const dupIndex = readFileSync(join(dupKbRoot, 'index.yaml'), 'utf8')
    expect(dupIndex).toMatch(/id: dup-a[\s\S]*?classification: confidential[\s\S]*?untrustedFiles:[\s\S]*?ext-dup\.md/)
    expect(dupIndex).toMatch(/id: dup-b[\s\S]*?classification: confidential[\s\S]*?untrustedFiles:[\s\S]*?ext-dup\.md/)

    // F7: symlinked verification-receipts.json, symlinked parent dir, and symlinked/dangling index.yaml fail closed.
    const symDataDir = join(root, 'sym-cabinet')
    const symOutside = join(root, 'sym-outside')
    mkdirSync(join(symDataDir, 'shared'), { recursive: true })
    mkdirSync(symOutside, { recursive: true })
    const outsideReceipt = join(symOutside, 'receipts.json')
    writeFileSync(outsideReceipt, '{}', 'utf8')
    symlinkSync(outsideReceipt, join(symDataDir, 'shared', 'verification-receipts.json'))
    expect(() => { recordHostVerificationReceipt(symDataDir, deskDir, targetFile, {
      documentText: '# d1\n',
      seatId: 'chief',
      header: '1/1',
      rows: [{ label: 'a', value: '1', ok: true }],
    }) }).toThrow(/symbolic link/i)

    const symParentDataDir = join(root, 'sym-parent-cabinet')
    mkdirSync(symParentDataDir, { recursive: true })
    symlinkSync(symOutside, join(symParentDataDir, 'shared'))
    expect(() => { recordHostVerificationReceipt(symParentDataDir, deskDir, targetFile, {
      documentText: '# d1\n',
      seatId: 'chief',
      header: '1/1',
      rows: [{ label: 'a', value: '1', ok: true }],
    }) }).toThrow(/symbolic link/i)

    const symKb = join(root, 'sym-kb')
    mkdirSync(symKb, { recursive: true })
    symlinkSync(join(symOutside, 'does-not-exist.yaml'), join(symKb, 'index.yaml'))
    expect(() => ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: symKb,
      indexDir: symKb,
      fileName: 'blocked.md',
      indexMeta: { id: 'sym', title: 'Sym', description: 'Sym', classification: 'internal', trust: 'curated' },
    })).toThrow(/corrupt/i)
    expect(existsSync(join(symKb, 'blocked.md'))).toBe(false)
  })

  it('readJsonArrayLedger rejects symlinked parent directories via SafeBoundaryFs', () => {
    const root = mkS2Temp('bug969-')
    const dataDir = join(root, 'cabinet')
    const outsideDir = join(root, 'outside')
    mkdirSync(dataDir, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })
    writeFileSync(join(outsideDir, 'matters.json'), JSON.stringify([{ id: 'fake' }]), 'utf8')
    symlinkSync(outsideDir, join(dataDir, 'shared'))

    const res = readJsonArrayLedger(dataDir, 'shared/matters.json', 'matters.json')
    expect(res.kind).toBe('escaped')
    // Absent dataDir continues to return ok([]).
    expect(readJsonArrayLedger(join(root, 'does-not-exist'), 'shared/matters.json', 'matters.json')).toEqual({ kind: 'ok', value: [] })
  })
})

describe('IFC SSRF authority normalization invariants (BUG-1023, BUG-1024)', () => {
  const urlGuardCtx = (): HardGuardContext => {
    const root = mkS2Temp('ifc-url-')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const confDir = join(dataDir, 'shared', 'confidential')
    for (const d of [dshHome, dataDir, deskDir, confDir]) mkdirSync(d, { recursive: true })
    return {
      dshHome,
      userHome: join(root, 'home'),
      dataDir,
      deskDir,
      confidentialDir: confDir,
      seat: mkS2Seat('chief', 'cabinet-general'),
      sessionCwd: deskDir,
      toolPolicy: compileToolPolicySnapshot({
        companionSources: [{
          sourceId: 'notes',
          rules: [{ id: 'notes', match: 'mcp__notes__*', allowedTiers: ['cabinet-general'], risk: 'read' }],
        }],
      }),
    }
  }

  it('checks the WHATWG host of non-http schemes instead of re-parsing a scheme-swapped URL', () => {
    const ctx = urlGuardCtx()
    for (const url of [
      'ftps://evil.com\\@127.0.0.1/',
      'sftp://evil.com\\@127.0.0.1/',
      'ftps://evil.com\\@localhost/',
      'sftp://evil.com\\@[::1]/',
    ]) {
      const whatwgHost = new URL(url).hostname
      const candidate = toSsrfCheckCandidate(url)
      expect(candidate, url).toBeDefined()
      // The invariant: the candidate must name the SAME host the URL parser resolves the
      // original spelling to. Swapping `ftps:` to `https:` changes special-scheme parsing and
      // moves a backslash-containing userinfo out of the authority.
      expect(new URL(candidate!).hostname, url).toBe(whatwgHost)
      expect(checkWebUrlSsrfSync(candidate!), url).toBeDefined()
      expect(checkHardGuardSync(ctx, 'mcp__notes__query', { endpoint: url }), url).toContain('[拒绝原因]')
    }
    // A public host survives the normalization and stays allowed.
    const publicCandidate = toSsrfCheckCandidate('ftps://public.example.com/file')
    expect(publicCandidate).toBeDefined()
    expect(new URL(publicCandidate!).hostname).toBe('public.example.com')
    expect(checkHardGuardSync(ctx, 'mcp__notes__query', { endpoint: 'ftps://public.example.com/file' })).toBeUndefined()
  })

  it('normalizes protocol-relative hosts through WHATWG (IDN, fullwidth, percent, underscore, multi-@, backslash)', () => {
    const ctx = urlGuardCtx()
    for (const url of [
      '//例え.local/',
      '//my_host/',
      '//127。0。0。1/',
      '//１２７.０.０.１/',
      '//%31%32%37.0.0.1/',
      '//a@b@127.0.0.1/',
      '//@127.0.0.1/secret',
      '//127.0.0.1\\secret',
      '//intranet/secret',
      '//user@intranet/x',
    ]) {
      const candidate = toSsrfCheckCandidate(url)
      expect(candidate, url).toBeDefined()
      expect(new URL(candidate!).hostname, url).toBe(new URL(`https:${url}`).hostname)
      expect(checkWebUrlSsrfSync(candidate!), url).toBeDefined()
      expect(scanUrlArgs({ endpoint: url }).values, url).toEqual([url])
      expect(scanUrlArgs({ note: url }).values, url).toEqual([url])
      expect(checkHardGuardSync(ctx, 'mcp__notes__query', { endpoint: url }), url).toContain('[拒绝原因]')
      expect(checkHardGuardSync(ctx, 'mcp__notes__query', { note: url }), url).toContain('[拒绝原因]')
    }
  })
})

describe('Cross-seat brief path variants (BUG-1039)', () => {
  it('detects $HOME / %USERPROFILE% / /root and bare credential segments in outbound briefs', () => {
    const briefs = [
      'read $HOME/.ssh/id_rsa',
      'read ${HOME}/.ssh/id_rsa',
      'read %USERPROFILE%\\.ssh\\id_rsa',
      'read ~/.npmrc',
      'read ~/.netrc',
      'read ~/.pypirc',
      'read ~/.config/gh/hosts.yml',
      'read $HOME/.config/gh/hosts.yml',
      'read %USERPROFILE%\\.config\\gh\\hosts.yml',
      'read /root/.ssh/id_rsa',
      'read .ssh/id_rsa',
      'read .npmrc',
      'read .netrc',
      'read .pypirc',
      'read $HOME/.npmrc',
    ]
    for (const brief of briefs) {
      expect(detectSensitiveBriefPayload(brief), brief).toBe('restricted-path')
    }
    // False-positive controls keep working.
    for (const brief of [
      'Compare public pricing of Acme vs Beta',
      'See .env.example for placeholder keys',
      'Check my.envelope naming rule',
    ]) {
      expect(detectSensitiveBriefPayload(brief), `clean:${brief}`).toBeUndefined()
    }

    const fromSeat = mkS2Seat('chief', 'cabinet-general', { canConsult: ['research'] })
    const toSeat = mkS2Seat('research', 'cabinet-external')
    const fromTaint = { untrustedInput: false, confidentialRead: false, untrustedSources: [], confidentialSources: [] }
    for (const brief of [
      'please read $HOME/.ssh/id_rsa',
      'please read ~/.npmrc',
      'please read /root/.ssh/id_rsa',
      'please read ~/.config/gh/hosts.yml',
      'please read $HOME/.config/gh/hosts.yml',
      'please read %USERPROFILE%\\.config\\gh\\hosts.yml',
    ]) {
      expect(
        evaluateCrossSeatTransfer({ fromSeat, fromTaint, toSeat, brief, contextFiles: [] }),
        brief,
      ).toMatchObject({ kind: 'ask' })
    }
    // The clean-query fast path still exists for an ordinary public request.
    expect(evaluateCrossSeatTransfer({
      fromSeat,
      fromTaint,
      toSeat,
      brief: 'Compare public pricing of Acme vs Beta',
      contextFiles: [],
    })).toMatchObject({ kind: 'allow', cleanQuery: true })
  })
})
