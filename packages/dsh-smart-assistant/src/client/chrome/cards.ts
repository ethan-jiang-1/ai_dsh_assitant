/** Shared DSH-native UI helpers: memory bullet editing, DiffBlock conflicts, PresentedFileCard deliverables, and panel registration. */
import type { DispatchRecord, MatterPendingItem, MatterRecord, MemoryConflict, MemoryProposalRecord, RoutineSpec } from 'cabinet-core'
import type { CabinetClientStore, CabinetDeliverableSummary, CabinetStateSnapshot } from '../api'
import { findPrimarySeat, isMatterUnread } from '../api'
import type { ClientContext } from './contracts'
import { currentProductLang, fmtErr, tr } from './i18n'
import { NDiffBlock, NFileIcon, NIcon, NTag, cabBetween as between, cabCard as card, cabMuted as muted, cabRow as row, cabStack as stack, rdrBtn, smBtn, dv, sp, nTag, tid, sc, toastOk, toastWarn } from './primitives'
import { openDeliverableInReader } from './reader-nav'
import { createElement as ce, type El } from './runtime'

export const tierBadge = (preset?: string, lang: 'zh' | 'en' = 'zh'): string =>
  preset === 'cabinet-sealed' ? tr('离线核算', 'Offline', lang)
    : preset === 'cabinet-external' ? tr('公网查证', 'Web', lang)
      : tr('综合协调', 'Coord', lang)

const MATTER_STATUS_TABLE: Readonly<Record<string, readonly [cls: string, zh: string, en: string]>> = {
  opening: ['run', '立项中…', 'Opening…'], delivered: ['ok', '✓ 已交付', '✓ Ready'], done: ['ok', '✓ 已交付', '✓ Ready'],
  pending_confirm: ['warn', '待你拍板', 'Awaiting your call'], waiting_approval: ['warn', '待你确认', 'Needs review'],
  turned: ['', '已回复', 'Replied'], error: ['warn', '立项失败', 'Failed'], archived: ['', '已归档', 'Archived'],
}
export function matterStatusInfo(status: string, lang: 'zh' | 'en'): { cls: string; txt: string } {
  const row = MATTER_STATUS_TABLE[status] ?? ['run', '执行中', 'Active']
  return { cls: row[0], txt: tr(row[1], row[2], lang) }
}

/** Derived matter view (BUG-111): single source of truth across sidebar, Hero, Lobby, and board. */
export interface MatterView {
  status: MatterRecord['status']
  label: string
  cls: string
  awaiting: boolean
  pendingItems: readonly MatterPendingItem[]
  pendingCount: number
  deliverableDirs: readonly string[]
  delivery: 'none' | 'draft' | 'final'
  unread: boolean
}

