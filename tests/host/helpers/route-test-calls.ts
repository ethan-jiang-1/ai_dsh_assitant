/**
 * Route-call helpers over `createRealCabinetHarness` (uses real `workspaceRegistry` and
 * `schedule` plugins, with in-memory stand-ins for `sessionController` and `sessionQuery`;
 * for real DSH Web controllers backed by SQLite `sessionQuery`, use `bootRealWebStack` from
 * `./real-web-stack.ts`).
 *
 * Route handlers are invoked directly with a `Request`, so a test exercises the exact HTTP body
 * shape without mounting a webserver.
 */
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { textStreamChunks, type RealCabinetHarness } from './real-cabinet-harness.ts'
import { handlePostSeat } from '../../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts'
import { handleInbox } from '../../../packages/dsh-smart-assistant/src/host/routes/workflow-routes.ts'
import { handleMemoryItem, handleMemoryProposal } from '../../../packages/dsh-smart-assistant/src/host/routes/brain-routes.ts'

export interface R7RouteResult {
  readonly status: number
  readonly json: Record<string, unknown>
  readonly text: string
}

export async function callRoute(
  handler: (request: Request) => Promise<Response>,
  path: string,
  body?: unknown,
): Promise<R7RouteResult> {
  const request = new Request(`http://127.0.0.1${path}`, body === undefined
    ? { method: 'GET' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const response = await handler(request)
  const text = await response.text()
  let json: Record<string, unknown> = {}
  try {
    json = JSON.parse(text) as Record<string, unknown>
  } catch {
    // non-JSON error body
  }
  return { status: response.status, json, text }
}

export function postSeat(h: Pick<RealCabinetHarness, 'ctx' | 'host' | 'roster'>, body: unknown): Promise<R7RouteResult> {
  return callRoute(request => handlePostSeat(h.ctx, h.host, h.roster!, request), '/api/cabinet.seat', body)
}

export function postInbox(h: Pick<RealCabinetHarness, 'ctx' | 'host' | 'roster'>, body: unknown): Promise<R7RouteResult> {
  return callRoute(request => handleInbox(h.ctx, h.host, h.roster!, request), '/api/cabinet.inbox', body)
}

export function postMemoryProposal(h: Pick<RealCabinetHarness, 'ctx' | 'host' | 'roster'>, body: unknown): Promise<R7RouteResult> {
  return callRoute(request => handleMemoryProposal(h.ctx, h.host, request), '/api/cabinet.memory-proposal', body)
}

export function postMemoryItem(h: Pick<RealCabinetHarness, 'ctx' | 'host' | 'roster'>, body: unknown): Promise<R7RouteResult> {
  return callRoute(request => handleMemoryItem(h.ctx, h.host, request), '/api/cabinet.memory-item', body)
}

/**
 * Drive one real (replayed) turn on a seat session so DSH's `blank` metadata flips to false.
 */
export async function driveOneTurn(
  h: Pick<RealCabinetHarness, 'ctx' | 'installReplay'>,
  sessionId: string,
  text = 'ready',
): Promise<void> {
  const agent = h.ctx.agents.get(SessionId(sessionId))
  if (agent === undefined) throw new Error(`No live agent for session ${sessionId}`)
  const replay = h.installReplay({ entries: [{ kind: 'chunks', chunks: textStreamChunks(text) }] })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'ping' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  replay.assertConsumed()
  replay.dispose()
}
