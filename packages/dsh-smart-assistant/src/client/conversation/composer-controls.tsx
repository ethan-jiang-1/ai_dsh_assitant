/**
 * Native `conversation.input.left` composer controls (depth toggle + frosted Menu
 * specialist picker) + `ctx.commandUi` slash popups (`/ask`, `/routine`).
 */
import { seatInk } from '../contract/cards'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { findPrimarySeat, isPrimarySurfaceSession, useCabinetState, type CabinetClientStore } from '../contract/api'
import { fmtRoutineTrigger, injectSlots } from '../contract/cards'
import type { ClientContext, CommandUiContract } from '../contract/contracts'
import { currentProductLang, fmtErr, tr, useT } from '../contract/i18n'
import { CABINET_ROUTINES_PANEL_ID } from '../contract/ids'
import { NIcon, NMenu, cls, showCabinetToast, smBtn, tid, toastOk, toastWarn, useBusyLock } from '../contract/primitives'
import { mountedSid, readOptionalService, subscribeOptionalServices } from '../contract/runtime'
import sharedStyles from '../contract/shared.module.css'
import styles from './conversation.module.css'

const tierCode = (preset: string, lang: 'zh' | 'en'): string =>
  preset === 'cabinet-sealed' ? tr('断网', 'Offline', lang) : preset === 'cabinet-external' ? tr('外联', 'Web', lang) : tr('协调', 'Coord', lang)

type NativeModelDirectory = {
  store: {
    getSnapshot: () => {
      current: {
        provider: string
        model: string
        reasoningEffort?: string
      } | null
      routable?: boolean | null
      groups: readonly {
        models: readonly {
          id: string
          reasoning?: { efforts: readonly { id: string }[] }
        }[]
      }[]
    }
    subscribe?: (listener: () => void) => () => void
  }
  load?: () => Promise<ReturnType<NativeModelDirectory['store']['getSnapshot']>>
  select: (
    selection: { provider: string; model: string; reasoningEffort?: string },
  ) => Promise<{ ok?: boolean; error?: { code?: string; message?: string } }>
}

/** BUG-129: the vendor per-session model selection service, bound once (optional dependency). */
let modelDirectories: { directoryFor: (sid: string) => NativeModelDirectory } | undefined
const modelDirListeners = new Set<() => void>()
const effortToHigh = (effort: string | undefined): boolean | undefined =>
  effort === 'medium' || effort === 'high' || effort === 'max'
    ? true
    : effort === 'low' || effort === 'minimal' || effort === 'off'
      ? false
      : undefined

function readProjectedModelSelection(
  ctx: ClientContext,
  sid: string | undefined,
): { next?: { reasoningEffort?: string } | null; lastUsed?: { reasoningEffort?: string } | null } | undefined {
  if (sid == null) return undefined
  const sessions = readOptionalService(ctx, 'sessions')
  if (sessions == null) return undefined
  return (sessions.binding?.(sid)?.session?.projections?.faceOf?.('modelSelection')?.getSnapshot()
    ?? sessions.list?.getSnapshot().projectionsBySession?.[sid]?.values?.modelSelection) as {
      next?: { reasoningEffort?: string } | null
      lastUsed?: { reasoningEffort?: string } | null
    } | undefined
}

function readNativeModelState(
  ctx: ClientContext,
  sid: string | undefined,
): { multiEffort: boolean; high?: boolean; explicitEffort?: string } {
  if (sid == null || modelDirectories == null) return { multiEffort: true }
  try {
    const snap = modelDirectories.directoryFor(sid).store.getSnapshot()
    const cur = snap.current
    if (cur === null) return { multiEffort: true }
    const efforts = snap.groups.flatMap(g => g.models).find(m => m.id === cur.model)?.reasoning?.efforts ?? []
    const proj = readProjectedModelSelection(ctx, sid)
    if (proj != null) {
      if (proj.next === null || proj.next === undefined) return { multiEffort: efforts.length > 1 }
      const effort = proj.next.reasoningEffort ?? cur.reasoningEffort
      const high = effortToHigh(effort)
      return { multiEffort: efforts.length > 1, ...(high != null ? { high } : {}), ...(effort != null ? { explicitEffort: effort } : {}) }
    }
    const high = effortToHigh(cur.reasoningEffort)
    return { multiEffort: efforts.length > 1, ...(high != null ? { high } : {}) }
  } catch { return { multiEffort: true } }
}