export function matterView(matter: Pick<MatterRecord, 'status' | 'pendingQuestion' | 'pendingItems' | 'deliverableDirs' | 'deliverableState' | 'lastReplyAt' | 'lastSeenAt'>, lang: 'zh' | 'en'): MatterView {
  const pendingItems = matter.pendingItems ?? [], base = matterStatusInfo(matter.status, lang)
  // BUG-427: `pending_confirm` alone only says the deliverable self-declares draft/review; an
  // orange「等你拍板」is honest only when there really is something to decide.
  const awaiting = matter.status === 'waiting_approval' || matter.pendingQuestion === true || pendingItems.length > 0
  const reviewOnly = (matter.status === 'pending_confirm' || (matter.status === 'turned' && matter.deliverableDirs.length > 0)) && !awaiting
  const delivery: MatterView['delivery'] = !matter.deliverableDirs.length ? 'none'
    : (matter.status === 'delivered' && matter.deliverableState !== 'draft' && matter.deliverableState !== 'review' ? 'final' : 'draft')
  const label = reviewOnly ? tr('待你复核', 'Ready for review', lang) : pendingItems.length > 0 && (matter.status === 'delivered' || matter.status === 'turned' || matter.status === 'active')
    ? tr(`待你拍板 ${pendingItems.length} 项`, `${pendingItems.length} awaiting you`, lang) : matter.pendingQuestion === true && base.cls !== 'warn' ? tr('待你回答', 'Awaiting answer', lang) : base.txt
  const cls = reviewOnly ? '' : (pendingItems.length > 0 || matter.pendingQuestion === true) && base.cls !== 'warn' ? 'warn' : base.cls
  return {
    status: matter.status,
    label,
    cls,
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

const COMMITMENT_LINE_RE = /^- \[( |x|-)\]\s+`([^`]+)`\s+(.+?)\s+<!--\s*(.+?)\s*-->$/u
/**
 * Parse `<sharedDir>/commitments.md` into rows (BUG-152). Kept here as the browser-safe mirror of
 * the core ledger format: the client bundle is a classic script with no node built-ins.
 */
export function parseCommitmentRows(markdown: string): readonly CommitmentRow[] {
  const out: CommitmentRow[] = []
  for (const rawLine of markdown.split(/\r?\n/u)) {
    const match = COMMITMENT_LINE_RE.exec(rawLine.trim()); if (match === null) continue
    const fields = new Map<string, string>()
    for (const part of (match[4] ?? '').split('|')) { const eq = part.indexOf('='); if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim()) }
    out.push({ id: match[2] ?? '', status: match[1] === ' ' ? 'open' : match[1] === 'x' ? 'done' : 'cancelled', text: (match[3] ?? '').trim(), dueAt: fields.get('due') ?? '',
      quote: fields.get('quote') ?? '', sourceSessionId: fields.get('session') ?? 'unknown' })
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
  return parseCommitmentRows(markdown).filter(r => r.status === 'open' && r.dueAt !== '' && Number.isFinite(Date.parse(r.dueAt))
    && Date.parse(r.dueAt) < now).map(({ id, text, dueAt, quote, sourceSessionId }) => ({ id, text, dueAt, quote, sourceSessionId }))
}

/** Match one rendered memory line back to its provenance record (BUG-112/416) — browser-safe mirror of `findProposalForLine`. */
export function matchMemoryProposal(
  proposals: readonly MemoryProposalRecord[],
  line: string,
  targetFile?: string,
): MemoryProposalRecord | undefined {
  const norm = (t: string): string => t.replace(/^[-*•]\s+/u, '').replace(/\s+/gu, '').toLowerCase(), normalized = norm(line)
  if (normalized === '') return undefined
  const scoped = targetFile != null ? proposals.filter(p => p.targetFile === targetFile) : proposals
  for (let i = scoped.length - 1; i >= 0; i -= 1) {
    const p = scoped[i], c = p ? norm(p.bullet) : ''
    if (c !== '' && (normalized === c || normalized.startsWith(`${c}｜原话`) || normalized.startsWith(`${c}｜引申`))) return p
  }
  return undefined
}

/** Lobby aggregate: how many matters wait on the principal and how many decisions they hold (BUG-110). */
export function lobbyAwaitingTotals(matters: readonly MatterRecord[] | undefined): { matters: number; items: number } {
  let matterCount = 0, itemCount = 0
  for (const m of matters ?? []) {
    if (m.status === 'archived') continue
    const view = matterView(m, 'zh'); if (!view.awaiting) continue
    matterCount += 1; itemCount += Math.max(view.pendingCount, m.status === 'waiting_approval' || m.status === 'pending_confirm' ? 1 : 0)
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
}): El | null {
  const { store, matter, lang, busy = false, answers, setAnswers, testIdPrefix, run } = opts, items = matter.pendingItems ?? []
  if (!items.length) return null
  return ce('div', { className: 'dsha-pending-block', 'data-testid': `${testIdPrefix}-pending-${matter.matterId}` },
    between([
      sc('dsha-sec-title', NIcon('Warning', 13), tr(`待你拍板 / 回填 ${items.length} 项`, `${items.length} decision(s) awaiting you`, lang)),
      smBtn('primary', tr('全部按默认确认', 'Confirm all defaults', lang), () =>{  run(store.answerMatterPendingItems({ matterId: matter.matterId })) },
        tid(`${testIdPrefix}-pending-all-${matter.matterId}`, { disabled: busy })),
    ]),
    ce('ul', { className: 'dsha-view-list', style: { margin: 0 } }, ...items.map((item) => {
      const k = `${matter.matterId}:${item.id}`, val = answers[k] ?? ''
      return ce('li', { key: item.id, className: 'dsha-pending-row' },
        ce('span', { className: 'dsha-pending-label', title: item.label }, item.label),
        ce('input', { className: 'dsha-pending-input',
          'aria-label': tr(`回复：${item.label}`, `Answer: ${item.label}`, lang), 'data-testid': `${testIdPrefix}-pending-input-${item.id}`, value: val,
          placeholder: tr('直接写下你的决定，留空按默认方案', 'Your call — leave blank to accept the recommendation', lang), onChange: (e: { target: { value: string } }) =>{
            setAnswers(prev => ({ ...prev, [k]: e.target.value })) } }),
        smBtn('outline', tr('回复', 'Send', lang), () =>{  run(store.answerMatterPendingItems({ matterId: matter.matterId, itemId: item.id, ...(val ? { answer: val } : {}) })) },
          tid(`${testIdPrefix}-pending-send-${item.id}`, { disabled: busy })))
    })))
}

/** BUG-430: turn a UTC ISO instant into the principal's local `YYYY-MM-DD HH:mm` wall clock. */
export const fmtLocalDateTime = (iso: string): string => { const d = new Date(iso), pad = (n: number): string => String(n).padStart(2, '0')
  return Number.isNaN(d.getTime()) ? iso.slice(0, 16).replace('T', ' ') : `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
