/** Right-sidebar two-phase registration for `SourceLinkedReader` + P1-2 cross-panel handoff. */
import { CabinetApiError, type CabinetClientStore } from './api'
import type { ClientContext, SidebarRightTabInfo } from './chrome/contracts'
import { injectSlots } from './chrome/cards'
import { tr, useProductLang } from './chrome/i18n'
import { showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { buildReaderViewProps, buildSourceLines, type LiveReaderSession, type ReaderTarget } from './home/reader-model'
import { SourceLinkedReader } from './home/source-linked-reader'

export const CABINET_READER_ID = 'dsh-smart-assistant/reader'
export const CABINET_READER_KIND = 'cabinetReader'
export interface ReaderOpenParams { readonly dir: string; readonly title?: string; readonly authorLabel?: string }
const RESOURCE_PREFIX = 'dsh-resource://cabinet-deliverable/'
const STORAGE_PREFIX = 'dsha.reader.v1.'

const rememberedTargets = new Map<string, ReaderTarget>()
const setTargetCache = (key: string, target?: ReaderTarget): void => {
  if (target === undefined) rememberedTargets.delete(key); else rememberedTargets.set(key, target)
  try { if (target === undefined) localStorage?.removeItem(STORAGE_PREFIX + key); else localStorage?.setItem(STORAGE_PREFIX + key, JSON.stringify(target)) } catch { /* optional */ }
}
export const encodeReaderResource = (p: ReaderOpenParams): string => {
  const q = new URLSearchParams({ ...(p.title ? { title: p.title } : {}), ...(p.authorLabel ? { author: p.authorLabel } : {}) }).toString()
  return `${RESOURCE_PREFIX}${encodeURIComponent(p.dir)}${q ? `?${q}` : ''}`
}
export function decodeReaderResource(addr: string): ReaderTarget | undefined {
  if (!addr.startsWith(RESOURCE_PREFIX)) return undefined
  const body = addr.slice(RESOURCE_PREFIX.length), qIdx = body.indexOf('?'), rawDir = qIdx >= 0 ? body.slice(0, qIdx) : body
  let dir = rawDir; try { dir = decodeURIComponent(rawDir) } catch { /* literal */ }
  if (!dir) return undefined
  const qs = qIdx >= 0 ? new URLSearchParams(body.slice(qIdx + 1)) : undefined, author = qs?.get('author') ?? undefined
  return { dir, title: qs?.get('title') ?? (dir.split('/').pop() || dir), ...(author ? { authorLabel: author } : {}) }
}
const loadPersistedTarget = (key: string): ReaderTarget | undefined => {
  try { const raw = localStorage?.getItem(STORAGE_PREFIX + key); if (!raw) return undefined; const p = JSON.parse(raw) as Partial<ReaderTarget>; return typeof p.dir === 'string' && p.dir !== '' ? { dir: p.dir, title: typeof p.title === 'string' ? p.title : p.dir, ...(typeof p.authorLabel === 'string' ? { authorLabel: p.authorLabel } : {}) } : undefined } catch { return undefined }
}
function extractTarget(params: unknown, contentId: string | undefined, key: string): ReaderTarget | undefined {
  const fromParam = params !== null && typeof params === 'object' && typeof (params as { dir?: unknown }).dir === 'string'
    ? (() => { const p = params as ReaderOpenParams; return { dir: p.dir, title: p.title ?? p.dir.split('/').pop() ?? p.dir, ...(p.authorLabel === undefined ? {} : { authorLabel: p.authorLabel }) } })()
    : (contentId ? decodeReaderResource(contentId) : undefined)
  if (fromParam !== undefined) { setTargetCache(key, fromParam); return fromParam }
  return rememberedTargets.get(key) ?? loadPersistedTarget(key)
}

/** P1-2 two-step handoff from a global panel: open advisor session first, then open right-sidebar tab with rAF retry + post-commit seat guard. */
function hasLivePanel(sessionId: string): boolean {
  if (typeof document === 'undefined') return true
  return Array.from(document.querySelectorAll('[data-sidebar-right-panel]'))
    .some(el => el.getAttribute('data-sidebar-right-session') === sessionId && el.closest('[hidden]') === null)
}

export function openDeliverableInReader(ctx: ClientContext, sessionId: string, params: ReaderOpenParams): void {
  ctx.uiWorkspace?.openSession(sessionId)
  const sr = ctx.sidebarRight
  if (sr === undefined) return
  const sched = (fn: () => void): void => {
    let fired = false
    const run = (): void => { if (!fired) { fired = true; fn() } }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
    setTimeout(run, 25)
  }
  const invokeOpen = (): void => {
    if (typeof sr.openResource === 'function') sr.openResource(encodeReaderResource(params), { kind: CABINET_READER_KIND, params, revealIfOpened: true, preferNewPane: false })
    else sr.openTab(CABINET_READER_KIND, { params, revealIfOpened: true, preferNewPane: false })
  }
  const verify = (deadline: number): void => {
    if (sr.mounted?.getSnapshot() !== sessionId || typeof sr.isExpanded !== 'function') return
    if (!hasLivePanel(sessionId)) { if (Date.now() < deadline) setTimeout(() => verify(deadline), 16); return }
    if (!sr.isExpanded()) try { invokeOpen() } catch { /* ignore late race */ }
  }
  const runOpen = (left: number): void => {
    try {
      invokeOpen()
      if (typeof sr.isExpanded === 'function') sched(() => verify(Date.now() + 800))
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      if (sr.mounted?.getSnapshot() === sessionId && /no session surface/iu.test(msg) && left > 0) { sched(() => runOpen(left - 1)); return }
      showCabinetToast(tr(`无法打开右栏阅读器：${msg}`, `Could not open right reader: ${msg}`))
    }
  }
  if (sr.mounted === undefined || sr.mounted.getSnapshot() === sessionId) { sched(() => runOpen(20)); return }
  let done = false, unsub: (() => void) | undefined
  const timer = setTimeout(() => { if (!done) { done = true; unsub?.(); showCabinetToast(tr('打开右栏阅读器超时，请重试。', 'Timed out opening right reader; please retry.')) } }, 2000)
  const check = (): void => { if (!done && sr.mounted?.getSnapshot() === sessionId) { done = true; clearTimeout(timer); unsub?.(); runOpen(20) } }
  unsub = sr.mounted.subscribe?.(check)
  if (unsub === undefined) { clearTimeout(timer); setTimeout(() => { if (sr.mounted?.getSnapshot() === sessionId) runOpen(20) }, 40) }
  else check()
}

export function createReaderTabBody(store: CabinetClientStore, openCabinet?: () => void): (props: { readonly sessionId?: string; readonly useTabInfo: () => SidebarRightTabInfo }) => ReturnType<typeof ce> {
  return function CabinetReaderTab({ sessionId, useTabInfo }) {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), { sidebar, tab } = useTabInfo()
    const targetKey = `${sessionId ?? 'root'}:${tab.id}`, target = extractTarget(tab.navigation.params, tab.contentId, targetKey)
    const [live, setLive] = useState<LiveReaderSession>(() => ({ target: target ?? { title: tr('交付溯源阅读器', 'Source-Linked Reader', lang), dir: '' }, scriptLines: [], sourceLines: [] }))
    const sourceReqRef = useRef(0), delivReqRef = useRef(0)

    const loadDeliverable = (dir: string, tgt: ReaderTarget, file?: string): void => {
      const rid = ++delivReqRef.current
      void store.readDeliverable(dir, file).then(({ bundle, scriptFile, scriptContent, verification }) => {
        if (delivReqRef.current === rid) setLive(prev => ({ target: tgt, bundle, ...(verification?.header === undefined ? {} : { verificationHeader: verification.header }), ...(verification !== undefined ? { verificationRows: verification.rows } : {}), ...(verification?.trust === undefined ? {} : { verificationTrust: verification.trust }), ...(verification?.trustReason === undefined ? {} : { verificationTrustReason: verification.trustReason }), scriptTitle: scriptFile, scriptLines: scriptContent ? scriptContent.split('\n').map(text => ({ text })) : [], sourceLines: file ? prev.sourceLines : [] }))
      }, (err: unknown) => {
        if (delivReqRef.current !== rid) return
        if (err instanceof CabinetApiError && err.status === 404) setTargetCache(targetKey)
        setLive({ target: tgt, scriptLines: [], sourceLines: [], error: err instanceof Error ? err.message : String(err) })
      })
    }

    useEffect(() => {
      sourceReqRef.current += 1; if (target === undefined || target.dir === '') return undefined
      setLive(prev => prev.target.dir === target.dir ? prev : { target, scriptLines: [], sourceLines: [] })
      loadDeliverable(target.dir, target)
      return () => { delivReqRef.current += 1; sourceReqRef.current += 1 }
    }, [target?.dir, tab.navigation.revision])

    if (target === undefined || target.dir === '') {
      return ce('div', { className: 'dsha-reader' }, ce('div', { className: 'dsha-reader-body', 'data-testid': 'dsha-reader-empty' },
        ce('div', undefined, tr('请从「我的幕僚 → 交付物」中选择一份成果以展开核验。', 'Pick a deliverable in My Team → Deliverables to inspect verified facts and source lines.', lang)),
        openCabinet === undefined ? null : ce('div', undefined, ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': 'dsha-reader-open-cabinet', onClick: openCabinet }, tr('打开我的幕僚', 'Open My Team', lang)))))
    }
    const loadSource = (citation: string, factId?: string): void => { const reqId = ++sourceReqRef.current; void store.readSource(citation, target.dir).then(file => { if (sourceReqRef.current === reqId) setLive(prev => ({ ...prev, ...(factId ? { activeFactId: factId } : {}), sourceTitle: citation, sourceLines: buildSourceLines(file) })) }, (err: unknown) => { if (sourceReqRef.current !== reqId) return; const m = err instanceof Error ? err.message : String(err); const missing = err instanceof CabinetApiError && (err.errorCode === 'not_found' || err.status === 404); setLive(prev => ({ ...prev, ...(factId ? { activeFactId: factId } : {}), sourceTitle: citation, sourceLines: [{ text: missing ? tr(`未找到引用的原文文件：${citation}`, `Referenced source file not found: ${citation}`, lang) : m }] })) }) }
    return ce(SourceLinkedReader, { key: target.dir, reader: buildReaderViewProps(live, { onSelectFact: (factId, citation) => { setLive(prev => ({ ...prev, activeFactId: factId })); if (citation !== undefined) loadSource(citation, factId) }, onOpenCitation: citation => loadSource(citation), onSelectFile: f => loadDeliverable(target.dir, target, f), onClose: () => { setTargetCache(targetKey); tab.actions.close() } }), wide: sidebar.fullscreen })
  }
}

export function createReaderTabTitle(): (props: { readonly useTabInfo: () => SidebarRightTabInfo }) => unknown {
  return function CabinetReaderTitle({ useTabInfo }) {
    const lang = useProductLang(), { tab } = useTabInfo(), decoded = tab.contentId ? decodeReaderResource(tab.contentId) : undefined
    return decoded?.title ?? tr('溯源阅读', 'Source Reader', lang)
  }
}

export function registerRightSidebarReader(ctx: ClientContext, store: CabinetClientStore): void {
  if (ctx.sidebarRightTabs !== undefined) {
    ctx.effect(() => ctx.sidebarRightTabs!.register({
      id: CABINET_READER_ID, kind: CABINET_READER_KIND, priority: 'extension',
      patterns: [`${RESOURCE_PREFIX}*`], canOpen: addr => addr.startsWith(RESOURCE_PREFIX),
      title: addr => decodeReaderResource(addr)?.title ?? tr('溯源阅读', 'Source Reader'),
      guide: [{ id: 'cabinet-reader', order: 40, title: () => tr('交付溯源阅读器', 'Source-Linked Reader'), description: () => tr('对照核验结论、算术复核表与原文行号', 'Inspect verified facts, arithmetic checks, and cited source lines') }],
    }), 'cabinet-client: right-sidebar tab def')
  }
  const openCabinet = ctx.layout === undefined ? undefined : (): void => { try { ctx.layout!.selectPanel('cabinet') } catch (e) { store.setError(e instanceof Error ? e.message : String(e)) } }
  injectSlots(ctx, 'cabinet-client: right-sidebar tab body', slots => [
    slots.inject('sidebar.right.pane.tab', () => slots.register({ name: 'sidebar.right.pane.tab', key: CABINET_READER_ID }, createReaderTabBody(store, openCabinet) as never)),
    slots.inject('sidebar.right.pane.tab.title', () => slots.register({ name: 'sidebar.right.pane.tab.title', key: CABINET_READER_ID }, createReaderTabTitle() as never)),
  ])
}
