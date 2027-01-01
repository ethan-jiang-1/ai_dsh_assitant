/**
 * Single source of truth for typed `sessionQuery` and `sessionController` contract stubs shared by
 * `tests/host/helpers/real-cabinet-harness.ts` and `checks/eval/lib/harness-adapter.ts`.
 *
 * Mirrors the real DSH 0.3.0 wire shapes so neither harness drifts back to retired top-level
 * fields such as `SessionSummary.agentPreset` (`projections.values.agentPreset` is authoritative),
 * subagent `rename` bypasses, or missing cold `resolveAgent` resumes.
 */
import { existsSync, realpathSync } from 'node:fs'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionController } from '@deepseek-ai/dsh-api-session-controller'
import { SESSION_FORMAT_VERSION, SessionId, SessionSeq, type SessionOrigin } from '@deepseek-ai/dsh-session'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { EnvironmentId } from '@deepseek-ai/dsh-workspace'

/** Seeded search entry accepted by {@link createSessionQueryContractStub}. */
export interface SeededSessionSearchHit {
  readonly sessionId: string
  readonly agentPreset?: string
  readonly cwd?: string
  readonly origin?: SessionOrigin
  readonly title?: string
  readonly snippet: string
  readonly matchSource?: string
  readonly score?: number
  readonly updatedAt?: number
}

/** Register a statically-checked subset stub on Cordis `provide(string, value)` without `as never`. */
export function provideTypedSubset<K extends string & keyof Context, M extends keyof Context[K]>(
  ctx: Context,
  name: K,
  impl: Pick<Context[K], M>,
): () => void {
  const key: string = name
  return ctx.provide(key, impl)
}

/**
 * Create a contract-faithful `Pick<SessionQueryEngine, 'searchSessions' | 'readTitleSnapshots'>`
 * stub shared between host specs and eval trials.
 */
export function createSessionQueryContractStub(
  seededHits: readonly SeededSessionSearchHit[],
  options: {
    readonly filterHits?: (
      hits: readonly SeededSessionSearchHit[],
      query: unknown,
      limit: number,
    ) => readonly SeededSessionSearchHit[]
  } = {},
): Pick<SessionQueryEngine, 'searchSessions' | 'readTitleSnapshots'> {
  return {
    searchSessions: async (req) => {
      const limit = req?.limit ?? 5
      let matched: readonly SeededSessionSearchHit[]
      if (options.filterHits !== undefined) {
        matched = options.filterHits(seededHits, req?.query, limit)
      } else {
        const needle = (req?.query ?? '').trim().toLowerCase()
        matched = seededHits
          .filter(h => h.snippet.toLowerCase().includes(needle) || (h.title ?? '').toLowerCase().includes(needle))
          .slice(0, limit)
      }
      return {
        items: matched.map((h, i) => ({
          header: {
            id: SessionId(h.sessionId),
            version: SESSION_FORMAT_VERSION,
            createdAt: 0,
            isSeeded: false,
            agentPreset: h.agentPreset ?? 'cabinet-external',
            ...(h.cwd !== undefined ? { cwd: h.cwd } : {}),
            ...(h.origin !== undefined ? { origin: h.origin } : {}),
          },
          bestMatch: {
            sessionId: SessionId(h.sessionId),
            seq: SessionSeq(i + 1),
            type: 'user/message',
            time: 0,
            surface: 'current',
            snippet: h.snippet,
          },
          live: true,
          persisted: true,
        })),
        generation: 1,
        hasMore: false,
      }
    },
    readTitleSnapshots: async sessionIds =>
      sessionIds.map((sessionId) => {
        const hit = seededHits.find(h => h.sessionId === String(sessionId))
        return {
          sessionId,
          status: 'fulfilled' as const,
          value: {
            session: { id: sessionId, version: SESSION_FORMAT_VERSION, createdAt: 0, isSeeded: false },
            ...(hit?.title !== undefined
              ? { title: { title: hit.title, messageSeqs: [], source: { kind: 'user' as const }, eventSeq: SessionSeq(1), updatedAt: 0 } }
              : {}),
          },
        }
      }),
  }
}

export interface SessionControllerStubAgent {
  readonly id: ReturnType<typeof SessionId>
  readonly session: {
    readonly header: {
      readonly cwd?: string | undefined
      readonly createdAt: number
      readonly agentPreset?: string | undefined
      readonly origin?: SessionOrigin | undefined
    }
    isOwnSeq(seq: SessionSeq): boolean
    readEvents(): Promise<readonly { readonly type: string; readonly seq: SessionSeq; readonly data: unknown }[]>
  }
}

export interface SessionControllerContractStubCtx<
  TAgent extends SessionControllerStubAgent = Agent,
  THandle extends { readonly agent: TAgent } = { readonly agent: TAgent },
> {
  readonly agents: {
    list(): Iterable<TAgent>
    get(sessionId: ReturnType<typeof SessionId>): TAgent | undefined
    create(opts: Parameters<Context['agents']['create']>[0]): Promise<THandle>
    resume(opts: Parameters<Context['agents']['resume']>[0]): Promise<THandle>
  }
  readonly workspaceRegistry: {
    list(): readonly {
      readonly id: unknown
      readonly defaultEnvironmentId: EnvironmentId
      attachSession(sessionId: ReturnType<typeof SessionId>): Promise<unknown>
    }[]
    readonly environments: {
      mainDirectory(environmentId: EnvironmentId): string
    }
  }
  readonly agentPresets: {
    mount(ctx: Context, id?: string): Promise<unknown>
  }
}

