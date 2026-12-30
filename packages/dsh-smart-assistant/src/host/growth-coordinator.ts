/**
 * Standalone single-responsibility coordinator for V6 Conversational Capability Growth (`cabinet-host`):
 *
 * - Mounted in universal `cabinet-host` (`src/index.ts`), so BOTH Web and Headless (`dev-task` /
 *   `checks/eval/`) share identical tools, proposal validation, and telemetry without coupling to
 *   `cabinet-roster` or adding mutable state to `roster-bridge.ts`.
 * - Registers two managed tools on ALL non-`ephemeral` root sessions (covering Primary + 1v1 direct
 *   advisor seats, P1-4):
 *     1. `propose_skill`: ALWAYS queues a `pending` skill/patch proposal (never silently writes
 *        instruction-tier `SKILL.md`), enforcing `SKILL_NAME_RE`, `description <= 500` chars (P0-1),
 *        `metadata.title`, `<= 120` line budget, and Lite-IFC anti-injection/URL guards.
 *     2. `ingest_knowledge`: safely resolves session `FileBlock` attachments, fenced `inbox/` files,
 *        or `deliverables/` files, checks `inspectKnowledgeDocumentReadability` (honestly refuses
 *        unextractable scanned PDFs), detects superseded versions for `.archive/`, and enforces
 *        Lite-IFC clearance & untrusted-origin tagging.
 * - Observes deterministic `tools/result` for `skill` and `kb_search` to maintain authoritative
 *   hit telemetry in `<cabinetHome>/shared/growth-telemetry.json` (P0-4, zero `appendPluginRecord`).
 * - Resolves P0-3 `deliverables.file.actions` `actionUrl` coordinates (`sessionId`, `seq`, `index`)
 *   strictly server-side through `resolveAndReadFencedDeliverableTarget`.
 * - Cleans up every per-agent tool registration on `dispose()` (HMR-safe).
 *
 * @module dsh-smart-assistant/host/growth-coordinator
 */
import { basename, dirname, join, relative } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { SessionId } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { extractFrontmatterBlock } from '../shared/markdown-scan.ts'
import type { CabinetRouteErrorCode } from '../shared/cabinet-routes-contract.ts'
import { SafeBoundaryFs, asRelativePath, readValueOrAbsent, describeFailure, openExistingBoundaryOrAbsent, openRealDirectoryBoundary } from '../core/safety/index.ts'
import { parseSkillFrontmatterMeta, resolvePrimarySeat, resolveSkillMetadataFile } from '../core/roster/index.ts'
import { classifyIngestSourceKind, deriveIngestTrust, inspectKnowledgeDocumentReadability, resolveKnowledgeIngestTarget } from '../core/knowledge/index.ts'
import { applyFailureModePatch, applyRuleProposalOnDisk, applySkillProposalOnDisk, createGrowthProposalId, exportDesensitizedSkillsBundle, extractKnowledgeGapCandidates, findSupersededKnowledgeFile, lintSkillProposal, loadGrowthProposals, loadGrowthTelemetry, pruneLearnedSkillOnDisk, recordGrowthHit, recordGrowthHits, recordGrowthNegativeFeedback, recordKnowledgeGap, resolveContainedSkillFilePath, resolveSkillProposalRelPath, revertRuleProposalOnDisk, revertSkillProposalOnDisk, runSleepSynthesis, saveGrowthProposals, allowedGrowthActions, selectActiveGrowthProposals, slugifySkillName, stripInvisibleControls, toggleGoldenDeliverable } from '../core/growth/index.ts'
import { findConflictingLine, loadMemoryProposals, revertMemoryBullet } from '../core/brain/index.ts'
import { addDreamSuppression, loadDreamSuppressions, sha256TextHex } from '../core/dream/index.ts'
import type { ReadResult } from '../core/safety/index.ts'
import type { KnowledgeGapCandidate, SleepCorrectionSample } from '../core/growth/index.ts'
import type { RuleGrowthProposalRecord } from '../core/growth/index.ts'
import type { CabinetPresetId, GrowthProposalOrigin, GrowthProposalRecord, GrowthTelemetryStore, KnowledgeClassification, KnowledgeGrowthProposalRecord, KnowledgeTrust, MatterRecord, SeatSpec, SkillGrowthProposalRecord } from '../core/types.ts'
import {
  ingestFileIntoKnowledgeDir,
  isDeliverableProvenanceLedgerUnreadable,
  readHostDeliverableProvenance,
  resolveAndReadFencedDeliverableTarget,
  rollbackIngestedKnowledgeFile,
} from './host-fs-gateway.ts'
import { cabinetLogger, getOptionalCtxService } from './observability.ts'
import { openBrainBoundary, readBrainFile } from './routes/shared.ts'
import type { MemoryWriteFacade } from './memory-write-facade.ts'
import type { CabinetHostService } from './service.ts'

const COMMON_GROWTH_OUTPUT_PROPS = {
  ok: { type: 'boolean' as const, required: true as const },
  status: { type: 'string' as const },
  proposalId: { type: 'string' as const },
  targetScope: { type: 'string' as const },
  error: { type: 'string' as const },
} as const

