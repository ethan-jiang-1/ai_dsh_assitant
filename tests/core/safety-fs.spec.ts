/**
 * Salvaged safety substrate tests over `cabinet-core`: five-state results, branded relative paths,
 * JSON/YAML strict parsing, atomic writes, and symlink-resistant `SafeBoundaryFs`.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SafeBoundaryFs,
  asRelativePath,
  describeFailure,
  ensureWorkspaceDirectory,
  isRecord,
  loadCabinetManifest,
  openRealDirectoryBoundary,
  readJsonArrayWithHash,
  readValueOrAbsent,
  readValueOrUndefined,
  statBoundaryPath,
  writeJsonCas,
  type ReadResult,
} from 'cabinet-core'

const ABSENT = { kind: 'absent' } as const
type RelativePath = Extract<ReturnType<typeof asRelativePath>, { kind: 'ok' }>['value']

const dirs: string[] = []
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function relative(text: string): RelativePath {
  const result = asRelativePath(text)
  if (result.kind !== 'ok') throw new Error(`fixture path rejected: ${result.reason}`)
  return result.value
}

function openRoot(dir: string): SafeBoundaryFs {
  const opened = SafeBoundaryFs.open({ root: dir, label: 'the cabinet root' })
  if (opened.kind !== 'ok') throw new Error(`fixture root refused: ${opened.kind}`)
  return opened.value
}

function expectKind<T, K extends ReadResult<T>['kind']>(result: ReadResult<T>, kind: K): Extract<ReadResult<T>, { kind: K }> {
  expect(result.kind).toBe(kind)
  return result as Extract<ReadResult<T>, { kind: K }>
}

describe('cabinet-core relative paths', () => {
  it('accepts valid relative paths and refuses traversal or non-POSIX separators', () => {
    expect(relative('shared/MEMORY.md')).toBe('shared/MEMORY.md')
    for (const bad of ['', '/abs', '../x', 'a/../b', 'a//b', './a', 'a\\b']) {
      expect(asRelativePath(bad).kind, bad).toBe('corrupt')
    }
  })
})

describe('cabinet-core strict parsing via public seams', () => {
  const record = (value: unknown): value is Record<string, unknown> => isRecord(value)

  it('separates syntax errors from empty/shape failures in SafeBoundaryFs.readJson', async () => {
    const root = temp('safety-json-')
    const fs = openRoot(root)
    await fs.writeText(relative('bad.json'), '{broken')
    expect(expectKind(fs.readJson(relative('bad.json'), record), 'corrupt').reason).toContain('invalid JSON')
    await fs.writeText(relative('null.json'), 'null')
    expect(expectKind(fs.readJson(relative('null.json'), record), 'corrupt').reason).toContain('empty')
    await fs.writeText(relative('num.json'), '42')
    expect(expectKind(fs.readJson(relative('num.json'), record), 'corrupt').reason).toContain('number')
    await fs.writeText(relative('arr.json'), '[]')
    expect(expectKind(fs.readJson(relative('arr.json'), record), 'corrupt').reason).toContain('shape')
    await fs.writeText(relative('ok.json'), '{"a":1}')
    expect(fs.readJson(relative('ok.json'), record)).toEqual({ kind: 'ok', value: { a: 1 } })
  })

  it('refuses empty or malformed YAML in loadCabinetManifest', () => {
    const root = temp('safety-yaml-')
    writeFileSync(join(root, 'cabinet.yaml'), '', 'utf8')
    expect(expectKind(loadCabinetManifest(root), 'corrupt').kind).toBe('corrupt')
    writeFileSync(join(root, 'cabinet.yaml'), 'a: [\n', 'utf8')
    expect(expectKind(loadCabinetManifest(root), 'corrupt').kind).toBe('corrupt')
  })
})

describe('cabinet-core SafeBoundaryFs', () => {
  it('round-trips atomic writes with no leftover temp files', async () => {
    const root = temp('safety-ok-')
    const fs = openRoot(root)
    expect(await fs.writeText(relative('shared/note.md'), 'hello')).toEqual({ kind: 'ok', value: undefined })
    expect(fs.readText(relative('shared/note.md'))).toEqual({ kind: 'ok', value: 'hello' })
    expect(readdirSync(join(root, 'shared')).sort()).toEqual(['note.md'])
    expect(await fs.writeText(relative('shared/note.md'), 'updated')).toEqual({ kind: 'ok', value: undefined })
    expect(fs.readText(relative('shared/note.md'))).toEqual({ kind: 'ok', value: 'updated' })
  })

  it('refuses symlink targets and symlinked parent escapes before mkdir', async () => {
    const root = temp('safety-sym-')
    const outside = temp('safety-out-')
    mkdirSync(join(outside, 'secret'))
    writeFileSync(join(outside, 'secret', 'canary.md'), 'do not touch', 'utf8')
    symlinkSync(join(outside, 'secret', 'canary.md'), join(root, 'linked.md'))
    symlinkSync(outside, join(root, 'escape'))
    const fs = openRoot(root)
    expect(expectKind(fs.readText(relative('linked.md')), 'escaped').attempted).toBe('linked.md')
    expect(expectKind(await fs.writeText(relative('linked.md'), 'x'), 'escaped').kind).toBe('escaped')
    expect(expectKind(fs.readText(relative('escape/secret/canary.md')), 'escaped').kind).toBe('escaped')
    expect(expectKind(await fs.writeText(relative('escape/new-dir/evil.md'), 'x'), 'escaped').kind).toBe('escaped')
    expect(readdirSync(outside).includes('new-dir')).toBe(false)
  })

  it('distinguishes absent, corrupt, escaped, unreadable, and ok results', async () => {
    const root = temp('safety-states-')
    const fs = openRoot(root)
    const guard = (value: unknown): value is Record<string, unknown> => isRecord(value)
    expect(fs.readText(relative('missing.md'))).toEqual(ABSENT)
    await fs.writeText(relative('data.json'), '{oops')
    expect(expectKind(fs.readJson(relative('data.json'), guard), 'corrupt').reason).toContain('invalid JSON')
    await fs.writeText(relative('dir/b.md'), 'b')
    await fs.writeText(relative('dir/a.md'), 'a')
    expect(fs.list(relative('dir'))).toEqual({ kind: 'ok', value: ['a.md', 'b.md'] })
    expect(fs.remove(relative('dir/a.md'))).toEqual({ kind: 'ok', value: undefined })
    expect(fs.remove(relative('dir/a.md'))).toEqual(ABSENT)
    expect(describeFailure({ kind: 'ok', value: 1 })).toBeUndefined()
    expect(describeFailure(ABSENT)).toContain('does not exist')
    expect(readValueOrAbsent({ kind: 'ok', value: 'value' }, 'fallback')).toBe('value')
    expect(readValueOrAbsent(ABSENT, 'fallback')).toBe('fallback')
    expect(readValueOrUndefined({ kind: 'ok', value: 'value' })).toBe('value')
    expect(readValueOrUndefined(ABSENT)).toBeUndefined()
    for (const failure of [
      { kind: 'corrupt' as const, reason: 'bad' },
      { kind: 'unreadable' as const, reason: 'denied' },
      { kind: 'escaped' as const, boundary: 'root', attempted: '../outside' },
    ]) {
      expect(() => readValueOrAbsent(failure, 'fallback')).toThrow(/refusing to collapse/)
      expect(() => readValueOrUndefined(failure)).toThrow(/refusing to collapse/)
    }
  })

  it('returns typed unreadable ReadResult on ENOTDIR instead of throwing uncaught exceptions', () => {
    const root = temp('enotdir-')
    const fs = openRoot(root)
    // Create a regular file where a directory segment is expected -> triggers ENOTDIR on lstatSync.
    writeFileSync(join(root, 'blocker'), 'not a dir', 'utf8')
    expect(fs.readText(relative('blocker/child.md')).kind).toBe('unreadable')
    expect(fs.list(relative('blocker/child')).kind).toBe('unreadable')
    expect(fs.remove(relative('blocker/child.md')).kind).toBe('unreadable')
  })

  it('stats regular files through the boundary without following symlinks', () => {
    const root = temp('safety-stat-')
    const outside = temp('safety-stat-out-')
    writeFileSync(join(root, 'note.md'), 'hello', 'utf8')
    symlinkSync(join(outside, 'secret.md'), join(root, 'linked.md'))
    mkdirSync(join(root, 'dir'))
    const fs = openRoot(root)
    const stat = expectKind(fs.statRegularFile(relative('note.md')), 'ok')
    expect(stat.value.size).toBe(5)
    expect(stat.value.mtimeMs).toBeGreaterThan(0)
    expect(fs.statRegularFile(relative('missing.md'))).toEqual(ABSENT)
    expect(expectKind(fs.statRegularFile(relative('linked.md')), 'escaped').kind).toBe('escaped')
    expect(expectKind(fs.statRegularFile(relative('dir')), 'unreadable').kind).toBe('unreadable')
  })

  it('lists typed directory entries, walks regular files, and refuses a symlinked boundary root', () => {
    const root = temp('safety-entries-')
    const outside = temp('safety-entries-out-')
    writeFileSync(join(outside, 'secret.md'), 'outside', 'utf8')
    mkdirSync(join(root, 'sub'))
    writeFileSync(join(root, 'a.md'), 'a', 'utf8')
    writeFileSync(join(root, '.hidden.md'), 'hidden', 'utf8')
    writeFileSync(join(root, 'sub', 'b.md'), 'b', 'utf8')
    symlinkSync(join(outside, 'secret.md'), join(root, 'linked.md'))
    symlinkSync(outside, join(root, 'linked-dir'))
    const fs = openRoot(root)
    const byName = new Map(expectKind(fs.listEntries(), 'ok').value.map(entry => [entry.name, entry.kind]))
    expect(byName.get('a.md')).toBe('file')
    expect(byName.get('sub')).toBe('directory')
    expect(byName.get('linked.md')).toBe('symlink')
    expect(byName.get('linked-dir')).toBe('symlink')
    expect(expectKind(fs.listEntries(relative('sub')), 'ok').value.map(entry => entry.name)).toEqual(['b.md'])
    expect(fs.listEntries(relative('missing'))).toEqual(ABSENT)
    expect(expectKind(fs.listEntries(relative('a.md')), 'unreadable').kind).toBe('unreadable')

    const visited: string[] = []
    fs.walkFiles({
      skipHidden: true,
      sortEntries: true,
      onFile: (path, _name, stat) => {
        visited.push(path)
        expect(stat.size).toBeGreaterThan(0)
      },
    })
    expect(visited).toEqual(['a.md', 'sub/b.md'])

    expect(openRealDirectoryBoundary(join(root, 'linked-dir'), 'linked root').kind).toBe('escaped')
    expect(openRealDirectoryBoundary(join(root, 'missing'), 'missing root')).toEqual(ABSENT)
    expect(expectKind(openRealDirectoryBoundary(join(root, 'a.md'), 'file root'), 'unreadable').kind).toBe('unreadable')
  })

  it('stats single entries, reads bytes, and probes absolute paths without following symlinks', async () => {
    const root = temp('safety-entry-')
    const outside = temp('safety-entry-out-')
    writeFileSync(join(root, 'note.txt'), 'hello', 'utf8')
    symlinkSync(join(outside, 'secret.txt'), join(root, 'linked.txt'))
    const fs = openRoot(root)
    const entry = expectKind(fs.statEntry(relative('note.txt')), 'ok')
    expect(entry.value.kind).toBe('file')
    expect(entry.value.size).toBe(5)
    expect(expectKind(fs.statEntry(relative('linked.txt')), 'ok').value.kind).toBe('symlink')
    expect(fs.statEntry(relative('missing.txt'))).toEqual(ABSENT)
    expect(expectKind(fs.statEntry(relative('note.txt/child')), 'unreadable').kind).toBe('unreadable')
    expect(expectKind(fs.readBytes(relative('note.txt')), 'ok').value.toString('utf8')).toBe('hello')
    expect(expectKind(fs.readBytes(relative('note.txt'), { maxBytes: 4 }), 'unreadable').kind).toBe('unreadable')
    expect(expectKind(await fs.readTextAsync(relative('note.txt')), 'ok').value).toBe('hello')
    expect(expectKind(statBoundaryPath(join(root, 'note.txt'), 'probe'), 'ok').value.kind).toBe('file')
    expect(expectKind(statBoundaryPath(join(root, 'linked.txt'), 'probe'), 'ok').value.kind).toBe('symlink')
    expect(statBoundaryPath(join(root, 'missing.txt'), 'probe')).toEqual(ABSENT)
  })

  it('resolves contained paths without following symlinks and writes raw bytes with a mode', () => {
    const root = temp('safety-resolve-')
    const outside = temp('safety-resolve-out-')
    mkdirSync(join(root, 'dir'))
    writeFileSync(join(outside, 'secret.md'), 'secret', 'utf8')
    symlinkSync(outside, join(root, 'link'))
    const fs = openRoot(root)
    expect(expectKind(fs.resolveContainedPath(relative('dir/new/deep.md')), 'ok').value)
      .toBe(join(root, 'dir', 'new', 'deep.md'))
    expect(expectKind(fs.resolveContainedPath(relative('link/secret.md')), 'escaped').kind).toBe('escaped')
    expect(fs.writeBytesSync(relative('dir/data.bin'), new Uint8Array([0, 1, 2, 255]), { mode: 0o640 }))
      .toEqual({ kind: 'ok', value: undefined })
    expect(Array.from(readFileSync(join(root, 'dir', 'data.bin')))).toEqual([0, 1, 2, 255])
    expect(statSync(join(root, 'dir', 'data.bin')).mode & 0o777).toBe(0o640)
    expect(expectKind(fs.writeBytesSync(relative('link/escape.bin'), new Uint8Array([1])), 'escaped').kind).toBe('escaped')
  })

  it('creates exclusive files, watches directories, and stats absolute paths without following symlinks', () => {
    const root = temp('safety-watch-')
    const outside = temp('safety-watch-out-')
    writeFileSync(join(outside, 'secret.txt'), 'x', 'utf8')
    symlinkSync(outside, join(root, 'link'))
    mkdirSync(join(root, 'watchdir'))
    const fs = openRoot(root)
    expect(fs.createExclusive(relative('owner-only.txt'))).toEqual({ kind: 'ok', value: true })
    expect(fs.createExclusive(relative('owner-only.txt'))).toEqual({ kind: 'ok', value: false })
    expect(statSync(join(root, 'owner-only.txt')).mode & 0o777).toBe(0o600)
    const watcher = expectKind(fs.watchDirectory(relative('watchdir'), () => {}), 'ok')
    watcher.value.close()
    expect(expectKind(fs.watchDirectory(relative('link'), () => {}), 'escaped').kind).toBe('escaped')
    expect(fs.watchDirectory(relative('missing'), () => {})).toEqual(ABSENT)
    expect(expectKind(statBoundaryPath(join(root, 'link'), 'probe'), 'ok').value.kind).toBe('symlink')
    expect(expectKind(statBoundaryPath(join(root, 'owner-only.txt'), 'probe'), 'ok').value.kind).toBe('file')
    expect(statBoundaryPath(join(root, 'nope'), 'probe')).toEqual(ABSENT)
    const privateDir = ensureWorkspaceDirectory(join(root, 'private'), 0o700)
    expect(expectKind(privateDir, 'ok').value).toBe(join(root, 'private'))
    expect(statSync(join(root, 'private')).mode & 0o777).toBe(0o700)
  })

  it('readJsonArrayWithHash and writeJsonCas handle absent create, sha advance, conflict, symlink escape, non-JSON values, and corrupt non-overwrite', () => {
    const root = temp('safety-cas-')
    const outside = temp('safety-cas-out-')
    const rel = 'shared/ledger.json'
    const abs = join(root, rel)

    const initial = expectKind(readJsonArrayWithHash(root, rel, 'ledger.json'), 'ok')
    expect(initial.value).toEqual({ items: [], sha256: null })

    // Invalid relative path fails before creating any directory.
    const missingRoot = join(root, 'missing-for-bad-rel')
    expect(writeJsonCas(missingRoot, '../escape.json', [], { expectedSha256: null, label: 'ledger.json' }).kind).toBe('corrupt')
    expect(readdirSync(root)).not.toContain('missing-for-bad-rel')

    // Non-JSON-serializable values return typed unreadable (never write "undefined\n" or throw).
    expect(writeJsonCas(root, rel, undefined, { expectedSha256: null, label: 'ledger.json' }).kind).toBe('unreadable')
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(writeJsonCas(root, rel, cyclic, { expectedSha256: null, label: 'ledger.json' }).kind).toBe('unreadable')
    expect(readJsonArrayWithHash(root, rel, 'ledger.json').kind).toBe('ok')

    // Non-null expected hash against missing dir fails with conflict and creates nothing.
    expect(writeJsonCas(join(root, 'missing-dir'), rel, [{ id: 1 }], { expectedSha256: 'a'.repeat(64), label: 'ledger.json' }))
      .toEqual({ kind: 'conflict', actualSha256: null })

    const created = writeJsonCas(root, rel, [{ id: 1 }], { expectedSha256: null, label: 'ledger.json', mode: 0o600 })
    expect(created.kind).toBe('ok')
    if (created.kind !== 'ok') throw new Error('unreachable')
    expect(statSync(abs).mode & 0o777).toBe(0o600)

    // expectedSha256: null against an existing valid file returns conflict.
    expect(writeJsonCas(root, rel, [{ id: 2 }], { expectedSha256: null, label: 'ledger.json' }))
      .toEqual({ kind: 'conflict', actualSha256: created.sha256 })

    // Non-null expected hash against an absent file in an existing dir returns conflict.
    expect(writeJsonCas(root, 'shared/absent.json', [{ id: 1 }], { expectedSha256: 'b'.repeat(64), label: 'absent.json' }))
      .toEqual({ kind: 'conflict', actualSha256: null })

    const read1 = expectKind(readJsonArrayWithHash(root, rel, 'ledger.json'), 'ok')
    expect(read1.value.sha256).toBe(created.sha256)
    expect(read1.value.items).toEqual([{ id: 1 }])

    const updated = writeJsonCas(root, rel, [{ id: 1 }, { id: 2 }], { expectedSha256: created.sha256, label: 'ledger.json' })
    expect(updated.kind).toBe('ok')
    if (updated.kind !== 'ok') throw new Error('unreachable')
    expect(updated.sha256).not.toBe(created.sha256)

    // Stale expected hash yields conflict and preserves disk bytes.
    const conflict = writeJsonCas(root, rel, [{ id: 999 }], { expectedSha256: created.sha256, label: 'ledger.json' })
    expect(conflict).toEqual({ kind: 'conflict', actualSha256: updated.sha256 })
    expect(expectKind(readJsonArrayWithHash(root, rel, 'ledger.json'), 'ok').value.items).toEqual([{ id: 1 }, { id: 2 }])

    // Corrupt JSON on disk refuses read AND refuses CAS overwrite even with its exact byte hash (or null).
    const corruptRaw = '{ broken json'
    writeFileSync(abs, corruptRaw, 'utf8')
    const corruptHash = createHash('sha256').update(corruptRaw).digest('hex')
    expect(readJsonArrayWithHash(root, rel, 'ledger.json').kind).toBe('corrupt')
    expect(writeJsonCas(root, rel, [], { expectedSha256: corruptHash, label: 'ledger.json' }).kind).toBe('corrupt')
    expect(writeJsonCas(root, rel, [], { expectedSha256: updated.sha256, label: 'ledger.json' }).kind).toBe('corrupt')
    expect(writeJsonCas(root, rel, [], { expectedSha256: null, label: 'ledger.json' }).kind).toBe('corrupt')
    expect(readFileSync(abs, 'utf8')).toBe(corruptRaw)

    // Symlinked leaf, symlinked parent dir, and symlinked dataDir root all fail as escaped.
    const outsideFile = join(outside, 'secret.json')
    writeFileSync(outsideFile, '[]\n', 'utf8')
    const linkRel = 'shared/linked.json'
    symlinkSync(outsideFile, join(root, linkRel))
    expect(readJsonArrayWithHash(root, linkRel, 'linked.json').kind).toBe('escaped')
    expect(writeJsonCas(root, linkRel, [{ evil: true }], { expectedSha256: null, label: 'linked.json' }).kind).toBe('escaped')
    expect(readFileSync(outsideFile, 'utf8')).toBe('[]\n')

    symlinkSync(outside, join(root, 'linked-parent'))
    expect(readJsonArrayWithHash(root, 'linked-parent/secret.json', 'linked-parent').kind).toBe('escaped')
    expect(writeJsonCas(root, 'linked-parent/secret.json', [{ evil: true }], { expectedSha256: null, label: 'linked-parent' }).kind).toBe('escaped')

    const linkedRoot = join(temp('safety-cas-rootlink-'), 'cabinet-link')
    symlinkSync(outside, linkedRoot)
    expect(readJsonArrayWithHash(linkedRoot, 'secret.json', 'linked-root').kind).toBe('escaped')
    expect(writeJsonCas(linkedRoot, 'secret.json', [{ evil: true }], { expectedSha256: null, label: 'linked-root' }).kind).toBe('escaped')
    expect(readFileSync(outsideFile, 'utf8')).toBe('[]\n')
  })
})
