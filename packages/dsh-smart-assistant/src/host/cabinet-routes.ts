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
import type { CabinetRoutePath, CabinetRoutesContract } from '../shared/cabinet-routes-contract.ts'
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
  type RouteEntry<P extends keyof CabinetRoutesContract> = {
    readonly methods: readonly Uppercase<Extract<keyof CabinetRoutesContract[P], 'get' | 'post'>>[]
    readonly fetch: (req: Request) => Promise<Response>
  }
  const routeMap: { readonly [P in keyof CabinetRoutesContract]: RouteEntry<P> } = {
    '/api/cabinet.state': { methods: ['GET'], fetch: () => handleGetState(ctx, host, roster) },
    '/api/cabinet.seat': { methods: ['POST'], fetch: req => handlePostSeat(ctx, host, roster, req) },
    '/api/cabinet.seat-direct': { methods: ['POST'], fetch: req => handleSeatDirect(host, roster, req) },
    '/api/cabinet.desk': { methods: ['POST'], fetch: req => handlePostDesk(host, roster, req) },
    '/api/cabinet.file': { methods: ['GET', 'POST'], fetch: req => handleFile(host, req) },
    '/api/cabinet.memory-item': { methods: ['POST'], fetch: req => handleMemoryItem(ctx, host, req) },
    '/api/cabinet.dream': { methods: ['GET', 'POST'], fetch: req => handleDream(ctx, host, req) },
    '/api/cabinet.conflict': { methods: ['POST'], fetch: req => handleConflict(ctx, host, req) },
    '/api/cabinet.memory-proposal': { methods: ['POST'], fetch: req => handleMemoryProposal(ctx, host, req) },
    '/api/cabinet.growth': { methods: ['POST'], fetch: req => handleGrowth(ctx, host, roster, req) },
    '/api/cabinet.inbox': { methods: ['POST'], fetch: req => handleInbox(ctx, host, roster, req) },
    '/api/cabinet.dispatch': { methods: ['POST'], fetch: req => handleDispatch(roster, req) },
    '/api/cabinet.turn-intent': { methods: ['POST'], fetch: req => handleTurnIntent(host, req) },
    '/api/cabinet.pin-memory': { methods: ['POST'], fetch: req => handlePinMemory(ctx, host, req) },
    '/api/cabinet.routine': { methods: ['POST'], fetch: req => handleRoutine(roster, req) },
    '/api/cabinet.matter': { methods: ['POST'], fetch: req => handleMatter(host, roster, req) },
    '/api/cabinet.commitments': { methods: ['POST'], fetch: req => handleCommitments(host, req) },
    '/api/cabinet.deliverable': { methods: ['GET'], fetch: req => Promise.resolve(handleDeliverable(host, req, roster)) },
    '/api/cabinet.source': { methods: ['GET'], fetch: req => Promise.resolve(handleSource(host, req)) },
  }
  const routes = (Object.keys(routeMap) as CabinetRoutePath[]).map(path => ({
    path,
    methods: routeMap[path].methods,
    handler: routeMap[path].fetch,
  }))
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
