/**
 * Round-5 S2 BUG-850 sibling coverage: verify_deliverable's host receipt rows must use the same
 * formatVerifiedNumber helper as deliverable-routes (1e-21 must not show as "0").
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

describe('Round-5 S2 BUG-850 verify_deliverable receipt row formatting', () => {
  it('BUG-850 表示: verify_deliverable 回执行也显示 1e-21 真值', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error(resolved.error.message)
    const dir = join(h.deskDir, 'deliverables', 'bug850')
    mkdirSync(dir, { recursive: true })
    const markdown = '# 概率报告\n\n概率 1e-21。\n'
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')

    const run = await executeSingleTool(h.ctx, {
      callId: ToolCallId(`bug850-${Math.random().toString(36).slice(2)}`),
      name: 'verify_deliverable',
      arguments: {
        file_path: 'deliverables/bug850/README.md',
        figures: [{ label: '概率', value: 1e-21, script: '0.000000000000000000001' }],
      },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect(run.isError).toBe(false)
    expect((run.value as { ok: boolean }).ok).toBe(true)
    const receipt = readMatchingHostVerificationReceipt(h.host.dataDir, 'deliverables/bug850', markdown)
    expect(receipt).toBeDefined()
    expect(receipt?.rows?.[0]?.value).toBe(String(1e-21))
  })
})
