/** Pure Source-Linked Reader with narrow right-sidebar dual-tab toggle (`核验结论与事实` ↔ `算术表与原文行号`). */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { useT } from '../contract/i18n'
import { MarkdownSafe } from '../contract/markdown-safe'
import { cls } from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import styles from './reader.module.css'
import type { V4SourceLinkedReader } from './types'

function CodePre({
  lines,
  showLineNo,
  testId,
}: {
  lines: ReadonlyArray<{ text: string; highlight?: boolean | undefined; lineNo?: number | undefined }>
  showLineNo: boolean
  testId?: string
}): ReactElement {
  return (
    <pre className={styles.readerCode} {...(testId ? { 'data-testid': testId } : {})}>
      {lines.map((l, i) => {
        const content = `${showLineNo && l.lineNo != null ? `L${l.lineNo}: ` : ''}${l.text}`
        const nl = i < lines.length - 1 ? '\n' : ''
        return l.highlight === true ? (
          <span key={String(i)}>
            <span className={styles.readerHl} data-dsha-src-hl="true">{content}</span>
            {nl}
          </span>
        ) : `${content}${nl}`
      })}
    </pre>
  )
}

export function SourceLinkedReader(props: { reader: V4SourceLinkedReader; wide?: boolean }): ReactElement {
  const [, t] = useT()
  const { reader, wide = false } = props
  const [pane, setPane] = useState<'summary' | 'evidence'>('summary')
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const hasVerHead = reader.verificationRows.length > 0 || reader.verificationTrust != null || reader.verificationTrustReason != null
  const hasEvidence = hasVerHead || reader.scriptLines.length > 0 || reader.sourceLines.length > 0

  useEffect(() => {
    setPane('summary')
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }, [reader.dir, reader.title])

  useEffect(() => {
    if (!reader.sourceLines.length) return undefined
    let off = false
    const run = (): void => {
      if (off) return
      const body = bodyRef.current
      if (body !== null) {
        (body.querySelector<HTMLElement>('[data-dsha-src-hl="true"]')
          ?? body.querySelector<HTMLElement>('[data-testid="dsha-reader-src-label"]'))?.scrollIntoView({ block: 'center' })
      }
    }
    if (typeof requestAnimationFrame === 'function') {
      const rafId = requestAnimationFrame(run)
      return () => { off = true; cancelAnimationFrame(rafId) }
    }
    const timer = setTimeout(run, 0)
    return () => { off = true; clearTimeout(timer) }
  }, [reader.dir, reader.sourceTitle, reader.sourceLines, pane])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Escape' || e.defaultPrevented || reader.onClose == null) return
    const el = e.target as HTMLElement | null
    if (el !== null && (el.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/u.test(el.tagName))) return
    reader.onClose()
  }

  const showSummary = wide || !hasEvidence || pane === 'summary'
  const showEvidence = wide || (hasEvidence && pane === 'evidence')
  const trustLabel = reader.verificationTrust === 'seat-declared'
    ? t(
      `席位自报（未经宿主复算）${reader.verificationTrustReason != null ? ` · ${reader.verificationTrustReason}` : ''}`,
      `Seat-declared, not recomputed by the host${reader.verificationTrustReason != null ? ` · ${reader.verificationTrustReason}` : ''}`,
    )
    : reader.verificationHeader ?? t('机械复核结果', 'Deterministic verification')
  const onOpenCite = reader.onOpenCitation
  const onSelFile = reader.onSelectFile

  const tabBtn = (on: boolean, testId: string, onClick: () => void, txt: string, key?: string): ReactElement => (
    <button
      key={key}
      type="button"
      data-testid={testId}
      data-dsha-reader-tab="1"
      role="tab"
      aria-selected={on}
      className={cls(styles.readerTab, on && styles.on)}
      onClick={onClick}
    >
      {txt}
    </button>
  )

  const summaryNodes = showSummary ? (
    <>
      {!wide && reader.verificationTrust === 'seat-declared' ? (
        <div
          key="trust-warn"
          data-testid="dsha-reader-trust-warn"
          className={cls(sharedStyles.readerLabel, styles.cWarn, styles.mb6)}
        >
          {trustLabel}
        </div>
      ) : null}
      {reader.facts.length > 0 ? (
        <section key="facts">
          <div className={sharedStyles.readerLabel}>
            {reader.facts.some(f => f.citation != null)
              ? t('事实（点击查看原文出处）', 'Facts (click to inspect source)')
              : t('事实', 'Facts')}
          </div>
          {reader.facts.map(f => (f.citation != null ? (
            <button
              key={f.id}
              type="button"
              data-testid={`dsha-reader-fact-${f.id}`}
              className={cls(styles.readerItem, f.active && styles.linked)}
              onClick={() => { reader.onSelectFact(f.id); if (!wide) setPane('evidence') }}
            >
              {f.text}
              <span className={styles.readerCite}>{f.citation}</span>
            </button>
          ) : (
            <div
              key={f.id}
              className={styles.readerItem}
              data-testid={`dsha-reader-fact-${f.id}`}
              style={{ cursor: 'default' }}
            >
              {f.text}
            </div>
          )))}
        </section>
      ) : null}
      {reader.assumptions.length > 0 ? (
        <section key="assump">
          <div className={sharedStyles.readerLabel}>{t('假设', 'Assumptions')}</div>
          {reader.assumptions.map((item, i) => (
            <div key={`a:${i}`} className={cls(styles.readerItem, styles.curDef)}>{item}</div>
          ))}
        </section>
      ) : null}
      {reader.recommendations.length > 0 ? (
        <section key="rec">
          <div className={sharedStyles.readerLabel}>{t('建议', 'Recommendations')}</div>
          {reader.recommendations.map((item, i) => (
            <div key={`r:${i}`} className={cls(styles.readerItem, styles.curRec)}>{item}</div>
          ))}
        </section>
      ) : null}
      {reader.fallbackMarkdown != null ? (
        <MarkdownSafe
          key="md"
          content={reader.fallbackMarkdown}
          {...(onOpenCite == null ? {} : {
            onOpenCitation: (c: string) => { onOpenCite(c); if (!wide) setPane('evidence') },
          })}
        />
      ) : null}
    </>
  ) : null

  const evidenceNodes = showEvidence ? (
    <>
      {hasVerHead ? (
        <section key="ver">
          <div
            data-testid="dsha-reader-verification-head"
            className={cls(sharedStyles.readerLabel, reader.verificationTrust === 'seat-declared' ? styles.cWarn : styles.cOk)}
          >
            {trustLabel}
          </div>
          {reader.verificationRows.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table className={cls(sharedStyles.dataTable, styles.readerTable)}>
                <tbody>
                  {reader.verificationRows.map((row, i) => (
                    <tr key={String(i)}>
                      <td>{row.ok === true ? <strong>{row.label}</strong> : row.label}</td>
                      <td className={cls(sharedStyles.readerMono, styles.taR, row.ok === true && styles.cOk)}>{row.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
      {reader.scriptLines.length > 0 ? (
        <section key="scr">
          <div className={sharedStyles.readerLabel}>{reader.scriptTitle ?? t('核验脚本', 'Verification script')}</div>
          <CodePre lines={reader.scriptLines} showLineNo={false} />
        </section>
      ) : null}
      {reader.sourceLines.length > 0 ? (
        <section key="src">
          <div className={sharedStyles.readerLabel} data-testid="dsha-reader-src-label">
            {reader.sourceTitle ?? t('原文片段', 'Source excerpt')}
          </div>
          <CodePre lines={reader.sourceLines} showLineNo={true} testId="dsha-reader-src-code" />
        </section>
      ) : null}
    </>
  ) : null

  return (
    <div
      data-testid="dsha-source-linked-reader"
      data-dsha-reader="1"
      className={cls(styles.reader, wide && styles.readerWide)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className={styles.readerHead}>
        <div className={sharedStyles.cabRow}>
          <strong className={sharedStyles.f14}>{reader.title}</strong>
          {reader.attributionBadge == null ? null : <span className={styles.readerPill}>{reader.attributionBadge}</span>}
        </div>
        {reader.bundleFiles && reader.bundleFiles.length > 1 && onSelFile ? (
          <div className={styles.readerTabs} role="tablist" data-testid="dsha-reader-files">
            {reader.bundleFiles.map(f => tabBtn(f === reader.activeFile, `dsha-reader-file-${f}`, () => { onSelFile(f) }, f, f))}
          </div>
        ) : null}
      </div>
      {!wide && hasEvidence ? (
        <div className={styles.readerTabs} role="tablist">
          {tabBtn(pane === 'summary', 'dsha-reader-tab-summary', () => { setPane('summary') }, t('核验结论与事实', 'Facts & Conclusions'))}
          {tabBtn(pane === 'evidence', 'dsha-reader-tab-evidence', () => { setPane('evidence') }, t('算术表与原文行号', 'Verify & Source'))}
        </div>
      ) : null}
      <div className={styles.readerBody} data-dsha-reader-body="1" ref={bodyRef}>
        {showSummary ? <div className={styles.readerCol} data-dsha-reader-col="1">{summaryNodes}</div> : null}
        {showEvidence ? <div className={styles.readerCol} data-dsha-reader-col="1">{evidenceNodes}</div> : null}
      </div>
    </div>
  )
}
