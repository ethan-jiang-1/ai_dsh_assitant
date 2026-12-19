/**
 * Round-1 S1 host regressions: API authorizedDirs canonical check (BUG-686) and desk-move
 * containment after host path canonicalization (BUG-713).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { parseAuthorizedDirs } from '../../packages/dsh-smart-assistant/src/host/routes/state-and-seat.ts'
import { migrateDeskContents } from '../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/round1-s1-host', import.meta.url))
const roots: string[] = []
function tempRoot(prefix: string): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const dir = mkdtempSync(join(TMP_BASE, prefix))
  roots.push(dir)
  return dir
}
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('Round-1 S1 host path seams', () => {
  it('BUG-686: parseAuthorizedDirs rejects symlinks that canonicalize into host boundaries and canonicalizes valid ones', () => {
    const root = tempRoot('686-')
    const userHome = join(root, 'home')
    const dshHome = join(userHome, '.dsh')
    const dataDir = join(dshHome, 'cabinet')
    const desk = join(dataDir, 'desk')
    mkdirSync(desk, { recursive: true })
    symlinkSync(userHome, join(desk, 'hlink'))
    symlinkSync(dshHome, join(desk, 'dlink'))
    const biz = join(root, 'biz')
    mkdirSync(biz)
    const bizLink = join(root, 'biz-link')
    symlinkSync(biz, bizLink)
    const boundaries = { userHome, dshHome, dataDir }

    expect(parseAuthorizedDirs([{ path: join(desk, 'hlink'), mode: 'read-write' }], boundaries)).toBeUndefined()
    expect(parseAuthorizedDirs([{ path: join(desk, 'dlink'), mode: 'read-write' }], boundaries)).toBeUndefined()
    const valid = parseAuthorizedDirs([{ path: bizLink, mode: 'read' }], boundaries)
    expect(valid).toBeDefined()
    expect(valid?.[0]?.path).toBe(biz)
  })

  it('BUG-713: migrating a desk to a nested target via an alias path does not create sub/sub/...', () => {
    const root = tempRoot('713-')
    const realDesk = join(root, 'real-desk')
    mkdirSync(join(realDesk, 'sub'), { recursive: true })
    writeFileSync(join(realDesk, 'a.txt'), 'a', 'utf8')
    writeFileSync(join(realDesk, 'sub', 'keep.txt'), 'keep', 'utf8')
    const alias = join(root, 'desk-alias')
    symlinkSync(realDesk, alias)

    const result = migrateDeskContents(alias, join(realDesk, 'sub'))
    expect(result.migratedFiles).toBe(1)
    expect(existsSync(join(realDesk, 'sub', 'a.txt'))).toBe(true)
    expect(existsSync(join(realDesk, 'sub', 'sub'))).toBe(false)
    expect(readdirSync(join(realDesk, 'sub')).sort()).toEqual(['a.txt', 'keep.txt'])
  })
})
