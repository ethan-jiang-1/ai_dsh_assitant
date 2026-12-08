/**
 * Browser-safe reader route encoding, workspace session focus, and P1-2 right-sidebar navigation helpers.
 * @module dsh-smart-assistant/client/contract/navigation
 */
import type { DispatchRecord } from 'cabinet-core/types'
import { findPrimarySeat, type CabinetClientStore } from './api'
import type { ClientContext } from './contracts'
import { currentProductLang, fmtErr, tr } from './i18n'
import { CABINET_GUIDE_ID, CABINET_READER_ID, CABINET_READER_KIND, RESOURCE_PREFIX } from './ids'
import { showCabinetToast, toastWarn } from './primitives'
import { mountedSid } from './runtime'

export { CABINET_GUIDE_ID, CABINET_READER_ID, CABINET_READER_KIND, RESOURCE_PREFIX }
export interface ReaderOpenParams { dir: string; title?: string; authorLabel?: string }
export interface ReaderTargetRef { dir: string; title: string; authorLabel?: string }

export const encodeReaderResource = (p: ReaderOpenParams): string => {
  const q = new URLSearchParams({ ...(p.title ? { title: p.title } : {}), ...(p.authorLabel ? { author: p.authorLabel } : {}) }).toString()
  return `${RESOURCE_PREFIX}${encodeURIComponent(p.dir)}${q ? `?${q}` : ''}`
}

export function decodeReaderResource(addr: string): ReaderTargetRef | undefined {
  if (!addr.startsWith(RESOURCE_PREFIX)) return undefined
  const body = addr.slice(RESOURCE_PREFIX.length)
  const qIdx = body.indexOf('?')
  const rawDir = qIdx >= 0 ? body.slice(0, qIdx) : body
  let dir = rawDir
  try { dir = decodeURIComponent(rawDir) } catch { /* literal */ }
  if (!dir) return undefined
  const qs = qIdx >= 0 ? new URLSearchParams(body.slice(qIdx + 1)) : undefined
  const author = qs?.get('author') ?? undefined
  return { dir, title: qs?.get('title') ?? (dir.split('/').pop() || dir), ...(author ? { authorLabel: author } : {}) }
}

export const safeOpenSession = (ctx: ClientContext, sessionId: string | undefined, lang: 'zh' | 'en' = currentProductLang()): boolean => {
  if (sessionId == null) return false
  try {
    const ret = ctx.uiWorkspace?.openSession(sessionId)
    if (ret != null) void Promise.resolve(ret).catch((e: unknown) => { toastWarn(fmtErr(e, lang)) })
    return true
  } catch (err: unknown) {
    toastWarn(fmtErr(err, lang))
    return false
  }
}

export const openSessionAndClose = (ctx: ClientContext, sessionId?: string): void => {
  if (safeOpenSession(ctx, sessionId)) ctx.layout?.selectPanel(null)
}

export function openPrimaryAssistant(ctx: ClientContext, store: CabinetClientStore): boolean {
  const primary = findPrimarySeat(store.getSnapshot())
  if (primary == null) return false
  if (primary.currentSessionId != null) {
    try { openSessionAndClose(ctx, primary.currentSessionId); return true } catch { /* fall through */ }
  }
  void store.openSeatDirect(primary.id).then((sid) => { openSessionAndClose(ctx, sid) }).catch(() => {})
  return true
}

export const openSchedulesPanel = (ctx: ClientContext): void => {
  try { ctx.layout?.selectPanel('schedules') } catch { /* optional */ }
}

export const openUntrustedConflict = (ctx: ClientContext, panelId: string, lang: 'zh' | 'en', onFallback: (msg: string) => void): void => {
  if (ctx.layout?.selectPanel) { ctx.layout.selectPanel(panelId); return }
  onFallback(tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang))
}

export function openSpecialistTarget(ctx: ClientContext, dispatch: Pick<DispatchRecord, 'executionMode' | 'childSessionId' | 'toSessionId' | 'fromSessionId'>): void {
  const childId = dispatch.childSessionId ?? dispatch.toSessionId
  if (dispatch.executionMode === 'subagent' && childId && dispatch.fromSessionId && typeof ctx.sidebarRight?.openResource === 'function') {
    ctx.sidebarRight.openResource(`dsh-resource://subagentchat/session/${encodeURIComponent(childId)}?${new URLSearchParams({
      parent: dispatch.fromSessionId,
      mode: 'continuable',
    })}`, { kind: 'subagentchat', preferNewPane: false })
    return
  }
  if (dispatch.toSessionId) safeOpenSession(ctx, dispatch.toSessionId)
}

