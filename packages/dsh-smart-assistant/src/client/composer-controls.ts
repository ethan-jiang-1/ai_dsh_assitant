/** Native `conversation.input.left` composer controls (depth toggle + frosted Menu specialist picker) + `ctx.commandUi` slash popups (`/ask`, `/routine`). */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, isPrimarySurfaceSession, useCabinetState } from './api'
import { fmtRoutineTrigger } from './chrome/cards'
import type { ClientContext, CommandUiContract } from './chrome/contracts'
import { CABINET_ROUTINES_PANEL_ID } from './routines-panel'
import { currentProductLang, fmtErr, tr, useT } from './chrome/i18n'
import { NIcon, NMenu, showCabinetToast, smBtn } from './chrome/primitives'
import { createElement as ce, reactSurface, readOptionalService, subscribeOptionalServices, type El } from './chrome/runtime'

const tierCode = (preset: string, lang: 'zh' | 'en'): string => preset === 'cabinet-sealed' ? tr('断网', 'Offline', lang) : preset === 'cabinet-external' ? tr('外联', 'Web', lang) : tr('协调', 'Coord', lang)

type NativeModelDirectory = {
  store: {
    getSnapshot: () => { current: { provider: string;
        model: string;
        reasoningEffort?: string } | null;
      routable?: boolean | null;
      groups: readonly { models: readonly { id: string;
          reasoning?: { efforts: readonly { id: string }[] } }[] }[] }
    subscribe?: (listener: () => void) => () => void
  }
  load?: () => Promise<ReturnType<NativeModelDirectory['store']['getSnapshot']>>
  select: (selection: { provider: string; model: string; reasoningEffort?: string }) => Promise<{ ok?: boolean; error?: { message?: string } }>
}

/** BUG-129: the vendor per-session model selection service, bound once (optional dependency). */
let modelDirectories: { directoryFor: (sid: string) => NativeModelDirectory } | undefined
const modelDirListeners = new Set<() => void>()
const effortToHigh = (effort: string | undefined): boolean | undefined =>
  effort === 'medium' || effort === 'high' || effort === 'max' ? true : effort === 'low' || effort === 'off' ? false : undefined

function readProjectedModelSelection(ctx: ClientContext, sid: string | undefined): { next?: { reasoningEffort?: string } | null; lastUsed?: { reasoningEffort?: string } | null } | undefined {
  const sessions = sid !== undefined ? readOptionalService<ClientContext['sessions']>(ctx, 'sessions') : undefined
  return sessions === undefined ? undefined
    : (sessions.binding?.(sid!)?.session?.projections?.faceOf?.('modelSelection')?.getSnapshot()
      ?? sessions.list?.getSnapshot().projectionsBySession?.[sid!]?.values?.modelSelection) as { next?: { reasoningEffort?: string } | null;
    lastUsed?: { reasoningEffort?: string } | null } | undefined
}

function readNativeModelState(ctx: ClientContext, sid: string | undefined): { multiEffort: boolean; high?: boolean; explicitEffort?: string } {
  if (sid === undefined || modelDirectories === undefined) return { multiEffort: true }
  try {
    const snap = modelDirectories.directoryFor(sid).store.getSnapshot(), cur = snap.current; if (cur === null) return { multiEffort: true }
    const efforts = snap.groups.flatMap(g => g.models).find(m => m.id === cur.model)?.reasoning?.efforts ?? [], proj = readProjectedModelSelection(ctx, sid)
    if (proj !== undefined) {
      if (proj.next === null || proj.next === undefined) return { multiEffort: efforts.length > 1 }
      const effort = proj.next.reasoningEffort ?? cur.reasoningEffort, high = effortToHigh(effort)
      return { multiEffort: efforts.length > 1, ...(high !== undefined ? { high } : {}), ...(effort !== undefined ? { explicitEffort: effort } : {}) }
    }
    const high = effortToHigh(cur.reasoningEffort); return { multiEffort: efforts.length > 1, ...(high !== undefined ? { high } : {}) }
  } catch { return { multiEffort: true } }
}

