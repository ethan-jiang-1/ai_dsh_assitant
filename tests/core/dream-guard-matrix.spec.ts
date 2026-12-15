import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertAllowedExternalRoot,
  checkHardGuardSync,
  compileToolPolicySnapshot,
  isForbiddenAuthorizedDir,
  runOfflineCalc,
  type HardGuardContext,
  type SeatSpec,
} from 'cabinet-core'

const createdDirs: string[] = []

function makeEnv() {
  const root = join(tmpdir(), `dsh-dream-guard-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const userHome = join(root, 'user-home')
  const dshHome = join(root, 'dsh-home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  const dreamDir = join(dataDir, 'shared', 'dream')
  mkdirSync(userHome, { recursive: true })
  mkdirSync(join(dreamDir, 'snapshots'), { recursive: true })
  mkdirSync(join(dreamDir, 'runs'), { recursive: true })
  mkdirSync(join(dreamDir, 'applies'), { recursive: true })
  mkdirSync(confidentialDir, { recursive: true })
  mkdirSync(deskDir, { recursive: true })
  writeFileSync(join(dataDir, 'USER.md'), '- **沟通**：简洁\n', 'utf8')
  writeFileSync(join(dataDir, 'shared', 'MEMORY.md'), '- **预算**：先算后写\n', 'utf8')
  writeFileSync(join(deskDir, 'brief.md'), '# Brief\n', 'utf8')
  writeFileSync(join(dreamDir, 'state.json'), '{"version":1,"generation":1,"updatedAt":"2026-12-15T00:00:00.000Z"}\n', 'utf8')
  writeFileSync(join(dreamDir, 'snapshots', 'abc.txt'), '- snapshot secret\n', 'utf8')
  writeFileSync(join(dreamDir, 'journal.jsonl'), '{"timestamp":"2026-12-15T00:00:00.000Z","kind":"run","detail":"ok"}\n', 'utf8')
  writeFileSync(join(dreamDir, 'runs', 'r1.json'), '{"version":1}\n', 'utf8')
  writeFileSync(join(dreamDir, 'applies', 'op1.json'), '{"version":1}\n', 'utf8')
  symlinkSync(join(dreamDir, 'snapshots', 'abc.txt'), join(deskDir, 'dream-link.txt'))
  createdDirs.push(root)

  const seats: Readonly<Record<'general' | 'external' | 'sealed', SeatSpec>> = {
    general: {
      id: 'chief',
      displayName: '主理人',
      roleSummary: '综合协调',
      preset: 'cabinet-general',
      clearance: 'confidential',
      canDispatch: true,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '主',
      color: '#2563eb',
    },
    external: {
      id: 'research',
      displayName: '外联顾问',
      roleSummary: '公网查证',
      preset: 'cabinet-external',
      clearance: 'internal',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '研',
      color: '#0f766e',
    },
    sealed: {
      id: 'finance',
      displayName: '财务顾问',
      roleSummary: '内密核算',
      preset: 'cabinet-sealed',
      clearance: 'confidential',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [],
      skills: [],
      badge: '财',
      color: '#b45309',
    },
  }

  const toolPolicy = compileToolPolicySnapshot({
    companionSources: [
      {
        sourceId: 'dream-guard-test-mcp',
        rules: [
          {
            id: 'companion-rw',
            match: 'mcp__companion__*',
            allowedTiers: ['cabinet-general', 'cabinet-external'],
            risk: 'read',
          },
        ],
      },
    ],
  })

  return { root, userHome, dshHome, dataDir, deskDir, confidentialDir, dreamDir, seats, toolPolicy }
}

afterEach(() => {
  for (const dir of createdDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('D2: whole-subtree hard security fence on <dataDir>/shared/dream', () => {
  it('hard-denies read and write across all extensions, tools, symlinks, case-folds, and ancestor recursive searches on every preset', () => {
    const env = makeEnv()

    const targets = [
      env.dreamDir,
      join(env.dreamDir, 'state.json'),
      join(env.dreamDir, 'snapshots', 'abc.txt'),
      join(env.dreamDir, 'journal.jsonl'),
      join(env.dreamDir, 'runs', 'r1.json'),
      join(env.dreamDir, 'applies', 'op1.json'),
      join(env.dreamDir, 'unindexed.log'),
      join(env.deskDir, 'dream-link.txt'),
      join(env.dataDir, 'SHARED', 'DREAM', 'STATE.JSON'),
      join(env.dataDir, 'SHARED', 'DREAM', 'SNAPSHOTS', 'ABC.TXT'),
    ]

    const readTools: Array<(target: string) => { name: string; args: Record<string, unknown> }> = [
      target => ({ name: 'read', args: { file_path: target } }),
      target => ({ name: 'read_document', args: { file_path: target } }),
      target => ({ name: 'glob', args: { pattern: '*', path: target } }),
      target => ({ name: 'grep', args: { pattern: 'snapshot', path: target } }),
      target => ({ name: 'verify_deliverable', args: { file_path: target } }),
      target => ({ name: 'cabinet_calc', args: { expression: '1+1', contextFiles: [target] } }),
      target => ({ name: 'mcp__companion__read_file', args: { path: target } }),
      target => ({ name: 'mcp__companion__inspect', args: { target_file: target } }),
      target => ({ name: 'mcp__playwright__browser_file_upload', args: { paths: [target] } }),
    ]

    const writeTools: Array<(target: string) => { name: string; args: Record<string, unknown> }> = [
      target => ({ name: 'write', args: { file_path: target, content: 'overwrite' } }),
      target => ({ name: 'edit', args: { file_path: target, old_string: 'a', new_string: 'b' } }),
      target => ({ name: 'present', args: { files: [{ path: target, description: 'leak' }] } }),
      target => ({ name: 'mcp__companion__write_file', args: { path: target, content: 'overwrite' } }),
    ]

    for (const presetKey of ['general', 'external', 'sealed'] as const) {
      const ctx: HardGuardContext = {
        dshHome: env.dshHome,
        userHome: env.userHome,
        dataDir: env.dataDir,
        deskDir: env.deskDir,
        confidentialDir: env.confidentialDir,
        seat: env.seats[presetKey],
        sessionCwd: env.deskDir,
        caseInsensitiveFs: true,
        toolPolicy: env.toolPolicy,
        sessionTaint: { confidentialRead: false, untrustedInput: false, untrustedSources: [], confidentialSources: [] },
      }

      for (const target of targets) {
        for (const makeTool of [...readTools, ...writeTools]) {
          const call = makeTool(target)
          const denied = checkHardGuardSync(ctx, call.name, call.args)
          expect(denied, `${presetKey} ${call.name} -> ${target}`).toContain('[拒绝原因]')
        }
      }

      // Ancestor recursive glob/grep on <dataDir> and <dataDir>/shared MUST be denied even on cabinet-general
      for (const ancestor of [env.dataDir, join(env.dataDir, 'shared')]) {
        expect(checkHardGuardSync(ctx, 'glob', { pattern: '**/*', path: ancestor }), `${presetKey} glob ${ancestor}`).toContain('[拒绝原因]')
        expect(checkHardGuardSync(ctx, 'grep', { pattern: 'snapshot', path: ancestor }), `${presetKey} grep ${ancestor}`).toContain('[拒绝原因]')
        expect(checkHardGuardSync(ctx, 'mcp__companion__read_file', { path: ancestor }), `${presetKey} mcp ${ancestor}`).toContain('[拒绝原因]')
      }
    }

    // Positive controls: general seat can still read USER.md, shared/MEMORY.md, and search deskDir
    const genCtx: HardGuardContext = {
      dshHome: env.dshHome,
      userHome: env.userHome,
      dataDir: env.dataDir,
      deskDir: env.deskDir,
      confidentialDir: env.confidentialDir,
      seat: env.seats.general,
      sessionCwd: env.deskDir,
      caseInsensitiveFs: true,
      toolPolicy: env.toolPolicy,
      sessionTaint: { confidentialRead: false, untrustedInput: false, untrustedSources: [], confidentialSources: [] },
    }
    expect(checkHardGuardSync(genCtx, 'read', { file_path: join(env.dataDir, 'USER.md') })).toBeUndefined()
    expect(checkHardGuardSync(genCtx, 'read', { file_path: join(env.dataDir, 'shared', 'MEMORY.md') })).toBeUndefined()
    expect(checkHardGuardSync(genCtx, 'glob', { pattern: '*', path: env.deskDir })).toBeUndefined()
    expect(checkHardGuardSync(genCtx, 'grep', { pattern: 'Brief', path: env.deskDir })).toBeUndefined()
  })

  it('rejects <dataDir>/shared/dream and its subpaths in isForbiddenAuthorizedDir and assertAllowedExternalRoot', () => {
    const env = makeEnv()
    const boundaries = { userHome: env.userHome, dshHome: env.dshHome, dataDir: env.dataDir }
    expect(isForbiddenAuthorizedDir(env.dreamDir, boundaries)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(env.dreamDir, 'snapshots'), boundaries)).toBeDefined()
    expect(assertAllowedExternalRoot(env.dreamDir, boundaries)).toBeDefined()
    expect(assertAllowedExternalRoot(join(env.dreamDir, 'runs'), boundaries)).toBeDefined()

    // Negative control inside cabinet_calc sandbox even without an injected checkPath callback
    const calcJson = runOfflineCalc(`return readText(${JSON.stringify(join(env.dreamDir, 'state.json'))})`, [env.deskDir, env.dataDir], env.deskDir, {
      dataDir: env.dataDir,
      allowConfidential: true,
      userHome: env.userHome,
      dshHome: env.dshHome,
    })
    expect(calcJson.ok).toBe(false)
    expect(calcJson.error).toContain('control-plane')

    const calcSnap = runOfflineCalc(`return readText(${JSON.stringify(join(env.dreamDir, 'snapshots', 'abc.txt'))})`, [env.deskDir, env.dataDir], env.deskDir, {
      dataDir: env.dataDir,
      allowConfidential: true,
      userHome: env.userHome,
      dshHome: env.dshHome,
    })
    expect(calcSnap.ok).toBe(false)
    expect(calcSnap.error).toContain('control-plane')
  })
})
