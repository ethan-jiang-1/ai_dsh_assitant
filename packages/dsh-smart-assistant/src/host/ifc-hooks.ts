/**
 * Host-level Lite-IFC hooks (`installIfcHooks`):
 * - Dual-mounted pure synchronous `checkHardGuardSync`: front of `'tools/pre-execute'` (beats
 *   any `ask` dialog) + irrevocable `ctx.tools.guard(...)` backstop.
 * - Cross-seat Lite-IFC transfer gate on `cabinet_ask` (with localized `en`/`zh` `displayReason`
 *   and SHA-256 payload hash, audited to `audit/ifc-approvals.jsonl`).
 * - 5-condition multi-root `WriteApprover` on `'tools/execute'` + `'approval/request'`
 *   (`write`/`edit` inside explicit `read-write` dirs only — NEVER `bash`).
 * - Per-turn persistent write budget (`'session/event'` reset + `'tools/pre-execute'` hard ask
 *   + `'tools/post-execute'` `additionalContexts` warning — NEVER `agent.inject()`).
 * - Session taint tracking (`untrustedInput` / `confidentialRead`) inherited across subagents.
 *
 * @module dsh-smart-assistant/host/ifc-hooks
 */
import { lookup as dnsLookup } from 'node:dns/promises'
import { existsSync, lstatSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-session'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import {
  appendIfcAuditEntry,
  checkHardGuardSync,
  evaluateCrossSeatTransfer,
  extractToolPathArgs,
  extractUrlArgs,
  formatThreePartRefusal,
  hasOutboundHttpProxy,
  isInsideDir,
  isPrivateOrReservedIp,
  resolveCanonicalSync,
  DISPATCH_RESULT_SOURCE_KIND,
  MEMORY_NOTICE_SOURCE_KIND,
  READ_TOOLS,
  RECURSIVE_SEARCH_TOOLS,
  UNTRUSTED_PRODUCER_TOOLS,
} from '../core/index.ts'
import { cabinetLogger, getOptionalCtxService, recordCabinetTrace } from './observability.ts'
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
  const guardContextByExec = new WeakMap<object, ReturnType<typeof host.buildHardGuardContext>>()

  // Pure synchronous hard guard shared across pre-execute front AND irrevocable ctx.tools.guard
  const evaluateHardGuard = (exec: Readonly<ToolExecution>): string | undefined => {
    if (exec.agent === undefined) return undefined
    const guardCtx = guardContextByExec.get(exec) ?? host.buildHardGuardContext(exec.agent)
    if (!guardContextByExec.has(exec)) guardContextByExec.set(exec, guardCtx)
    const rawArgs = asRecord(exec.arguments)
    const baseDeny = checkHardGuardSync(guardCtx, exec.name, rawArgs)
    if (baseDeny !== undefined) return baseDeny
    // BUG-287: when `verify_deliverable` receives a directory, also pre-check `<dir>/README.md` before execute resolves it.
    if (exec.name === 'verify_deliverable' && typeof rawArgs.file_path === 'string' && rawArgs.file_path.trim() !== '') {
      const dirCandidate = resolveCanonicalSync(rawArgs.file_path, guardCtx.sessionCwd)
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
  })

  ctx.on('agent/disposed', ({ agent }) => {
    const prefix = `${String(agent.id)}:`
    for (const k of pendingAskByCall.keys()) {
      if (k.startsWith(prefix)) pendingAskByCall.delete(k)
    }
    for (const k of pendingAskByApprovalId.keys()) {
      if (k.startsWith(prefix)) pendingAskByApprovalId.delete(k)
    }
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

    // 1a-2. Layer 2 async SSRF DNS rebinding guard for `web_fetch` in direct-connect mode
    // (skipped when outbound HTTP(S)/ALL proxy env vars are set so Clash/Surge fake-IP users keep working).
    if (exec.name === 'web_fetch' && !hasOutboundHttpProxy(process.env)) {
      const resolveAddresses = host.ssrfLookup
        ?? (async (hostname: string): Promise<readonly string[]> => {
          const rows = await dnsLookup(hostname, { all: true, order: 'verbatim' })
          return rows.map(r => r.address)
        })
      for (const rawUrl of extractUrlArgs(args)) {
        let hostname = ''
        try {
          hostname = new URL(rawUrl.trim()).hostname.replace(/^\[|\]$/gu, '').replace(/\.+$/u, '')
        } catch {
          continue
        }
        if (hostname === '' || isIP(hostname) !== 0) continue
        let addresses: readonly string[] = []
        try {
          addresses = await resolveAddresses(hostname)
        } catch {
          // DNS resolution error (e.g. offline/NXDOMAIN): let web_fetch surface the native network error.
          continue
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

    // 1a-3. Sentinel ToolPolicy clean-origin gate and native external-approval dialog
    const policyDecision = host.evaluateToolPolicy(seat, exec.name, args)
    if (policyDecision.taint.requiresCleanOrigin) {
      const callerTaint = host.taint.effective(sid, host.parentChainOf(sid))
      if (callerTaint.untrustedInput) {
        const cleanDeny = formatThreePartRefusal({
          reason: `受控外发/敏感工具 ${exec.name} 要求干净会话起点（requiresCleanOrigin），禁止在已读不可信外源数据的会话执行。`,
          impact: '当前会话持有 untrustedInput 污点，本次工具调用已被同步硬拒。',
          howToFix: '请开启未读外源数据的新会话，或由干净主理人核对后再执行该动作。',
        })
        appendIfcAuditEntry(host.dataDir, {
          timestamp: nowIso(),
          kind: 'hard-deny',
          seatId: seat.id,
          sessionId: sid,
          toolName: exec.name,
          outcome: 'denied',
          detail: cleanDeny.slice(0, 240),
        })
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'hard-deny',
          outcome: 'denied',
          seatId: seat.id,
          toolName: exec.name,
          reason: cleanDeny.slice(0, 200),
        }, { logger: log })
        log.warn(`hard-deny(requiresCleanOrigin) seat=${seat.id} tool=${exec.name}`)
        return { kind: 'deny', reason: cleanDeny }
      }
    }
    if (policyDecision.risk === 'external-approval') {
      const serverArg = typeof args.server === 'string' && args.server.trim() !== ''
        ? ` (server=${args.server.trim()})`
        : ''
      const targetLabel = `${exec.name}${serverArg}`
      const rulesLabel = policyDecision.matchedRuleIds.join(', ') || 'external-approval'
      const reason = `Sentinel ToolPolicy [${rulesLabel}] requires principal approval before executing ${targetLabel}.`
      const displayReason = {
        zh: `外部受控操作审批：席位 "${seat.displayName}" 申请执行 ${targetLabel}，请核对内容后选择允许一次或拒绝。`,
        en: `External approval required: advisor "${seat.displayName}" asks to run ${targetLabel}.`,
      }
      const detail = displayReason.zh.slice(0, 240)
      pendingAskByCall.set(`${sid}:${String(exec.callId)}`, {
        kind: 'tool-policy-ask',
        seatId: seat.id,
        sessionId: sid,
        toolName: exec.name,
        detail,
      })
      appendIfcAuditEntry(host.dataDir, {
        timestamp: nowIso(),
        kind: 'tool-policy-ask',
        seatId: seat.id,
        sessionId: sid,
        toolName: exec.name,
        outcome: 'asked',
        detail,
      })
      recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
        kind: 'tool-policy-ask',
        outcome: 'asked',
        seatId: seat.id,
        toolName: exec.name,
        rules: policyDecision.matchedRuleIds,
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
        const taint = host.taint.effective(sid, host.parentChainOf(sid))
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

    // 1c. Per-turn persistent write budget hard confirmation (`>= hardLimit`)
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
      const evalRes = host.writeBudget.evaluatePreExecute(sid, exec.name, { targetLabel: targetPath, approvalPolicy })
      if (evalRes.stage === 'overflow-allow' && evalRes.reason !== undefined) {
        const detail = (evalRes.displayReason?.zh || evalRes.reason).slice(0, 240)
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

  // 3. Five-condition multi-root WriteApprover (B12)
  ctx.on('tools/execute', async (exec, next) => {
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

  // 4. Post-execute: taint propagation + write budget in-turn correction (NEVER agent.inject())
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (exec.agent === undefined || result.isError) return decision

    const sid = String(exec.agent.id)
    const args = asRecord(exec.arguments)
    // Lineage must be registered before `parentChainOf()` is consulted; the real pipeline gives
    // this for free on `tools/pre-execute`, but observing explicitly keeps the upward hop
    // independent of hook ordering.
    host.observeAgent(exec.agent)

    // 4a. Taint tracking (native catalog + Sentinel ToolPolicy + path-based read fences)
    const postSeat = host.resolveEffectiveSeat(exec.agent)
    const postPolicy = host.evaluateToolPolicy(postSeat, exec.name, args)
    if (UNTRUSTED_PRODUCER_TOOLS.has(exec.name) || postPolicy.taint.producesUntrusted) {
      const before = host.taint.effective(sid, host.parentChainOf(sid))
      host.taint.markUntrusted(sid, exec.name)
      taintAncestors(sid, (ancestor) =>{  host.taint.markUntrusted(ancestor, `subagent:${exec.name}`) })
      if (!before.untrustedInput) {
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'taint',
          outcome: 'untrusted-marked',
          seatId: postSeat.id,
          toolName: exec.name,
          confidentialRead: before.confidentialRead,
          untrustedInput: true,
        }, { logger: log })
      }
    }
    if (postPolicy.taint.readsConfidential) {
      const before = host.taint.effective(sid, host.parentChainOf(sid))
      host.taint.markConfidential(sid, `tool-policy:${exec.name}`)
      taintAncestors(sid, (ancestor) => { host.taint.markConfidential(ancestor, `subagent:tool-policy:${exec.name}`) })
      if (!before.confidentialRead) {
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'taint',
          outcome: 'confidential-marked',
          seatId: postSeat.id,
          toolName: exec.name,
          confidentialRead: true,
          untrustedInput: before.untrustedInput || postPolicy.taint.producesUntrusted,
        }, { logger: log })
      }
    }
    if (READ_TOOLS.has(exec.name)) {
      const cwd = host.resolveSessionCwd(exec.agent)
      const seat = host.resolveEffectiveSeat(exec.agent)
      const privateDirs = host.getConfidentialRootsForTaint(cwd, seat.id)
      const caseFold = process.platform === 'darwin' || process.platform === 'win32'
      const fold = (p: string): string => (caseFold ? p.toLowerCase() : p)
      const recursiveSearch = RECURSIVE_SEARCH_TOOLS.has(exec.name)
      const before = host.taint.effective(sid, host.parentChainOf(sid))
      let newlyMarked = false
      let newlyUntrusted = false
      for (const rawPath of extractToolPathArgs(exec.name, args, cwd)) {
        const canonical = resolveCanonicalSync(rawPath, cwd)
        if (host.isUntrustedReadTarget(canonical, cwd, seat)) {
          host.taint.markUntrusted(sid, `untrusted-kb:${rawPath}`)
          taintAncestors(sid, (ancestor) =>{  host.taint.markUntrusted(ancestor, `subagent:untrusted-kb:${rawPath}`) })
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
          ? rawPath
          : `${exec.name}:scope:${rawPath}`
        host.taint.markConfidential(sid, source)
        taintAncestors(sid, (ancestor) =>{  host.taint.markConfidential(ancestor, `subagent:${source}`) })
        newlyMarked = true
      }
      if (newlyMarked && !before.confidentialRead) {
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'taint',
          outcome: 'confidential-marked',
          seatId: seat.id,
          toolName: exec.name,
          confidentialRead: true,
          untrustedInput: before.untrustedInput || newlyUntrusted,
        }, { logger: log })
      } else if (newlyUntrusted && !before.untrustedInput) {
        recordCabinetTrace(exec.agent.session, 'plugin:cabinet/ifc-gate', {
          kind: 'taint',
          outcome: 'untrusted-marked',
          seatId: seat.id,
          toolName: exec.name,
          confidentialRead: before.confidentialRead || newlyMarked,
          untrustedInput: true,
        }, { logger: log })
      }
    }

    // 4b. Committed write budget tracking & soft reminder via `additionalContexts`
    if (exec.name === 'write' || exec.name === 'edit') {
      const committed = host.writeBudget.recordCommittedWrite(sid, exec.name)
      const isNeverSeat = exec.agent.session.header.origin === 'subagent'
      const cap = host.writeBudget.hardLimit - 1
      // Warn inside the free band, and after the wall: never-seats are overflow-allowed
      // (BUG-096), interactive seats may be approved past the ask — the seat deserves the
      // same situational awareness either way. Chinese text: this row is user-visible
      // (BUG-105) — never inject English protocol copy into the principal's flow.
      if (committed > host.writeBudget.freeLimit && (isNeverSeat || committed < host.writeBudget.hardLimit || decision.kind === 'accept')) {
        const overflow = committed >= host.writeBudget.hardLimit
        const text = overflow
          ? (isNeverSeat
            ? `写盘额度提示：本回合已自动写入 ${committed} 次（已超过 ${cap} 次上限；本席位无审批通道，已放行并审计），请保持后续修改聚焦。`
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
              ? (isNeverSeat ? `写盘额度 ${committed} 次（已放行）` : `写盘额度 ${committed}/${cap}（已获批准）`)
              : `写盘额度 ${committed}/${cap}`,
          },
        })
        if (decision.kind === 'accept') {
          return {
            ...decision,
            additionalContexts: [...(decision.additionalContexts ?? []), notice],
          }
        }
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
      ?? manifest.seats.find(s => s.currentSessionId === targetSid || s.currentSessionId === targetRoot)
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
    const targetTaint = host.taint.effective(targetSid, host.parentChainOf(targetSid))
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
    const targetParent = targetAgent?.session?.header?.parentSession
    const isDirectChild = (typeof targetParent === 'string' && targetParent === callerSid)
      || (host.rootSessionIdOf(targetSid) === callerSid && targetSid !== callerSid)
    if (isDirectChild) return true
    const role = host.classifySessionRole(agent)
    const seat = host.resolveEffectiveSeat(agent)
    if (role === 'ephemeral' || seat.preset === 'cabinet-external' || seat.preset === 'cabinet-sealed') return false
    const targetInfo = isTargetSealedOrConfidential(targetSid)
    if (targetInfo.sealed) return false
    if (seat.clearance !== 'confidential' && targetInfo.confidential) return false
    return true
  }
  ctx.inject(['sessionReferenceResolver' as never], (refCtx) => {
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
          const targetTaint = host.taint.effective(targetSid, host.parentChainOf(targetSid))
          if (targetSeat?.preset === 'cabinet-external' || targetTaint.untrustedInput) {
            host.taint.markUntrusted(callerSid, `session_reference:${targetSid}`)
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