/** Move the native effort to the tier the toggle claims; `high` mirrors what the row actually shows. */
export async function syncDepthToNative(sid: string, deep: boolean, hasExplicitSelection = true): Promise<{ ok: boolean; high?: boolean }> {
  if (modelDirectories == null) return { ok: true }
  try {
    const directory = modelDirectories.directoryFor(sid)
    let snapshot = directory.store.getSnapshot()
    if (snapshot.current === null && typeof directory.load === 'function') snapshot = await directory.load().catch(() => snapshot)
    const current = snapshot.current
    if (current === null) return { ok: true }
    const high = effortToHigh(current.reasoningEffort)
    const efforts = snapshot.groups.flatMap(g => g.models).find(m => m.id === current.model)?.reasoning?.efforts ?? []
    if (!efforts.length) return { ok: true }
    if (deep && current.reasoningEffort === 'max' && hasExplicitSelection) return { ok: true, high: true }
    const target = deep
      ? (efforts.find(e => e.id === 'high') ?? (efforts.length > 1 && efforts.at(-1)?.id !== 'low' ? efforts.at(-1) : undefined))
      : (
        efforts.find(e => e.id === 'low')
        ?? efforts.find(e => e.id === 'minimal')
        ?? efforts.find(e => e.id !== 'off' && e.id !== 'high' && e.id !== 'max')
        ?? (efforts.length > 1 && efforts[0]?.id !== 'high' ? efforts[0] : undefined)
      )
    if (target == null) return { ok: false, ...(high != null ? { high } : {}) }
    if (hasExplicitSelection && target.id === current.reasoningEffort) return { ok: true, ...(high != null ? { high } : {}) }
    const result = await directory.select({ provider: current.provider, model: current.model, reasoningEffort: target.id })
    const errCode = result.error?.code
    if (
      result.ok === false
      && (snapshot.routable === false || errCode === 'session/model-unavailable' || /model-unavailable|before sending a message/iu.test(result.error?.message ?? ''))
    ) return { ok: true }
    return { ok: result.ok !== false, ...(high != null ? { high } : {}) }
  } catch { return { ok: false } }
}

export async function applyTurnIntentWithSync(
  store: CabinetClientStore,
  sid: string,
  patch: { depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null },
  lang: 'zh' | 'en',
  hasExplicitSelection = true,
): Promise<void> {
  const prevDepth = store.getSnapshot().turnIntentBySession?.[sid]?.depthMode ?? 'quick'
  try { await store.setTurnIntent(sid, patch) } catch (err: unknown) { toastWarn(fmtErr(err, lang), { holdMs: 4200 }); return }
  if (patch.depthMode == null) return
  const sync = await syncDepthToNative(sid, patch.depthMode === 'deep', hasExplicitSelection)
  if (sync.ok) return
  const fallbackDepth = sync.high != null ? (sync.high ? 'deep' : 'quick') : prevDepth
  void store.setTurnIntent(sid, { depthMode: fallbackDepth }).catch(() => {})
  showCabinetToast(tr('原生档位当前不可切换，本轮已保留当前显示。', 'Native effort cannot change right now; kept current setting.', lang), { tone: 'warning', holdMs: 4200 })
}

