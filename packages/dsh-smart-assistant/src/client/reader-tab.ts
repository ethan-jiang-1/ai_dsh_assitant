/** Right-sidebar two-phase registration for `SourceLinkedReader` + P1-2 cross-panel handoff. */
import { CabinetApiError, findMatterBySession, findPrimarySeat, findSeatBySession, isPrimaryTopicSession, mergeDispatches, useCabinetState, type CabinetClientStore } from './api'
import type { ClientContext, SidebarRightTabInfo } from './chrome/contracts'
import { injectSlots, renderDeliverableCard } from './chrome/cards'
import { tr, useProductLang } from './chrome/i18n'
import { showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { buildReaderViewProps, buildSourceLines, type LiveReaderSession, type ReaderTarget } from './home/reader-model'
import { SourceLinkedReader } from './home/source-linked-reader'

export const CABINET_READER_ID = 'dsh-smart-assistant/reader'
export const CABINET_GUIDE_ID = 'dsh-smart-assistant/guide'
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

export function openRightTabForSession(
  ctx: ClientContext,
  sessionId: string,
  invokeOpen: () => void,
  errPrefix: readonly [zh: string, en: string] = ['无法打开右栏阅读器：', 'Could not open right reader: '],
): void {
  ctx.uiWorkspace?.openSession(sessionId)
  const sr = ctx.sidebarRight
  if (sr === undefined) return
  const sched = (fn: () => void): void => {
    let fired = false
    const run = (): void => { if (!fired) { fired = true; fn() } }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
    setTimeout(run, 25)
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
      if (sr.mounted?.getSnapshot() === sessionId && /no session surface/iu.test(msg) && left > 0) {
        sched(() => runOpen(left - 1))
        return
      }
      showCabinetToast(tr(`${errPrefix[0]}${msg}`, `${errPrefix[1]}${msg}`))
    }
  }
  if (sr.mounted === undefined || sr.mounted.getSnapshot() === sessionId) {
    sched(() => runOpen(20))
    return
  }
  let done = false
  let unsub: (() => void) | undefined
  const timer = setTimeout(() => {
    if (!done) {
      done = true
      unsub?.()
      showCabinetToast(tr('打开右栏页面超时，请重试。', 'Timed out opening right pane; please retry.'))
    }
  }, 2000)
  const check = (): void => {
    if (!done && sr.mounted?.getSnapshot() === sessionId) {
      done = true
      clearTimeout(timer)
      unsub?.()
      runOpen(20)
    }
  }
  unsub = sr.mounted.subscribe?.(check)
  if (unsub === undefined) {
    clearTimeout(timer)
    setTimeout(() => { if (sr.mounted?.getSnapshot() === sessionId) runOpen(20) }, 40)
  } else check()
}