/** BUG-466: localize ISO UTC timestamps in schedule chips while preserving human labels. */
export const fmtScheduleAt = (raw?: string): string => (raw == null ? '' : (/^\d{4}-\d{2}-\d{2}T/u.test(raw) ? fmtLocalDateTime(raw) : raw))
export const flattenSchedules = (state: CabinetStateSnapshot) =>
  Object.entries(state.schedulesBySeat).flatMap(([seatId, list]) => {
    const seatName = state.manifest.seats.find(s => s.id === seatId)?.displayName ?? seatId
    return list.map(item => ({ ...item, seatId, seatName }))
  })

export function autoSlug(
  prefix: string,
  name: string,
  taken: Iterable<string>,
  maxLen: number,
): string {
  const used = new Set(taken)
  const ascii = name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '')
  let h = 2166136261
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  const raw = ascii || `${prefix}-${(h >>> 0).toString(36).slice(0, 6)}`
  const base = raw.slice(0, maxLen).replace(/-+$/u, '') || prefix
  if (!used.has(base)) return base
  for (let i = 2; i < 1000; i += 1) {
    const s = `-${i}`, cand = `${base.slice(0, Math.max(1, maxLen - s.length))}${s}`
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
  Promise.all(keys.map(k => store.readFile(k).then(r => [k, r.content, true, r.sha256] as const, () => [k, '', false, undefined] as const))).then(rows => ({
    files: Object.fromEntries(rows.map(([k, v]) => [k, v])), ready: Object.fromEntries(rows.map(([k, , ok]) => [k, ok])),
    shas: Object.fromEntries(rows.flatMap(([k, , ok, sha]) => (ok && sha != null ? [[k, sha] as const] : []))),
  }))
export const loadFilesMap = (store: CabinetClientStore, keys: readonly string[]): Promise<Readonly<Record<string, string>>> =>
  loadFilesStatus(store, keys).then(r => r.files)
export function injectSlots(ctx: ClientContext, label: string, install: (slots: NonNullable<ClientContext['slots']>) => ReadonlyArray<unknown>): void {
  const slots = ctx.slots; if (slots == null) return
  ctx.effect(() => { const ds = install(slots); return () => { for (const d of ds) if (typeof d === 'function') (d as () => void)() } }, label)
}
export const safeOpenSession = (ctx: ClientContext, sessionId: string | undefined, lang: 'zh' | 'en' = currentProductLang()): boolean => {
  if (sessionId == null) return false
  try { const ret = ctx.uiWorkspace?.openSession(sessionId) as unknown
    if (ret && typeof (ret as Promise<unknown>).catch === 'function') void (ret as Promise<unknown>).catch((e: unknown) =>{  toastWarn(fmtErr(e, lang)) })
    return true }
  catch (err: unknown) { toastWarn(fmtErr(err, lang)); return false }
}
export function openSpecialistTarget(ctx: ClientContext, dispatch: Pick<DispatchRecord, 'executionMode' | 'childSessionId' | 'toSessionId' | 'fromSessionId'>): void {
  const childId = dispatch.childSessionId ?? dispatch.toSessionId
  if (dispatch.executionMode === 'subagent' && childId && dispatch.fromSessionId && typeof ctx.sidebarRight?.openResource === 'function') {
    ctx.sidebarRight.openResource(`dsh-resource://subagentchat/session/${encodeURIComponent(childId)}?${new URLSearchParams({ parent: dispatch.fromSessionId,
      mode: 'continuable' })}`, { kind: 'subagentchat', preferNewPane: false }); return
  }
  if (dispatch.toSessionId) safeOpenSession(ctx, dispatch.toSessionId)
}
/**
 * BUG-428: never open a sibling bundle under a dispatch's title. The reader button is honest only
 * when the recorded dir exists in the deliverable index and (when known) was authored by the
 * dispatch's own seat.
 */
export const canOpenDispatchDeliverable = (state: CabinetStateSnapshot, dispatch: Pick<DispatchRecord, 'deliverableDir' | 'toSeatId'>): boolean => {
  const dir = dispatch.deliverableDir, item = dir == null ? undefined : state.deliverables.find(entry => entry.dir === dir)
  return item != null && (item.authorSeatId == null || item.authorSeatId === dispatch.toSeatId)
}
/** BUG-436/439: cards and counts only ever show dirs that exist in the deliverable index. */
export const matterDeliverableDirs = (state: Pick<CabinetStateSnapshot, 'deliverables'>, matter: Pick<MatterRecord, 'deliverableDirs'>): readonly string[] =>
  matter.deliverableDirs.filter(dir => state.deliverables.some(item => item.dir === dir))
const EN_WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export function fmtRoutineTrigger(r: RoutineSpec, lang: 'zh' | 'en'): string {
  if (lang === 'zh') return r.triggerLabel
  if (r.trigger === 'desk-inbox') return 'New inbox file'
  if (r.trigger === 'manual') return 'Manual run'
  const s = r.schedule; if (!s) return 'Scheduled'
  return s.kind === 'daily'
    ? `Daily ${(s.time ?? '').slice(0, 5)}` : s.kind === 'weekly' ? `${(s.weekdays ?? []).map(n => EN_WD[n - 1] ?? String(n)).join('/')} ${(s.time ?? '').slice(0, 5)}` : `Cron ${s.expression
      ?? ''}`
}
export function fmtRoutineReason(r: RoutineSpec, state: CabinetStateSnapshot, lang: 'zh' | 'en'): string {
  const trk = r.lastTrigger; if (lang === 'zh') return trk?.reason ?? r.lastSummary ?? ''
  const seatName = state.manifest.seats.find(s => s.id === r.seatId)?.displayName ?? 'Personal Assistant'
  const base = !trk ? '' : trk.kind === 'schedule'
    ? `Schedule (${fmtRoutineTrigger(r, 'en')})` : trk.kind === 'desk-inbox' ? `Inbox: ${(trk.files ?? ['new file']).slice(0, 3).join(', ')}` : `Manual run (${fmtRoutineTrigger(r, 'en')})`
  const st = r.lastStatus === 'running' ? 'running' : r.lastStatus === 'error' ? 'failed' : r.lastStatus === 'ok' ? 'done' : undefined
  return base ? (st ? `${base} · ${seatName} (${st})` : base) : (st ? `${seatName} (${st})` : '')
}
export const openSessionAndClose = (ctx: ClientContext, sessionId?: string): void => {
  if (safeOpenSession(ctx, sessionId)) ctx.layout?.selectPanel(null)
}
export const archiveMatterWithToast = (ctx: ClientContext, store: CabinetClientStore, matter: Pick<MatterRecord, 'matterId' | 'sessionId' | 'title'>, lang: 'zh' | 'en',
  returnToPrimary = false): Promise<boolean> =>
  store.closeMatter(matter.matterId).then(async () => {
    if (returnToPrimary) safeOpenSession(ctx, findPrimarySeat(store.getSnapshot())?.currentSessionId, lang)
    if (typeof ctx.uiWorkspace?.archiveSession === 'function') await ctx.uiWorkspace.archiveSession(matter.sessionId, { stopActivity: true }).catch(() => {})
    toastOk(tr(`已办完归档「${matter.title}」`, `Archived "${matter.title}"`, lang)); return true
  }).catch((e: unknown) => { toastWarn(fmtErr(e, lang)); return false })
export const registerNavPanel = (ctx: ClientContext, id: string, body: unknown, effectLabel: string): void =>{
  injectSlots(ctx, effectLabel, slots => [slots.inject('main', () => slots.register({ name: 'main', key: id }, body as never))]) }
export const navBadgeIcon = (icon: El, count: number, testId: string, cls = 'dsha-nav-badge'): El =>
  ce('span', { style: { position: 'relative', display: 'inline-flex' } }, icon, count > 0 ? ce('span', { className: cls, 'data-testid': testId }, String(count)) : null)
export const renderInlineBold = (text: string): readonly (string | El)[] =>
  text.split(/(\*\*[^*]+\*\*)/gu).map((s, i) => (s.startsWith('**') && s.endsWith('**') ? ce('strong', { key: String(i) }, s.slice(2, -2)) : s))
export interface ParsedMemoryItem { lineIndex: number; text: string }
const PLACEHOLDER_RE = /^\(?当前无记录\)?$|^（?当前无记录）?$/u
export function parseMemoryItems(raw?: string): readonly ParsedMemoryItem[] {
  const out: ParsedMemoryItem[] = []
  ;
  (raw ?? '').split(/\r?\n/u).forEach((line, lineIndex) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('>')) return
    const text = trimmed.replace(/^[-*]\s+/u, '').trim()
    if (text !== '' && !PLACEHOLDER_RE.test(text)) out.push({ lineIndex, text }) })
  return out
}
export function updateMemoryLine(raw: string, lineIndex: number, nextText: string): string {
  const lines = raw.split(/\r?\n/u), clean = nextText.replace(/\r?\n/gu, ' ').trim()
  if (clean === '') lines.splice(lineIndex, 1)
  else lines[lineIndex] = `- ${clean}`; return `${lines.join('\n').replace(/\n+$/u, '')}\n`
}
export function appendMemoryLine(raw: string, text: string): string {
  const clean = text.replace(/\r?\n/gu, ' ').trim(); if (clean === '') return raw
  const body = raw.split(/\r?\n/u).filter(l => !PLACEHOLDER_RE.test(l.trim().replace(/^[-*]\s+/u, '').trim())).join('\n').replace(/\n+$/u, ''); return `${body === '' ? '' : `${body}\n`}- ${clean}\n`
}
export const commitmentStatusTag = (row: Pick<CommitmentRow, 'status' | 'dueAt'>, lang: 'zh' | 'en'): El | null =>
  row.status === 'done' ? nTag('quiet', tr('已完成', 'Done', lang)) : row.dueAt !== ''
    ? NTag({ tone: 'info', children: tr(`到期 ${row.dueAt.slice(0, 10)}`, `Due ${row.dueAt.slice(0, 10)}`, lang) }) : null
