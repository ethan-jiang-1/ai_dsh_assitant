/**
 * Thin DSH-native web UI plugin assembly for `dsh-smart-assistant` (browser client surface).
 *
 * Consumes Cordis services injected by the shell and delegates domain logic to Layer 1 domains
 * (`board/`, `reader/`, `panels/`, `conversation/`). Built by `tsdown.config.ts` into a classic
 * CJS factory (`lib/client/index.js`) wrapped in `window.__ModuleLoader__.load(...)`.
 * @module dsh-smart-assistant/client
 */
import { registerActionBoard } from './board/action-board'
import { registerBrandAndHome } from './board/brand-and-home'
import { registerAmbientDock } from './conversation/ambient-dock'
import { registerAssistantActions } from './conversation/assistant-actions'
import { registerCabinetCommands, registerComposerControls } from './conversation/composer-controls'
import { registerGrowthSlots } from './conversation/growth-slots'
import { registerMatterCards } from './conversation/matter-cards'
import { registerSessionViews } from './conversation/session-views'
import { registerSidebarSlots } from './conversation/sidebar-slots'
import { registerSubagentPreviewComposer } from './conversation/subagent-preview-composer'
import { CabinetClientStore, isDispatchAlert, isDispatchRunning } from './contract/api'
import type { ClientContext } from './contract/contracts'
import { bindLocaleSource } from './contract/i18n'
import { registerToastOverlay } from './contract/primitives'
import { provideOptionalService } from './contract/runtime'
import { installThemeVars } from './contract/theme'
import { maybeFocusPrimaryOnDay0, registerCabinetPanel } from './panels/cabinet-panel'
import { registerMemoryHubPanel } from './panels/memory-hub-panel'
import { registerRoutinesPanel } from './panels/routines-panel'
import { registerRightSidebarReader } from './reader/reader-tab'

/** Cordis services required/watched before the client plugin assembly runs `apply`. */
export const inject = [
  'slots',
  'sidebarRightTabs',
  'sidebarRight',
  'uiWorkspace',
  'layout',
  'locale',
  'theme',
] as const

function registerOptionalBridge(ctx: ClientContext, name: 'sessions' | 'remote' | 'remote:userQuestions'): void {
  if (typeof ctx.inject !== 'function') return
  ctx.inject([name], (scope) => {
    const svc: unknown = scope.get?.(name)
      ?? (name === 'remote:userQuestions' ? scope.remote?.userQuestions : Reflect.get(scope, name))
    if (svc != null && typeof scope.effect === 'function') {
      scope.effect(() => provideOptionalService(ctx, name, svc), `cabinet-client: optional ${name}`)
    }
  })
}

function registerClientPolling(ctx: ClientContext, store: CabinetClientStore): void {
  ctx.effect(() => {
    const ac = new AbortController()
    let stopRetry: (() => void) | undefined
    void store.refresh().then(() => { if (!ac.signal.aborted) stopRetry = maybeFocusPrimaryOnDay0(ctx, store, ac.signal) })
    let pollTimer: ReturnType<typeof setTimeout> | undefined
    const clearPoll = (): void => { if (pollTimer != null) { clearTimeout(pollTimer); pollTimer = undefined } }
    const schedule = (): void => {
      clearPoll()
      if (ac.signal.aborted || (typeof document !== 'undefined' && document.hidden)) return
      const st = store.getSnapshot()
      // Only a real running/approval handoff justifies the 2 s cadence. Unread/active matters are
      // sticky user state and used to pin the client to 30 heavy polls/minute indefinitely.
      const fast = (st.activeDispatches ?? []).some(d => isDispatchRunning(d) || isDispatchAlert(d))
      pollTimer = setTimeout(() => {
        pollTimer = undefined
        if (!ac.signal.aborted && !(typeof document !== 'undefined' && document.hidden)) void store.refresh(true).finally(schedule)
      }, fast ? 2_000 : 6_000)
    }
    const onVis = (): void => {
      if (typeof document !== 'undefined' && !document.hidden) {
        void store.refresh(true)
        schedule()
      } else {
        clearPoll()
      }
    }
    const stopSub = store.subscribe(() => {
      if (pollTimer == null && !(typeof document !== 'undefined' && document.hidden)) schedule()
    })
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis)
    schedule()
    return () => {
      ac.abort()
      stopRetry?.()
      clearPoll()
      stopSub()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis)
    }
  }, 'cabinet-client: initial fetch & polling')
}

/**
 * Cordis browser-client entry function mounted by `window.__ModuleLoader__.load(...)`.
 * @param ctx - Client plugin context providing UI slots, navigation, theme, locale, and optional services.
 */
export function apply(ctx: ClientContext): void {
  const store = new CabinetClientStore()
  installThemeVars(ctx)
  registerToastOverlay(ctx)
  if (ctx.locale != null) ctx.effect(() => bindLocaleSource(ctx.locale), 'cabinet-client: locale')
  registerOptionalBridge(ctx, 'sessions')
  registerOptionalBridge(ctx, 'remote')
  registerOptionalBridge(ctx, 'remote:userQuestions')
  registerBrandAndHome(ctx, store)
  registerActionBoard(ctx, store)
  registerSidebarSlots(ctx, store)
  registerSessionViews(ctx, store)
  registerSubagentPreviewComposer(ctx, store)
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
  registerClientPolling(ctx, store)
}