export function createComposerControls(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: { sessionId?: string }) => ReactElement | null {
  return function CabinetComposerControls({ sessionId }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const [busy, lock] = useBusyLock()
    const [menuOpen, setMenuOpen] = useState(false)
    const [modelEpoch, bumpModel] = useState(0)
    const [svcEpoch, bumpSvc] = useState(0)
    const activeSid = sessionId ?? mountedSid(ctx)
    const syncingRef = useRef(false)
    const lastProjRef = useRef<{ sid: string; effort?: string } | undefined>(undefined)

    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    useEffect(() => {
      const onMd = (): void => { bumpModel(n => n + 1) }
      modelDirListeners.add(onMd)
      const stopSvc = subscribeOptionalServices(ctx, () => { bumpSvc(n => n + 1) })
      return () => { modelDirListeners.delete(onMd); stopSvc() }
    }, [])
    useEffect(() => {
      if (activeSid == null || modelDirectories == null) return undefined
      try { return modelDirectories.directoryFor(activeSid).store.subscribe?.(() => { bumpModel(n => n + 1) }) } catch { return undefined }
    }, [activeSid, modelEpoch])
    useEffect(() => {
      const sessions = readOptionalService(ctx, 'sessions')
      if (activeSid == null || sessions == null) return undefined
      let wasRun = false
      let stopStatus: (() => void) | undefined
      let stopModelSel: (() => void) | undefined
      const check = (): void => {
        const face = sessions.binding?.(activeSid)?.session?.projections?.faceOf?.('status')
        if (face != null && stopStatus == null) stopStatus = face.subscribe(check)
        const msFace = sessions.binding?.(activeSid)?.session?.projections?.faceOf?.('modelSelection')
        if (msFace != null && stopModelSel == null) stopModelSel = msFace.subscribe(() => { bumpModel(n => n + 1) })
        const snap = (face?.getSnapshot()
          ?? sessions.list?.getSnapshot().projectionsBySession?.[activeSid]?.values?.status) as { running?: boolean } | undefined
        const r = snap?.running === true
        if (wasRun && !r) void store.refresh(true)
        wasRun = r
      }
      check()
      const stopList = sessions.list?.subscribe?.(check)
      return () => { stopStatus?.(); stopModelSel?.(); stopList?.() }
    }, [activeSid, svcEpoch])
    useEffect(() => {
      if (activeSid == null) return
      const projEffort = readNativeModelState(ctx, activeSid).explicitEffort
      const prev = lastProjRef.current
      if (prev?.sid !== activeSid) {
        lastProjRef.current = { sid: activeSid, ...(projEffort != null ? { effort: projEffort } : {}) }
        return
      }
      if (projEffort == null || projEffort === prev.effort) return
      lastProjRef.current = { sid: activeSid, effort: projEffort }
      if (syncingRef.current) return
      const desired = effortToHigh(projEffort) ? 'deep' : 'quick'
      const curDepth = store.getSnapshot().turnIntentBySession?.[activeSid]?.depthMode ?? 'quick'
      if (desired !== curDepth) void store.setTurnIntent(activeSid, { depthMode: desired }).catch(() => {})
    }, [activeSid, modelEpoch, svcEpoch])

    if (activeSid == null) return null
    const primary = findPrimarySeat(state)
    if (primary == null || !isPrimarySurfaceSession(state, activeSid)) return null
    const nativeModel = readNativeModelState(ctx, activeSid)
    const intent = state.turnIntentBySession?.[activeSid] ?? { depthMode: 'quick' as const }
    const isDeep = nativeModel.high ?? (intent.depthMode === 'deep')
    const canToggleDepth = nativeModel.multiEffort
    const consultable = primary.canDispatch
      ? state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary.id && primary.canConsult.includes(s.id))
      : []
    const activeSeat = consultable.find(s => s.id === intent.delegateSeatId)
    const update = (patch: { depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null }): void => {
      lock(() => {
        syncingRef.current = patch.depthMode != null
        const proj = readProjectedModelSelection(ctx, activeSid)
        const hasExplicit = proj === undefined ? true : proj.next !== null && proj.next !== undefined
        return applyTurnIntentWithSync(store, activeSid, patch, lang, hasExplicit).finally(() => { syncingRef.current = false })
      })
    }
    const menuItems = [{ id: '__auto__', label: t('幕僚：自动路由', 'Team: Auto') }, ...consultable.map(s => ({ id: s.id, label: `${s.displayName} [${tierCode(s.preset, lang)}]` }))]
    const noDepthTitle = !canToggleDepth ? t('当前模型不支持调节思考深度', 'Current model has only one reasoning effort') : undefined

    return (
      <div className={styles.inputBar} data-testid="dsha-composer-controls">
        <div
          data-testid="dsha-input-depth-toggle"
          className={styles.segToggle}
          role="group"
          aria-label={t('思考深度', 'Thinking depth')}
          data-depth={isDeep ? 'deep' : 'quick'}
        >
          <button
            type="button"
            data-testid="dsha-input-depth-quick"
            className={cls(styles.segOpt, !isDeep && styles.on)}
            disabled={busy || !canToggleDepth}
            aria-pressed={!isDeep}
            title={noDepthTitle ?? t('随口快答 · 响应更快、不滥建流程', 'Quick reply · faster response')}
            onClick={() => { if (isDeep || intent.depthMode !== 'quick' || intent.explicitDepth !== true) update({ depthMode: 'quick' }) }}
          >
            {t('日常快答', 'Quick')}
          </button>
          <button
            type="button"
            data-testid="dsha-input-depth-deep"
            className={cls(styles.segOpt, isDeep && styles.on)}
            disabled={busy || !canToggleDepth}
            aria-pressed={isDeep}
            title={noDepthTitle ?? t('深度拆解 · 启用高思考与跨幕僚研判', 'Deep analysis · structured thinking')}
            onClick={() => { if (!isDeep || intent.depthMode !== 'deep') update({ depthMode: 'deep' }) }}
          >
            {NIcon('Think', 12)}
            {t('深度研判', 'Deep')}
          </button>
        </div>
        {consultable.length > 0 ? (
          <NMenu
            open={menuOpen}
            side="top"
            align="start"
            portal={true}
            selectedId={activeSeat?.id ?? '__auto__'}
            items={menuItems}
            onClose={() => { setMenuOpen(false) }}
            onSelect={(id) => { setMenuOpen(false); update({ delegateSeatId: id === '__auto__' ? null : id }) }}
            anchor={smBtn(
              activeSeat ? 'outline' : 'ghost',
              <span className={sharedStyles.cabRow} style={{ gap: '4px', flexWrap: 'nowrap' }}>
                {activeSeat ? (
                  <span
                    className={sharedStyles.seatDot}
                    style={{ background: activeSeat.color || 'var(--dsha-accent)', color: seatInk(activeSeat.color), width: '14px', height: '14px', fontSize: '9px' }}
                  >
                    {Array.from(activeSeat.badge || activeSeat.displayName)[0] ?? tr('专', 'S', lang)}
                  </span>
                ) : null}
                <span>{activeSeat ? t(`请 ${activeSeat.displayName}`, `Ask ${activeSeat.displayName}`) : t('幕僚：自动', 'Team: Auto')}</span>
                {NIcon('ChevronDown', 12)}
              </span>,
              () => { setMenuOpen(v => !v) },
              tid('dsha-input-delegate-select', { disabled: busy, 'aria-label': t('请幕僚协作', 'Collaborate with specialist'), 'aria-expanded': menuOpen }),
            )}
          />
        ) : null}
      </div>
    )
  }
}

