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
import { getOptionalCtxService } from './host/observability.ts'

export { CabinetRosterService } from './host/roster-bridge.ts'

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

function readHostRoutineLang(ctx: Context): 'zh' | 'en' {
  const settings = getOptionalCtxService(ctx, 'settings') as {
    describe?: () => ReadonlyArray<{ readonly ns: string; readonly value?: unknown }>
  } | undefined
  if (typeof settings?.describe !== 'function') return 'en'
  try {
    const desc = settings.describe().find(d => d.ns === 'locale')
    const pref = (desc?.value as { readonly preference?: unknown } | undefined)?.preference
    if (typeof pref === 'string' && pref.trim().toLowerCase().startsWith('zh')) return 'zh'
  } catch { /* fall back to English when settings are unreadable */ }
  return 'en'
}

export function apply(ctx: Context): void {
  const brainHooks = ctx.get('cabinetBrain')
  const roster = new CabinetRosterService(ctx, brainHooks)
  ctx.inject(['connection'], (connCtx) => {
    registerCabinetRoutes(connCtx, connCtx.cabinetHost, roster)
  })
  ctx.inject(['commands'], (cmdCtx) => {
    const host = cmdCtx.cabinetHost
    const bound = new Map<string, () => void>()
    let currentLang: 'zh' | 'en' = readHostRoutineLang(cmdCtx)
    const isRoutineAllowed = (agent: Parameters<typeof host.classifySessionRole>[0]): boolean => {
      if (agent.session.header.parentSession !== undefined) return false
      const role = host.classifySessionRole(agent)
      if (role === 'ephemeral') return false
      if (role === 'matter' || role === 'primary-topic') return true
      return host.resolveEffectiveSeat(agent).primary === true
    }
    const buildRoutineDef = (lang: 'zh' | 'en') => ({
      name: 'routine',
      description: lang === 'zh' ? '查看或立即试跑常驻例行事务' : 'List or run standing routines',
      input: { hint: lang === 'zh' ? '[例行编号]' : '[routine-id]' },
      handler: async ({ rawInput }: { readonly rawInput: string }) => {
        const q = rawInput.trim()
        const list = roster.getRoutines()
        if (q === '') {
          if (list.length === 0) {
            return {
              kind: 'success' as const,
              text: lang === 'zh' ? '当前尚未配置例行事务。' : 'No standing routines configured.',
            }
          }
          const lines = list.map(r => `- [${r.enabled ? (lang === 'zh' ? '开' : 'ON') : (lang === 'zh' ? '关' : 'OFF')}] \`${r.id}\` · ${r.title} (${r.triggerLabel})`)
          return {
            kind: 'success' as const,
            text: lang === 'zh'
              ? `常驻例行事务：\n${lines.join('\n')}\n\n执行 \`/routine <编号>\` 可立即触发。`
              : `Standing routines:\n${lines.join('\n')}\n\nRun \`/routine <id>\` to trigger.`,
          }
        }
        try {
          const res = await roster.runRoutineNow(q)
          return {
            kind: 'success' as const,
            text: res.skipped === true
              ? (lang === 'zh'
                ? `已跳过「${res.routine.title}」：${res.notice ?? res.routine.lastSummary ?? '暂无可处理内容'}`
                : `Routine "${res.routine.title}" skipped: ${res.notice ?? res.routine.lastSummary ?? 'nothing to process'}`)
              : (lang === 'zh'
                ? `已触发「${res.routine.title}」→ ${res.routine.lastSummary ?? res.seatId}`
                : `Triggered routine "${res.routine.title}" -> ${res.routine.lastSummary ?? res.seatId}`),
          }
        } catch (err) {
          return { kind: 'error' as const, text: err instanceof Error ? err.message : String(err) }
        }
      },
    })
    const syncAgent = (agent: Parameters<typeof host.classifySessionRole>[0], force = false): void => {
      const sid = String(agent.id)
      const allowed = isRoutineAllowed(agent)
      const existing = bound.get(sid)
      if (force && existing !== undefined) {
        bound.delete(sid)
        existing()
      }
      if (allowed && (force || existing === undefined)) {
        const agentCommands = agent.ctx.get('commands')
        if (agentCommands !== undefined) bound.set(sid, agentCommands.register(buildRoutineDef(currentLang)))
      } else if (!allowed && existing !== undefined && !force) {
        bound.delete(sid)
        existing()
      }
    }
    const syncAll = (force = false): void => {
      for (const agent of cmdCtx.agents.list()) syncAgent(agent, force)
    }
    const refreshLang = (langCtx: Context): void => {
      const nextLang = readHostRoutineLang(langCtx)
      if (nextLang === currentLang) return
      currentLang = nextLang
      syncAll(true)
    }
    (cmdCtx.inject as (deps: readonly string[], cb: (scope: Context) => void) => void)(['settings'], (sCtx) => {
      sCtx.effect(() => {
        refreshLang(sCtx)
        const offSettings = (sCtx.on as (event: string, listener: (ns: unknown) => void) => () => void)(
          'settings/document-updated',
          (ns) => {
            if (ns === 'locale') refreshLang(sCtx)
          },
        )
        return () => { offSettings() }
      }, 'cabinet-roster.routineCommandLocale')
    })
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
