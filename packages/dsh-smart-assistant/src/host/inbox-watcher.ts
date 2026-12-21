/**
 * Live `<deskDir>/inbox/` watcher (`DeskInboxWatcher`):
 * - Uses Node built-in `node:fs` `watch()` (zero extra dependencies, Gate 8) with 500ms path-level
 *   debounce and file fingerprint deduplication so macOS FSEvents bursts never create duplicates.
 * - Rebinds cleanly on 6-step `relocateDeskDir` and closes every handle & timer on `dispose()`.
 *
 * @module dsh-smart-assistant/host/inbox-watcher
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, watch, type FSWatcher } from 'node:fs'
import { extname, join, resolve } from 'node:path'

export type InboxArrivalStatus = 'new' | 'dispatched' | 'dismissed'

export interface InboxArrival {
  readonly id: string
  readonly fileName: string
  readonly relativePath: string
  readonly sizeBytes: number
  readonly detectedAt: string
  readonly status: InboxArrivalStatus
}

const WATCHED_EXTENSIONS = new Set([
  '.csv', '.tsv', '.xlsx', '.xls', '.pdf', '.docx', '.pptx', '.md', '.txt', '.json',
])
const DEFAULT_DEBOUNCE_MS = 500
const MAX_ARRIVALS = 24

export function isUnsupportedInboxName(name: string): boolean {
  if (name === '' || name.startsWith('.') || name.startsWith('~$')) return false
  if (/\.(?:tmp|part|crdownload|swp)$/iu.test(name)) return false
  return !WATCHED_EXTENSIONS.has(extname(name).toLowerCase())
}

export function isIgnoredInboxName(name: string): boolean {
  if (name === '' || name.startsWith('.') || name.startsWith('~$')) return true
  if (/\.(?:tmp|part|crdownload|swp)$/iu.test(name)) return true
  return !WATCHED_EXTENSIONS.has(extname(name).toLowerCase())
}

/** Validate a non-symlink, non-empty, supported file in `<deskDir>/inbox/` (shared across watcher & deskInboxFiles). */
export function inspectValidInboxFile(
  inboxDir: string,
  fileName: string,
): { readonly ok: true; readonly sizeBytes: number } | { readonly ok: false } {
  if (isIgnoredInboxName(fileName)) return { ok: false }
  const full = join(inboxDir, fileName)
  if (!existsSync(full)) return { ok: false }
  let st
  try {
    st = lstatSync(full)
  } catch {
    return { ok: false }
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size <= 0) return { ok: false }
  return { ok: true, sizeBytes: st.size }
}

export class DeskInboxWatcher {
  private deskDir: string
  private readonly debounceMs: number
  private readonly onWarn: ((msg: string) => void) | undefined
  private watcher: FSWatcher | undefined
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly seenFingerprints = new Set<string>()
  private readonly arrivals = new Map<string, InboxArrival>()
  private disposed = false

  constructor(
    deskDir: string,
    options: { readonly debounceMs?: number; readonly onWarn?: (msg: string) => void } = {},
  ) {
    this.deskDir = resolve(deskDir)
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.onWarn = options.onWarn
    this.bindWatcher(true)
  }

  get watchedDir(): string {
    return join(this.deskDir, 'inbox')
  }

  get isWatching(): boolean {
    return this.watcher !== undefined && !this.disposed
  }

  /** Return active (`status === 'new'`) inbox arrivals ordered newest-first. */
  /**
   * List unsupported files currently sitting in `<deskDir>/inbox/`.
   * @returns Up to 20 names that were skipped by the watcher.
   */
  getIgnoredInboxFiles(): readonly string[] {
    try {
      return readdirSync(join(this.deskDir, 'inbox'), { withFileTypes: true })
        .filter(e => e.isFile() && isUnsupportedInboxName(e.name))
        .map(e => e.name)
        .slice(0, 20)
    } catch { return [] }
  }

