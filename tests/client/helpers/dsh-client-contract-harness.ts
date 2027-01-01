/**
 * Upstream-aligned DSH client service contract harness for `tests/client/` (Slice 4).
 *
 * Mirrors real `vendor/dsh` client runtime semantics so client integration tests do not invent
 * optimistic fake `ClientContext` objects that hide real Cordis late-binding or `inbox` rules:
 * - `userQuestions` projection uses `{ active: [{ callId, state: 'continued', questions }] }`;
 * - `inbox` projection uses `{ 'next-step': [], 'next-turn': [...] }` (kebab-case upstream keys);
 * - Cordis service `remote:userQuestions` (property `remote.userQuestions`) returns real `RemoteResult<boolean>` and rejects duplicate
 *   submissions while a `user-question-reply` is already queued in `inbox` (`BUG-385`);
 * - `modelDirectories` starts reactive via `createSnapshotStore` (`BUG-386`).
 */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import type { ReactNode } from 'react'

export interface TimedUserQuestionItem {
  readonly id: string
  readonly header?: string
  readonly question: string
  readonly multiSelect?: boolean
  readonly options: readonly { readonly label: string; readonly description?: string }[]
}

export interface TimedUserQuestionActive {
  readonly callId: string
  readonly state: 'continued' | 'blocking'
  readonly questions: readonly TimedUserQuestionItem[]
}

export interface DshClientContractKitOptions {
  readonly answerResult?: (
    sessionId: string,
    callId: string,
    answer: unknown,
  ) => Promise<{ readonly ok: boolean; readonly value?: boolean; readonly error?: { readonly message: string } }>
}

export function createDshClientContractKit(opts: DshClientContractKitOptions = {}) {
  const uqStores = new Map<string, ReturnType<typeof createSnapshotStore<{ readonly active: readonly TimedUserQuestionActive[] }>>>()
  const inboxStores = new Map<string, ReturnType<typeof createSnapshotStore<{ readonly 'next-step': readonly unknown[]; readonly 'next-turn': readonly unknown[] }>>>()
  const listStore = createSnapshotStore<{
    readonly projectionsBySession: Record<string, { readonly values: Record<string, unknown> }>
  }>({ projectionsBySession: {} })

  const answerCalls: Array<{ readonly sessionId: string; readonly callId: string; readonly answer: unknown }> = []

  const ensureUqStore = (sessionId: string) => {
    let s = uqStores.get(sessionId)
    if (s === undefined) {
      s = createSnapshotStore<{ readonly active: readonly TimedUserQuestionActive[] }>({ active: [] })
      uqStores.set(sessionId, s)
    }
    return s
  }

  const ensureInboxStore = (sessionId: string) => {
    let s = inboxStores.get(sessionId)
    if (s === undefined) {
      s = createSnapshotStore<{ readonly 'next-step': readonly unknown[]; readonly 'next-turn': readonly unknown[] }>({
        'next-step': [],
        'next-turn': [],
      })
      inboxStores.set(sessionId, s)
    }
    return s
  }

  const syncListProjection = (sessionId: string) => {
    const cur = listStore.getSnapshot().projectionsBySession
    listStore.set({
      projectionsBySession: {
        ...cur,
        [sessionId]: {
          values: {
            userQuestions: ensureUqStore(sessionId).getSnapshot(),
            inbox: ensureInboxStore(sessionId).getSnapshot(),
          },
        },
      },
    })
  }

  const pushTimedQuestion = (sessionId: string, activeItem: TimedUserQuestionActive) => {
    const store = ensureUqStore(sessionId)
    store.set({ active: [...store.getSnapshot().active.filter(p => p.callId !== activeItem.callId), activeItem] })
    syncListProjection(sessionId)
  }

  const clearTimedQuestion = (sessionId: string, callId: string) => {
    const store = ensureUqStore(sessionId)
    store.set({ active: store.getSnapshot().active.filter(p => p.callId !== callId) })
    syncListProjection(sessionId)
  }

  const queueInboxReply = (sessionId: string, callId: string) => {
    const store = ensureInboxStore(sessionId)
    const cur = store.getSnapshot()
    store.set({
      'next-step': cur['next-step'],
      'next-turn': [...cur['next-turn'], { source: { kind: 'user-question-reply', callId } }],
    })
    syncListProjection(sessionId)
  }

  const sessions = {
    binding: (sessionId: string) => {
      if (!uqStores.has(sessionId) && !inboxStores.has(sessionId)) return undefined
      return {
        session: {
          projections: {
            faceOf: (name: string) => {
              if (name === 'userQuestions') return ensureUqStore(sessionId)
              if (name === 'inbox') return ensureInboxStore(sessionId)
              return createSnapshotStore<unknown>(undefined)
            },
          },
        },
      }
    },
    list: listStore,
  }

  const remote = {
    userQuestions: {
      answer: async (sessionId: string, callId: string, answer: unknown) => {
        answerCalls.push({ sessionId, callId, answer })
        const snap = ensureInboxStore(sessionId).getSnapshot()
        const queued = [...snap['next-step'], ...snap['next-turn']] as Array<{ source?: { kind?: string; callId?: string } }>
        if (queued.some(item => item.source?.kind === 'user-question-reply' && item.source?.callId === callId)) {
          return { ok: false, error: { message: 'REPLY_QUEUED' } }
        }
        if (opts.answerResult !== undefined) {
          return opts.answerResult(sessionId, callId, answer)
        }
        queueInboxReply(sessionId, callId)
        return { ok: true, value: true }
      },
    },
  }

  const modelDirectories = createSnapshotStore({
    entries: [{ id: 'mock-model', label: 'Mock Model', reasoningEfforts: ['low', 'medium', 'high'] }],
  })

  return {
    sessions,
    remote,
    modelDirectories,
    answerCalls,
    pushTimedQuestion,
    clearTimedQuestion,
    queueInboxReply,
  }
}

