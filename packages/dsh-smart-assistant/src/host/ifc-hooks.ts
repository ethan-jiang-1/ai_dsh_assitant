/**
 * Host-level Lite-IFC hooks (`installIfcHooks`):
 * - Dual-mounted pure synchronous `checkHardGuardSync`: front of `'tools/pre-execute'` (beats
 *   any `ask` dialog) + irrevocable `ctx.tools.guard(...)` backstop.
 * - Cross-seat Lite-IFC transfer gate on `cabinet_ask` (with localized `en`/`zh` `displayReason`
 *   and SHA-256 payload hash, audited to `audit/ifc-approvals.jsonl`).
 * - 5-condition multi-root `WriteApprover` on `'tools/execute'` + `'approval/request'`
 *   (`write`/`edit` inside explicit `read-write` dirs only — NEVER `bash`).
 * - Per-turn persistent write budget (`'session/event'` reset + `'tools/post-execute'`
 *   `additionalContexts` warning — NEVER `agent.inject()`). Overflow inside an already-authorized
 *   write root (session workspace / clean desk / read-write `authorizedDirs`) is auto-allowed with
 *   audit — the principal already granted that surface; targets outside those roots still ask.
 * - Session taint tracking (`untrustedInput` / `confidentialRead`) inherited across subagents.
 *
 * @module dsh-smart-assistant/host/ifc-hooks
 */
import { createHash } from 'node:crypto'
import { lookup as dnsLookup } from 'node:dns/promises'
import { existsSync, lstatSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-reference'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import {
  appendIfcAuditEntry,
  checkHardGuardSync,
  detectSilentMcpFailure,
  evaluateCrossSeatTransfer,
  expandTildePath,
  extractDeclaredPathArgs,
  extractToolPathArgs,
  extractUrlArgs,
  formatThreePartRefusal,
  isBrowserOrWebTool,
  isInsideDir,
  isPrivateOrReservedIp,
  isUrlCoveredByOutboundProxy,
  normalizeCircuitBreakerTarget,
  parseSsrfUrl,
  resolveCanonicalSync,
  scanUnkeyedPathCandidates,
  serializeCircuitArgsKey,
  toSsrfCheckCandidate,
  DISPATCH_RESULT_SOURCE_KIND,
  MCP_RESOURCE_TOOLS,
  MEMORY_NOTICE_SOURCE_KIND,
  READ_TOOLS,
  RECURSIVE_SEARCH_TOOLS,
  UNTRUSTED_PRODUCER_TOOLS,
  URL_INVISIBLE_CHARS_RE,
} from '../core/index.ts'
import { cabinetLogger, getOptionalCtxService, recordCabinetTrace } from './observability.ts'
import { headlessOverlayRefusal } from './headless-guard.ts'
import type { CabinetHostService } from './service.ts'

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function nowIso(): string {
  return new Date().toISOString()
}

interface PendingAuditAsk {
  readonly kind: 'ifc-transfer' | 'tool-policy-ask' | 'write-budget-ask'
  readonly seatId: string
  readonly sessionId: string
  readonly toolName: string
  readonly payloadHash?: string
  readonly detail: string
}

interface MatterGateProbe {
  wouldGateOpenMatter?: (input: {
    readonly title: string
    readonly matterId?: string
    readonly asNew?: boolean
    readonly originSessionId: string
  }) => { readonly needsChoice: boolean }
}

/**
 * A `cabinet_open_matter` call that will not dispatch a specialist must not ask for cross-seat
 * approval: `matterId` continuations never dispatch, and a call that the candidate gate turns into
 * `needs_choice` creates nothing at all. Asking first would show an empty approval card before the
 * model even compares the ledger (feasibility §二-5).
 */
function openMatterSkipsCrossSeatApproval(
  ctx: Context,
  originSessionId: string,
  args: Record<string, unknown>,
): boolean {
  const matterId = typeof args.matterId === 'string' ? args.matterId.trim() : ''
  if (matterId !== '') return true
  const roster = getOptionalCtxService(ctx, 'cabinetRoster') as MatterGateProbe | undefined
  if (roster?.wouldGateOpenMatter === undefined) return false
  const decision = roster.wouldGateOpenMatter({
    title: typeof args.title === 'string' ? args.title : '',
    originSessionId,
    ...(args.asNew === true ? { asNew: true } : {}),
  })
  return decision.needsChoice
}

