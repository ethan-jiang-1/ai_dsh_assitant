/**
 * Rung 2 — BUG-666: the validator, the inspector and the runtime must answer the SAME question about
 * a seat's declared data roots, and the tool catalog's write set must be derived, not hand-listed.
 *
 * Two half-fences this freezes:
 *   1. knowledge `scope: mount` roots were fenced by whichever caller happened to know a boundary:
 *      `pack.ts` passed `{ dataDir }` only and `brain/snapshot.ts` passed none, so a mount covering
 *      `<dshHome>` passed validation and prompt preview while `checkHardGuardSync` dropped it — the
 *      operator saw a collection that never existed at runtime.
 *   2. `apply_patch` mutates files but carried no `write` tag, so a `fsMode: read-only` seat could
 *      reach it the moment `tool-fs.applyPatch` is enabled (the catalog is the single source, and it
 *      was incomplete).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkHardGuardSync,
  compileToolPolicySnapshot,
  inspectCabinetWorkspace,
  resolveSeatKnowledgeCollections,
  TOOL_CATALOG,
  type CabinetPresetId,
  type KnowledgeCollectionSpec,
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

interface Env {
  readonly root: string
  readonly dshHome: string
  readonly userHome: string
  readonly dataDir: string
  readonly deskDir: string
  readonly confidentialDir: string
  readonly outside: string
}

function makeEnv(): Env {
  const root = mkTemp('cabinet-parity-')
  const dshHome = join(root, 'dsh')
  const userHome = join(root, 'home')
  const dataDir = join(dshHome, 'cabinet')
  const deskDir = join(dataDir, 'desk')
  const confidentialDir = join(dataDir, 'shared', 'confidential')
  const outside = join(root, 'outside-root')
  for (const dir of [dshHome, userHome, dataDir, deskDir, confidentialDir, outside]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(outside, 'handbook.md'), '# Handbook\n\ncurated body\n', 'utf8')
  return { root, dshHome, userHome, dataDir, deskDir, confidentialDir, outside }
}

function seatWithMount(id: string, preset: CabinetPresetId, mountPath: string): SeatSpec {
  const mount: KnowledgeCollectionSpec = {
    id: `${id}-mount`,
    title: 'Mounted',
    scope: 'mount',
    path: mountPath,
    classification: 'internal',
    trust: 'curated',
  }
  return {
    id,
    displayName: id,
    roleSummary: 'parity fixture',
    preset,
    clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'P',
    color: '#334155',
    knowledge: [mount],
  }
}

describe('validator / inspector / runtime agree on declared data roots (BUG-666)', () => {
  it('drops a mount the dataDir-only answer cannot see, and the guard follows the resolved list', () => {
    const env = makeEnv()
    mkdirSync(join(env.dshHome, 'attachments'), { recursive: true })
    writeFileSync(join(env.dshHome, 'attachments', 'pasted.md'), 'other session private note', 'utf8')
    // `<dshHome>/attachments` is inside dshHome but covers neither dataDir nor the user home, so the
    // `{ dataDir }` boundary alone admits it — the operator would see a collection that the host
    // (which knows dshHome) drops.
    const seat = seatWithMount('research', 'cabinet-external', join(env.dshHome, 'attachments'))
    const fullBoundaries = { dataDir: env.dataDir, dshHome: env.dshHome, userHome: env.userHome }

    const blind = resolveSeatKnowledgeCollections({ dataDir: env.dataDir, seat, boundaries: { dataDir: env.dataDir } })
    expect(blind.some(c => c.id === 'research-mount')).toBe(true)
    const resolved = resolveSeatKnowledgeCollections({ dataDir: env.dataDir, seat, boundaries: fullBoundaries })
    expect(resolved.some(c => c.id === 'research-mount')).toBe(false)

    // The guard reads the same list, so "validator accepted it" and "runtime honours it" diverge only
    // when the boundary sets diverge — which is the defect this test pins.
    const makeCtx = (collections: typeof blind): Parameters<typeof checkHardGuardSync>[0] => ({
      dshHome: env.dshHome,
      userHome: env.userHome,
      dataDir: env.dataDir,
      deskDir: env.deskDir,
      confidentialDir: env.confidentialDir,
      seat,
      sessionCwd: env.deskDir,
      knowledgeCollections: collections,
      toolPolicy: compileToolPolicySnapshot(),
    })

    // With the blind set the collection opens the file (that is what a mis-scoped caller would ship).
    expect(checkHardGuardSync(makeCtx(blind), 'read_document', {
      file_path: join(env.dshHome, 'attachments', 'pasted.md'),
    })).toBeUndefined()
    // With the host set neither the collection nor a direct read survives.
    expect(checkHardGuardSync(makeCtx(resolved), 'read_document', {
      file_path: join(env.dshHome, 'attachments', 'pasted.md'),
    })).toBeDefined()
    expect(checkHardGuardSync(makeCtx(resolved), 'read', { file_path: join(env.dshHome, 'agents', 'x', 'state.json') })).toBeDefined()

    // A legitimate mount stays usable end to end.
    const allowedSeat = seatWithMount('research', 'cabinet-external', env.outside)
    const allowed = resolveSeatKnowledgeCollections({ dataDir: env.dataDir, seat: allowedSeat, boundaries: fullBoundaries })
    expect(allowed.some(c => c.id === 'research-mount')).toBe(true)
    expect(checkHardGuardSync({
      ...makeCtx(allowed),
      seat: allowedSeat,
    }, 'read_document', {
      file_path: join(env.outside, 'handbook.md'),
    })).toBeUndefined()
  })

  it('reports the same answer through the workspace inspector it uses for diagnostics', () => {
    const env = makeEnv()
    const report = inspectCabinetWorkspace({
      dataDir: env.dataDir,
      boundaries: { dataDir: env.dataDir, dshHome: env.dshHome, userHome: env.userHome },
    })
    // The default blueprint has no mounts; the assertion here is that the inspector ran with host
    // boundaries and produced a report at all (a corrupt boundary path would surface as ok: false).
    expect(report.rootDir).toBe(env.dataDir)
    for (const seat of report.seats) {
      for (const collection of seat.knowledgeCollections) {
        const mountCoversBoundary = [env.dshHome, env.userHome, env.dataDir]
          .some(boundary => collection.rootPath === boundary)
        expect(mountCoversBoundary, `${seat.id}/${collection.id} must not cover a host root`).toBe(false)
      }
    }
  })
})

/**
 * Names that mutate state WITHOUT touching the filesystem. `WRITE_TOOLS` is the filesystem-write set
 * that the read-only capability fence consumes, so tagging these would wrongly hide them from a
 * read-only seat. Every entry is reasoned and cross-checked against the live catalog below.
 */
