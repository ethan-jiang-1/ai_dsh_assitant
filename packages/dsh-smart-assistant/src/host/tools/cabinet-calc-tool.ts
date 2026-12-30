/**
 * `cabinet_calc` host tool registration (`cabinet-sealed` / calc-capable seats only):
 * zero-network deterministic `node:vm` calculation tool.
 *
 * @module dsh-smart-assistant/host/tools/cabinet-calc-tool
 */
import { join } from 'node:path'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { resolveEffectiveCapabilities } from '../../core/roster/index.ts'
import { checkHardGuardSync, isForbiddenAuthorizedDir, runOfflineCalc, wrapUntrustedExternalContent } from '../../core/ifc/index.ts'
import { recordCabinetTrace, type SubsystemLogger } from '../observability.ts'
import type { CabinetHostService } from '../service.ts'
import { propagateSelfAndAncestorsTaint } from './shared.ts'

export function registerCabinetCalcTool(
  agent: Agent,
  host: CabinetHostService,
  log: SubsystemLogger,
): () => void {
  const sid = String(agent.id)
  return agent.ctx.tools.register(defineTool({
    name: 'cabinet_calc',
    description: 'Execute deterministic offline JavaScript calculations in a network-free VM sandbox. Exposes readText(path), readCsv(path), round(n, digits), sum(arr), and mean(arr) fenced to the clean desk and authorized directories.',
    parameters: {
      code: { type: 'string', required: true, description: 'JavaScript function body returning a JSON-serializable calculation result.' },
      timeout_ms: { type: 'integer', description: 'Optional timeout in milliseconds (100..2000, default 2000).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          resultJson: { type: 'string', required: true },
          filesRead: { type: 'array', required: true, items: { type: 'string' } },
          untrusted: { type: 'boolean' },
          error: { type: 'string' },
        },
      },
      render: (_args, value) => {
        const text = value.ok
          ? `CALC RESULT:\n${value.resultJson}`
          : `CALC ERROR: ${value.error ?? 'unknown error'}`
        return [{
          type: 'text',
          text: value.untrusted === true ? wrapUntrustedExternalContent('cabinet_calc:untrusted-input', text) : text,
        }]
      },
    },
    isConcurrencySafe: () => true,
    execute: async ({ code, timeout_ms }, exec) => {
      const seat = host.resolveEffectiveSeat(agent)
      const cwd = host.resolveSessionCwd(agent)
      if (!resolveEffectiveCapabilities(seat).calc) {
        return {
          ok: false,
          resultJson: 'null',
          filesRead: [],
          error: `cabinet_calc is disabled for seat "${seat.id}" (${seat.preset}).`,
        }
      }
      const permittedKnowledgeRoots = host
        .resolveSeatKnowledge(seat, true)
        .filter(c => c.scope !== 'mount' || isForbiddenAuthorizedDir(c.rootPath, {
          userHome: host.userHome, dshHome: host.dshHome, dataDir: host.dataDir,
        }) === undefined)
        .map(c => c.rootPath)
      const roots = [
        host.deskDir,
        join(host.dataDir, 'advisors', seat.id),
        join(host.dataDir, 'shared'),
        join(host.dataDir, 'USER.md'),
        ...seat.authorizedDirs.map(d => d.path),
        ...permittedKnowledgeRoots,
      ]
      const guardCtx = await host.resolveHardGuardContext(agent)
      const res = await runOfflineCalc(code, roots, cwd, {
        ...(timeout_ms !== undefined ? { timeoutMs: Math.min(timeout_ms, 2000) } : {}),
        dshHome: host.dshHome,
        userHome: host.userHome,
        dataDir: host.dataDir,
        allowConfidential: seat.clearance === 'confidential',
        checkPath: canonical => checkHardGuardSync(guardCtx, 'cabinet_calc', { file_path: canonical }),
        signal: exec.signal,
      })
      let touchedUntrusted = false
      const seatAuthRoots = seat.authorizedDirs.map(d => d.path)
      for (const readFile of res.filesRead) {
        host.recordSessionFileRead(sid, readFile, cwd, seatAuthRoots)
        if (host.isConfidentialReadTarget(readFile, cwd, seat.id)) {
          propagateSelfAndAncestorsTaint(host, sid, 'confidential', `cabinet_calc:${readFile}`, `subagent:cabinet_calc:${readFile}`)
        }
        if (host.isUntrustedReadTarget(readFile, cwd, seat)) {
          touchedUntrusted = true
          propagateSelfAndAncestorsTaint(host, sid, 'untrusted', `cabinet_calc:${readFile}`, `subagent:cabinet_calc:${readFile}`)
        }
      }
      recordCabinetTrace(agent.session, 'plugin:cabinet/verify', {
        tool: 'cabinet_calc',
        pass: res.ok,
        seatId: seat.id,
        ...(res.error !== undefined ? { summary: res.error.slice(0, 160) } : {}),
      }, { logger: log })
      if (!res.ok) {
        log.warn(`cabinet_calc failed seat=${seat.id}: ${res.error ?? 'unknown error'}`)
      }
      return {
        ok: res.ok,
        resultJson: res.ok ? JSON.stringify(res.result, null, 2) : 'null',
        filesRead: [...res.filesRead],
        ...(touchedUntrusted ? { untrusted: true } : {}),
        ...(res.error !== undefined ? { error: res.error } : {}),
      }
    },
  }))
}
