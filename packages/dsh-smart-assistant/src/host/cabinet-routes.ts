/**
 * Authenticated Host HTTP routes (`/api/cabinet.*`) inside DSH Connection's auth fence.
 *
 * Mounted exclusively from Web-only `cabinet-roster` (when `ctx.connection` is active), so
 * Headless (`dev-task`) stays unaffected and every browser request rides DSH's own cookie/origin
 * trust boundary. Route handlers live in domain modules under `host/routes/`.
 *
 * @module dsh-smart-assistant/host/cabinet-routes
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type { CabinetRosterService } from './roster-bridge.ts'
import {
  handleCommitments,
  handleConflict,
  handleFile,
  handleMemoryItem,
  handleMemoryProposal,
  handlePinMemory,
} from './routes/brain-routes.ts'
import { handleDeliverable, handleSource } from './routes/deliverable-routes.ts'
import { handleDream } from './routes/dream-routes.ts'
import { handleGrowth } from './routes/growth-routes.ts'
import { handlePostDesk, handlePostSeat, handleSeatDirect } from './routes/state-and-seat.ts'
import { handleGetState } from './routes/state-route.ts'
import { handleDispatch, handleInbox, handleMatter, handleRoutine, handleTurnIntent } from './routes/workflow-routes.ts'
import type { CabinetHostService } from './service.ts'

export function registerCabinetRoutes(
  ctx: Context,
  host: CabinetHostService,
  roster: CabinetRosterService,
): void {
  const fetchReg = ctx.connection.fetch
  const routes = [
    { path: '/api/cabinet.state', methods: ['GET'] as const, handler: () => handleGetState(ctx, host, roster) },
    { path: '/api/cabinet.seat', methods: ['POST'] as const, handler: (req: Request) => handlePostSeat(ctx, host, roster, req) },
    { path: '/api/cabinet.seat-direct', methods: ['POST'] as const, handler: (req: Request) => handleSeatDirect(host, roster, req) },
    { path: '/api/cabinet.desk', methods: ['POST'] as const, handler: (req: Request) => handlePostDesk(host, roster, req) },
    { path: '/api/cabinet.file', methods: ['GET', 'POST'] as const, handler: (req: Request) => handleFile(host, req) },
    { path: '/api/cabinet.memory-item', methods: ['POST'] as const, handler: (req: Request) => handleMemoryItem(ctx, host, req) },
    { path: '/api/cabinet.dream', methods: ['GET', 'POST'] as const, handler: (req: Request) => handleDream(ctx, host, req) },
    { path: '/api/cabinet.conflict', methods: ['POST'] as const, handler: (req: Request) => handleConflict(ctx, host, req) },
    { path: '/api/cabinet.memory-proposal', methods: ['POST'] as const, handler: (req: Request) => handleMemoryProposal(ctx, host, req) },
    { path: '/api/cabinet.growth', methods: ['POST'] as const, handler: (req: Request) => handleGrowth(ctx, host, roster, req) },
    { path: '/api/cabinet.inbox', methods: ['POST'] as const, handler: (req: Request) => handleInbox(ctx, host, roster, req) },
    { path: '/api/cabinet.dispatch', methods: ['POST'] as const, handler: (req: Request) => handleDispatch(roster, req) },
    { path: '/api/cabinet.turn-intent', methods: ['POST'] as const, handler: (req: Request) => handleTurnIntent(host, req) },
    { path: '/api/cabinet.pin-memory', methods: ['POST'] as const, handler: (req: Request) => handlePinMemory(ctx, host, req) },
    { path: '/api/cabinet.routine', methods: ['POST'] as const, handler: (req: Request) => handleRoutine(roster, req) },
    { path: '/api/cabinet.matter', methods: ['POST'] as const, handler: (req: Request) => handleMatter(host, roster, req) },
    { path: '/api/cabinet.commitments', methods: ['POST'] as const, handler: (req: Request) => handleCommitments(host, req) },
    { path: '/api/cabinet.deliverable', methods: ['GET'] as const, handler: (req: Request) => Promise.resolve(handleDeliverable(host, req, roster)) },
    { path: '/api/cabinet.source', methods: ['GET'] as const, handler: (req: Request) => Promise.resolve(handleSource(host, req)) },
  ]
  ctx.effect(() => {
    const disposers = routes.map(route => fetchReg.register({
      path: route.path,
      methods: [...route.methods],
      requestBody: 'buffered',
      fetch: route.handler,
    }))
    return () => {
      for (const dispose of disposers) void dispose()
    }
  }, 'cabinet-roster.httpRoutes')
}
