/** Right-sidebar two-phase registration for `SourceLinkedReader` + P1-2 cross-panel handoff. */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  CabinetApiError, findPrimarySeat, projectCabinetLifecycle, scopeDeliverablesForSession, scopeSessionContext,
  scopeSpecialistDeliverables, useCabinetState, type CabinetClientStore, type SpecialistScopedDeliverable,
} from '../contract/api'
import { injectSlots, renderDeliverableCard, renderSpecialistDeliverableCard } from '../contract/cards'
import type { ClientContext, SidebarRightTabInfo } from '../contract/contracts'
import { useKeyedSingleFlight, useLatest, useVersionedAsync } from '../contract/hooks'
import { fmtErr, tr, useT } from '../contract/i18n'
import { CABINET_PANEL_ID, READER_STORAGE_PREFIX } from '../contract/ids'
import {
  CABINET_GUIDE_ID, CABINET_READER_ID, CABINET_READER_KIND, decodeReaderResource, encodeReaderResource, openDeliverableInReader,
  openRightTabForSession, RESOURCE_PREFIX, type ReaderOpenParams,
} from '../contract/navigation'
import { cabBetween as between, cabCard as card, rdrBtn, smBtn, toastOk, toastWarn } from '../contract/primitives'
import { mountedSid } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './reader.module.css'
import { buildReaderViewProps, buildSourceLines, type LiveReaderSession, type ReaderTarget } from './reader-model'
import { SourceLinkedReader } from './source-linked-reader'

export {
  CABINET_GUIDE_ID, CABINET_READER_ID, CABINET_READER_KIND, decodeReaderResource, encodeReaderResource, openDeliverableInReader,
  openRightTabForSession, type ReaderOpenParams,
}

const safeStorage = (): Storage | undefined => (typeof localStorage !== 'undefined' ? localStorage : undefined)
const rememberedTargets = new Map<string, ReaderTarget>()
const setTargetCache = (key: string, target?: ReaderTarget): void => {
  if (target == null) rememberedTargets.delete(key)
  else rememberedTargets.set(key, target)
  try {
    const store = safeStorage()
    if (target == null) store?.removeItem(READER_STORAGE_PREFIX + key)
    else store?.setItem(READER_STORAGE_PREFIX + key, JSON.stringify(target))
  } catch { /* optional */ }
}

const loadPersistedTarget = (key: string): ReaderTarget | undefined => {
  try {
    const raw = safeStorage()?.getItem(READER_STORAGE_PREFIX + key)
    if (!raw) return undefined
    const p = JSON.parse(raw) as Partial<ReaderTarget>
    return typeof p.dir === 'string' && p.dir !== ''
      ? { dir: p.dir, title: typeof p.title === 'string' ? p.title : p.dir, ...(typeof p.authorLabel === 'string' ? { authorLabel: p.authorLabel } : {}) }
      : undefined
  } catch { return undefined }
}

function extractTarget(params: unknown, contentId: string | undefined, key: string): ReaderTarget | undefined {
  const fromParam = params !== null && typeof params === 'object' && typeof (params as { dir?: unknown }).dir === 'string'
    ? (() => {
      const p = params as ReaderOpenParams
      return { dir: p.dir, title: p.title ?? p.dir.split('/').pop() ?? p.dir, ...(p.authorLabel == null ? {} : { authorLabel: p.authorLabel }) }
    })()
    : (contentId ? decodeReaderResource(contentId) : undefined)
  if (fromParam != null) { setTargetCache(key, fromParam); return fromParam }
  return rememberedTargets.get(key) ?? loadPersistedTarget(key)
}

