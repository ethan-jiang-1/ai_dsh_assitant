/**
 * Upstream-aligned DSH client service contract harness for `tests/client/` (Slice 4).
 *
 * Mirrors real `vendor/dsh` client runtime semantics so client integration tests do not invent
 * optimistic fake `ClientContext` objects that hide real Cordis late-binding or `inbox` rules:
 * - `userQuestions` projection uses `{ active: [{ callId, state: 'continued', questions }] }`;
 * - `inbox` projection uses `{ 'next-step': [], 'next-turn': [...] }` (kebab-case upstream keys);
 * - `remote.userQuestions.answer` returns real `RemoteResult<boolean>` and rejects duplicate
 *   submissions while a `user-question-reply` is already queued in `inbox` (`BUG-385`);
 * - `modelDirectories` starts reactive via `createSnapshotStore` (`BUG-386`).
 */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'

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
