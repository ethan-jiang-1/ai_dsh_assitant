/** Shared DSH-native UI helpers: memory bullet editing, DiffBlock conflicts, deliverable cards, labels, and panel registration. */
import type { DispatchRecord, MatterPendingItem, MatterRecord, MemoryConflict, MemoryProposalRecord, RoutineSpec } from '../../core/types.ts'
import { useState, type ReactElement, type ReactNode, type SVGProps } from 'react'
import type { CabinetClientStore, CabinetDeliverableSummary, CabinetStateSnapshot } from './api'
import { findEnabledInboxRoutine, findPrimarySeat, isMatterUnread, isReliableDispatchDeliverable, type SpecialistScopedDeliverable } from './api'
import type { ClientContext, SlotComponent } from './contracts'
import { fmtErr, pluralEn, tr } from './i18n'
import {
  openDeliverableInReader,
  openSchedulesPanel,
  openSessionAndClose,
  openSpecialistTarget,
  openUntrustedConflict,
  safeOpenSession,
} from './navigation'
import {
  NDiffBlock, NFileIcon, NIcon, NInlineEditor, NTag, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, cls, nTag, rdrBtn, saveBarUi, smBtn, tailSlots, tid, toastOk, toastWarn, useBusyLock,
} from './primitives'
import sharedStyles from './shared.module.css'

export { openSchedulesPanel, openSessionAndClose, openSpecialistTarget, openUntrustedConflict, safeOpenSession }

const TIER_LABELS: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  'cabinet-general': ['综合协调档', 'General Coordination'],
  'cabinet-external': ['情报外联档', 'External Intel'],
  'cabinet-sealed': ['内密核算档', 'Sealed Accounting'],
}

export const tierLabel = (preset: string, lang: 'zh' | 'en'): string =>
  TIER_LABELS[preset] ? tr(TIER_LABELS[preset][0], TIER_LABELS[preset][1], lang) : preset

export const clearanceLabel = (c: string, lang: 'zh' | 'en'): string =>
  c === 'confidential' ? tr('机密级', 'Confidential', lang) : c === 'internal' ? tr('内部级', 'Internal', lang) : c

export const seatBadge = (badge: string | undefined, fallback: string): string =>
  Array.from(badge || Array.from(fallback).slice(0, 1).join('')).slice(0, 2).join('')

export const tierBadge = (preset?: string, lang: 'zh' | 'en' = 'zh'): string =>
  preset === 'cabinet-sealed' ? tr('离线核算', 'Offline', lang)
    : preset === 'cabinet-external' ? tr('公网查证', 'Web', lang)
      : tr('综合协调', 'Coord', lang)

const MATTER_STATUS_TABLE: Readonly<Record<string, readonly [cls: '' | 'ok' | 'warn' | 'err' | 'run', zh: string, en: string]>> = {
  opening: ['run', '立项中…', 'Opening…'], delivered: ['ok', '✓ 已交付', '✓ Ready'],
  pending_confirm: ['warn', '待你拍板', 'Awaiting your call'], waiting_approval: ['warn', '待你确认', 'Needs review'],
  turned: ['', '已回复', 'Replied'], error: ['warn', '立项失败', 'Failed'], archived: ['', '已归档', 'Archived'],
}

export function matterStatusInfo(status: string, lang: 'zh' | 'en'): { cls: '' | 'ok' | 'warn' | 'err' | 'run'; txt: string } {
  const entry = MATTER_STATUS_TABLE[status] ?? (['run', '执行中', 'Active'] as const)
  return { cls: entry[0], txt: tr(entry[1], entry[2], lang) }
}

/** Derived matter view (BUG-111): single source of truth across sidebar, Hero, Lobby, and board. */
export interface MatterView {
  status: MatterRecord['status']
  label: string
  cls: '' | 'ok' | 'warn' | 'err' | 'run'
  awaiting: boolean
  pendingItems: readonly MatterPendingItem[]
  pendingCount: number
  deliverableDirs: readonly string[]
  delivery: 'none' | 'draft' | 'final'
  unread: boolean
}

export function matterView(
  matter: Pick<MatterRecord, 'status' | 'pendingQuestion' | 'pendingItems' | 'deliverableDirs' | 'deliverableState' | 'lastReplyAt' | 'lastSeenAt'>,
  lang: 'zh' | 'en',
): MatterView {
  const pendingItems = matter.pendingItems ?? []
  const base = matterStatusInfo(matter.status, lang)
  // BUG-427: `pending_confirm` alone only says the deliverable self-declares draft/review; an
  // orange「等你拍板」is honest only when there really is something to decide.
  const awaiting = matter.status === 'waiting_approval' || matter.pendingQuestion === true || pendingItems.length > 0
  const reviewOnly = (matter.status === 'pending_confirm' || (matter.status === 'turned' && matter.deliverableDirs.length > 0)) && !awaiting
  const delivery: MatterView['delivery'] = !matter.deliverableDirs.length ? 'none'
    : (matter.status === 'delivered' && matter.deliverableState !== 'draft' && matter.deliverableState !== 'review' ? 'final' : 'draft')
  const label = reviewOnly ? tr('待你复核', 'Ready for review', lang)
    : pendingItems.length > 0 && (matter.status === 'delivered' || matter.status === 'turned' || matter.status === 'active')
      ? tr(`待你拍板 ${pendingItems.length} 项`, `${pendingItems.length} awaiting you`, lang)
      : matter.pendingQuestion === true && base.cls !== 'warn' ? tr('待你回答', 'Awaiting answer', lang) : base.txt
  const statusCls: '' | 'ok' | 'warn' | 'err' | 'run' = reviewOnly ? ''
    : (pendingItems.length > 0 || matter.pendingQuestion === true) && base.cls !== 'warn' ? 'warn' : base.cls
  return {
    status: matter.status,
    label,
    cls: statusCls,
    awaiting,
    pendingItems,
    pendingCount: pendingItems.length,
    deliverableDirs: matter.deliverableDirs,
    delivery,
    unread: isMatterUnread(matter as MatterRecord),
  }
}

/** One parsed ledger row (BUG-152: raw `<!-- … -->` metadata never reaches the screen). */
export interface CommitmentRow { id: string; status: 'open' | 'done' | 'cancelled'; text: string; dueAt: string; quote: string; sourceSessionId: string }
/** One open overdue commitment line for the browser safe layer. */
export type OverdueCommitment = Omit<CommitmentRow, 'status'>

