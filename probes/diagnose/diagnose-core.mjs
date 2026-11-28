/**
 * Pure read-only diagnosis & incident reconstruction core for `dsh-smart-assistant` (V3).
 *
 * - Consumes DSH native session logs (plain `.jsonl` and native `.jsonl.zstd` via `node:zlib`).
 * - Aligns core metrics (`turns`, `steps`, `llmMs`, `toolMs`, `inTok`, `outTok`, `cacheRead`,
 *   `cacheHitRate`, `maxContext`) with `@deepseek-ai/dsh-session-stats`.
 * - Skips inherited fork prefixes (`session/end-seed { inherited: true }`) when `ownOnly: true`.
 * - Pairs native `command/run`<->`command/done`, `approval/asked`<->`approval/decided`, and
 *   consumes `plugin:cabinet/*` ignorable traces.
 * - Reconstructs the V3 multi-seat federated topology (`1 primary root + N specialist roots +
 *   per-seat subagents`) linked by `cabinet.yaml`, `dispatches.json`, `plugin:cabinet/dispatch`,
 *   `cabinet-consult`, and `parentSession`, correlating `<DSH_HOME>/logs/cabinet-host.log` and
 *   `<cabinetHome>/audit/ifc-approvals.jsonl` within the incident time window.
 *
 * Strictly read-only, zero model calls, zero side effects.
 */