/** Move the native effort to the tier the toggle claims; `high` mirrors what the row actually shows. */
export async function syncDepthToNative(sid: string, deep: boolean, hasExplicitSelection = true): Promise<{ ok: boolean; high?: boolean }> {
  if (modelDirectories === undefined) return { ok: true }
  try {
    const directory = modelDirectories.directoryFor(sid)
    let snapshot = directory.store.getSnapshot(); if (snapshot.current === null && typeof directory.load === 'function') snapshot = await directory.load().catch(() => snapshot)
    const current = snapshot.current; if (current === null) return { ok: true }
    const high = effortToHigh(current.reasoningEffort), efforts = snapshot.groups.flatMap(g => g.models).find(m => m.id === current.model)?.reasoning?.efforts ?? []
    if (efforts.length === 0) return { ok: true }
    if (deep && current.reasoningEffort === 'max' && hasExplicitSelection) return { ok: true, high: true }
    const target = deep ? (efforts.find(e => e.id === 'high') ?? (efforts.length > 1 && efforts.at(-1)?.id !== 'low' ? efforts.at(-1) : undefined))
      : (efforts.find(e => e.id === 'low') ?? (efforts.length > 1 && efforts[0]?.id !== 'high' ? efforts[0] : undefined))
    if (target === undefined) return { ok: false, ...(high !== undefined ? { high } : {}) }
    if (hasExplicitSelection && target.id === current.reasoningEffort) return { ok: true, ...(high !== undefined ? { high } : {}) }
    const result = await directory.select({ provider: current.provider, model: current.model, reasoningEffort: target.id }), errCode = (result?.error as { code?: string } | undefined)?.code
    if (result?.ok === false && (snapshot.routable === false || errCode === 'session/model-unavailable' || /model-unavailable|before sending a message/iu.test(result.error?.message ?? ''))) return { ok: true }
    return { ok: result?.ok !== false, ...(high !== undefined ? { high } : {}) }
  } catch { return { ok: false } }
}
export async function applyTurnIntentWithSync(store: CabinetClientStore, sid: string, patch: { depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null }, lang: 'zh' | 'en',
  hasExplicitSelection = true): Promise<void> {
  const prevDepth = store.getSnapshot().turnIntentBySession?.[sid]?.depthMode ?? 'quick'
  try { await store.setTurnIntent(sid, patch) } catch (err: unknown) { showCabinetToast(fmtErr(err, lang), { tone: 'warning', holdMs: 4200 }); return }
  if (patch.depthMode === undefined) return
  const sync = await syncDepthToNative(sid, patch.depthMode === 'deep', hasExplicitSelection); if (sync.ok) return
  const fallbackDepth = sync.high !== undefined ? (sync.high ? 'deep' : 'quick') : prevDepth
  void store.setTurnIntent(sid, { depthMode: fallbackDepth }).catch(() => {})
  showCabinetToast(tr('原生档位当前不可切换，本轮已保留当前显示。', 'Native effort cannot change right now; kept current setting.', lang), { tone: 'warning', holdMs: 4200 })
}
export function createComposerControls(ctx: ClientContext, store: CabinetClientStore): (props: { sessionId?: string }) => El | null {
  return function CabinetComposerControls({ sessionId }) {
    const [lang, t] = useT(), { useEffect, useRef, useState } = reactSurface(), state = useCabinetState(store), [busy, setBusy] = useState(false), [menuOpen, setMenuOpen] = useState(false),
      [modelEpoch, bumpModel] = useState(0), [svcEpoch, bumpSvc] = useState(0), activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot(), syncingRef = useRef(false),
        lastProjRef = useRef<{ sid: string;
      effort?: string } | undefined>(undefined)
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    useEffect(() => { const onMd = () =>
      bumpModel(n => n + 1);
      modelDirListeners.add(onMd);
      const stopSvc = subscribeOptionalServices(ctx, () => bumpSvc(n => n + 1));
      return () => { modelDirListeners.delete(onMd);
        stopSvc() } }, [ctx.root])
    useEffect(() => {
      if (activeSid === undefined || modelDirectories === undefined) return undefined
      try { return modelDirectories.directoryFor(activeSid).store.subscribe?.(() => bumpModel(n => n + 1)) } catch { return undefined }
    }, [activeSid, modelEpoch])
    useEffect(() => {
      const sessions = readOptionalService<ClientContext['sessions']>(ctx, 'sessions')
      if (activeSid === undefined || sessions === undefined) return undefined
      let wasRun = false, stopStatus: (() => void) | undefined, stopModelSel: (() => void) | undefined
      const check = (): void => {
        const face = sessions.binding?.(activeSid)?.session?.projections?.faceOf?.('status')
        if (face !== undefined && stopStatus === undefined) stopStatus = face.subscribe?.(check)
        const msFace = sessions.binding?.(activeSid)?.session?.projections?.faceOf?.('modelSelection')
        if (msFace !== undefined && stopModelSel === undefined) stopModelSel = msFace.subscribe?.(() => bumpModel(n => n + 1))
        const snap = (face?.getSnapshot() ?? sessions.list?.getSnapshot().projectionsBySession?.[activeSid]?.values?.status) as { running?: boolean } | undefined
        const r = snap?.running === true; if (wasRun && !r) void store.refresh(true); wasRun = r
      }
      check(); const stopList = sessions.list?.subscribe?.(check); return () => { stopStatus?.(); stopModelSel?.(); stopList?.() }
    }, [activeSid, svcEpoch])
    useEffect(() => {
      if (activeSid === undefined) return
      const projEffort = readNativeModelState(ctx, activeSid).explicitEffort
      const prev = lastProjRef.current
      if (prev?.sid !== activeSid) { lastProjRef.current = { sid: activeSid, ...(projEffort !== undefined ? { effort: projEffort } : {}) }; return }
      if (projEffort === undefined || projEffort === prev.effort) return
      lastProjRef.current = { sid: activeSid, effort: projEffort }
      if (syncingRef.current) return
      const desired = effortToHigh(projEffort) ? 'deep' : 'quick', curDepth = store.getSnapshot().turnIntentBySession?.[activeSid]?.depthMode ?? 'quick'
      if (desired !== curDepth) void store.setTurnIntent(activeSid, { depthMode: desired }).catch(() => {})
    }, [activeSid, modelEpoch, svcEpoch])
    if (activeSid === undefined) return null
    const primary = findPrimarySeat(state)
    if (primary === undefined || !isPrimarySurfaceSession(state, activeSid)) return null
    const nativeModel = readNativeModelState(ctx, activeSid), intent = state.turnIntentBySession?.[activeSid] ?? { depthMode: 'quick' as const }
    const isDeep = nativeModel.high ?? (intent.depthMode === 'deep'), canToggleDepth = nativeModel.multiEffort
    const consultable = primary.canDispatch ? state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary.id && primary.canConsult.includes(s.id)) : []
    const activeSeat = consultable.find(s => s.id === intent.delegateSeatId)
    const update = (patch: { depthMode?: 'quick' | 'deep'; delegateSeatId?: string | null }): void => {
      if (busy) return; setBusy(true); syncingRef.current = patch.depthMode !== undefined
      const proj = readProjectedModelSelection(ctx, activeSid), hasExplicit = proj === undefined ? true : proj.next !== null && proj.next !== undefined
      void applyTurnIntentWithSync(store, activeSid, patch, lang, hasExplicit).finally(() => { syncingRef.current = false; setBusy(false) })
    }
    const menuItems = [{ id: '__auto__', label: t('幕僚：自动路由', 'Team: Auto') }, ...consultable.map(s => ({ id: s.id, label: `${s.displayName} [${tierCode(s.preset, lang)}]` }))]
    const noDepthTitle = !canToggleDepth ? t('当前模型不支持调节思考深度', 'Current model has only one reasoning effort') : undefined

    return ce('div', { className: 'dsha-input-bar', 'data-testid': 'dsha-composer-controls' },
      ce('div', { className: 'dsha-seg-toggle', role: 'group', 'aria-label': t('思考深度', 'Thinking depth'), 'data-testid': 'dsha-input-depth-toggle', 'data-depth': isDeep ? 'deep' : 'quick' },
        ce('button', {
          type: 'button',
          className: `dsha-seg-opt${!isDeep ? ' on' : ''}`,
          disabled: busy || !canToggleDepth,
          'aria-pressed': !isDeep,
          'data-testid': 'dsha-input-depth-quick',
          title: noDepthTitle ?? t('随口快答 · 响应更快、不滥建流程', 'Quick reply · faster response'),
          onClick: () => { if (isDeep || intent.depthMode !== 'quick' || intent.explicitDepth !== true) update({ depthMode: 'quick' }) },
        }, t('日常快答', 'Quick')),
        ce('button', {
          type: 'button',
          className: `dsha-seg-opt${isDeep ? ' on' : ''}`,
          disabled: busy || !canToggleDepth,
          'aria-pressed': isDeep,
          'data-testid': 'dsha-input-depth-deep',
          title: noDepthTitle ?? t('深度拆解 · 启用高思考与跨幕僚研判', 'Deep analysis · structured thinking'),
          onClick: () => { if (!isDeep || intent.depthMode !== 'deep') update({ depthMode: 'deep' }) },
        }, NIcon('Think', 12), t('深度研判', 'Deep'))),
      consultable.length > 0 ? NMenu({
        open: menuOpen, side: 'top', align: 'start', portal: true, selectedId: activeSeat?.id ?? '__auto__', items: menuItems,
        onClose: () => setMenuOpen(false), onSelect: id => { setMenuOpen(false); update({ delegateSeatId: id === '__auto__' ? null : id }) },
        anchor: smBtn(activeSeat ? 'outline' : 'ghost',
          ce('span', { className: 'dsha-cab-row', style: { gap: '4px', flexWrap: 'nowrap' } }, activeSeat
            ? ce('span', { className: 'dsha-seat-dot', style: { background: activeSeat.color || 'var(--dsha-accent)', width: '14px', height: '14px', fontSize: '9px' } },
              Array.from(activeSeat.badge || activeSeat.displayName)[0] ?? '专') : null,
                ce('span', undefined, activeSeat
                  ? t(`请 ${activeSeat.displayName}`, `Ask ${activeSeat.displayName}`) : t('幕僚：自动', 'Team: Auto')), NIcon('ChevronDown', 12)), () => setMenuOpen(v => !v),
                    { disabled: busy, 'aria-label': t('请幕僚协作', 'Collaborate with specialist'), 'aria-expanded': menuOpen, 'data-testid': 'dsha-input-delegate-select' }),
      }) : null)
  }
}

