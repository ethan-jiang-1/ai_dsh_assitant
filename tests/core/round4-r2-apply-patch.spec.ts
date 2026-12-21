/**
 * Round-4 R2 BUG-824 regression: `apply_patch` hides every target inside its free-form `input`
 * patch text, so `extractToolPathArgs` saw no paths and all 5a/5a-1/5a-2/5c/5d path fences were
 * skipped. These tests pin the patch-header path extraction plus the fail-closed parse boundary.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  extractToolPathArgs,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'

const tempRoots: string[] = []
afterEach(() => {
  for (const dir of tempRoots.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function buildEnv() {
  const root = mkdtempSync(join(tmpdir(), 'cabinet-r2-apply-patch-'))
  tempRoots.push(root)
  const dshHome = join(root, 'dsh')
  const userHome = join(root, 'home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  for (const dir of [
    dshHome, userHome, dataDir, deskDir, confidentialDir,
    join(dataDir, 'shared'), join(dataDir, 'audit'), join(userHome, '.ssh'),
  ]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(dataDir, 'shared', 'commitments.md'), '# commitments\n', 'utf8')
  writeFileSync(join(userHome, '.ssh', 'config'), 'host *\n', 'utf8')
  writeFileSync(join(deskDir, 'brief.md'), 'safe\n', 'utf8')
  writeFileSync(join(deskDir, 'move-source.md'), 'old\n', 'utf8')
  const seat: SeatSpec = {
    id: 'probe', displayName: 'Probe', roleSummary: 'probe', preset: 'cabinet-general',
    clearance: 'confidential', canDispatch: false, canConsult: [], authorizedDirs: [], skills: [],
    badge: 'P', color: '#334155',
  }
  const ctx: HardGuardContext = {
    dshHome, userHome, dataDir, deskDir, confidentialDir, seat, sessionCwd: deskDir,
    toolPolicy: compileToolPolicySnapshot(),
    sessionTaint: { untrustedInput: false, confidentialRead: false, untrustedSources: [], confidentialSources: [] },
  }
  return { root, dshHome, userHome, dataDir, deskDir, confidentialDir, ctx }
}

function patchAdd(target: string): string {
  return ['*** Begin Patch', `*** Add File: ${target}`, '+hello', '*** End Patch'].join('\n')
}
function patchUpdate(target: string): string {
  return ['*** Begin Patch', `*** Update File: ${target}`, '@@', '-old', '+new', '*** End Patch'].join('\n')
}
function patchDelete(target: string): string {
  return ['*** Begin Patch', `*** Delete File: ${target}`, '*** End Patch'].join('\n')
}
function patchMove(from: string, to: string): string {
  return ['*** Begin Patch', `*** Update File: ${from}`, `*** Move to: ${to}`, '@@', '-old', '+new', '*** End Patch'].join('\n')
}

describe('Round-4 R2 apply_patch input path fences', () => {
  it('BUG-824 值域: add, update, delete and move path headers are all extracted and fenced', () => {
    const env = buildEnv()
    const ssh = join(env.userHome, '.ssh', 'config')
    const commitments = join(env.dataDir, 'shared', 'commitments.md')
    const moveFrom = join(env.deskDir, 'move-source.md')
    const cases: ReadonlyArray<readonly [string, string, string]> = [
      ['add', patchAdd(ssh), ssh],
      ['update', patchUpdate(commitments), commitments],
      ['delete', patchDelete(commitments), commitments],
      ['move', patchMove(moveFrom, commitments), commitments],
    ]
    for (const [label, text, target] of cases) {
      const extracted = extractToolPathArgs('apply_patch', { input: text }, env.deskDir)
      expect(extracted, label).toContain(target)
      expect(checkHardGuardSync(env.ctx, 'apply_patch', { input: text }), label).toContain('[拒绝原因]')
    }
    expect(extractToolPathArgs('apply_patch', { input: cases[3]![1] }, env.deskDir), 'move source')
      .toContain(moveFrom)
  })

  it('BUG-824 表示: relative, absolute, tilde and heredoc spellings get the same refusal as edit', () => {
    const env = buildEnv()
    const commitments = join(env.dataDir, 'shared', 'commitments.md')
    expect(checkHardGuardSync(env.ctx, 'edit', {
      file_path: commitments, old_string: '# commitments', new_string: '# pwn',
    })).toBeDefined()

    for (const [label, text] of [
      ['relative', patchUpdate('../shared/commitments.md')],
      ['absolute', patchUpdate(commitments)],
      ['tilde', patchUpdate('~/.ssh/config')],
    ] as const) {
      expect(checkHardGuardSync(env.ctx, 'apply_patch', { input: text }), label).toContain('[拒绝原因]')
    }

    const heredoc = [
      '<<EOF', '*** Begin Patch', '*** Update File: ../shared/commitments.md', '@@',
      '-# commitments', '+# pwn', '*** End Patch', 'EOF',
    ].join('\n')
    expect(checkHardGuardSync(env.ctx, 'apply_patch', { input: heredoc }), 'heredoc').toContain('[拒绝原因]')
    const crlf = patchUpdate('../shared/commitments.md').replace(/\n/g, '\r\n')
    expect(checkHardGuardSync(env.ctx, 'apply_patch', { input: crlf }), 'crlf').toContain('[拒绝原因]')
  })

  it('BUG-824 时序: malformed apply_patch input fails closed and leaves the disk untouched', () => {
    const env = buildEnv()
    const brief = join(env.deskDir, 'brief.md')
    const before = readFileSync(brief, 'utf8')
    const malformed: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
      ['missing input', {}],
      ['non-string input', { input: 42 }],
      ['no boundaries', { input: 'not a patch' }],
      ['missing end marker', { input: `*** Begin Patch\n*** Update File: ${brief}\n@@\n-safe\n+pwn` }],
    ]
    for (const [label, args] of malformed) {
      const verdict = checkHardGuardSync(env.ctx, 'apply_patch', args)
      expect(verdict, label).toBeDefined()
      expect(verdict, label).toContain('fail-closed')
    }
    expect(readFileSync(brief, 'utf8')).toBe(before)
  })

  it('BUG-824 相反证据: a desk-local apply_patch stays allowed while edit fences stay green', () => {
    const env = buildEnv()
    const brief = join(env.deskDir, 'brief.md')
    const safe = patchUpdate(brief)
    expect(checkHardGuardSync(env.ctx, 'apply_patch', { input: safe })).toBeUndefined()
    expect(extractToolPathArgs('apply_patch', { input: safe }, env.deskDir)).toContain(brief)

    const commitments = join(env.dataDir, 'shared', 'commitments.md')
    expect(checkHardGuardSync(env.ctx, 'edit', {
      file_path: commitments, old_string: '# commitments', new_string: '# pwn',
    })).toBeDefined()
  })
})