import { existsSync, readFileSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'

const TOKEN_QUERY = /((?:[?&]|\b)token=)[^\s&"'<>]+/gi
const BEARER_SECRET = /(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi
const SK_SECRET = /\bsk-[A-Za-z0-9_-]{8,}\b/g

const DEV_SKILL_MARKERS = [
  'AGENTS.md —— 本 repo',
  'dev-startup',
  'pre-push-evidence',
  'repo-live-probe',
  'semantic-drift-audit',
  'note-archive-judgment',
  'client-ui-contribution',
]

const MEMORY_PROTECTED_RE = /(?:^|[/\\])(?:USER\.md|shared[/\\]MEMORY\.md)$/i
const DELIVERABLES_PATH_RE = /(?:^|[/\\])deliverables[/\\]/i

/** Redact tokens and API keys from any rendered diagnostic text. */
export function redactDiagnosticText(text) {
  return String(text ?? '')
    .replace(TOKEN_QUERY, '$1<redacted>')
    .replace(BEARER_SECRET, '$1<redacted>')
    .replace(SK_SECRET, 'sk-<redacted>')
}

/** @param {unknown} v */
function nonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0
}

/** @param {unknown} v */
function toEpochMs(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const parsed = Date.parse(v)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

/** @param {unknown} value */
function extractText(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(extractText).filter(Boolean).join(' ')
  if (value !== null && typeof value === 'object') {
    const rec = /** @type {Record<string, unknown>} */ (value)
    if (typeof rec.text === 'string') return rec.text
    if (rec.message !== undefined) return extractText(rec.message)
    if (rec.content !== undefined) return extractText(rec.content)
  }
  return ''
}

/** @param {unknown} raw */
function parseArgsObject(raw) {
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    return /** @type {Record<string, unknown>} */ (raw)
  }
  if (typeof raw !== 'string' || raw.trim() === '') return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Parse plain JSONL text into session records (skipping empty or corrupt lines). */
export function parseSessionJsonl(text) {
  const out = []
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object') out.push(parsed)
    } catch {
      // Ignore truncated trailing line on active sessions
    }
  }
  return out
}

const ZSTD_MAGIC = 0xFD2FB528
const ZSTD_SKIPPABLE_MIN = 0x184D2A50
const ZSTD_SKIPPABLE_MAX = 0x184D2A5F

/**
 * Decode a single or concatenated multi-frame Zstandard buffer (DSH appends one zstd frame per
 * durable event batch, whereas Node's `zstdDecompressSync` stops after the first frame).
 * Supports RFC 8878 §3.1.2 skippable frames and safely ignores an incomplete or corrupt trailing
 * frame on a live session file without crashing the whole bucket scan.
 * @param {Buffer} buffer
 */
function decodeMultiFrameZstd(buffer) {
  /** @type {Buffer[]} */
  const chunks = []
  let offset = 0
  while (offset + 4 <= buffer.length) {
    const start = offset
    const magic = buffer.readUInt32LE(offset)
    if (magic >= ZSTD_SKIPPABLE_MIN && magic <= ZSTD_SKIPPABLE_MAX) {
      if (buffer.length - offset < 8) break
      const skipSize = buffer.readUInt32LE(offset + 4)
      const nextOffset = offset + 8 + skipSize
      if (nextOffset > buffer.length) break
      offset = nextOffset
      continue
    }
    if (magic !== ZSTD_MAGIC) break
    offset += 4
    if (offset >= buffer.length) break
    const desc = buffer.readUInt8(offset++)
    if ((desc & 0x18) !== 0) break
    const fcsFlag = desc >>> 6
    const singleSeg = (desc & 0x20) !== 0
    const checksum = (desc & 0x04) !== 0
    const dictFlag = desc & 0x03
    const dictBytes = dictFlag === 3 ? 4 : dictFlag
    const fcsBytes = fcsFlag === 0 ? (singleSeg ? 1 : 0) : (1 << fcsFlag)
    const hdrRem = (singleSeg ? 0 : 1) + dictBytes + fcsBytes
    if (buffer.length - offset < hdrRem) break
    offset += hdrRem

    let complete = true
    for (;;) {
      if (buffer.length - offset < 3) { complete = false; break }
      const bh = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (bh & 1) !== 0
      const blockType = (bh >>> 1) & 0x03
      const blockSize = bh >>> 3
      if (blockType === 0x03) { complete = false; break }
      const payloadBytes = blockType === 0x01 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) { complete = false; break }
      offset += payloadBytes
      if (lastBlock) break
    }
    if (!complete) break
    if (checksum) {
      if (buffer.length - offset < 4) break
      offset += 4
    }
    try {
      chunks.push(zstdDecompressSync(buffer.subarray(start, offset)))
    } catch {
      break
    }
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Read and decode either `.jsonl` or concatenated multi-frame `.jsonl.zstd` from disk. */
export function readSessionLogFile(filePath) {
  if (!existsSync(filePath)) return []
  const raw = readFileSync(filePath)
  const text = filePath.endsWith('.zstd') || filePath.endsWith('.zst')
    ? decodeMultiFrameZstd(raw)
    : raw.toString('utf8')
  return parseSessionJsonl(text)
}

/**
 * Summarize one DSH session's event log into metrics, traces, commands, and V3 smells.
 * @param {readonly Record<string, any>[]} records
 * @param {{ ownOnly?: boolean, recent?: number, seatId?: string, seatDisplayName?: string, isPrimary?: boolean }} [options]
 */
export function summarizeCabinetSession(records, options = {}) {
  const ownOnly = options.ownOnly === true
  const recentLimit = Math.max(0, options.recent ?? 2)
  const headerRec = records.find(r => r?.type === 'session') ?? {}
  const header = headerRec.data ?? headerRec

  let effective = records
  if (ownOnly) {
    let cut = -1
    for (let i = 0; i < records.length; i += 1) {
      if (records[i]?.type === 'session/end-seed' && records[i]?.data?.inherited === true) cut = i
    }
    if (cut >= 0) effective = records.slice(cut + 1)
  }

  let firstEventAt = null
  let lastEventAt = null
  let lastTurn = null
  let turns = 0
  let steps = 0
  let llmMs = 0
  let toolMs = 0
  let toolCalls = 0
  let toolErrors = 0
  let inTok = 0
  let outTok = 0
  let cacheRead = 0
  let cacheWrite = 0
  let maxContext = 0
  let requestHeaderCount = 0
  let driftHeaderCount = 0
  let lastReasoningEffort = null

  /** @type {{ turn: unknown, step: unknown, startTime: number } | null} */
  let openStep = null
  /** @type {Map<string, { time: number, name: string, args: Record<string, unknown> }>} */
  const pendingTools = new Map()
  /** @type {Map<string, { name: string, args?: string, startedAt: number | null }>} */
  const openCommands = new Map()
  /** @type {Map<string, { id: string, toolName: string, time: number | null, decided: boolean, outcome?: string }>} */
  const approvals = new Map()

  const commands = []
  const pluginTraces = []
  const linkedSessionIds = new Set()
  const linkedDispatchIds = new Set()
  const recentAssistant = []
  const smells = []
  const seenSmellKeys = new Set()

  let currentTurnHumanText = ''
  let currentTurnSawFileInput = false
  let sawIntentionalHighEffort = false
  let leakedMarkers = []

  const scanLeakedMarkers = (text) => {
    if (!text) return
    for (const marker of DEV_SKILL_MARKERS) {
      if (text.includes(marker) && !leakedMarkers.includes(marker)) {
        leakedMarkers.push(marker)
      }
    }
  }

  const addSmell = (code, severity, detail) => {
    const key = `${code}:${detail}`
    if (seenSmellKeys.has(key)) return
    seenSmellKeys.add(key)
    smells.push({ code, severity, detail: redactDiagnosticText(detail) })
  }

  for (const ev of effective) {
    if (!ev || typeof ev !== 'object') continue
    const t = toEpochMs(ev.time ?? ev.createdAt)
    if (t !== null) {
      if (firstEventAt === null || t < firstEventAt) firstEventAt = t
      if (lastEventAt === null || t > lastEventAt) lastEventAt = t
    }
    const type = String(ev.type ?? '')
    const data = ev.data ?? {}

    if (type === 'request/header') {
      requestHeaderCount += 1
      const reason = typeof data.reason === 'string' ? data.reason : ''
      if (reason === 'change' || (requestHeaderCount > 1 && reason !== 'resume')) {
        driftHeaderCount += 1
      }
      // Real DSH v4 shape: `{ header: { config: { reasoningEffort } }, reason }`; keep flat fallbacks for compatibility
      const eff = data.header?.config?.reasoningEffort ?? data.config?.reasoningEffort ?? data.reasoningEffort
      if (typeof eff === 'string' && eff !== '') lastReasoningEffort = eff
      scanLeakedMarkers(extractText(data.system ?? data.systemPrompt ?? ''))
      continue
    }

    if (type === 'system/message') {
      // Real DSH v4 rendered system prompt event
      scanLeakedMarkers(extractText(data.message?.content ?? data.content ?? data))
      continue
    }

    if (type === 'user/message') {
      const source = data.source ?? {}
      const sourceKind = String(source.kind ?? 'user')
      const text = extractText(data.content ?? data)
      if (sourceKind === 'user') {
        // Track per human turn so casual Turn-1 greetings do not taint legitimate Turn-N deliverables
        currentTurnHumanText = text.trim()
        currentTurnSawFileInput = /\.(?:csv|xlsx|xls|pdf|docx|pptx|md|json|txt)\b|inbox\/|deliverables\//i.test(text)
      } else if (sourceKind === 'cabinet-consult' && typeof source.dispatchId === 'string') {
        linkedDispatchIds.add(source.dispatchId)
      } else if (sourceKind === 'cabinet-dispatch-result' && Array.isArray(source.dispatchIds)) {
        for (const id of source.dispatchIds) {
          if (typeof id === 'string') linkedDispatchIds.add(id)
        }
      }
      // Also check injected skill-catalog or agent-instructions notices for dev leaks
      if (sourceKind === 'skill-catalog' || sourceKind === 'agent-instructions') {
        scanLeakedMarkers(text)
      }
      continue
    }

    if (type === 'step/start') {
      openStep = { turn: data.turn, step: data.step, startTime: t ?? -1 }
      continue
    }

    if (type === 'assistant/message') {
      if (openStep !== null && openStep.turn === data.turn && openStep.step === data.step && t !== null && openStep.startTime >= 0) {
        llmMs += Math.max(0, t - openStep.startTime)
        openStep = null
      }
      const usage = data.usage ?? {}
      const stepIn = nonNeg(usage.inputTokens)
      const stepOut = nonNeg(usage.outputTokens)
      const stepCacheRead = nonNeg(usage.cacheReadTokens)
      const stepCacheWrite = nonNeg(usage.cacheWriteTokens)
      inTok += stepIn
      outTok += stepOut
      cacheRead += stepCacheRead
      cacheWrite += stepCacheWrite
      const ctxSize = stepIn + stepCacheRead + stepCacheWrite
      if (ctxSize > maxContext) maxContext = ctxSize

      const txt = extractText(data.message?.content ?? data.content).trim()
      if (txt !== '' && recentLimit > 0) {
        recentAssistant.push(redactDiagnosticText(txt.slice(0, 220)))
        if (recentAssistant.length > recentLimit) recentAssistant.shift()
      }
      continue
    }

    if (type === 'step/end') {
      if (lastTurn !== data.turn) {
        turns += 1
        lastTurn = data.turn
      }
      steps += 1
      openStep = null
      continue
    }

    if (type === 'tool/call') {
      toolCalls += 1
      const callId = String(data.callId ?? data.id ?? '')
      const name = String(data.name ?? '')
      const args = parseArgsObject(data.arguments)
      if (callId !== '') {
        pendingTools.set(callId, { time: t ?? 0, name, args })
      }
      if (name === 'write' || name === 'edit') {
        const target = String(args.file_path ?? args.path ?? '')
        if (MEMORY_PROTECTED_RE.test(target)) {
          addSmell('memory-raw-fs-attempt', 'warn', `Model attempted raw ${name} on protected memory file "${target}" instead of remember_preference`)
        }
        if (
          DELIVERABLES_PATH_RE.test(target)
          && !currentTurnSawFileInput
          && currentTurnHumanText !== ''
          && currentTurnHumanText.length < 40
          && !/报告|汇报|纪要|交付|方案|起草|整理|分析|总结|文档|写入|文件|备忘|表格|memo|report|draft|deliverable/i.test(currentTurnHumanText)
        ) {
          addSmell('l0-overwrite-or-effort-miss', 'warn', `Casual short turn ("${currentTurnHumanText.slice(0, 30)}") wrote under deliverables/ without file inputs`)
        }
      }
      continue
    }

    if (type === 'tool/result') {
      const msg = data.message ?? {}
      const callId = String(msg.source?.callId ?? msg.toolCallId ?? data.callId ?? '')
      const isError = msg.isError === true || data.isError === true
      if (isError) toolErrors += 1
      if (callId !== '' && pendingTools.has(callId)) {
        const started = pendingTools.get(callId)
        pendingTools.delete(callId)
        if (started !== undefined && t !== null && started.time > 0) {
          toolMs += Math.max(0, t - started.time)
        }
      }
      continue
    }

    if (type === 'turn/end') {
      pendingTools.clear()
      continue
    }

    if (type === 'approval/asked') {
      const id = String(data.id ?? '')
      if (id !== '') {
        approvals.set(id, {
          id,
          toolName: String(data.toolName ?? 'unknown'),
          time: t,
          decided: false,
        })
      }
      continue
    }

    if (type === 'approval/decided') {
      const id = String(data.id ?? '')
      const rec = approvals.get(id)
      const outcome = String(data.outcome ?? '')
      if (rec !== undefined) {
        rec.decided = true
        rec.outcome = outcome
      } else if (id !== '') {
        approvals.set(id, { id, toolName: 'unknown', time: t, decided: true, outcome })
      }
      continue
    }

    if (type === 'command/run') {
      const cid = String(data.commandId ?? '')
      if (cid !== '') {
        openCommands.set(cid, {
          name: String(data.name ?? ''),
          ...(typeof data.args === 'string' ? { args: data.args } : {}),
          startedAt: t,
        })
      }
      continue
    }

    if (type === 'command/done') {
      const cid = String(data.commandId ?? '')
      const opened = openCommands.get(cid)
      openCommands.delete(cid)
      commands.push({
        commandId: cid,
        name: opened?.name ?? 'unknown',
        ...(opened?.args !== undefined ? { args: opened.args } : {}),
        kind: String(data.kind ?? 'unknown'),
        durationMs: opened?.startedAt != null && t !== null ? Math.max(0, t - opened.startedAt) : null,
      })
      continue
    }

    if (ev.ignorable === true && type.startsWith('plugin:cabinet/')) {
      pluginTraces.push({
        type,
        seq: ev.seq ?? null,
        time: t,
        data,
      })
      if (type === 'plugin:cabinet/dispatch') {
        if (typeof data.toSessionId === 'string' && data.toSessionId !== '') {
          linkedSessionIds.add(data.toSessionId)
        }
        if (typeof data.dispatchId === 'string' && data.dispatchId !== '') {
          linkedDispatchIds.add(data.dispatchId)
        }
        if (data.phase === 'circuit_break') {
          addSmell('dispatch-anomaly', 'error', `Auto-wakeup circuit breaker triggered on ${String(data.dispatchId ?? '')} (${String(data.reason ?? '')})`)
        } else if (data.phase === 'busy') {
          addSmell('dispatch-anomaly', 'warn', `cabinet_ask rejected busy_with_user for ${String(data.toSeatId ?? '')} (${String(data.reason ?? '')})`)
        } else if (data.phase === 'interrupted') {
          addSmell('dispatch-anomaly', 'warn', `Interrupted dispatch ${String(data.dispatchId ?? '')} survived restart`)
        }
      }
      if (type === 'plugin:cabinet/effort-override' && options.isPrimary === true) {
        if (data.reason === 'explicit_user_choice' || data.reason === 'model_off') {
          sawIntentionalHighEffort = true
        } else if (data.applied === false) {
          addSmell('l0-overwrite-or-effort-miss', 'warn', `Primary seat effort override did not apply (${String(data.reason ?? '')})`)
        }
      }
    }
  }

  // Post-loop V3 smell evaluations
  if (driftHeaderCount > 0) {
    addSmell('b8-header-drift', 'warn', `Frozen system header drifted (${requestHeaderCount} request/header events, ${driftHeaderCount} non-resume changes — Prompt Cache risk)`)
  }
  if (leakedMarkers.length > 0) {
    addSmell('context-leak', 'error', `Dev repository instructions/skills leaked into session context: ${leakedMarkers.join(', ')}`)
  }
  if (options.isPrimary === true && lastReasoningEffort === 'high' && !sawIntentionalHighEffort) {
    addSmell('l0-overwrite-or-effort-miss', 'warn', 'Primary seat ran at reasoningEffort=high without explicit user choice or effort-override skip trace')
  }
  for (const app of approvals.values()) {
    if (!app.decided) {
      addSmell('dispatch-anomaly', 'warn', `Unresolved approval "${app.id}" on tool "${app.toolName}"`)
    }
  }

  const totalInput = inTok + cacheRead + cacheWrite
  const cacheHitRate = totalInput > 0 ? Number(((cacheRead / totalInput) * 100).toFixed(1)) : 0
  const wallClockMs = firstEventAt !== null && lastEventAt !== null ? Math.max(0, lastEventAt - firstEventAt) : 0

  return {
    session: {
      id: String(header.id ?? header.sessionId ?? ''),
      cwd: String(header.cwd ?? ''),
      preset: String(header.agentPreset ?? header.preset ?? ''),
      createdAt: toEpochMs(header.createdAt),
      parentSession: header.parentSession ? String(header.parentSession) : '',
      delegationDepth: typeof header.delegationDepth === 'number' ? header.delegationDepth : 0,
      ...(options.seatId !== undefined ? { seatId: options.seatId } : {}),
      ...(options.seatDisplayName !== undefined ? { seatDisplayName: options.seatDisplayName } : {}),
      ...(options.isPrimary === true ? { isPrimary: true } : {}),
    },
    totalEvents: effective.length,
    turns,
    timeWindow: { firstEventAt, lastEventAt, wallClockMs },
    stats: {
      steps,
      llmMs,
      toolMs,
      toolCalls,
      toolErrors,
      inTok,
      outTok,
      cacheRead,
      cacheWrite,
      cacheHitRate,
      maxContext,
      requestHeaderCount,
      reasoningEffort: lastReasoningEffort,
    },
    commands,
    approvals: [...approvals.values()],
    pluginTraces,
    linkedSessionIds: [...linkedSessionIds],
    linkedDispatchIds: [...linkedDispatchIds],
    recentAssistant,
    smells,
  }
}

/**
 * Reconstruct the V3 multi-seat federated diagnostic report across primary + specialist roots + subagents.
 * @param {{
 *   rootSessionId: string,
 *   sessionsById: Map<string, readonly Record<string, any>[]>,
 *   manifest?: { seats?: readonly { id: string, displayName: string, preset: string, primary?: boolean, currentSessionId?: string }[] },
 *   dispatches?: readonly Record<string, any>[],
 *   hostLogs?: readonly { ts?: string, level?: string, name?: string, message?: string }[],
 *   ifcAudit?: readonly Record<string, any>[],
 * }} input
 */
export function summarizeCabinetFederation({
  rootSessionId,
  sessionsById,
  manifest,
  dispatches = [],
  hostLogs = [],
  ifcAudit = [],
}) {
  const seats = manifest?.seats ?? []
  const seatBySid = new Map()
  for (const s of seats) {
    if (typeof s.currentSessionId === 'string' && s.currentSessionId !== '') {
      seatBySid.set(s.currentSessionId, s)
    }
  }
  const primarySeat = seats.find(s => s.primary === true) ?? seats[0]

  // Build parent -> children map from available sessions in the same workspace bucket
  const childrenByParent = new Map()
  for (const [sid, recs] of sessionsById.entries()) {
    const hdr = recs.find(r => r?.type === 'session')
    const parent = String(hdr?.parentSession ?? hdr?.data?.parentSession ?? '')
    if (parent !== '') {
      const list = childrenByParent.get(parent) ?? []
      list.push(sid)
      childrenByParent.set(parent, list)
    }
  }

  // BFS discovery: root -> subagent descendants + linked specialist sessions via traces & dispatches
  const orderedIds = []
  const visited = new Set()
  const summariesById = new Map()
  const queue = [{ sid: rootSessionId, ownOnly: false }]

  while (queue.length > 0) {
    const item = queue.shift()
    if (!item || visited.has(item.sid) || !sessionsById.has(item.sid)) continue
    visited.add(item.sid)
    orderedIds.push(item.sid)

    const seat = seatBySid.get(item.sid)
    const summary = summarizeCabinetSession(sessionsById.get(item.sid) ?? [], {
      ownOnly: item.ownOnly,
      ...(seat !== undefined ? {
        seatId: seat.id,
        seatDisplayName: seat.displayName,
        isPrimary: primarySeat?.id === seat.id,
      } : {}),
    })
    summariesById.set(item.sid, summary)

    // 1. Subagent / fork descendants
    for (const childId of childrenByParent.get(item.sid) ?? []) {
      if (!visited.has(childId)) queue.push({ sid: childId, ownOnly: true })
    }
    // 2. Specialist root sessions linked by plugin:cabinet/dispatch traces
    for (const linkedSid of summary.linkedSessionIds) {
      if (!visited.has(linkedSid) && sessionsById.has(linkedSid)) {
        queue.push({ sid: linkedSid, ownOnly: false })
      }
    }
    // 3. Specialist root sessions linked by dispatches.json
    for (const d of dispatches) {
      if (d?.fromSessionId === item.sid && typeof d.toSessionId === 'string' && !visited.has(d.toSessionId) && sessionsById.has(d.toSessionId)) {
        queue.push({ sid: d.toSessionId, ownOnly: false })
      }
    }
  }

  // Aggregate metrics & global time window
  let firstEventAt = null
  let lastEventAt = null
  const totals = {
    sessions: orderedIds.length,
    turns: 0,
    steps: 0,
    llmMs: 0,
    toolMs: 0,
    wallClockMs: 0,
    toolCalls: 0,
    toolErrors: 0,
    inTok: 0,
    outTok: 0,
    cacheRead: 0,
    cacheWrite: 0,
    cacheHitRate: 0,
    maxContext: 0,
  }
  const allSmells = []
  const allCommands = []
  const allPluginTraces = []
  const sessions = []

  for (const sid of orderedIds) {
    const s = summariesById.get(sid)
    if (!s) continue
    sessions.push(s)
    totals.turns += s.turns
    totals.steps += s.stats.steps
    totals.llmMs += s.stats.llmMs
    totals.toolMs += s.stats.toolMs
    totals.toolCalls += s.stats.toolCalls
    totals.toolErrors += s.stats.toolErrors
    totals.inTok += s.stats.inTok
    totals.outTok += s.stats.outTok
    totals.cacheRead += s.stats.cacheRead
    totals.cacheWrite += s.stats.cacheWrite
    if (s.stats.maxContext > totals.maxContext) totals.maxContext = s.stats.maxContext
    if (s.timeWindow.firstEventAt !== null && (firstEventAt === null || s.timeWindow.firstEventAt < firstEventAt)) {
      firstEventAt = s.timeWindow.firstEventAt
    }
    if (s.timeWindow.lastEventAt !== null && (lastEventAt === null || s.timeWindow.lastEventAt > lastEventAt)) {
      lastEventAt = s.timeWindow.lastEventAt
    }
    const label = s.session.seatId ?? s.session.id
    for (const sm of s.smells) allSmells.push({ sessionId: sid, seatId: label, ...sm })
    for (const cmd of s.commands) allCommands.push({ sessionId: sid, seatId: label, ...cmd })
    for (const tr of s.pluginTraces) allPluginTraces.push({ sessionId: sid, seatId: label, ...tr })
  }

  const totalInput = totals.inTok + totals.cacheRead + totals.cacheWrite
  totals.cacheHitRate = totalInput > 0 ? Number(((totals.cacheRead / totalInput) * 100).toFixed(1)) : 0
  totals.wallClockMs = firstEventAt !== null && lastEventAt !== null ? Math.max(0, lastEventAt - firstEventAt) : 0

  // Correlate dispatches belonging to any session in this federation
  const relevantDispatches = dispatches.filter(
    d => visited.has(d?.fromSessionId) || visited.has(d?.toSessionId),
  )
  for (const d of relevantDispatches) {
    if (d?.status === 'interrupted') {
      allSmells.push({
        sessionId: String(d.fromSessionId ?? rootSessionId),
        seatId: String(d.toSeatId ?? 'unknown'),
        code: 'dispatch-anomaly',
        severity: 'warn',
        detail: `Dispatch ${String(d.dispatchId ?? '')} ("${String(d.title ?? '')}") is marked interrupted`,
      })
    }
  }

  // Time-window correlate host logs and IFC audit entries (±5s margin around session window)
  const winStart = firstEventAt !== null ? firstEventAt - 5_000 : null
  const winEnd = lastEventAt !== null ? lastEventAt + 5_000 : null
  const inWindow = (tsRaw) => {
    const ms = toEpochMs(tsRaw)
    if (ms === null || winStart === null || winEnd === null) return true
    return ms >= winStart && ms <= winEnd
  }

  const matchedHostLogs = hostLogs
    .filter(e => inWindow(e?.ts))
    .slice(-40)
    .map(e => ({
      ts: String(e?.ts ?? ''),
      level: String(e?.level ?? 'info'),
      name: String(e?.name ?? ''),
      message: redactDiagnosticText(e?.message ?? ''),
    }))

  const matchedIfcAudit = ifcAudit
    .filter(e => (visited.has(e?.sessionId) || inWindow(e?.timestamp)))
    .slice(-30)

  return {
    mode: 'cabinet-federation',
    rootSessionId,
    timeWindow: { firstEventAt, lastEventAt, wallClockMs: totals.wallClockMs },
    totals,
    sessions,
    dispatches: relevantDispatches,
    commands: allCommands,
    pluginTraces: allPluginTraces,
    ifcAudit: matchedIfcAudit,
    hostLogs: matchedHostLogs,
    smells: allSmells,
  }
}

/** Format a single-session or federated diagnostic object into readable CLI text. */
export function formatDiagnosisText(report) {
  const isFed = report.mode === 'cabinet-federation'
  const lines = []
  if (isFed) {
    const t = report.totals
    lines.push(`=== Cabinet Federated Diagnosis (root=${report.rootSessionId}) ===`)
    lines.push(
      `TOTAL: sessions=${t.sessions} turns=${t.turns} steps=${t.steps} tools=${t.toolCalls} (err=${t.toolErrors}) `
      + `llmMs=${t.llmMs} toolMs=${t.toolMs} wallMs=${t.wallClockMs} `
      + `inTok=${t.inTok} outTok=${t.outTok} cacheRead=${t.cacheRead} cacheHit=${t.cacheHitRate}% maxCtx=${t.maxContext}`,
    )
    lines.push('--- Per-Seat / Session Breakdown ---')
    for (const s of report.sessions) {
      const label = s.session.seatId ? `${s.session.seatId} (${s.session.seatDisplayName ?? ''})` : s.session.id
      const st = s.stats
      lines.push(
        `- ${label} [${s.session.preset || 'unknown'}] sid=${s.session.id}: `
        + `turns=${s.turns} steps=${st.steps} tools=${st.toolCalls}/${st.toolErrors}err `
        + `in=${st.inTok} out=${st.outTok} cacheHit=${st.cacheHitRate}% hdrs=${st.requestHeaderCount}`
        + (st.reasoningEffort ? ` effort=${st.reasoningEffort}` : ''),
      )
    }
    if (report.dispatches.length > 0) {
      lines.push(`--- Dispatches (${report.dispatches.length}) ---`)
      for (const d of report.dispatches) {
        lines.push(`- [${d.status}] ${d.dispatchId} ${d.fromSeatId}->${d.toSeatId} "${d.title}"${d.reason ? ` (${d.reason})` : ''}`)
      }
    }
  } else {
    const s = report
    const st = s.stats
    lines.push(`=== Cabinet Session Diagnosis (${s.session.id}) ===`)
    lines.push(
      `preset=${s.session.preset || 'unknown'} turns=${s.turns} steps=${st.steps} tools=${st.toolCalls} (err=${st.toolErrors}) `
      + `llmMs=${st.llmMs} toolMs=${st.toolMs} wallMs=${s.timeWindow.wallClockMs} `
      + `inTok=${st.inTok} outTok=${st.outTok} cacheRead=${st.cacheRead} cacheHit=${st.cacheHitRate}% maxCtx=${st.maxContext} hdrs=${st.requestHeaderCount}`,
    )
  }

  const traces = report.pluginTraces ?? []
  if (traces.length > 0) {
    lines.push(`--- Native Plugin Traces (${traces.length}) ---`)
    for (const tr of traces.slice(-25)) {
      lines.push(`- ${tr.type}${tr.seatId ? ` [${tr.seatId}]` : ''}: ${redactDiagnosticText(JSON.stringify(tr.data)).slice(0, 180)}`)
    }
  }
  const cmds = report.commands ?? []
  if (cmds.length > 0) {
    lines.push(`--- Native Commands (${cmds.length}) ---`)
    for (const c of cmds) {
      lines.push(`- /${c.name}${c.args ? ` ${c.args}` : ''} -> ${c.kind}${c.durationMs !== null ? ` (${c.durationMs}ms)` : ''}`)
    }
  }
  const smells = report.smells ?? []
  lines.push(`--- Diagnostic Smells (${smells.length}) ---`)
  if (smells.length === 0) {
    lines.push('- none (clean)')
  } else {
    for (const sm of smells) {
      lines.push(`- [${sm.severity}] ${sm.code}${sm.seatId ? ` (${sm.seatId})` : ''}: ${sm.detail}`)
    }
  }
  const logs = report.hostLogs ?? []
  if (logs.length > 0) {
    lines.push(`--- Correlated Host Logs (${logs.length}) ---`)
    for (const l of logs.slice(-15)) {
      lines.push(`- ${l.ts} [${l.level}] ${l.name}: ${l.message}`)
    }
  }
  return lines.join('\n')
}