export function openDeliverableInReader(ctx: ClientContext, sessionId: string, params: ReaderOpenParams): void {
  const sr = ctx.sidebarRight
  if (sr === undefined) { ctx.uiWorkspace?.openSession(sessionId); return }
  openRightTabForSession(ctx, sessionId, () => {
    if (typeof sr.openResource === 'function') {
      sr.openResource(encodeReaderResource(params), {
        kind: CABINET_READER_KIND,
        params,
        revealIfOpened: true,
        preferNewPane: false,
      })
    } else sr.openTab(CABINET_READER_KIND, { params, revealIfOpened: true, preferNewPane: false })
  })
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
        if (delivReqRef.current !== rid) return
        setLive(prev => ({
          ...(prev.target.dir === tgt.dir ? prev : { scriptLines: [], sourceLines: [] }),
          target: tgt,
          bundle,
          ...(verification?.header === undefined ? {} : { verificationHeader: verification.header }),
          ...(verification !== undefined ? { verificationRows: verification.rows } : {}),
          ...(verification?.trust === undefined ? {} : { verificationTrust: verification.trust }),
          ...(verification?.trustReason === undefined ? {} : { verificationTrustReason: verification.trustReason }),
          scriptTitle: scriptFile,
          scriptLines: scriptContent ? scriptContent.split('\n').map(text => ({ text })) : [],
        }))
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
        ce('div', undefined, tr('请从左栏「记忆与成果」或右栏「成果速览」中选择一份成果以展开核验。', 'Pick a deliverable in Memory & Vault or the right-sidebar overview to inspect verified facts.', lang)),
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

export function createRightSidebarGuide(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: {
  readonly sessionId?: string
  readonly useTabInfo?: () => SidebarRightTabInfo
}) => ReturnType<typeof ce> {
  return function CabinetRightGuide({ sessionId, useTabInfo }) {
    const lang = useProductLang()
    const { useEffect } = reactSurface()
    const state = useCabinetState(store)
    const tabInfo = useTabInfo?.()
    useEffect(() => {
      if (!state.ready && !state.loading) void store.refresh(true)
    }, [])

    const primary = findPrimarySeat(state)
    const activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot() ?? primary?.currentSessionId
    const currentMatter = findMatterBySession(state, activeSid)
    const seat = activeSid ? findSeatBySession(state, activeSid) : undefined
    const isLobbyMain = primary?.currentSessionId !== undefined && activeSid === primary.currentSessionId
    const specialistSeat = !isLobbyMain && seat !== undefined && seat.id !== primary?.id ? seat : undefined
    const isTopic = !isLobbyMain && currentMatter === undefined
      && specialistSeat === undefined && isPrimaryTopicSession(state, activeSid)
    const isEphemeral = !isLobbyMain && currentMatter === undefined
      && specialistSeat === undefined && !isTopic && activeSid !== undefined

    const allDispatches = mergeDispatches(state)
    const dispatches = currentMatter !== undefined
      ? allDispatches.filter(d => d.matterId === currentMatter.matterId || d.fromSessionId === currentMatter.sessionId)
      : specialistSeat !== undefined
        ? allDispatches.filter(d => d.toSeatId === specialistSeat.id || d.fromSessionId === activeSid)
        : isTopic ? allDispatches.filter(d => d.fromSessionId === activeSid) : allDispatches
    const scopedDirs = new Set([
      ...(currentMatter?.deliverableDirs ?? []),
      ...dispatches.map(d => d.deliverableDir).filter((x): x is string => Boolean(x)),
    ])
    const deliverables = isEphemeral
      ? []
      : currentMatter !== undefined
        ? state.deliverables.filter(i => scopedDirs.has(i.dir))
        : specialistSeat !== undefined
          ? state.deliverables.filter(i => i.authorSeatId === specialistSeat.id || scopedDirs.has(i.dir))
          : isTopic
            ? state.deliverables.filter(i => scopedDirs.has(i.dir))
            : state.deliverables

    const heading = currentMatter !== undefined
      ? tr('本事项成果速览', 'Matter Deliverables', lang)
      : specialistSeat !== undefined
        ? tr(`${specialistSeat.displayName} · 成果速览`, `${specialistSeat.displayName} · Deliverables`, lang)
        : tr('工作台成果速览', 'Desk Deliverables', lang)
    const openFiles = (): void => {
      const fn = tabInfo?.tab?.actions?.openTab
      if (typeof fn === 'function') fn('files', { replaceTab: true })
      else ctx.sidebarRight?.openTab('files', { revealIfOpened: true, preferNewPane: false })
    }
    const filesBtn = ce(
      'div',
      { className: 'dsha-right-guide-foot' },
      ce(
        'button',
        { type: 'button', className: 'dsha-reader-btn', 'data-testid': 'dsha-guide-open-files', onClick: openFiles },
        tr('浏览工作区原始文件', 'Browse workspace files', lang),
      ),
    )

    if (isEphemeral && state.ready) {
      return ce(
        'div',
        { className: 'dsha-right-guide', 'data-testid': 'dsha-right-guide' },
        ce(
          'div',
          { className: 'dsha-cab-card', 'data-testid': 'dsha-guide-ephemeral' },
          ce('strong', undefined, tr('临时对话（独立不入卷宗）', 'Temporary chat (isolated)', lang)),
          ce(
            'div',
            { className: 'dsha-view-muted' },
            tr(
              '当前会话不读取工作台机密交付；如需查阅正式成果，请切换回「私人主理人」或具体事项。',
              'Desk deliverables stay hidden in temporary chats; switch to Lobby or a Matter to browse deliverables.',
              lang,
            ),
          ),
        ),
        filesBtn,
      )
    }

    return ce(
      'div',
      { className: 'dsha-right-guide', 'data-testid': 'dsha-right-guide' },
      ce(
        'div',
        { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
        ce('strong', undefined, heading),
        deliverables.length > 0 ? ce('span', { className: 'dsha-view-muted' }, `${String(deliverables.length)}`) : null,
      ),
      deliverables.length === 0
        ? ce(
            'div',
            { className: 'dsha-view-muted', 'data-testid': 'dsha-guide-empty' },
            tr(
              '当前范围暂无正式交付文档；生成汇报或核验包后，这里会直接呈现点击即开的成果卡片。',
              'No formal deliverables in this scope yet; generated reports appear here ready to inspect.',
              lang,
            ),
          )
        : ce(
            'div',
            { className: 'dsha-file-grid' },
            ...deliverables.map(item =>
              renderDeliverableCard(item, {
                testId: `dsha-guide-deliv-${item.dir}`,
                lang,
                disabled: activeSid === undefined,
                onOpen: () => {
                  if (activeSid !== undefined) {
                    openDeliverableInReader(ctx, activeSid, {
                      dir: item.dir,
                      title: item.title,
                      ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}),
                    })
                  }
                },
              }),
            ),
          ),
      filesBtn,
    )
  }
}

