/**
 * Native DSH slash command `/cabinet-diagnostics` (`installDiagnosticsCommand`):
 * - Registered via optional `ctx.inject(['commands'], ...)` so Headless compositions without
 *   `@deepseek-ai/dsh-commands` remain 100% ready (zero pending services).
 * - Zero LLM token cost; reads live host/roster state + persistent Cordis exporter ring buffer
 *   (falling back to `<DSH_HOME>/logs/cabinet-host.log` on cold start).
 * - Command invocation & outcome are automatically audited by DSH native `command/run` + `command/done`.
 *
 * @module dsh-smart-assistant/host/diagnostics-command
 */
import { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-commands'
import { isRecord } from '../core/safety/index.ts'
import { formatCabinetInspection, inspectCabinetWorkspace, loadRoutines, resolvePrimarySeat } from '../core/roster/index.ts'
import { loadConflicts, loadMemoryProposals } from '../core/brain/index.ts'
import type { DispatchRecord } from '../core/types.ts'
import { getOptionalCtxService, readRecentHostLogFile, redactLogText, type CabinetHostLogEntry } from './observability.ts'
import type { CabinetHostService } from './service.ts'

interface RosterDiagnosticsView {
  getDispatches(): readonly DispatchRecord[]
  getActiveDispatches(): readonly DispatchRecord[]
  getInboxArrivals(): readonly { readonly fileName: string; readonly status: string }[]
  isInboxWatching(): boolean
  getReconcileError(): string | undefined
}

function isRosterDiagnosticsView(value: unknown): value is RosterDiagnosticsView {
  return isRecord(value)
    && typeof value.getDispatches === 'function'
    && typeof value.getActiveDispatches === 'function'
    && typeof value.getInboxArrivals === 'function'
    && typeof value.isInboxWatching === 'function'
    && typeof value.getReconcileError === 'function'
}

function getRoster(ctx: Context): RosterDiagnosticsView | undefined {
  try {
    const raw = getOptionalCtxService(ctx, 'cabinetRoster')
    return isRosterDiagnosticsView(raw) ? raw : undefined
  } catch {
    // Roster is Web-only and intentionally absent in Headless profiles
  }
  return undefined
}

function recentHostLogs(host: CabinetHostService, limit: number): readonly CabinetHostLogEntry[] {
  const mem = host.observability.recent(limit)
  return mem.length > 0 ? mem : readRecentHostLogFile(host.dshHome, limit)
}

function formatLogLine(e: CabinetHostLogEntry): string {
  return `- ${e.ts} [${e.level}] ${e.name}: ${e.message}`
}

const SENSITIVE_DIAG_PARAM_RE =
  /((?:[?&;]|^|[\s(])(?:api[_-]?key|access[_-]?token|token|key|secret|password)\s*=\s*)[^\s&"'<>]+/gi
const URL_USERINFO_RE = /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi

/** BUG-838: redact every credential-bearing URL spelling before it reaches the session transcript. */
function redactDiagnosticValue(value: string): string {
  return redactLogText(value)
    .replace(URL_USERINFO_RE, '$1<redacted>@')
    .replace(SENSITIVE_DIAG_PARAM_RE, '$1<redacted>')
}

interface LaunchEnvEntryLike {
  readonly value?: unknown
  readonly source?: unknown
  readonly path?: unknown
}

function readLaunchEnvProvenance(ctx: Context): string | undefined {
  // Cordis 4.2 removed `ctx.root`; the root context is exposed through the `Context.root` symbol.
  const root = ctx[Context.root]
  const svc = (root as { get?: (key: string) => unknown } | undefined)?.get?.('launchEnvironment') as {
    readonly get?: (name: string) => LaunchEnvEntryLike | undefined
  } | undefined
  const getEntry = svc?.get
  if (typeof getEntry !== 'function') return undefined

  const describe = (name: string, includeValue: boolean): string | undefined => {
    const entry = getEntry.call(svc, name)
    if (entry === undefined || typeof entry !== 'object') return undefined
    const src = typeof entry.source === 'string' && entry.source !== '' ? entry.source : 'unknown'
    const srcPath = typeof entry.path === 'string' && entry.path !== '' ? entry.path : undefined
    if (includeValue && typeof entry.value === 'string' && entry.value !== '') {
      const safeVal = redactDiagnosticValue(entry.value)
      return `${name}=${src}(${safeVal})`
    }
    return srcPath !== undefined ? `${name}=${src}(${srcPath})` : `${name}=${src}`
  }

  const parts = [
    describe('DSH_HOME', false),
    describe('DEEPSEEK_BASE_URL', true),
  ].filter((x): x is string => x !== undefined)

  return parts.length > 0 ? parts.join(', ') : undefined
}

export function formatCabinetDiagnostics(
  ctx: Context,
  host: CabinetHostService,
  currentSessionId: string | undefined,
  rawInput: string,
): { readonly kind: 'success'; readonly text: string } | { readonly kind: 'error'; readonly text: string } {
  const parts = rawInput.trim().split(/\s+/u).filter(Boolean)
  const sub = (parts[0] ?? 'status').toLowerCase()
  const manifest = host.getManifest()
  const primary = resolvePrimarySeat(manifest)
  const roster = getRoster(ctx)

  if (sub === 'logs') {
    const parsed = parts[1] !== undefined ? Number.parseInt(parts[1], 10) : 20
    const limit = Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : 20
    const entries = recentHostLogs(host, limit)
    const lines = [
      `Cabinet Host Logs (${entries.length} shown; ringTotal=${host.observability.count()}; file=${host.observability.logPath})`,
      ...(entries.length === 0 ? ['- (no cabinet:* log entries recorded yet)'] : entries.map(formatLogLine)),
    ]
    return { kind: 'success', text: lines.join('\n') }
  }

  if (sub === 'dispatches') {
    if (roster === undefined) {
      return { kind: 'success', text: 'Cabinet Dispatches: roster service inactive (headless mode).' }
    }
    const all = roster.getDispatches()
    const active = roster.getActiveDispatches()
    const lines = [
      `Cabinet Dispatches (active=${active.length}, total=${all.length})`,
      ...(all.length === 0
        ? ['- (none)']
        : all.slice(-20).map(d =>
          `- [${d.status}] ${d.dispatchId} ${d.fromSeatId}->${d.toSeatId} (${d.title})`
          + (d.reason !== undefined ? ` reason=${d.reason}` : '')
          + (d.finishedAt !== undefined ? ` finished=${d.finishedAt}` : ''),
        )),
    ]
    return { kind: 'success', text: lines.join('\n') }
  }

  if (sub === 'taint') {
    const sids = new Set<string>()
    const matterBySid = new Map(host.getMatters().map(m => [m.sessionId, m]))
    const subagentSeatMap = new Map<string, string>()
    if (currentSessionId !== undefined && currentSessionId !== '') sids.add(currentSessionId)
    for (const seat of manifest.seats) {
      if (seat.currentSessionId !== undefined) sids.add(seat.currentSessionId)
    }
    for (const m of host.getMatters()) {
      sids.add(m.sessionId)
      if (m.specialistChildren !== undefined) {
        for (const [seatId, childSid] of Object.entries(m.specialistChildren)) {
          sids.add(childSid)
          subagentSeatMap.set(childSid, `${seatId} (matter=${m.matterId})`)
        }
      }
    }
    const lines = ['Cabinet Lite-IFC Taint State']
    if (sids.size === 0) {
      lines.push('- (no active bound sessions)')
    } else {
      for (const sid of sids) {
        const eff = host.effectiveSessionTaint(sid)
        const seat = manifest.seats.find(s => s.currentSessionId === sid)
        const matter = matterBySid.get(sid)
        const subInfo = subagentSeatMap.get(sid) ?? (host.getSubagentSeatBinding(sid)?.seatId)
        const label = seat !== undefined
          ? `${seat.id} (${seat.preset})`
          : matter !== undefined
            ? `matter:${matter.title} [${matter.status}]`
            : subInfo !== undefined
              ? `subagent:${subInfo}`
              : (sid === currentSessionId ? 'current-unbound' : 'session')
        const mark = sid === currentSessionId ? ' [current]' : ''
        lines.push(
          `- ${label}${mark} sid=${sid}: confidentialRead=${String(eff.confidentialRead)}, untrustedInput=${String(eff.untrustedInput)}`
          + (eff.confidentialSources.length > 0 ? ` conf=[${eff.confidentialSources.slice(-3).join(', ')}]` : '')
          + (eff.untrustedSources.length > 0 ? ` untrusted=[${eff.untrustedSources.slice(-3).join(', ')}]` : ''),
        )
      }
    }
    return { kind: 'success', text: lines.join('\n') }
  }

  if (sub === 'inspect') {
    const report = inspectCabinetWorkspace({
      dataDir: host.dataDir,
      boundaries: { dataDir: host.dataDir, dshHome: host.dshHome, userHome: host.userHome },
    })
    return { kind: report.ok ? 'success' : 'error', text: formatCabinetInspection(report) }
  }

  if (sub !== 'status') {
    return {
      kind: 'error',
      text: `Unknown subcommand "${sub}". Usage: /cabinet-diagnostics [status | inspect | dispatches | taint | logs [n]]`,
    }
  }

  const conflictsRes = loadConflicts(host.dataDir)
  const pendingConflictsText = conflictsRes.kind === 'ok'
    ? String(conflictsRes.value.filter(c => c.status === 'pending').length)
    : `CORRUPT (${conflictsRes.kind === 'corrupt' ? conflictsRes.reason : conflictsRes.kind})`
  const proposalsRes = loadMemoryProposals(host.dataDir)
  const pendingProposalsText = proposalsRes.kind === 'ok'
    ? String(proposalsRes.value.filter(p => p.status === 'pending').length)
    : `CORRUPT (${proposalsRes.kind === 'corrupt' ? proposalsRes.reason : proposalsRes.kind})`
  const routinesRes = loadRoutines(host.dataDir)
  const routinesText = routinesRes.kind === 'ok'
    ? String(routinesRes.value.length)
    : `CORRUPT (${routinesRes.kind === 'corrupt' ? routinesRes.reason : routinesRes.kind})`
  const recent = recentHostLogs(host, 8)
  const activeDispatches = roster?.getActiveDispatches() ?? []
  const inboxArrivals = roster?.getInboxArrivals() ?? []
  const currentTaint = currentSessionId !== undefined
    ? host.effectiveSessionTaint(currentSessionId)
    : undefined

  const launchEnvLine = readLaunchEnvProvenance(ctx)
  const packSources = host.listPackSources()
  const verifiers = host.listDeliverableVerifiers()
  const companionPolicyCounts = new Map<string, number>()
  for (const entry of host.listToolPolicies().entries) {
    if (entry.sourceKind === 'companion') {
      companionPolicyCounts.set(entry.sourceId, (companionPolicyCounts.get(entry.sourceId) ?? 0) + 1)
    }
  }
  const companionPoliciesSummary = companionPolicyCounts.size === 0
    ? '(none)'
    : [...companionPolicyCounts.entries()].map(([id, n]) => `${id}(${String(n)})`).join(', ')

  const lines = [
    `Cabinet Diagnostics (rev=${manifest.revision}, roster=${roster !== undefined ? 'active' : 'inactive/headless'})`,
    `dataDir: ${host.dataDir}`,
    `deskDir: ${host.deskDir}`,
    ...(launchEnvLine !== undefined ? [`launchEnv: ${launchEnvLine}`] : []),
    `primarySeat: ${primary !== undefined ? `${primary.id} (${primary.displayName}) sid=${primary.currentSessionId ?? 'unbound'}` : 'none'}`,
    `memory: rev=${host.getMemoryRevision()}, pendingProposals=${pendingProposalsText}, pendingConflicts=${pendingConflictsText}`,
    `routines: ${routinesText}`,
    `packSources (${packSources.length}): ${packSources.length === 0 ? '(none)' : packSources.map(s => s.id).join(', ')}`,
    `deliverableVerifiers (${verifiers.length}): ${verifiers.length === 0 ? '(none)' : verifiers.map(v => `${v.id}@${String(v.priority ?? 100)}`).join(', ')}`,
    `companionToolPolicies (${companionPolicyCounts.size}): ${companionPoliciesSummary}`,
    ...(currentTaint !== undefined
      ? [`currentSession(${currentSessionId}): confidentialRead=${String(currentTaint.confidentialRead)}, untrustedInput=${String(currentTaint.untrustedInput)}`]
      : []),
    ...(roster !== undefined
      ? [
        `dispatches: active=${activeDispatches.length}, total=${roster.getDispatches().length}`,
        `inboxWatcher: watching=${String(roster.isInboxWatching())}, newArrivals=${inboxArrivals.length}`,
        ...(roster.getReconcileError() !== undefined ? [`reconcileError: ${roster.getReconcileError()}`] : []),
      ]
      : []),
    'seats:',
    ...manifest.seats.map(s =>
      `- ${s.id} [${s.preset}/${s.clearance}]${s.primary === true ? ' *primary*' : ''}${s.disabled === true ? ' (disabled)' : ''}: sid=${s.currentSessionId ?? 'lazy'}`,
    ),
    `recentHostLogs (${recent.length}, ringTotal=${host.observability.count()}):`,
    ...(recent.length === 0 ? ['- (none)'] : recent.map(formatLogLine)),
  ]
  return { kind: 'success', text: lines.join('\n') }
}

/** Register `/cabinet-diagnostics` whenever DSH `commands` service is present in the composition. */
export function installDiagnosticsCommand(ctx: Context, host: CabinetHostService): void {
  ctx.inject(['commands'], (cmdCtx) => {
    cmdCtx.effect(() => cmdCtx.commands.register({
      name: 'cabinet-diagnostics',
      description: 'Inspect Cabinet host health, seat bindings, async dispatches, IFC taint, and recent host logs.',
      input: { hint: '[status | inspect | dispatches | taint | logs [n]]' },
      handler: ({ agent, rawInput }) => formatCabinetDiagnostics(
        cmdCtx,
        host,
        String(agent.id),
        rawInput,
      ),
    }), 'cabinet-host.diagnosticsCommand')
  })
}
