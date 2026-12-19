/**
 * BUG-682 regression: verify_deliverable must only sign a host-recomputed receipt when every
 * declared figure/total was actually evaluated from an expression (script-file entries are
 * seat-declared and must not be promoted to host-recomputed).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { readMatchingHostVerificationReceipt } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Round-1 S4 arithmetic receipt', () => {
  it('BUG-682: a script-path figure passes verification but gets no host receipt; an expression still gets one', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error(resolved.error.message)
    const dir = join(h.deskDir, 'deliverables', 'bug682')
    mkdirSync(dir, { recursive: true })
    const markdown = '# Arithmetic\n\n收入 100\n'
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')
    writeFileSync(join(dir, 'calc.py'), 'print(100)\n', 'utf8')

    const verify = (args: Record<string, unknown>) => executeSingleTool(h.ctx, {
      callId: ToolCallId(`bug682-${Math.random().toString(36).slice(2)}`),
      name: 'verify_deliverable',
      arguments: { file_path: 'deliverables/bug682/README.md', ...args },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })

    const scriptRun = await verify({ figures: [{ label: '收入', value: 100, script: 'calc.py' }] })
    expect(scriptRun.isError).toBe(false)
    const scriptValue = scriptRun.value as { ok: boolean; warnings?: string[] }
    expect(scriptValue.ok).toBe(true)
    expect(readMatchingHostVerificationReceipt(h.host.dataDir, 'deliverables/bug682', markdown)).toBeUndefined()

    const exprRun = await verify({ figures: [{ label: '收入', value: 100, script: '60+40' }] })
    expect(exprRun.isError).toBe(false)
    expect((exprRun.value as { ok: boolean }).ok).toBe(true)
    const receipt = readMatchingHostVerificationReceipt(h.host.dataDir, 'deliverables/bug682', markdown)
    expect(receipt).toBeDefined()
    expect(receipt?.header).toBe('1/1 算术核验通过')
  })
})
