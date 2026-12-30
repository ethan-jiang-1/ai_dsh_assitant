/**
 * Rung 2 — BUG-664: `authorizedDirs` is a WIDE grant, so the boundary fence has to live at every
 * seam that can produce one, not only at the HTTP save route.
 *
 * The hole was two half-fences: the save route checked the LEXICAL path (a symlink pointing at the
 * home slipped through) while the load validator canonicalized but had NO host boundaries (so it
 * accepted the real home). Composed, they produced a seat whose read root was `$HOME`.
 *
 * This spec freezes all three layers:
 *   1. the load seam (`validateSeatEntry` / `loadEffectiveCabinetManifest`) refuses forbidden roots
 *      when it is given the host boundaries, and names the offending field;
 *   2. the guard drops a forbidden root even when it arrives from a seat that never went through
 *      that validation (defence in depth — the enforcement point);
 *   3. a legitimate grant keeps working, so the fence is not just "deny everything".
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  isForbiddenAuthorizedDir,
  loadEffectiveCabinetManifest,
  validateSeatEntry,
  type SeatSpec,
} from 'cabinet-core'
import { pathAliasesFor } from '../fixtures/adversarial-input-corpus.ts'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

interface Env {
  readonly root: string
  readonly dshHome: string
  readonly userHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
}

function makeEnv(): Env {
  const root = mkTemp('cabinet-authdirs-')
  const dshHome = join(root, 'dsh')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  const userHome = join(root, 'home')
  for (const dir of [dshHome, dataDir, deskDir, confidentialDir, userHome]) mkdirSync(dir, { recursive: true })
  return { root, dshHome, userHome, dataDir, deskDir, confidentialDir }
}

function seatRow(authorizedPath: string): Record<string, unknown> {
  return {
    id: 'research',
    displayName: '研究',
    roleSummary: 'boundary fixture',
    preset: 'cabinet-external',
    clearance: 'internal',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [{ path: authorizedPath, mode: 'read', classification: 'internal' }],
    skills: [],
    badge: 'R',
    color: '#112233',
  }
}

describe('authorizedDirs boundary seams (BUG-664)', () => {
  it('refuses every host-owned root at the load seam once boundaries are supplied', () => {
    const env = makeEnv()
    const boundaries = { dataDir: env.dataDir, dshHome: env.dshHome, userHome: env.userHome }
    const forbidden = [
      env.userHome,
      env.dshHome,
      env.dataDir,
      env.confidentialDir,
      join(env.dshHome, 'sessions'),
    ]
    for (const path of forbidden) {
      for (const alias of pathAliasesFor(path, env.userHome)) {
        const res = validateSeatEntry(seatRow(alias.value), 'advisors/research/seat.yaml', undefined, boundaries)
        expect(res.kind, `${path} (${alias.label}: ${alias.value}) must be refused`).toBe('corrupt')
        if (res.kind === 'corrupt') expect(res.reason).toContain('authorizedDirs')
      }
    }
    // A normal grant is still admissible, including one nested in the data dir (the desk).
    // `env.root` is NOT usable here: it is an ancestor of `userHome`, so covering it is the bug.
    const unrelated = mkTemp('cabinet-grant-')
    for (const path of [unrelated, env.deskDir]) {
      expect(
        validateSeatEntry(seatRow(path), 'advisors/research/seat.yaml', undefined, boundaries).kind,
        `${path} must stay admissible`,
      ).toBe('ok')
    }
  })

  it('resolves a symlink before judging it, so a link cannot launder the home in', () => {
    const env = makeEnv()
    const link = join(env.root, 'innocent-link')
    symlinkSync(env.userHome, link)
    // The SAVE route's lexical check cannot see this (it is not inside the home by spelling)...
    expect(validateSeatEntry(seatRow(link), 'advisors/research/seat.yaml').kind).toBe('ok')
    // ...but the load seam, which canonicalizes, refuses it once boundaries are known.
    const res = validateSeatEntry(
      seatRow(link),
      'advisors/research/seat.yaml',
      undefined,
      { dataDir: env.dataDir, dshHome: env.dshHome, userHome: env.userHome },
    )
    expect(res.kind).toBe('corrupt')

    // A symlinked PARENT segment must canonicalize too (existsSync/realpath followed it before).
    const parentLink = join(env.root, 'innocent-parent-link')
    symlinkSync(dirname(env.userHome), parentLink)
    const viaParent = join(parentLink, basename(env.userHome))
    expect(validateSeatEntry(
      seatRow(viaParent),
      'advisors/research/seat.yaml',
      undefined,
      { dataDir: env.dataDir, dshHome: env.dshHome, userHome: env.userHome },
    ).kind).toBe('corrupt')
  })

  it('makes the whole manifest load fail loud for a dirty seat.yaml instead of silently honouring it', () => {
    const env = makeEnv()
    mkdirSync(join(env.dataDir, 'advisors', 'research'), { recursive: true })
    const link = join(env.root, 'innocent-link')
    symlinkSync(env.userHome, link)
    writeFileSync(join(env.dataDir, 'cabinet.yaml'), [
      'schemaVersion: 1',
      'revision: 1',
      'seats:',
      '  - id: research',
      '    displayName: Research',
      '    roleSummary: probe',
      '    preset: cabinet-external',
      '    clearance: internal',
      '    canDispatch: false',
      '    canConsult: []',
      '    authorizedDirs:',
      `      - path: ${link}`,
      '        mode: read',
      '        classification: internal',
      '    skills: []',
      '    badge: R',
      '    color: "#112233"',
      '',
    ].join('\n'), 'utf8')
    writeFileSync(join(env.dataDir, 'advisors', 'research', 'seat.yaml'), [
      'id: research',
      'displayName: Research',
      'roleSummary: probe',
      'preset: cabinet-external',
      'clearance: internal',
      'canDispatch: false',
      'canConsult: []',
      'authorizedDirs:',
      `  - path: ${link}`,
      '    mode: read',
      '    classification: internal',
      'skills: []',
      'badge: R',
      'color: "#112233"',
      '',
    ].join('\n'), 'utf8')

    const res = loadEffectiveCabinetManifest(env.dataDir, {
      dataDir: env.dataDir,
      dshHome: env.dshHome,
      userHome: env.userHome,
    })
    expect(res.kind).toBe('corrupt')
    if (res.kind === 'corrupt') expect(res.reason).toContain('authorizedDirs')
  })

  it('drops a forbidden root at the enforcement point even when no validator ever saw the seat', () => {
    const env = makeEnv()
    const dirty = (authorizedDirs: SeatSpec['authorizedDirs']): SeatSpec => ({
      id: 'research',
      displayName: 'research',
      roleSummary: 'dirty seat',
      preset: 'cabinet-external',
      clearance: 'internal',
      canDispatch: false,
      canConsult: [],
      authorizedDirs,
      skills: [],
      badge: 'R',
      color: '#112233',
    })
    const ctx = (spec: SeatSpec): Parameters<typeof checkHardGuardSync>[0] => ({
      dshHome: env.dshHome,
      userHome: env.userHome,
      dataDir: env.dataDir,
      deskDir: env.deskDir,
      confidentialDir: env.confidentialDir,
      seat: spec,
      sessionCwd: env.deskDir,
      toolPolicy: compileToolPolicySnapshot(),
    })

    // The canonical home through the real `homedir()` boundary: a hand-built seat bypasses the loader.
    const homeRead = checkHardGuardSync(
      ctx(dirty([{ path: homedir(), mode: 'read' }])),
      'read',
      { file_path: join(homedir(), 'Documents', 'private.pdf') },
    )
    expect(homeRead, 'the guard must not honour a home-covering authorizedDirs entry').toBeDefined()

    // A regular grant still works, and its `read` mode still refuses writes (BUG-168 semantics).
    const grant = join(env.root, 'grant')
    mkdirSync(grant, { recursive: true })
    const granted = ctx(dirty([{ path: grant, mode: 'read' }]))
    expect(checkHardGuardSync(granted, 'read', { file_path: join(grant, 'a.txt') })).toBeUndefined()
    expect(checkHardGuardSync(granted, 'write', { file_path: join(grant, 'b.txt'), content: 'x' })).toBeDefined()
    // ...while the same subject outside every grant is refused.
    expect(checkHardGuardSync(granted, 'read', { file_path: join(env.root, 'outside.txt') })).toBeDefined()
  })

  it('B2-P1-2: canonicalizes symlinked host boundaries before compare and rejects reserved system roots', () => {
    const env = makeEnv()
    const real = join(env.root, 'real')
    const realHome = join(real, 'home')
    const realDshHome = join(real, 'dsh')
    const realData = join(realDshHome, 'cabinet')
    for (const dir of [realHome, realDshHome, realData, join(realData, 'shared', 'confidential')]) {
      mkdirSync(dir, { recursive: true })
    }
    const alias = join(env.root, 'alias')
    symlinkSync(real, alias)
    const boundaries = {
      userHome: join(alias, 'home'),
      dshHome: join(alias, 'dsh'),
      dataDir: join(alias, 'dsh', 'cabinet'),
    }
    // The same directory spelled through the real path and a symlinked boundary alias must match.
    expect(isForbiddenAuthorizedDir(realHome, boundaries)).toBeDefined()
    expect(isForbiddenAuthorizedDir(join(realData, 'shared', 'confidential'), boundaries)).toBeDefined()
    // A legitimate subdirectory of userHome stays admissible (no over-blocking).
    expect(isForbiddenAuthorizedDir(join(realHome, 'projects'), boundaries)).toBeUndefined()

    // Load seam: the alias cannot launder the home in, and reserved OS roots are refused.
    expect(validateSeatEntry(seatRow(realHome), 'advisors/research/seat.yaml', undefined, boundaries).kind).toBe('corrupt')
    for (const reserved of ['/etc', '/usr']) {
      expect(
        validateSeatEntry(seatRow(reserved), 'advisors/research/seat.yaml', undefined, boundaries).kind,
        `${reserved} must be refused as an authorized root`,
      ).toBe('corrupt')
    }

    // Enforcement seam: an external seat handed `/usr` through a hand-built manifest loses the grant.
    const reservedCtx = (authorizedDirs: SeatSpec['authorizedDirs']): Parameters<typeof checkHardGuardSync>[0] => ({
      dshHome: env.dshHome,
      userHome: env.userHome,
      dataDir: env.dataDir,
      deskDir: env.deskDir,
      confidentialDir: env.confidentialDir,
      seat: {
        id: 'research', displayName: 'research', roleSummary: 'dirty seat', preset: 'cabinet-external',
        clearance: 'internal', canDispatch: false, canConsult: [], authorizedDirs, skills: [], badge: 'R', color: '#112233',
      },
      sessionCwd: env.deskDir,
      toolPolicy: compileToolPolicySnapshot(),
    })
    expect(checkHardGuardSync(
      reservedCtx([{ path: '/usr', mode: 'read', classification: 'public' }]),
      'read',
      { file_path: '/usr/bin/env' },
    )).toBeDefined()
    // An alias boundary still judges the real home, so the guard drops a root pointing at it.
    const aliasCtx: Parameters<typeof checkHardGuardSync>[0] = {
      ...reservedCtx([{ path: realHome, mode: 'read', classification: 'internal' }]),
      dshHome: boundaries.dshHome,
      userHome: boundaries.userHome,
      dataDir: boundaries.dataDir,
      deskDir: join(realData, 'desk'),
      confidentialDir: join(realData, 'shared', 'confidential'),
      sessionCwd: join(realData, 'desk'),
    }
    mkdirSync(join(realData, 'desk'), { recursive: true })
    writeFileSync(join(realHome, 'secret.txt'), 'HOME_SECRET\n', 'utf8')
    expect(checkHardGuardSync(aliasCtx, 'read', { file_path: join(realHome, 'secret.txt') })).toBeDefined()
  })
})
