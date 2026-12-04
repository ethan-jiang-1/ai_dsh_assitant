/** Right-sidebar two-phase registration for `SourceLinkedReader` + P1-2 cross-panel handoff. */
import { CabinetApiError, type CabinetClientStore } from './api'
import type { ClientContext, SidebarRightTabInfo } from './chrome/contracts'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { buildReaderViewProps, buildSourceLines, type LiveReaderSession, type ReaderTarget } from './home/reader-model'
import { SourceLinkedReader } from './home/source-linked-reader'

export const CABINET_READER_ID = 'dsh-smart-assistant/reader'
export const CABINET_READER_KIND = 'cabinetReader'
export interface ReaderOpenParams { readonly dir: string; readonly title?: string; readonly authorLabel?: string }

const rememberedTargets = new Map<string, ReaderTarget>()

function extractTarget(params: unknown, key: string): ReaderTarget | undefined {
  if (params !== null && typeof params === 'object' && typeof (params as { dir?: unknown }).dir === 'string') {
    const p = params as ReaderOpenParams, next: ReaderTarget = { dir: p.dir, title: p.title ?? p.dir.split('/').pop() ?? p.dir, ...(p.authorLabel === undefined ? {} : { authorLabel: p.authorLabel }) }
    rememberedTargets.set(key, next); return next
  }
  return rememberedTargets.get(key)
}

/** P1-2 two-step handoff from a global panel: open advisor session first, then open right-sidebar tab. */
export function openDeliverableInReader(ctx: ClientContext, sessionId: string, params: ReaderOpenParams): void {
  ctx.uiWorkspace?.openSession(sessionId); const sr = ctx.sidebarRight; if (sr === undefined) return
  const openNow = (): void => { try { sr.openTab(CABINET_READER_KIND, { params, revealIfOpened: true, preferNewPane: false }) } catch { /* noop */ } }
  if (sr.mounted === undefined || sr.mounted.getSnapshot() === sessionId) {
    const sched = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn: () => void) => setTimeout(fn, 0)
    sched(openNow); return
  }
  let done = false, unsub: (() => void) | undefined
  const timer = setTimeout(() => { if (!done) { done = true; unsub?.() } }, 2000)
  const check = (): void => { if (!done && sr.mounted?.getSnapshot() === sessionId) { done = true; clearTimeout(timer); unsub?.(); openNow() } }
  unsub = sr.mounted.subscribe?.(check)
  if (unsub === undefined) { clearTimeout(timer); setTimeout(() => { if (sr.mounted?.getSnapshot() === sessionId) openNow() }, 40) }
  else check()
}

