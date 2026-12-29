/** Pure Source-Linked Reader with narrow right-sidebar dual-tab toggle (`核验结论与事实` ↔ `算术表与原文行号`). */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react'
import { fmtErr, useT } from '../contract/i18n'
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
  const uid = useId()
  const [lang, t] = useT()
  const { reader, wide = false } = props
  const [pane, setPane] = useState<'summary' | 'evidence'>('summary')
  const [compact, setCompact] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const wideView = wide && !compact
  useEffect(() => {
    const onResize = (): void => { setCompact(window.innerWidth < 768) }
    window.addEventListener('resize', onResize)
    return () => { window.removeEventListener('resize', onResize) }
  }, [])
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true })
  }, [reader.dir])
  const resetScroll = (): void => {
    requestAnimationFrame(() => { if (bodyRef.current !== null) bodyRef.current.scrollTop = 0 })
  }
  const selectPane = (next: 'summary' | 'evidence'): void => { setPane(next); resetScroll() }
  const selectFile = (file: string): void => { reader.onSelectFile?.(file); resetScroll() }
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

  const showSummary = wideView || !hasEvidence || pane === 'summary'
  const showEvidence = wideView || (hasEvidence && pane === 'evidence')
  // BUG-709: fail CLOSED — only an explicit host-recomputed receipt may show green trust.
  const isHostVerified = reader.verificationTrust === 'host-recomputed'
  const trustLabel = isHostVerified
    ? reader.verificationHeader ?? t('系统复算结果', 'Deterministic verification')
    : t(
      `幕僚自报（未经系统复算）${reader.verificationTrustReason != null ? ` · ${reader.verificationTrustReason}` : ''}`,
      `Seat-declared, not recomputed by the host${reader.verificationTrustReason != null ? ` · ${reader.verificationTrustReason}` : ''}`,
    )
  const onOpenCite = reader.onOpenCitation
  const onSelFile = reader.onSelectFile

  const tabBtn = (on: boolean, testId: string, onClick: () => void, txt: string, key?: string): ReactElement => (
    <button
      key={key}
      type="button"
      data-testid={testId}
      data-dsha-reader-tab="1"
      id={`${uid}-${testId}`}
      role="tab"
      aria-selected={on}
      aria-controls={`${uid}-dsha-reader-body`}
      tabIndex={on ? 0 : -1}
      className={cls(styles.readerTab, on && styles.on)}
      onClick={onClick}
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        const list = [...(event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
        if (list.length === 0) return
        event.preventDefault()
        const at = list.indexOf(event.currentTarget)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : event.key === 'ArrowRight' ? (at + 1) % list.length : (at - 1 + list.length) % list.length
        const target = list[next]
        if (target !== undefined) target.focus()
      }}
    >
      {txt}
    </button>
  )

  const summaryNodes = showSummary ? (
    <>
      {reader.loading === true ? (
        <div key="loading" className={sharedStyles.viewMuted} role="status" data-testid="dsha-reader-loading">
          {t('正在加载核验内容…', 'Loading deliverable…')}
        </div>
      ) : (!wideView || !hasVerHead) && !isHostVerified ? (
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
              onClick={() => {
                reader.onSelectFact(f.id)
                if (!wideView) {
                  selectPane('evidence')
                  requestAnimationFrame(() => { rootRef.current?.focus({ preventScroll: true }) })
                }
              }}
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
            onOpenCitation: (c: string) => {
              onOpenCite(c)
              if (!wideView) {
                selectPane('evidence')
                requestAnimationFrame(() => { rootRef.current?.focus({ preventScroll: true }) })
              }
            },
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
            className={cls(sharedStyles.readerLabel, isHostVerified ? styles.cOk : styles.cWarn)}
          >
            {trustLabel}
          </div>
          {reader.verificationRows.length > 0 ? (
            <div style={{ overflowX: 'auto' }} tabIndex={0} role="region" aria-label={t('核验结果，可横向滚动', 'Verification results, horizontally scrollable')}>
              <table className={cls(sharedStyles.dataTable, styles.readerTable)}>
                <thead>
                  <tr>
                    <th scope="col">{t('检查项', 'Check')}</th>
                    <th scope="col" className={styles.taR}>{t('结果', 'Result')}</th>
                  </tr>
                </thead>
                <tbody>
                  {reader.verificationRows.map((row, i) => {
                    const rowOk = isHostVerified && row.ok === true
                    const srStatus = rowOk
                      ? t('通过', 'Pass')
                      : row.ok === false
                        ? (isHostVerified ? t('失败', 'Fail') : t('自报未通过（未复算）', 'Declared fail (unverified)'))
                        : (isHostVerified ? t('未判定', 'Unchecked') : t('未复算', 'Unverified'))
                    return (
                      <tr key={String(i)}>
                        <td>{rowOk ? <strong>{row.label}</strong> : row.label}</td>
                        <td className={cls(sharedStyles.readerMono, styles.taR, rowOk && styles.cOk)}>
                          <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }}>{srStatus}</span>
                          {row.value}
                        </td>
                      </tr>
                    )
                  })}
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
          {reader.sourceTruncated === true ? (
            <div className={sharedStyles.viewMuted} data-testid="dsha-reader-src-truncated">
              {t('原文较长，这里只显示截断窗口；请打开原文件查看被省略的内容。', 'The source is long; this is a truncated window. Open the original file for the omitted lines.')}
            </div>
          ) : null}
          <CodePre lines={reader.sourceLines} showLineNo={true} testId="dsha-reader-src-code" />
        </section>
      ) : null}
    </>
  ) : null

  return (
    <div
      data-testid="dsha-source-linked-reader"
      data-dsha-reader="1"
      ref={rootRef}
      className={cls(styles.reader, wideView && styles.readerWide)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className={styles.readerHead}>
        {reader.onBackToChat != null ? (
          <div className={styles.narrowBackRow}>
            <button
              type="button"
              className={styles.narrowBackBtn}
              data-testid="dsha-reader-back-chat"
              onClick={reader.onBackToChat}
            >
              {t('← 返回对话', '← Back to chat')}
            </button>
          </div>
        ) : null}
        <div className={cls(sharedStyles.cabRow, sharedStyles.between, styles.readerHeadTop)}>
          <div className={sharedStyles.cabRow}>
            <strong className={sharedStyles.f14}>{reader.title}</strong>
            {reader.attributionBadge == null ? null : <span className={styles.readerPill}>{reader.attributionBadge}</span>}
          </div>
          {reader.headerExtra ?? null}
        </div>
        {reader.bundleFiles && reader.bundleFiles.length > 1 && onSelFile ? (
          <div className={styles.readerTabs} role="tablist" aria-label={t('文件切换', 'Files')} data-testid="dsha-reader-files">
            {reader.bundleFiles.map(f => tabBtn(f === reader.activeFile, `dsha-reader-file-${f}`, () => { selectFile(f) }, f, f))}
          </div>
        ) : null}
      </div>
      {reader.error != null ? (
        <div className={cls(sharedStyles.cabNotice, sharedStyles.err)} role="alert" data-testid="dsha-reader-error">
          <span>{fmtErr(reader.error, lang)}</span>
          {reader.onRetry != null ? (
            <button type="button" onClick={reader.onRetry}>{t('重试', 'Retry')}</button>
          ) : null}
        </div>
      ) : null}
      {reader.contentTruncated === true ? (
        <div className={sharedStyles.cabNotice} role="status" data-testid="dsha-reader-content-truncated">
          <span>{t('内容已截断：这里只显示前 262,144 字符的预览，请打开原文件查看完整内容。', 'Content truncated: only the first 262,144 characters are shown. Open the original file for the full content.')}</span>
        </div>
      ) : null}
      {!wideView && hasEvidence ? (
        <div className={styles.readerTabs} role="tablist" aria-label={t('阅读器视图', 'Reader views')}>
          {tabBtn(pane === 'summary', 'dsha-reader-tab-summary', () => { selectPane('summary') }, t('核验结论与事实', 'Facts & Conclusions'))}
          {tabBtn(pane === 'evidence', 'dsha-reader-tab-evidence', () => { selectPane('evidence') }, t('算术表与原文行号', 'Verify & Source'))}
        </div>
      ) : null}
      <div
        className={styles.readerBody}
        id={`${uid}-dsha-reader-body`}
        role="tabpanel"
        {...(!wideView && hasEvidence ? { 'aria-labelledby': `${uid}-${pane === 'evidence' ? 'dsha-reader-tab-evidence' : 'dsha-reader-tab-summary'}` } : {})}
        data-dsha-reader-body="1"
        ref={bodyRef}
      >
        {showSummary ? <div className={styles.readerCol} data-dsha-reader-col="1">{summaryNodes}</div> : null}
        {showEvidence ? <div className={styles.readerCol} data-dsha-reader-col="1">{evidenceNodes}</div> : null}
      </div>
    </div>
  )
}
