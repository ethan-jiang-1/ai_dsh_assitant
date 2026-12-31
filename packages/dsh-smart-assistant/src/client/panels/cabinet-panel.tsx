/**
 * Cabinet Room panel (`main[key='cabinet']`, opened from the sidebar footer utilities;
 * DSH 960px page, native Menu, StateDot/TextShimmer, Modal confirm).
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { findPrimarySeat, useCabinetState, type CabinetClientStore } from '../contract/api'
import { registerNavPanel } from '../contract/cards'
import type { ClientContext, DirectoryListingView } from '../contract/contracts'
import { useVersionedAsync } from '../contract/hooks'
import { fmtErr, pluralEn, useT } from '../contract/i18n'
import { CABINET_PANEL_ID } from '../contract/ids'
import {
  NIcon, NModal, cabRow as row, cls, pageShell, smBtn as btn, tid, useBusyLock,
} from '../contract/primitives'
import primStyles from '../contract/primitives.module.css'
import {
  useNativeBoardContext,
  type UseSessionStatusHook,
  type UseSessionsHook,
  type UseWorkspacesHook,
} from '../contract/role-projection'
import { mountedSid, readOptionalService } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import { AuditTab } from './cabinet-tabs/audit-tab'
import { DeskRelocateCard } from './cabinet-tabs/desk-relocate-card'
import { PersonaTab } from './cabinet-tabs/persona-tab'
import { SeatFormCard } from './cabinet-tabs/seat-form-card'
import { SeatsGallery } from './cabinet-tabs/seats-tab'
import {
  deskErrText,
  deskWarnText,
  panelDrafts,
  type CabinetTabId,
  type ConfirmDialogState,
  type Notice,
  type SeatDraft,
} from './cabinet-tabs/shared'
import styles from './panels.module.css'

export { CABINET_PANEL_ID }

export function resetCabinetPanelDrafts(): void {
  panelDrafts.tab = 'seats'
  panelDrafts.fileKey = ''
  panelDrafts.files.clear()
  panelDrafts.seatDraft = undefined
}

const BLANK_DRAFT = (): SeatDraft => ({
  mode: 'create', id: '', displayName: '', roleSummary: '', preset: 'cabinet-general', clearance: 'internal',
  badge: '', color: '#0f766e', canDispatch: false, canConsultText: '', whenToConsult: '', fsMode: 'read-write',
  reasoningEffort: 'inherit', authorizedDirs: [],
})

export interface CabinetPanelProps {
  readonly useSessions?: UseSessionsHook | undefined
  readonly useSessionStatus?: UseSessionStatusHook | undefined
  readonly useWorkspaces?: UseWorkspacesHook | undefined
}

export function createCabinetPanel(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: CabinetPanelProps) => ReactElement {
  return function CabinetMainPanel(props: CabinetPanelProps) {
    const { sessionsById, statusMap, archivedSet } = useNativeBoardContext(props)
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [tab, setTabState] = useState<CabinetTabId>(() => (panelDrafts.files.size > 0 ? panelDrafts.tab : 'seats'))
    const [notice, setNotice] = useState<Notice>()
    const [deskInput, setDeskInput] = useState(state.deskDir)
    const [browse, setBrowse] = useState<{ target: 'desk' | 'seat-dir'; listing: DirectoryListingView }>()
    const [picking, setPicking] = useState(false)
    const [draft, setDraftState] = useState<SeatDraft | undefined>(() => panelDrafts.seatDraft)
    const [draftKey, setDraftKey] = useState(0)
    const [saving, lockSave] = useBusyLock()
    const [confirmDlg, setConfirmDlg] = useState<ConfirmDialogState | undefined>()
    const [relocateConfirm, setRelocateConfirm] = useState(false)

    const setDraft = useCallback((next: SeatDraft | undefined): void => {
      panelDrafts.seatDraft = next
      setDraftState(next)
    }, [])
    const setTab = (k: CabinetTabId): void => { panelDrafts.tab = k; setTabState(k) }

    const aliveRef = useRef(true)
    const browseReq = useVersionedAsync()
    const brainGuardRef = useRef<{ dirty: boolean; fileKey: string }>({ dirty: false, fileKey: '' })
    const relocStopRef = useRef<(() => void) | undefined>(undefined)
    const relocTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    useEffect(() => () => {
      aliveRef.current = false
      relocStopRef.current?.()
      if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
    }, [])
    useEffect(() => { void store.refresh() }, [])
    useEffect(() => { if (state.deskDir) setDeskInput(state.deskDir) }, [state.deskDir])

    // BUG-1033 / BUG-1106: rebind an open draft only when the edited seat itself is unchanged.
    // A same-seat remote edit must keep the stale expectedRevision and block save until reload.
    const reconcileSeatDraftRevision = useCallback((nextRevision: number): boolean => {
      const cur = panelDrafts.seatDraft
      if (cur?.mode !== 'edit' || cur.baseRevision === nextRevision) return false
      const latestSeat = store.getSnapshot().manifest.seats.find(s => s.id === cur.id)
      if (latestSeat === undefined || cur.baseSeatJson === undefined || JSON.stringify(latestSeat) !== cur.baseSeatJson) {
        if (cur.staleBase !== true) {
          setDraft({ ...cur, staleBase: true })
          setNotice({
            text: t(
              `席位配置已被其他标签页更新；草稿基线已过期（rev ${String(cur.baseRevision ?? '?')} → ${String(nextRevision)}）。请载入最新配置后再保存。`,
              `Seat settings were changed in another tab; the draft baseline is stale (rev ${String(cur.baseRevision ?? '?')} → ${String(nextRevision)}). Load the latest settings before saving.`,
            ),
            tone: 'warn',
          })
        }
        return true
      }
      const from = cur.baseRevision
      setDraft({ ...cur, baseRevision: nextRevision, baseSeatJson: JSON.stringify(latestSeat), staleBase: false })
      setNotice({
        text: t(
          `席位配置已被其他标签页或操作更新，已载入最新基线（rev ${String(from ?? '?')} → ${String(nextRevision)}）；请核对草稿后再次保存。`,
          `Seat settings changed in another tab or operation; baseline updated (rev ${String(from ?? '?')} → ${String(nextRevision)}). Review your draft and save again.`,
        ),
        tone: 'warn',
      })
      return true
    }, [setDraft, t])
    const manifestRevisionRef = useRef(state.manifest.revision)
    useEffect(() => {
      const prev = manifestRevisionRef.current
      manifestRevisionRef.current = state.manifest.revision
      if (prev !== state.manifest.revision) reconcileSeatDraftRevision(state.manifest.revision)
    }, [state.manifest.revision, reconcileSeatDraftRevision])

    const clearErr = (): void => { setNotice(undefined); store.setError(undefined) }
    const setErr = (e: unknown): void => { setNotice({ text: fmtErr(e, lang), tone: 'err' }) }
    const setOk = (m: string): void => { setNotice({ text: m, tone: 'ok' }) }
    const runAction = (work: Promise<unknown>, okMsg: string): void => {
      clearErr()
      void work.then(() => { setOk(okMsg) }, setErr)
    }

    const browseErr = (e: unknown): void => {
      setNotice({
        text: (e instanceof Error && (e.name === 'DirectoryBrowseError' || e.message.includes('browse capability')))
          ? t('未选择目录（当前环境不支持网页目录浏览，请在系统弹窗选择或直接填写路径）。', 'No directory chosen (in-browser listing unavailable here; enter path directly).')
          : fmtErr(e, lang),
        tone: 'warn',
      })
    }
    const browseDir = (target: 'desk' | 'seat-dir', initial?: string, fallbackPath?: string): void => {
      const pending = ctx.uiWorkspace?.listDirectory?.(initial || (target === 'desk' ? deskInput : fallbackPath) || undefined)
      if (pending === undefined) return
      void browseReq.run(
        () => pending,
        {
          onSuccess: (listing) => { setBrowse({ target, listing }) },
          onError: browseErr,
        },
      )
    }
    const pickDir = (target: 'desk' | 'seat-dir', onPicked: (p: string) => void, initialPath?: string): void => {
      if (picking) return
      const uiw = ctx.uiWorkspace
      if (uiw?.pickDirectory !== undefined) {
        setPicking(true)
        void uiw.pickDirectory().then(
          (p) => { if (p) { setBrowse(undefined); onPicked(p) } },
          () => { browseDir(target, undefined, initialPath) },
        ).finally(() => { setPicking(false) })
      } else browseDir(target, undefined, initialPath)
    }
    const renderDirBrowser = (target: 'desk' | 'seat-dir', onSelect: (p: string) => void, testId: string): ReactElement | null =>
      browse?.target !== target ? null : row([
        <span key="p" className={cls(sharedStyles.readerMono, sharedStyles.f11)}>{browse.listing.path}</span>,
        ...(browse.listing.crumbs ?? []).slice(-3).map(c =>
          btn('ghost', c.name || '/', () => { browseDir(target, c.path) }, { key: c.path })),
        ...browse.listing.entries.map(e =>
          btn('outline', e.name, () => { onSelect(e.path); browseDir(target, e.path) }, { key: e.path })),
        target === 'seat-dir'
          ? btn(
            'primary',
            t('选定当前目录', 'Use this folder'),
            () => { onSelect(browse.listing.path); setBrowse(undefined) },
            tid('dsha-seat-dir-apply', { key: 'apply' }),
          )
          : null,
        btn('ghost', t('收起', 'Hide'), () => { setBrowse(undefined) }, { key: 'hide' }),
      ], tid(testId))

    const requestRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      const next = deskInput.trim().replace(/\/+$/u, '')
      const current = state.deskDir.trim().replace(/\/+$/u, '')
      if (next === current) {
        setNotice({ text: t('工作台已经是该目录，无需搬家。', 'The desk already lives in that directory.'), tone: 'warn' })
        return
      }
      setRelocateConfirm(true)
    }
    const startRelocate = (): void => {
      if (state.relocate?.state === 'relocating') return
      clearErr()
      const layout = ctx.layout
      relocStopRef.current?.()
      if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
      const keepPanel = (): void => {
        if (!aliveRef.current) return
        try { if (layout?.panelInfo.getSnapshot().activePanelId === null) layout.selectPanel(CABINET_PANEL_ID) }
        catch (e) { setNotice({ text: fmtErr(e, lang), tone: 'warn' }) }
      }
      const stopGuard = layout?.panelInfo.subscribe(keepPanel)
      relocStopRef.current = stopGuard
      void store.deskOp({ action: 'relocate', deskDir: deskInput }).then((r) => {
        if (!aliveRef.current) {
          stopGuard?.()
          if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
          return
        }
        if (!r.ok) {
          stopGuard?.()
          if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
          setNotice({ text: deskErrText(r, lang), tone: 'err' })
          return
        }
        if (r.noop === true) {
          stopGuard?.()
          if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
          setNotice({ text: t('工作台已经是该目录，无需搬家。', 'The desk already lives in that directory.'), tone: 'warn' })
          return
        }
        keepPanel()
        if (stopGuard != null) {
          relocStopRef.current = stopGuard
          relocTimerRef.current = setTimeout(() => {
            stopGuard()
            if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
            relocTimerRef.current = undefined
          }, 600)
        } else {
          relocStopRef.current = undefined
        }
      }, (e: unknown) => {
        if (relocTimerRef.current != null) clearTimeout(relocTimerRef.current)
        stopGuard?.()
        if (relocStopRef.current === stopGuard) relocStopRef.current = undefined
        if (aliveRef.current) setErr(e)
      })
    }

    const openDraft = (next: SeatDraft | undefined): void => {
      setNotice(undefined)
      setDraft(next)
      setDraftKey(k => k + 1)
      setBrowse(undefined)
      if (next == null) return
      requestAnimationFrame(() => {
        const form = document.querySelector('[data-testid="dsha-seat-form"]')
        if (!(form instanceof HTMLElement)) return
        form.scrollIntoView({ block: 'start' })
        const first = form.querySelector('[data-testid="dsha-seat-display-name"]')
        if (first instanceof HTMLElement) first.focus({ preventScroll: true })
      })
    }

    const enabledSeats = state.manifest.seats.filter(s => !s.disabled && s.currentSessionId != null)
    const primarySeat = findPrimarySeat(state)
    const allBlank = enabledSeats.length > 0 && state.seatBlankById != null && enabledSeats.every(s => state.seatBlankById?.[s.id] === true)
    const isRelocating = state.relocate?.state === 'relocating'
    const relocateDone = state.relocate?.state === 'done' || state.relocatedAt != null
    const relocWarns = state.relocate?.state === 'done' ? deskWarnText(state.relocate, lang) : []
    const relocateNotice: Notice | undefined = isRelocating
      ? { text: t('正在并行整理记忆并原子切换工作台，请稍候…', 'Consolidating memory and relocating desk atomically…'), tone: 'warn' }
      : (tab === 'seats' && state.relocate?.state === 'done' ? (() => {
        const reloc = state.relocate
        const moved = reloc.migratedFiles
        const skipped = reloc.skippedConflicts
        const detail = moved != null
          ? t(
            `已迁入 ${moved} 个文件${skipped ? `，${skipped} 项冲突保留原样` : ''}；旧工作台原样保留。`,
            `Moved ${pluralEn(moved, 'file', 'files')}${skipped ? `, kept ${pluralEn(skipped, 'conflict', 'conflicts')} as-is` : ''}; the old desk is kept intact.`,
          )
          : t('工作台已搬家，旧工作台原样保留。', 'Desk relocated; the old desk is kept intact.')
        return {
          text: `${t('工作台已 6 步无损搬家', 'Desk relocated safely')} · ${relocWarns.length > 0 ? `${relocWarns.join(' · ')} · ` : ''}${detail}`,
          tone: relocWarns.length > 0 ? 'warn' : 'ok',
        }
      })() : undefined)
    const banner: Notice | undefined = isRelocating
      ? relocateNotice
      : ((state.error ? { text: fmtErr(state.error, lang), tone: 'err' } : undefined) ?? notice ?? relocateNotice)
    const dismissNotice = (): void => { clearErr(); if (!isRelocating) store.clearRelocateFeedback() }

    const guardBrainDirty = (zh: string, en: string, proceed: () => void): void => {
      const { dirty, fileKey: dirtyKey } = brainGuardRef.current
      if (!dirty) { proceed(); return }
      setConfirmDlg({
        title: t('放弃未保存的修改？', 'Discard unsaved edits?'),
        desc: t(zh, en),
        onConfirm: () => { panelDrafts.files.delete(dirtyKey); setConfirmDlg(undefined); proceed() },
      })
    }

    const switchTab = (k: CabinetTabId): void => {
      if (k === tab) return
      const go = (): void => {
        setTab(k)
        clearErr()
        if (!isRelocating) store.clearRelocateFeedback()
        if (k !== 'seats') void store.refresh()
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const root = document.querySelector('[data-testid="dsha-cabinet-panel"]')
          const heading = root?.querySelector('h1')
          if (heading instanceof HTMLElement) {
            heading.tabIndex = -1
            heading.focus({ preventScroll: true })
            heading.scrollIntoView({ block: 'start' })
          }
        }))
      }
      if (tab === 'brain') {
        guardBrainDirty('当前档案有未保存的修改，切换页签将放弃改动，是否继续？', 'Discard unsaved file edits and switch tab?', go)
      } else go()
    }
    const subTabBtns = ([['brain', t('角色设定', 'Advisor Personas')], ['audit', t('安全记录', 'Security Log')]] as const)
      .map(([k, label]) => btn(tab === k ? 'primary' : 'outline', label, () => { switchTab(k) }, tid(`dsha-cab-tab-${k}`, { key: k })))

    return pageShell(
      'dsha-cabinet-panel',
      t('我的幕僚', 'My Team'),
      <div>
        <h1 tabIndex={-1}>{t('我的幕僚', 'My Team')}</h1>
        <p className={primStyles.pageSub}>
          {t('主理人统筹全局，专业幕僚按物理三档独立隔离并支持单独对话', 'Chief of Staff coordinates; isolated specialists run in sealed or external tiers')}
          {state.manifest.activePack ? <span data-testid="dsha-active-pack">{` · ${t('已启用蓝图', 'Pack active')}`}</span> : null}
          {state.packageVersion ? <span data-testid="dsha-cabinet-version">{` · v${state.packageVersion}`}</span> : null}
        </p>
      </div>,
      row([
        tab !== 'seats'
          ? btn('outline', t('← 返回幕僚画廊', '← Back to Team'), () => { switchTab('seats') }, tid('dsha-cab-tab-seats', { key: 'back' }))
          : null,
        tab !== 'seats' ? subTabBtns : null,
        tab === 'seats'
          ? btn(
            'primary',
            t('新增专席', 'Add Seat'),
            () => { openDraft(BLANK_DRAFT()) },
            tid('dsha-seat-add', { key: 'add', icon: NIcon('Plus', 13) }),
          )
          : null,
        btn(
          'ghost',
          NIcon('Refresh', 14),
          () => { clearErr(); void store.refresh() },
          { key: 'ref', 'aria-label': t('刷新', 'Refresh'), title: t('刷新', 'Refresh') },
        ),
      ]),
      [
        banner ? (
          <div
            key="banner"
            id="dsha-cab-notice"
            data-testid="dsha-cab-notice"
            role={banner.tone === 'err' ? 'alert' : 'status'}
            aria-live={banner.tone === 'err' ? 'assertive' : 'polite'}
            data-dsha-tone={banner.tone}
            {...(banner.tone === 'err' ? { 'data-dsha-err': '1' } : {})}
            className={cls(
              sharedStyles.cabNotice,
              banner.tone === 'ok' ? sharedStyles.ok : banner.tone === 'err' ? sharedStyles.err : undefined,
            )}
          >
            <span>{banner.text}</span>
            {!isRelocating
              ? btn('ghost', NIcon('Close', 12), dismissNotice, tid('dsha-cab-notice-close', { 'aria-label': t('关闭提示', 'Dismiss') }))
              : null}
          </div>
        ) : null,

        tab === 'seats' ? (
          <div key="seats" className={styles.col14}>
            {allBlank ? (
              <div className={sharedStyles.cabWarn} data-testid="dsha-day0-guide">
                {t('提示：日常仅需在左栏与唯一主理人对话；后台专业幕僚默认按需唤醒，也可在此点「直接对话」直接进入隔离专席。',
                  'Tip: Chat with your primary Personal Agent daily; isolated background specialists wake on demand or via Direct Chat below.')}
              </div>
            ) : null}
            {draft != null ? (
              <SeatFormCard
                key={draftKey}
                lang={lang}
                t={t}
                state={state}
                store={store}
                draft={draft}
                setDraft={setDraft}
                onOpenDraft={openDraft}
                primarySeatId={primarySeat?.id}
                banner={banner}
                saving={saving}
                lockSave={lockSave}
                picking={picking}
                browseTarget={browse?.target}
                clearBrowse={() => { setBrowse(undefined) }}
                onPickDir={(onPicked, initialPath) => { pickDir('seat-dir', onPicked, initialPath) }}
                renderDirBrowser={onSelect => renderDirBrowser('seat-dir', onSelect, 'dsha-seat-dir-browser')}
                clearErr={clearErr}
                setNotice={setNotice}
                setOk={setOk}
                panelAliveRef={aliveRef}
                reconcileSeatDraftRevision={reconcileSeatDraftRevision}
              />
            ) : null}
            <SeatsGallery
              lang={lang}
              t={t}
              ctx={ctx}
              state={state}
              store={store}
              primarySeatId={primarySeat?.id}
              sessionsById={sessionsById}
              statusMap={statusMap}
              archivedSet={archivedSet}
              onOpenDraft={openDraft}
              setConfirmDlg={setConfirmDlg}
              runAction={runAction}
              clearErr={clearErr}
              setErr={setErr}
            />
            <DeskRelocateCard
              lang={lang}
              t={t}
              store={store}
              deskInput={deskInput}
              setDeskInput={setDeskInput}
              isRelocating={isRelocating}
              relocateDone={relocateDone}
              picking={picking}
              browseOpen={browse?.target === 'desk'}
              subTabBtns={subTabBtns}
              onPickDesk={() => { pickDir('desk', setDeskInput) }}
              onRequestRelocate={requestRelocate}
              setNotice={setNotice}
              setErr={setErr}
              dirBrowser={renderDirBrowser('desk', setDeskInput, 'dsha-dir-browser')}
            />
          </div>
        ) : null,

        tab === 'brain' ? (
          <PersonaTab
            key="brain"
            t={t}
            state={state}
            store={store}
            saving={saving}
            lockSave={lockSave}
            clearErr={clearErr}
            setErr={setErr}
            setOk={setOk}
            setNotice={setNotice}
            onGuardDirty={guardBrainDirty}
            panelAliveRef={aliveRef}
            brainGuardRef={brainGuardRef}
          />
        ) : null,

        tab === 'audit' ? <AuditTab key="audit" lang={lang} t={t} state={state} /> : null,
      ],
      <>
        <NModal
          open={confirmDlg != null}
          title={confirmDlg?.title ?? ''}
          {...(confirmDlg?.desc !== undefined ? { description: confirmDlg.desc } : {})}
          closeLabel={t('关闭', 'Close')}
          onClose={() => { setConfirmDlg(undefined) }}
          footer={row([
            btn('outline', confirmDlg?.cancelLabel ?? t('继续编辑', 'Keep editing'), () => { setConfirmDlg(undefined) }, tid('dsha-cab-confirm-cancel', { key: 'k' })),
            btn(
              'primary',
              confirmDlg?.confirmLabel ?? t('放弃修改', 'Discard'),
              () => confirmDlg?.onConfirm(),
              tid('dsha-cab-confirm-ok', { key: 'd', ...(confirmDlg?.danger === true ? { className: sharedStyles.dangerBtn } : {}) }),
            ),
          ])}
        />
        <NModal
          open={relocateConfirm}
          title={t('确认迁移全部席位的工作台？', 'Relocate every seat’s desk?')}
          description={t(
            `将把全部席位的文件根从「${state.deskDir}」迁到「${deskInput}」，并为各席位轮转新会话；旧工作台保留。`,
            `Moves every seat’s file root from "${state.deskDir}" to "${deskInput}" and rotates each seat onto a new session; the old desk is kept.`,
          )}
          closeLabel={t('关闭', 'Close')}
          onClose={() => { setRelocateConfirm(false) }}
          footer={row([
            btn('outline', t('取消', 'Cancel'), () => { setRelocateConfirm(false) }, tid('dsha-desk-relocate-cancel', { key: 'c' })),
            btn(
              'primary',
              t('确认搬家', 'Relocate'),
              () => { setRelocateConfirm(false); startRelocate() },
              tid('dsha-desk-relocate-confirm', { key: 'r' }),
            ),
          ])}
        />
      </>,
    )
  }
}

export function maybeFocusPrimaryOnDay0(ctx: ClientContext, store: CabinetClientStore, signal?: AbortSignal): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = (): void => { if (timer != null) { clearTimeout(timer); timer = undefined } }
  if (signal?.aborted) return stop
  const st = store.getSnapshot()
  const sid = findPrimarySeat(st)?.currentSessionId
  if (sid === undefined || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return stop
  const isKnownSession = (snapshot: typeof st, sessionId: string): boolean =>
    snapshot.manifest.seats.some(s => s.currentSessionId === sessionId)
    || (snapshot.matters ?? []).some(m => m.sessionId === sessionId)
    || (snapshot.primaryTopicSessionIds ?? []).includes(sessionId)
  const mounted = mountedSid(ctx)
  if (mounted != null) {
    if (isKnownSession(st, mounted) || readOptionalService(ctx, 'sessions')?.list?.getSnapshot().byId?.[mounted]?.blank !== true) return stop
  }
  const shouldOpen = (): boolean => {
    if (signal?.aborted || ctx.layout?.panelInfo.getSnapshot().activePanelId !== null) return false
    const cur = mountedSid(ctx)
    if (cur == null) return true
    if (isKnownSession(store.getSnapshot(), cur)) return false
    return readOptionalService(ctx, 'sessions')?.list?.getSnapshot().byId?.[cur]?.blank === true
  }
  try {
    void ctx.uiWorkspace?.openSession(sid)
  } catch (firstErr) {
    timer = setTimeout(() => {
      timer = undefined
      try { if (shouldOpen()) void ctx.uiWorkspace?.openSession(sid) }
      catch (retryErr) { store.setError(retryErr instanceof Error ? retryErr.message : String(firstErr)) }
    }, 450)
  }
  return stop
}

export function registerCabinetPanel(ctx: ClientContext, store: CabinetClientStore): void {
  resetCabinetPanelDrafts()
  registerNavPanel(ctx, CABINET_PANEL_ID, createCabinetPanel(ctx, store), 'cabinet-client: panel & nav')
}