export function createReaderTabBody(store: CabinetClientStore, openCabinet?: () => void): (props: { readonly sessionId?: string; readonly useTabInfo: () => SidebarRightTabInfo }) => ReturnType<typeof ce> {
  return function CabinetReaderTab({ sessionId, useTabInfo }) {
    const lang = useProductLang(), { useEffect, useRef, useState } = reactSurface(), { sidebar, tab } = useTabInfo()
    const targetKey = `${sessionId ?? 'root'}:${tab.id}`, target = extractTarget(tab.navigation.params, targetKey)
    const [live, setLive] = useState<LiveReaderSession>(() => ({ target: target ?? { title: tr('交付溯源阅读器', 'Source-Linked Reader', lang), dir: '' }, scriptLines: [], sourceLines: [] }))
    const sourceReqRef = useRef(0)

    useEffect(() => {
      sourceReqRef.current += 1; if (target === undefined || target.dir === '') return undefined
      let cancelled = false; setLive(prev => prev.target.dir === target.dir ? prev : { target, scriptLines: [], sourceLines: [] })
      void store.readDeliverable(target.dir).then(({ bundle, scriptFile, scriptContent, verification }) => {
        if (!cancelled) setLive({ target, bundle, ...(verification?.header === undefined ? {} : { verificationHeader: verification.header }), ...(verification !== undefined ? { verificationRows: verification.rows } : {}), ...(verification?.trust === undefined ? {} : { verificationTrust: verification.trust }), ...(verification?.trustReason === undefined ? {} : { verificationTrustReason: verification.trustReason }), scriptTitle: scriptFile, scriptLines: scriptContent ? scriptContent.split('\n').map(text => ({ text })) : [], sourceLines: [] })
      }, (err: unknown) => { rememberedTargets.delete(targetKey); if (!cancelled) setLive({ target, scriptLines: [], sourceLines: [], error: err instanceof Error ? err.message : String(err) }) })
      return () => { cancelled = true; sourceReqRef.current += 1 }
    }, [target?.dir, tab.navigation.revision])

    if (target === undefined || target.dir === '') {
      return ce('div', { className: 'dsha-reader' }, ce('div', { className: 'dsha-reader-body', 'data-testid': 'dsha-reader-empty' },
        ce('div', undefined, tr('请从「我的幕僚 → 交付物」中选择一份成果以展开核验。', 'Pick a deliverable in My Team → Deliverables to inspect verified facts and source lines.', lang)),
        openCabinet === undefined ? null : ce('div', undefined, ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': 'dsha-reader-open-cabinet', onClick: openCabinet }, tr('打开我的幕僚', 'Open My Team', lang)))))
    }
    const loadSource = (citation: string, factId?: string): void => { const reqId = ++sourceReqRef.current; void store.readSource(citation, target.dir).then(file => { if (sourceReqRef.current === reqId) setLive(prev => ({ ...prev, ...(factId ? { activeFactId: factId } : {}), sourceTitle: citation, sourceLines: buildSourceLines(file) })) }, (err: unknown) => { if (sourceReqRef.current !== reqId) return; const m = err instanceof Error ? err.message : String(err); const missing = err instanceof CabinetApiError && (err.errorCode === 'not_found' || err.status === 404); setLive(prev => ({ ...prev, ...(factId ? { activeFactId: factId } : {}), sourceTitle: citation, sourceLines: [{ text: missing ? tr(`未找到引用的原文文件：${citation}`, `Referenced source file not found: ${citation}`, lang) : m }] })) }) }
    return ce(SourceLinkedReader, { key: target.dir, reader: buildReaderViewProps(live, { onSelectFact: (factId, citation) => { setLive(prev => ({ ...prev, activeFactId: factId })); if (citation !== undefined) loadSource(citation, factId) }, onOpenCitation: citation => loadSource(citation), onClose: () => { rememberedTargets.delete(targetKey); tab.actions.close() } }), wide: sidebar.fullscreen })
  }
}

export function registerRightSidebarReader(ctx: ClientContext, store: CabinetClientStore): void {
  if (ctx.sidebarRightTabs !== undefined) {
    ctx.effect(() => ctx.sidebarRightTabs!.register({
      id: CABINET_READER_ID, kind: CABINET_READER_KIND, priority: 'extension',
      title: () => tr('溯源阅读', 'Source Reader'),
      guide: [{ id: 'cabinet-reader', order: 40, title: () => tr('交付溯源阅读器', 'Source-Linked Reader'), description: () => tr('对照核验结论、算术复核表与原文行号', 'Inspect verified facts, arithmetic checks, and cited source lines') }],
    }), 'cabinet-client: right-sidebar tab def')
  }
  if (ctx.slots !== undefined) {
    const openCabinet = ctx.layout === undefined ? undefined : (): void => { try { ctx.layout!.selectPanel('cabinet') } catch (e) { store.setError(e instanceof Error ? e.message : String(e)) } }
    ctx.effect(() => {
      const dispose = ctx.slots!.inject('sidebar.right.pane.tab', () => ctx.slots!.register({ name: 'sidebar.right.pane.tab', key: CABINET_READER_ID }, createReaderTabBody(store, openCabinet) as never))
      return () => { if (typeof dispose === 'function') (dispose as () => void)() }
    }, 'cabinet-client: right-sidebar tab body')
  }
}