const NON_FILESYSTEM_MUTATORS: Readonly<Record<string, string>> = {
  todo_write: 'Mutates the session todo list only; no disk path parameter.',
  schedule_create: 'Mutates the schedule service through its own validated API; no path parameter.',
  schedule_edit: 'Mutates the schedule service through its own validated API; no path parameter.',
}

describe('the catalog write set is complete for mutation-capable natives (BUG-666)', () => {
  it('tags every filesystem-mutating native tool as a write', () => {
    const writeTools = new Set(TOOL_CATALOG.filter(entry => (entry.tags as readonly string[]).includes('write')).map(entry => entry.name))
    const MUTATOR_RE = /(apply_patch|write|edit|create|delete|move|rename|copy|save)/iu
    const candidates = TOOL_CATALOG
      .filter(entry => entry.layer === 'native-common' || entry.layer === 'native-tier')
      .filter(entry => MUTATOR_RE.test(entry.name))
    const missed = candidates
      .filter(entry => !writeTools.has(entry.name))
      .filter(entry => !Object.hasOwn(NON_FILESYSTEM_MUTATORS, entry.name))
      .map(entry => entry.name)
    expect(missed, 'a filesystem-mutating native tool must carry the `write` tag so the read-only capability fence sees it').toEqual([])
    // The baseline cannot rot into a blanket exemption for a tool that no longer exists.
    expect(candidates.filter(entry => Object.hasOwn(NON_FILESYSTEM_MUTATORS, entry.name)).map(entry => entry.name).sort())
      .toEqual(Object.keys(NON_FILESYSTEM_MUTATORS).sort())
    expect(writeTools.has('apply_patch')).toBe(true)
  })

  it('blocks apply_patch on a read-only seat', () => {
    const env = makeEnv()
    const seat: SeatSpec = {
      ...seatWithMount('auditor', 'cabinet-general', env.outside),
      knowledge: [],
      capabilities: { tools: { fsMode: 'read-only' } } as never,
    }
    const ctx = {
      dshHome: env.dshHome,
      userHome: env.userHome,
      dataDir: env.dataDir,
      deskDir: env.deskDir,
      confidentialDir: env.confidentialDir,
      seat,
      sessionCwd: env.deskDir,
      toolPolicy: compileToolPolicySnapshot(),
    } as Parameters<typeof checkHardGuardSync>[0]
    expect(checkHardGuardSync(ctx, 'apply_patch', {
      input: `*** Begin Patch\n*** Update File: ${join(env.deskDir, 'brief.md')}\n@@\n-a\n+b\n*** End Patch`,
    })).toContain('read-only')
  })
})