const COMMITMENT_LINE_RE = /^- \[( |x|-)\]\s+`([^`]+)`\s+(.*)$/u
/**
 * Parse `<sharedDir>/commitments.md` into rows (BUG-152). Kept here as the browser-safe mirror of
 * the core ledger format: the client bundle is a classic script with no node built-ins.
 */
export function parseCommitmentRows(markdown?: string): readonly CommitmentRow[] {
  if (typeof markdown !== 'string' || markdown === '') return []
  const out: CommitmentRow[] = []
  for (const rawLine of markdown.split(/\r?\n/u)) {
    const match = COMMITMENT_LINE_RE.exec(rawLine.trim())
    if (match === null) continue
    const body = (match[3] ?? '').trim()
    const open = body.lastIndexOf('<!--')
    if (open < 0 || !body.endsWith('-->')) continue
    const text = body.slice(0, open).trim()
    const fields = new Map<string, string>()
    for (const part of body.slice(open + 4, -3).split('|')) {
      const eq = part.indexOf('=')
      if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim())
    }
    out.push({
      id: match[2] ?? '',
      status: match[1] === ' ' ? 'open' : match[1] === 'x' ? 'done' : 'cancelled',
      text,
      dueAt: fields.get('due') ?? '',
      quote: fields.get('quote') ?? '',
      sourceSessionId: fields.get('session') ?? 'unknown',
    })
  }
  return out
}

/** BUG-127/153: a DSH id starts with the literal `session-`, so slicing it shows a meaningless label. */
export function readableSessionRef(state: CabinetStateSnapshot, sid: string): string {
  const name = state.manifest.seats.find(s => s.currentSessionId === sid)?.displayName
    ?? (state.matters ?? []).find(m => m.sessionId === sid)?.title
  return name ?? (sid.startsWith('session-') ? sid.slice('session-'.length) : sid).slice(0, 8)
}

/**
 * Commitments whose due date has passed and that nobody closed (BUG-114). They must surface in an
 * explicit「待复审」queue instead of silently ageing out of the ledger.
 */
export function overdueCommitments(markdown: string, now: number = Date.now()): readonly OverdueCommitment[] {
  return parseCommitmentRows(markdown)
    .filter(r => r.status === 'open' && r.dueAt !== '' && Number.isFinite(Date.parse(r.dueAt)) && Date.parse(r.dueAt) < now)
    .map(({ id, text, dueAt, quote, sourceSessionId }) => ({ id, text, dueAt, quote, sourceSessionId }))
}

/** Match one rendered memory line back to its provenance record (BUG-112/416) — browser-safe mirror of `findProposalForLine`. */
export function matchMemoryProposal(
  proposals: readonly MemoryProposalRecord[],
  line: string,
  targetFile?: string,
): MemoryProposalRecord | undefined {
  const norm = (t: string): string => t.replace(/^[-*•]\s+/u, '').replace(/\s+/gu, '').toLowerCase()
  const normalized = norm(line)
  if (normalized === '') return undefined
  const scoped = targetFile != null ? proposals.filter(p => p.targetFile === targetFile) : proposals
  for (let i = scoped.length - 1; i >= 0; i -= 1) {
    const p = scoped[i]
    const c = p ? norm(p.bullet) : ''
    if (c !== '' && (normalized === c || normalized.startsWith(`${c}｜原话`) || normalized.startsWith(`${c}｜引申`))) return p
  }
  return undefined
}

/** Lobby aggregate: how many matters wait on the principal and how many decisions they hold (BUG-110). */
export function lobbyAwaitingTotals(matters: readonly MatterRecord[] | undefined): { matters: number; items: number } {
  let matterCount = 0
  let itemCount = 0
  for (const m of matters ?? []) {
    if (m.status === 'archived') continue
    const view = matterView(m, 'zh')
    if (!view.awaiting) continue
    matterCount += 1
    itemCount += Math.max(view.pendingCount, m.status === 'waiting_approval' || m.status === 'pending_confirm' ? 1 : 0)
  }
  return { matters: matterCount, items: itemCount }
}

/** Inline pending-decision list resolved in-place from the Lobby (BUG-110). */
export function renderMatterPendingBlock(opts: {
  store: CabinetClientStore
  matter: Pick<MatterRecord, 'matterId' | 'pendingItems'>
  lang: 'zh' | 'en'
  busy?: boolean
  answers: Readonly<Record<string, string>>
  setAnswers: (fn: (prev: Readonly<Record<string, string>>) => Readonly<Record<string, string>>) => void
  testIdPrefix: string
  run: (work: Promise<unknown>) => void
}): ReactElement | null {
  const { store, matter, lang, busy = false, answers, setAnswers, testIdPrefix, run } = opts
  const items = matter.pendingItems ?? []
  if (!items.length) return null
  return (
    <div className={sharedStyles.pendingBlock} tabIndex={-1} role="region" aria-label={tr('待你拍板的选项', 'Pending decisions', lang)} data-testid={`${testIdPrefix}-pending-${matter.matterId}`}>
      {between([
        <span key="ttl" className={sharedStyles.secTitle}>
          {NIcon('Warning', 13)}
          {tr(`待你拍板 / 回填 ${items.length} 项`, `${pluralEn(items.length, 'decision', 'decisions')} awaiting you`, lang)}
        </span>,
        smBtn(
          'primary',
          tr('全部按默认确认', 'Confirm all defaults', lang),
          () => {
            run((async () => {
              // Preserve every answer the principal already typed; only unanswered rows fall
              // through to the server-side default on the final bulk call.
              let hasUnanswered = false
              for (const item of items) {
                const answer = (answers[`${matter.matterId}:${item.id}`] ?? '').trim()
                if (answer !== '') {
                  await store.answerMatterPendingItems({ matterId: matter.matterId, itemId: item.id, answer })
                } else {
                  hasUnanswered = true
                }
              }
              if (hasUnanswered) await store.answerMatterPendingItems({ matterId: matter.matterId })
            })())
          },
          tid(`${testIdPrefix}-pending-all-${matter.matterId}`, { key: 'all', disabled: busy }),
        ),
      ])}
      <ul className={sharedStyles.viewList} style={{ margin: 0 }}>
        {items.map((item) => {
          const k = `${matter.matterId}:${item.id}`
          const val = answers[k] ?? ''
          return (
            <li key={item.id} className={sharedStyles.pendingRow}>
              <span className={sharedStyles.pendingLabel} title={item.label}>{item.label}</span>
              <input
                className={sharedStyles.pendingInput}
                aria-label={tr(`回复：${item.label}`, `Answer: ${item.label}`, lang)}
                data-testid={`${testIdPrefix}-pending-input-${item.id}`}
                value={val}
                placeholder={tr('直接写下你的决定，留空按默认方案', 'Your call — leave blank to accept the recommendation', lang)}
                onChange={(e) => { setAnswers(prev => ({ ...prev, [k]: e.target.value })) }}
              />
              {smBtn(
                'outline',
                tr('回复', 'Send', lang),
                () => {
                  run(store.answerMatterPendingItems({ matterId: matter.matterId, itemId: item.id, ...(val ? { answer: val } : {}) }))
                },
                tid(`${testIdPrefix}-pending-send-${item.id}`, { disabled: busy }),
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Local calendar date for a UTC ISO instant (avoid UTC-slice showing the previous day). */
export const fmtLocalDate = (iso: string): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString('en-CA')
}

/** BUG-430: turn a UTC ISO instant into the principal's local `YYYY-MM-DD HH:mm` wall clock. */
export const fmtLocalDateTime = (iso: string): string => {
  const d = new Date(iso)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return Number.isNaN(d.getTime())
    ? iso.slice(0, 16).replace('T', ' ')
    : `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** BUG-466: localize ISO UTC timestamps in schedule chips while preserving human labels. */