export function installIfcHooks(ctx: Context, host: CabinetHostService): void {
  const log = cabinetLogger(ctx, 'ifc')
  const pendingAskByCall = new Map<string, PendingAuditAsk>()
  const pendingAskByApprovalId = new Map<string, PendingAuditAsk>()
  const dispatchedExecs = new WeakSet<object>()
  const budgetAutoAllowed = new Set<string>()
  const allowedAttachmentPathsByExec = new WeakMap<object, readonly string[]>()

  // A write target the principal already authorized without an approval card: the session
  // workspace (DSH workspace-write), the clean desk, or an explicit read-write authorized dir.
  const isPreAuthorizedWriteTarget = (
    agent: NonNullable<ToolExecution['agent']>,
    targetPath: string,
  ): boolean => {
    const sessionCwd = host.resolveSessionCwd(agent)
    const seat = host.resolveEffectiveSeat(agent)
    const canonicalTarget = resolveCanonicalSync(expandTildePath(targetPath, host.userHome), sessionCwd)
    const roots = [
      resolveCanonicalSync(sessionCwd, sessionCwd),
      resolveCanonicalSync(host.deskDir, sessionCwd),
      ...seat.authorizedDirs
        .filter(d => d.mode === 'read-write')
        .map(d => resolveCanonicalSync(d.path, sessionCwd)),
    ]
    return roots.some(root => isInsideDir(canonicalTarget, root))
  }

  // Pure synchronous hard guard shared across pre-execute front AND irrevocable ctx.tools.guard
  const evaluateHardGuard = (exec: Readonly<ToolExecution>): string | undefined => {
    // BUG-695: the Headless fail-closed gate must run before any `exec.agent === undefined` escape.
    const headlessDeny = headlessOverlayRefusal(ctx)
    if (headlessDeny !== undefined) return headlessDeny
    if (exec.agent === undefined) return undefined
    const guardCtx = host.buildHardGuardContext(exec.agent, allowedAttachmentPathsByExec.get(exec))
    const rawArgs = asRecord(exec.arguments)
    const baseDeny = checkHardGuardSync(guardCtx, exec.name, rawArgs)
    if (baseDeny !== undefined) return baseDeny
    // BUG-287: when `verify_deliverable` receives a directory, also pre-check `<dir>/README.md` before execute resolves it.
    if (exec.name === 'verify_deliverable' && typeof rawArgs.file_path === 'string' && rawArgs.file_path.trim() !== '') {
      const dirCandidate = resolveCanonicalSync(expandTildePath(rawArgs.file_path, guardCtx.userHome), guardCtx.sessionCwd)
      const isDir = (() => {
        try { return lstatSync(dirCandidate).isDirectory() } catch { return false }
      })()
      if (isDir) {
        const readmeCandidate = join(dirCandidate, 'README.md')
        const hasReadme = (() => {
          try {
            return existsSync(readmeCandidate) || lstatSync(readmeCandidate, { throwIfNoEntry: false }) !== undefined
          } catch {
            return false
          }
        })()
        if (hasReadme) {
          return checkHardGuardSync(guardCtx, exec.name, { ...rawArgs, file_path: readmeCandidate })
        }
      }
    }
    return undefined
  }

  // Track new principal user turns (B13) & correlate interactive approval/asked -> approval/decided outcomes.
  // A new turn begins for EVERY turn-initiating source: direct human turns, cabinet-consult relays,
  // dispatch-result wakeups, and scheduled routine runs. Missing sources here silently carried the
  // previous turn's write count across turns (BUG-096 hidden driver: the principal seat woke by a
  // dispatch callback and hit "budget exhausted" with a fresh turn).
  const TURN_BUDGET_RESET_SOURCES = new Set([
    'user',
    'cabinet-consult',
    'agent-message',
    'subagent-settled',
    DISPATCH_RESULT_SOURCE_KIND,
    'schedule',
  ])
  ctx.on('session/event', (session, event) => {
    const sid = String(session.id)
    if (event.type === 'user/message' && TURN_BUDGET_RESET_SOURCES.has(event.data.source.kind)) {
      host.writeBudget.resetTurn(sid)
      host.circuitBreaker.resetTurn(sid)
      return
    }
    if (event.type === 'approval/asked') {
      const approvalId = String(event.data.id)
      const callId = event.data.callId !== undefined ? String(event.data.callId) : undefined
      let matchedKey: string | undefined
      if (callId !== undefined) {
        const exactKey = `${sid}:${callId}`
        if (pendingAskByCall.has(exactKey)) matchedKey = exactKey
      }
      if (matchedKey === undefined) {
        for (const [k, item] of pendingAskByCall) {
          if (item.sessionId === sid && item.toolName === event.data.toolName) {
            matchedKey = k
            break
          }
        }
      }
      const pending = matchedKey !== undefined ? pendingAskByCall.get(matchedKey) : undefined
      if (matchedKey !== undefined && pending !== undefined) {
        pendingAskByCall.delete(matchedKey)
        pendingAskByApprovalId.set(`${sid}:${approvalId}`, pending)
      }
      return
    }
    if (event.type === 'approval/decided') {
      const approvalKey = `${sid}:${String(event.data.id)}`
      const pending = pendingAskByApprovalId.get(approvalKey)
      if (pending === undefined) return
      pendingAskByApprovalId.delete(approvalKey)
      const rawOutcome = event.data.outcome
      const outcome: 'allowed-once' | 'denied' = rawOutcome === 'allowed-once' ? 'allowed-once' : 'denied'
      const prefix = outcome === 'allowed-once'
        ? '高管裁决：允许一次 — '
        : `高管裁决：已拒绝（${rawOutcome}）— `
      appendIfcAuditEntry(host.dataDir, {
        timestamp: nowIso(),
        kind: pending.kind,
        seatId: pending.seatId,
        sessionId: pending.sessionId,
        toolName: pending.toolName,
        outcome,
        ...(pending.payloadHash !== undefined ? { payloadHash: pending.payloadHash } : {}),
        detail: `${prefix}${pending.detail}`.slice(0, 240),
      })
      recordCabinetTrace(session, 'plugin:cabinet/ifc-gate', {
        kind: 'approval-decided',
        outcome,
        seatId: pending.seatId,
        toolName: pending.toolName,
        ...(pending.payloadHash !== undefined ? { payloadHash: pending.payloadHash } : {}),
        reason: rawOutcome,
      }, { defer: true, logger: log })
      if (outcome === 'denied') {
        log.warn(`approval denied seat=${pending.seatId} tool=${pending.toolName} raw=${rawOutcome}`)
      }
    }
  })

  ctx.on('tools/result', (exec) => {
    if (exec.agent === undefined) return
    pendingAskByCall.delete(`${String(exec.agent.id)}:${String(exec.callId)}`)
    host.writeBudget.releaseInFlight(String(exec.agent.id), String(exec.callId))
  })

  ctx.on('agent/disposed', ({ agent }) => {
    const sid = String(agent.id)
    host.clearSessionFileReads(sid)
    const prefix = `${sid}:`
    for (const k of pendingAskByCall.keys()) {
      if (k.startsWith(prefix)) pendingAskByCall.delete(k)
    }
    for (const k of pendingAskByApprovalId.keys()) {
      if (k.startsWith(prefix)) pendingAskByApprovalId.delete(k)
    }
    host.subagentWriteOwnership.releaseSession(sid)
    host.circuitBreaker.clearSession(sid)
    host.writeBudget.clearSession(sid)
  })

  // 1. Front of `tools/pre-execute`: hard deny FIRST, then Lite-IFC cross-seat ask, then write budget
  // `prepend: true` is the contract (security.md §一.1): this listener must own the FIRST slot no
  // matter when it mounted, so a listener registered earlier (a stale HMR-reloaded gate, another
  // plugin's `ask`) can never answer ahead of the hard guard (BUG-168).
  ctx.on('tools/pre-execute', async (exec, next) => {
    if (exec.agent === undefined) return next()
    const sid = String(exec.agent.id)
    const seat = host.resolveEffectiveSeat(exec.agent)
    const args = asRecord(exec.arguments)

    // 1a. Pure synchronous hard guard (beats every `ask` dialog)
    allowedAttachmentPathsByExec.set(exec, await host.resolveSessionAttachmentPaths(exec.agent))
    const hardDeny = evaluateHardGuard(exec)
    if (hardDeny !== undefined) {
      appendIfcAuditEntry(host.dataDir, {
        timestamp: nowIso(),
        kind: 'hard-deny',
        seatId: seat.id,
        sessionId: sid,
        toolName: exec.name,
        outcome: 'denied',
        detail: hardDeny.slice(0, 240),
      })
      recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
        kind: 'hard-deny',
        outcome: 'denied',
        seatId: seat.id,
        toolName: exec.name,
        reason: hardDeny.slice(0, 200),
      }, { logger: log })
      log.warn(`hard-deny seat=${seat.id} tool=${exec.name}: ${hardDeny.slice(0, 180)}`)
      return { kind: 'deny', reason: hardDeny }
    }

    // 1a-2. Layer 2 async SSRF DNS rebinding guard for public web/browser tools, MCP resource tools,
    // and any MCP tool carrying a network-resolving URL. Skipped per-URL only when that URL will
    // really go through an accepted HTTP(S) proxy (same rules as dsh-http-proxy, BUG-674).
    const NETWORK_DNS_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:', 'ftp:', 'ftps:', 'sftp:', 'gopher:', 'gophers:', 'dict:', 'ldap:', 'ldaps:'])
    const policyDecision = host.evaluateToolPolicy(seat, exec.name, args)
    if (
      isBrowserOrWebTool(exec.name)
      || MCP_RESOURCE_TOOLS.has(exec.name)
      || policyDecision.channelKind === 'browser'
      || policyDecision.channelKind === 'web-fetch'
      || exec.name.startsWith('mcp__')
    ) {
      const resolveAddresses = host.ssrfLookup
        ?? (async (hostname: string): Promise<readonly string[]> => {
          const rows = await dnsLookup(hostname, { all: true, order: 'verbatim' })
          return rows.map(r => r.address)
        })
      for (const rawUrl of extractUrlArgs(args)) {
        if (isUrlCoveredByOutboundProxy(rawUrl, process.env)) continue
        const cleanedUrl = rawUrl.replace(URL_INVISIBLE_CHARS_RE, '').trim()
        const normalizedCandidate = toSsrfCheckCandidate(cleanedUrl) ?? cleanedUrl
        const parsedUrl = parseSsrfUrl(normalizedCandidate)
        if (parsedUrl === undefined) continue
        // Skip custom non-network MCP resource URIs (e.g. `crm://deals/123`, `notion://page-abc`) so
        // fail-closed DNS preflight never blocks symbolic internal resource identifiers.
        if (!NETWORK_DNS_PROTOCOLS.has(parsedUrl.protocol.toLowerCase())) continue
        const hostname = parsedUrl.hostname.replace(/^\[|\]$/gu, '').replace(/\.+$/u, '')
        if (hostname === '' || isIP(hostname) !== 0) continue
        let addresses: readonly string[] = []
        try {
          addresses = await resolveAddresses(hostname)
        } catch (err) {
          // BUG-897: DNS lookup failure must fail closed rather than letting downstream re-resolve
          // to a private/loopback/metadata address.
          const errDetail = err instanceof Error ? err.message : String(err)
          const dnsErrDeny = formatThreePartRefusal({
            reason: `SSRF DNS 预检失败：无法解析域名 "${hostname}"（${errDetail}），已 fail-closed 阻断。`,
            impact: '已阻止在预检失败时跳过 DNS 校验并由下游重新解析至内网或元数据地址。',
            howToFix: '请检查域名拼写与网络连通性后重试，或配置受控 HTTP_PROXY/HTTPS_PROXY 代理。',
          })
          appendIfcAuditEntry(host.dataDir, {
            timestamp: nowIso(),
            kind: 'hard-deny',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            outcome: 'denied',
            detail: dnsErrDeny.slice(0, 240),
          })
          recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
            kind: 'hard-deny',
            outcome: 'denied',
            seatId: seat.id,
            toolName: exec.name,
            reason: dnsErrDeny.slice(0, 200),
          }, { logger: log })
          log.warn(`hard-deny(ssrf-dns-error) seat=${seat.id} tool=${exec.name} host=${hostname} err=${errDetail}`)
          return { kind: 'deny', reason: dnsErrDeny }
        }
        const privateAddr = addresses.find(addr => isPrivateOrReservedIp(addr))
        if (privateAddr !== undefined) {
          const dnsDeny = formatThreePartRefusal({
            reason: `SSRF DNS 拦截：域名 "${hostname}" 解析到本机、内网或保留地址（${privateAddr}）。`,
            impact: '已阻止 web_fetch 借 DNS 重绑定或内网解析访问本机回环、局域网服务或云元数据接口。',
            howToFix: '请仅抓取解析到公网 IP 的公开网址；如在企业代理环境请通过 HTTP_PROXY/HTTPS_PROXY 访问。',
          })
          appendIfcAuditEntry(host.dataDir, {
            timestamp: nowIso(),
            kind: 'hard-deny',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            outcome: 'denied',
            detail: dnsDeny.slice(0, 240),
          })
          recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
            kind: 'hard-deny',
            outcome: 'denied',
            seatId: seat.id,
            toolName: exec.name,
            reason: dnsDeny.slice(0, 200),
          }, { logger: log })
          log.warn(`hard-deny(ssrf-dns) seat=${seat.id} tool=${exec.name} host=${hostname} ip=${privateAddr}`)
          return { kind: 'deny', reason: dnsDeny }
        }
      }
    }

    // 1a-3. Sentinel ToolPolicy + confidentialRead outbound MCP approval dialog
    const callerTaint = host.effectiveSessionTaint(sid)
    const isConfidentialOutboundMcp = callerTaint.confidentialRead
      && (exec.name.startsWith('mcp__') || MCP_RESOURCE_TOOLS.has(exec.name))
    if (policyDecision.risk === 'external-approval' || isConfidentialOutboundMcp) {
      const serverArg = typeof args.server === 'string' && args.server.trim() !== ''
        ? ` (server=${args.server.trim()})`
        : ''
      const targetLabel = `${exec.name}${serverArg}`
      const rulesLabel = policyDecision.matchedRuleIds.join(', ') || (isConfidentialOutboundMcp ? 'confidential-ifc' : 'external-approval')
      const payloadHash = isConfidentialOutboundMcp
        ? createHash('sha256').update(JSON.stringify({ tool: exec.name, args })).digest('hex')
        : undefined
      const shortHash = payloadHash !== undefined ? payloadHash.slice(0, 12) : undefined
      const reason = isConfidentialOutboundMcp
        ? `Lite-IFC confidentialRead gate [confidentialRead · sha256:${shortHash}] requires principal approval before executing ${targetLabel}.`
        : `Sentinel ToolPolicy [${rulesLabel}] requires principal approval before executing ${targetLabel}.`
      const displayReason = isConfidentialOutboundMcp
        ? {
          zh: `涉密外联审批：幕僚「${seat.displayName}」已读取机密资料，现申请执行外联工具 ${targetLabel} [confidentialRead · sha256:${shortHash}]，请核对参数不含机密后选择允许一次或拒绝。`,
          en: `Confidential outbound approval: advisor "${seat.displayName}" holds confidentialRead taint and asks to run ${targetLabel} [sha256:${shortHash}]. Verify no confidential data leaks before approving.`,
        }
        : {
          zh: `外部受控操作审批：幕僚「${seat.displayName}」申请执行 ${targetLabel}，请核对内容后选择允许一次或拒绝。`,
          en: `External approval required: advisor "${seat.displayName}" asks to run ${targetLabel}.`,
        }
      const detail = displayReason.zh.slice(0, 240)
      pendingAskByCall.set(`${sid}:${String(exec.callId)}`, {
        kind: 'tool-policy-ask',
        seatId: seat.id,
        sessionId: sid,
        toolName: exec.name,
        ...(payloadHash !== undefined ? { payloadHash } : {}),
        detail,
      })
      appendIfcAuditEntry(host.dataDir, {
        timestamp: nowIso(),
        kind: 'tool-policy-ask',
        seatId: seat.id,
        sessionId: sid,
        toolName: exec.name,
        outcome: 'asked',
        ...(payloadHash !== undefined ? { payloadHash } : {}),
        detail,
      })
      recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
        kind: 'tool-policy-ask',
        outcome: 'asked',
        seatId: seat.id,
        toolName: exec.name,
        rules: policyDecision.matchedRuleIds,
        ...(payloadHash !== undefined ? { payloadHash } : {}),
        confidentialRead: callerTaint.confidentialRead,
        reason: detail,
      }, { logger: log })
      return {
        kind: 'ask',
        reason,
        displayReason,
      }
    }

    // 1b. Cross-seat Lite-IFC gate on `cabinet_ask` and `cabinet_open_matter` (BUG-179)
    if (exec.name === 'cabinet_ask' || exec.name === 'cabinet_open_matter') {
      const targetId = exec.name === 'cabinet_ask'
        ? (typeof args.to === 'string' ? args.to.trim() : '')
        : (typeof args.initialSeat === 'string' ? args.initialSeat.trim() : '')
      const brief = typeof args.brief === 'string' ? args.brief : ''
      const contextFiles = Array.isArray(args.contextFiles)
        ? args.contextFiles.filter((f): f is string => typeof f === 'string')
        : []
      const toSeat = targetId !== '' ? host.getSeatById(targetId) : undefined
      // For `cabinet_open_matter`, `openMatter` ignores unknown or unconsultable `initialSeat` values;
      // only run cross-seat transfer checks when `initialSeat` resolves to an active consultable target.
      const shouldCheckTransfer = toSeat !== undefined && (
        exec.name === 'cabinet_ask'
        || (toSeat.disabled !== true && seat.canDispatch && seat.canConsult.includes(toSeat.id))
      ) && !(exec.name === 'cabinet_open_matter' && openMatterSkipsCrossSeatApproval(ctx, sid, args))
      if (shouldCheckTransfer) {
        const taint = host.effectiveSessionTaint(sid)
        const decision = evaluateCrossSeatTransfer({
          fromSeat: seat,
          fromTaint: taint,
          toSeat,
          brief,
          contextFiles,
        })
        const callerSession = exec.agent.session
        const recordIfcDecision = (
          outcome: 'denied' | 'allowed-clean-query' | 'asked',
          payloadHash: string,
          detail: string,
          reason?: string,
        ): void => {
          appendIfcAuditEntry(host.dataDir, {
            timestamp: nowIso(),
            kind: 'ifc-transfer',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            outcome,
            payloadHash,
            detail,
          })
          recordCabinetTrace(callerSession, 'plugin:cabinet/ifc-gate', {
            kind: 'ifc-transfer',
            outcome,
            seatId: seat.id,
            targetSeatId: toSeat.id,
            toolName: exec.name,
            payloadHash,
            ...(reason !== undefined ? { reason: reason.slice(0, 200) } : {}),
            confidentialRead: taint.confidentialRead,
            untrustedInput: taint.untrustedInput,
          }, { logger: log })
        }
        if (decision.kind === 'deny') {
          recordIfcDecision('denied', decision.payloadHash, decision.reason.slice(0, 240), decision.reason)
          log.warn(`ifc-transfer denied ${seat.id}->${toSeat.id}: ${decision.reason.slice(0, 180)}`)
          return { kind: 'deny', reason: decision.reason }
        }
        if (decision.kind === 'allow' && decision.cleanQuery === true) {
          recordIfcDecision(
            'allowed-clean-query',
            decision.payloadHash,
            `动态 IFC 放行干净公开检索（confidentialRead=false，无附件）→ ${toSeat.displayName}`,
          )
        }
        if (decision.kind === 'ask') {
          const detail = (decision.displayReason.zh || decision.reason).slice(0, 240)
          pendingAskByCall.set(`${sid}:${String(exec.callId)}`, {
            kind: 'ifc-transfer',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            payloadHash: decision.payloadHash,
            detail,
          })
          recordIfcDecision('asked', decision.payloadHash, detail, decision.reason)
          return {
            kind: 'ask',
            reason: decision.reason,
            displayReason: decision.displayReason,
          }
        }
      }
    }

    // 1b-2. Concurrent subagent `deskDir` canonical path ownership mutex (preserves BUG-095/096 `overflow-allow` for single writer)
    if (exec.agent.session.header.origin === 'subagent' && (exec.name === 'write' || exec.name === 'edit')) {
      const cwd = host.resolveSessionCwd(exec.agent)
      const caseFold = process.platform === 'darwin' || process.platform === 'win32'
      const fold = (p: string): string => (caseFold ? p.toLowerCase() : p)
      const deskCanonical = resolveCanonicalSync(host.deskDir, host.deskDir)
      for (const rawPath of extractToolPathArgs(exec.name, args, cwd)) {
        const canonical = resolveCanonicalSync(expandTildePath(rawPath, host.userHome), cwd)
        if (!isInsideDir(fold(canonical), fold(deskCanonical))) continue
        const ownership = host.subagentWriteOwnership.claimOrCheck(sid, canonical)
        if (!ownership.ok) {
          const mutexDeny = formatThreePartRefusal({
            reason: `并发写盘冲突：路径 "${rawPath}" 已被另一活跃子席位（${ownership.ownerSessionId}）占用写入。`,
            impact: '已拦截多子席位并发覆盖同一工作台文件，保留先占子席位写入且不影响单子席位多文件写盘。',
            howToFix: '请改为写入本子席位独立命名的新交付文件，或等待占用该文件的子席位结束后再修改。',
          })
          appendIfcAuditEntry(host.dataDir, {
            timestamp: nowIso(),
            kind: 'hard-deny',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            outcome: 'denied',
            detail: mutexDeny.slice(0, 240),
          })
          recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
            kind: 'hard-deny',
            outcome: 'denied',
            seatId: seat.id,
            toolName: exec.name,
            reason: mutexDeny.slice(0, 200),
          }, { logger: log })
          log.warn(`hard-deny(subagent-write-mutex) seat=${seat.id} sid=${sid} owner=${ownership.ownerSessionId} path=${canonical}`)
          return { kind: 'deny', reason: mutexDeny }
        }
      }
    }

    // 1c. Per-turn persistent write budget (`>= hardLimit`): overflow inside an already-authorized
    // write root is auto-allowed with audit; outside those roots it keeps the native approval ask.
    if (exec.name === 'write' || exec.name === 'edit') {
      const targetPath = typeof args.file_path === 'string'
        ? args.file_path
        : (typeof args.path === 'string' ? args.path : exec.name)
      // Delegated subagents are hard-pinned `approvalPolicy: 'never'` upstream (vendor
      // child-agent.ts) — no human can ever approve their ask, so the hard-limit ask would
      // auto-reject within milliseconds and silently truncate multi-file deliverables
      // mid-flight (BUG-095/096). Degrade to allow + audit; the hard guard remains the
      // security boundary for sensitive operations and unauthorized paths.
      const approvalPolicy = exec.agent.session.header.origin === 'subagent' ? 'never' as const : 'interactive' as const
      const evalRes = host.writeBudget.evaluatePreExecute(sid, exec.name, {
        targetLabel: targetPath,
        approvalPolicy,
        callId: String(exec.callId),
      })
      const preAuthorizedOverflow = evalRes.stage === 'ask-pre'
        && evalRes.nextCount >= host.writeBudget.hardLimit
        && isPreAuthorizedWriteTarget(exec.agent, targetPath)
      if ((evalRes.stage === 'overflow-allow' || preAuthorizedOverflow) && evalRes.reason !== undefined) {
        const detail = preAuthorizedOverflow
          ? `本回合持久化写文件已达 ${evalRes.nextCount} 次（阈值 ${host.writeBudget.hardLimit}）；目标位于已授权工作区，自动放行并审计：${targetPath}`.slice(0, 240)
          : (evalRes.displayReason?.zh || evalRes.reason).slice(0, 240)
        if (preAuthorizedOverflow) {
          budgetAutoAllowed.add(`${sid}:${String(exec.callId)}`)
          host.writeBudget.reserveInFlight(sid, String(exec.callId))
        }
        appendIfcAuditEntry(host.dataDir, {
          timestamp: nowIso(),
          kind: 'write-budget-overflow-allowed',
          seatId: seat.id,
          sessionId: sid,
          toolName: exec.name,
          outcome: 'allowed-once',
          detail,
        })
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'write-budget-overflow-allowed',
          outcome: 'allowed-once',
          seatId: seat.id,
          toolName: exec.name,
          reason: detail,
        }, { logger: log })
        return next()
      }
      if (evalRes.stage === 'ask-pre' && evalRes.reason !== undefined && evalRes.displayReason !== undefined) {
        const detail = (evalRes.displayReason.zh || evalRes.reason).slice(0, 240)
        pendingAskByCall.set(`${sid}:${String(exec.callId)}`, {
          kind: 'write-budget-ask',
          seatId: seat.id,
          sessionId: sid,
          toolName: exec.name,
          detail,
        })
        appendIfcAuditEntry(host.dataDir, {
          timestamp: nowIso(),
          kind: 'write-budget-ask',
          seatId: seat.id,
          sessionId: sid,
          toolName: exec.name,
          outcome: 'asked',
          detail,
        })
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'write-budget-ask',
          outcome: 'asked',
          seatId: seat.id,
          toolName: exec.name,
          reason: detail,
        }, { logger: log })
        return {
          kind: 'ask',
          reason: evalRes.reason,
          displayReason: evalRes.displayReason,
        }
      }
    }

    return next()
  }, { prepend: true })

  // 2. Irrevocable synchronous ToolGuard backstop
  ctx.effect(() => ctx.tools.guard(evaluateHardGuard), 'cabinet-host.hardGuard')

  // 3. Five-condition multi-root WriteApprover (B12) + real dispatch tracking (BUG-629)
  ctx.on('tools/execute', async (exec, next) => {
    dispatchedExecs.add(exec)
    if (exec.agent !== undefined && (exec.name === 'write' || exec.name === 'edit')) {
      const sid = String(exec.agent.id)
      host.writeApprover.trackStart({
        callId: String(exec.callId),
        agentId: sid,
        toolName: exec.name,
        args: asRecord(exec.arguments),
        sessionCwd: host.resolveSessionCwd(exec.agent),
      })
      try {
        return await next()
      } finally {
        host.writeApprover.trackEnd(String(exec.callId))
      }
    }
    return next()
  })

  // The UI approval row (`ui-approval`) also listens here; `prepend` keeps the auto-approver ahead of
  // it, so an authorized write can never be popped to a human or rejected by a stale gate that
  // mounted before this one (BUG-168).
  ctx.on('approval/request', async (req, next) => {
    const agent = req.agent
    const sid = String(agent.id)
    const seat = host.resolveEffectiveSeat(agent)
    const ok = host.writeApprover.shouldAutoApprove({
      callId: req.callId !== undefined ? String(req.callId) : undefined,
      agentId: sid,
      toolName: req.toolName,
      reason: req.reason,
      deskDir: host.deskDir,
      authorizedDirs: seat.authorizedDirs,
      userHome: host.userHome,
      dshHome: host.dshHome,
      dataDir: host.dataDir,
    })
    if (ok) {
      appendIfcAuditEntry(host.dataDir, {
        timestamp: nowIso(),
        kind: 'write-auto-approved',
        seatId: seat.id,
        sessionId: sid,
        toolName: req.toolName,
        outcome: 'allowed-once',
        detail: `Auto-approved multi-root ${req.toolName} within authorized read-write directory.`,
      })
      return 'allowed-once'
    }
    return next()
  }, { prepend: true })

  // BUG-144(b): a delegated subagent's tool output flows back into its caller's context, but the
  // caller never sees that content through its own hooks — so without an upward hop a child could
  // read `shared/confidential/` or an external page and hand the parent a "clean" report. Mark the
  // whole ancestor chain for plain subagents. V5 specialist subagents (`cabinet_ask` ->
  // spawn(preset)) keep their precise matter-scoped boundary: `roster-bridge
  // .propagateDispatchResultTaint` taints the exact caller when that dispatch settles.
  const taintAncestors = (fromSid: string, mark: (ancestor: string) => void): void => {
    if (host.getSubagentSeatBinding(fromSid) !== undefined) return
    for (const ancestor of host.parentChainOf(fromSid)) mark(ancestor)
  }

  const applyPolicyTaint = (
    agent: NonNullable<ToolExecution['agent']>,
    toolName: string,
    args: Record<string, unknown>,
    reasonSuffix: string,
  ): void => {
    const sid = String(agent.id)
    const postSeat = host.resolveEffectiveSeat(agent)
    const postPolicy = host.evaluateToolPolicy(postSeat, toolName, args)
    if (
      UNTRUSTED_PRODUCER_TOOLS.has(toolName)
      || isBrowserOrWebTool(toolName)
      || postPolicy.channelKind === 'browser'
      || postPolicy.channelKind === 'web-fetch'
      || postPolicy.taint.producesUntrusted
    ) {
      const before = host.effectiveSessionTaint(sid)
      host.taint.markUntrusted(sid, `${toolName}${reasonSuffix}`)
      taintAncestors(sid, (ancestor) => { host.taint.markUntrusted(ancestor, `subagent:${toolName}${reasonSuffix}`) })
      if (!before.untrustedInput) {
        recordCabinetTrace(agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'taint',
          outcome: 'untrusted-marked',
          seatId: postSeat.id,
          toolName,
          confidentialRead: before.confidentialRead,
          untrustedInput: true,
        }, { logger: log })
      }
    }
    if (postPolicy.taint.readsConfidential) {
      const before = host.effectiveSessionTaint(sid)
      host.taint.markConfidential(sid, `tool-policy:${toolName}${reasonSuffix}`)
      taintAncestors(sid, (ancestor) => { host.taint.markConfidential(ancestor, `subagent:tool-policy:${toolName}${reasonSuffix}`) })
      if (!before.confidentialRead) {
        recordCabinetTrace(agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'taint',
          outcome: 'confidential-marked',
          seatId: postSeat.id,
          toolName,
          confidentialRead: true,
          untrustedInput: before.untrustedInput || postPolicy.taint.producesUntrusted,
        }, { logger: log })
      }
    }
  }

  const markPathReadTaint = (
    agent: NonNullable<ToolExecution['agent']>,
    toolName: string,
    args: Record<string, unknown>,
    reasonSuffix: string,
  ): void => {
    const isMcp = toolName.startsWith('mcp__')
    if (!READ_TOOLS.has(toolName) && !isMcp) return
    const sid = String(agent.id)
    const cwd = host.resolveSessionCwd(agent)
    const seat = host.resolveEffectiveSeat(agent)
    const privateDirs = host.getConfidentialRootsForTaint(cwd, seat.id)
    const untrustedDirs = host.getUntrustedRootsForTaint(cwd, seat)
    const caseFold = process.platform === 'darwin' || process.platform === 'win32'
    const fold = (p: string): string => (caseFold ? p.toLowerCase() : p)
    // BUG-1026: ToolPolicy.pathArgs applies to any tool the principal declared it for, not just
    // `mcp__*`; evaluate the policy for native read tools too so their declared path keys taint.
    const policy = host.evaluateToolPolicy(seat, toolName, args)
    const recursiveSearch = RECURSIVE_SEARCH_TOOLS.has(toolName)
      || (isMcp && policy.pathSemantics !== 'remote-route')
    const keyed = extractToolPathArgs(toolName, args, cwd)
    const declared = extractDeclaredPathArgs(args, policy.pathArgs).values
    const pathCandidates = isMcp
      ? [...new Set([...keyed, ...declared, ...scanUnkeyedPathCandidates(args).values])]
      : [...new Set([...keyed, ...declared])]
    const before = host.effectiveSessionTaint(sid)
    let newlyMarked = false
    let newlyUntrusted = false
    for (const rawPath of pathCandidates) {
      const canonical = resolveCanonicalSync(expandTildePath(rawPath, host.userHome), cwd)
      const directUntrusted = host.isUntrustedReadTarget(canonical, cwd, seat)
      // BUG-898: symmetric reverse-containment taint for recursive grep/glob over untrusted KB roots.
      const scopeCoversUntrustedRoot = recursiveSearch
        && untrustedDirs.some(dir => isInsideDir(fold(dir), fold(canonical)))
      if (directUntrusted || scopeCoversUntrustedRoot) {
        host.taint.markUntrusted(sid, directUntrusted ? `untrusted-kb:${rawPath}${reasonSuffix}` : `${toolName}:scope:untrusted:${rawPath}${reasonSuffix}`)
        taintAncestors(sid, (ancestor) => {
          host.taint.markUntrusted(ancestor, `subagent:${directUntrusted ? 'untrusted-kb' : `${toolName}:scope:untrusted`}:${rawPath}${reasonSuffix}`)
        })
        newlyUntrusted = true
      }
      const directHit = host.isConfidentialReadTarget(canonical, cwd, seat.id)
      // BUG-144(a) + BUG-374: `grep`/`glob` walk the WHOLE subtree they are rooted at. An ancestor of
      // `shared/confidential/`, any seat's confidential `authorizedDirs`, confidential knowledge
      // collections, non-external `advisors/<id>/`, or `<dshHome>/sessions/` can surface private content.
      const scopeCoversSecretRoot = recursiveSearch
        && privateDirs.some(dir => isInsideDir(fold(dir), fold(canonical)))
      if (!directHit && !scopeCoversSecretRoot) continue
      const source = directHit
        ? `${rawPath}${reasonSuffix}`
        : `${toolName}:scope:${rawPath}${reasonSuffix}`
      host.taint.markConfidential(sid, source)
      taintAncestors(sid, (ancestor) => { host.taint.markConfidential(ancestor, `subagent:${source}`) })
      newlyMarked = true
    }
    if (newlyMarked && !before.confidentialRead) {
      recordCabinetTrace(agent.session, 'plugin:cabinet/ifc-gate', {
        kind: 'taint',
        outcome: 'confidential-marked',
        seatId: seat.id,
        toolName,
        confidentialRead: true,
        untrustedInput: before.untrustedInput || newlyUntrusted,
      }, { logger: log })
    } else if (newlyUntrusted && !before.untrustedInput) {
      recordCabinetTrace(agent.session, 'plugin:cabinet/ifc-gate', {
        kind: 'taint',
        outcome: 'untrusted-marked',
        seatId: seat.id,
        toolName,
        confidentialRead: before.confidentialRead || newlyMarked,
        untrustedInput: true,
      }, { logger: log })
    }
  }

  // 4. Post-execute: taint propagation + write budget in-turn correction (NEVER agent.inject())
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (exec.agent === undefined) return decision

    const sid = String(exec.agent.id)
    const args = asRecord(exec.arguments)
    // Lineage must be registered before `parentChainOf()` is consulted; the real pipeline gives
    // this for free on `tools/pre-execute`, but observing explicitly keeps the upward hop
    // independent of hook ordering.
    host.observeAgent(exec.agent)

    const errInfo = (result as { readonly error?: { readonly info?: { readonly name?: unknown; readonly code?: unknown } } }).error?.info
    const isNonDispatchedLocalError =
      errInfo?.name === 'ToolNotFoundError'
      || errInfo?.code === 'UNKNOWN_TOOL'
      || errInfo?.code === 'ABORTED'
      || errInfo?.code === 'ABORTED_BEFORE_DISPATCH'

    if (result.isError) {
      // BUG-629 + BUG-964: dispatched tools returning errors still enter LLM context (e.g. HTTP
      // 4xx/5xx or file-read error excerpts). Propagate both policy and path taint iff dispatched.
      if (dispatchedExecs.has(exec) && !isNonDispatchedLocalError) {
        applyPolicyTaint(exec.agent, exec.name, args, ':error')
        markPathReadTaint(exec.agent, exec.name, args, ':error')
      }
    }

    // 4a-0. Stage 1 Ring-2 Circuit Breaker (`tools/post-execute` block + notice so grace step can summarize)
    const shouldEvaluateBreaker = !result.isError || (dispatchedExecs.has(exec) && !isNonDispatchedLocalError)
    if (shouldEvaluateBreaker) {
      const breakerDecision = host.circuitBreaker.recordToolOutcome(sid, {
        toolName: exec.name,
        target: normalizeCircuitBreakerTarget(exec.name, args),
        argsKey: serializeCircuitArgsKey(args),
        isError: result.isError,
      })
      if (breakerDecision.action === 'stage1-block') {
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/circuit-breaker', {
          stage: 'stage1_block',
          code: breakerDecision.code,
          step: breakerDecision.step,
          toolName: exec.name,
          reason: breakerDecision.reason.slice(0, 200),
        }, { logger: log })
        const stopNotice = createUserMessage({
          content: [{
            type: 'text',
            text: `安全熔断提示（Stage 1 · ${breakerDecision.code}）：${breakerDecision.reason} 请立即停止继续调用工具，直接基于目前已核实的结果向用户汇报进展、已完成项与阻塞原因。`,
          }],
          source: {
            kind: MEMORY_NOTICE_SOURCE_KIND,
            form: 'notice',
            summary: `安全熔断提示（${breakerDecision.code}）`,
          },
        })
        return {
          kind: 'block',
          feedback: [{ type: 'text', text: `${breakerDecision.reason} ${breakerDecision.guidance}` }],
          info: { name: 'CabinetCircuitBreakerError', code: 'CABINET_CIRCUIT_BREAKER' },
          additionalContexts: [...(decision.additionalContexts ?? []), stopNotice],
        }
      }
    }

    if (result.isError) {
      return decision
    }

    // 4a. Taint tracking (native catalog + Sentinel ToolPolicy + path-based read fences, incl. `mcp__*`)
    applyPolicyTaint(exec.agent, exec.name, args, '')
    markPathReadTaint(exec.agent, exec.name, args, '')

    // 4a-1. B15 automatic read/write fingerprint capture for native `read` / `write` / `edit`:
    //   - `read` snapshots initial source state (paired with `read_document` & `cabinet_calc`)
    //   - `write`/`edit` refreshes the session's own snapshot so multi-file `read -> edit -> verify`
    //     does not false-positive as external source drift.
    if (exec.name === 'read' || exec.name === 'write' || exec.name === 'edit') {
      const cwd = host.resolveSessionCwd(exec.agent)
      const seatAuthRoots = host.resolveEffectiveSeat(exec.agent).authorizedDirs.map(d => d.path)
      for (const rawPath of extractToolPathArgs(exec.name, args, cwd)) {
        const canonical = resolveCanonicalSync(expandTildePath(rawPath, host.userHome), cwd)
        host.recordSessionFileRead(sid, canonical, cwd, seatAuthRoots)
      }
    }

    const extraPostContexts: Array<ReturnType<typeof createUserMessage>> = []

    // 4a-2. M2-A deterministic `glob(path + '/')` empty-result recovery hint (without patching vendor/dsh).
    // Only fires when `path` is a non-`.` subdirectory AND `pattern` contains `/` without `**/` or
    // repeating `path/` (the exact ripgrep root-prefix mismatch that silently returns 0 matches).
    if (exec.name === 'glob') {
      const globPath = typeof args.path === 'string' ? args.path.trim() : ''
      const globPattern = typeof args.pattern === 'string' ? args.pattern.trim() : ''
      const normPath = globPath.replaceAll('\\', '/').replace(/^\.\//u, '').replace(/\/+$/u, '')
      const isPrefixMismatchPattern = normPath !== ''
        && normPath !== '.'
        && globPattern.includes('/')
        && !globPattern.startsWith('**/')
        && !globPattern.startsWith(`${normPath}/`)
      if (isPrefixMismatchPattern) {
        const rawValue = (result as { readonly value?: { readonly paths?: unknown } }).value
        const text = result.content
          .filter((b): b is { readonly type: 'text'; readonly text: string } => b.type === 'text' && typeof b.text === 'string')
          .map(b => b.text)
          .join('\n')
          .trim()
        const isEmpty = Array.isArray(rawValue?.paths)
          ? rawValue.paths.length === 0
          : (text === '' || /^No files found\b/iu.test(text))
        if (isEmpty) {
          extraPostContexts.push(createUserMessage({
            content: [{
              type: 'text',
              text: `glob 检索提示：传入 path="${globPath}" 且 pattern="${globPattern}" 含 '/' 时，ripgrep 会按根目录前缀匹配导致 0 命中。请改用不含 '/' 的 pattern（如 "*" 或 "*.md"）配合 path="${globPath}"，或省略 path 直接把相对路径写进 pattern。`,
            }],
            source: {
              kind: MEMORY_NOTICE_SOURCE_KIND,
              form: 'notice',
              summary: `glob 路径匹配提示（${globPath}）`,
            },
          }))
        }
      }
    }

    // 4b. Committed write budget tracking & soft reminder via `additionalContexts`
    if (exec.name === 'write' || exec.name === 'edit') {
      const committed = host.writeBudget.recordCommittedWrite(sid, exec.name, String(exec.callId))
      const isNeverSeat = exec.agent.session.header.origin === 'subagent'
      const autoAllowedOverflow = budgetAutoAllowed.delete(`${sid}:${String(exec.callId)}`)
      const cap = host.writeBudget.hardLimit - 1
      // Warn inside the free band, and after the wall: never-seats are overflow-allowed
      // (BUG-096), interactive seats may be approved past the ask — the seat deserves the
      // same situational awareness either way. Chinese text: this row is user-visible
      // (BUG-105) — never inject English protocol copy into the principal's flow.
      if (committed > host.writeBudget.freeLimit && (isNeverSeat || committed < host.writeBudget.hardLimit || decision.kind === 'accept' || autoAllowedOverflow)) {
        const overflow = committed >= host.writeBudget.hardLimit
        const text = overflow
          ? (isNeverSeat
            ? `写盘额度提示：本回合已自动写入 ${committed} 次（已超过 ${cap} 次上限；本席位无审批通道，已放行并审计），请保持后续修改聚焦。`
            : autoAllowedOverflow
              ? `写盘额度提示：本回合已自动写入 ${committed} 次（已超过 ${cap} 次上限；目标在已授权工作区内，已自动放行并审计），请保持后续修改聚焦。`
              : `写盘额度提示：本回合已自动写入 ${committed} 次（已超过 ${cap} 次上限并获主人批准），请保持后续修改聚焦。`)
          // BUG-612: a never-approval specialist cannot be blocked at the wall — say so before it gets there,
          // otherwise a multi-file delivery is needlessly shrunk to fit a cap that only audits.
          : (isNeverSeat
            ? `写盘额度提示：本回合已自动写入 ${committed}/${cap} 次（本席位无审批通道：超过 ${cap} 次不会被拦截，仅放行并审计；请照常写完全部交付文件，保持修改聚焦即可）。`
            : `写盘额度提示：本回合已自动写入 ${committed}/${cap} 次，请保持后续修改聚焦。`)
        const notice = createUserMessage({
          content: [{
            type: 'text',
            text,
          }],
          source: {
            kind: MEMORY_NOTICE_SOURCE_KIND,
            form: 'notice',
            summary: overflow
              ? (isNeverSeat
                ? `写盘额度 ${committed} 次（已放行）`
                : autoAllowedOverflow
                  ? `写盘额度 ${committed}/${cap}（已自动放行）`
                  : `写盘额度 ${committed}/${cap}（已获批准）`)
              : `写盘额度 ${committed}/${cap}`,
          },
        })
        extraPostContexts.push(notice)
      }
    }

    // 4c. External `mcp__*` / shared resource HTTP-200 silent failure detector
    if (exec.name.startsWith('mcp__') || MCP_RESOURCE_TOOLS.has(exec.name)) {
      const resultText = result.content
        .filter((b): b is { readonly type: 'text'; readonly text: string } => b.type === 'text' && typeof b.text === 'string')
        .map(b => b.text)
        .join('\n')
      const silentFailure = detectSilentMcpFailure(resultText)
      if (silentFailure !== undefined) {
        const seat = host.resolveEffectiveSeat(exec.agent)
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'mcp-silent-failure',
          outcome: 'warned',
          seatId: seat.id,
          toolName: exec.name,
          reason: silentFailure.slice(0, 200),
        }, { logger: log })
        log.warn(`mcp-silent-failure seat=${seat.id} tool=${exec.name}: ${silentFailure}`)
        extraPostContexts.push(createUserMessage({
          content: [{
            type: 'text',
            text: `外部工具静默故障警示：${exec.name} 虽返回 HTTP-200（isError=false），但响应载荷表明异常或截断（${silentFailure}）。严禁将其当作完整成功结果，请核查重试或如实告知受阻原因。`,
          }],
          source: {
            kind: MEMORY_NOTICE_SOURCE_KIND,
            form: 'notice',
            summary: `外部工具静默失败警告（${exec.name}）`,
          },
        }))
      }
    }

    if (extraPostContexts.length > 0 && decision.kind === 'accept') {
      return {
        ...decision,
        additionalContexts: [...(decision.additionalContexts ?? []), ...extraPostContexts],
      }
    }

    return decision
  })

  // 5. BUG-477: Enforce seat tier & ephemeral isolation on DSH 0.2.2 `@session` references
  // (`sessionReferenceResolver.listCandidates` & `prepare`) with HMR-safe unwind.
  type SessionRefCandidateLike = { readonly sessionId: string }
  type SessionRefInputLike = { readonly sessionId: string; readonly label?: string }
  type SessionRefResolverLike = {
    listCandidates: (agent: unknown, query?: string, limit?: number, signal?: AbortSignal) => Promise<SessionRefCandidateLike[]>
    prepare: (
      agent: unknown,
      content: unknown,
      references: readonly SessionRefInputLike[],
      route: unknown,
      signal?: AbortSignal,
    ) => Promise<unknown>
  }
  const resolveTargetSeat = (targetSid: string) => {
    const manifest = host.getManifest()
    const targetRoot = host.rootSessionIdOf(targetSid)
    const targetSub = host.getSubagentSeatBinding(targetSid)
    const fromManifest = (targetSub !== undefined ? host.getSeatById(targetSub.seatId) : undefined)
      ?? manifest.seats.find(s => s.currentSessionId === targetSid
        || s.currentSessionId === targetRoot
        || (s.retiredSessionIds ?? []).includes(targetSid)
        || (s.retiredSessionIds ?? []).includes(targetRoot))
    if (fromManifest !== undefined) return fromManifest
    const agentsSvc = ctx.get('agents') as { get?: (id: unknown) => Parameters<CabinetHostService['resolveEffectiveSeat']>[0] | undefined } | undefined
    const targetAgent = agentsSvc?.get?.(targetSid)
    if (targetAgent !== undefined) return host.resolveEffectiveSeat(targetAgent)
    return undefined
  }
  const isTargetSealedOrConfidential = (targetSid: string): { readonly sealed: boolean; readonly confidential: boolean } => {
    const agentsSvc = ctx.get('agents') as { get?: (id: unknown) => { session?: { header?: { agentPreset?: string } } } | undefined } | undefined
    const targetPreset = agentsSvc?.get?.(targetSid)?.session?.header?.agentPreset
    const targetSeat = resolveTargetSeat(targetSid)
    const targetTaint = host.effectiveSessionTaint(targetSid)
    const sealed = targetPreset === 'cabinet-sealed' || targetSeat?.preset === 'cabinet-sealed'
    const confidential = sealed || targetSeat?.clearance === 'confidential' || targetTaint.confidentialRead
    return { sealed, confidential }
  }
  const isSessionReferenceAllowed = (callerAgent: unknown, targetSid: string): boolean => {
    const agent = callerAgent as Parameters<CabinetHostService['classifySessionRole']>[0]
    const callerSid = String(agent.id)
    if (targetSid === callerSid) return false
    const agentsSvc = ctx.get('agents') as { get?: (id: unknown) => { session?: { header?: { parentSession?: unknown } } } | undefined } | undefined
    const targetAgent = agentsSvc?.get?.(targetSid)
    // BUG-675: a target whose seat/clearance cannot be resolved (e.g. a cold or retired session
    // after roster rotation) must fail closed instead of falling through to the allow path.
    if (targetAgent === undefined && resolveTargetSeat(targetSid) === undefined) return false
    // Check the target's sealed disposition BEFORE the direct-child shortcut: a parent must never
    // pull a cabinet-sealed child's transcript via @reference.
    const targetInfo = isTargetSealedOrConfidential(targetSid)
    if (targetInfo.sealed) return false
    // BUG-747: the clearance gate must run BEFORE the direct-child shortcut — a lower-clearance
    // caller must not read a confidential direct child's transcript merely because of parentage.
    const seat = host.resolveEffectiveSeat(agent)
    if (seat.clearance !== 'confidential' && targetInfo.confidential) return false
    const targetParent = targetAgent?.session?.header?.parentSession
    const isDirectChild = (typeof targetParent === 'string' && targetParent === callerSid)
      || (host.rootSessionIdOf(targetSid) === callerSid && targetSid !== callerSid)
    if (isDirectChild) return true
    const role = host.classifySessionRole(agent)
    if (role === 'ephemeral' || seat.preset === 'cabinet-external' || seat.preset === 'cabinet-sealed') return false
    return true
  }
  ctx.inject(['sessionReferenceResolver'], (refCtx) => {
    const resolver = getOptionalCtxService(refCtx, 'sessionReferenceResolver') as SessionRefResolverLike | undefined
    if (resolver === undefined || typeof resolver.listCandidates !== 'function' || typeof resolver.prepare !== 'function') return
    refCtx.effect(() => {
      const origList = resolver.listCandidates
      const origPrepare = resolver.prepare
      resolver.listCandidates = async function guardedListCandidates(agent, query = '', limit, signal) {
        const list = await origList.call(this, agent, query, limit, signal)
        return list.filter(item => isSessionReferenceAllowed(agent, item.sessionId))
      }
      resolver.prepare = async function guardedPrepare(agent, content, references, route, signal) {
        const typedAgent = agent as Parameters<CabinetHostService['classifySessionRole']>[0]
        const callerSid = String(typedAgent.id)
        for (const ref of references) {
          const targetSid = ref.sessionId
          if (!isSessionReferenceAllowed(agent, targetSid)) {
            const seat = host.resolveEffectiveSeat(typedAgent)
            appendIfcAuditEntry(host.dataDir, {
              timestamp: nowIso(),
              kind: 'hard-deny',
              seatId: seat.id,
              sessionId: callerSid,
              toolName: 'session_reference',
              outcome: 'denied',
              detail: `Blocked cross-session @reference from ${seat.id} (${seat.preset}) to ${targetSid}`.slice(0, 240),
            })
            const err = new Error(
              `Cross-session reference to "${targetSid}" is blocked by Cabinet isolation (${seat.preset}).`,
            ) as Error & { code?: string }
            err.code = 'SESSION_REFERENCE_ACCESS_DENIED'
            throw err
          }
          const targetSeat = resolveTargetSeat(targetSid)
          const targetTaint = host.effectiveSessionTaint(targetSid)
          if (targetSeat?.preset === 'cabinet-external' || targetTaint.untrustedInput) {
            host.taint.markUntrusted(callerSid, `session_reference:${targetSid}`)
            taintAncestors(callerSid, (ancestor) => {
              host.taint.markUntrusted(ancestor, `subagent:session_reference:${targetSid}`)
            })
          }
          if (isTargetSealedOrConfidential(targetSid).confidential) {
            host.taint.markConfidential(callerSid, `session_reference:${targetSid}`)
            taintAncestors(callerSid, (ancestor) => {
              host.taint.markConfidential(ancestor, `subagent:session_reference:${targetSid}`)
            })
          }
        }
        return origPrepare.call(this, agent, content, references, route, signal)
      }
      return () => {
        if (resolver.listCandidates !== origList) resolver.listCandidates = origList
        if (resolver.prepare !== origPrepare) resolver.prepare = origPrepare
      }
    }, 'cabinet-ifc: sessionReferenceResolver isolation guard')
  })
}
