/**
 * Round-4 R4 host-side verify receipt regressions (BUG-795, BUG-796).
 *
 * BUG-795: `verify_deliverable` must refuse a spaced-万 magnitude mismatch and sign no receipt.
 * BUG-796: a deliverable longer than the 262,144-char preview cap must still match its full-text
 * SHA-256 host receipt (and seat-written verification) instead of being silently downgraded.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { readMatchingHostVerificationReceipt } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { handleDeliverable, listDeliverableBundles } from '../../packages/dsh-smart-assistant/src/host/routes/deliverable-routes.ts'
import { readDeliverableFile } from 'cabinet-core'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []
afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

async function harnessWithChief(): Promise<{ h: RealCabinetHarness; agent: Agent }> {
  const h = await createRealCabinetHarness({ mountRoster: true })
  harnesses.push(h)
  await h.roster!.reconcileSeats()
  const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
  const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
  if ('error' in resolved) throw new Error(resolved.error.message)
  return { h, agent: resolved.agent }
}

function verify(h: RealCabinetHarness, agent: Agent, callId: string, args: Record<string, unknown>) {
  return executeSingleTool(h.ctx, {
    callId: ToolCallId(callId),
    name: 'verify_deliverable',
    arguments: args,
    agent,
    signal: new AbortController().signal,
  })
}

describe('Round-4 R4 verify host receipts', () => {
  it('verify_deliverable refuses a spaced 万 magnitude mismatch and signs no receipt', async () => {
    const { h, agent } = await harnessWithChief()
    const dir = join(h.deskDir, 'deliverables', 'r4-unitbug')
    mkdirSync(dir, { recursive: true })
    const markdown = '# 财务摘要\n\n总营收 1,500 万元。\n'
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')

    const wrong = await verify(h, agent, 'r4-unitbug-wrong', {
      file_path: 'deliverables/r4-unitbug/README.md',
      figures: [{ label: '营收', value: 1500, script: '1000+500' }],
    })
    expect(wrong.isError).toBe(false)
    const wrongValue = wrong.value as { ok: boolean; issues: string[] }
    expect(wrongValue.ok).toBe(false)
    expect(wrongValue.issues.join('\n')).toContain('does not appear in the document body')
    expect(readMatchingHostVerificationReceipt(h.host.dataDir, 'deliverables/r4-unitbug', markdown)).toBeUndefined()

    // The matching magnitude is still accepted and signed.
    const right = await verify(h, agent, 'r4-unitbug-right', {
      file_path: 'deliverables/r4-unitbug/README.md',
      figures: [{ label: '营收', value: 15_000_000, script: '10000000+5000000' }],
    })
    expect(right.isError).toBe(false)
    expect((right.value as { ok: boolean }).ok).toBe(true)
    expect(readMatchingHostVerificationReceipt(h.host.dataDir, 'deliverables/r4-unitbug', markdown)).toBeDefined()

    const singleDefault = handleDeliverable(h.host, new Request('http://local/api/cabinet.deliverable?dir=deliverables/r4-unitbug'))
    const singleJson = await singleDefault.json() as { verification?: { trust?: string } }
    expect(singleJson.verification?.trust).toBe('host-recomputed')
  })

  it('a >262,144-char deliverable still lists as host-recomputed after the host receipt is signed', async () => {
    const { h, agent } = await harnessWithChief()
    const dir = join(h.deskDir, 'deliverables', 'r4-bigdoc')
    mkdirSync(dir, { recursive: true })
    const markdown = '# 大报告\n\n' + '数据行 1,500 万元。\n'.repeat(20000) + '尾行 END_MARKER\n'
    expect(markdown.length).toBeGreaterThan(262_144)
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')

    const res = await verify(h, agent, 'r4-bigdoc-verify', {
      file_path: 'deliverables/r4-bigdoc/README.md',
      figures: [{ label: 'x', value: 15_000_000, script: '10000000+5000000' }],
    })
    expect(res.isError).toBe(false)
    expect((res.value as { ok: boolean }).ok).toBe(true)

    // The preview stays bounded; the truncated text itself must not match the full-text SHA.
    const preview = readDeliverableFile(h.deskDir, 'deliverables/r4-bigdoc', 'README.md')
    expect(preview.ok).toBe(true)
    if (preview.ok) {
      expect(preview.truncated).toBe(true)
      expect(preview.content.length).toBeLessThan(markdown.length)
      expect(readMatchingHostVerificationReceipt(h.host.dataDir, 'deliverables/r4-bigdoc', preview.content)).toBeUndefined()
    }

    const listed = listDeliverableBundles(h.host.dataDir, h.host.deskDir, h.host.getManifest().seats)
    const item = listed.find(entry => entry.dir === 'deliverables/r4-bigdoc')
    expect(item?.verified).toBe(true)
    expect(item?.verificationTrust).toBe('host-recomputed')
  })

  it('a seat-written verification whose figure sits past the preview cap stays seat-declared (F4=A)', async () => {
    const { h } = await harnessWithChief()
    const dir = join(h.deskDir, 'deliverables', 'r4-bigseat')
    mkdirSync(dir, { recursive: true })
    const markdown = '# 大报告\n\n' + '填充数据行。\n'.repeat(40000) + '总营收 1,500 万元。\n'
    expect(markdown.length).toBeGreaterThan(262_144)
    writeFileSync(join(dir, 'README.md'), markdown, 'utf8')
    writeFileSync(join(dir, 'verification.json'), JSON.stringify({
      arithmetic: { figures: [{ label: '总营收', value: 15_000_000, script: '10000000+5000000' }] },
    }), 'utf8')

    const listed = listDeliverableBundles(h.host.dataDir, h.host.deskDir, h.host.getManifest().seats)
    const item = listed.find(entry => entry.dir === 'deliverables/r4-bigseat')
    expect(item?.verificationTrust).toBe('seat-declared')
    expect(item?.verified).toBe(false)
  })

  it('handleDeliverable does not stamp README.md host-recomputed receipt onto another unverified file in the same dir', async () => {
    const { h, agent } = await harnessWithChief()
    const dir = join(h.deskDir, 'deliverables', 'r6-909')
    mkdirSync(dir, { recursive: true })
    const readme = '# Verified README\n\n营收 1,500 万元。\n'
    const draft = '# Unverified Appendix\n\n伪造数字 999,999 元。\n'
    writeFileSync(join(dir, 'README.md'), readme, 'utf8')
    writeFileSync(join(dir, 'appendix-draft.md'), draft, 'utf8')

    const res = await verify(h, agent, 'r6-909-verify', {
      file_path: 'deliverables/r6-909/README.md',
      figures: [{ label: '营收', value: 15_000_000, script: '10000000+5000000' }],
    })
    expect((res.value as { ok: boolean }).ok).toBe(true)

    const readmeResp = handleDeliverable(h.host, new Request('http://local/api/cabinet.deliverable?dir=deliverables/r6-909&file=README.md'))
    const readmeJson = await readmeResp.json() as { verification?: { trust?: string } }
    expect(readmeJson.verification?.trust).toBe('host-recomputed')

    const draftResp = handleDeliverable(h.host, new Request('http://local/api/cabinet.deliverable?dir=deliverables/r6-909&file=appendix-draft.md'))
    const draftJson = await draftResp.json() as { verification?: { trust?: string } }
    expect(draftJson.verification).toBeUndefined()

    // Default open (no ?file=) must use the actual primary file for receipt parity.
    const defaultResp = handleDeliverable(h.host, new Request('http://local/api/cabinet.deliverable?dir=deliverables/r6-909'))
    const defaultJson = await defaultResp.json() as { bundle?: { primaryFile?: string }; verification?: { trust?: string } }
    expect(defaultJson.bundle?.primaryFile).toBe('appendix-draft.md')
    expect(defaultJson.verification).toBeUndefined()

    // Normal-path regression: listDeliverableBundles keeps the verified badge on multi-markdown bundles.
    const listed = listDeliverableBundles(h.host.dataDir, h.host.deskDir, h.host.getManifest().seats)
    const entry = listed.find(item => item.dir === 'deliverables/r6-909')
    expect(entry?.verified).toBe(true)
    expect(entry?.verificationTrust).toBe('host-recomputed')
  })

  it('verify_deliverable guards ALL decoded citation candidates when dir%20a directory masks dir a file', async () => {
    const { h, agent } = await harnessWithChief()
    const dir = join(h.deskDir, 'deliverables', 'r6-914')
    mkdirSync(join(dir, 'dir%20a'), { recursive: true })
    // Place a sensitive `.env` inside `dir a` (Wait: hard guard denies `.env` reads for all seats!)
    mkdirSync(join(dir, 'dir a'), { recursive: true })
    writeFileSync(join(dir, 'dir a', '.env'), 'SECRET=1\n', 'utf8')
    writeFileSync(
      join(dir, 'README.md'),
      '# Report\n\n## Evidence\n| Claim | Source |\n|---|---|\n| secret | dir%20a/.env:L1-L1 |\n',
      'utf8',
    )
    const res = await verify(h, agent, 'r6-914-verify', {
      file_path: 'deliverables/r6-914/README.md',
    })
    const val = res.value as { ok: boolean; issues: string[] }
    expect(val.ok).toBe(false)
    expect(val.issues.join('\n')).toContain('refused by hard guard')
  })
})
