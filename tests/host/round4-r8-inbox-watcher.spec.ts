/**
 * Round-4 R8 (BUG-839) — the inbox arrival cap must never evict a pending (`status: 'new'`)
 * arrival permanently. Dismissed/dispatched audit rows are evicted first; when every tracked
 * arrival is still pending, the watcher keeps them all.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { DeskInboxWatcher } from '../../packages/dsh-smart-assistant/src/host/inbox-watcher.ts'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'inbox-r8-'))
  temps.push(d)
  return d
}
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('Round-4 R8: inbox arrival cap', () => {
  it('BUG-839 inbox cap never evicts pending arrivals (evicts dismissed first)', () => {
    const root = makeTemp()
    const desk = join(root, 'desk')
    const inbox = join(desk, 'inbox')
    mkdirSync(inbox, { recursive: true })
    const watcher = new DeskInboxWatcher(desk, {})
    try {
      for (let i = 0; i < 25; i += 1) {
        writeFileSync(join(inbox, `f-${String(i).padStart(2, '0')}.csv`), `col,val\n${i},${i}\n`)
      }
      watcher.scanNow()
      const first = watcher.getNewArrivals().map(a => a.fileName)
      expect(first).toHaveLength(25)
      expect(first).toContain('f-00.csv')

      // A rescan must not re-hash a pending arrival out of existence.
      watcher.scanNow()
      expect(watcher.getNewArrivals()).toHaveLength(25)
      expect(watcher.getNewArrivals().some(a => a.fileName === 'f-00.csv')).toBe(true)

      // Dismiss one, then exceed the cap again: only the dismissed row may be evicted.
      const dismissed = watcher.getNewArrivals().find(a => a.fileName === 'f-01.csv')!
      expect(watcher.dismiss(dismissed.id)).toBe(true)
      writeFileSync(join(inbox, 'f-25.csv'), 'col,val\n25,25\n')
      watcher.scanNow()
      expect(watcher.getNewArrivals()).toHaveLength(25)
      expect(watcher.getNewArrivals().some(a => a.fileName === 'f-00.csv')).toBe(true)
      expect(watcher.getNewArrivals().some(a => a.fileName === 'f-25.csv')).toBe(true)
      expect(watcher.findArrival(dismissed.id)).toBeUndefined()
      expect(watcher.getAllArrivals()).toHaveLength(25)
    } finally {
      watcher.dispose()
    }
  })
})