export function createReaderTabBody(
  store: CabinetClientStore,
  openCabinet?: () => void,
  collapseRightSidebar?: () => void,
): (props: { sessionId?: string; useTabInfo: () => SidebarRightTabInfo }) => ReactElement {
  return function CabinetReaderTab({ sessionId, useTabInfo }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const { sidebar, tab } = useTabInfo()
    const targetKey = `${sessionId ?? 'root'}:${tab.id}`
    const target = extractTarget(tab.navigation.params, tab.contentId, targetKey)
    const [live, setLive] = useState<LiveReaderSession>(() => ({
      target: target ?? { title: t('成果核验阅读', 'Source-Linked Reader'), dir: '' },
      scriptLines: [],
      sourceLines: [],
    }))
    const readerGoldenFlight = useKeyedSingleFlight()
    const liveRef = useRef(live)
    liveRef.current = live
    const selectedFileRef = useRef<{ readonly dir: string; readonly file: string } | undefined>(undefined)
    const delivReq = useVersionedAsync()
    const sourceReq = useVersionedAsync()

    const loadDeliverable = (
      dir: string,
      tgt: ReaderTarget,
      file?: string,
      opts?: { readonly keepBundleOnError?: boolean },
    ): void => {
      void delivReq.run(
        ({ signal }) => store.readDeliverable(dir, file, signal),
        {
          onSuccess: ({ bundle, attribution, scriptFile, scriptContent, verification }) => {
            const stateMeta = store.getSnapshot().deliverables.find(d => d.dir === dir)
            const attr = attribution ?? stateMeta
            const nextAuthorLabel = attr?.authorLabel ?? tgt.authorLabel
            const verifierLbl = attr?.verifierLabel
            const receiptStale = attr?.receiptStale === true || stateMeta?.receiptStale === true
            const nextVerifierLabels = verifierLbl != null && (verification?.trust === 'host-recomputed' || receiptStale)
              ? [verifierLbl]
              : undefined
            const nextTarget: ReaderTarget = {
              ...tgt,
              ...(nextAuthorLabel !== undefined ? { authorLabel: nextAuthorLabel } : {}),
              ...(nextVerifierLabels !== undefined ? { verifierLabels: nextVerifierLabels } : {}),
            }
            if (nextAuthorLabel !== undefined && nextAuthorLabel !== tgt.authorLabel) {
              setTargetCache(targetKey, {
                dir: nextTarget.dir,
                title: nextTarget.title,
                authorLabel: nextAuthorLabel,
              })
            }
            // BUG-665: J9 reuses the reader tab and bumps navigation.revision; the same target can
            // refresh with byte-identical content while the user has just selected a citation.
            // Compute equality outside the state updater so StrictMode stays pure and `sourceReq.invalidate()`
            // never fires `setLoading(false)` inside `setLive`'s updater.
            const prevLive = liveRef.current
            const sameSnapshot = prevLive.bundle !== undefined
              && prevLive.target.dir === nextTarget.dir
              && prevLive.bundle.dir === bundle.dir
              && prevLive.bundle.primaryFile === bundle.primaryFile
              && prevLive.bundle.primaryContent === bundle.primaryContent
              && (prevLive.bundle.readmeContent ?? '') === (bundle.readmeContent ?? '')
            // A changed snapshot invalidates any in-flight source read for the previous content;
            // a byte-identical refresh must leave the pending source request alone (J9 recurrence).
            if (!sameSnapshot) sourceReq.invalidate()
            setLive(prev => ({
              ...prev,
              target: nextTarget,
              bundle,
              verificationHeader: verification?.header,
              verificationRows: verification?.rows,
              verificationTrust: verification?.trust,
              verificationTrustReason: verification?.trustReason,
              receiptStale,
              scriptTitle: scriptFile,
              scriptLines: scriptContent ? scriptContent.split('\n').map(text => ({ text })) : [],
              ...(sameSnapshot ? {} : {
                sourceTitle: undefined,
                sourceTruncated: undefined,
                sourceLines: [],
                activeFactId: undefined,
              }),
              retryFile: undefined,
              error: undefined,
            }))
          },
          onError: (err: unknown) => {
            const msg = fmtErr(err, lang)
            if (file != null && opts?.keepBundleOnError === true) {
              setLive(prev => (prev.bundle != null && prev.bundle.dir === dir
                ? {
                  ...prev,
                  error: msg,
                  retryFile: file,
                  verificationHeader: undefined,
                  verificationRows: undefined,
                  verificationTrust: undefined,
                  verificationTrustReason: undefined,
                }
                : { target: tgt, scriptLines: [], sourceLines: [], error: msg, retryFile: file }))
              return
            }
            if (err instanceof CabinetApiError && err.status === 404) setTargetCache(targetKey)
            sourceReq.invalidate()
            setLive({ target: tgt, scriptLines: [], sourceLines: [], error: msg })
          },
        },
      )
    }

    const latest = useLatest({ target, loadDeliverable, delivInvalidate: delivReq.invalidate, sourceInvalidate: sourceReq.invalidate })
    const targetDir = target?.dir ?? ''
    const delivMeta = targetDir === '' ? undefined : state.deliverables.find(d => d.dir === targetDir)
    // Host verification state lives in the deliverable index, not in the bundle payload: watch the
    // meta signature so an open reader refreshes when the body/receipt freshness changes underneath.
    const delivMetaSig = delivMeta === undefined
      ? ''
      : [
        delivMeta.verified === true ? 'verified' : 'unverified',
        delivMeta.receiptStale === true ? 'stale' : 'fresh',
        delivMeta.updatedAt,
        delivMeta.verificationTrust ?? '',
      ].join('|')
    // A target change or unmount drops pending citation reads. A same-target revision refresh
    // must keep one alive until the refresh either preserves or invalidates it by content.
    useEffect(() => { latest.current.sourceInvalidate() }, [targetDir, latest])
    useEffect(() => {
      const tgt = latest.current.target
      if (tgt == null || tgt.dir === '') return undefined
      setLive(prev => prev.target.dir === tgt.dir ? prev : { target: tgt, scriptLines: [], sourceLines: [] })
      if (selectedFileRef.current !== undefined && selectedFileRef.current.dir !== tgt.dir) selectedFileRef.current = undefined
      const cachedMeta = store.getSnapshot().deliverables.find(d => d.dir === tgt.dir)
      const currentFile = selectedFileRef.current?.dir === tgt.dir
        ? selectedFileRef.current.file
        : liveRef.current.bundle?.dir === tgt.dir
          ? liveRef.current.bundle.primaryFile
          : cachedMeta?.defaultFile
      const { delivInvalidate } = latest.current
      latest.current.loadDeliverable(tgt.dir, tgt, currentFile)
      return () => { delivInvalidate() }
    }, [targetDir, tab.navigation.revision, delivMetaSig, latest])

    if (target == null || target.dir === '') {
      return (
        <div className={styles.reader} data-dsha-reader="1">
          <div className={styles.readerBody} data-dsha-reader-body="1" data-testid="dsha-reader-empty">
            <div>{t('请从左栏「进展与成果」或右栏「成果速览」中选择一份成果以展开核验。', 'Pick a deliverable in Progress & Files or the right-sidebar overview to inspect verified facts.')}</div>
            {openCabinet == null ? null : (
              <div>{rdrBtn(t('打开我的幕僚', 'Open My Team'), openCabinet, { pri: true, testId: 'dsha-reader-open-cabinet' })}</div>
            )}
          </div>
        </div>
      )
    }

    const loadSource = (citation: string, factId?: string): void => {
      void sourceReq.run(
        ({ signal }) => store.readSource(citation, target.dir, signal),
        {
          onSuccess: (file) => {
            setLive(prev => ({
              ...prev,
              ...(factId ? { activeFactId: factId } : {}),
              sourceTitle: citation,
              sourceTruncated: file.truncated,
              sourceLines: buildSourceLines(file),
            }))
          },
          onError: (err: unknown) => {
            const m = fmtErr(err, lang)
            const missing = err instanceof CabinetApiError && (err.errorCode === 'not_found' || err.status === 404)
            setLive(prev => ({
              ...prev,
              ...(factId ? { activeFactId: factId } : {}),
              sourceTitle: citation,
              sourceTruncated: undefined,
              sourceLines: [{ text: missing ? t(`未找到引用的原文文件：${citation}`, `Referenced source file not found: ${citation}`) : m }],
            }))
          },
        },
      )
    }

    const goldenActive = (state.growthTelemetry?.goldenDeliverables ?? []).some(g => g.dir === target.dir)
    const goldenSeatId = delivMeta?.authorSeatId ?? delivMeta?.contributorSeatIds?.[0]
    const toggleReaderGolden = (): void => {
      void readerGoldenFlight.run(target.dir, () => store.growthOp({
        action: 'toggle-golden',
        dir: target.dir,
        title: target.title,
        ...(goldenSeatId ? { seatId: goldenSeatId } : {}),
      }).then(() => { toastOk(t('已更新范例标记', 'Updated golden marker')) }, (e: unknown) => {
        toastWarn(fmtErr(e, lang))
      }))
    }

    return (
      <SourceLinkedReader
        key={target.dir}
        reader={{
          ...buildReaderViewProps(live, {
            onSelectFact: (factId, citation) => {
              setLive(prev => ({ ...prev, activeFactId: factId }))
              if (citation != null) loadSource(citation, factId)
            },
            onOpenCitation: (citation) => { loadSource(citation) },
            onSelectFile: (f) => {
              selectedFileRef.current = { dir: target.dir, file: f }
              loadDeliverable(target.dir, target, f, { keepBundleOnError: true })
            },
            onClose: () => { setTargetCache(targetKey); tab.actions.close() },
            onRetry: () => {
              loadDeliverable(target.dir, target, live.retryFile ?? live.bundle?.primaryFile, {
                keepBundleOnError: live.retryFile != null,
              })
            },
          }),
          loading: live.bundle === undefined && live.error === undefined,
          onBackToChat: collapseRightSidebar ?? (() => { setTargetCache(targetKey); tab.actions.close() }),
          headerExtra: smBtn(
            'ghost',
            goldenActive ? t('★ 已设为范例', '★ Golden benchmark') : t('☆ 设为范例', '☆ Mark golden'),
            toggleReaderGolden,
            { 'data-testid': `dsha-reader-golden-${target.dir}`, disabled: readerGoldenFlight.isPending(target.dir) },
          ),
        }}
        wide={sidebar.fullscreen}
      />
    )
  }
}