export const fmtScheduleAt = (raw?: string): string => (raw == null ? '' : (/^\d{4}-\d{2}-\d{2}T/u.test(raw) ? fmtLocalDateTime(raw) : raw))

export const flattenSchedules = (state: CabinetStateSnapshot) =>
  Object.entries(state.schedulesBySeat).flatMap(([seatId, list]) => {
    const seatName = state.manifest.seats.find(s => s.id === seatId)?.displayName ?? seatId
    return list.map(item => ({ ...item, seatId, seatName }))
  })

export function autoSlug(prefix: string, name: string, taken: Iterable<string>, maxLen: number): string {
  const used = new Set(taken)
  const ascii = name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')
  let h = 2166136261
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  const raw = ascii || `${prefix}-${(h >>> 0).toString(36).slice(0, 6)}`
  const base = raw.slice(0, maxLen).replace(/-+$/u, '') || prefix
  if (!used.has(base)) return base
  for (let i = 2; i < 1000; i += 1) {
    const s = `-${i}`
    const cand = `${base.slice(0, Math.max(1, maxLen - s.length))}${s}`
    if (!used.has(cand)) return cand
  }
  return `${prefix}-${Date.now().toString(36)}`.slice(0, maxLen)
}

export interface FileLoadMap {
  files: Readonly<Record<string, string>>
  ready: Readonly<Record<string, boolean>>
  shas?: Readonly<Record<string, string>>
}

export const loadFilesStatus = (store: CabinetClientStore, keys: readonly string[]): Promise<FileLoadMap> =>
  Promise.all(keys.map(k => store.readFile(k).then(r => [k, r.content, true, r.sha256] as const, () => [k, '', false, undefined] as const)))
    .then(rows => ({
      files: Object.fromEntries(rows.map(([k, v]) => [k, v])),
      ready: Object.fromEntries(rows.map(([k, , ok]) => [k, ok])),
      shas: Object.fromEntries(rows.flatMap(([k, , ok, sha]) => (ok && sha != null ? [[k, sha] as const] : []))),
    }))

export const loadFilesMap = (store: CabinetClientStore, keys: readonly string[]): Promise<Readonly<Record<string, string>>> =>
  loadFilesStatus(store, keys).then(r => r.files)

export function injectSlots(ctx: ClientContext, label: string, install: (slots: NonNullable<ClientContext['slots']>) => ReadonlyArray<unknown>): void {
  const slots = ctx.slots
  if (slots == null) return
  ctx.effect(() => {
    const ds = install(slots)
    return () => { for (const d of ds) if (typeof d === 'function') (d as () => void)() }
  }, label)
}

/**
 * BUG-428: never open a sibling bundle under a dispatch's title. The reader button is honest only
 * when the recorded dir exists in the deliverable index and (when known) was authored by the
 * dispatch's own seat.
 */
export const canOpenDispatchDeliverable = (
  state: CabinetStateSnapshot,
  dispatch: Pick<DispatchRecord, 'deliverableDir' | 'toSeatId' | 'matterId'>,
): boolean => {
  const dir = dispatch.deliverableDir
  if (dir == null || !isReliableDispatchDeliverable(state, dispatch)) return false
  const item = state.deliverables.find(entry => entry.dir === dir)
  if (item == null) return false
  if (
    item.authorSeatId === dispatch.toSeatId
    || item.contributorSeatIds?.includes(dispatch.toSeatId) === true
    || item.verifierSeatId === dispatch.toSeatId
  ) {
    return true
  }
  return item.authorSeatId == null && (item.contributorSeatIds == null || item.contributorSeatIds.length === 0)
}

/** Dynamic inbox action label honestly reflecting any enabled `desk-inbox` routine. */
export function inboxDispatchLabel(state: Pick<CabinetStateSnapshot, 'routines' | 'manifest'>, lang: 'zh' | 'en'): string {
  const routine = findEnabledInboxRoutine(state)
  if (routine == null) return tr('交给主理人拆解', 'Analyze', lang)
  const seat = routine.seatId ? state.manifest.seats.find(s => s.id === routine.seatId) : undefined
  const target = seat?.displayName ?? routine.title
  return tr(`按例行交「${target}」`, `Route to ${target}`, lang)
}

/** Surface the real destination seat after dispatching an inbox file. */
export function notifyInboxDispatched(
  ctx: ClientContext,
  state: CabinetStateSnapshot,
  res: { readonly seatId?: string; readonly sessionId?: string },
  activeSid: string | undefined,
  lang: 'zh' | 'en',
): void {
  const seat = res.seatId ? state.manifest.seats.find(s => s.id === res.seatId) : undefined
  if (seat == null || (res.sessionId != null && res.sessionId === activeSid)) return
  const targetSid = res.sessionId
  toastOk(tr(`已交「${seat.displayName}」处理收件箱文件`, `Routed inbox file to ${seat.displayName}`, lang), {
    holdMs: 5500,
    ...(targetSid != null && ctx.uiWorkspace != null ? {
      actions: [{ label: tr('查看对话', 'Open chat', lang), onClick: () => { openSessionAndClose(ctx, targetSid) } }],
    } : {}),
  })
}

/** BUG-436/439: cards and counts only ever show dirs that exist in the deliverable index. */
export const matterDeliverableDirs = (state: Pick<CabinetStateSnapshot, 'deliverables'>, matter: Pick<MatterRecord, 'deliverableDirs'>): readonly string[] =>
  matter.deliverableDirs.filter(dir => state.deliverables.some(item => item.dir === dir))

const EN_WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function fmtRoutineTrigger(r: RoutineSpec, lang: 'zh' | 'en'): string {
  if (lang === 'zh') return r.triggerLabel
  if (r.trigger === 'desk-inbox') return 'New inbox file'
  if (r.trigger === 'manual') return 'Manual run'
  const s = r.schedule
  if (!s) return 'Scheduled'
  return s.kind === 'daily'
    ? `Daily ${s.time.slice(0, 5)}`
    : s.kind === 'weekly'
      ? `${s.weekdays.map(n => EN_WD[n - 1] ?? String(n)).join('/')} ${s.time.slice(0, 5)}`
      : `Cron ${s.expression}`
}

export function fmtRoutineReason(r: RoutineSpec, state: CabinetStateSnapshot, lang: 'zh' | 'en'): string {
  const trk = r.lastTrigger
  if (lang === 'zh') return trk?.reason ?? r.lastSummary ?? ''
  const seatName = state.manifest.seats.find(s => s.id === r.seatId)?.displayName ?? 'Personal Assistant'
  const base = !trk ? '' : trk.kind === 'schedule'
    ? `Schedule (${fmtRoutineTrigger(r, 'en')})`
    : trk.kind === 'desk-inbox'
      ? `Inbox: ${(trk.files ?? ['new file']).slice(0, 3).join(', ')}`
      : `Manual run (${fmtRoutineTrigger(r, 'en')})`
  const st = r.lastStatus === 'running' ? 'running' : r.lastStatus === 'error' ? 'failed' : r.lastStatus === 'ok' ? 'done' : undefined
  return base ? (st ? `${base} · ${seatName} (${st})` : base) : (st ? `${seatName} (${st})` : '')
}

