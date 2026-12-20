/**
 * BUG-614 — the bottom band of the read-only companion views (`进展与成果` / `TA 记得的`).
 *
 * The native composer seat belongs to the *session*, not to a conversation lens
 * (`ui-conversation` renders it beside `<Views/>`), so a read-only reference page used to
 * carry a live chat input whose turns landed on the `Chat` lens the reader was not looking
 * at. `theme-surface.css` hides the seat while one of our views is the active lens; this
 * footer owns that band instead: what the page is, one honest way back to the conversation,
 * and Stop while a turn is running (the seat used to carry that control too).
 * @module dsh-smart-assistant/client/conversation/view-footer
 */
import { useEffect, useState, type ReactElement } from 'react'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, useT } from '../contract/i18n'
import { cls, showCabinetToast, smBtn, useBusyLock } from '../contract/primitives'
import type { UseSessionsHook, UseSessionStatusHook, UseWorkspacesHook } from '../contract/role-projection'
import { readOptionalService } from '../contract/runtime'
import styles from './conversation.module.css'

/** Props a companion view receives from its native `conversation.view` registration. */
export interface CompanionViewProps {
  readonly sessionId?: string | undefined
  readonly useSessions?: UseSessionsHook | undefined
  readonly useSessionStatus?: UseSessionStatusHook | undefined
  readonly useWorkspaces?: UseWorkspacesHook | undefined
}

export interface ViewFooterProps {
  readonly ctx: ClientContext
  readonly sessionId?: string | undefined
}

/** Subscribe to the native session status face, mirroring `composer-controls`' reader. */
function useSessionRunning(ctx: ClientContext, sessionId: string | undefined): boolean {
  const [running, setRunning] = useState(false)
  useEffect(() => {
    if (sessionId == null || sessionId === '') { setRunning(false); return undefined }
    const sessions = readOptionalService(ctx, 'sessions')
    let stopFace: (() => void) | undefined
    let faceBound = false
    const read = (): void => {
      const face = sessions?.binding?.(sessionId)?.session?.projections?.faceOf?.('status')
      if (face != null && !faceBound) { faceBound = true; stopFace = face.subscribe(read) }
      const fallback = sessions?.list?.getSnapshot().projectionsBySession?.[sessionId]?.values?.status
      const snap = (face?.getSnapshot() ?? fallback) as { running?: boolean } | undefined
      setRunning(snap?.running === true)
    }
    read()
    const stopList = sessions?.list?.subscribe?.(read)
    return () => { stopFace?.(); stopList?.() }
  }, [ctx, sessionId])
  return running
}

/**
 * The band that replaces the hidden composer seat on read-only companion views.
 * @param props - Client context and the bound session.
 * @returns the sticky footer element.
 */
export function ViewFooter({ ctx, sessionId }: ViewFooterProps): ReactElement {
  const [lang, t] = useT()
  const running = useSessionRunning(ctx, sessionId)
  const [busy, lock] = useBusyLock()
  const [notice, setNotice] = useState<string>()

  const back = (): void => {
    // DSH 0.3.0's view-scoped `openView` only accepts focus requests and ignores
    // views without an `accepts` list (Chat is one). The shell's own Chat tab is
    // the reliable way back; fixed Chat is always the first visible tab.
    if (typeof document === 'undefined') return
    document.querySelector<HTMLElement>('[data-conversation-tabs] [role="tab"]')?.click()
  }

  const stop = (): void => {
    lock(async () => {
      const face = sessionId == null ? undefined : readOptionalService(ctx, 'sessions')?.binding?.(sessionId)?.session
      try {
        if (sessionId == null || face?.cancel == null) throw new Error(t('当前会话无法从这里停止。', 'This session cannot be stopped from here.'))
        const result = await face.cancel()
        if (!result.ok) throw new Error(result.error?.message ?? result.error?.code ?? 'cancel failed')
        setNotice(undefined)
      } catch (err: unknown) {
        const text = fmtErr(err, lang)
        setNotice(text)
        showCabinetToast(text, { tone: 'warning', holdMs: 3600 })
      }
    })
  }

  return (
    <div
      className={styles.viewFooter}
      data-testid="dsha-view-footer"
      {...(running ? { 'data-running': '1' } : {})}
      {...(busy ? { 'data-busy': '1' } : {})}
    >
      <span className={cls(styles.viewFooterNote, running ? styles.viewFooterRunning : undefined)}>
        {running
          ? t('「对话」正在处理这一轮 · 本页只读', 'A turn is running in Chat · this page stays read-only')
          : t('只读参考页 · 输入与执行都在「对话」', 'Read-only reference · typing and running happen in Chat')}
      </span>
      {notice != null ? <span className={styles.viewFooterErr} role="alert">{notice}</span> : null}
      <span className={styles.viewFooterActions}>
        {running
          ? <span data-testid="dsha-view-footer-stop">{smBtn('ghost', t('停止这一轮', 'Stop this turn'), stop, { disabled: busy })}</span>
          : null}
        <span data-testid="dsha-view-footer-back">{smBtn('primary', t('回到对话继续 ▸', 'Back to Chat ▸'), back)}</span>
      </span>
    </div>
  )
}