export function registerRightSidebarReader(ctx: ClientContext, store: CabinetClientStore): void {
  if (ctx.sidebarRightTabs !== undefined) {
    ctx.effect(() => ctx.sidebarRightTabs!.register({
      id: CABINET_READER_ID, kind: CABINET_READER_KIND, priority: 'extension',
      patterns: [`${RESOURCE_PREFIX}*`], canOpen: addr => addr.startsWith(RESOURCE_PREFIX),
      title: addr => decodeReaderResource(addr)?.title ?? tr('溯源阅读', 'Source Reader'),
      guide: [{
        id: 'cabinet-reader',
        order: 40,
        title: () => tr('交付溯源阅读器', 'Source-Linked Reader'),
        description: () => tr('对照核验结论、算术复核表与原文行号', 'Inspect verified facts, arithmetic checks, and cited source lines'),
      }],
    }), 'cabinet-client: right-sidebar tab def')
  }
  const openCabinet = ctx.layout === undefined
    ? undefined
    : (): void => {
        try { ctx.layout!.selectPanel('cabinet') }
        catch (e) { store.setError(e instanceof Error ? e.message : String(e)) }
      }
  injectSlots(ctx, 'cabinet-client: right-sidebar tab body', slots => [
    slots.inject('sidebar.right.pane.tab', () =>
      slots.register({ name: 'sidebar.right.pane.tab', key: CABINET_READER_ID }, createReaderTabBody(store, openCabinet) as never)),
    slots.inject('sidebar.right.pane.tab.title', () =>
      slots.register({ name: 'sidebar.right.pane.tab.title', key: CABINET_READER_ID }, createReaderTabTitle() as never)),
    slots.inject('sidebar.right.tab.guide', () =>
      slots.register({
        name: 'sidebar.right.tab.guide',
        id: CABINET_GUIDE_ID,
        order: 10,
        select: () => true,
      }, createRightSidebarGuide(ctx, store) as never)),
  ])
}
