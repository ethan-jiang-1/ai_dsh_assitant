/** Shared DSH-native UI helpers: memory bullet editing, DiffBlock conflicts, PresentedFileCard deliverables, and panel registration. */
import type { MatterPendingItem, MatterRecord, MemoryConflict, MemoryProposalRecord } from 'cabinet-core'
import type { CabinetClientStore, CabinetDeliverableSummary, CabinetStateSnapshot } from '../api'
import { isMatterUnread } from '../api'
import type { ClientContext } from './contracts'
import { tr } from './i18n'
import { NButton, NDiffBlock, NFileIcon, NIcon, NTag } from './primitives'
import { createElement as ce } from './runtime'

export const tierBadge = (preset?: string): string => preset === 'cabinet-sealed' ? 'SEALED' : preset === 'cabinet-external' ? 'EXT' : 'COORD'

export function matterStatusInfo(status: string, lang: 'zh' | 'en'): { readonly cls: string; readonly txt: string } {
  if (status === 'opening') return { cls: 'run', txt: tr('立项中…', 'Opening…', lang) }
  if (status === 'delivered' || status === 'done') return { cls: 'ok', txt: tr('✓ 已交付', '✓ Ready', lang) }
  // BUG-109: files exist but they still ask the principal for a verdict.
  if (status === 'pending_confirm') return { cls: 'warn', txt: tr('待你拍板', 'Awaiting your call', lang) }
  if (status === 'waiting_approval') return { cls: 'warn', txt: tr('待你确认', 'Needs review', lang) }
  if (status === 'turned') return { cls: 'run', txt: tr('对话中', 'In conversation', lang) }
  if (status === 'error') return { cls: 'warn', txt: tr('立项失败', 'Failed', lang) }
  if (status === 'archived') return { cls: '', txt: tr('已归档', 'Archived', lang) }
  return { cls: 'run', txt: tr('执行中', 'Active', lang) }
}

/**
 * Single derived view of a matter (BUG-111): every surface — sidebar hover, matter Hero, Lobby
 * card, and the Active Matters board — renders this instead of re-deriving status words and counts.
 */
export interface MatterView {
  readonly status: MatterRecord['status']
  readonly label: string
  readonly cls: string
  readonly awaiting: boolean
  readonly pendingItems: readonly MatterPendingItem[]
  readonly pendingCount: number
  readonly deliverableDirs: readonly string[]
  /** `none` when nothing landed, `draft` when the files still await a verdict, `final` once confirmed. */
  readonly delivery: 'none' | 'draft' | 'final'
  readonly unread: boolean
}

export function matterView(
  matter: Pick<MatterRecord, 'status' | 'pendingQuestion' | 'pendingItems' | 'deliverableDirs' | 'deliverableState' | 'lastReplyAt' | 'lastSeenAt'>,
  lang: 'zh' | 'en',
): MatterView {
  const pendingItems = matter.pendingItems ?? []
  const awaiting = matter.status === 'waiting_approval'
    || matter.status === 'pending_confirm'
    || matter.pendingQuestion === true
    || pendingItems.length > 0
  const delivery: MatterView['delivery'] = matter.deliverableDirs.length === 0
    ? 'none'
    : (matter.status === 'delivered' && matter.deliverableState !== 'draft' && matter.deliverableState !== 'review' ? 'final' : 'draft')
  const base = matterStatusInfo(matter.status, lang)
  const label = pendingItems.length > 0 && (matter.status === 'delivered' || matter.status === 'turned')
    ? tr(`待你拍板 ${String(pendingItems.length)} 项`, `${String(pendingItems.length)} awaiting you`, lang)
    : base.txt
  return {
    status: matter.status,
    label,
    cls: pendingItems.length > 0 && base.cls !== 'warn' ? 'warn' : base.cls,
    awaiting,
    pendingItems,
    pendingCount: pendingItems.length,
    deliverableDirs: matter.deliverableDirs,
    delivery,
    unread: isMatterUnread(matter as MatterRecord),
  }
}

/** One open commitment line as the browser safe layer needs it (mirror of the core entry). */
export interface OverdueCommitment {
  readonly id: string
  readonly text: string
  readonly dueAt: string
  readonly quote: string
  readonly sourceSessionId: string
}