export interface SessionControllerContractStubInput<
  TAgent extends SessionControllerStubAgent = Agent,
  THandle extends { readonly agent: TAgent } = { readonly agent: TAgent },
> {
  readonly ctx: SessionControllerContractStubCtx<TAgent, THandle>
  readonly handles: THandle[]
  readonly defaultDeskDir: string
  readonly defaultProvider: string
  readonly defaultModel: string
  readonly nextSessionId: () => string
}

/**
 * Create a contract-faithful `Pick<SessionController, 'create' | 'rename' | 'list' | 'resolveAgent'>`
 * stub:
 * - `list()` exposes `blank` from `turn/start` and `agentPreset` strictly inside
 *   `projections.values.agentPreset` (never as a top-level `SessionSummary` field);
 * - `rename()` refuses subagent-owned sessions with `session/agent-busy`;
 * - `resolveAgent()` cold-resumes persisted sessions via `ctx.agents.resume`.
 */
export function createSessionControllerContractStub<
  TAgent extends SessionControllerStubAgent = Agent,
  THandle extends { readonly agent: TAgent } = { readonly agent: TAgent },
>(
  input: SessionControllerContractStubInput<TAgent, THandle>,
): Pick<SessionController, 'create' | 'rename' | 'list'> & {
  resolveAgent(
    sessionId: ReturnType<typeof SessionId>,
  ): Promise<{ readonly agent: TAgent } | { readonly error: RemoteError<'session/not-found' | 'session/agent-busy'> }>
} {
  const { ctx, handles, defaultDeskDir, defaultProvider, defaultModel, nextSessionId } = input

  return {
    create: async (req) => {
      const ws = req.workspaceId === undefined
        ? undefined
        : ctx.workspaceRegistry.list().find(w => String(w.id) === String(req.workspaceId))
      const rawCwd = req.cwd
        ?? (ws === undefined ? defaultDeskDir : ctx.workspaceRegistry.environments.mainDirectory(ws.defaultEnvironmentId))
      const resolvedCwd = existsSync(rawCwd) ? realpathSync(rawCwd) : rawCwd
      const sid = SessionId(nextSessionId())
      const presetId = req.agentPreset ?? 'cabinet-general'
      const handle = await ctx.agents.create({
        sessionId: sid,
        meta: { cwd: resolvedCwd, agentPreset: presetId },
        agentOptions: { provider: defaultProvider, model: defaultModel },
        setup: async (agentCtx) => {
          await ctx.agentPresets.mount(agentCtx, presetId)
        },
      })
      handles.push(handle)
      if (ws !== undefined) {
        await ws.attachSession(sid).catch(() => {})
      }
      return { sessionId: sid }
    },
    rename: async (req) => {
      // Mirror ApiSessionController (BUG-613): refuse ordinary renames on subagent-owned children.
      if (ctx.agents.get(req.sessionId)?.session.header.origin === 'subagent') {
        throw new RemoteError('session/agent-busy', `session "${String(req.sessionId)}" is owned by subagent routing`, {
          reason: 'use subagent delivery for this child session',
        })
      }
      return { title: req.title, seq: SessionSeq(0) }
    },
    list: async () => ({
      items: await Promise.all([...ctx.agents.list()].map(async (a) => {
        const events = await a.session.readEvents()
        const hasTurnStart = events.some(e => a.session.isOwnSeq(e.seq) && e.type === 'turn/start')
        let resolvedPreset: string | null = a.session.header.agentPreset ?? null
        for (const e of events) {
          if (e.type === 'agent-preset/selected' && e.data !== null && typeof e.data === 'object' && !Array.isArray(e.data)) {
            const nextPreset = (e.data as { readonly agentPreset?: unknown }).agentPreset
            if (typeof nextPreset === 'string') resolvedPreset = nextPreset
          }
        }
        const asOfSeq = events.at(-1)?.seq ?? -1
        return {
          sessionId: a.id,
          blank: !hasTurnStart,
          ...(a.session.header.cwd !== undefined ? { cwd: a.session.header.cwd } : {}),
          updatedAt: a.session.header.createdAt,
          agentAvailable: true,
          running: false,
          ...(a.session.header.origin !== undefined ? { origin: a.session.header.origin } : {}),
          projections: {
            kind: 'sequenced' as const,
            asOfSeq,
            values: { agentPreset: resolvedPreset },
          },
        }
      })),
    }),
    resolveAgent: async (sessionId) => {
      const existing = ctx.agents.get(sessionId)
      if (existing !== undefined) {
        if (existing.session.header.origin === 'subagent') {
          return {
            error: new RemoteError('session/agent-busy', `session "${String(sessionId)}" is owned by subagent routing`, {
              reason: 'use subagent delivery for this child session',
            }),
          }
        }
        return { agent: existing }
      }
      try {
        const handle = await ctx.agents.resume({
          resumeSessionId: sessionId,
          agentOptions: { provider: defaultProvider, model: defaultModel },
        })
        handles.push(handle)
        return { agent: handle.agent }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { error: new RemoteError('session/not-found', message, { sessionId }) }
      }
    },
  }
}