type ArchivableMatter = Pick<MatterRecord, 'matterId' | 'sessionId' | 'title'>

const unarchiveAndReopenMatter = async (
  ctx: ClientContext,
  store: CabinetClientStore,
  matter: Pick<MatterRecord, 'matterId' | 'sessionId'>,
): Promise<void> => {
  if (typeof ctx.uiWorkspace?.unarchiveSession === 'function') {
    await ctx.uiWorkspace.unarchiveSession(matter.sessionId)
  }
  await store.reopenMatter(matter.matterId)
}

export const restoreArchivedMatter = async (
  ctx: ClientContext,
  store: CabinetClientStore,
  matter: ArchivableMatter,
  lang: 'zh' | 'en',
  reopenView = false,
): Promise<boolean> => {
  try {
    await unarchiveAndReopenMatter(ctx, store, matter)
    if (reopenView) safeOpenSession(ctx, matter.sessionId, lang)
    toastOk(tr(`已恢复办理「${matter.title}」`, `Reopened "${matter.title}"`, lang))
    return true
  } catch (e: unknown) {
    toastWarn(fmtErr(e, lang))
    return false
  }
}

export const restoreArchivedTopic = async (
  ctx: ClientContext,
  sid: string,
  title: string,
  lang: 'zh' | 'en',
  reopenView = false,
): Promise<boolean> => {
  try {
    if (typeof ctx.uiWorkspace?.unarchiveSession === 'function') {
      await ctx.uiWorkspace.unarchiveSession(sid)
    }
    if (reopenView) safeOpenSession(ctx, sid, lang)
    toastOk(tr(`已恢复分话题「${title}」`, `Restored "${title}"`, lang))
    return true
  } catch (e: unknown) {
    toastWarn(fmtErr(e, lang))
    return false
  }
}

export const archiveMatterWithToast = (
  ctx: ClientContext,
  store: CabinetClientStore,
  matter: ArchivableMatter,
  lang: 'zh' | 'en',
  returnToPrimary = false,
): Promise<boolean> =>
  store.closeMatter(matter.matterId).then(async () => {
    if (returnToPrimary) safeOpenSession(ctx, findPrimarySeat(store.getSnapshot())?.currentSessionId, lang)
    let archiveErr: unknown
    if (typeof ctx.uiWorkspace?.archiveSession === 'function') {
      try {
        await ctx.uiWorkspace.archiveSession(matter.sessionId, { stopActivity: true })
      } catch (e: unknown) {
        archiveErr = e
      }
    }
    const undo = {
      label: tr('撤销', 'Undo', lang),
      onClick: () => { void restoreArchivedMatter(ctx, store, matter, lang, returnToPrimary) },
    }
    if (archiveErr !== undefined) {
      // Round-2 BUG-715: the matter is already closed (archived) — keep the Undo affordance
      // instead of reporting a dead end.
      toastWarn(tr(
        `事项已结案，但会话归档失败：${fmtErr(archiveErr, lang)}`,
        `Matter closed, but archiving the session failed: ${fmtErr(archiveErr, lang)}`,
        lang,
      ), { holdMs: 5500, actions: [undo] })
      // BUG-518 contract: a failed archiveSession is not reported as success — but the closed
      // matter still keeps its Undo affordance (Round-2 BUG-715).
      return false
    }
    toastOk(tr(`已办完归档「${matter.title}」`, `Archived "${matter.title}"`, lang), {
      holdMs: 5500,
      actions: [undo],
    })
    return true
  }).catch((e: unknown) => {
    toastWarn(fmtErr(e, lang))
    return false
  })

export const archiveTopicWithToast = async (
  ctx: ClientContext,
  store: CabinetClientStore,
  topic: { readonly sid: string; readonly title: string },
  lang: 'zh' | 'en',
  returnToPrimary = false,
): Promise<boolean> => {
  if (typeof ctx.uiWorkspace?.archiveSession !== 'function') {
    toastWarn(tr('当前环境暂不支持归档分话题。', 'Topic archiving is unavailable here.', lang))
    return false
  }
  try {
    await ctx.uiWorkspace.archiveSession(topic.sid, { stopActivity: true })
    if (returnToPrimary) safeOpenSession(ctx, findPrimarySeat(store.getSnapshot())?.currentSessionId, lang)
    toastOk(tr(`已归档分话题「${topic.title}」`, `Archived "${topic.title}"`, lang), {
      holdMs: 5500,
      actions: [{
        label: tr('撤销', 'Undo', lang),
        onClick: () => { void restoreArchivedTopic(ctx, topic.sid, topic.title, lang, returnToPrimary) },
      }],
    })
    return true
  } catch (e: unknown) {
    toastWarn(fmtErr(e, lang))
    return false
  }
}

export const archiveReadyMattersBatch = async (
  ctx: ClientContext,
  store: CabinetClientStore,
  matters: readonly ArchivableMatter[],
  lang: 'zh' | 'en',
  activeSid?: string,
): Promise<number> => {
  if (matters.length === 0) return 0
  const results = await Promise.allSettled(matters.map(async (m) => {
    await store.closeMatter(m.matterId)
    let archiveFailed = false
    if (typeof ctx.uiWorkspace?.archiveSession === 'function') {
      try {
        await ctx.uiWorkspace.archiveSession(m.sessionId, { stopActivity: true })
      } catch {
        // Round-2 BUG-715: closeMatter already committed the archive — keep this matter in the
        // undo set and surface the session-archive failure instead of dropping it as "failed".
        archiveFailed = true
      }
    }
    return { matter: m, archiveFailed }
  }))
  const succeeded: ArchivableMatter[] = []
  let failedCount = 0
  let archiveFailedCount = 0
  for (const res of results) {
    if (res.status === 'fulfilled') {
      succeeded.push(res.value.matter)
      if (res.value.archiveFailed) archiveFailedCount += 1
    } else {
      failedCount += 1
    }
  }
  if (succeeded.length === 0) {
    toastWarn(tr('批量归档失败，请稍后重试。', 'Batch archive failed. Please try again.', lang))
    return 0
  }
  const navigatedAway = activeSid != null && succeeded.some(m => m.sessionId === activeSid)
  if (navigatedAway) safeOpenSession(ctx, findPrimarySeat(store.getSnapshot())?.currentSessionId, lang)
  const msg = failedCount > 0
    ? tr(`已归档 ${succeeded.length} 件，${failedCount} 件失败`, `Archived ${succeeded.length}, ${failedCount} failed`, lang)
    : tr(`已一键归档 ${succeeded.length} 件已交卷事项`, `Archived ${pluralEn(succeeded.length, 'ready matter', 'ready matters')}`, lang)
  const fullMsg = archiveFailedCount > 0
    ? tr(`${msg}（${archiveFailedCount} 件会话归档未完成，可撤销）`, `${msg} (${archiveFailedCount} session archive(s) incomplete — undoable)`, lang)
    : msg
  toastOk(fullMsg, {
    holdMs: 6500,
    actions: [{
      label: tr('撤销全部', 'Undo all', lang),
      onClick: () => {
        void (async () => {
          const undone = await Promise.allSettled(succeeded.map(m => unarchiveAndReopenMatter(ctx, store, m)))
          const restoredCount = undone.filter(r => r.status === 'fulfilled').length
          const restoreFailed = undone.length - restoredCount
          if (navigatedAway && restoredCount > 0) safeOpenSession(ctx, activeSid, lang)
          if (restoreFailed > 0) {
            toastWarn(tr(`已恢复 ${restoredCount} 件，${restoreFailed} 件失败`, `Restored ${restoredCount}, ${restoreFailed} failed`, lang))
          } else {
            toastOk(tr(`已恢复 ${restoredCount} 件事项`, `Restored ${pluralEn(restoredCount, 'matter', 'matters')}`, lang))
          }
        })()
      },
    }],
  })
  return succeeded.length
}

