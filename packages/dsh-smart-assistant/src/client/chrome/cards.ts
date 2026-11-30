/** Shared DSH-native UI helpers: memory bullet editing, DiffBlock conflicts, PresentedFileCard deliverables, and panel registration. */
import type { MemoryConflict, MemoryProposalRecord } from 'cabinet-core'
import type { CabinetClientStore, CabinetDeliverableSummary, CabinetStateSnapshot } from '../api'
import type { ClientContext } from './contracts'
import { tr } from './i18n'
import { NButton, NDiffBlock, NFileIcon, NIcon, NTag } from './primitives'
import { createElement as ce } from './runtime'

export const tierBadge = (preset?: string): string => preset === 'cabinet-sealed' ? 'SEALED' : preset === 'cabinet-external' ? 'EXT' : 'COORD'

export function matterStatusInfo(status: string, lang: 'zh' | 'en'): { readonly cls: string; readonly txt: string } {
  if (status === 'opening') return { cls: 'run', txt: tr('立项中…', 'Opening…', lang) }
  if (status === 'delivered' || status === 'done') return { cls: 'ok', txt: tr('✓ 已交付', '✓ Ready', lang) }
  if (status === 'waiting_approval') return { cls: 'warn', txt: tr('待你确认', 'Needs review', lang) }
  if (status === 'turned') return { cls: 'run', txt: tr('对话中', 'In conversation', lang) }
  if (status === 'error') return { cls: 'warn', txt: tr('立项失败', 'Failed', lang) }
  if (status === 'archived') return { cls: '', txt: tr('已归档', 'Archived', lang) }
  return { cls: 'run', txt: tr('执行中', 'Active', lang) }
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

export function registerNavPanel(ctx: ClientContext, opts: { readonly id: string; readonly order: number; readonly label: () => string; readonly icon: unknown; readonly body: unknown; readonly effectLabel: string }): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => {
    const d1 = slots.inject('sidebar.panellist', () => slots.register({ name: 'sidebar.panellist', id: opts.id, order: opts.order, label: opts.label }, opts.icon as never))
    const d2 = slots.inject('main', () => slots.register({ name: 'main', key: opts.id }, opts.body as never))
    return () => { if (typeof d1 === 'function') (d1 as () => void)(); if (typeof d2 === 'function') (d2 as () => void)() }
  }, opts.effectLabel)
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
      item.verified ? NTag({ tone: 'success', children: tr('已机械复核', 'Verified', lang) }) : null))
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
