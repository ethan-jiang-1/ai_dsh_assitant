/** Pure Source-Linked Reader with narrow right-sidebar dual-tab toggle (`核验结论与事实` ↔ `算术表与原文行号`). */
import { tr, useProductLang } from '../chrome/i18n'
import { createElement as ce, reactSurface } from '../chrome/runtime'
import { MarkdownSafe } from '../hub/markdown-safe'
import type { V4SourceLinkedReader } from './types'

const renderCodePre = (lines: ReadonlyArray<{ readonly text: string; readonly highlight?: boolean | undefined; readonly lineNo?: number | undefined }>, showLineNo: boolean, testId?: string) =>
  ce('pre', { className: 'dsha-reader-code', ...(testId ? { 'data-testid': testId } : {}) }, ...lines.map((l, i) => {
    const content = `${showLineNo && l.lineNo !== undefined ? `L${String(l.lineNo)}: ` : ''}${l.text}`, nl = i < lines.length - 1 ? '\n' : ''
    return l.highlight === true ? ce('span', { key: String(i) }, ce('span', { className: 'dsha-reader-hl' }, content), nl) : `${content}${nl}`
  }))
export function SourceLinkedReader(props: { readonly reader: V4SourceLinkedReader; readonly wide?: boolean }): ReturnType<typeof ce> {
  const lang = useProductLang(), { reader, wide = false } = props, { useEffect, useRef, useState } = reactSurface()
  const [pane, setPane] = useState<'summary' | 'evidence'>('summary'), bodyRef = useRef<HTMLDivElement | null>(null)
  const hasVerHead = reader.verificationRows.length > 0 || reader.verificationTrust !== undefined || reader.verificationTrustReason !== undefined
  const hasEvidence = hasVerHead || reader.scriptLines.length > 0 || reader.sourceLines.length > 0
  useEffect(() => { setPane('summary'); if (bodyRef.current) bodyRef.current.scrollTop = 0 }, [reader.dir, reader.title])
  useEffect(() => {
    if (reader.sourceLines.length === 0) return undefined
    let off = false
    const run = (): void => { if (off) return; const body = bodyRef.current; if (body !== null) (body.querySelector<HTMLElement>('.dsha-reader-hl') ?? body.querySelector<HTMLElement>('[data-testid="dsha-reader-src-label"]'))?.scrollIntoView?.({ block: 'center' }) }
    const id = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (setTimeout(run, 0) as unknown as number)
    return () => { off = true; if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id) }
  }, [reader.dir, reader.sourceTitle, reader.sourceLines, pane])

  const onKeyDown = (e: { key: string; defaultPrevented: boolean; target: EventTarget | null }): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || reader.onClose === undefined) return
    const el = e.target as HTMLElement | null
    if (el !== null && (el.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/u.test(el.tagName))) return
    reader.onClose()
  }

  const showSummary = wide || !hasEvidence || pane === 'summary'
  const showEvidence = wide || (hasEvidence && pane === 'evidence')
  const trustLabel = reader.verificationTrust === 'seat-declared'
    ? tr(`席位自报（未经宿主复算）${reader.verificationTrustReason !== undefined ? ` · ${reader.verificationTrustReason}` : ''}`, `Seat-declared, not recomputed by the host${reader.verificationTrustReason !== undefined ? ` · ${reader.verificationTrustReason}` : ''}`, lang)
    : reader.verificationHeader ?? tr('机械复核结果', 'Deterministic verification', lang)
  const summaryNodes = showSummary ? [
    !wide && reader.verificationTrust === 'seat-declared' ? ce('div', { key: 'trust-warn', className: 'dsha-reader-label', 'data-testid': 'dsha-reader-trust-warn', style: { color: 'var(--dsha-warn)', marginBottom: '6px' } }, trustLabel) : null,
    reader.facts.length > 0 ? ce('section', { key: 'facts' },
      ce('div', { className: 'dsha-reader-label' }, tr('事实（点击查看原文出处）', 'Facts (click to inspect source)', lang)),
      ...reader.facts.map(f => ce('button', {
        key: f.id, type: 'button', className: `dsha-reader-item${f.active ? ' linked' : ''}`, 'data-testid': `dsha-reader-fact-${f.id}`,
        onClick: () => { reader.onSelectFact(f.id); if (!wide && f.citation !== undefined) setPane('evidence') },
      }, f.text, f.citation === undefined ? null : ce('span', { className: 'dsha-reader-cite' }, f.citation)))) : null,
    reader.assumptions.length > 0 ? ce('section', { key: 'assump' },
      ce('div', { className: 'dsha-reader-label' }, tr('假设', 'Assumptions', lang)),
      ...reader.assumptions.map((item, i) => ce('div', { key: `a:${String(i)}`, className: 'dsha-reader-item', style: { cursor: 'default' } }, item))) : null,
    reader.recommendations.length > 0 ? ce('section', { key: 'rec' },
      ce('div', { className: 'dsha-reader-label' }, tr('建议', 'Recommendations', lang)),
      ...reader.recommendations.map((item, i) => ce('div', { key: `r:${String(i)}`, className: 'dsha-reader-item', style: { cursor: 'default', background: 'var(--dsha-accent-tint)' } }, item))) : null,
    reader.fallbackMarkdown !== undefined ? ce(MarkdownSafe, { key: 'md', content: reader.fallbackMarkdown, ...(reader.onOpenCitation === undefined ? {} : { onOpenCitation: (c: string) => { reader.onOpenCitation!(c); if (!wide) setPane('evidence') } }) }) : null,
  ] : []
  const evidenceNodes = showEvidence ? [
    hasVerHead ? ce('section', { key: 'ver' },
      // BUG-116/394: green label only when host re-derived; still show degraded banner when rows are empty.
      ce('div', { className: 'dsha-reader-label', 'data-testid': 'dsha-reader-verification-head', style: { color: reader.verificationTrust === 'seat-declared' ? 'var(--dsha-warn)' : 'var(--dsha-success)' } }, trustLabel),
      reader.verificationRows.length > 0 ? ce('div', { style: { overflowX: 'auto' } }, ce('table', { className: 'dsha-reader-table' }, ce('tbody', undefined, ...reader.verificationRows.map((row, i) => ce('tr', { key: String(i) },
        ce('td', undefined, row.ok === true ? ce('strong', undefined, row.label) : row.label),
        ce('td', { className: 'dsha-reader-mono', style: { textAlign: 'right', ...(row.ok === true ? { color: 'var(--dsha-success)' } : {}) } }, row.value)))))) : null) : null,
    reader.scriptLines.length > 0 ? ce('section', { key: 'scr' }, ce('div', { className: 'dsha-reader-label' }, reader.scriptTitle ?? tr('核验脚本', 'Verification script', lang)), renderCodePre(reader.scriptLines, false)) : null,
    reader.sourceLines.length > 0 ? ce('section', { key: 'src' }, ce('div', { className: 'dsha-reader-label', 'data-testid': 'dsha-reader-src-label' }, reader.sourceTitle ?? tr('原文片段', 'Source excerpt', lang)), renderCodePre(reader.sourceLines, true, 'dsha-reader-src-code')) : null,
  ] : []

  return ce('div', { className: `dsha-reader${wide ? ' dsha-reader-wide' : ''}`, 'data-testid': 'dsha-source-linked-reader', tabIndex: -1, onKeyDown },
    ce('div', { className: 'dsha-reader-head' },
      ce('div', { className: 'dsha-cab-row' },
        ce('strong', { style: { fontSize: '14px' } }, reader.title),
        reader.attributionBadge === undefined ? null : ce('span', { className: 'dsha-reader-pill' }, reader.attributionBadge)),
      reader.bundleFiles && reader.bundleFiles.length > 1 && reader.onSelectFile ? ce('div', { className: 'dsha-reader-tabs', role: 'tablist', 'data-testid': 'dsha-reader-files' },
        ...reader.bundleFiles.map(f => ce('button', { key: f, type: 'button', role: 'tab', 'aria-selected': f === reader.activeFile, className: `dsha-reader-tab${f === reader.activeFile ? ' on' : ''}`, 'data-testid': `dsha-reader-file-${f}`, onClick: () => reader.onSelectFile!(f) }, f))) : null),
    !wide && hasEvidence ? ce('div', { className: 'dsha-reader-tabs', role: 'tablist' },
      ce('button', { type: 'button', role: 'tab', 'aria-selected': pane === 'summary', className: `dsha-reader-tab${pane === 'summary' ? ' on' : ''}`, 'data-testid': 'dsha-reader-tab-summary', onClick: () => setPane('summary') }, tr('核验结论与事实', 'Facts & Conclusions', lang)),
      ce('button', { type: 'button', role: 'tab', 'aria-selected': pane === 'evidence', className: `dsha-reader-tab${pane === 'evidence' ? ' on' : ''}`, 'data-testid': 'dsha-reader-tab-evidence', onClick: () => setPane('evidence') }, tr('算术表与原文行号', 'Verify & Source', lang))) : null,
    ce('div', { className: 'dsha-reader-body', ref: bodyRef },
      showSummary ? ce('div', { className: 'dsha-reader-col' }, ...summaryNodes) : null,
      showEvidence ? ce('div', { className: 'dsha-reader-col' }, ...evidenceNodes) : null))
}
