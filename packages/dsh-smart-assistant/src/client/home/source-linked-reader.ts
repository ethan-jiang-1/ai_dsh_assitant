/** Pure Source-Linked Reader with narrow right-sidebar dual-tab toggle (`核验结论与事实` ↔ `算术表与原文行号`). */
import { useT } from '../chrome/i18n'
import { dv, hBtn, sc, st, tid } from '../chrome/primitives'
import { createElement as ce, reactSurface, type El } from '../chrome/runtime'
import { MarkdownSafe } from '../chrome/markdown-safe'
import type { V4SourceLinkedReader } from './types'

const renderCodePre = (
  lines: ReadonlyArray<{ text: string; highlight?: boolean | undefined; lineNo?: number | undefined }>,
  showLineNo: boolean,
  testId?: string,
) =>
  ce('pre', { className: 'dsha-reader-code', ...(testId ? { 'data-testid': testId } : {}) }, ...lines.map((l, i) => {
    const content = `${showLineNo && l.lineNo != null ? `L${l.lineNo}: ` : ''}${l.text}`, nl = i < lines.length - 1 ? '\n' : ''
    return l.highlight === true ? ce('span', { key: String(i) }, ce('span', { className: 'dsha-reader-hl' }, content), nl) : `${content}${nl}`
  }))
