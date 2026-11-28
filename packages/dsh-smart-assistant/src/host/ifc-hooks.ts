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
import type { Context } from '@deepseek-ai/cordis'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-session'
import type { ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-user-approval'
import {
  appendIfcAuditEntry,
  checkHardGuardSync,
  evaluateCrossSeatTransfer,
  extractToolPathArgs,
  isInsideDir,
  resolveCanonicalSync,
} from 'cabinet-core'
import type { CabinetHostService } from './service.ts'

const UNTRUSTED_PRODUCER_TOOLS = new Set(['web_search', 'web_fetch'])
const READ_TOOLS = new Set(['read', 'read_image', 'read_document', 'glob', 'grep'])

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function nowIso(): string {
  return new Date().toISOString()
}

export function installIfcHooks(ctx: Context, host: CabinetHostService): void {
  // Pure synchronous hard guard shared across pre-execute front AND irrevocable ctx.tools.guard
  const evaluateHardGuard = (exec: Readonly<ToolExecution>): string | undefined => {
    if (exec.agent === undefined) return undefined
    const guardCtx = host.buildHardGuardContext(exec.agent)
    return checkHardGuardSync(guardCtx, exec.name, asRecord(exec.arguments))
  }

  // Track new principal user turns to reset per-turn write budget (B13)
  ctx.on('session/event', (session, event) => {
    if (event.type === 'user/message' && event.data.source.kind === 'user') {
      host.writeBudget.resetTurn(String(session.id))
    }
  })

  // 1. Front of `tools/pre-execute`: hard deny FIRST, then Lite-IFC cross-seat ask, then write budget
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
      return { kind: 'deny', reason: hardDeny }
    }

    // 1b. Cross-seat Lite-IFC gate on `cabinet_ask`
    if (exec.name === 'cabinet_ask') {
      const targetId = typeof args.to === 'string' ? args.to.trim() : ''
      const brief = typeof args.brief === 'string' ? args.brief : ''
      const contextFiles = Array.isArray(args.contextFiles)
        ? args.contextFiles.filter((f): f is string => typeof f === 'string')
        : []
      const toSeat = host.getSeatById(targetId)
      if (toSeat !== undefined) {
        const taint = host.taint.effective(sid, host.parentChainOf(sid))
        const decision = evaluateCrossSeatTransfer({
          fromSeat: seat,
          fromTaint: taint,
          toSeat,
          brief,
          contextFiles,
        })
        if (decision.kind === 'deny') {
          appendIfcAuditEntry(host.dataDir, {
            timestamp: nowIso(),
            kind: 'ifc-transfer',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            outcome: 'denied',
            payloadHash: decision.payloadHash,
            detail: decision.reason.slice(0, 240),
          })
          return { kind: 'deny', reason: decision.reason }
        }
        if (decision.kind === 'ask') {
          appendIfcAuditEntry(host.dataDir, {
            timestamp: nowIso(),
            kind: 'ifc-transfer',
            seatId: seat.id,
            sessionId: sid,
            toolName: exec.name,
            outcome: 'asked',
            payloadHash: decision.payloadHash,
            detail: decision.reason.slice(0, 240),
          })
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
      const evalRes = host.writeBudget.evaluatePreExecute(sid, exec.name, { targetLabel: targetPath })
      if (evalRes.stage === 'ask-pre' && evalRes.reason !== undefined && evalRes.displayReason !== undefined) {
        appendIfcAuditEntry(host.dataDir, {
          timestamp: nowIso(),
          kind: 'write-budget-ask',
          seatId: seat.id,
          sessionId: sid,
          toolName: exec.name,
          outcome: 'asked',
          detail: evalRes.reason,
        })
        return {
          kind: 'ask',
          reason: evalRes.reason,
          displayReason: evalRes.displayReason,
        }
      }
    }

    return next()
  })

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
  })

  // 4. Post-execute: taint propagation + write budget in-turn correction (NEVER agent.inject())
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (exec.agent === undefined || result.isError) return decision

    const sid = String(exec.agent.id)
    const args = asRecord(exec.arguments)

    // 4a. Taint tracking
    if (UNTRUSTED_PRODUCER_TOOLS.has(exec.name) || exec.name.startsWith('mcp__')) {
      host.taint.markUntrusted(sid, exec.name)
    } else if (READ_TOOLS.has(exec.name)) {
      const cwd = host.resolveSessionCwd(exec.agent)
      const confCanonical = resolveCanonicalSync(host.confidentialDir, cwd)
      for (const rawPath of extractToolPathArgs(exec.name, args, cwd)) {
        const canonical = resolveCanonicalSync(rawPath, cwd)
        if (isInsideDir(canonical, confCanonical)) {
          host.taint.markConfidential(sid, rawPath)
        }
      }
    }

    // 4b. Committed write budget tracking & soft reminder via `additionalContexts`
    if (exec.name === 'write' || exec.name === 'edit') {
      const committed = host.writeBudget.recordCommittedWrite(sid, exec.name)
      if (committed > host.writeBudget.freeLimit && committed < host.writeBudget.hardLimit) {
        const notice = createUserMessage({
          content: [{
            type: 'text',
            text: `Write budget notice: ${committed}/${host.writeBudget.hardLimit - 1} automatic persistent file writes used in this turn. Keep remaining edits tightly scoped.`,
          }],
          source: {
            kind: 'cabinet-memory-notice',
            form: 'notice',
            summary: `Write budget ${committed}/${host.writeBudget.hardLimit - 1}`,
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
}
