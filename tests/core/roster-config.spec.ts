/**
 * Round-4 R6 roster regressions — config seams (BUG-820 / BUG-821 / BUG-822).
 *
 * - BUG-820: scaffoldSeatFiles writes a $schema relative path that resolves to the real schema.
 * - BUG-821: an authorizedDir with omitted classification defaults to confidential (rejected for
 *   external/internal seats), same as an explicit confidential classification.
 * - BUG-822: validateSeatCapabilities rejects host-own tools in disableNativeTools (load seam
 *   must agree with the host API).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  effectiveToolSetForSeat,
  scaffoldSeatFiles,
  validateCabinetManifest,
  validateSeatCapabilities,
  validateSeatEntry,
  type SeatSpec,
} from 'cabinet-core'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function mkTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('Round-4 R6 roster: scaffold $schema path (BUG-820)', () => {
  it('值域: the scaffolded seat.yaml $schema resolves to the real schema file', () => {
    const root = mkTemp('r6-scaffold-schema-')
    mkdirSync(join(root, 'schema'), { recursive: true })
    writeFileSync(join(root, 'schema', 'seat.schema.json'), '{}', 'utf8')
    const packDir = join(root, 'packs', 'mypack')
    mkdirSync(packDir, { recursive: true })

    const res = scaffoldSeatFiles({ packDir, id: 'analyst', displayName: 'Analyst' })
    expect(res.kind).toBe('ok')
    const seatYaml = join(packDir, 'advisors', 'analyst', 'seat.yaml')
    const text = readFileSync(seatYaml, 'utf8')
    const ref = /^\$schema:\s*(.+)$/mu.exec(text)?.[1]?.trim() ?? ''
    expect(ref).not.toBe('')
    expect(resolve(dirname(seatYaml), ref)).toBe(join(root, 'schema', 'seat.schema.json'))
    expect(existsSync(resolve(dirname(seatYaml), ref))).toBe(true)
  })

  it('表示: deeper pack layouts resolve via the relative path too; absent schema omits the line', () => {
    const root = mkTemp('r6-scaffold-schema-deep-')
    const deep = join(root, 'nested', 'deep')
    mkdirSync(join(deep, 'schema'), { recursive: true })
    writeFileSync(join(deep, 'schema', 'seat.schema.json'), '{}', 'utf8')
    const packDir = join(deep, 'packs', 'mypack')
    mkdirSync(packDir, { recursive: true })
    const res = scaffoldSeatFiles({ packDir, id: 'analyst', displayName: 'Analyst' })
    expect(res.kind).toBe('ok')
    const seatYaml = join(packDir, 'advisors', 'analyst', 'seat.yaml')
    const ref = /^\$schema:\s*(.+)$/mu.exec(readFileSync(seatYaml, 'utf8'))?.[1]?.trim() ?? ''
    expect(resolve(dirname(seatYaml), ref)).toBe(join(deep, 'schema', 'seat.schema.json'))

    const noSchemaRoot = mkTemp('r6-scaffold-noschema-')
    const noSchemaPack = join(noSchemaRoot, 'packs', 'mypack')
    mkdirSync(noSchemaPack, { recursive: true })
    expect(scaffoldSeatFiles({ packDir: noSchemaPack, id: 'analyst', displayName: 'Analyst' }).kind).toBe('ok')
    const noSchemaText = readFileSync(join(noSchemaPack, 'advisors', 'analyst', 'seat.yaml'), 'utf8')
    expect(noSchemaText).not.toMatch(/^\$schema:/mu)
  })
})

describe('Round-4 R6 roster: authorizedDirs classification default (BUG-821)', () => {
  function seat(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      id: 'ext',
      displayName: 'Ext',
      roleSummary: 'r',
      preset: 'cabinet-external',
      clearance: 'internal',
      canDispatch: false,
      canConsult: [],
      authorizedDirs: [{ path: join(tmpdir(), 'r6-ext-docs'), mode: 'read' }],
      skills: [],
      badge: 'E',
      color: '#111111',
      ...overrides,
    }
  }

  it('值域: omitted classification defaults to confidential and is rejected for external/internal seats', () => {
    expect(validateSeatEntry(seat(), 'seat').kind).toBe('corrupt')
    expect(validateSeatEntry(seat({ clearance: 'internal' }), 'seat').kind).toBe('corrupt')
    // Same seat with an explicit non-confidential classification is admissible.
    expect(validateSeatEntry(seat({ authorizedDirs: [{ path: join(tmpdir(), 'r6-ext-docs'), mode: 'read', classification: 'internal' }] }), 'seat').kind).toBe('ok')
    expect(validateSeatEntry(seat({ authorizedDirs: [{ path: join(tmpdir(), 'r6-ext-docs'), mode: 'read', classification: 'public' }] }), 'seat').kind).toBe('ok')
    // A general seat with confidential clearance may still omit classification (default confidential).
    expect(validateSeatEntry(seat({ preset: 'cabinet-general', clearance: 'confidential' }), 'seat').kind).toBe('ok')
  })

  it('表示: omitted and explicit confidential classifications get the same verdict', () => {
    const omitted = validateSeatEntry(seat(), 'seat')
    const explicit = validateSeatEntry(seat({
      authorizedDirs: [{ path: join(tmpdir(), 'r6-ext-docs'), mode: 'read', classification: 'confidential' }],
    }), 'seat')
    expect(omitted.kind).toBe('corrupt')
    expect(explicit.kind).toBe('corrupt')
  })
})

describe('Round-4 R6 roster: disableNativeTools host-own rejection (BUG-822)', () => {
  const baseSeat: SeatSpec = {
    id: 'chief',
    displayName: 'C',
    roleSummary: 'r',
    preset: 'cabinet-general',
    clearance: 'internal',
    canDispatch: true,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'C',
    color: '#111111',
  }

  it('值域: validateSeatCapabilities rejects host-own tools in disableNativeTools', () => {
    for (const name of [
      'cabinet_ask',
      'cabinet_calc',
      'session_recall',
      'kb_search',
      'remember_preference',
      'revise_memory',
      'cabinet_open_matter',
      'read_document',
      'verify_deliverable',
    ]) {
      const res = validateSeatCapabilities({ tools: { disableNativeTools: [name] } }, 'cabinet-general', 'seat')
      expect(res.kind, name).toBe('corrupt')
    }
    // Restrictable inherited native tools still pass on their own tier.
    expect(validateSeatCapabilities({ tools: { disableNativeTools: ['schedule_create'] } }, 'cabinet-general', 'seat').kind).toBe('ok')
    expect(validateSeatCapabilities({ tools: { disableNativeTools: ['web_search'] } }, 'cabinet-external', 'seat').kind).toBe('ok')
    expect(validateSeatCapabilities({ tools: { disableNativeTools: ['read'] } }, 'cabinet-sealed', 'seat').kind).toBe('ok')
    // run_code stays reserved as before.
    expect(validateSeatCapabilities({ tools: { disableNativeTools: ['run_code'] } }, 'cabinet-general', 'seat').kind).toBe('corrupt')
  })

  it('表示: the load seam and the effective preview agree that cabinet_ask is not denyable', () => {
    const denied = validateSeatCapabilities({ tools: { disableNativeTools: ['cabinet_ask'] } }, 'cabinet-general', 'seat')
    expect(denied.kind).toBe('corrupt')
    // A seat whose capability object was never validated keeps cabinet_ask in the effective set
    // (the host mounts it via canDispatch); a validated deny can no longer erase it.
    const seat: SeatSpec = { ...baseSeat, capabilities: { tools: { disableNativeTools: ['schedule_create'] } } }
    expect(effectiveToolSetForSeat(seat).has('cabinet_ask')).toBe(true)
  })
})

describe('validateCabinetManifest enforces validateDeskDir when boundaries are provided (B2-P0-3)', () => {
  it('rejects forbidden deskDir roots while admitting clean desk paths', () => {
    const root = mkTemp('r6-manifest-desk-')
    const userHome = join(root, 'home')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const boundaries = { userHome, dshHome, dataDir }
    const mkManifest = (deskDir: string) => ({ schemaVersion: 1, revision: 1, deskDir, seats: [] })

    expect(validateCabinetManifest(mkManifest(join(dshHome, 'sessions')), boundaries).kind).toBe('corrupt')
    expect(validateCabinetManifest(mkManifest(join(userHome, '.ssh')), boundaries).kind).toBe('corrupt')
    expect(validateCabinetManifest(mkManifest(dataDir), boundaries).kind).toBe('corrupt')
    expect(validateCabinetManifest(mkManifest(join(dataDir, 'shared')), boundaries).kind).toBe('corrupt')
    expect(validateCabinetManifest(mkManifest(join(dataDir, 'desk')), boundaries).kind).toBe('ok')
    expect(validateCabinetManifest(mkManifest(join(root, 'clean-desk')), boundaries).kind).toBe('ok')
  })
})