export function registerComposerControls(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots == null) return
  if (typeof ctx.inject === 'function') {
    ctx.inject(['modelDirectories'], (scope) => {
      const svc = (typeof scope.get === 'function' ? scope.get('modelDirectories') : undefined) as { directoryFor?: (sid: string) => NativeModelDirectory } | undefined
      if (svc != null && typeof svc.directoryFor === 'function') {
        const bound = svc as { directoryFor: (sid: string) => NativeModelDirectory }
        modelDirectories = bound
        modelDirListeners.forEach((fn) => { fn() })
        const scopeWithEffect = scope as { effect?: (run: () => () => void, label?: string) => void }
        const target = typeof scopeWithEffect.effect === 'function' ? scopeWithEffect as { effect: (run: () => () => void, label?: string) => void } : ctx
        target.effect(() => () => {
          if (modelDirectories === bound) {
            modelDirectories = undefined
            modelDirListeners.forEach((fn) => { fn() })
          }
        }, 'cabinet-client: modelDirectories')
      }
    })
  }
  injectSlots(ctx, 'cabinet-client: composer controls', s => [
    s.inject('conversation.input.left', () =>
      s.register({ name: 'conversation.input.left', id: 'dsh-smart-assistant.composer-controls', order: 10 }, createComposerControls(ctx, store))),
  ])
}

