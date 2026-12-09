/**
 * Rung 2 structural-defense tests for `host-fs-gateway.ts` (Slice 2):
 * - `verify_deliverable` persists a host-owned receipt in `<cabinetHome>/shared/verification-receipts.json`
 *   (outside `<deskDir>`), earning `host-recomputed` on `/api/cabinet.deliverable` without trusting any
 *   seat-writable `verification.json`;
 * - Post-verification tampering of the deliverable Markdown immediately invalidates the host receipt via
 *   SHA-256 mismatch (never leaves a stale green tick);
 * - Symlinked `verification.json` or symlinked deliverable paths are deterministically refused.
 */
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { registerCabinetRoutes } from '../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts'
import { isSafeRegularFileInDir } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

describe('Host FS gateway & host-owned verification receipts (Slice 2)', () => {
  it('issues host-owned receipt outside deskDir, honors it without verification.json, and invalidates on post-edit tampering', async () => {
    const h = await createRealCabinetHarness({ mountRoster: true })
    harnesses.push(h)
    const routes = new Map<string, { readonly path: string; readonly fetch: (req: Request) => Promise<Response> | Response }>()
    h.ctx.provide('connection' as never, {
      fetch: {
        register: (route: { readonly path: string; readonly fetch: (req: Request) => Promise<Response> | Response }) => {
          routes.set(route.path, route)
          return async () => { routes.delete(route.path) }
        },
      },
    } as never)
    registerCabinetRoutes(h.ctx, h.host, h.roster!)
    await h.roster!.reconcileSeats()
    const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
    const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
    if ('error' in resolved) throw new Error(resolved.error.message)

    // Create a clean deliverable bundle with NO verification.json written by the seat
    const relDir = 'deliverables/host-receipt-demo'
    const absDir = join(h.deskDir, relDir)
    mkdirSync(absDir, { recursive: true })
    const mdPath = join(absDir, 'README.md')
    writeFileSync(mdPath, '# 预算核验\n\n- 研发费用 12,000 元\n- 市场费用 8,000 元\n- 合计 20,000 元\n', 'utf8')

    // Run real verify_deliverable tool with computable arithmetic expressions
    const vRes = await executeSingleTool(h.ctx, {
      callId: ToolCallId('verify-receipt-1'),
      name: 'verify_deliverable',
      arguments: {
        file_path: relDir,
        figures: [
          { label: '研发费用', value: 12000, script: '6000 * 2' },
          { label: '市场费用', value: 8000, script: '4000 * 2' },
        ],
        totals: [
          { label: '合计', over: ['研发费用', '市场费用'], value: 20000, script: '12000 + 8000' },
        ],
      },
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    expect(vRes.isError).toBe(false)
    expect((vRes.value as { ok?: boolean }).ok).toBe(true)

    // Host-owned receipt exists OUTSIDE deskDir under <cabinetHome>/shared/verification-receipts.json
    expect(existsSync(join(h.dataDir, 'shared', 'verification-receipts.json'))).toBe(true)
    expect(existsSync(join(absDir, 'verification.json'))).toBe(false)

    // `/api/cabinet.deliverable` returns `host-recomputed` purely from the host-owned receipt
    const getDeliverable = routes.get('/api/cabinet.deliverable')!.fetch
    const res1 = await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(relDir)}`))
    const body1 = await res1.json() as { verification?: { trust?: string; rows?: Array<{ label: string; ok?: boolean }> } }
    expect(body1.verification?.trust).toBe('host-recomputed')
    expect(body1.verification?.rows?.length).toBe(3)
    expect(body1.verification?.rows?.every(r => r.ok === true)).toBe(true)

    // Post-verification tampering of README.md invalidates SHA-256 receipt immediately!
    writeFileSync(mdPath, '# 预算核验\n\n- 研发费用 99,999 元\n- 市场费用 8,000 元\n- 合计 20,000 元\n', 'utf8')
    const res2 = await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(relDir)}`))
    const body2 = await res2.json() as { verification?: { trust?: string } }
    expect(body2.verification).toBeUndefined()

    // Symlinked verification.json inside bundle is never followed (dropped by bundle listing AND refused by gateway)
    const outsideJson = join(h.tempRoot, 'outside-verify.json')
    writeFileSync(outsideJson, JSON.stringify({ figures: [{ label: '合计', value: 20000, script: '12000 + 8000' }] }), 'utf8')
    symlinkSync(outsideJson, join(absDir, 'verification.json'))
    expect(isSafeRegularFileInDir(absDir, 'verification.json')).toBe(false)
    const res3 = await getDeliverable(new Request(`http://local/api/cabinet.deliverable?dir=${encodeURIComponent(relDir)}`))
    const body3 = await res3.json() as { verification?: { trust?: string } }
    expect(body3.verification).toBeUndefined()
  })
})
