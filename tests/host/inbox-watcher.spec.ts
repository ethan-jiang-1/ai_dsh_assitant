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

  it('BUG-186: supersedes prior new arrival when the same inbox file is updated or appended', () => {
    const root = makeTemp()
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'inbox'), { recursive: true })
    const watcher = new DeskInboxWatcher(desk, {})
    const reportPath = join(desk, 'inbox', 'report.csv')
    writeFileSync(reportPath, 'a,1\n')
    watcher.scanNow()
    const first = watcher.getNewArrivals()
    expect(first).toHaveLength(1)
    expect(first[0]?.sizeBytes).toBe(4)

    // Update the same file with longer content -> only ONE 'new' arrival remains with updated size
    writeFileSync(reportPath, 'a,1\nb,2\n')
    watcher.scanNow()
    const second = watcher.getNewArrivals()
    expect(second).toHaveLength(1)
    expect(second[0]?.fileName).toBe('report.csv')
    expect(second[0]?.sizeBytes).toBe(8)

    // Dismissing then updating again surfaces one fresh 'new' entry while keeping dismissed audit
    expect(watcher.dismiss(second[0]!.id)).toBe(true)
    writeFileSync(reportPath, 'a,1\nb,2\nc,3\n')
    watcher.scanNow()
    expect(watcher.getNewArrivals()).toHaveLength(1)
    expect(watcher.getAllArrivals().filter(a => a.status === 'dismissed')).toHaveLength(1)
    watcher.dispose()
  })

  it('BUG-303 & BUG-257: prunes deleted or 0-byte placeholder inbox entries and notifies again when populated', () => {
    const root = makeTemp()
    const desk = join(root, 'desk')
    mkdirSync(join(desk, 'inbox'), { recursive: true })
    const watcher = new DeskInboxWatcher(desk, {})
    const p = join(desk, 'inbox', 'delayed.csv')
    // 0-byte partial creation should never surface as an arrival
    writeFileSync(p, '')
    watcher.scanNow()
    expect(watcher.getNewArrivals()).toHaveLength(0)

    // Populating content > 0 bytes triggers arrival
    writeFileSync(p, 'col,val\nx,10\n')
    watcher.scanNow()
    expect(watcher.getNewArrivals().map(a => a.fileName)).toEqual(['delayed.csv'])

    // Deleting the file from disk prunes its pending 'new' arrival cleanly
    rmSync(p)
    watcher.scanNow()
    expect(watcher.getNewArrivals()).toHaveLength(0)
    watcher.dispose()
  })
})
