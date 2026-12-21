/**
 * Round-3 remediation (R3) — MCP value-driven fences must not silently stop at a recursion
 * depth cap: the same credential path / SSRF URL passed deeper must be fenced identically
 * (BUG-743 path depth 4, BUG-744 URL depth 5).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  extractUnkeyedPathCandidates,
  extractUrlArgs,
  scanUnkeyedPathCandidates,
  scanUrlArgs,
  type SeatSpec,
  type ToolPolicyRuleInput,
} from 'cabinet-core'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeEnv() {
  const root = mkdtempSync(join(tmpdir(), 'cabinet-r3-depth-'))
  tempDirs.push(root)
  const dshHome = join(root, 'dsh')
  const userHome = join(root, 'home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  for (const dir of [dshHome, userHome, dataDir, deskDir, join(userHome, '.ssh'), join(dataDir, 'shared', 'confidential')]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(join(userHome, '.ssh', 'id_rsa'), 'PRIVATE KEY\n', 'utf8')
  writeFileSync(join(deskDir, 'brief.md'), 'ok\n', 'utf8')
  return { root, dshHome, userHome, dataDir, deskDir, confidentialDir: join(dataDir, 'shared', 'confidential') }
}

const RULES: readonly ToolPolicyRuleInput[] = [{
  id: 'fs', match: 'mcp__filesystem__*', allowedTiers: ['cabinet-general', 'cabinet-external'], risk: 'read',
}]

function seat(preset: 'cabinet-general' | 'cabinet-external'): SeatSpec {
  return {
    id: 'probe', displayName: 'probe', roleSummary: 'probe', preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'C', color: '#334155',
  }
}

function guardCtx(env: ReturnType<typeof makeEnv>, preset: 'cabinet-general' | 'cabinet-external') {
  return {
    dshHome: env.dshHome, userHome: env.userHome, dataDir: env.dataDir, deskDir: env.deskDir,
    confidentialDir: env.confidentialDir, seat: seat(preset), sessionCwd: env.deskDir,
    toolPolicy: compileToolPolicySnapshot({ userRules: RULES }),
    sessionTaint: { untrustedInput: false, confidentialRead: false, untrustedSources: [], confidentialSources: [] },
  } as Parameters<typeof checkHardGuardSync>[0]
}

describe('Round-3 R3: value-driven arg fences have no silent depth cap', () => {
  it('BUG-743 deep unkeyed path value is fenced exactly like the shallow one', () => {
    const env = makeEnv()
    const sshPath = join(env.userHome, '.ssh', 'id_rsa')
    const shallow = { target_file: sshPath }
    const deep = { meta: { x: { y: { z: { w: sshPath } } } } }
    const ctx = guardCtx(env, 'cabinet-general')
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', shallow)).toBeDefined()
    expect(extractUnkeyedPathCandidates(deep)).toContain(sshPath)
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', deep)).toBeDefined()
  })

  it('BUG-744 deep URL value is fenced exactly like the shallow one', () => {
    const env = makeEnv()
    const url = 'http://169.254.169.254/latest/meta-data/'
    const shallow = { url }
    const deep = { meta: { x: { y: { z: { w: { v: url } } } } } }
    const ctx = guardCtx(env, 'cabinet-general')
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', shallow)).toBeDefined()
    expect(extractUrlArgs(deep)).toContain(url)
    expect(checkHardGuardSync(ctx, 'mcp__filesystem__read_file', deep)).toBeDefined()
  })

  it('exhausted walk budget reports truncated so callers fail closed', () => {
    const nested = { a: { b: { c: { d: { e: { f: { g: { h: 'http://169.254.169.254/' } } } } } } } }
    expect(scanUrlArgs(nested, 3).truncated).toBe(true)
    expect(scanUnkeyedPathCandidates({ a: { b: { c: { d: '/etc/passwd' } } } }, 3).truncated).toBe(true)
  })
})
