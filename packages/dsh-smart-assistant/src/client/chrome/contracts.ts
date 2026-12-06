/** Type-only structural mirrors of vendor client contracts (erased at emit; zero bundle cost). */
export interface SlotsRegistry {
  inject(name: string, contribute: () => unknown): unknown
  register(declaration: { name: string; [key: string]: unknown }, component: (props: never) => unknown): unknown
}
export interface SidebarRightGuideEntry { readonly id: string; readonly order: number; readonly title: () => string; readonly description?: () => string; readonly icon?: (props: { size: number }) => unknown }
export interface SidebarRightTabDefinition {
  readonly id: string; readonly kind: string; readonly patterns?: readonly string[]; readonly priority: 'extension' | 'builtin' | 'fallback'
  readonly canOpen?: (address: string) => boolean; readonly title: (address: string) => string; readonly guide?: readonly SidebarRightGuideEntry[]
}
export interface SidebarRightTabsRegistry { register(definition: SidebarRightTabDefinition): () => void }
export interface SidebarRightTabActions {
  readonly close: () => void
  readonly openTab?: (
    kind: string,
    options?: { readonly replaceTab?: boolean; readonly params?: unknown },
  ) => void
}
export interface SidebarRightTabInfo {
  readonly sidebar: { readonly expanded: boolean; readonly fullscreen: boolean }; readonly panel: { readonly id: string }
  readonly tab: {
    readonly id: string; readonly kind: string; readonly contentId: string
    readonly visible: boolean; readonly navigation: { readonly revision: number; readonly params?: unknown }
    readonly actions: SidebarRightTabActions
  }
}
export interface DirectoryListingView {
  readonly path: string; readonly home?: string; readonly crumbs?: readonly { readonly name: string; readonly path: string }[]
  readonly entries: readonly { readonly name: string; readonly path: string; readonly hidden?: boolean }[]; readonly truncated?: boolean
}
export interface ThemeTokenPair { readonly light: string; readonly dark: string }
export interface ThemeRegistrySurface {
  overrideTokens(source: string, tokens: Readonly<Record<string, ThemeTokenPair>>): () => void
}
export interface CommandSelectOption {
  readonly id: string; readonly label: string; readonly badge?: string; readonly detail?: string
  readonly group?: { readonly name: string; readonly label: string }; readonly active?: boolean
}
export interface CommandSessionRef { readonly sessionId?: string }
export interface CommandContribution {
  readonly name: string; label?(): string; description?(): string; readonly icon?: (props: { readonly size?: number }) => unknown
  available(session: CommandSessionRef): boolean
  readonly ui:
    | { readonly kind: 'action'; run(session: CommandSessionRef): void }
    | { readonly kind: 'popupSelect'; readonly searchMode?: 'substring' | 'fuzzy-label'; searchLabels?(): { readonly placeholder: string; readonly empty: string; readonly noResults: string }; options(session: CommandSessionRef, signal: AbortSignal): Promise<readonly CommandSelectOption[]>; onSelect(option: CommandSelectOption, session: CommandSessionRef): void | Promise<void> }
}
export interface CommandUiContract {
  register(contribution: CommandContribution): () => void
  decorate(decoration: Omit<CommandContribution, 'label' | 'description' | 'icon'>): () => void
  dismiss(name: string): void
}
export interface ClientContext {
  readonly root: object; effect: (install: () => () => void, label?: string) => unknown; slots?: SlotsRegistry; sidebarRightTabs?: SidebarRightTabsRegistry
  inject?: (deps: readonly string[], callback: (scope: ClientContext) => void) => unknown
  get?: (name: string) => unknown
  commandUi?: CommandUiContract
  theme?: ThemeRegistrySurface
  locale?: { register(ns: string, dicts: { readonly zh: Readonly<Record<string, string>>; readonly en: Readonly<Record<string, string>> }): () => void; getSnapshot?(): { readonly active: string }; subscribe?(listener: () => void): () => void }
  sidebarRight?: {
    readonly mounted?: { getSnapshot(): string | undefined; subscribe?(listener: () => void): () => void }
    isExpanded?: () => boolean
    openTab: (kind: string, options?: { readonly params?: unknown; readonly revealIfOpened?: boolean; readonly preferNewPane?: boolean }) => void
    openResource?: (address: string, options?: { readonly kind?: string; readonly params?: unknown; readonly revealIfOpened?: boolean; readonly preferNewPane?: boolean }) => void
  }
  layout?: { readonly panelInfo: { getSnapshot: () => { readonly activePanelId: string | null }; subscribe(listener: () => void): () => void }; selectPanel: (panelId: string | null) => void }
  uiWorkspace?: {
    openSession(target: string): void
    archiveSession?(sessionId: string, options?: { readonly stopActivity?: boolean }): Promise<void>
    unarchiveSession?(sessionId: string): Promise<void>
    pickDirectory?(): Promise<string | null>
    listDirectory?(path?: string): Promise<DirectoryListingView>
  }
  sessions?: {
    binding?(sessionId: string): {
      readonly session?: {
        readonly projections?: { faceOf?(name: string): { getSnapshot(): unknown; subscribe(listener: () => void): () => void } | undefined }
      }
    } | undefined
    readonly list?: {
      getSnapshot(): {
        readonly byId?: Readonly<Record<string, { readonly blank?: boolean; readonly retainedBy?: { readonly mainView?: number } } | undefined>>
        readonly projectionsBySession?: Readonly<Record<string, { readonly values?: Readonly<Record<string, unknown>> } | undefined>>
      }
      subscribe?(listener: () => void): () => void
    }
  }
  remote?: {
    readonly userQuestions?: {
      answer?(sessionId: string, callId: string, answer: unknown): Promise<{ readonly ok: boolean; readonly value?: boolean; readonly error?: { readonly message: string } }>
    }
  }
}
export type ClientRequire = (spec: string) => unknown
export interface ModuleLoaderFacade { load(registration: { readonly id: string; readonly factory: (require: ClientRequire) => Record<string, unknown> }): void }
