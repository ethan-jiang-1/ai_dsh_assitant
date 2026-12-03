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
    cmdCtx.effect(() => cmdCtx.commands.register({
      name: 'routine',
      description: 'List or trigger configured cabinet Routines (e.g. /routine or /routine morning-brief).',
      input: { hint: '[routine-id]' },
      handler: async ({ rawInput }) => {
        const q = rawInput.trim()
        const list = roster.getRoutines()
        if (q === '') {
          if (list.length === 0) return { kind: 'success', text: '暂无已配置的 Routines 常规流程。' }
          const lines = list.map(r => `- [${r.enabled ? '开' : '关'}] \`${r.id}\` · ${r.title}（${r.triggerLabel}）`)
          return { kind: 'success', text: `已配置的 Routines 常规流程：\n${lines.join('\n')}\n\n输入 \`/routine <id>\` 立即试跑。` }
        }
        try {
          const res = await roster.runRoutineNow(q)
          return {
            kind: 'success',
            text: res.skipped === true
              ? `Routine「${res.routine.title}」未执行：${res.notice ?? res.routine.lastSummary ?? '当前无事可做'}`
              : `已触发 Routine「${res.routine.title}」→ ${res.routine.lastSummary ?? res.seatId}`,
          }
        } catch (err) {
          return { kind: 'error', text: err instanceof Error ? err.message : String(err) }
        }
      },
    }), 'cabinet-roster.routineCommand')
  })
}
