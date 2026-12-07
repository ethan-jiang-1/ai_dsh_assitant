/**
 * V2 Web-only Roster Entry (`cabinet-roster`).
 *
 * Separated from universal `cabinet-host` so Headless (`dev-task`) disables this row cleanly
 * without pending Web services (`sessionController`, `workspaceRegistry`, `schedule`).
 *
 * @module dsh-smart-assistant/roster
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-commands'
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
  ctx.inject(['commands'], (cmdCtx) => {
    const host = cmdCtx.cabinetHost
    const bound = new Map<string, () => void>()
    const isRoutineAllowed = (agent: Parameters<typeof host.classifySessionRole>[0]): boolean => {
      if (agent.session?.header?.parentSession !== undefined) return false
      const role = host.classifySessionRole(agent)
      if (role === 'ephemeral') return false
      if (role === 'matter' || role === 'primary-topic') return true
      return host.resolveEffectiveSeat(agent).primary === true
    }
    const routineDef = {
      name: 'routine',
      description: 'List or run standing routines',
      input: { hint: '[routine-id]' },
      handler: async ({ rawInput }: { readonly rawInput: string }) => {
        const q = rawInput.trim()
        const list = roster.getRoutines()
        if (q === '') {
          if (list.length === 0) return { kind: 'success' as const, text: 'No standing routines configured.' }
          const lines = list.map(r => `- [${r.enabled ? 'ON' : 'OFF'}] \`${r.id}\` · ${r.title} (${r.triggerLabel})`)
          return { kind: 'success' as const, text: `Standing routines:\n${lines.join('\n')}\n\nRun \`/routine <id>\` to trigger.` }
        }
        try {
          const res = await roster.runRoutineNow(q)
          return {
            kind: 'success' as const,
            text: res.skipped === true
              ? `Routine "${res.routine.title}" skipped: ${res.notice ?? res.routine.lastSummary ?? 'nothing to process'}`
              : `Triggered routine "${res.routine.title}" -> ${res.routine.lastSummary ?? res.seatId}`,
          }
        } catch (err) {
          return { kind: 'error' as const, text: err instanceof Error ? err.message : String(err) }
        }
      },
    }
    const syncAgent = (agent: Parameters<typeof host.classifySessionRole>[0]): void => {
      const sid = String(agent.id)
      const allowed = isRoutineAllowed(agent)
      const existing = bound.get(sid)
      if (allowed && existing === undefined) {
        const agentCommands = agent.ctx.get('commands')
        if (agentCommands !== undefined) bound.set(sid, agentCommands.register(routineDef))
      } else if (!allowed && existing !== undefined) {
        bound.delete(sid)
        existing()
      }
    }
    const syncAll = (): void => {
      for (const agent of cmdCtx.agents.list()) syncAgent(agent)
    }
    cmdCtx.effect(() => {
      syncAll()
      const offCreated = cmdCtx.on('agent/created', ({ agent }) => { syncAgent(agent) })
      const offDisposed = cmdCtx.on('agent/disposed', ({ agent }) => {
        const sid = String(agent.id)
        const dispose = bound.get(sid)
        if (dispose !== undefined) {
          bound.delete(sid)
          dispose()
        }
      })
      const offBinding = host.onSessionBindingChange(() => { syncAll() })
      return () => {
        offCreated()
        offDisposed()
        offBinding()
        for (const dispose of bound.values()) dispose()
        bound.clear()
      }
    }, 'cabinet-roster.routineCommand')
  })
}