  getNewArrivals(): readonly InboxArrival[] {
    return [...this.arrivals.values()]
      .filter(a => a.status === 'new')
      .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt))
  }

  /** Return all tracked arrivals (for diagnostics/tests). */
  getAllArrivals(): readonly InboxArrival[] {
    return [...this.arrivals.values()]
  }

  /** Look up one arrival by id or relativePath. */
  findArrival(idOrPath: string): InboxArrival | undefined {
    const direct = this.arrivals.get(idOrPath)
    if (direct !== undefined) return direct
    for (const item of this.arrivals.values()) {
      if (item.relativePath === idOrPath || item.fileName === idOrPath) return item
    }
    return undefined
  }

  dismiss(idOrPath: string): boolean {
    const item = this.findArrival(idOrPath)
    if (item === undefined) return false
    this.arrivals.set(item.id, { ...item, status: 'dismissed' })
    return true
  }

  markDispatched(idOrPath: string): boolean {
    const item = this.findArrival(idOrPath)
    if (item === undefined) return false
    this.arrivals.set(item.id, { ...item, status: 'dispatched' })
    return true
  }

  /** Synchronously inspect `<deskDir>/inbox/` for any newly dropped readable files. */
  scanNow(markAsInitialBaseline = false): void {
    if (this.disposed) return
    const inboxDir = this.watchedDir
    if (!existsSync(inboxDir)) return
    try {
      const liveNames = new Set<string>()
      for (const entry of readdirSync(inboxDir, { withFileTypes: true })) {
        if (!entry.isFile() || isIgnoredInboxName(entry.name)) continue
        const check = inspectValidInboxFile(inboxDir, entry.name)
        if (!check.ok) continue
        liveNames.add(entry.name)
        this.recordFileIfNew(entry.name, markAsInitialBaseline)
      }
      // BUG-303: purge stale 'new' arrivals whose backing file disappeared or shrank to 0 bytes.
      for (const [id, entry] of this.arrivals) {
        if (entry.status === 'new' && !liveNames.has(entry.fileName)) {
          this.arrivals.delete(id)
        }
      }
    } catch (err) {
      this.onWarn?.(`inbox-watcher: scan failed in ${inboxDir}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** Rebind cleanly when the user relocates `deskDir` via 6-step migration. */
  rebind(nextDeskDir: string): void {
    if (this.disposed) return
    const canonical = resolve(nextDeskDir)
    if (canonical === this.deskDir && this.watcher !== undefined) return
    this.closeWatcher()
    this.arrivals.clear()
    this.seenFingerprints.clear()
    this.deskDir = canonical
    this.bindWatcher(true)
  }

  /** Close watcher handle and clear all pending debounce timers cleanly. */
  dispose(): void {
    this.disposed = true
    this.closeWatcher()
  }

  private closeWatcher(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    if (this.watcher !== undefined) {
      try {
        this.watcher.close()
      } catch (err) {
        this.onWarn?.(`failed to close inbox watcher: ${err instanceof Error ? err.message : String(err)}`)
      }
      this.watcher = undefined
    }
  }

  private bindWatcher(seedBaseline: boolean): void {
    if (this.disposed) return
    const inboxDir = this.watchedDir
    try {
      mkdirSync(inboxDir, { recursive: true })
    } catch (err) {
      this.onWarn?.(`inbox-watcher: could not create ${inboxDir}: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    if (seedBaseline) {
      // Seed pre-existing files so cold startup doesn't re-alert files already processed earlier
      this.scanNow(true)
    }
    try {
      const w = watch(inboxDir, (_eventType, rawName) => {
        if (this.disposed || typeof rawName !== 'string' || isIgnoredInboxName(rawName)) return
        const prev = this.timers.get(rawName)
        if (prev !== undefined) clearTimeout(prev)
        const timer = setTimeout(() => {
          this.timers.delete(rawName)
          this.recordFileIfNew(rawName, false)
        }, this.debounceMs)
        if (typeof timer.unref === 'function') timer.unref()
        this.timers.set(rawName, timer)
      })
      w.on('error', (err) => {
        this.onWarn?.(`inbox-watcher: watch error on ${inboxDir}: ${err.message}`)
        if (this.watcher === w) {
          try { w.close() } catch {}
          this.watcher = undefined
        }
      })
      this.watcher = w
    } catch (err) {
      this.onWarn?.(`inbox-watcher: watch unavailable for ${inboxDir}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  private recordFileIfNew(fileName: string, baselineOnly: boolean): void {
    if (this.disposed) return
    const valid = inspectValidInboxFile(this.watchedDir, fileName)
    if (!valid.ok) {
      for (const [id, entry] of this.arrivals) {
        if (entry.fileName === fileName && entry.status === 'new') this.arrivals.delete(id)
      }
      return
    }
    const full = join(this.watchedDir, fileName)
    let st
    try {
      st = lstatSync(full)
    } catch {
      return
    }
    const fingerprint = `${fileName}:${st.size}:${Math.floor(st.mtimeMs)}`
    if (this.seenFingerprints.has(fingerprint)) return
    this.seenFingerprints.add(fingerprint)
    if (baselineOnly) return

    const relativePath = `inbox/${fileName}`
    // BUG-186: updating/appending an already-queued inbox file supersedes its earlier `'new'`
    // arrival record so `getNewArrivals()` never surfaces duplicate entries for the same path.
    for (const [existingId, existingEntry] of this.arrivals) {
      if (existingEntry.relativePath === relativePath && existingEntry.status === 'new') {
        this.arrivals.delete(existingId)
      }
    }
    // BUG-157: hashing the fingerprint keeps ids stable but collision-resistant; encoding the
    // plaintext and truncating made two files with a shared prefix overwrite each other.
    const id = `inb-${createHash('sha256').update(fingerprint).digest('hex').slice(0, 14)}`
    this.arrivals.set(id, {
      id,
      fileName,
      relativePath,
      sizeBytes: st.size,
      detectedAt: new Date().toISOString(),
      status: 'new',
    })
    // BUG-839: never evict a pending (`new`) arrival — only settled audit rows are eligible.
    // When every tracked arrival is still pending, keep them all rather than losing one forever.
    while (this.arrivals.size > MAX_ARRIVALS) {
      const oldestSettled = [...this.arrivals.entries()].find(([, entry]) => entry.status !== 'new')
      if (oldestSettled === undefined) break
      this.arrivals.delete(oldestSettled[0])
    }
  }
}