/** BUG-152: one parsed ledger row — the raw `<!-- … -->` metadata never reaches the screen. */
export interface CommitmentRow {
  readonly id: string
  readonly status: 'open' | 'done' | 'cancelled'
  readonly text: string
  readonly dueAt: string
  readonly quote: string
  readonly sourceSessionId: string
}

const COMMITMENT_LINE_RE = /^- \[( |x|-)\]\s+`([^`]+)`\s+(.+?)\s+<!--\s*(.+?)\s*-->$/u

/**
 * Parse `<sharedDir>/commitments.md` into rows (BUG-152). Kept here as the browser-safe mirror of
 * the core ledger format: the client bundle is a classic script with no node built-ins.
 */
export function parseCommitmentRows(markdown: string): readonly CommitmentRow[] {
  const out: CommitmentRow[] = []
  for (const rawLine of markdown.split(/\r?\n/u)) {
    const match = COMMITMENT_LINE_RE.exec(rawLine.trim())
    if (match === null) continue
    const fields = new Map<string, string>()
    for (const part of (match[4] ?? '').split('|')) {
      const eq = part.indexOf('=')
      if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim())
    }
    out.push({
      id: match[2] ?? '',
      status: match[1] === ' ' ? 'open' : match[1] === 'x' ? 'done' : 'cancelled',
      text: (match[3] ?? '').trim(),
      dueAt: fields.get('due') ?? '',
      quote: fields.get('quote') ?? '',
      sourceSessionId: fields.get('session') ?? 'unknown',
    })
  }
  return out
}

/** BUG-127/153: a DSH id starts with the literal `session-`, so slicing it shows a meaningless label. */
export function readableSessionRef(state: CabinetStateSnapshot, sid: string): string {
  const seat = state.manifest.seats.find(s => s.currentSessionId === sid)
  if (seat !== undefined) return seat.displayName
  const matter = (state.matters ?? []).find(m => m.sessionId === sid)
  if (matter !== undefined) return matter.title
  return (sid.startsWith('session-') ? sid.slice('session-'.length) : sid).slice(0, 8)
}

/**
 * Commitments whose due date has passed and that nobody closed (BUG-114). They must surface in an
 * explicit「待复审」queue instead of silently ageing out of the ledger.
 *
 * Deliberately a browser-safe mirror of `cabinet-core`'s parser: the client bundle is a classic
 * script with no node built-ins, so it cannot import the core barrel (which pulls `node:crypto`).
 */
export function overdueCommitments(markdown: string, now: number = Date.now()): readonly OverdueCommitment[] {
  return parseCommitmentRows(markdown)
    .filter(row => row.status === 'open' && row.dueAt !== '' && Number.isFinite(Date.parse(row.dueAt)) && Date.parse(row.dueAt) < now)
    .map(({ id, text, dueAt, quote, sourceSessionId }) => ({ id, text, dueAt, quote, sourceSessionId }))
}

/**
 * Match one rendered memory line back to its provenance record (BUG-112) — browser-safe mirror of
 * `findProposalForLine` in cabinet-core.
 */
export function matchMemoryProposal(proposals: readonly MemoryProposalRecord[], line: string): MemoryProposalRecord | undefined {
  const normalize = (text: string): string => text.replace(/^[-*•]\s+/u, '').replace(/\s+/gu, '').toLowerCase()
  const normalized = normalize(line)
  if (normalized === '') return undefined
  for (let index = proposals.length - 1; index >= 0; index -= 1) {
    const proposal = proposals[index]
    if (proposal === undefined) continue
    const candidate = normalize(proposal.bullet)
    if (candidate !== '' && (normalized === candidate || normalized.startsWith(candidate))) return proposal
  }
  return undefined
}

/** Lobby aggregate: how many matters wait on the principal and how many decisions they hold (BUG-110). */
export function lobbyAwaitingTotals(matters: readonly MatterRecord[] | undefined): { readonly matters: number; readonly items: number } {
  let matterCount = 0
  let itemCount = 0
  for (const matter of matters ?? []) {
    if (matter.status === 'archived') continue
    const view = matterView(matter, 'zh')
    if (!view.awaiting) continue
    matterCount += 1
    itemCount += Math.max(view.pendingCount, matter.status === 'waiting_approval' || matter.status === 'pending_confirm' ? 1 : 0)
  }
  return { matters: matterCount, items: itemCount }
}

/**
 * Inline pending-decision list a Lobby surface can render and resolve in place (BUG-110).
 * Every row takes a free-text answer or the recommended default; the header resolves the list.
 */
export function renderPendingItemsBlock(opts: {
  readonly matter: Pick<MatterRecord, 'matterId' | 'pendingItems'>
  readonly lang: 'zh' | 'en'
  readonly busy?: boolean
  readonly answers: Readonly<Record<string, string>>
  readonly onAnswerChange: (itemId: string, value: string) => void
  readonly onSubmitItem: (itemId: string) => void
  readonly onSubmitAll: () => void
  readonly testIdPrefix: string
}): ReturnType<typeof ce> | null {
  const { matter, lang, busy = false, answers, onAnswerChange, onSubmitItem, onSubmitAll, testIdPrefix } = opts
  const items = matter.pendingItems ?? []
  if (items.length === 0) return null
  return ce('div', { className: 'dsha-pending-block', 'data-testid': `${testIdPrefix}-pending-${matter.matterId}` },
    ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
      ce('span', { className: 'dsha-sec-title' }, NIcon('Warning', 13), tr(`待你拍板 / 回填 ${String(items.length)} 项`, `${String(items.length)} decision(s) awaiting you`, lang)),
      NButton({ variant: 'primary', size: 'sm', disabled: busy, 'data-testid': `${testIdPrefix}-pending-all-${matter.matterId}`, onClick: onSubmitAll, children: tr('全部按默认确认', 'Confirm all defaults', lang) })),
    ce('ul', { className: 'dsha-view-list', style: { margin: 0 } }, ...items.map(item => ce('li', { key: item.id, className: 'dsha-pending-row' },
      ce('span', { className: 'dsha-pending-label' }, item.label),
      ce('input', {
        className: 'dsha-pending-input', 'aria-label': tr(`回复：${item.label}`, `Answer: ${item.label}`, lang),
        'data-testid': `${testIdPrefix}-pending-input-${item.id}`, value: answers[`${matter.matterId}:${item.id}`] ?? '',
        placeholder: tr('直接写下你的决定，留空按默认方案', 'Your call — leave blank to accept the recommendation', lang),
        onChange: (e: { target: { value: string } }) => onAnswerChange(item.id, e.target.value),
      }),
      NButton({ variant: 'outline', size: 'sm', disabled: busy, 'data-testid': `${testIdPrefix}-pending-send-${item.id}`, onClick: () => onSubmitItem(item.id), children: tr('回复', 'Send', lang) })))))
}

export function flattenSchedules(state: CabinetStateSnapshot) {
  return Object.entries(state.schedulesBySeat).flatMap(([seatId, list]) => {
    const seatName = state.manifest.seats.find(s => s.id === seatId)?.displayName ?? seatId
    return list.map(item => ({ ...item, seatName }))
  })
}

export function loadFilesMap(store: CabinetClientStore, keys: readonly string[]): Promise<Readonly<Record<string, string>>> {
  return Promise.all(keys.map(k => store.readFile(k).then(r => [k, r.content] as const, () => [k, ''] as const))).then(Object.fromEntries)
}

export function injectSlots(ctx: ClientContext, label: string, install: (slots: NonNullable<ClientContext['slots']>) => ReadonlyArray<unknown>): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => { const ds = install(slots); return () => { for (const d of ds) if (typeof d === 'function') (d as () => void)() } }, label)
}

export function openSessionAndClose(ctx: ClientContext, sessionId: string | undefined): void {
  if (sessionId === undefined) return
  ctx.uiWorkspace?.openSession(sessionId); ctx.layout?.selectPanel(null)
}

export function registerNavPanel(ctx: ClientContext, opts: { readonly id: string; readonly order: number; readonly label: () => string; readonly icon: unknown; readonly body: unknown; readonly effectLabel: string }): void {
  injectSlots(ctx, opts.effectLabel, slots => [
    slots.inject('sidebar.panellist', () => slots.register({ name: 'sidebar.panellist', id: opts.id, order: opts.order, label: opts.label }, opts.icon as never)),
    slots.inject('main', () => slots.register({ name: 'main', key: opts.id }, opts.body as never)),
  ])
}

export function navBadgeIcon(icon: ReturnType<typeof ce>, count: number, testId: string, cls = 'dsha-nav-badge'): ReturnType<typeof ce> {
  return ce('span', { style: { position: 'relative', display: 'inline-flex' } }, icon, count > 0 ? ce('span', { className: cls, 'data-testid': testId }, String(count)) : null)
}

export function renderInlineBold(text: string): readonly (string | ReturnType<typeof ce>)[] {
  return text.split(/(\*\*[^*]+\*\*)/gu).map((s, i) => (s.startsWith('**') && s.endsWith('**') ? ce('strong', { key: String(i) }, s.slice(2, -2)) : s))
}

export interface ParsedMemoryItem { readonly lineIndex: number; readonly text: string }
const PLACEHOLDER_RE = /^\(?当前无记录\)?$|^（?当前无记录）?$/u
export function parseMemoryItems(raw: string | undefined): readonly ParsedMemoryItem[] {
  const out: ParsedMemoryItem[] = []
  ;(raw ?? '').split(/\r?\n/u).forEach((line, lineIndex) => {
    const trimmed = line.trim(); if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('>')) return
    const text = trimmed.replace(/^[-*]\s+/u, '').trim()
    if (text !== '' && !PLACEHOLDER_RE.test(text)) out.push({ lineIndex, text })
  })
  return out
}

export function updateMemoryLine(raw: string, lineIndex: number, nextText: string): string {
  const lines = raw.split(/\r?\n/u), clean = nextText.replace(/\r?\n/gu, ' ').trim()
  if (clean === '') lines.splice(lineIndex, 1); else lines[lineIndex] = `- ${clean}`
  return `${lines.join('\n').replace(/\n+$/u, '')}\n`
}

export function appendMemoryLine(raw: string, text: string): string {
  const clean = text.replace(/\r?\n/gu, ' ').trim(); if (clean === '') return raw
  const body = raw.split(/\r?\n/u).filter(l => !PLACEHOLDER_RE.test(l.trim().replace(/^[-*]\s+/u, '').trim())).join('\n').replace(/\n+$/u, '')
  return `${body === '' ? '' : `${body}\n`}- ${clean}\n`
}

/** BUG-152: commitments rendered from parsed rows — no `<!-- … -->` metadata, no cancelled rows. */
export function renderCommitmentList(markdown: string | undefined, emptyHint: string, lang: 'zh' | 'en', maxRows = 12): ReturnType<typeof ce> {
  const rows = parseCommitmentRows(markdown ?? '').filter(row => row.status !== 'cancelled')
  if (rows.length === 0) return ce('div', { className: 'dsha-view-muted' }, emptyHint)
  return ce('ul', { className: 'dsha-view-list' }, ...rows.slice(0, maxRows).map(row => ce('li', { key: row.id, 'data-testid': `dsha-commit-${row.id}` },
    ce('span', undefined, ...renderInlineBold(row.text)),
    row.status === 'done'
      ? NTag({ tone: 'quiet', children: tr('已完成', 'Done', lang) })
      : row.dueAt !== '' ? NTag({ tone: 'info', children: tr(`到期 ${row.dueAt.slice(0, 10)}`, `Due ${row.dueAt.slice(0, 10)}`, lang) }) : null)))
}

export function renderReadableBullets(text: string | undefined, emptyHint: string, maxLines = 16): ReturnType<typeof ce> {
  const items = parseMemoryItems(text)
  if (items.length === 0) return ce('div', { className: 'dsha-view-muted' }, emptyHint)
  return ce('ul', { className: 'dsha-view-list' }, ...items.slice(0, maxLines).map((item, i) => ce('li', { key: String(i) }, ...renderInlineBold(item.text))))
}

/** Native `PresentedFileCard`-aligned 62px R16 clickable deliverable card (zero bulky full-width CTA buttons). */
export function renderDeliverableCard(item: CabinetDeliverableSummary, opts: { readonly testId: string; readonly lang: 'zh' | 'en'; readonly disabled?: boolean; readonly onOpen: () => void }): ReturnType<typeof ce> {
  const { testId, lang, disabled = false, onOpen } = opts, firstFile = item.files[0] ?? `${item.dir}.md`
  const meta = [item.authorLabel, `${String(item.files.length)} ${tr('个文件', 'files', lang)}`, item.updatedAt ? item.updatedAt.slice(0, 10) : undefined].filter(Boolean).join(' · ')
  return ce('div', { key: item.dir, className: 'dsha-file-card', 'data-testid': testId },
    ce('button', { type: 'button', className: 'dsha-file-hit', disabled, title: `${item.title} (${item.dir})`, 'aria-label': tr(`在右栏溯源阅读：${item.title}`, `Inspect in right-sidebar reader: ${item.title}`, lang), onClick: onOpen }),
    ce('span', { className: 'dsha-file-icon' }, NFileIcon({ path: firstFile, size: 20 })),
    ce('div', { className: 'dsha-file-body' },
      ce('div', { className: 'dsha-file-meta' },
        ce('span', { className: 'dsha-file-name' }, item.title),
        ce('span', { className: 'dsha-file-sub' }, ce('span', { className: 'dsha-file-def' }, meta), ce('span', { className: 'dsha-file-hover' }, tr('在右栏溯源阅读 →', 'Open in source reader →', lang)))),
      item.verified
        ? NTag({ tone: 'success', children: tr('已机械复核', 'Verified', lang) })
        : item.verificationTrust === 'seat-declared' ? NTag({ tone: 'warning', children: tr('席位自报', 'Seat-declared', lang) }) : null))
}

export function renderConflictDiffCard(c: MemoryConflict, opts: { readonly testIdPrefix: string; readonly busy: boolean; readonly lang: 'zh' | 'en'; readonly armed?: boolean; readonly onAccept: () => void; readonly onKeep: () => void }): ReturnType<typeof ce> {
  const { testIdPrefix, busy, lang, armed = false, onAccept, onKeep } = opts
  return ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `${testIdPrefix}-${c.id}` },
    c.untrusted ? NTag({ tone: 'warning', children: tr('源自外部网页/不可信来源 · 需核对后再采纳', 'Untrusted web provenance — verify before accepting', lang) }) : null,
    NDiffBlock({ path: c.targetFile, oldText: c.existingClaim, newText: c.proposedClaim, lang }),
    ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'flex-end' } },
      NButton({ variant: 'outline', size: 'sm', disabled: busy, 'data-testid': `${testIdPrefix}-keep-${c.id}`, onClick: onKeep, children: tr('保留原样', 'Keep current', lang) }),
      NButton({ variant: 'primary', size: 'sm', disabled: busy, 'data-testid': `${testIdPrefix}-accept-${c.id}`, onClick: onAccept, children: armed ? tr('再次点击确认覆盖', 'Click again to overwrite', lang) : tr('采纳新规矩', 'Accept new', lang) })))
}

export function renderProposalsCard(proposals: readonly MemoryProposalRecord[], opts: { readonly testId: string; readonly busy: boolean; readonly lang: 'zh' | 'en'; readonly onConfirm: (id: string) => void; readonly onDismiss: (id: string) => void }): ReturnType<typeof ce> | null {
  if (proposals.length === 0) return null
  const { testId, busy, lang, onConfirm, onDismiss } = opts
  return ce('div', { className: 'dsha-cab-card', 'data-testid': testId },
    ce('div', { className: 'dsha-sec-hd' }, ce('span', { className: 'dsha-sec-title' }, NIcon('Think', 14), tr(`待确认的新记忆（${String(proposals.length)}）`, `Pending Memories (${String(proposals.length)})`, lang))),
    ce('div', { className: 'dsha-view-stack' }, ...proposals.map(p => ce('div', { key: p.id, className: 'dsha-mem-item' },
      ce('span', { style: { flex: 1, minWidth: 0 } }, p.bullet),
      ce('div', { className: 'dsha-cab-row', style: { flexShrink: 0 } }, NButton({ variant: 'ghost', size: 'sm', disabled: busy, onClick: () => onDismiss(p.id), children: tr('忽略', 'Ignore', lang) }), NButton({ variant: 'primary', size: 'sm', disabled: busy, onClick: () => onConfirm(p.id), children: tr('确认记住', 'Confirm', lang) }))))))
}