/** BUG-152: commitments rendered from parsed rows — no `<!-- … -->` metadata, no cancelled rows. */
export function renderCommitmentList(markdown: string | undefined, emptyHint: string, lang: 'zh' | 'en', maxRows = 12): El {
  const rows = parseCommitmentRows(markdown ?? '').filter(r => r.status !== 'cancelled')
  return !rows.length ? muted(emptyHint)
    : ce('ul', { className: 'dsha-view-list' },
      ...rows.slice(0, maxRows).map(r =>
        ce('li', tid(`dsha-commit-${r.id}`, { key: r.id }), sp(...renderInlineBold(r.text)), commitmentStatusTag(r, lang))))
}
export function renderReadableBullets(text: string | undefined, emptyHint: string, maxLines = 16): El {
  const items = parseMemoryItems(text)
  return !items.length ? muted(emptyHint)
    : ce('ul', { className: 'dsha-view-list' }, ...items.slice(0, maxLines).map((item, i) => ce('li', { key: String(i) }, ...renderInlineBold(item.text))))
}
/** Native `PresentedFileCard`-aligned 62px R16 clickable deliverable card (zero bulky full-width CTA buttons). */
export function renderDeliverableCard(item: CabinetDeliverableSummary, opts: { testId: string; lang: 'zh' | 'en'; disabled?: boolean; onOpen: () => void }): El {
  const { testId, lang, disabled = false, onOpen } = opts, firstFile = item.files[0]
    ?? `${item.dir}.md`, meta = [item.authorLabel, `${item.files.length} ${tr('个文件', 'files',
      lang)}`, item.updatedAt ? item.updatedAt.slice(0, 10) : undefined].filter(Boolean).join(' · ')
  return ce('div', { key: item.dir, className: 'dsha-file-card', 'data-testid': testId },
    ce('button', { type: 'button', className: 'dsha-file-hit', disabled,
      title: `${item.title} (${item.dir})`, 'aria-label': tr(`在右栏溯源阅读：${item.title}`, `Inspect in right-sidebar reader: ${item.title}`, lang), onClick: onOpen }),
    sc('dsha-file-icon', NFileIcon({ path: firstFile, size: 20 })),
    dv('dsha-file-body',
      dv('dsha-file-meta', sc('dsha-file-name', item.title),
        sc('dsha-file-sub', sc('dsha-file-def', meta),
          sc('dsha-file-hover', tr('在右栏溯源阅读 →', 'Open in source reader →', lang)))),
      item.verified ? nTag('success', tr('已机械复核', 'Verified', lang)) : item.verificationTrust === 'seat-declared'
        ? nTag('warning', tr('席位自报', 'Seat-declared', lang)) : null))
}
export const svgBox = (size: number, viewBox: string, extra: Record<string, unknown>, ...children: Array<El>): El =>
  ce('svg', { width: size, height: size, viewBox, fill: 'none', 'aria-hidden': true, ...extra }, ...children)