export function createReaderTabTitle(): (props: { useTabInfo: () => SidebarRightTabInfo }) => ReactNode {
  return function CabinetReaderTitle({ useTabInfo }) {
    const [, t] = useT()
    const { tab } = useTabInfo()
    return (tab.contentId ? decodeReaderResource(tab.contentId) : undefined)?.title ?? t('核验阅读', 'Source Reader')
  }
}

export function createRightSidebarGuide(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: { sessionId?: string; useTabInfo?: () => SidebarRightTabInfo }) => ReactElement {
  return function CabinetRightGuide({ sessionId, useTabInfo }) {
    const [lang, t] = useT()
    const goldenFlight = useKeyedSingleFlight()
    const [showArchived, setShowArchived] = useState(false)
    const state = useCabinetState(store)
    const tabInfo = useTabInfo?.()
    const latestState = useLatest(state)
    useEffect(() => { const cur = latestState.current; if (!cur.ready && !cur.loading) void store.refresh() }, [latestState])
    const activeSid = sessionId ?? mountedSid(ctx) ?? findPrimarySeat(state)?.currentSessionId
    const { currentMatter, specialistSeat, isEphemeral } = scopeSessionContext(state, activeSid)
    const specialistScoped = specialistSeat != null ? scopeSpecialistDeliverables(state, specialistSeat, activeSid) : undefined
    const deliverables = specialistScoped != null
      ? specialistScoped.active.map(e => e.item)
      : scopeDeliverablesForSession(state, activeSid)
    const archivedEntries = specialistScoped?.archived ?? []
    const totalCount = deliverables.length + archivedEntries.length
    const heading = currentMatter != null ? t('本事项成果速览', 'Matter Deliverables')
      : specialistSeat != null ? t(`${specialistSeat.displayName} · 成果速览`, `${specialistSeat.displayName} · Deliverables`)
        : t('工作台成果速览', 'Desk Deliverables')
    const goldenDirs = new Set((state.growthTelemetry?.goldenDeliverables ?? []).map(g => g.dir))
    const renderScopedCard = (entry: SpecialistScopedDeliverable) =>
      renderSpecialistDeliverableCard(entry, {
        specialistSeatId: specialistSeat?.id ?? '',
        testId: `dsha-guide-deliv-${entry.item.dir}`,
        goldenTestId: `dsha-guide-golden-${entry.item.dir}`,
        goldenActive: goldenDirs.has(entry.item.dir),
        busy: goldenFlight.isPending(entry.item.dir),
        disabled: activeSid == null,
        lang,
        onOpen: () => {
          if (activeSid != null) {
            openDeliverableInReader(ctx, activeSid, {
              dir: entry.item.dir,
              title: entry.item.title,
              ...(entry.item.authorLabel ? { authorLabel: entry.item.authorLabel } : {}),
            })
          }
        },
        onToggleGolden: (seatId) => {
          void goldenFlight.run(entry.item.dir, () => store.growthOp({
            action: 'toggle-golden',
            dir: entry.item.dir,
            title: entry.item.title,
            ...(seatId ? { seatId } : {}),
          }).then(
            () => { toastOk(t('已更新范例标记', 'Updated golden marker')) },
            (err: unknown) => { toastWarn(fmtErr(err, lang)) },
          ))
        },
      })
    const openFiles = (): void => {
      // `tab.actions.openTab` is required by the host contract, so only the tab itself can be absent.
      const actions = tabInfo?.tab.actions
      if (actions != null) actions.openTab('files', { replaceTab: true })
      else ctx.sidebarRight?.openTab('files', { revealIfOpened: true, preferNewPane: false })
    }
    const filesBtn = (
      <div className={styles.rightGuideFoot}>
        {rdrBtn(t('浏览工作区原始文件', 'Browse workspace files'), openFiles, { testId: 'dsha-guide-open-files' })}
      </div>
    )
    if (isEphemeral && activeSid != null && state.ready) {
      const primary = findPrimarySeat(state)
      const primarySid = primary?.currentSessionId
      return (
        <div className={styles.rightGuide} data-testid="dsha-right-guide">
          {card([
            <strong key="t">{t('临时对话（独立不入卷宗）', 'Temporary chat (isolated)')}</strong>,
            <div key="m" className={sharedStyles.viewMuted}>
              {t('当前会话不读取工作台机密交付；如需查阅正式成果，请切换回「私人主理人」或具体事项。', 'Desk deliverables stay hidden in temporary chats; switch to Lobby or a Matter to browse deliverables.')}
            </div>,
          ], { 'data-testid': 'dsha-guide-ephemeral' })}
          {primarySid ? (
            <div className={styles.rightGuideFoot}>
              {rdrBtn(
                t(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`),
                () => { void ctx.uiWorkspace?.openSession(primarySid) },
                { pri: true, testId: 'dsha-guide-back-primary' },
              )}
            </div>
          ) : null}
        </div>
      )
    }
    const lifecycle = projectCabinetLifecycle(state)
    const backToChat = (): void => {
      if (typeof ctx.sidebarRight?.toggleExpanded === 'function' && ctx.sidebarRight.isExpanded?.() !== false) {
        ctx.sidebarRight.toggleExpanded()
      }
    }
    return (
      <div className={styles.rightGuide} data-testid="dsha-right-guide">
        <div className={styles.narrowBackRow}>
          {smBtn('ghost', t('← 返回对话', '← Back to chat'), backToChat, { 'data-testid': 'dsha-right-back-chat' })}
        </div>
        {between([
          <strong key="h">{heading}</strong>,
          totalCount > 0 ? <span key="c" className={sharedStyles.viewMuted}>{String(totalCount)}</span> : null,
        ])}
        {lifecycle.phase !== 'ready' ? (
          <div
            className={sharedStyles.viewMuted}
            data-testid="dsha-guide-loading"
            role={lifecycle.phase === 'boot_error' ? 'alert' : 'status'}
          >
            {lifecycle.phase === 'boot_error'
              ? t('成果速览加载失败，请重试。', 'Failed to load deliverables; please retry.')
              : t('正在加载成果速览…', 'Loading deliverables…')}
            {lifecycle.phase === 'boot_error' ? rdrBtn(t('重试加载', 'Retry'), () => { void store.refresh() }, { testId: 'dsha-guide-retry' }) : null}
          </div>
        ) : !totalCount ? (
          <div className={sharedStyles.viewMuted} data-testid="dsha-guide-empty">
            {t('当前范围暂无正式交付文档；生成汇报或核验包后，这里会直接呈现点击即开的成果卡片。', 'No formal deliverables in this scope yet; generated reports appear here ready to inspect.')}
          </div>
        ) : (
          <>
            {specialistScoped != null ? (
              specialistScoped.active.length > 0 ? (
                <div className={sharedStyles.fileGrid} data-dsha-file-grid="1">
                  {specialistScoped.active.map(renderScopedCard)}
                </div>
              ) : (
                <div className={sharedStyles.viewMuted} data-testid="dsha-guide-active-empty">
                  {t('当前在办事项暂无成果；下方可展开查看已归档事项成果。', 'No deliverables from active matters yet; expand below for archived outputs.')}
                </div>
              )
            ) : (
              <div className={sharedStyles.fileGrid} data-dsha-file-grid="1">
                {deliverables.map(item =>
                  renderDeliverableCard(item, {
                    testId: `dsha-guide-deliv-${item.dir}`,
                    lang,
                    disabled: activeSid == null,
                    onOpen: () => {
                      if (activeSid != null) {
                        openDeliverableInReader(ctx, activeSid, {
                          dir: item.dir,
                          title: item.title,
                          ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}),
                        })
                      }
                    },
                    golden: {
                      active: goldenDirs.has(item.dir),
                      testId: `dsha-guide-golden-${item.dir}`,
                      busy: goldenFlight.isPending(item.dir),
                      onToggle: () => {
                        const seatId = item.authorSeatId ?? item.contributorSeatIds?.[0]
                        void goldenFlight.run(item.dir, () => store.growthOp({
                          action: 'toggle-golden',
                          dir: item.dir,
                          title: item.title,
                          ...(seatId ? { seatId } : {}),
                        }).then(
                          () => { toastOk(t('已更新范例标记', 'Updated golden marker')) },
                          (err: unknown) => { toastWarn(fmtErr(err, lang)) },
                        ))
                      },
                    },
                  }))}
              </div>
            )}
            {archivedEntries.length > 0 ? (
              <div className={styles.rightGuideArch}>
                <button
                  type="button"
                  className={styles.rightGuideArchToggle}
                  data-testid="dsha-guide-archived-toggle"
                  aria-expanded={showArchived}
                  onClick={() => { setShowArchived(prev => !prev) }}
                >
                  {t(
                    `${showArchived ? '▾' : '▸'} 已归档事项成果（${archivedEntries.length}）`,
                    `${showArchived ? '▾' : '▸'} Archived matter deliverables (${archivedEntries.length})`,
                  )}
                </button>
                {showArchived ? (
                  <div className={sharedStyles.fileGrid} data-dsha-file-grid="1" data-testid="dsha-guide-archived-list">
                    {archivedEntries.map(renderScopedCard)}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
        {filesBtn}
      </div>
    )
  }
}

export function registerRightSidebarReader(ctx: ClientContext, store: CabinetClientStore): void {
  const srTabs = ctx.sidebarRightTabs
  const layoutSvc = ctx.layout
  if (srTabs != null) {
    ctx.effect(() => srTabs.register({
      id: CABINET_READER_ID,
      kind: CABINET_READER_KIND,
      priority: 'extension',
      patterns: [`${RESOURCE_PREFIX}*`],
      canOpen: addr => addr.startsWith(RESOURCE_PREFIX),
      title: addr => decodeReaderResource(addr)?.title ?? tr('核验阅读', 'Source Reader'),
      guide: [{
        id: 'cabinet-reader',
        order: 40,
        title: () => tr('成果核验阅读', 'Source-Linked Reader'),
        description: () => tr('对照核验结论、算术复核表与原文行号', 'Inspect verified facts, arithmetic checks, and cited source lines'),
      }],
    }), 'cabinet-client: right-sidebar tab def')
  }
  const openCabinet = layoutSvc == null
    ? undefined
    : (): void => {
      try { layoutSvc.selectPanel(CABINET_PANEL_ID) }
      catch (e) { store.setError(e instanceof Error ? e.message : String(e)) }
    }
  const collapseRightSidebar = ctx.sidebarRight == null
    ? undefined
    : (): void => {
      if (typeof ctx.sidebarRight?.toggleExpanded === 'function' && ctx.sidebarRight.isExpanded?.() !== false) {
        ctx.sidebarRight.toggleExpanded()
      }
    }
  injectSlots(ctx, 'cabinet-client: right-sidebar tab body', slots => [
    slots.inject('sidebar.right.pane.tab', () =>
      slots.register({ name: 'sidebar.right.pane.tab', key: CABINET_READER_ID }, createReaderTabBody(store, openCabinet, collapseRightSidebar))),
    slots.inject('sidebar.right.pane.tab.title', () =>
      slots.register({ name: 'sidebar.right.pane.tab.title', key: CABINET_READER_ID }, createReaderTabTitle())),
    slots.inject('sidebar.right.tab.guide', () =>
      slots.register({
        name: 'sidebar.right.tab.guide',
        id: CABINET_GUIDE_ID,
        order: 10,
        select: () => true,
      }, createRightSidebarGuide(ctx, store))),
  ])
}