function hasLivePanel(sessionId: string): boolean {
  if (typeof document === 'undefined') return true
  return Array.from(document.querySelectorAll('[data-sidebar-right-panel]'))
    .some(el => el.getAttribute('data-sidebar-right-session') === sessionId && el.closest('[hidden]') === null)
}

export function openRightTabForSession(
  ctx: ClientContext,
  sessionId: string,
  invokeOpen: () => void,
  errPrefix: readonly [zh: string, en: string] = ['无法打开右栏阅读器：', 'Could not open right reader: '],
  opts?: { readonly keepMainSession?: boolean; readonly restorePanelId?: string | null },
): void {
  // A right-sidebar resource must not leave the panel that launched it. The host still needs an
  // open session to mount the right pane, so re-select the launching panel after opening the
  // reader when keepMainSession is requested.
  if (opts?.keepMainSession !== true && mountedSid(ctx) !== sessionId) void ctx.uiWorkspace?.openSession(sessionId)
  const sr = ctx.sidebarRight
  if (sr == null) return
  if (opts?.keepMainSession === true) {
    // Open the hosting right pane without replacing the main session; the native header button is
    // the only exposed expand affordance on the client surface. If it is absent the pane is
    // already open, so the resource call below is enough.
    const opener = document.querySelector('[aria-label="打开右侧边栏"], [aria-label="Open right sidebar"]')
    if (opener instanceof HTMLElement) opener.click()
    setTimeout(() => {
      try { invokeOpen() } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        showCabinetToast(tr(`${errPrefix[0]}${msg}`, `${errPrefix[1]}${msg}`))
      }
    }, 120)
    return
  }
  const sched = (fn: () => void): void => {
    let fired = false
    const run = (): void => { if (!fired) { fired = true; fn() } }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
    setTimeout(run, 25)
  }
  const verify = (deadline: number): void => {
    if (sr.mounted?.getSnapshot() !== sessionId || typeof sr.isExpanded !== 'function') return
    if (!hasLivePanel(sessionId)) { if (Date.now() < deadline) setTimeout(() => { verify(deadline) }, 16); return }
    if (!sr.isExpanded()) try { invokeOpen() } catch { /* ignore late race */ }
  }
  const runOpen = (left: number): void => {
    try {
      invokeOpen()
      if (typeof sr.isExpanded === 'function') sched(() => { verify(Date.now() + 800) })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      if (sr.mounted?.getSnapshot() === sessionId && /no session surface/iu.test(msg) && left > 0) {
        sched(() => { runOpen(left - 1) })
        return
      }
      showCabinetToast(tr(`${errPrefix[0]}${msg}`, `${errPrefix[1]}${msg}`))
    }
  }
  if (sr.mounted == null || sr.mounted.getSnapshot() === sessionId) {
    sched(() => { runOpen(20) })
    return
  }
  let done = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const check = (): void => {
    if (!done && sr.mounted?.getSnapshot() === sessionId) {
      done = true
      if (timer != null) clearTimeout(timer)
      unsub?.()
      runOpen(20)
    }
  }
  const unsub = sr.mounted.subscribe?.(check)
  if (unsub == null) {
    setTimeout(() => { if (sr.mounted?.getSnapshot() === sessionId) runOpen(20) }, 40)
  } else {
    timer = setTimeout(() => {
      if (!done) {
        done = true
        unsub()
        showCabinetToast(tr('打开右栏页面超时，请重试。', 'Timed out opening right pane; please retry.'))
      }
    }, 2000)
    check()
  }
}

export function openDeliverableInReader(
  ctx: ClientContext,
  sessionId: string,
  params: ReaderOpenParams,
  opts?: { readonly keepMainSession?: boolean; readonly restorePanelId?: string | null },
): void {
  const sr = ctx.sidebarRight
  if (sr == null) {
    if (opts?.keepMainSession !== true && mountedSid(ctx) !== sessionId) void ctx.uiWorkspace?.openSession(sessionId)
    return
  }
  openRightTabForSession(ctx, sessionId, () => {
    if (typeof sr.openResource === 'function') {
      sr.openResource(encodeReaderResource(params), {
        kind: CABINET_READER_KIND,
        params,
        revealIfOpened: true,
        preferNewPane: false,
      })
    } else sr.openTab(CABINET_READER_KIND, { params, revealIfOpened: true, preferNewPane: false })
  }, undefined, opts)
}
