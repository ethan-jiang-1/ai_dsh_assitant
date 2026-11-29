/** Shared lightweight UI primitives for memory bullet cards and conflict decision diffs. */
import type { MemoryConflict } from 'cabinet-core'
import { tr } from './i18n'
import { createElement as ce } from './runtime'

export function renderInlineBold(text: string): readonly (string | ReturnType<typeof ce>)[] {
  const segs = text.split(/(\*\*[^*]+\*\*)/gu)
  return segs.map((s, i) => (s.startsWith('**') && s.endsWith('**') ? ce('strong', { key: String(i) }, s.slice(2, -2)) : s))
}

export function renderReadableBullets(text: string | undefined, emptyHint: string, maxLines = 16): ReturnType<typeof ce> {
  const lines = (text ?? '').split(/\r?\n/u).map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#') && !l.startsWith('>'))
  if (lines.length === 0) return ce('div', { className: 'dsha-view-muted' }, emptyHint)
  return ce('ul', { className: 'dsha-view-list' }, ...lines.slice(0, maxLines).map((line, i) =>
    ce('li', { key: String(i) }, ...renderInlineBold(line.replace(/^[-*]\s+/u, '')))))
}

export function renderConflictDiffCard(
  c: MemoryConflict,
  opts: {
    readonly testIdPrefix: string
    readonly busy: boolean
    readonly lang: 'zh' | 'en'
    readonly onAccept: () => void
    readonly onKeep: () => void
  },
): ReturnType<typeof ce> {
  const { testIdPrefix, busy, lang, onAccept, onKeep } = opts
  return ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `${testIdPrefix}-${c.id}` },
    c.untrusted
      ? ce('span', { className: 'dsha-cab-tag warn' }, tr('⚠️ 源自外部网页/不可信来源 · 请核对后再采纳', '⚠️ Untrusted web provenance — verify before accepting', lang))
      : null,
    ce('div', { className: 'dsha-cab-diff' },
      ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, tr('现行原规矩', 'Current rule', lang)), ce('div', undefined, c.existingClaim)),
      ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, tr('刚提出的新规矩', 'Proposed update', lang)), ce('div', undefined, c.proposedClaim))),
    ce('div', { className: 'dsha-cab-row' },
      ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, 'data-testid': `${testIdPrefix}-accept-${c.id}`, onClick: onAccept }, tr('采纳新规矩', 'Accept new', lang)),
      ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, 'data-testid': `${testIdPrefix}-keep-${c.id}`, onClick: onKeep }, tr('保留原样', 'Keep current', lang))))
}
