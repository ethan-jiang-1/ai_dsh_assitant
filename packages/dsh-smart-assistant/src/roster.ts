/**
 * V2 Web-only Roster Entry (`cabinet-roster`).
 *
 * Separated from universal `cabinet-host` so Headless (`dev-task`) disables this row cleanly
 * without pending Web services (`sessionController`, `workspaceRegistry`, `schedule`).
 *
 * @module dsh-smart-assistant/roster
 */
import type { Context } from '@deepseek-ai/cordis'
import { registerCabinetRoutes } from './host/cabinet-routes.ts'
import { CabinetRosterService } from './host/roster-bridge.ts'

export { CabinetRosterService } from './host/roster-bridge.ts'
export { registerCabinetRoutes } from './host/cabinet-routes.ts'

export const name = 'cabinet-roster'
export const inject = [
  'cabinetHost',
  'cabinetBrain',
  'sessionController',
  'workspaceRegistry',
  'schedule',
  'agents',
  'tools',
] as const

export function apply(ctx: Context): void {
  const brainHooks = ctx.get('cabinetBrain')
  const roster = new CabinetRosterService(ctx, brainHooks)
  ctx.inject(['connection'], (connCtx) => {
    registerCabinetRoutes(connCtx, connCtx.cabinetHost, roster)
  })
}

export default { name, inject, apply }