export const openSchedulesPanel = (ctx: ClientContext): void => { try { ctx.layout?.selectPanel('schedules') } catch { /* optional */ } }
export const openUntrustedConflict = (ctx: ClientContext, panelId: string, lang: 'zh' | 'en', onFallback: (msg: string) => void): void => {
  if (ctx.layout?.selectPanel) { ctx.layout.selectPanel(panelId); return }
  onFallback(tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang))
}
export const deliverableOrFallback = (state: CabinetStateSnapshot, dir: string): CabinetDeliverableSummary =>
  state.deliverables.find(item => item.dir === dir) ?? { dir, title: dir.split('/').pop() ?? dir, files: [], updatedAt: '' }
export function renderConflictDiffCard(c: MemoryConflict, opts: {
  testIdPrefix: string
  busy: boolean
  lang: 'zh' | 'en'
  armed?: boolean
  metaRow?: El | null
  hideDefaultUntrustedTag?: boolean
  keepLabel?: string
  acceptLabel?: string
  onAccept: () => void
  onKeep: () => void
}): El {
  const {
    testIdPrefix, busy, lang, armed = false, metaRow = null, hideDefaultUntrustedTag = false, keepLabel, acceptLabel, onAccept, onKeep,
  } = opts
  return ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `${testIdPrefix}-${c.id}` }, metaRow,
    !hideDefaultUntrustedTag && c.untrusted ? nTag('warning', tr('源自外部网页/不可信来源 · 需核对后再采纳', 'Untrusted web provenance — verify before accepting', lang)) : null,
    NDiffBlock({ path: c.targetFile, oldText: c.existingClaim, newText: c.proposedClaim, lang }),
    row([
      smBtn('outline', keepLabel ?? tr('保留原样', 'Keep current', lang), onKeep, tid(`${testIdPrefix}-keep-${c.id}`, { disabled: busy })),
      smBtn('primary', armed ? tr('再次点击确认覆盖', 'Click again to overwrite', lang) : (acceptLabel ?? tr('采纳新规矩', 'Accept new', lang)), onAccept,
        tid(`${testIdPrefix}-accept-${c.id}`, { disabled: busy })),
    ], { className: 'dsha-cab-row dsha-end' }))
}
export function renderDispatchActions(
  ctx: ClientContext,
  state: CabinetStateSnapshot,
  dispatch: DispatchRecord,
  opts: { activeSid?: string | undefined; lang: 'zh' | 'en'; pri?: boolean; inspectTestId?: string; readerTestId?: string; includeApprovalLabel?: boolean },
): Array<El | null> {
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
        ...(pri ? { pri: true } : {}),
        ...(inspectTestId ? { testId: inspectTestId } : {}),
      })
      : null,
    dlvDir && activeSid && canOpenDispatchDeliverable(state, dispatch)
      ? rdrBtn(tr('对照核验文档', 'Open in reader', lang), () => {
        openDeliverableInReader(ctx, activeSid, { dir: dlvDir, title: dispatch.title, authorLabel: dispatch.toDisplayName })
      }, readerTestId ? { testId: readerTestId } : undefined)
      : null,
  ]
}
export function renderProposalsCard(proposals: readonly MemoryProposalRecord[],
  opts: { testId: string; busy: boolean; lang: 'zh' | 'en'; onConfirm: (id: string) => void; onDismiss: (id: string) => void }): El | null {
  if (!proposals.length) return null; const { testId, busy, lang, onConfirm, onDismiss } = opts
  return card([
    dv('dsha-sec-hd', sc('dsha-sec-title', NIcon('Think', 14), tr(`待确认的新记忆（${proposals.length}）`, `Pending Memories (${proposals.length})`, lang))),
    stack(proposals.map(p => ce('div', { key: p.id, className: 'dsha-mem-item' }, ce('span', { style: { flex: 1, minWidth: 0 } }, p.bullet),
      row([smBtn('ghost', tr('忽略', 'Ignore', lang), () =>{  onDismiss(p.id) }, { disabled: busy }),
        smBtn('primary', tr('确认记住', 'Confirm', lang), () =>{  onConfirm(p.id) }, { disabled: busy })], { style: { flexShrink: 0 } })))),
  ], tid(testId))
}
