/**
 * BUG-157: two inbox files whose names share a long prefix must both survive (hashed ids), and a
 * symlink dropped into the inbox is never followed.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { DeskInboxWatcher } from '../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'inbox-'))
  temps.push(d)
  return d
}
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('BUG-157 inbox arrival identity', () => {
  it('keeps two same-prefix files as two arrivals', () => {
    const root = makeTemp()
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'inbox'), { recursive: true })
    const prefix = 'quarterly-financial-report-'
    // The constructor baselines what is already there; the files must arrive afterwards.
    const watcher = new DeskInboxWatcher(desk, {})
    writeFileSync(join(desk, 'inbox', `${prefix}alpha.csv`), 'a,1\n')
    writeFileSync(join(desk, 'inbox', `${prefix}beta.csv`), 'b,2\n')
    watcher.scanNow()
    const arrivals = watcher.getAllArrivals()
    expect(arrivals.map(item => item.fileName).sort()).toEqual([`${prefix}alpha.csv`, `${prefix}beta.csv`])
    expect(new Set(arrivals.map(item => item.id)).size).toBe(2)
    watcher.dispose()
  })

  it('ignores a symlink that points outside the inbox', () => {
    const root = makeTemp()
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'inbox'), { recursive: true })
    const secret = join(root, 'secret.csv')
    writeFileSync(secret, 'leak,1\n')
    const watcher = new DeskInboxWatcher(desk, {})
    try { symlinkSync(secret, join(desk, 'inbox', 'linked.csv')) } catch { return /* symlinks not permitted here */ }
    watcher.scanNow()
    expect(watcher.getAllArrivals().some(item => item.fileName === 'linked.csv')).toBe(false)
    watcher.dispose()
  })
})