export const registerNavPanel = (ctx: ClientContext, id: string, body: SlotComponent, effectLabel: string): void => {
  injectSlots(ctx, effectLabel, slots => [slots.inject('main', () => slots.register({ name: 'main', key: id }, body))])
}

export const navBadgeIcon = (
  icon: ReactElement,
  count: number,
  testId: string,
  opts?: { info?: boolean; rail?: boolean },
): ReactElement => (
  <span data-dsha-nav-icon-wrap="1" style={{ position: 'relative', display: 'inline-flex' }}>
    {icon}
    {count > 0 ? (
      <span
        className={cls(sharedStyles.navBadge, opts?.info && sharedStyles.info, opts?.rail && sharedStyles.rail)}
        data-dsha-nav-badge="1"
        data-testid={testId}
      >
        {String(count)}
      </span>
    ) : null}
  </span>
)

export const renderInlineBold = (text: string): readonly ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*)/gu).map((s, i) => (s.startsWith('**') && s.endsWith('**') ? <strong key={String(i)}>{s.slice(2, -2)}</strong> : s))

export interface ParsedMemoryItem { lineIndex: number; text: string }
const SEED_PLACEHOLDER_BODY_RE = /^\*\*当前阶段重点\*\*\s*[:：]\s*（?首次对话或随时手动补充/u
const PLACEHOLDER_RE = /^\(?当前无记录\)?$|^（?当前无记录）?$|^（?首次对话或随时手动补充你当前最关心的\s*1[–-]3\s*件大事）?$/u
export function parseMemoryItems(raw?: string): readonly ParsedMemoryItem[] {
  const out: ParsedMemoryItem[] = []
  ;(raw ?? '').split(/\r?\n/u).forEach((line, lineIndex) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('>')) return
    // Only bullet lines are memory items; YAML frontmatter, numbered lists and plain prose are
    // structural content and must never receive destructive line-splice buttons.
    if (!/^(?:[-*•])\s+/u.test(trimmed)) return
    const text = trimmed.replace(/^[-*•]\s+/u, '').trim()
    if (text !== '' && !PLACEHOLDER_RE.test(text) && !SEED_PLACEHOLDER_BODY_RE.test(text)) {
      out.push({ lineIndex, text })
    }
  })
  return out
}

export function updateMemoryLine(raw: string, lineIndex: number, nextText: string, emptyMarker = '（当前无记录）'): string {
  const lines = raw.split(/\r?\n/u)
  const clean = nextText.replace(/\r?\n/gu, ' ').trim()
  if (clean === '') lines.splice(lineIndex, 1)
  else lines[lineIndex] = `- ${clean}`
  const body = lines.join('\n').replace(/\n+$/u, '')
  // The host rejects an empty memory file (USER.md/commitments/SOUL.md); deleting the last
  // bullet must leave the existing placeholder marker, which parseMemoryItems already ignores.
  return body.trim() === '' ? `${emptyMarker}\n` : `${body}\n`
}

export function appendMemoryLine(raw: string, text: string): string {
  const clean = text.replace(/\r?\n/gu, ' ').trim()
  if (clean === '') return raw
  const body = raw.split(/\r?\n/u).filter(l => !PLACEHOLDER_RE.test(l.trim().replace(/^[-*]\s+/u, '').trim())).join('\n').replace(/\n+$/u, '')
  return `${body === '' ? '' : `${body}\n`}- ${clean}\n`
}

export const commitmentStatusTag = (r: Pick<CommitmentRow, 'status' | 'dueAt'>, lang: 'zh' | 'en'): ReactElement | null =>
  r.status === 'done'
    ? nTag('quiet', tr('已完成', 'Done', lang))
    : r.dueAt !== ''
      ? <NTag tone="info">{tr(`到期 ${fmtLocalDate(r.dueAt)}`, `Due ${fmtLocalDate(r.dueAt)}`, lang)}</NTag>
      : null

