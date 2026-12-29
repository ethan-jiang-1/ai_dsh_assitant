/**
 * Bivariant component signature for DSH UI slot registrations: accepts any React function component
 * regardless of its slot-specific props type while rejecting non-callable values without `as never`.
 */
export type SlotComponent = { bivarianceHack(props: unknown): unknown }['bivarianceHack']

/** Type-only structural mirrors of vendor client contracts (erased at emit; zero bundle cost). */
export interface SlotsRegistry {
  inject(name: string, contribute: () => unknown): unknown
  register(declaration: { name: string; [key: string]: unknown }, component: SlotComponent): unknown
}
export interface SidebarRightGuideEntry {
  id: string
  order: number
  title: () => string
  description?: () => string
  icon?: (props: { size: number }) => unknown
}
export interface SidebarRightTabDefinition {
  id: string
  kind: string
  /** Each open by kind creates independent content; omission keeps one page per kind per pane. */
  multiple?: boolean
  /** Keep a visited body mounted through hiding, session changes and docking. */
  keepMounted?: boolean
  patterns?: readonly string[]
  /** Optional upstream: the host applies its own default when a provider omits it. */
  priority?: 'extension' | 'builtin' | 'fallback'
  canOpen?: (address: string) => boolean
  title: (address: string) => string
  guide?: readonly SidebarRightGuideEntry[]
}
export interface SidebarRightTabsRegistry { register(definition: SidebarRightTabDefinition): () => void }
export interface SidebarRightTabActions {
  close: () => void
  openTab: (kind: string, options?: { replaceTab?: boolean; params?: unknown }) => void
}
export interface SidebarRightTabInfo {
  sidebar: {
    expanded: boolean
    fullscreen: boolean
  }
  panel: { id: string }
  tab: {
    id: string
    kind: string
    contentId: string
    visible: boolean
    navigation: {
      revision: number
      params?: unknown
    }
    actions: SidebarRightTabActions
  }
}
export interface DirectoryListingView {
  path: string
  home?: string
  crumbs?: readonly {
    name: string
    path: string
  }[]
  entries: readonly {
    name: string
    path: string
    hidden?: boolean
  }[]
  truncated?: boolean
}
export interface ThemeTokenPair { light: string; dark: string }
export interface ThemeRegistrySurface { overrideTokens(source: string, tokens: Record<string, ThemeTokenPair>): () => void }
export interface CommandSelectOption {
  id: string
  label: string
  badge?: string
  detail?: string
  group?: { name: string; label: string }
  active?: boolean
}
export interface CommandSessionRef { sessionId?: string }
export interface CommandContribution {
  name: string
  label?(): string
  description?(): string
  icon?: (props: { size?: number }) => unknown
  available(session: CommandSessionRef): boolean
  ui:
    | {
      kind: 'action'
      run(session: CommandSessionRef): void
    }
    | {
      kind: 'popupSelect'
      searchMode?: 'substring' | 'fuzzy-label'
      searchLabels?(): {
        placeholder: string
        empty: string
        noResults: string
      }
      options(session: CommandSessionRef, signal: AbortSignal): Promise<readonly CommandSelectOption[]>
      onSelect(option: CommandSelectOption, session: CommandSessionRef): void | Promise<void>
    }
}
export interface CommandUiContract {
  register(contribution: CommandContribution): () => void
  decorate(decoration: Omit<CommandContribution, 'label' | 'description' | 'icon'>): () => void
  dismiss(name: string): void
}
export interface ClientContext {
  /**
   * Legacy Cordis root field — DSH 0.3.0 / Cordis 4.2 removed `ctx.root` (reading it on a child
   * context throws). Real contexts expose the root as `ctx[Context.root]`
   * (`Symbol.for('cordis.root')`), which the optional-service helpers read. The plain `root`
   * field survives only as a structural test fixture hook.
   */
  root?: object
  /** Cordis 4.2 root accessor (`Context.root` symbol); structural mirror so tests may supply it. */
  readonly [key: symbol]: unknown
  effect: (install: () => () => void, label?: string) => unknown
  slots?: SlotsRegistry
  sidebarRightTabs?: SidebarRightTabsRegistry
  inject?: (deps: readonly string[], callback: (scope: ClientContext) => void) => unknown
  get?: (name: string) => unknown
  commandUi?: CommandUiContract
  theme?: ThemeRegistrySurface
  locale?: {
    register(ns: string, dicts: { zh: Record<string, string>; en: Record<string, string> }): () => void
    getSnapshot?(): { active: string }
    subscribe?(listener: () => void): () => void
  }
  sidebarRight?: {
    mounted?: {
      getSnapshot(): string | undefined
      subscribe?(listener: () => void): () => void
    }
    isExpanded?: () => boolean
    toggleExpanded?: () => void
    openTab: (kind: string, options?: { params?: unknown; revealIfOpened?: boolean; preferNewPane?: boolean }) => void
    openResource?: (
      address: string,
      options?: { kind?: string; params?: unknown; revealIfOpened?: boolean; preferNewPane?: boolean },
    ) => void
  }
  layout?: {
    panelInfo: { getSnapshot: () => { activePanelId: string | null }; subscribe(listener: () => void): () => void }
    selectPanel: (panelId: string | null) => void
  }
  uiWorkspace?: {
    openSession(target: string): void | Promise<unknown>
    archiveSession?(sessionId: string, options?: { stopActivity?: boolean }): Promise<void>
    unarchiveSession?(sessionId: string): Promise<void>
    pickDirectory?(): Promise<string | null>
    listDirectory?(path?: string): Promise<DirectoryListingView>
  }
  sessions?: {
    binding?(sessionId: string): {
      session?: {
        /** Native turn cancel on the bound session face (mirror of `ui-conversation` `service.cancel`). */
        cancel?(): Promise<{ ok: boolean; error?: { code?: string; message?: string } | undefined }>
        projections?: {
          faceOf?(name: string): { getSnapshot(): unknown; subscribe(listener: () => void): () => void } | undefined
        }
      }
    } | undefined
    list?: {
      getSnapshot(): {
        byId?: Record<string, {
          blank?: boolean
          title?: string
          displayTitle?: string
          retainedBy?: { mainView?: number }
        } | undefined>
        projectionsBySession?: Record<string, { values?: Record<string, unknown> } | undefined>
      }
      subscribe?(listener: () => void): () => void
    }
  }
  remote?: {
    userQuestions?: {
      answer?(
        sessionId: string,
        callId: string,
        answer: unknown,
      ): Promise<{ ok: boolean; value?: boolean; error?: { message: string } }>
    }
  }
}

/** Mirror of native `ui-session` `SessionStatus` used by the sidebar board. */
export interface SessionStatus {
  readonly running: boolean | undefined
  readonly pendingInteraction: unknown
  readonly completionUnread: boolean
}
