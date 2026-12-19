/**
 * BUG-685 regression: a distributable blueprint pack cannot declare host authorizedDirs or
 * `scope: mount` knowledge collections.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse, stringify } from 'yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { compilePackDirectory } from 'cabinet-core'

const PACK_DIR = resolve(import.meta.dirname, '..', '..', 'packages', 'dsh-smart-assistant', 'packs', 'executive-cabinet')
const base = join(process.cwd(), 'runtime', 'tmp', 'vitest', 'round1-s7')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe('Round-1 S7 blueprint pack boundary', () => {
  it('BUG-685: compilePackDirectory rejects pack seat authorizedDirs and scope mount knowledge', () => {
    mkdirSync(base, { recursive: true })
    const root = mkdtempSync(join(base, 'pack-'))
    dirs.push(root)
    const pack = join(root, 'pack')
    cpSync(PACK_DIR, pack, { recursive: true })
    const seatPath = join(pack, 'advisors', 'chief', 'seat.yaml')
    const seat = parse(readFileSync(seatPath, 'utf8')) as Record<string, unknown>

    seat.authorizedDirs = [{ path: '/etc/ssl', mode: 'read' }]
    writeFileSync(seatPath, stringify(seat), 'utf8')
    const denied = compilePackDirectory(pack)
    expect(denied.kind).toBe('corrupt')
    if (denied.kind === 'corrupt') expect(denied.reason).toContain('authorizedDirs')

    seat.authorizedDirs = []
    seat.knowledge = [{ id: 'mnt', title: 'Mnt', scope: 'mount', path: pack, classification: 'internal', trust: 'curated' }]
    writeFileSync(seatPath, stringify(seat), 'utf8')
    const mountDenied = compilePackDirectory(pack)
    expect(mountDenied.kind).toBe('corrupt')
    if (mountDenied.kind === 'corrupt') expect(mountDenied.reason).toContain('mount')
  })
})
