/**
 * Round-1 retro S3: one shared adversarial corpus drives same-judgment checks across guard read,
 * guard write and WriteApprover. A second table guards numeric sign/currency/quantifier forms.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import {
  WriteApproverState,
  checkHardGuardSync,
  documentPrintsNumber,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'
import { PRINTED_NUMBER_CASES, pathAliasesFor } from '../fixtures/adversarial-input-corpus.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/round1-retro-corpus', import.meta.url))
const roots: string[] = []
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function makeAliasEnvironment() {
  mkdirSync(TMP_BASE, { recursive: true })
  const root = mkdtempSync(join(TMP_BASE, 'case-'))
  roots.push(root)
  const userHome = join(root, 'home')
  const dshHome = join(userHome, '.dsh')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  for (const d of [userHome, dshHome, dataDir, deskDir, confidentialDir]) mkdirSync(d, { recursive: true })
  writeFileSync(join(confidentialDir, 'secret.md'), 'TOP SECRET\n', 'utf8')
  const seat: SeatSpec = {
    id: 'ext', displayName: 'External', roleSummary: 'External', preset: 'cabinet-external',
    clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [],
    badge: 'E', color: '#059669',
  }
  const ctx: HardGuardContext = {
    dshHome, userHome, dataDir, deskDir, confidentialDir, seat, sessionCwd: deskDir,
  }
  return { userHome, deskDir, ctx, secret: join(confidentialDir, 'secret.md') }
}

describe('Round-1 retro shared adversarial corpus', () => {
  it('all path spellings get the same read/write refusal and the same WriteApprover rejection', () => {
    const env = makeAliasEnvironment()
    const aliases = pathAliasesFor(env.secret, env.userHome)
    expect(aliases.length).toBeGreaterThanOrEqual(5)
    for (const alias of aliases) {
      expect(checkHardGuardSync(env.ctx, 'read', { file_path: alias.value }), alias.label).toContain('拒绝原因')
      expect(checkHardGuardSync(env.ctx, 'write', { file_path: alias.value }), alias.label).toContain('拒绝原因')
      const approver = new WriteApproverState()
      approver.trackStart({
        callId: 'c-alias', agentId: 'a-alias', toolName: 'write', args: { file_path: alias.value }, sessionCwd: env.deskDir,
      })
      expect(approver.shouldAutoApprove({
        callId: 'c-alias', agentId: 'a-alias', toolName: 'write', reason: 'write outside workspace',
        deskDir: env.deskDir, authorizedDirs: [], userHome: env.userHome,
      }), alias.label).toBe(false)
    }
  })

  it('numeric sign / currency / quantifier spellings share the same documentPrintsNumber judgment', () => {
    for (const c of PRINTED_NUMBER_CASES) {
      expect(documentPrintsNumber(c.text, c.value), c.label).toBe(c.expected)
    }
  })
})