function renderGrowthToolOutput(_args: unknown, value: unknown): [{ type: 'text'; text: string }] {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

function asEventRecord(ev: unknown): { readonly type?: string; readonly seq?: number; readonly data?: Record<string, unknown> } {
  return (ev !== null && typeof ev === 'object') ? (ev) : {}
}

/** True only when `absPath` names an existing regular, non-symlink file inside its parent directory. */
function regularFileExists(absPath: string): boolean {
  const opened = SafeBoundaryFs.open({ root: dirname(absPath), label: 'knowledge source directory' })
  if (opened.kind !== 'ok') return false
  const rel = asRelativePath(basename(absPath))
  if (rel.kind !== 'ok') return false
  return opened.value.resolveRegularFile(rel.value).kind === 'ok'
}

export interface ListedCabinetSkill {
  readonly slug: string
  readonly title: string
  readonly description: string
  readonly scope: 'bundled' | 'shared' | 'seat'
  readonly ownerSeatId?: string
  readonly tiers?: readonly CabinetPresetId[]
  readonly requiresTools?: readonly string[]
  readonly modelInvocable?: boolean
  readonly userInvocable?: boolean
  readonly seats?: readonly string[]
  readonly body: string
  readonly hits: number
  readonly negativeCount: number
  readonly updatedAtMs?: number
  readonly relPath?: string
  readonly contentSha256?: string
}

export interface DeliverableActionCoord {
  readonly surface: 'present' | 'changes'
  readonly sessionId: string
  readonly seq: number
  readonly index: number
}

function parseDeliverableActionUrl(actionUrl: string): DeliverableActionCoord | undefined {
  try {
    const u = new URL(actionUrl, 'http://cabinet.local/')
    const surface: 'present' | 'changes' | undefined = u.pathname.endsWith('present.open')
      ? 'present'
      : (u.pathname.endsWith('changes.open') ? 'changes' : undefined)
    if (surface === undefined) return undefined
    const sessionId = u.searchParams.get('sessionId')?.trim() ?? ''
    const seq = Number.parseInt(u.searchParams.get('seq') ?? '', 10)
    const index = Number.parseInt(u.searchParams.get('index') ?? '0', 10)
    if (sessionId === '' || !Number.isFinite(seq) || seq < 0 || !Number.isFinite(index) || index < 0) return undefined
    return { surface, sessionId, seq, index }
  } catch {
    return undefined
  }
}

function stripFrontmatterBody(raw: string): string {
  return (extractFrontmatterBlock(raw)?.body ?? raw).trim()
}

/** Coordinator managing capability growth tools (`propose_skill`, `ingest_knowledge`), sleep cycles, and skill telemetry. */
export class CabinetGrowthCoordinator {
  private readonly ctx: Context
  private readonly host: CabinetHostService
  private readonly toolDisposers = new Map<string, () => void>()
  private readonly hookDisposers: Array<() => void> = []
  private disposed = false

  constructor(ctx: Context, host: CabinetHostService) {
    this.ctx = ctx
    this.host = host
    cabinetLogger(ctx, 'growth').info('CabinetGrowthCoordinator installed')
    this.install()
  }

  private install(): void {
    const bindRootAgent = (agent: Agent): void => {
      if (this.disposed) return
      const sid = String(agent.id)
      if (this.toolDisposers.has(sid)) return
      if (agent.session.header.origin === 'subagent') return
      if (this.host.classifySessionRole(agent) === 'ephemeral') return
      if (typeof agent.ctx.tools.register !== 'function') return

      const d1 = agent.ctx.tools.register(this.buildProposeSkillTool(agent))
      const d2 = agent.ctx.tools.register(this.buildIngestKnowledgeTool(agent))
      this.toolDisposers.set(sid, () => {
        d1()
        d2()
      })
    }

    for (const agent of this.ctx.agents.list()) bindRootAgent(agent)
    this.hookDisposers.push(this.ctx.on('agent/created', ({ agent }) => { bindRootAgent(agent) }))
    this.hookDisposers.push(this.ctx.on('agent/disposed', ({ agent }) => {
      const sid = String(agent.id)
      this.toolDisposers.get(sid)?.()
      this.toolDisposers.delete(sid)
    }))

    // Deterministic telemetry from standard DSH `tools/result` events (P0-4: zero `appendPluginRecord`).
    this.hookDisposers.push(this.ctx.on('tools/result', (exec, result) => {
      if (this.disposed || exec.agent === undefined || result.isError) return
      const args = (exec.arguments !== null && typeof exec.arguments === 'object' && !Array.isArray(exec.arguments))
        ? (exec.arguments as Record<string, unknown>)
        : {}
      if (exec.name === 'skill') {
        const skillName = typeof args.name === 'string' ? args.name.trim() : ''
        if (skillName !== '') {
          void this.host.writeQueue.run('brain:all', () => {
            const res = recordGrowthHit(this.host.dataDir, 'skills', skillName)
            if (res.kind !== 'ok') {
              cabinetLogger(this.ctx, 'growth').warn(`telemetry skill hit skipped: growth-telemetry.json is ${res.kind}`)
            }
          }).catch((err: unknown) => {
            cabinetLogger(this.ctx, 'growth').warn(`telemetry skill hit failed: ${err instanceof Error ? err.message : String(err)}`)
          })
        }
      } else if (exec.name === 'kb_search') {
        const text = result.content.map(b => (b.type === 'text' ? b.text : '')).join('\n')
        const matches = [...text.matchAll(/^- \[([^\]]+)\]\s+([^:\n]+):L\d+/gmu)]
        if (matches.length > 0) {
          const hitKeys = matches.slice(0, 6).map(m => `${m[1]}:${m[2]}`)
          void this.host.writeQueue.run('brain:all', () => {
            const res = recordGrowthHits(this.host.dataDir, 'knowledge', hitKeys)
            if (res.kind !== 'ok') {
              cabinetLogger(this.ctx, 'growth').warn(`telemetry kb hit skipped: growth-telemetry.json is ${res.kind}`)
            }
          }).catch((err: unknown) => {
            cabinetLogger(this.ctx, 'growth').warn(`telemetry kb hit failed: ${err instanceof Error ? err.message : String(err)}`)
          })
        } else if (typeof args.query === 'string' && args.query.trim().length >= 3) {
          const seatId = this.host.resolveEffectiveSeat(exec.agent).id
          const query = args.query.trim()
          void this.host.writeQueue.run('brain:all', () => {
            const res = recordKnowledgeGap(this.host.dataDir, query, seatId)
            if (res.kind !== 'ok') {
              cabinetLogger(this.ctx, 'growth').warn(`telemetry knowledge gap skipped: growth-telemetry.json is ${res.kind}`)
            }
          }).catch((err: unknown) => {
            cabinetLogger(this.ctx, 'growth').warn(`telemetry knowledge gap failed: ${err instanceof Error ? err.message : String(err)}`)
          })
        }
      }
    }))

    // Event-driven sleep synthesis on `compaction/summary` (NEVER `ctx.schedule` polling, always public session events).
    // Upstream DSH `session/event` emits `(session: Session, event: SessionEvent)`.
    this.hookDisposers.push(this.ctx.on('session/event', (session, ev) => {
      if (this.disposed) return
      const rec = asEventRecord(ev)
      if (rec.type !== 'compaction/summary') return
      const sid = String(session.id)
      const live = sid !== '' ? this.ctx.agents.list().find(a => String(a.id) === sid) : undefined
      void (async () => {
        const samples = live !== undefined ? await this.extractSessionCorrections(live) : []
        await this.runSleepCycle(samples)
      })().catch((err: unknown) => {
        cabinetLogger(this.ctx, 'growth').warn(`sleep cycle on compaction failed: ${err instanceof Error ? err.message : String(err)}`)
      })
    }))
  }

  private async extractSessionCorrections(agent: Agent): Promise<readonly SleepCorrectionSample[]> {
    const sid = String(agent.id)
    const own = await agent.session.readEvents(agent.session.inheritedEventCount)
    const out: SleepCorrectionSample[] = []
    const seat = this.host.resolveEffectiveSeat(agent)
    const taint = this.host.effectiveSessionTaint(sid)
    const confidentialContext = taint.confidentialRead || seat.preset === 'cabinet-sealed' || seat.clearance === 'confidential'
    for (const rawEv of own) {
      const ev = asEventRecord(rawEv)
      if (ev.type !== 'user/message') continue
      const sourceKind = (ev.data as { readonly source?: { readonly kind?: unknown } } | undefined)?.source?.kind
      // Fail closed: only a direct human utterance may seed sleep synthesis; a missing source
      // kind is not implicitly the principal (BUG-699 parity).
      if (sourceKind !== 'user') continue
      const content = (ev.data as { readonly content?: unknown } | undefined)?.content
      const text = typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map(b => (
            b !== null && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string'
              ? (b as { text: string }).text
              : ''
          )).join(' ')
          : ''
      const trimmed = text.trim()
      if (trimmed.length >= 12 && trimmed.length <= 240) {
        out.push({
          sessionId: sid,
          text: trimmed,
          scope: seat.id,
          untrustedContext: taint.untrustedInput || seat.preset === 'cabinet-external',
          ...(confidentialContext ? { confidentialContext: true } : {}),
        })
      }
    }
    return out.slice(-12)
  }

  /**
   * Event-driven sleep trigger invoked when a Matter closes/archives (`delivered -> archived`).
   * @param matter - Archived `MatterRecord` whose session is sampled for user corrections.
   * @returns Newly queued growth proposals produced by the sleep synthesis cycle.
   */
  async onMatterClosed(matter: MatterRecord): Promise<readonly GrowthProposalRecord[]> {
    if (this.disposed) return []
    const live = this.ctx.agents.list().find(a => String(a.id) === matter.sessionId)
    const samples = live !== undefined ? await this.extractSessionCorrections(live) : []
    return this.runSleepCycle(samples)
  }

  private loadExistingGrowthProposalsForSleep():
    | { readonly status: 'ok'; readonly proposals: readonly GrowthProposalRecord[] }
    | { readonly status: 'abort' } {
    const existingGrowthRes = loadGrowthProposals(this.host.dataDir)
    if (existingGrowthRes.kind !== 'ok') {
      if (existingGrowthRes.kind !== 'absent') {
        cabinetLogger(this.ctx, 'growth').warn(`sleep cycle aborted: growth-proposals.json is ${existingGrowthRes.kind}`)
      }
      return { status: 'abort' }
    }
    return { status: 'ok', proposals: existingGrowthRes.value }
  }

  private readSeatMemoryForSleep(
    boundary: ReturnType<typeof SafeBoundaryFs.open>,
    seatId: string,
  ): string {
    // fail-open-ok: read-only sleep synthesis skips unreadable seat memory | owner: cabinet-host | approver: arch | expires: 2027-06-30
    if (boundary.kind !== 'ok') return ''
    const rel = asRelativePath(`advisors/${seatId}/MEMORY.md`)
    // fail-open-ok: read-only sleep synthesis skips invalid seat path | owner: cabinet-host | approver: arch | expires: 2027-06-30
    if (rel.kind !== 'ok') return ''
    const read = boundary.value.readText(rel.value)
    if (read.kind === 'ok') return read.value
    if (read.kind !== 'absent') {
      cabinetLogger(this.ctx, 'growth').warn(`sleep cycle skipped unreadable MEMORY.md for seat=${seatId}: ${read.kind}`)
    }
    // fail-open-ok: read-only sleep skips absent/unreadable mem | owner: cabinet-host | approver: arch | expires: 2027-06-30
    return ''
  }

  /**
   * Run deterministic, zero-noise sleep synthesis and queue only novel durable proposals.
   * @param extraCorrections - Optional explicit correction samples extracted from recent sessions.
   * @param opts - Optional timestamp and staleness window overrides.
   * @returns Newly queued `GrowthProposalRecord` items.
   */
  async runSleepCycle(
    extraCorrections?: readonly SleepCorrectionSample[],
    opts?: { readonly nowIso?: string; readonly staleDays?: number },
  ): Promise<readonly GrowthProposalRecord[]> {
    if (this.disposed) return []
    return this.host.writeQueue.run('brain:all', () => {
      const existing = this.loadExistingGrowthProposalsForSleep()
      if (existing.status === 'abort') return []
      const existingProposals = existing.proposals
      const mpRes = loadMemoryProposals(this.host.dataDir)
      const boundary = SafeBoundaryFs.open({ root: this.host.dataDir, label: 'cabinet data directory' })
      const seatMemories = this.host.getManifest().seats
        .filter(s => s.disabled !== true && s.preset !== 'cabinet-sealed' && s.clearance !== 'confidential')
        .map(s => ({
          seatId: s.id,
          displayName: s.displayName,
          memoryMarkdown: this.readSeatMemoryForSleep(boundary, s.id),
          preset: s.preset,
          clearance: s.clearance,
        }))
      const generated = runSleepSynthesis({
        ...(opts?.nowIso !== undefined ? { nowIso: opts.nowIso } : {}),
        ...(opts?.staleDays !== undefined ? { staleDays: opts.staleDays } : {}),
        existingSkills: this.sleepInputSkills(),
        existingProposals,
        memoryProposals: readValueOrAbsent(mpRes, []),
        ...(extraCorrections !== undefined ? { extraCorrections } : {}),
        seatMemories,
        telemetry: loadGrowthTelemetry(this.host.dataDir),
      })
      if (generated.length === 0) return []
      saveGrowthProposals(this.host.dataDir, [...existingProposals, ...generated])
      return generated
    })
  }

  /**
   * Skills that may feed the shared sleep synthesizer: bundled/shared skills plus private skills of
   * non-sealed seats. Mirrors the DREAM skills filter (BUG-681) so the full management-panel listing
   * (`listCabinetSkills`) never sweeps a cabinet-sealed seat's SKILL.md body into shared growth
   * proposals (BUG-808).
   */
  private sleepInputSkills(): readonly ListedCabinetSkill[] {
    const seats = new Map(this.host.getManifest().seats.map(s => [s.id, s]))
    const sealedSeatIds = new Set(
      [...seats.values()].filter(seat => seat.preset === 'cabinet-sealed').map(seat => seat.id),
    )
    return this.listCabinetSkills().filter((skill) => {
      // Any scope: a shared skill restricted to cabinet-sealed tiers/seats must never feed synthesis.
      if ((skill.tiers ?? []).includes('cabinet-sealed')) return false
      if (skill.seats !== undefined && skill.seats.length > 0 && skill.seats.every(id => sealedSeatIds.has(id))) return false
      if (skill.scope !== 'seat') return true
      const owner = skill.ownerSeatId === undefined ? undefined : seats.get(skill.ownerSeatId)
      if (owner === undefined || owner.disabled === true) return false
      return owner.preset !== 'cabinet-sealed'
    })
  }

  /**
   * Produce a desensitized Markdown export of user-learned skills (redacts paths, emails, secrets).
   * @returns Rendered Markdown bundle string.
   */
  exportDesensitizedSkills(): string {
    return exportDesensitizedSkillsBundle(this.listCabinetSkills())
  }

  /**
   * Surface eval-gated recurring knowledge gaps (`>= 2` zero-hit searches not yet covered by indexed KB docs).
   * @param seat - Optional target seat whose permitted knowledge collections define coverage.
   * @returns Candidate gap items sorted by recurrence.
   */
  getKnowledgeGaps(seat?: SeatSpec): readonly KnowledgeGapCandidate[] {
    const resolvedSeat = seat ?? resolvePrimarySeat(this.host.getManifest())
    const collections = resolvedSeat !== undefined ? this.host.resolveSeatKnowledge(resolvedSeat, true) : []
    const indexedDocumentNames: string[] = []
    for (const c of collections) {
      indexedDocumentNames.push(c.title)
      try {
        const opened = SafeBoundaryFs.open({ root: c.rootPath, label: 'knowledge collection root' })
        if (opened.kind !== 'ok') continue
        const listed = opened.value.listEntries()
        if (listed.kind !== 'ok') continue
        for (const entry of listed.value) {
          const lowerEntry = entry.name.toLowerCase()
          if (!entry.name.startsWith('.') && lowerEntry !== 'index.yaml' && lowerEntry !== 'index.yml') {
            indexedDocumentNames.push(entry.name)
          }
        }
      } catch {
        // ignore unreadable collection dir
      }
    }
    return extractKnowledgeGapCandidates({
      telemetry: loadGrowthTelemetry(this.host.dataDir),
      indexedDocumentNames,
    })
  }

  /** Dispose all tool and event hook registrations owned by this coordinator. */
  dispose(): void {
    this.disposed = true
    for (const d of this.toolDisposers.values()) d()
    this.toolDisposers.clear()
    for (const d of this.hookDisposers.splice(0)) d()
  }

  /**
   * Return currently pending/active growth proposals.
   * @returns Filtered active `GrowthProposalRecord` list.
   */
  getActiveProposals(): readonly GrowthProposalRecord[] {
    return this.getActiveProposalsView().proposals
  }

  /**
   * BUG-1061: fail-observable active-proposal read. A corrupt / unreadable / escaped ledger is
   * reported via `error: true` instead of masquerading as "no active proposals".
   * @returns Active proposals plus whether the ledger could not be read.
   */
  getActiveProposalsView(): { readonly proposals: readonly GrowthProposalRecord[]; readonly error: boolean } {
    const res = loadGrowthProposals(this.host.dataDir)
    if (res.kind !== 'ok') return { proposals: [], error: true }
    return { proposals: selectActiveGrowthProposals(res.value), error: false }
  }

  /**
   * Return all historical and active growth proposals from disk.
   * @returns Complete `GrowthProposalRecord` list.
   */
  getAllProposals(): readonly GrowthProposalRecord[] {
    const res = loadGrowthProposals(this.host.dataDir)
    return readValueOrAbsent(res, [])
  }

  /**
   * Read persisted skill/knowledge hit telemetry counters and feedback records.
   * @returns Current `GrowthTelemetryStore`.
   */
  getTelemetry(): GrowthTelemetryStore {
    return loadGrowthTelemetry(this.host.dataDir)
  }

  /**
   * Queue a new `skill` or `patch` proposal (NEVER silently mutates disk).
   * @param input - Proposal specification including caller seat, slug/title, description, and body.
   * @returns Created proposal or validation error summary.
   */
  async proposeSkill(input: {
    readonly sessionId?: string
    readonly callerSeat: SeatSpec
    readonly title: string
    readonly slug?: string
    readonly description: string
    readonly body: string
    readonly mode?: string
    readonly failureMode?: string
    readonly scope?: string
    readonly targetSeatId?: string
    readonly tiers?: readonly CabinetPresetId[]
    readonly origin?: GrowthProposalOrigin
    readonly evidence?: readonly string[]
    readonly signal?: AbortSignal
  }): Promise<{ readonly ok: true; readonly proposal: SkillGrowthProposalRecord } | { readonly ok: false; readonly error: string }> {
    if (input.signal?.aborted) {
      return { ok: false, error: 'propose_skill aborted before execution.' }
    }
    const primary = resolvePrimarySeat(this.host.getManifest())
    const isPrimary = primary !== undefined && input.callerSeat.id === primary.id
    if (input.scope !== undefined && input.scope !== 'shared' && input.scope !== 'seat') {
      return { ok: false, error: 'scope must be "shared" or "seat".' }
    }
    if (input.mode !== undefined && input.mode !== 'create' && input.mode !== 'patch') {
      return { ok: false, error: 'mode must be "create" or "patch".' }
    }
    if (input.targetSeatId !== undefined && input.targetSeatId.trim() === '') {
      return { ok: false, error: 'targetSeatId must not be empty when provided.' }
    }
    const requestedTargetSeatId = input.targetSeatId !== undefined ? input.targetSeatId.trim() : undefined
    if (requestedTargetSeatId !== undefined && this.host.getSeatById(requestedTargetSeatId) === undefined) {
      return { ok: false, error: `Unknown targetSeatId "${requestedTargetSeatId}".` }
    }
    if (input.scope === 'shared' && !isPrimary) {
      return { ok: false, error: 'Only the primary seat may propose a shared skill.' }
    }
    if (!isPrimary && requestedTargetSeatId !== undefined && requestedTargetSeatId !== input.callerSeat.id) {
      return { ok: false, error: 'Only the primary seat may propose a skill for another seat.' }
    }
    if (input.scope === 'shared' && requestedTargetSeatId !== undefined) {
      return { ok: false, error: 'targetSeatId cannot be combined with scope "shared".' }
    }
    const requestedScope: 'shared' | 'seat' = input.scope === 'shared' ? 'shared' : 'seat'
    const resolvedTargetScope = requestedScope === 'shared' ? 'shared' : (requestedTargetSeatId ?? input.callerSeat.id)
    const targetSeat = resolvedTargetScope === 'shared' ? undefined : this.host.getSeatById(resolvedTargetScope)
    if (resolvedTargetScope !== 'shared' && targetSeat === undefined) {
      return { ok: false, error: `Unknown target seat "${resolvedTargetScope}".` }
    }
    const taint = input.sessionId !== undefined
      ? this.host.effectiveSessionTaint(input.sessionId)
      : { untrustedInput: false, confidentialRead: false }
    const callerConfidential = taint.confidentialRead || input.callerSeat.preset === 'cabinet-sealed'
    const callerUntrusted = taint.untrustedInput || input.callerSeat.preset === 'cabinet-external'
    // Tier taint is inherent to the caller preset, not only the session taint ledger:
    // sealed/external callers may only write back into their own tier, and confidentialRead cannot
    // cross into `shared` or a `cabinet-external` seat.
    if (callerConfidential && (requestedScope === 'shared' || targetSeat?.preset !== 'cabinet-sealed')) {
      return { ok: false, error: 'Confidential-tier callers may only propose skills to a cabinet-sealed target seat.' }
    }
    if (input.callerSeat.preset === 'cabinet-external' && (requestedScope === 'shared' || targetSeat?.preset !== 'cabinet-external')) {
      return { ok: false, error: 'External-tier callers may only propose skills to a cabinet-external target seat.' }
    }
    if (callerUntrusted && requestedScope === 'shared') {
      return { ok: false, error: 'Untrusted-context callers cannot propose a shared skill; propose a seat-scoped skill for principal review instead.' }
    }
    const slug = input.slug !== undefined && input.slug.trim() !== ''
      ? slugifySkillName(input.slug, 'playbook')
      : slugifySkillName(input.title, 'playbook')
    const mode: 'create' | 'patch' = input.mode === 'patch' ? 'patch' : 'create'
    const bundledSlugs = new Set(
      this.listCabinetSkills().filter(skill => skill.scope === 'bundled').map(skill => skill.slug),
    )
    if (bundledSlugs.has(slug)) {
      return { ok: false, error: `Skill slug "${slug}" collides with a bundled cabinet skill; choose another slug.` }
    }

    if (mode === 'patch') {
      const failureMode = input.failureMode?.trim() || input.body.trim()
      const lint = lintSkillProposal({
        name: slug,
        title: input.title,
        description: input.description,
        body: input.body.trim() || failureMode,
        failureMode,
        untrustedContext: callerUntrusted,
      })
      if (!lint.ok) return { ok: false, error: lint.reason }
      const rel = resolveSkillProposalRelPath(resolvedTargetScope, slug)
      if (resolveContainedSkillFilePath(this.host.dataDir, rel) === undefined) {
        return { ok: false, error: `Cannot patch skill "${slug}": target path is invalid or traverses a symlink.` }
      }
      const opened = openExistingBoundaryOrAbsent(this.host.dataDir, 'cabinet data directory')
      if (opened.kind === 'absent') {
        return { ok: false, error: `Cannot patch skill "${slug}": file "${rel}" does not exist.` }
      }
      if (opened.kind !== 'ok') throw new Error(describeFailure(opened) ?? 'cabinet data directory is unavailable')
      const relPath = asRelativePath(rel)
      if (relPath.kind !== 'ok') throw new Error(relPath.reason)
      const existingRead = opened.value.readText(relPath.value)
      if (existingRead.kind === 'absent') {
        return { ok: false, error: `Cannot patch skill "${slug}": file "${rel}" does not exist.` }
      }
      if (existingRead.kind !== 'ok') throw new Error(describeFailure(existingRead) ?? `cannot read skill "${slug}"`)
      const existing = existingRead.value
      const dryRun = applyFailureModePatch(existing, failureMode, { untrustedContext: taint.untrustedInput })
      if (!dryRun.ok) return { ok: false, error: dryRun.reason }
      if (!dryRun.changed) return { ok: false, error: `Skill "${slug}" already contains that failure mode guard.` }
    } else {
      const lint = lintSkillProposal({
        name: slug,
        title: input.title,
        description: input.description,
        body: input.body,
        untrustedContext: callerUntrusted,
      })
      if (!lint.ok) return { ok: false, error: lint.reason }
    }

    const proposal: SkillGrowthProposalRecord = {
      id: createGrowthProposalId(`skill:${resolvedTargetScope}:${slug}`),
      kind: 'skill',
      origin: input.origin ?? 'user-explicit',
      status: 'pending',
      createdAt: new Date().toISOString(),
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      targetScope: resolvedTargetScope,
      title: input.title.trim().slice(0, 80) || slug,
      summary: mode === 'patch'
        ? `给打法「${input.title.trim() || slug}」新增避坑红线`
        : input.description.trim().slice(0, 140),
      untrustedContext: callerUntrusted,
      confidentialContext: callerConfidential,
      ...(input.evidence !== undefined && input.evidence.length > 0 ? { evidence: input.evidence } : {}),
      skillSlug: slug,
      skillDescription: input.description.trim(),
      skillBody: input.body.trim(),
      skillMode: mode,
      ...(mode === 'patch' ? { patchFailureMode: (input.failureMode ?? input.body).trim() } : {}),
      ...(input.tiers !== undefined && input.tiers.length > 0 ? { targetTiers: input.tiers } : {}),
    }

    await this.host.writeQueue.run('brain:all', () => {
      if (input.signal?.aborted) {
        throw new Error('propose_skill aborted before persistence.')
      }
      const listRes = loadGrowthProposals(this.host.dataDir)
      if (listRes.kind !== 'ok') throw new Error(`growth-proposals.json is ${listRes.kind}; refusing to overwrite`)
      saveGrowthProposals(this.host.dataDir, [...listRes.value, proposal])
    })
    return { ok: true, proposal }
  }

  /**
   * Resolve a deliverable file strictly from its DSH `actionUrl` session event coordinate (P0-3).
   * @param actionUrl - Coordinate URL emitted on deliverable presentation actions.
   * @returns Resolved canonical path, seat/session ownership, and file content, or an error.
   */
  async resolveDeliverableCoordinate(actionUrl: string): Promise<
    | {
      readonly ok: true
      readonly absPath: string
      readonly fileName: string
      readonly seatId: string
      readonly sessionId: string
      readonly markdown?: string
    }
    | { readonly ok: false; readonly error: string }
  > {
    const coord = parseDeliverableActionUrl(actionUrl)
    if (coord === undefined) return { ok: false, error: 'Invalid deliverable action coordinate URL.' }
    const agent = this.ctx.agents.get(SessionId(coord.sessionId))
    const own = agent !== undefined
      ? (await agent.session.readEvents(agent.session.inheritedEventCount)).map(asEventRecord)
      : []
    const seat = agent !== undefined ? this.host.resolveEffectiveSeat(agent) : resolvePrimarySeat(this.host.getManifest())
    if (seat === undefined) return { ok: false, error: 'No active seat resolved for deliverable.' }
    const cwd = agent !== undefined ? this.host.resolveSessionCwd(agent) : this.host.deskDir

    let rawPath: string | undefined
    const targetEv = own.find(ev => ev.seq === coord.seq) ?? own[coord.seq]
    if (targetEv !== undefined && (targetEv.type === 'deliverables/presented' || targetEv.type === 'workspace/changes')) {
      const files = targetEv.data?.files as ReadonlyArray<{ readonly path?: string }> | undefined
      rawPath = files?.[coord.index]?.path
    }
    if (rawPath === undefined || rawPath.trim() === '') {
      return { ok: false, error: 'Could not resolve presented deliverable path from session event log.' }
    }

    const verified = resolveAndReadFencedDeliverableTarget({
      filePath: rawPath,
      cwd,
      deskDir: this.host.deskDir,
      authorizedDirs: seat.authorizedDirs,
    })
    if (!verified.ok) return { ok: false, error: verified.issue }
    return {
      ok: true,
      absPath: verified.resolvedTarget,
      fileName: basename(verified.resolvedTarget),
      seatId: seat.id,
      sessionId: coord.sessionId,
      markdown: verified.markdown,
    }
  }

  /**
   * Ingest a verified local file (attachment / inbox / deliverable) into shared or seat knowledge,
   * checking readability honestly and archiving superseded older versions into `.archive/`.
   * @param input - Verified source metadata, target scope, clearance classification, and apply mode.
   * @returns Ingestion proposal/apply outcome plus readability report, or refusal reason.
   */
  async ingestKnowledgeFile(input: {
    readonly sourceAbsPath: string
    readonly fileName: string
    readonly sourceKind: 'attachment' | 'inbox' | 'deliverable'
    readonly sourceRef: string
    /** Filesystem-ish coordinate used to disambiguate the filename (deliverable dir / inbox path). */
    readonly sourceCoordinate?: string
    readonly callerSeat: SeatSpec
    readonly sessionId?: string
    readonly scope?: 'shared' | 'seat'
    readonly targetSeatId?: string
    readonly classification?: KnowledgeClassification
    readonly trust?: KnowledgeTrust
    /** Explicit target collection id when the destination is a `collections:` form container (BUG-661). */
    readonly collectionId?: string
    readonly supersedeOld?: boolean
    readonly confirm?: boolean
    readonly principalInitiated?: boolean
    readonly signal?: AbortSignal
  }): Promise<
    | {
      readonly ok: true
      readonly status: 'applied' | 'pending'
      readonly proposal: KnowledgeGrowthProposalRecord
      readonly readability: ReturnType<typeof inspectKnowledgeDocumentReadability>
    }
    | {
      readonly ok: false
      readonly statusCode?: number
      readonly error: string
      readonly readability?: ReturnType<typeof inspectKnowledgeDocumentReadability>
    }
  > {
    if (input.signal?.aborted) {
      return { ok: false, statusCode: 499, error: 'ingest_knowledge aborted before execution.' }
    }
    if (!regularFileExists(input.sourceAbsPath)) {
      return { ok: false, statusCode: 404, error: `Source file not found: ${input.fileName}` }
    }
    const readability = inspectKnowledgeDocumentReadability(input.sourceAbsPath)
    if (!readability.ok || !readability.extractable) {
      return {
        ok: false,
        statusCode: 422,
        error: readability.warning ?? `Document "${input.fileName}" has no extractable text for knowledge indexing.`,
        readability,
      }
    }

    const primary = resolvePrimarySeat(this.host.getManifest())
    const isPrimary = primary !== undefined && input.callerSeat.id === primary.id
    if (input.scope === 'shared' && !isPrimary && input.principalInitiated !== true) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Only the primary seat or the principal control plane may ingest directly into shared knowledge.',
      }
    }
    const scope: 'shared' | 'seat' = input.scope === 'shared' ? 'shared' : 'seat'
    const canCrossTarget = isPrimary || input.principalInitiated === true
    // BUG-665: a `targetSeatId` the caller may not use is a REFUSAL, never a silent fallback to the
    // caller's own library. The old shape reported `targetScope: <caller>` in the response but the
    // model had asked for another seat, so a wrong target read as success and the document landed in
    // the wrong collection (the same class as BUG-631's silent pack fallback).
    const requestedTarget = input.targetSeatId?.trim()
    if (scope === 'seat' && requestedTarget !== undefined && requestedTarget !== '') {
      if (this.host.getSeatById(requestedTarget) === undefined) {
        return {
          ok: false,
          statusCode: 404,
          error: `Unknown target seat "${requestedTarget}" for knowledge ingest.`,
        }
      }
      if (requestedTarget !== input.callerSeat.id && !canCrossTarget) {
        return {
          ok: false,
          statusCode: 403,
          error: 'Only the primary seat or the principal control plane may ingest knowledge into another seat\'s library.',
        }
      }
    }
    const targetScope = scope === 'shared'
      ? 'shared'
      : (requestedTarget !== undefined && requestedTarget !== '' ? requestedTarget : input.callerSeat.id)
    const targetSeat = targetScope === 'shared' ? input.callerSeat : (this.host.getSeatById(targetScope) ?? input.callerSeat)

    const taint = input.sessionId !== undefined
      ? this.host.effectiveSessionTaint(input.sessionId)
      : { untrustedInput: false, confidentialRead: false }
    // BUG-679: the SOURCE file's own path classification matters as much as the caller's session
    // taint — a clean session must not launder a confidential or external-untrusted path into the
    // KB without ever reading it first.
    const sourceConfidential = this.host.isConfidentialReadTarget(input.sourceAbsPath, this.host.deskDir, input.callerSeat.id)
    const sourceUntrusted = this.host.isUntrustedReadTarget(input.sourceAbsPath, this.host.deskDir, input.callerSeat)
    // T7 (B3-P0-1): a deliverable's provenance can carry confidential/external authorship even
    // when the calling session and the source path look clean.
    let provenanceConfidential = false
    let provenanceUntrusted = false
    let provenanceUncertain = false
    if (input.sourceKind === 'deliverable') {
      // A present-but-corrupt provenance ledger must never look like "no attribution": treat the
      // deliverable as both confidential and untrusted so it stays pending and never auto-applies.
      provenanceUncertain = isDeliverableProvenanceLedgerUnreadable(this.host.dataDir)
      const relToDesk = relative(this.host.deskDir, input.sourceAbsPath).replaceAll('\\', '/')
      const segments = relToDesk.split('/')
      const provenanceDir = segments[0] === 'deliverables' && segments.length >= 2
        ? `deliverables/${segments[1]}`
        : undefined
      const provenance = provenanceDir === undefined
        ? undefined
        : readHostDeliverableProvenance(this.host.dataDir, provenanceDir)
      if (provenance !== undefined) {
        const ids = [provenance.creatorSeatId, ...provenance.contributorSeatIds].filter((id): id is string => id !== undefined)
        for (const seatId of ids) {
          const seat = this.host.getSeatById(seatId)
          if (seat === undefined) continue
          if (seat.preset === 'cabinet-sealed' || seat.clearance === 'confidential') provenanceConfidential = true
          if (seat.preset === 'cabinet-external') provenanceUntrusted = true
        }
      }
    }

    const requestedClass: KnowledgeClassification = input.classification
      ?? (targetScope !== 'shared' && targetSeat.clearance === 'confidential' ? 'confidential' : 'internal')
    if ((targetSeat.preset === 'cabinet-external' || targetSeat.clearance === 'internal') && requestedClass === 'confidential') {
      return { ok: false, statusCode: 400, error: 'External-tier or internal-clearance seats cannot ingest or own confidential knowledge collections.' }
    }
    const targetIsExternal = targetScope !== 'shared' && targetSeat.preset === 'cabinet-external'
    if ((taint.confidentialRead || sourceConfidential) && targetIsExternal && input.principalInitiated !== true) {
      return {
        ok: false,
        statusCode: 403,
        error: 'Confidential-tainted sessions cannot ingest knowledge into a cabinet-external seat.',
      }
    }
    // Lite-IFC guard (BUG-640): never allow a confidential-tainted session (or sealed deliverable) to
    // auto-apply into shared non-confidential KB, an external/internal seat, or another seat's KB without explicit human confirm.
    const sourceMayCarryConfidential = taint.confidentialRead || sourceConfidential || provenanceConfidential || provenanceUncertain
      || (input.sourceKind === 'deliverable' && input.callerSeat.preset === 'cabinet-sealed')
    const confidentialLeakRisk = sourceMayCarryConfidential && (
      requestedClass !== 'confidential'
      || targetIsExternal
      || (targetScope !== 'shared' && (targetSeat.clearance !== 'confidential' || targetScope !== input.callerSeat.id))
    )
    // BUG-657: trust is derived from BOTH the calling session's taint AND the author seat's tier —
    // a cabinet-external deliverable is web-sourced by construction, so it can never be `curated`.
    const effectiveTrust: KnowledgeTrust = deriveIngestTrust({
      ...(input.trust !== undefined ? { requested: input.trust } : {}),
      // A principal-initiated HTTP ingest (the panel's "ingest inbox/deliverable" action) is an
      // explicit vouching act — the BUG-665 contract keeps that drop curated. Only a model-side
      // clean-session ingest gains untrusted trust from an inbox/attachment source path.
      sessionUntrusted: taint.untrustedInput || (sourceUntrusted && input.principalInitiated !== true)
        || provenanceUntrusted || provenanceUncertain,
      // BUG-665: the author's tier applies to every source kind, not only `deliverable`.
      authorPreset: input.callerSeat.preset,
      sourceKind: input.sourceKind,
    })
    const authoriallyUntrusted = effectiveTrust === 'external-untrusted' && !taint.untrustedInput

    // BUG-661: resolve the real destination from the target directory's `index.yaml` shape instead of
    // joining a literal path, so a `collections:` container never absorbs an unindexed orphan.
    const target = resolveKnowledgeIngestTarget({
      dataDir: this.host.dataDir,
      scope: targetScope,
      ...(input.collectionId !== undefined ? { collectionId: input.collectionId } : {}),
    })
    if (!target.ok) {
      return {
        ok: false,
        statusCode: 400,
        error: [target.error, ...(target.candidates ?? []).map(id => `  - ${id}`)].join('\n'),
      }
    }
    const ingestTarget = target.target
    // T7 (B3-P0-1): a non-principal ingest with untrusted provenance/author trust must never
    // auto-apply (or archive an old curated document); it goes to the pending confirmation queue.
    const untrustedRisk = taint.untrustedInput || authoriallyUntrusted || provenanceUntrusted || provenanceUncertain || effectiveTrust === 'external-untrusted'
    const shouldApplyNow = input.confirm === true && !confidentialLeakRisk && (input.principalInitiated === true || !untrustedRisk)

    const proposal = await this.host.writeQueue.run('brain:all', () => {
      if (input.signal?.aborted) {
        throw new Error('ingest_knowledge aborted before persistence.')
      }
      // BUG-989: pre-check proposal ledger readability before staging any knowledge file or index.yaml mutation.
      const precheckProposals = loadGrowthProposals(this.host.dataDir)
      if (precheckProposals.kind !== 'ok') {
        throw new Error(`growth-proposals.json is ${precheckProposals.kind}; refusing to overwrite`)
      }
      // BUG-882: an explicit creation-time supersedeOld:false must not claim (or later perform)
      // a supersede that the caller opted out of.
      const superseded = input.supersedeOld === false ? undefined : findSupersededKnowledgeFile(ingestTarget.dir, input.fileName)
      let writtenAbsPath: string | undefined
      let writtenRelPath: string | undefined
      let archivedAbsPath: string | undefined
      let archivedRelPath: string | undefined
      let appliedSupersededRelPath: string | undefined
      if (shouldApplyNow) {
        const res = ingestFileIntoKnowledgeDir({
          sourceCanonicalPath: input.sourceAbsPath,
          targetDir: ingestTarget.dir,
          indexDir: dirname(ingestTarget.indexPath),
          ...(ingestTarget.layout === 'collection' ? { indexEntryId: ingestTarget.collectionId } : {}),
          fileName: input.fileName,
          sourceRef: input.sourceRef,
          ...(input.sourceCoordinate !== undefined ? { sourceCoordinate: input.sourceCoordinate } : {}),
          sourceAnchor: this.host.deskDir,
          ...(input.supersedeOld !== false ? { supersedeStemSibling: true } : {}),
          indexMeta: {
            id: ingestTarget.collectionId,
            title: targetScope === 'shared' ? '全员共享资料库' : `${targetSeat.displayName}专属资料库`,
            description: targetScope === 'shared' ? '跨幕僚共享只读参考资料与口径文档' : `${targetSeat.displayName}专属只读参考资料`,
            classification: requestedClass,
            trust: effectiveTrust,
          },
        })
        // BUG-989: never unlink a pre-existing knowledge file on rollback when dedupe hit without writing.
        writtenAbsPath = res.deduped === true ? undefined : res.targetAbsPath
        writtenRelPath = relative(this.host.dataDir, res.targetAbsPath).replaceAll('\\', '/')
        appliedSupersededRelPath = res.supersededRelPath
        if (res.archivedAbsPath !== undefined) {
          archivedAbsPath = res.archivedAbsPath
          archivedRelPath = relative(this.host.dataDir, res.archivedAbsPath).replaceAll('\\', '/')
        }
      }

      const rec: KnowledgeGrowthProposalRecord = {
        id: createGrowthProposalId(`kb:${targetScope}:${input.fileName}`),
        kind: 'knowledge',
        origin: input.sourceKind === 'deliverable' ? 'deliverable-distill' : 'user-explicit',
        status: shouldApplyNow ? 'applied' : 'pending',
        createdAt: new Date().toISOString(),
        ...(shouldApplyNow ? { resolvedAt: new Date().toISOString() } : {}),
        ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
        targetScope,
        title: input.fileName,
        summary: shouldApplyNow
          ? `已存入${targetScope === 'shared' ? '全员共享库' : targetSeat.displayName}（${readability.chunkCount} 个章节块）`
          : `待确认存入${targetScope === 'shared' ? '全员共享库' : targetSeat.displayName}（${readability.chunkCount} 个章节块${superseded ? `，将归档旧版 ${superseded}` : ''}）`,
        untrustedContext: taint.untrustedInput || authoriallyUntrusted || provenanceUntrusted || provenanceUncertain,
        confidentialContext: sourceMayCarryConfidential,
        sourceFileName: input.fileName,
        sourceKind: input.sourceKind,
        sourceRef: input.sourceAbsPath,
        ...(input.sourceCoordinate !== undefined ? { sourceCoordinate: input.sourceCoordinate } : {}),
        targetCollectionId: ingestTarget.collectionId,
        classification: requestedClass,
        trust: effectiveTrust,
        ...(shouldApplyNow
          ? (appliedSupersededRelPath !== undefined ? { supersededRelPath: appliedSupersededRelPath } : {})
          : (superseded !== undefined ? { supersededRelPath: superseded } : {})),
        ...(archivedRelPath !== undefined ? { archivedRelPath } : {}),
        ...(writtenRelPath !== undefined ? { writtenRelPath } : {}),
        ...(input.supersedeOld !== undefined ? { supersedeOld: input.supersedeOld } : {}),
        chunkCount: readability.chunkCount,
        tocCount: readability.toc.length,
        ...(readability.warning !== undefined ? { readabilityWarning: readability.warning } : {}),
      }

      try {
        const listRes = loadGrowthProposals(this.host.dataDir)
        if (listRes.kind !== 'ok') throw new Error(`growth-proposals.json is ${listRes.kind}; refusing to overwrite`)
        saveGrowthProposals(this.host.dataDir, [...listRes.value, rec])
      } catch (err) {
        // Roll back newly staged knowledge file and restore archived predecessor on proposal write failure (S1).
        rollbackIngestedKnowledgeFile({
          targetDir: ingestTarget.dir,
          ...(writtenAbsPath !== undefined ? { writtenAbsPath } : {}),
          ...(archivedAbsPath !== undefined ? { archivedAbsPath } : {}),
          ...(superseded !== undefined ? { supersededFileName: superseded } : {}),
        })
        throw err
      }
      if (shouldApplyNow) {
        this.host.refreshSeatSnapshot(
          targetScope === 'shared' ? undefined : targetScope,
          `资料库新增「${input.fileName}」（${readability.chunkCount} 个章节块，可用 kb_search 检索）`,
        )
      }
      return rec
    })

    return { ok: true, status: shouldApplyNow ? 'applied' : 'pending', proposal, readability }
  }

  /**
   * Confirm, dismiss, or revert a growth proposal atomically with hot reload.
   * @param id - Target growth proposal identifier.
   * @param decision - Lifecycle resolution action (`confirm`, `dismiss`, or `revert`).
   * @param edits - Optional user edits applied before confirming the proposal.
   * @param confirmFlags - Explicit human risk-acknowledgement flags required for untrusted or confidential proposals.
   * @returns Updated record and active proposal list, or refusal error.
   */
  async resolveProposal(
    id: string,
    decision: 'confirm' | 'dismiss' | 'revert',
    edits?: {
      readonly title?: string
      readonly description?: string
      readonly body?: string
      readonly classification?: KnowledgeClassification
      readonly supersedeOld?: boolean
    },
    confirmFlags?: {
      readonly confirmUntrusted?: boolean
      readonly confirmConfidential?: boolean
    },
  ): Promise<
    | { readonly ok: true; readonly record: GrowthProposalRecord; readonly proposals: readonly GrowthProposalRecord[] }
    | { readonly ok: false; readonly statusCode?: number; readonly errorCode?: CabinetRouteErrorCode; readonly error: string }
  > {
    return this.host.writeQueue.run('brain:all', async () => {
      const listRes = loadGrowthProposals(this.host.dataDir)
      if (listRes.kind !== 'ok') {
        return { ok: false as const, statusCode: 500, error: `growth-proposals.json is ${listRes.kind}; refusing to modify it` }
      }
      const list = listRes.value
      const idx = list.findIndex(p => p.id === id)
      const target = idx !== -1 ? list[idx] : undefined
      if (target === undefined) {
        return { ok: false as const, statusCode: 404, error: `Growth proposal "${id}" not found.` }
      }
      // BUG-651 + BUG-667: the monotonic lifecycle gate IS `allowedGrowthActions`. Both the clients and
      // this server read the same function, so a rendered button can never be one the FSM rejects.
      const allowedActions = allowedGrowthActions(target)
      if (!allowedActions.includes(decision)) {
        return {
          ok: false as const,
          statusCode: 409,
          error: `Growth proposal "${id}" cannot be ${decision} while ${target.status} (kind: ${target.kind}); allowed: ${allowedActions.join(', ') || 'none'}.`,
        }
      }

      if (decision === 'confirm') {
        if (target.untrustedContext && confirmFlags?.confirmUntrusted !== true) {
          return {
            ok: false as const,
            statusCode: 409,
            errorCode: 'confirm_untrusted_required',
            error: 'Confirm untrusted context before activating this growth proposal.',
          }
        }
        if (target.confidentialContext === true && confirmFlags?.confirmConfidential !== true) {
          return {
            ok: false as const,
            statusCode: 409,
            errorCode: 'confirm_confidential_required',
            error: 'Confirm confidential context before activating this growth proposal.',
          }
        }
      }

      const hasDreamSuppressionKey = target.dreamRunId !== undefined && target.opKey !== undefined
      const suppressionLedgerError = (): string | undefined => {
        if (!hasDreamSuppressionKey) return undefined
        const sup = loadDreamSuppressions(this.host.dataDir)
        if (sup.kind !== 'ok' && sup.kind !== 'absent') {
          return `suppressions.json is ${sup.kind}; refusing to modify a DREAM-origin growth proposal.`
        }
        return undefined
      }
      const suppressAfterLifecycle = (reason: 'dismissed' | 'reverted'): void => {
        if (target.dreamRunId !== undefined && target.opKey !== undefined) {
          addDreamSuppression(this.host.dataDir, target.opKey, reason)
        }
      }
      if (decision !== 'confirm') {
        const blocked = suppressionLedgerError()
        if (blocked !== undefined) return { ok: false as const, statusCode: 409, error: blocked }
      }

      if (decision === 'dismiss') {
        const nextRec: GrowthProposalRecord = { ...target, status: 'dismissed', resolvedAt: new Date().toISOString() }
        const nextList = list.map((r, i) => (i === idx ? nextRec : r))
        saveGrowthProposals(this.host.dataDir, nextList)
        suppressAfterLifecycle('dismissed')
        return { ok: true as const, record: nextRec, proposals: selectActiveGrowthProposals(nextList) }
      }

      if (target.kind === 'skill') {
        if (decision === 'confirm') {
          const targetSlug = target.skillSlug ?? slugifySkillName(target.title)
          if (this.listCabinetSkills().some(skill => skill.scope === 'bundled' && skill.slug === targetSlug)) {
            return {
              ok: false as const,
              statusCode: 409,
              error: `Skill slug "${targetSlug}" collides with a bundled cabinet skill; refusing to shadow it.`,
            }
          }
          const applied = applySkillProposalOnDisk(this.host.dataDir, target, edits)
          if (!applied.ok) return { ok: false as const, statusCode: 400, error: applied.reason }
          const nextList = list.map((r, i) => (i === idx ? applied.record : r))
          saveGrowthProposals(this.host.dataDir, nextList)
          this.host.invalidateSkillCatalog(target.targetScope === 'shared' ? undefined : target.targetScope)
          this.host.recordMemoryChange(
            `已启用打法「${applied.record.title}」(${applied.record.skillSlug})`,
            target.targetScope === 'shared' ? undefined : { seatId: target.targetScope },
          )
          return { ok: true as const, record: applied.record, proposals: selectActiveGrowthProposals(nextList) }
        }
        const reverted = revertSkillProposalOnDisk(this.host.dataDir, target)
        if (!reverted.ok) return { ok: false as const, statusCode: 409, error: reverted.reason }
        const nextList = list.map((r, i) => (i === idx ? reverted.record : r))
        saveGrowthProposals(this.host.dataDir, nextList)
        suppressAfterLifecycle('reverted')
        this.host.invalidateSkillCatalog(target.targetScope === 'shared' ? undefined : target.targetScope)
        return { ok: true as const, record: reverted.record, proposals: selectActiveGrowthProposals(nextList) }
      }

      if (target.kind === 'knowledge' && decision === 'confirm') {
        const src = target.sourceRef
        const fileName = target.sourceFileName ?? target.title
        if (src === undefined || !regularFileExists(src)) {
          return { ok: false as const, statusCode: 404, error: `Source file for "${fileName}" is no longer available.` }
        }
        const targetSeat = target.targetScope === 'shared' ? undefined : this.host.getSeatById(target.targetScope)
        const cls = edits?.classification ?? target.classification ?? 'internal'
        // BUG-904: confidential-origin knowledge may NEVER be downgraded to public/internal
        // (neither inside shared knowledge nor routed into an external/internal seat).
        if (target.confidentialContext === true && cls !== 'confidential') {
          return {
            ok: false as const,
            statusCode: 400,
            error: 'Confidential-origin knowledge cannot be downgraded to public/internal; set classification to confidential or route to a confidential seat.',
          }
        }
        if (targetSeat !== undefined
          && (targetSeat.preset === 'cabinet-external' || targetSeat.clearance === 'internal')
          && cls === 'confidential') {
          return { ok: false as const, statusCode: 400, error: 'External-tier or internal-clearance seats cannot ingest or own confidential knowledge collections.' }
        }
        // BUG-661: re-resolve the destination at confirm time; a `collections:` container must not
        // absorb a root-level orphan just because the proposal was created before the index changed.
        const resolvedTarget = resolveKnowledgeIngestTarget({
          dataDir: this.host.dataDir,
          scope: target.targetScope,
          ...(target.targetCollectionId !== undefined ? { collectionId: target.targetCollectionId } : {}),
        })
        if (!resolvedTarget.ok) {
          return { ok: false as const, statusCode: 400, error: resolvedTarget.error }
        }
        const ingestTarget = resolvedTarget.target
        const res = ingestFileIntoKnowledgeDir({
          sourceCanonicalPath: src,
          targetDir: ingestTarget.dir,
          indexDir: dirname(ingestTarget.indexPath),
          ...(ingestTarget.layout === 'collection' ? { indexEntryId: ingestTarget.collectionId } : {}),
          fileName,
          ...(target.sourceRef !== undefined ? { sourceRef: target.sourceRef } : {}),
          ...(target.sourceCoordinate !== undefined ? { sourceCoordinate: target.sourceCoordinate } : {}),
          sourceAnchor: this.host.deskDir,
          // BUG-809 + BUG-882: pending→confirm supersedes by default, but an explicit creation-time
          // `supersedeOld:false` is remembered on the record; confirm-time edits override it.
          ...((edits?.supersedeOld ?? target.supersedeOld) !== false ? { supersedeStemSibling: true } : {}),
          indexMeta: {
            id: ingestTarget.collectionId,
            title: target.targetScope === 'shared' ? '全员共享资料库' : `${targetSeat?.displayName ?? target.targetScope}专属资料库`,
            description: '只读参考资料集合',
            classification: cls,
            // BUG-657/660: an already-derived untrusted proposal stays untrusted however it is confirmed.
            trust: target.trust ?? 'curated',
          },
        })
        // The creation-time supersede snapshot must not outlive an explicit `supersedeOld: false`
        // confirm or a sibling that no longer exists: clear it and record only what actually happened.
        const { supersededRelPath: _staleSuperseded, archivedRelPath: _staleArchived, ...baseTarget } = target
        const nextRec: GrowthProposalRecord = {
          ...baseTarget,
          status: 'applied',
          resolvedAt: new Date().toISOString(),
          classification: cls,
          targetCollectionId: ingestTarget.collectionId,
          writtenRelPath: relative(this.host.dataDir, res.targetAbsPath).replaceAll('\\', '/'),
          ...(edits?.supersedeOld !== undefined ? { supersedeOld: edits.supersedeOld } : {}),
          ...(res.supersededRelPath !== undefined ? { supersededRelPath: res.supersededRelPath } : {}),
          ...(res.archivedAbsPath !== undefined ? { archivedRelPath: relative(this.host.dataDir, res.archivedAbsPath).replaceAll('\\', '/') } : {}),
        }
        const nextList = list.map((r, i) => (i === idx ? nextRec : r))
        saveGrowthProposals(this.host.dataDir, nextList)
        this.host.refreshSeatSnapshot(
          target.targetScope === 'shared' ? undefined : target.targetScope,
          `资料库新增「${fileName}」（可用 kb_search 检索）`,
        )
        return { ok: true as const, record: nextRec, proposals: selectActiveGrowthProposals(nextList) }
      }

      if (target.kind === 'prune') {
        const res = decision === 'confirm'
          ? pruneLearnedSkillOnDisk(this.host.dataDir, target)
          : revertSkillProposalOnDisk(this.host.dataDir, target)
        if (!res.ok) return { ok: false as const, statusCode: 409, error: res.reason }
        const nextList = list.map((r, i) => (i === idx ? res.record : r))
        saveGrowthProposals(this.host.dataDir, nextList)
        if (decision === 'revert') suppressAfterLifecycle('reverted')
        this.host.invalidateSkillCatalog(target.targetScope === 'shared' ? undefined : target.targetScope)
        return { ok: true as const, record: res.record, proposals: selectActiveGrowthProposals(nextList) }
      }

      if (target.kind === 'rule') {
        const facade: MemoryWriteFacade | undefined = this.ctx.get('cabinetMemoryWrites')
        const relPath = target.writtenRelPath ?? target.targetFile ?? 'shared/MEMORY.md'
        if (relPath !== 'shared/MEMORY.md' && relPath !== 'USER.md') {
          return { ok: false as const, statusCode: 409, error: `Unsupported rule target file "${relPath}".` }
        }
        if (facade === undefined) {
          const fallback = decision === 'confirm'
            ? applyRuleProposalOnDisk(this.host.dataDir, target)
            : revertRuleProposalOnDisk(this.host.dataDir, target)
          if (!fallback.ok) return { ok: false as const, statusCode: 409, error: fallback.reason }
          const nextList = list.map((r, i) => (i === idx ? fallback.record : r))
          saveGrowthProposals(this.host.dataDir, nextList)
          if (decision === 'revert') suppressAfterLifecycle('reverted')
          this.host.refreshSeatSnapshot(
            undefined,
            decision === 'confirm' ? `已确认跨席口径对齐：${target.title}` : `已撤回跨席口径对齐：${target.title}`,
          )
          return { ok: true as const, record: fallback.record, proposals: selectActiveGrowthProposals(nextList) }
        }
        const readRuleContent = ():
          | { readonly ok: true; readonly content: string }
          | { readonly ok: false; readonly statusCode: number; readonly error: string } => {
          const boundary = openBrainBoundary(this.host, true)
          if (boundary.kind !== 'ok') {
            return {
              ok: false,
              statusCode: boundary.kind === 'escaped' ? 403 : 500,
              error: describeFailure(boundary) ?? 'cabinet data directory unavailable.',
            }
          }
          const read = readBrainFile(boundary, relPath)
          if (read.kind === 'refused') return { ok: false, statusCode: read.status, error: read.error }
          return { ok: true, content: read.kind === 'absent' ? '' : read.content }
        }
        if (decision === 'confirm') {
          const rawLine = stripInvisibleControls(target.lineText ?? target.summary).replace(/^[-*•]\s+/u, '').trim()
          if (rawLine === '') return { ok: false as const, statusCode: 409, error: 'Rule proposal lineText is empty.' }
          const read = readRuleContent()
          if (!read.ok) return { ok: false as const, statusCode: read.statusCode, error: read.error }
          const prevContent = read.content
          // BUG-971 parity: never let a rule silently supersede a same-heading standing line.
          const conflicting = findConflictingLine(prevContent, rawLine)
          if (conflicting !== undefined) {
            return {
              ok: false as const,
              statusCode: 409,
              errorCode: 'conflict',
              error: `Rule conflicts with an existing memory line under the same heading: "${conflicting}".`,
            }
          }
          const tracked = await facade.applyOperation({
            canonicalKey: relPath,
            sourceKind: 'manual_edit',
            operation: 'append',
            bullet: rawLine,
            untrustedContext: target.untrustedContext,
            summary: `${relPath}: ${rawLine}`,
            lockHeld: true,
          })
          if (!tracked.ok) {
            return { ok: false as const, statusCode: tracked.status === 422 ? 422 : 409, error: tracked.error }
          }
          const nextRec: RuleGrowthProposalRecord = {
            ...target,
            status: 'applied',
            resolvedAt: new Date().toISOString(),
            writtenRelPath: relPath,
            appliedBullet: tracked.normalizedBullet ?? rawLine,
            ...(tracked.changed ? {} : { appliedNoop: true }),
            ...(tracked.replacedLine !== undefined ? { previousLine: tracked.replacedLine } : {}),
            previousContent: prevContent,
          }
          const nextList = list.map((r, i) => (i === idx ? nextRec : r))
          saveGrowthProposals(this.host.dataDir, nextList)
          this.host.refreshSeatSnapshot(undefined, `已确认跨席口径对齐：${target.title}`)
          return { ok: true as const, record: nextRec, proposals: selectActiveGrowthProposals(nextList) }
        }
        // revert
        if (target.appliedNoop !== true) {
          const bullet = target.appliedBullet
            ?? stripInvisibleControls(target.lineText ?? target.summary).replace(/^[-*•]\s+/u, '').trim()
          if (bullet === '') return { ok: false as const, statusCode: 409, error: 'Rule proposal lacks appliedBullet text for revert.' }
          const read = readRuleContent()
          if (!read.ok) return { ok: false as const, statusCode: read.statusCode, error: read.error }
          const currentContent = read.content
          const reverted = revertMemoryBullet(currentContent, bullet, target.previousLine)
          if (!reverted.removed) {
            return { ok: false as const, statusCode: 409, error: `Rule bullet is no longer present in ${relPath}; nothing to revert.` }
          }
          const tracked = await facade.applyOperation({
            canonicalKey: relPath,
            sourceKind: 'manual_edit',
            operation: 'delete',
            precomputedNextText: reverted.nextText,
            summary: `${relPath}: revert rule ${bullet}`,
            lockHeld: true,
          })
          if (!tracked.ok) {
            return { ok: false as const, statusCode: tracked.status === 422 ? 422 : 409, error: tracked.error }
          }
        }
        const nextRec: RuleGrowthProposalRecord = { ...target, status: 'reverted', resolvedAt: new Date().toISOString() }
        const nextList = list.map((r, i) => (i === idx ? nextRec : r))
        saveGrowthProposals(this.host.dataDir, nextList)
        suppressAfterLifecycle('reverted')
        this.host.refreshSeatSnapshot(undefined, `已撤回跨席口径对齐：${target.title}`)
        return { ok: true as const, record: nextRec, proposals: selectActiveGrowthProposals(nextList) }
      }

      return { ok: false as const, statusCode: 409, error: `Action "${decision}" is not supported for proposal kind "${target.kind}".` }
    })
  }

  /**
   * Record negative feedback into authoritative host telemetry.
   * @param kind - Telemetry bucket (`skills`, `knowledge`, or `memories`).
   * @param key - Capability or knowledge identifier being penalized.
   * @param note - Optional human explanation saved with the feedback entry.
   * @returns Updated `GrowthTelemetryStore`.
   */
  async recordNegativeFeedback(
    kind: 'skills' | 'knowledge' | 'memories',
    key: string,
    note?: string,
  ): Promise<ReadResult<GrowthTelemetryStore>> {
    return this.host.writeQueue.run('brain:all', () =>
      recordGrowthNegativeFeedback(this.host.dataDir, kind, key, note),
    )
  }

  /**
   * Toggle a deliverable directory as an offline golden benchmark case.
   * @param dir - Relative deliverable directory inside `<deskDir>`.
   * @param title - Human-readable title displayed for the golden benchmark case.
   * @param seatId - Optional seat ID associated with the deliverable.
   * @returns Resulting golden flag state and updated telemetry store.
   */
  async toggleGolden(
    dir: string,
    title: string,
    seatId?: string,
  ): Promise<ReadResult<{ readonly marked: boolean; readonly store: GrowthTelemetryStore }>> {
    return this.host.writeQueue.run('brain:all', () =>
      toggleGoldenDeliverable(this.host.dataDir, { dir, title, ...(seatId !== undefined ? { seatId } : {}) }),
    )
  }

  /**
   * List all cabinet skills (curated + shared custom + seat-private) with human titles and hit counts.
   * @returns Sorted list of `ListedCabinetSkill` descriptors.
   */
  listCabinetSkills(): readonly ListedCabinetSkill[] {
    const telemetry = loadGrowthTelemetry(this.host.dataDir)
    const out: ListedCabinetSkill[] = []
    const scan = (dir: string, scope: 'bundled' | 'shared' | 'seat', ownerSeatId?: string): void => {
      // BUG-988: enforce BUG-701 symlink/non-regular file rejection on both skill root and file entry.
      const opened = openRealDirectoryBoundary(dir, 'skill directory')
      if (opened.kind !== 'ok') return
      const fs = opened.value
      const listed = fs.listEntries()
      if (listed.kind !== 'ok') return
      for (const entry of [...listed.value].sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.') || entry.kind === 'symlink') continue
        const fileRel = resolveSkillMetadataFile(fs, entry)
        if (fileRel === undefined) continue
        const fileStat = fs.statRegularFile(fileRel)
        if (fileStat.kind !== 'ok') continue
        const read = fs.readText(fileRel)
        if (read.kind !== 'ok') continue
        const raw = read.value
        const meta = parseSkillFrontmatterMeta(raw)
        if (meta === undefined) continue
        const stats = telemetry.skills[meta.name]
        const updatedAtMs = fileStat.value.mtimeMs
        const relPath = scope !== 'bundled' ? relative(this.host.dataDir, join(dir, fileRel)).replaceAll('\\', '/') : undefined
        out.push({
          slug: meta.name,
          title: meta.title ?? meta.name,
          description: meta.description,
          scope,
          ...(ownerSeatId !== undefined ? { ownerSeatId } : {}),
          ...(meta.tiers !== undefined ? { tiers: meta.tiers } : {}),
          ...(meta.requiresTools !== undefined ? { requiresTools: meta.requiresTools } : {}),
          modelInvocable: meta.modelInvocable,
          userInvocable: meta.userInvocable,
          ...(meta.seats !== undefined ? { seats: meta.seats } : {}),
          body: stripFrontmatterBody(raw),
          hits: stats?.hits ?? 0,
          negativeCount: stats?.negativeCount ?? 0,
          updatedAtMs,
          ...(relPath !== undefined ? { relPath } : {}),
          contentSha256: sha256TextHex(raw),
        })
      }
    }
    scan(join(this.host.dataDir, 'skills'), 'shared')
    for (const seat of this.host.getManifest().seats) {
      scan(join(this.host.dataDir, 'advisors', seat.id, 'skills'), 'seat', seat.id)
    }
    scan(join(this.host.packageDir, 'presets', 'assistant', 'skills'), 'bundled')
    return out
  }

  private buildProposeSkillTool(agent: Agent) {
    const sid = String(agent.id)
    return defineTool({
      name: 'propose_skill',
      description: 'Propose a reusable self-contained advisor playbook (`SKILL.md`) or patch an existing skill with a Known Failure Mode guard. Always creates a human-reviewed pending proposal card (never silently writes instructions). Put both WHAT the skill does and WHEN to trigger it inside `description` (<= 300 chars) because DSH publishes only name + description to the model.',
      parameters: {
        title: { type: 'string', required: true, description: 'Human-readable skill title stored in metadata.title (<= 80 chars).' },
        slug: { type: 'string', description: 'Optional ASCII kebab-case slug (auto-generated if omitted).' },
        description: { type: 'string', required: true, description: 'Concise trigger + purpose statement (<= 300 chars) — must state WHEN to load this skill.' },
        body: { type: 'string', required: true, description: 'Self-contained step-by-step instructions (<= 120 lines and <= 8000 chars).' },
        mode: { type: 'string', description: '"create" (default) or "patch" to add a Known Failure Mode guard to an existing skill.' },
        failureMode: { type: 'string', description: 'Single concise failure-mode guard bullet when mode="patch" (<= 600 chars).' },
        scope: { type: 'string', description: 'Target scope: "seat" (default, advisor-private) or "shared" (primary seat only).' },
        targetSeatId: { type: 'string', description: 'Optional target seat id when called from the primary seat.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...COMMON_GROWTH_OUTPUT_PROPS,
            skillSlug: { type: 'string' },
            title: { type: 'string' },
            untrustedContext: { type: 'boolean' },
          },
        },
        render: renderGrowthToolOutput,
      },
      timeoutMs: this.host.resolveToolTimeoutMs('propose_skill', 30_000),
      execute: async (rawArgs, exec) => {
        if (exec.signal.aborted) return { ok: false, error: 'propose_skill aborted.' }
        const seat = this.host.resolveEffectiveSeat(agent)
        const title = typeof rawArgs.title === 'string' ? rawArgs.title : ''
        const description = typeof rawArgs.description === 'string' ? rawArgs.description : ''
        const body = typeof rawArgs.body === 'string' ? rawArgs.body : ''
        const slug = typeof rawArgs.slug === 'string' ? rawArgs.slug : undefined
        if (rawArgs.mode !== undefined && rawArgs.mode !== 'create' && rawArgs.mode !== 'patch') {
          return { ok: false, error: 'Invalid mode: expected "create" or "patch".' }
        }
        if (rawArgs.scope !== undefined && rawArgs.scope !== 'shared' && rawArgs.scope !== 'seat') {
          return { ok: false, error: 'Invalid scope: expected "shared" or "seat".' }
        }
        const mode = rawArgs.mode === 'patch' ? 'patch' : 'create'
        const failureMode = typeof rawArgs.failureMode === 'string' ? rawArgs.failureMode : undefined
        const scope = rawArgs.scope === 'shared' ? 'shared' : 'seat'
        const targetSeatId = typeof rawArgs.targetSeatId === 'string' ? rawArgs.targetSeatId : undefined

        const res = await this.proposeSkill({
          sessionId: sid,
          callerSeat: seat,
          title,
          ...(slug !== undefined ? { slug } : {}),
          description,
          body,
          mode,
          ...(failureMode !== undefined ? { failureMode } : {}),
          scope,
          ...(targetSeatId !== undefined ? { targetSeatId } : {}),
          signal: exec.signal,
        })
        if (!res.ok) return { ok: false, error: res.error }
        return {
          ok: true,
          status: 'pending',
          proposalId: res.proposal.id,
          ...(res.proposal.skillSlug !== undefined ? { skillSlug: res.proposal.skillSlug } : {}),
          title: res.proposal.title,
          targetScope: res.proposal.targetScope,
          untrustedContext: res.proposal.untrustedContext,
        }
      },
    })
  }

  private buildIngestKnowledgeTool(agent: Agent) {
    const sid = String(agent.id)
    return defineTool({
      name: 'ingest_knowledge',
      description: 'Safely archive a user-attached file (`attachmentId`), inbox file, or deliverable into the read-only cabinet knowledge base for `kb_search`. Checks readability honestly (refuses unextractable scanned PDFs), detects older versions for `.archive/` superseding, and enforces Lite-IFC classification/trust.',
      parameters: {
        attachmentId: { type: 'string', description: 'Exact `attachmentId` from a FileBlock attached in this session.' },
        sourcePath: { type: 'string', description: 'Relative path inside `<deskDir>/inbox/` or `<deskDir>/deliverables/` when not using attachmentId.' },
        scope: { type: 'string', description: 'Store in "shared" knowledge (primary seat only) or "seat" (advisor-private).' },
        targetSeatId: { type: 'string', description: 'Optional target seat id when called from the primary seat.' },
        classification: { type: 'string', description: 'Lite-IFC classification label: "public" | "internal" | "confidential".' },
        supersedeOld: { type: 'boolean', description: 'Archive older same-topic file to `.archive/` (default true).' },
        confirm: { type: 'boolean', description: 'Apply immediately when clean and explicitly requested by the principal (defaults to false / pending preview card).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...COMMON_GROWTH_OUTPUT_PROPS,
            fileName: { type: 'string' },
            chunkCount: { type: 'number' },
            tocCount: { type: 'number' },
            supersededFile: { type: 'string' },
            archivedRelPath: { type: 'string' },
            writtenRelPath: { type: 'string' },
            extractable: { type: 'boolean' },
          },
        },
        render: renderGrowthToolOutput,
      },
      timeoutMs: this.host.resolveToolTimeoutMs('ingest_knowledge', 60_000),
      execute: async (rawArgs, exec) => {
        if (exec.signal.aborted) return { ok: false, error: 'ingest_knowledge aborted.', extractable: false }
        const seat = this.host.resolveEffectiveSeat(agent)
        const cwd = this.host.resolveSessionCwd(agent)
        const attachmentId = typeof rawArgs.attachmentId === 'string' ? rawArgs.attachmentId.trim() : ''
        const sourcePath = typeof rawArgs.sourcePath === 'string' ? rawArgs.sourcePath.trim() : ''

        let resolvedSource: {
          readonly absPath: string
          readonly fileName: string
          readonly kind: 'attachment' | 'inbox' | 'deliverable'
        } | undefined

        if (attachmentId !== '') {
          const derived = typeof agent.session.deriveMessages === 'function' ? agent.session.deriveMessages() : []
          const attachmentsSvc = getOptionalCtxService(this.ctx, 'attachments') as {
            readonly fileHostPath?: (ref: unknown) => string
          } | undefined
          for (const msg of derived) {
            if (msg.role !== 'user') continue
            for (const b of msg.content) {
              const fb = b as {
                readonly type?: unknown
                readonly attachment?: { readonly attachmentId?: unknown; readonly name?: unknown }
              }
              if (fb.type === 'file' && fb.attachment?.attachmentId === attachmentId && typeof attachmentsSvc?.fileHostPath === 'function') {
                let resolvedPath: string | undefined
                try {
                  resolvedPath = attachmentsSvc.fileHostPath(fb.attachment)
                } catch {
                  resolvedPath = undefined
                }
                if (typeof resolvedPath === 'string' && resolvedPath.trim() !== '') {
                  const fileName = typeof fb.attachment.name === 'string' && fb.attachment.name.trim() !== ''
                    ? fb.attachment.name.trim()
                    : basename(resolvedPath)
                  resolvedSource = { absPath: resolvedPath, fileName, kind: 'attachment' }
                  break
                }
              }
            }
            if (resolvedSource !== undefined) break
          }
          if (resolvedSource === undefined) {
            return { ok: false, error: `Attachment "${attachmentId}" was not found in this session's events.` }
          }
        } else if (sourcePath !== '') {
          const verified = resolveAndReadFencedDeliverableTarget({
            filePath: sourcePath,
            cwd,
            deskDir: this.host.deskDir,
            authorizedDirs: seat.authorizedDirs,
          })
          if (!verified.ok) return { ok: false, error: verified.issue }
          resolvedSource = {
            absPath: verified.resolvedTarget,
            fileName: basename(verified.resolvedTarget),
            kind: classifyIngestSourceKind(this.host.deskDir, verified.resolvedTarget),
          }
        } else {
          return { ok: false, error: 'Provide either `attachmentId` or `sourcePath`.' }
        }

        if (rawArgs.scope !== undefined && rawArgs.scope !== 'shared' && rawArgs.scope !== 'seat') {
          return { ok: false, error: 'Invalid scope: expected "shared" or "seat".', extractable: false }
        }
        if (
          rawArgs.classification !== undefined
          && rawArgs.classification !== 'public'
          && rawArgs.classification !== 'internal'
          && rawArgs.classification !== 'confidential'
        ) {
          return { ok: false, error: 'Invalid classification: expected "public", "internal", or "confidential".', extractable: false }
        }

        const res = await this.ingestKnowledgeFile({
          sourceAbsPath: resolvedSource.absPath,
          fileName: resolvedSource.fileName,
          sourceKind: resolvedSource.kind,
          sourceRef: attachmentId || sourcePath,
          callerSeat: seat,
          sessionId: sid,
          ...(rawArgs.scope !== undefined ? { scope: rawArgs.scope } : {}),
          ...(typeof rawArgs.targetSeatId === 'string' ? { targetSeatId: rawArgs.targetSeatId } : {}),
          ...(rawArgs.classification !== undefined ? { classification: rawArgs.classification } : {}),
          supersedeOld: rawArgs.supersedeOld !== false,
          confirm: rawArgs.confirm === true,
          signal: exec.signal,
        })
        if (!res.ok) return { ok: false, error: res.error, extractable: false }
        return {
          ok: true,
          status: res.status,
          proposalId: res.proposal.id,
          fileName: res.proposal.title,
          targetScope: res.proposal.targetScope,
          chunkCount: res.readability.chunkCount,
          tocCount: res.readability.toc.length,
          ...(res.proposal.supersededRelPath !== undefined ? { supersededFile: res.proposal.supersededRelPath } : {}),
          ...(res.proposal.archivedRelPath !== undefined ? { archivedRelPath: res.proposal.archivedRelPath } : {}),
          ...(res.proposal.writtenRelPath !== undefined ? { writtenRelPath: res.proposal.writtenRelPath } : {}),
        }
      },
    })
  }
}

export function installGrowthCoordinator(ctx: Context, host: CabinetHostService): CabinetGrowthCoordinator {
  const coordinator = new CabinetGrowthCoordinator(ctx, host)
  ctx.effect(() => () => { coordinator.dispose() }, 'cabinet-host.growthCoordinator')
  return coordinator
}