export function SourceLinkedReader(props: { reader: V4SourceLinkedReader; wide?: boolean }): El {
  const [, t] = useT(), { reader, wide = false } = props, { useEffect, useRef, useState } = reactSurface()
  const [pane, setPane] = useState<'summary' | 'evidence'>('summary'), bodyRef = useRef<HTMLDivElement | null>(null)
  const hasVerHead = reader.verificationRows.length > 0 || reader.verificationTrust != null || reader.verificationTrustReason != null
  const hasEvidence = hasVerHead || reader.scriptLines.length > 0 || reader.sourceLines.length > 0
  useEffect(() => { setPane('summary'); if (bodyRef.current) bodyRef.current.scrollTop = 0 }, [reader.dir, reader.title])
  useEffect(() => {
    if (!reader.sourceLines.length) return undefined
    let off = false
    const run = (): void => { if (off) return
      const body = bodyRef.current
      if (body !== null) (body.querySelector<HTMLElement>('.dsha-reader-hl') ?? body.querySelector<HTMLElement>('[data-testid="dsha-reader-src-label"]'))?.scrollIntoView({ block: 'center' }) }
    const id = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (setTimeout(run, 0) as unknown as number)
    return () => { off = true; if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id) }
  }, [reader.dir, reader.sourceTitle, reader.sourceLines, pane])

  const onKeyDown = (e: { key: string; defaultPrevented: boolean; target: EventTarget | null }): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || reader.onClose == null) return
    const el = e.target as HTMLElement | null
    if (el !== null && (el.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/u.test(el.tagName))) return
    reader.onClose()
  }

  const showSummary = wide || !hasEvidence || pane === 'summary'
  const showEvidence = wide || (hasEvidence && pane === 'evidence')
  const trustLabel = reader.verificationTrust === 'seat-declared'
    ? t(`席位自报（未经宿主复算）${reader.verificationTrustReason != null ? ` · ${reader.verificationTrustReason}` : ''}`,
      `Seat-declared, not recomputed by the host${reader.verificationTrustReason != null ? ` · ${reader.verificationTrustReason}` : ''}`)
    : reader.verificationHeader ?? t('机械复核结果', 'Deterministic verification')
  const onOpenCite = reader.onOpenCitation
  const onSelFile = reader.onSelectFile
  const lbl = (txt: string, extra?: Record<string, unknown>) => ce('div', { className: 'dsha-reader-label', ...extra }, txt)
  const sec = (key: string, ...kids: unknown[]) => ce('section', { key }, ...(kids as never[]))
  const tabBtn = (on: boolean, testId: string, onClick: () => void, txt: string, key?: string) =>
    hBtn(tid(testId, { ...(key ? { key } : {}), role: 'tab', 'aria-selected': on, className: `dsha-reader-tab${on ? ' on' : ''}`, onClick }), txt)
  const noteSec = (key: string, pfx: string, title: string, cls: string, list: readonly string[]) =>
    list.length > 0 ? sec(key, lbl(title), ...list.map((item, i) => ce('div', { key: `${pfx}:${i}`, className: cls }, item))) : null
  const summaryNodes = showSummary ? [
    !wide && reader.verificationTrust === 'seat-declared' ? lbl(trustLabel, tid('dsha-reader-trust-warn', { key: 'trust-warn', className: 'dsha-reader-label dsha-c-warn dsha-mb6' })) : null,
    reader.facts.length > 0 ? sec('facts',
      lbl(reader.facts.some(f => f.citation != null) ? t('事实（点击查看原文出处）', 'Facts (click to inspect source)') : t('事实', 'Facts')),
      ...reader.facts.map(f => (f.citation != null
        ? hBtn(tid(`dsha-reader-fact-${f.id}`, {
          key: f.id, className: `dsha-reader-item${f.active ? ' linked' : ''}`,
          onClick: () => { reader.onSelectFact(f.id); if (!wide) setPane('evidence') },
        }), f.text, sc('dsha-reader-cite', f.citation))
        : ce('div', { key: f.id, className: 'dsha-reader-item', 'data-testid': `dsha-reader-fact-${f.id}`, style: { cursor: 'default' } }, f.text)))) : null,
    noteSec('assump', 'a', t('假设', 'Assumptions'), 'dsha-reader-item dsha-cur-def', reader.assumptions),
    noteSec('rec', 'r', t('建议', 'Recommendations'), 'dsha-reader-item dsha-cur-rec', reader.recommendations),
    reader.fallbackMarkdown != null
      ? ce(MarkdownSafe, { key: 'md', content: reader.fallbackMarkdown,
        ...(onOpenCite == null ? {} : { onOpenCitation: (c: string) => { onOpenCite(c); if (!wide) setPane('evidence') } }) }) : null,
  ] : []
  const evidenceNodes = showEvidence ? [
    hasVerHead ? sec('ver',
      lbl(trustLabel, tid('dsha-reader-verification-head', { className: `dsha-reader-label ${reader.verificationTrust === 'seat-declared' ? 'dsha-c-warn' : 'dsha-c-ok'}` })),
      reader.verificationRows.length > 0
        ? ce('div', { style: { overflowX: 'auto' } },
          ce('table', { className: 'dsha-reader-table' }, ce('tbody', undefined, ...reader.verificationRows.map((row, i) => ce('tr', { key: String(i) },
            ce('td', undefined, row.ok === true ? st(row.label) : row.label),
            ce('td', { className: `dsha-reader-mono dsha-ta-r${row.ok === true ? ' dsha-c-ok' : ''}` }, row.value)))))) : null) : null,
    reader.scriptLines.length > 0 ? sec('scr', lbl(reader.scriptTitle ?? t('核验脚本', 'Verification script')), renderCodePre(reader.scriptLines, false)) : null,
    reader.sourceLines.length > 0
      ? sec('src', lbl(reader.sourceTitle ?? t('原文片段', 'Source excerpt'), tid('dsha-reader-src-label')),
        renderCodePre(reader.sourceLines, true, 'dsha-reader-src-code')) : null,
  ] : []

  return ce('div', tid('dsha-source-linked-reader', { className: `dsha-reader${wide ? ' dsha-reader-wide' : ''}`, tabIndex: -1, onKeyDown }),
    dv('dsha-reader-head',
      dv('dsha-cab-row', ce('strong', { className: 'dsha-f14' }, reader.title),
        reader.attributionBadge == null ? null : sc('dsha-reader-pill', reader.attributionBadge)),
      reader.bundleFiles && reader.bundleFiles.length > 1 && onSelFile ? ce('div', { className: 'dsha-reader-tabs', role: 'tablist', 'data-testid': 'dsha-reader-files' },
        ...reader.bundleFiles.map(f => tabBtn(f === reader.activeFile, `dsha-reader-file-${f}`, () =>{  onSelFile(f) }, f, f))) : null),
    !wide && hasEvidence ? ce('div', { className: 'dsha-reader-tabs', role: 'tablist' },
      tabBtn(pane === 'summary', 'dsha-reader-tab-summary', () =>{  setPane('summary') }, t('核验结论与事实', 'Facts & Conclusions')),
      tabBtn(pane === 'evidence', 'dsha-reader-tab-evidence', () =>{  setPane('evidence') }, t('算术表与原文行号', 'Verify & Source'))) : null,
    ce('div', { className: 'dsha-reader-body', ref: bodyRef },
      showSummary ? dv('dsha-reader-col', ...summaryNodes) : null,
      showEvidence ? dv('dsha-reader-col', ...evidenceNodes) : null))
}