export function registerCabinetCommands(ctx: ClientContext, store: CabinetClientStore): void {
  const wire = (cmd: CommandUiContract): (() => void) => {
    const disposers: Array<() => void> = []
    try {
      disposers.push(cmd.register({
        name: 'ask',
        label: () => tr('指定协作幕僚', 'Ask Specialist'),
        description: () => tr('为下一轮指定后台隔离幕僚或恢复自动路由', 'Pick a specialist advisor for the next turn'),
        available: s => isPrimarySurfaceSession(store.getSnapshot(), s.sessionId),
        ui: {
          kind: 'popupSelect',
          searchMode: 'fuzzy-label',
          searchLabels: () => ({ placeholder: tr('搜索幕僚名称或职责…', 'Search specialists…'), empty: tr('暂无可咨询幕僚', 'No specialists available'), noResults: tr('无匹配幕僚', 'No matching specialist') }),
          options: (s) => {
            const lang = currentProductLang()
            const st = store.getSnapshot()
            const primary = findPrimarySeat(st)
            const cur = s.sessionId ? st.turnIntentBySession?.[s.sessionId]?.delegateSeatId : undefined
            const list = primary?.canDispatch
              ? st.manifest.seats.filter(x => !x.disabled && x.id !== primary.id && primary.canConsult.includes(x.id))
              : []
            return Promise.resolve([{
              id: '__auto__',
              label: tr('自动路由（主理人统筹）', 'Auto route (Chief of Staff)', lang),
              detail: tr('按问题复杂度自动决定是否委派', 'Let your primary advisor decide', lang),
              active: cur == null,
            }, ...list.map(x => ({
              id: x.id, label: x.displayName, badge: tierCode(x.preset, lang), detail: x.roleSummary, active: cur === x.id,
            }))])
          },
          onSelect: async (opt, s) => {
            const lang = currentProductLang()
            if (!s.sessionId) return
            const next = opt.id === '__auto__' ? null : opt.id
            await store.setTurnIntent(s.sessionId, { delegateSeatId: next })
            toastOk(next === null ? tr('已恢复幕僚自动路由', 'Restored auto routing', lang) : tr(`下一轮将请「${opt.label}」协作`, `Next turn will consult ${opt.label}`, lang))
          },
        },
      }))
    } catch { /* ignore if host claimed */ }
    try {
      disposers.push(cmd.decorate({
        name: 'routine',
        available: s => isPrimarySurfaceSession(store.getSnapshot(), s.sessionId),
        ui: {
          kind: 'popupSelect',
          searchMode: 'fuzzy-label',
          searchLabels: () => {
            const lang = currentProductLang()
            return { placeholder: tr('搜索并立即试跑例行事务…', 'Search routines to run…', lang), empty: tr('暂无例行事务', 'No routines', lang), noResults: tr('无匹配项', 'No match', lang) }
          },
          options: () => {
            const lang = currentProductLang()
            const list = store.getSnapshot().routines ?? []
            return Promise.resolve(!list.length
              ? [{ id: '__manage__', label: tr('前往「例行事务」新建例行', 'Open Routines to create a routine', lang), detail: tr('当前尚未配置例行事务', 'No standing routines configured yet', lang) }]
              : list.map(r => ({ id: r.id, label: r.title, badge: r.enabled ? tr('已开启', 'ON', lang) : tr('已暂停', 'OFF', lang), detail: fmtRoutineTrigger(r, lang) })))
          },
          onSelect: async (opt) => {
            const lang = currentProductLang()
            if (opt.id === '__manage__') { ctx.layout?.selectPanel(CABINET_ROUTINES_PANEL_ID); return }
            try {
              const res = await store.runRoutine(opt.id)
              if (res.skipped === true) {
                toastWarn(res.notice ?? tr('当前没有可处理的新文件。', 'No new inbox files to process.', lang))
                return
              }
              toastOk(tr(`已触发「${res.routine.title}」`, `Triggered "${res.routine.title}"`, lang))
              if (res.sessionId != null) void ctx.uiWorkspace?.openSession(res.sessionId)
              ctx.layout?.selectPanel(null)
            } catch (e) { toastWarn(fmtErr(e, lang)) }
          },
        },
      }))
    } catch { /* optional host decoration */ }
    return () => { for (const d of disposers) d() }
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['commandUi'], (scope) => {
      const cmd = (typeof scope.get === 'function' ? scope.get('commandUi') : scope.commandUi) as CommandUiContract | undefined
      if (cmd != null) scope.effect(() => wire(cmd), 'cabinet-client: slash commands')
    })
  } else if (ctx.commandUi != null) {
    const cmd = ctx.commandUi
    ctx.effect(() => wire(cmd), 'cabinet-client: slash commands')
  }
}