/** Shared interactive commitments & overdue review ledger (mounted in Progress & Rules). */
export function CommitmentLedgerSection(props: {
  readonly markdown: string
  readonly ctx: ClientContext
  readonly store: CabinetClientStore
  readonly state: CabinetStateSnapshot
  readonly lang: 'zh' | 'en'
  readonly filterQuery?: string | undefined
  readonly maxRows?: number | undefined
  readonly onAfterMutate?: (() => void | Promise<void>) | undefined
  readonly overdueTestId?: string | undefined
  readonly emptyHint?: string | undefined
}): ReactElement | null {
  const { markdown, ctx, store, state, lang, filterQuery = '', maxRows = 24, onAfterMutate, overdueTestId = 'dsha-overdue-section', emptyHint } = props
  const t = (zh: string, en: string): string => tr(zh, en, lang)
  const [busy, lock] = useBusyLock()
  const [restating, setRestating] = useState<{ id: string; text: string; original: string }>()
  const [cancelArm, setCancelArm] = useState<string>()

  const q = filterQuery.trim().toLowerCase()
  const match = (s: string): boolean => q === '' || s.toLowerCase().includes(q)
  const overdue = overdueCommitments(markdown).filter(o => match(`${o.text} ${o.quote}`))
  const overdueIds = new Set(overdue.map(o => o.id))
  const rows = parseCommitmentRows(markdown).filter(r => r.status !== 'cancelled' && !overdueIds.has(r.id) && match(r.text))

  const runCommit = (work: () => Promise<unknown>, okMsg: string, undo?: () => void): void => {
    lock(() =>
      work().then(async () => {
        await onAfterMutate?.()
        toastOk(okMsg, undo ? { actions: [{ prefix: ' · ', label: t('撤销', 'Undo'), onClick: undo }] } : undefined)
      }, (e: unknown) => {
        toastWarn(fmtErr(e, lang), { holdMs: 4500 })
      }))
  }

  if (overdue.length === 0 && rows.length === 0) {
    return emptyHint ? muted(emptyHint) : null
  }

  // One confirmation state machine for both overdue and regular commitment rows (BUG-1047).
  const cancelCommitment = (id: string, okMsg: string): void => {
    if (cancelArm !== id) {
      setCancelArm(id)
      toastWarn(t('再次点击确认作废该承诺。', 'Click again to cancel this commitment.'))
      return
    }
    setCancelArm(undefined)
    runCommit(() => store.commitmentsOp({ action: 'cancel', id }), okMsg)
  }
  const cancelCommitLabel = (id: string): string => cancelArm === id ? t('再次点击作废', 'Click again to cancel') : t('作废', 'Cancel')

  const renderRestateEditor = (id: string, origText: string, compactPrefix: string): ReactElement | null => {
    if (restating?.id !== id) return null
    const editing = restating
    const saveRestate = (): void => {
      const txt = editing.text.trim()
      if (!txt) { toastWarn(t('请输入修改后的承诺内容，或点取消。', 'Enter new wording or cancel.')); return }
      runCommit(() => store.commitmentsOp({ action: 'edit', id, text: txt }).then(() => { setRestating(undefined) }), t('已改口径', 'Restated'),
        () => {
          void store.commitmentsOp({ action: 'edit', id, text: origText })
            .then(() => onAfterMutate?.())
            .then(() => { toastOk(t('已撤销改口径', 'Reverted')) })
            .catch((e: unknown) => { toastWarn(fmtErr(e, lang), { holdMs: 4500 }) })
        })
    }
    const dirty = editing.text.trim() !== editing.original.trim()
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <NInlineEditor
          value={editing.text}
          label={origText}
          onChange={(v) => { setRestating({ ...editing, text: v }) }}
          onSave={saveRestate}
          onCancel={() => { setRestating(undefined) }}
        />
        {saveBarUi(t, busy, {
          discarding: false,
          dirty,
          dirtyMsg: t('已修改 · 回车保存 · Esc 取消', 'Edited · Enter to save / Esc to cancel'),
          cleanMsg: t('改口径编辑模式 · 回车保存 · Esc 取消', 'Restate mode · Enter to save / Esc to cancel'),
          onKeep: () => {},
          onCancel: () => { setRestating(undefined) },
          onDiscard: () => { setRestating(undefined) },
          onSave: saveRestate,
          saveLabel: t('保存', 'Save'),
          saveDisabled: busy || editing.text.trim() === '',
          cancelId: `${compactPrefix}-cancel`,
          discardId: `${compactPrefix}-discard`,
          saveId: `${compactPrefix}-save`,
        })}
      </div>
    )
  }

  return stack([
    overdue.length > 0 ? (
      <div key="overdue" data-testid={overdueTestId} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div className={sharedStyles.secHd}>
          <span className={sharedStyles.secTitle}>{NIcon('Warning', 14)}{t(`到期待复审（${overdue.length}）`, `Overdue for review (${overdue.length})`)}</span>
        </div>
        {overdue.map(entry => (
          <div key={entry.id} className={sharedStyles.viewItem} data-dsha-view-item="1" data-testid={`dsha-overdue-${entry.id}`}>
            {between([
              <strong key="t" style={{ fontWeight: 500 }}>{entry.text}</strong>,
              <span key="d">{nTag('warning', t(`到期 ${fmtLocalDate(entry.dueAt)}`, `Due ${fmtLocalDate(entry.dueAt)}`))}</span>,
            ])}
            {entry.quote !== '' ? muted(t(`原话：「${entry.quote}」`, `Verbatim: "${entry.quote}"`)) : null}
            {renderRestateEditor(entry.id, entry.text, 'dsha-overdue-restate') ?? row([
              smBtn('outline', t('延期 1 天', 'Postpone 1 day'), () => {
                runCommit(() => store.commitmentsOp({ action: 'postpone', id: entry.id, days: 1 }), t('已延期一天', 'Postponed one day'))
              }, tid(`dsha-overdue-postpone-${entry.id}`, { key: 'p', disabled: busy })),
              smBtn('ghost', t('改口径', 'Restate'), () => { setRestating({ id: entry.id, text: entry.text, original: entry.text }) },
                tid(`dsha-overdue-restate-${entry.id}`, { key: 'r', disabled: busy })),
              smBtn('ghost', cancelCommitLabel(entry.id), () => {
                cancelCommitment(entry.id, t('已作废并留痕', 'Cancelled with a trace'))
              }, tid(`dsha-overdue-cancel-${entry.id}`, { key: 'c', disabled: busy })),
              entry.sourceSessionId !== 'unknown' && ctx.uiWorkspace != null
                ? smBtn('ghost', t('来源会话', 'Source chat'), () => { openSessionAndClose(ctx, entry.sourceSessionId) }, { key: 's' })
                : null,
            ])}
          </div>
        ))}
      </div>
    ) : null,
    rows.length > 0 ? (
      <ul key="rows" className={sharedStyles.viewList}>
        {rows.slice(0, maxRows).map(r => (
          <li key={r.id} className={sharedStyles.memItem} data-testid={`dsha-commit-${r.id}`}>
            <div style={{ flex: 1, minWidth: 0 }}>
              {restating?.id === r.id
                ? renderRestateEditor(r.id, r.text, `dsha-commit-restate-${r.id}`)
                : <span>{renderInlineBold(r.text)}</span>}
              {r.quote !== '' && restating?.id !== r.id ? muted(t(`原话：「${r.quote}」`, `Verbatim: "${r.quote}"`)) : null}
            </div>
            {commitmentStatusTag(r, lang)}
            {restating?.id !== r.id ? (
              <span className={sharedStyles.memAct}>
                {smBtn('ghost', t('改口径', 'Restate'), () => { setRestating({ id: r.id, text: r.text, original: r.text }) }, tid(`dsha-commit-edit-${r.id}`, { key: 'e', disabled: busy }))}
                {smBtn('ghost', t('延期 1 天', '+1 day'), () => {
                  runCommit(() => store.commitmentsOp({ action: 'postpone', id: r.id, days: 1 }), t('已延期一天', 'Postponed one day'))
                }, tid(`dsha-commit-postpone-${r.id}`, { key: 'p', disabled: busy }))}
                {smBtn('ghost', cancelCommitLabel(r.id), () => {
                  cancelCommitment(r.id, t('已作废', 'Cancelled'))
                }, tid(`dsha-commit-cancel-op-${r.id}`, { key: 'x', disabled: busy }))}
                {r.sourceSessionId !== 'unknown' && ctx.uiWorkspace != null
                  ? smBtn('ghost', t('来源会话', 'From chat'), () => { openSessionAndClose(ctx, r.sourceSessionId) }, { key: 'src', title: readableSessionRef(state, r.sourceSessionId) })
                  : null}
              </span>
            ) : null}
          </li>
        ))}
        {rows.length > maxRows ? <li className={sharedStyles.viewMuted}>{tr(`还有 ${rows.length - maxRows} 条`, `+${rows.length - maxRows} more`, lang)}</li> : null}
      </ul>
    ) : null,
  ])
}