export function registerComposerControls(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  if (typeof ctx.inject === 'function') ctx.inject(['modelDirectories'], scope => {
    const svc = (typeof scope.get === 'function' ? scope.get('modelDirectories') : undefined) as { directoryFor?: (sid: string) => NativeModelDirectory } | undefined
    if (svc !== undefined && typeof svc.directoryFor === 'function') {
      const bound = svc as { directoryFor: (sid: string) => NativeModelDirectory }; modelDirectories = bound; modelDirListeners.forEach(fn => fn())
      const target = typeof (scope as { effect?: unknown }).effect === 'function' ? (scope as { effect: (run: () => () => void, label?: string) => void }) : ctx
      target.effect(() => () => { if (modelDirectories === bound) { modelDirectories = undefined; modelDirListeners.forEach(fn => fn()) } }, 'cabinet-client: modelDirectories')
    }
  })
  ctx.effect(() => { const d = slots.inject('conversation.input.left', () =>
    slots.register({ name: 'conversation.input.left', id: 'dsh-smart-assistant.composer-controls', order: 10 }, createComposerControls(ctx, store) as never));
    return () => { if (typeof d === 'function') (d as () => void)() } }, 'cabinet-client: composer controls')
}

export function registerCabinetCommands(ctx: ClientContext, store: CabinetClientStore): void {
  const wire = (cmd: CommandUiContract): (() => void) => {
    const disposers: Array<() => void> = []
    try {
      disposers.push(cmd.register({
        name: 'ask', label: () => tr('指定协作幕僚', 'Ask Specialist'), description: () => tr('为下一轮指定后台隔离幕僚或恢复自动路由', 'Pick a specialist advisor for the next turn'),
        available: s => isPrimarySurfaceSession(store.getSnapshot(), s.sessionId),
        ui: {
          kind: 'popupSelect', searchMode: 'fuzzy-label',
          searchLabels: () => ({ placeholder: tr('搜索幕僚名称或职责…', 'Search specialists…'), empty: tr('暂无可咨询幕僚', 'No specialists available'), noResults: tr('无匹配幕僚', 'No matching specialist') }),
          options: async s => {
            const lang = currentProductLang(), st = store.getSnapshot(), primary = findPrimarySeat(st), cur = s.sessionId ? st.turnIntentBySession?.[s.sessionId]?.delegateSeatId : undefined
            const list = primary?.canDispatch ? st.manifest.seats.filter(x => !x.disabled && x.id !== primary.id && primary.canConsult.includes(x.id)) : []
            return [{ id: '__auto__', label: tr('自动路由（主理人统筹）', 'Auto route (Chief of Staff)', lang), detail: tr('按问题复杂度自动决定是否委派', 'Let your primary advisor decide', lang),
              active: cur === undefined }, ...list.map(x => ({ id: x.id, label: x.displayName, badge: tierCode(x.preset, lang), detail: x.roleSummary, active: cur === x.id }))]
          },
          onSelect: async (opt, s) => {
            const lang = currentProductLang()
            if (!s.sessionId) return; const next = opt.id === '__auto__' ? null : opt.id
            await store.setTurnIntent(s.sessionId, { delegateSeatId: next })
            showCabinetToast(next === null ? tr('已恢复幕僚自动路由', 'Restored auto routing', lang) : tr(`下一轮将请「${opt.label}」协作`, `Next turn will consult ${opt.label}`, lang), { tone: 'success' })
          },
        },
      }))
    } catch { /* ignore if host claimed */ }
    try {
      disposers.push(cmd.decorate({
        name: 'routine', available: () => true,
        ui: {
          kind: 'popupSelect', searchMode: 'fuzzy-label',
          searchLabels: () => { const lang = currentProductLang();
            return { placeholder: tr('搜索并立即试跑常规流程…', 'Search routines to run…', lang), empty: tr('暂无常规流程', 'No routines', lang), noResults: tr('无匹配流程', 'No match', lang) } },
          options: async () => { const lang = currentProductLang(), list = store.getSnapshot().routines ?? [];
            return list.length === 0
              ? [{ id: '__manage__', label: tr('前往「流程规则」新建常规流程', 'Open Flow rules to create a routine', lang), detail: tr('当前尚未配置例行流程', 'No standing routines configured yet', lang) }]
              : list.map(r => ({ id: r.id, label: r.title, badge: r.enabled ? tr('已开启', 'ON', lang) : tr('已暂停', 'OFF', lang), detail: fmtRoutineTrigger(r, lang) })) },
          onSelect: async opt => { const lang = currentProductLang();
            if (opt.id === '__manage__') { ctx.layout?.selectPanel(CABINET_ROUTINES_PANEL_ID); return }
            try { const res = await store.runRoutine(opt.id);
              if (res.skipped === true) { showCabinetToast(res.notice ?? tr('当前没有可处理的新文件。', 'No new inbox files to process.', lang), { tone: 'warning' });
                return } showCabinetToast(tr(`已触发「${res.routine.title}」`, `Triggered "${res.routine.title}"`, lang), { tone: 'success' });
                  if (res.sessionId !== undefined) ctx.uiWorkspace?.openSession(res.sessionId);
                    ctx.layout?.selectPanel(null) } catch (e) { showCabinetToast(fmtErr(e, lang), { tone: 'warning' }) } },
        },
      }))
    } catch { /* optional host decoration */ }
    return () => { for (const d of disposers) d() }
  }
  if (typeof ctx.inject === 'function') ctx.inject(['commandUi'],
    scope => { const cmd = (typeof scope.get === 'function' ? scope.get('commandUi') : scope.commandUi) as CommandUiContract | undefined;
      if (cmd !== undefined) scope.effect(() => wire(cmd), 'cabinet-client: slash commands') })
  else if (ctx.commandUi !== undefined) { const cmd = ctx.commandUi; ctx.effect(() => wire(cmd), 'cabinet-client: slash commands') }
}