export interface CabinetSlotRuntimeHostOptions {
  readonly activeLocale?: string
  readonly mountedSidebarSession?: string | undefined
  readonly onOpenSession?: (sid: string) => void
  readonly onSelectPanel?: (panelId: string | null) => void
  readonly onDisposeRightTab?: () => void
  readonly onDisposeLocale?: () => void
  readonly onDisposeTheme?: () => void
}

export type CabinetSlotKind = 'single' | 'list' | 'keyed' | 'chain'
export type CabinetSlotScope = 'root' | 'session' | 'session-maybe'
export interface CabinetSlotSpec {
  readonly kind: CabinetSlotKind
  readonly scope: CabinetSlotScope
  readonly inject?: Record<string, unknown>
}
export type SlotDeclMap = Readonly<Record<string, CabinetSlotSpec>>

type ActivePanelId = ReturnType<SlotTestRuntime['panelInfo']['getSnapshot']>['activePanelId']

interface CabinetClientHostServices {
  readonly sidebarRightTabs: { readonly register: (spec: unknown) => () => void }
  readonly sidebarRight: {
    readonly mounted: ReturnType<typeof createSnapshotStore<string | undefined>>
    readonly openTab: (tab: unknown) => void
    readonly openResource: (resource: unknown) => void
  }
  readonly uiWorkspace: { readonly openSession: (sid: string) => void }
  readonly layout: {
    readonly panelInfo: SlotTestRuntime['panelInfo']
    readonly selectPanel: (panelId: ActivePanelId) => void
  }
  readonly locale: {
    readonly register: (bundle: unknown) => () => void
    readonly getSnapshot: () => { readonly active: string }
    readonly subscribe: (listener: () => void) => () => void
  }
  readonly theme: { readonly overrideTokens: (tokens: unknown) => () => void }
}

function provideCabinetClientService<K extends keyof CabinetClientHostServices>(
  runtime: SlotTestRuntime,
  name: K,
  value: CabinetClientHostServices[K],
): () => void {
  const key: string = name
  return runtime.ctx.provide(key, value)
}

/**
 * Mount the six client host services required by `dsh-smart-assistant/client` onto a real
 * `SlotTestRuntime` using typed service contracts over Cordis's string `provide()` overload.
 */
export function mountCabinetSlotRuntimeHost(
  runtime: SlotTestRuntime,
  opts: CabinetSlotRuntimeHostOptions = {},
): void {
  provideCabinetClientService(runtime, 'sidebarRightTabs', { register: () => () => { opts.onDisposeRightTab?.() } })
  provideCabinetClientService(runtime, 'sidebarRight', {
    mounted: createSnapshotStore<string | undefined>(opts.mountedSidebarSession),
    openTab: () => {},
    openResource: () => {},
  })
  provideCabinetClientService(runtime, 'uiWorkspace', { openSession: (sid: string) => { opts.onOpenSession?.(sid) } })
  provideCabinetClientService(runtime, 'layout', {
    panelInfo: runtime.panelInfo,
    selectPanel: (panelId: ActivePanelId) => {
      opts.onSelectPanel?.(panelId)
      runtime.panelInfo.set({ activePanelId: panelId })
    },
  })
  provideCabinetClientService(runtime, 'locale', {
    register: () => () => {},
    getSnapshot: () => ({ active: opts.activeLocale ?? 'zh-CN' }),
    subscribe: () => () => { opts.onDisposeLocale?.() },
  })
  provideCabinetClientService(runtime, 'theme', { overrideTokens: () => () => { opts.onDisposeTheme?.() } })
}

/** Declare slots on `SlotTestRuntime` with typed `CabinetSlotSpec` entries. */
export function declareCabinetSlots(runtime: SlotTestRuntime, children: SlotDeclMap): Promise<void> {
  return (runtime as { declare(spec: SlotDeclMap): Promise<void> }).declare(children)
}

/** Declare custom root frame slots on `SlotTestRuntime`. */
export function declareCabinetRootSlots(
  runtime: SlotTestRuntime,
  children: SlotDeclMap,
  frame: (props: Record<string, unknown>) => ReactNode,
): Promise<void> {
  return (runtime.root as {
    declare(spec: SlotDeclMap, comp: (props: Record<string, unknown>) => ReactNode): Promise<void>
  }).declare(children, frame)
}

/** Render a slot on `SlotTestRuntime` by key. */
export function renderCabinetSlot(
  runtime: SlotTestRuntime,
  key: string,
  ownerProps: Record<string, unknown>,
  opts?: { readonly entryKey?: string; readonly session?: unknown },
): { readonly container: HTMLElement } {
  return (runtime as {
    renderSlot(
      k: string,
      owner: Record<string, unknown>,
      o?: { readonly entryKey?: string; readonly session?: unknown },
    ): { readonly container: HTMLElement }
  }).renderSlot(key, ownerProps, opts)
}

/** Read registered slot entries by key. */
export function getCabinetSlotEntries(runtime: SlotTestRuntime, key: string): readonly unknown[] {
  return (runtime.slots as { entries(k: string): readonly unknown[] }).entries(key)
}

/** Register a custom slot component on `SlotTestRuntime`. */
export function registerCabinetSlot(
  runtime: SlotTestRuntime,
  decl: { readonly name: string; readonly [key: string]: unknown },
  comp: (props: Record<string, unknown>) => ReactNode,
): () => void {
  return (runtime.slots as {
    register(
      d: { readonly name: string; readonly [key: string]: unknown },
      c: (props: Record<string, unknown>) => ReactNode,
    ): () => void
  }).register(decl, comp)
}