/** BUG-152: commitments rendered from parsed rows — no `<!-- … -->` metadata, no cancelled rows. */
export function renderCommitmentList(markdown: string | undefined, emptyHint: string, lang: 'zh' | 'en', maxRows = 12): ReactElement {
  const rows = parseCommitmentRows(markdown ?? '').filter(r => r.status !== 'cancelled')
  if (!rows.length) return muted(emptyHint)
  return (
    <ul className={sharedStyles.viewList}>
      {rows.slice(0, maxRows).map(r => (
        <li key={r.id} data-testid={`dsha-commit-${r.id}`}>
          <span>{renderInlineBold(r.text)}</span>
          {commitmentStatusTag(r, lang)}
        </li>
      ))}
      {rows.length > maxRows ? <li className={sharedStyles.viewMuted}>{tr(`还有 ${rows.length - maxRows} 条`, `+${rows.length - maxRows} more`, lang)}</li> : null}
    </ul>
  )
}

export function renderReadableBullets(text: string | undefined, emptyHint: string, maxLines = 16, lang: 'zh' | 'en' = 'zh'): ReactElement {
  const items = parseMemoryItems(text)
  if (!items.length) return muted(emptyHint)
  return (
    <ul className={sharedStyles.viewList}>
      {items.slice(0, maxLines).map((item, i) => (
        <li key={String(i)}>{renderInlineBold(item.text)}</li>
      ))}
      {items.length > maxLines ? <li className={sharedStyles.viewMuted}>{tr(`还有 ${items.length - maxLines} 条`, `+${items.length - maxLines} more`, lang)}</li> : null}
    </ul>
  )
}

/** Native `PresentedFileCard`-aligned 62px R16 clickable deliverable card (zero bulky full-width CTA buttons). */
export function renderDeliverableCard(
  item: CabinetDeliverableSummary,
  opts: {
    testId: string
    lang: 'zh' | 'en'
    disabled?: boolean
    metaOverride?: string | undefined
    collabTag?: string | undefined
    onOpen: () => void
    golden?: {
      readonly active: boolean
      readonly busy?: boolean | undefined
      readonly testId: string
      readonly onToggle: () => void
    } | undefined
  },
): ReactElement {
  const { testId, lang, disabled = false, metaOverride, collabTag, onOpen, golden } = opts
  const firstFile = item.files[0] ?? `${item.dir}.md`
  const meta = metaOverride ?? [item.authorLabel, lang === 'zh' ? `${item.files.length} 个文件` : pluralEn(item.files.length, 'file', 'files'), item.updatedAt ? fmtLocalDate(item.updatedAt) : undefined]
    .filter(Boolean)
    .join(' · ')
  const fileCard = (
    <div key={golden ? 'card' : item.dir} className={sharedStyles.fileCard} data-dsha-file-card="1" data-testid={testId}>
      <button
        type="button"
        className={sharedStyles.fileHit}
        data-dsha-file-hit="1"
        disabled={disabled}
        title={`${item.title} (${item.dir})`}
        aria-label={tr(`在右栏核验阅读：${item.title}`, `Inspect in right-sidebar reader: ${item.title}`, lang)}
        onClick={onOpen}
      />
      <span className={sharedStyles.fileIcon}><NFileIcon path={firstFile} size={20} /></span>
      <div className={sharedStyles.fileBody}>
        <div className={sharedStyles.fileMeta}>
          <span className={sharedStyles.fileName} data-dsha-file-name="1">{item.title}</span>
          <span className={sharedStyles.fileSub}>
            <span className={sharedStyles.fileDef}>{meta}</span>
            <span className={sharedStyles.fileHover}>{tr('在右栏核验阅读 →', 'Open in source reader →', lang)}</span>
          </span>
        </div>
        {collabTag ? nTag('outline', collabTag) : null}
        {item.verified
          ? nTag('success', tr('已系统复算', 'Verified', lang))
          : item.verificationTrust === 'seat-declared'
            ? nTag('warning', tr('幕僚自报', 'Seat-declared', lang))
            : null}
      </div>
    </div>
  )
  if (golden == null) return fileCard
  return (
    <div key={item.dir} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {fileCard}
      <div>
        {smBtn(
          'ghost',
          golden.active ? tr('★ 已设为范例', '★ Golden benchmark', lang) : tr('☆ 设为范例', '☆ Mark golden', lang),
          golden.onToggle,
          tid(golden.testId, { disabled: golden.busy === true }),
        )}
      </div>
    </div>
  )
}

/** Shared specialist deliverable card (direct/co-authored/collab label + golden seat attribution). */
export function renderSpecialistDeliverableCard(
  entry: SpecialistScopedDeliverable,
  opts: {
    specialistSeatId: string
    testId: string
    goldenTestId: string
    goldenActive: boolean
    busy?: boolean | undefined
    disabled?: boolean | undefined
    lang: 'zh' | 'en'
    onOpen: () => void
    onToggleGolden: (seatId: string | undefined) => void
  },
): ReactElement {
  const { item, relation, matterTitle } = entry
  const { specialistSeatId, testId, goldenTestId, goldenActive, busy, disabled = false, lang, onOpen, onToggleGolden } = opts
  const isCollab = relation === 'collab'
  const isCoAuthored = !isCollab && item.authorSeatId != null && item.authorSeatId !== specialistSeatId
  const collabTag = isCollab ? tr('协作事项', 'Collab', lang) : isCoAuthored ? tr('共同参与', 'Co-authored', lang) : undefined
  const metaOverride = isCollab
    ? [
      item.authorLabel ? tr(`由${item.authorLabel}汇编`, `Compiled by ${item.authorLabel}`, lang) : undefined,
      matterTitle,
      lang === 'zh' ? `${item.files.length} 个文件` : pluralEn(item.files.length, 'file', 'files'),
      item.updatedAt ? fmtLocalDate(item.updatedAt) : undefined,
    ].filter(Boolean).join(' · ')
    : undefined
  const goldenSeatId = (item.authorSeatId === specialistSeatId || item.contributorSeatIds?.includes(specialistSeatId) === true)
    ? specialistSeatId
    : (item.authorSeatId ?? item.contributorSeatIds?.[0])
  return renderDeliverableCard(item, {
    testId,
    lang,
    disabled,
    collabTag,
    metaOverride,
    onOpen,
    golden: {
      active: goldenActive,
      testId: goldenTestId,
      busy,
      onToggle: () => { onToggleGolden(goldenSeatId) },
    },
  })
}

export const svgBox = (
  size: number,
  viewBox: string,
  extra: SVGProps<SVGSVGElement>,
  ...children: ReactNode[]
): ReactElement => (
  <svg width={size} height={size} viewBox={viewBox} fill="none" aria-hidden={true} {...extra}>
    {tailSlots(children)}
  </svg>
)

