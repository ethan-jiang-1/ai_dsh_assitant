/** Shared lightweight UI primitives for memory cards, conflict diffs, tier/status badges, and panel registration. */
import type { MemoryConflict, MemoryProposalRecord } from 'cabinet-core'
import type { CabinetClientStore, CabinetStateSnapshot } from '../api'
import type { ClientContext } from './contracts'
import { tr } from './i18n'
import { createElement as ce } from './runtime'

export const tierBadge = (preset?: string): string => preset === 'cabinet-sealed' ? 'SEALED' : preset === 'cabinet-external' ? 'EXT' : 'COORD'

export function matterStatusInfo(status: string, lang: 'zh' | 'en'): { readonly cls: string; readonly txt: string } {
  if (status === 'opening') return { cls: 'run', txt: tr('立项中…', 'Opening…', lang) }
  // `done` is the pre-V2.1 legacy value for `delivered` (read-migrated on load; raw logs may still show it)
  if (status === 'delivered' || status === 'done') return { cls: 'ok', txt: tr('✓ 已交付', '✓ Ready', lang) }
  if (status === 'waiting_approval') return { cls: 'warn', txt: tr('⚠ 待你确认', '⚠ Needs review', lang) }
  if (status === 'turned') return { cls: 'run', txt: tr('◉ 对话中', '◉ In conversation', lang) }
  if (status === 'error') return { cls: 'warn', txt: tr('立项失败', 'Failed', lang) }
  if (status === 'archived') return { cls: '', txt: tr('已归档', 'Archived', lang) }
  return { cls: 'run', txt: tr('◉ 执行中', '◉ Active', lang) }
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

export function registerNavPanel(
  ctx: ClientContext,
  opts: { readonly id: string; readonly order: number; readonly label: () => string; readonly icon: unknown; readonly body: unknown; readonly effectLabel: string },
): void {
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

export function renderReadableBullets(text: string | undefined, emptyHint: string, maxLines = 16): ReturnType<typeof ce> {
  const lines = (text ?? '').split(/\r?\n/u).map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#') && !l.startsWith('>'))
  if (lines.length === 0) return ce('div', { className: 'dsha-view-muted' }, emptyHint)
  return ce('ul', { className: 'dsha-view-list' }, ...lines.slice(0, maxLines).map((line, i) =>
    ce('li', { key: String(i) }, ...renderInlineBold(line.replace(/^[-*]\s+/u, '')))))
}

export function renderConflictDiffCard(
  c: MemoryConflict,
  opts: { readonly testIdPrefix: string; readonly busy: boolean; readonly lang: 'zh' | 'en'; readonly onAccept: () => void; readonly onKeep: () => void },
): ReturnType<typeof ce> {
  const { testIdPrefix, busy, lang, onAccept, onKeep } = opts
  return ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `${testIdPrefix}-${c.id}` },
    c.untrusted ? ce('span', { className: 'dsha-cab-tag warn' }, tr('⚠️ 源自外部网页/不可信来源 · 请核对后再采纳', '⚠️ Untrusted web provenance — verify before accepting', lang)) : null,
    ce('div', { className: 'dsha-cab-diff' },
      ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, tr('现行原规矩', 'Current rule', lang)), ce('div', undefined, c.existingClaim)),
      ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, tr('刚提出的新规矩', 'Proposed update', lang)), ce('div', undefined, c.proposedClaim))),
    ce('div', { className: 'dsha-cab-row' },
      ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, 'data-testid': `${testIdPrefix}-accept-${c.id}`, onClick: onAccept }, tr('采纳新规矩', 'Accept new', lang)),
      ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, 'data-testid': `${testIdPrefix}-keep-${c.id}`, onClick: onKeep }, tr('保留原样', 'Keep current', lang))))
}

export function renderProposalsCard(
  proposals: readonly MemoryProposalRecord[],
  opts: { readonly testId: string; readonly busy: boolean; readonly lang: 'zh' | 'en'; readonly onConfirm: (id: string) => void; readonly onDismiss: (id: string) => void },
): ReturnType<typeof ce> | null {
  if (proposals.length === 0) return null
  const { testId, busy, lang, onConfirm, onDismiss } = opts
  return ce('div', { className: 'dsha-cab-card', 'data-testid': testId },
    ce('strong', undefined, tr(`💡 待确认的新记忆（${String(proposals.length)}）`, `💡 Pending Memories (${String(proposals.length)})`, lang)),
    ce('div', { className: 'dsha-view-stack' }, ...proposals.map(p =>
      ce('div', { key: p.id, className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
        ce('span', undefined, p.bullet),
        ce('div', { className: 'dsha-cab-row' },
          ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, onClick: () => onConfirm(p.id) }, tr('确认记住', 'Confirm', lang)),
          ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => onDismiss(p.id) }, tr('忽略', 'Ignore', lang)))))))
}
