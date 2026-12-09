/**
 * BUG-610 / BUG-611: `verify_deliverable` diagnostics must name the real cause.
 * - A relative link that leaves the bundle is refused (BUG-141/192) but must not be reported as a plain
 *   "file does not exist" — and the wording must not reveal whether the outside target exists.
 * - An arithmetic mismatch must show the full-precision recomputed value, the difference and the tolerance,
 *   never two identical-looking numbers; the judgment itself is unchanged.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { executeSingleTool } from './helpers/execute-tool.ts'
import { createRealCabinetHarness, type RealCabinetHarness } from './helpers/real-cabinet-harness.ts'

const harnesses: RealCabinetHarness[] = []

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(h => h.dispose()))
})

async function bootVerifier() {
  const h = await createRealCabinetHarness({ mountRoster: true })
  harnesses.push(h)
  await h.roster!.reconcileSeats()
  const chiefSid = h.host.getSeatById('chief')!.currentSessionId!
  const resolved = await h.ctx.sessionController.resolveAgent(SessionId(chiefSid))
  if ('error' in resolved) throw new Error(resolved.error.message)
  let n = 0
  const verify = async (args: Record<string, unknown>) => {
    n += 1
    const res = await executeSingleTool(h.ctx, {
      callId: ToolCallId(`verify-diag-${n}`),
      name: 'verify_deliverable',
      arguments: args,
      agent: resolved.agent,
      signal: new AbortController().signal,
    })
    return res.value as { ok: boolean; issues: string[] }
  }
  return { h, verify }
}

describe('verify_deliverable diagnostics (BUG-610 / BUG-611)', () => {
  it('BUG-610: a link leaving the bundle is explained as bundle-confined, identically for existing and absent targets', async () => {
    const { h, verify } = await bootVerifier()
    const a = join(h.deskDir, 'deliverables', 'bundle-a')
    const b = join(h.deskDir, 'deliverables', 'bundle-b')
    mkdirSync(a, { recursive: true })
    mkdirSync(b, { recursive: true })
    writeFileSync(join(b, 'x.md'), '# x\n', 'utf8')
    writeFileSync(join(a, 'README.md'), '# a\n\n[real sibling](../bundle-b/x.md)\n[absent sibling](../bundle-b/nope.md)\n', 'utf8')

    const out = await verify({ file_path: 'deliverables/bundle-a/README.md' })
    expect(out.ok).toBe(false)
    const [real, absent] = out.issues
    // Same wording for an existing and a non-existing outside target: the receipt is not an existence oracle.
    const strip = (s: string | undefined) => (s ?? '').replace(/"[^"]*"/u, '"<target>"').replace(/\(L\d+\)/u, '(L<n>)')
    expect(strip(real)).toBe(strip(absent))
    expect(real).toMatch(/outside the bundle/u)
    expect(real).toMatch(/backticked/u)
    expect(real).not.toMatch(/: file does not exist$/u)
  })

  it('BUG-611: a tolerance miss shows the full-precision recomputed value, the difference and the tolerance; passing values still pass', async () => {
    const { h, verify } = await bootVerifier()
    const dir = join(h.deskDir, 'deliverables', 'arith')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'README.md'), '# arith\n\n人时 166.666667 与 63333.333333\n', 'utf8')

    const miss = await verify({
      file_path: 'deliverables/arith/README.md',
      figures: [{ label: 'ruler', script: '100000/3/200', value: 166.666667 }],
    })
    expect(miss.ok).toBe(false)
    const issue = miss.issues.find(i => i.includes('expression-mismatch'))
    expect(issue).toBeDefined()
    expect(issue).toContain('166.66666666666669')
    expect(issue).toMatch(/容差/u)
    expect(issue).toMatch(/1e-9/u)

    const pass = await verify({
      file_path: 'deliverables/arith/README.md',
      figures: [{ label: 'dep', script: '200000*0.95/3', value: 63333.333333 }],
    })
    expect(pass.ok).toBe(true)
  })
})