export const deliverableOrFallback = (state: CabinetStateSnapshot, dir: string): CabinetDeliverableSummary =>
  state.deliverables.find(item => item.dir === dir) ?? { dir, title: dir.split('/').pop() ?? dir, files: [], updatedAt: '' }

export function renderConflictDiffCard(c: MemoryConflict, opts: {
  testIdPrefix: string
  busy: boolean
  lang: 'zh' | 'en'
  armed?: boolean
  metaRow?: ReactNode
  hideDefaultUntrustedTag?: boolean
  keepLabel?: string
  acceptLabel?: string
  onAccept: () => void
  onKeep: () => void
}): ReactElement {
  const {
    testIdPrefix, busy, lang, armed = false, metaRow = null, hideDefaultUntrustedTag = false, keepLabel, acceptLabel, onAccept, onKeep,
  } = opts
  return (
    <div key={c.id} className={sharedStyles.viewItem} data-dsha-view-item="1" data-testid={`${testIdPrefix}-${c.id}`}>
      {metaRow}
      {!hideDefaultUntrustedTag && c.untrusted
        ? nTag('warning', tr('源自外部网页/不可信来源 · 需核对后再采纳', 'Untrusted web provenance — verify before accepting', lang))
        : null}
      <NDiffBlock path={c.targetFile} oldText={c.existingClaim} newText={c.proposedClaim} lang={lang} />
      {row([
        smBtn('outline', keepLabel ?? tr('保留原样', 'Keep current', lang), onKeep, tid(`${testIdPrefix}-keep-${c.id}`, { key: 'keep', disabled: busy, 'aria-label': tr(`${keepLabel ?? '保留原样'}：${c.existingClaim.slice(0, 40)}`, `${keepLabel ?? 'Keep current'}: ${c.existingClaim.slice(0, 40)}`, lang) })),
        smBtn(
          'primary',
          armed ? tr('再次点击确认覆盖', 'Click again to overwrite', lang) : (acceptLabel ?? tr('采纳新约定', 'Accept new', lang)),
          onAccept,
          tid(`${testIdPrefix}-accept-${c.id}`, { key: 'accept', disabled: busy, 'aria-label': tr(`${armed ? '再次点击确认覆盖' : (acceptLabel ?? '采纳新约定')}：${c.proposedClaim.slice(0, 40)}`, `${armed ? 'Click again to overwrite' : (acceptLabel ?? 'Accept new')}: ${c.proposedClaim.slice(0, 40)}`, lang) }),
        ),
      ], { className: sharedStyles.end })}
    </div>
  )
}

export function renderDispatchActions(
  ctx: ClientContext,
  state: CabinetStateSnapshot,
  dispatch: DispatchRecord,
  opts: { activeSid?: string | undefined; lang: 'zh' | 'en'; pri?: boolean; inspectTestId?: string; readerTestId?: string; includeApprovalLabel?: boolean },
): Array<ReactElement | null> {
  const { activeSid, lang, pri = false, inspectTestId, readerTestId, includeApprovalLabel = false } = opts
  const dlvDir = dispatch.deliverableDir
  const inspectLbl = includeApprovalLabel && dispatch.status === 'waiting_approval'
    ? tr('前往确认', 'Review', lang)
    : dispatch.executionMode === 'subagent'
      ? tr('右栏查看过程', 'Inspect in right pane', lang)
      : tr('查看幕僚对话', 'Open advisor chat', lang)
  return [
    dispatch.toSessionId
      ? rdrBtn(inspectLbl, () => { openSpecialistTarget(ctx, dispatch) }, {
        key: 'inspect',
        ...(pri ? { pri: true } : {}),
        ...(inspectTestId ? { testId: inspectTestId } : {}),
      })
      : null,
    dlvDir && activeSid && canOpenDispatchDeliverable(state, dispatch)
      ? rdrBtn(tr('对照核验文档', 'Open in reader', lang), () => {
        const meta = state.deliverables.find(item => item.dir === dlvDir)
        const authorLabel = meta?.authorLabel ?? dispatch.toDisplayName
        openDeliverableInReader(ctx, activeSid, { dir: dlvDir, title: dispatch.title, authorLabel })
      }, { key: 'reader', ...(readerTestId ? { testId: readerTestId } : {}) })
      : null,
  ]
}

export function renderProposalsCard(
  proposals: readonly MemoryProposalRecord[],
  opts: { testId: string; busy: boolean; lang: 'zh' | 'en'; onConfirm: (id: string) => void; onDismiss: (id: string) => void },
): ReactElement | null {
  if (!proposals.length) return null
  const { testId, busy, lang, onConfirm, onDismiss } = opts
  return card([
    <div key="hd" className={sharedStyles.secHd}>
      <span className={sharedStyles.secTitle}>
        {NIcon('Think', 14)}
        {tr(`待确认的新记忆（${proposals.length}）`, `Pending Memories (${proposals.length})`, lang)}
      </span>
    </div>,
    stack(proposals.map((p) => {
      const risky = p.untrustedContext || p.confidentialContext === true
      return (
        <div key={p.id} className={sharedStyles.memItem} data-dsha-mem-item="1">
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {risky ? row([
              p.untrustedContext ? <span key="u">{nTag('warning', tr('含外源上下文 · 须人工确认', 'Untrusted context · confirm required', lang))}</span> : null,
              p.confidentialContext === true ? <span key="c">{nTag('warning', tr('涉密上下文 · 须人工确认', 'Confidential context · confirm required', lang))}</span> : null,
            ]) : null}
            <span>{p.bullet}</span>
          </div>
          {row([
            smBtn('ghost', tr('忽略', 'Ignore', lang), () => { onDismiss(p.id) }, { key: 'ig', disabled: busy, 'aria-label': tr(`忽略：${p.bullet.slice(0, 40)}`, `Ignore: ${p.bullet.slice(0, 40)}`, lang) }),
            smBtn('primary', risky ? tr('核对并记住', 'Review & confirm', lang) : tr('确认记住', 'Confirm', lang), () => { onConfirm(p.id) }, { key: 'ok', disabled: busy, 'aria-label': risky ? tr(`核对并记住：${p.bullet.slice(0, 40)}`, `Review & confirm: ${p.bullet.slice(0, 40)}`, lang) : tr(`确认记住：${p.bullet.slice(0, 40)}`, `Confirm: ${p.bullet.slice(0, 40)}`, lang) }),
          ], { style: { flexShrink: 0 } })}
        </div>
      )
    }), { key: 'st' }),
  ], tid(testId))
}
/** Pick a readable foreground for an arbitrary seat hex color (white-on-white seat dots). */
export function seatInk(hex: string | undefined): string {
  const raw = (hex ?? '').replace('#', '')
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw
  if (!/^[0-9a-fA-F]{6}$/u.test(full)) return '#fff'
  const r = Number.parseInt(full.slice(0, 2), 16), g = Number.parseInt(full.slice(2, 4), 16), b = Number.parseInt(full.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#111827' : '#fff'
}
