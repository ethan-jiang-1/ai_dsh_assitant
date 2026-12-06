/** V5 Browser client entry (`dsh-smart-assistant/client`): mounts native DSH slots (<= 340,000 non-WS chars budget). */
import { registerActionBoard } from './action-board'
import { registerAmbientDock } from './ambient-dock'
import { CabinetClientStore, isDispatchRunning, isMatterUnread } from './api'
import { registerAssistantActions } from './assistant-actions'
import { registerBrandAndHome } from './brand-and-home'
import { maybeFocusPrimaryOnDay0, registerCabinetPanel } from './cabinet-panel'
import { registerCabinetCommands, registerComposerControls } from './composer-controls'
import { registerGrowthSlots } from './growth-slots'
import { registerMatterCards } from './matter-cards'
import { registerMemoryHubPanel } from './memory-hub-panel'
import type { ClientContext, ClientRequire, ModuleLoaderFacade } from './chrome/contracts'
import { bindLocaleSource } from './chrome/i18n'
import { registerToastOverlay, resetPrimitivesCache } from './chrome/primitives'
import { bindClientRequire, provideOptionalService } from './chrome/runtime'
import { installThemeVars } from './chrome/theme'
import { SourceLinkedReader } from './home/source-linked-reader'
import { MarkdownSafe } from './hub/markdown-safe'
import { registerRightSidebarReader } from './reader-tab'
import { registerRoutinesPanel } from './routines-panel'
import { registerSessionViews } from './session-views'
import { registerSidebarSlots } from './sidebar-slots'

const inject = ['slots', 'sidebarRightTabs', 'sidebarRight', 'uiWorkspace', 'layout', 'locale', 'theme']

function applyCabinetClient(ctx: ClientContext, store: CabinetClientStore = new CabinetClientStore()): CabinetClientStore {
  installThemeVars(ctx)
  registerToastOverlay(ctx)
  if (ctx.locale !== undefined) ctx.effect(() => bindLocaleSource(ctx.locale), 'cabinet-client: locale')
  if (typeof ctx.inject === 'function') for (const name of ['sessions', 'remote', 'remote.userQuestions'] as const) {
    ctx.inject([name], scope => {
      const svc = scope.get?.(name) ?? (name === 'remote.userQuestions' ? scope.remote?.userQuestions : (scope as unknown as Readonly<Record<string, unknown>>)[name])
      if (svc !== undefined) scope.effect(() => provideOptionalService(ctx, name, svc), `cabinet-client: optional ${name}`)
    })
  }
  registerBrandAndHome(ctx, store)
  registerActionBoard(ctx, store)
  registerSidebarSlots(ctx, store)
  registerSessionViews(ctx, store)
  registerComposerControls(ctx, store)
  registerCabinetCommands(ctx, store)
  registerMatterCards(ctx, store)
  registerGrowthSlots(ctx, store)
  registerAssistantActions(ctx, store)
  registerAmbientDock(ctx, store)
  registerMemoryHubPanel(ctx, store)
  registerRoutinesPanel(ctx, store)
  registerCabinetPanel(ctx, store)
  registerRightSidebarReader(ctx, store)
  ctx.effect(() => {
    const ac = new AbortController(); let stopRetry: (() => void) | undefined
    void store.refresh().then(() => { if (!ac.signal.aborted) stopRetry = maybeFocusPrimaryOnDay0(ctx, store, ac.signal) })
    let pollTimer: ReturnType<typeof setTimeout> | undefined
    const clearPoll = (): void => { if (pollTimer !== undefined) { clearTimeout(pollTimer); pollTimer = undefined } }
    const schedule = (): void => {
      clearPoll()
      if (ac.signal.aborted || (typeof document !== 'undefined' && document.hidden)) return
      const st = store.getSnapshot()
      const fast = (st.activeDispatches ?? []).some(d => isDispatchRunning(d) || d.status === 'waiting_approval')
        || (st.matters ?? []).some(m => m.status === 'active' || isMatterUnread(m))
      pollTimer = setTimeout(() => { pollTimer = undefined; if (!ac.signal.aborted && !(typeof document !== 'undefined' && document.hidden)) void store.refresh(true).finally(schedule) }, fast ? 2_000 : 6_000)
    }
    const onVis = (): void => { if (typeof document !== 'undefined' && !document.hidden) { void store.refresh(true); schedule() } else clearPoll() }
    const stopSub = store.subscribe(() => { if (pollTimer === undefined && !(typeof document !== 'undefined' && document.hidden)) schedule() })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis)
    schedule()
    return () => {
      ac.abort(); stopRetry?.(); clearPoll(); stopSub()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis)
    }
  }, 'cabinet-client: initial fetch & polling')
  return store
}

function clientFactory(require: ClientRequire): Record<string, unknown> {
  bindClientRequire(require)
  resetPrimitivesCache()
  return {
    inject,
    apply(ctx: ClientContext): void { applyCabinetClient(ctx) },
    readerPrimitives: { SourceLinkedReader, MarkdownSafe, installThemeVars },
  }
}

const facade = (globalThis as { __ModuleLoader__?: ModuleLoaderFacade }).__ModuleLoader__
if (facade !== undefined) facade.load({ id: 'dsh-smart-assistant', factory: clientFactory })
