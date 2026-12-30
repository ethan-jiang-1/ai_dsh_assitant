/**
 * Live `<deskDir>/inbox/` watcher (`DeskInboxWatcher`):
 * - Uses Node built-in `node:fs` `watch()` (zero extra dependencies, Gate 8) with 500ms path-level
 *   debounce and file fingerprint deduplication so macOS FSEvents bursts never create duplicates.
 * - Requires two stable samples (debounce + 300ms) before emitting `new`, so a large file copied
 *   in chunks is never triaged half-written.
 * - Persists settled (dispatched/dismissed) fingerprints to `<dataDir>/shared/inbox-seen.json`
 *   (LRU 500) so restarts, HMR and desk relocation never lose unprocessed inbox files.
 * - Rebinds with exponential backoff after `fs.watch` errors and on 6-step `relocateDeskDir`.
 *
 * @module dsh-smart-assistant/host/inbox-watcher
 */
import { createHash } from 'node:crypto'
import { basename, extname, join, resolve } from 'node:path'
import { SafeBoundaryFs, asRelativePath, describeFailure, ensureWorkspaceDirectory, readValueOrUndefined } from '../core/safety/index.ts'
import type { BoundaryWatcher } from '../core/safety/index.ts'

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
  const opened = SafeBoundaryFs.open({ root: inboxDir, label: 'inbox directory' })
  if (opened.kind !== 'ok') return { ok: false }
  const rel = asRelativePath(fileName)
  if (rel.kind !== 'ok') return { ok: false }
  const st = opened.value.statEntry(rel.value)
  if (st.kind !== 'ok') return { ok: false }
  if (st.value.kind !== 'file' || st.value.size <= 0) return { ok: false }
  return { ok: true, sizeBytes: st.value.size }
}

const INBOX_SEEN_LEDGER_REL = 'shared/inbox-seen.json'
const INBOX_SEEN_MAX = 500
const DEFAULT_STABILITY_MS = 300
const REBIND_BACKOFF_BASE_MS = 500
const REBIND_BACKOFF_MAX_MS = 30_000
const RESCAN_TIMER_KEY = '\u0000rescan'

type InboxRelativePath = Extract<ReturnType<typeof asRelativePath>, { readonly kind: 'ok' }>['value']

interface PersistedInboxSeenEntry {
  readonly fingerprint: string
  readonly fileName: string
  readonly relativePath: string
  readonly outcome: 'dispatched' | 'dismissed'
  readonly at: string
}

function normalizeInboxPath(raw: string): string {
  const normalized = raw.trim().replaceAll('\\', '/').replace(/^(?:\.\/)+/u, '').replace(/\/+/gu, '/')
  return normalized.startsWith('inbox/') ? normalized : `inbox/${normalized}`
}

interface InboxFileSample {
  readonly size: number
  readonly mtimeMs: number
}

/**
 * Pure two-sample stability gate. A file is emitted only after two consecutive observations with
 * the same `(size, mtimeMs)`, so a large file copied in chunks is never triaged half-written.
 * Exported separately from the watcher so the timing state machine is testable without fs.watch.
 */
export class InboxStabilityGate {
  private readonly last = new Map<string, InboxFileSample>()

  /**
   * Record one observation.
   * @returns `stable` when two consecutive samples agree, `changed` when a new sample was recorded,
   *          `removed` when the file is gone.
   */
  observe(fileName: string, sample: InboxFileSample | undefined): 'stable' | 'changed' | 'removed' {
    if (sample === undefined) {
      this.last.delete(fileName)
      return 'removed'
    }
    const prior = this.last.get(fileName)
    if (prior !== undefined && prior.size === sample.size && prior.mtimeMs === sample.mtimeMs) {
      this.last.delete(fileName)
      return 'stable'
    }
    this.last.set(fileName, sample)
    return 'changed'
  }

  forget(fileName: string): void {
    this.last.delete(fileName)
  }

  clear(): void {
    this.last.clear()
  }
}

export class DeskInboxWatcher {
  private deskDir: string
  private readonly dataDir: string | undefined
  private readonly debounceMs: number
  private readonly stabilityMs: number
  private readonly onWarn: ((msg: string) => void) | undefined
  private watcher: BoundaryWatcher | undefined
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly seenFingerprints = new Set<string>()
  private readonly persistedSeen = new Map<string, PersistedInboxSeenEntry>()
  private readonly fingerprintByArrivalId = new Map<string, string>()
  private readonly stabilityGate = new InboxStabilityGate()
  private readonly arrivals = new Map<string, InboxArrival>()
  private readonly inFlightArrivals = new Set<string>()
  private rebindTimer: ReturnType<typeof setTimeout> | undefined
  private rebindAttempts = 0
  private disposed = false

  constructor(
    deskDir: string,
    options: {
      readonly debounceMs?: number
      readonly stabilityMs?: number
      readonly dataDir?: string
      readonly onWarn?: (msg: string) => void
    } = {},
  ) {
    this.deskDir = resolve(deskDir)
    this.dataDir = options.dataDir !== undefined ? resolve(options.dataDir) : undefined
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.stabilityMs = options.stabilityMs ?? DEFAULT_STABILITY_MS
    this.onWarn = options.onWarn
    this.loadSeenLedger()
    this.bindWatcher(true)
  }

  get watchedDir(): string {
    return join(this.deskDir, 'inbox')
  }

  get isWatching(): boolean {
    return this.isWatchingNow()
  }

  private isWatchingNow(): boolean {
    return this.watcher !== undefined && !this.disposed
  }

  /**
   * List unsupported files currently sitting in `<deskDir>/inbox/`.
   * @returns Up to 20 names that were skipped by the watcher.
   */
  getIgnoredInboxFiles(): readonly string[] {
    try {
      const opened = readValueOrUndefined(SafeBoundaryFs.open({ root: this.deskDir, label: 'desk directory' }))
      if (opened === undefined) return []
      const rel = asRelativePath('inbox')
      if (rel.kind !== 'ok') throw new Error(rel.reason)
      const listed = readValueOrUndefined(opened.listEntries(rel.value))
      if (listed === undefined) return []
      return listed
        .filter(entry => entry.kind === 'file' && isUnsupportedInboxName(entry.name))
        .map(entry => entry.name)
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
    const normalized = normalizeInboxPath(idOrPath)
    for (const item of this.arrivals.values()) {
      if (item.relativePath === idOrPath || item.fileName === idOrPath) return item
      if (item.relativePath === normalized || item.fileName === normalized) return item
    }
    return undefined
  }

  dismiss(idOrPath: string): boolean {
    const item = this.findArrival(idOrPath)
    if (item === undefined) return false
    this.arrivals.set(item.id, { ...item, status: 'dismissed' })
    this.rememberSettled(item, 'dismissed')
    return true
  }

  markDispatched(idOrPath: string): boolean {
    const item = this.findArrival(idOrPath)
    if (item === undefined) return false
    this.arrivals.set(item.id, { ...item, status: 'dispatched' })
    this.rememberSettled(item, 'dispatched')
    return true
  }

  /**
   * Synchronously claim an arrival for exclusive dispatch/ingest handling (BUG-830).
   * Claims are keyed by the canonical `inbox/<fileName>` relative path so a changed hash/id
   * cannot slip a second concurrent handler past the lock; unknown opaque ids stay accepted.
   */
  tryClaimArrival(idOrPath: string): boolean {
    const key = this.claimKey(idOrPath)
    if (this.inFlightArrivals.has(key)) return false
    this.inFlightArrivals.add(key)
    return true
  }

  /** Release a previously claimed arrival after dispatch/ingest settles. */
  releaseArrival(idOrPath: string): void {
    this.inFlightArrivals.delete(this.claimKey(idOrPath))
    this.inFlightArrivals.delete(idOrPath.trim())
  }

  private claimKey(idOrPath: string): string {
    const item = this.findArrival(idOrPath)
    if (item !== undefined) return item.relativePath
    return normalizeInboxPath(idOrPath)
  }

  /**
   * Inspect `<deskDir>/inbox/` for newly dropped readable files. Production callers pass
   * `immediate=false` so every file still goes through the two-sample stability gate; the
   * default `true` preserves the deterministic synchronous scan used by unit tests.
   */
  scanNow(markAsInitialBaseline = false, immediate = true): void {
    if (this.disposed) return
    const inboxDir = this.watchedDir
    try {
      const opened = SafeBoundaryFs.open({ root: this.deskDir, label: 'desk directory' })
      if (opened.kind !== 'ok') return
      const inboxRel = asRelativePath('inbox')
      if (inboxRel.kind !== 'ok') return
      let listed = opened.value.listEntries(inboxRel.value)
      if (listed.kind === 'escaped') {
        // BUG-905: a symlinked inbox is not silently empty; record its files so the route's
        // canonical containment fence can answer with the explicit 403 inbox_escaped.
        const inboxBoundary = SafeBoundaryFs.open({ root: inboxDir, label: 'inbox directory' })
        if (inboxBoundary.kind !== 'ok') return
        listed = inboxBoundary.value.listEntries()
      }
      if (listed.kind === 'absent') return
      if (listed.kind !== 'ok') throw new Error(describeFailure(listed) ?? `cannot list inbox ${inboxDir}`)
      const liveNames = new Set<string>()
      for (const entry of listed.value) {
        if (entry.kind !== 'file' || isIgnoredInboxName(entry.name)) continue
        const check = inspectValidInboxFile(inboxDir, entry.name)
        if (!check.ok) continue
        liveNames.add(entry.name)
        if (immediate) this.recordFileIfNew(entry.name, markAsInitialBaseline)
        else this.sampleForStability(entry.name)
      }
      // BUG-303: purge stale 'new' arrivals whose backing file disappeared or shrank to 0 bytes.
      for (const [id, entry] of this.arrivals) {
        if (entry.status === 'new' && !liveNames.has(entry.fileName)) {
          this.arrivals.delete(id)
          this.fingerprintByArrivalId.delete(id)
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
    this.fingerprintByArrivalId.clear()
    this.stabilityGate.clear()
    // Drop in-memory emitted-only markers: unprocessed files migrated to the new desk must
    // surface again, while settled fingerprints from the persisted ledger stay suppressed.
    this.seenFingerprints.clear()
    for (const fingerprint of this.persistedSeen.keys()) this.seenFingerprints.add(fingerprint)
    this.deskDir = canonical
    this.rebindAttempts = 0
    this.bindWatcher(true)
  }

  /** Close watcher handle and clear all pending debounce timers cleanly. */
  dispose(): void {
    this.disposed = true
    this.inFlightArrivals.clear()
    this.stabilityGate.clear()
    this.closeWatcher()
  }

  private closeWatcher(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    if (this.rebindTimer !== undefined) {
      clearTimeout(this.rebindTimer)
      this.rebindTimer = undefined
    }
    if (this.watcher !== undefined) {
      try {
        this.watcher.close()
      } catch (err) {
        this.onWarn?.(`failed to close inbox watcher: ${err instanceof Error ? err.message : String(err)}`)
      }
      this.watcher = undefined
    }
  }

  private bindWatcher(scanExisting: boolean): void {
    if (this.disposed) return
    const inboxDir = this.watchedDir
    const ensured = ensureWorkspaceDirectory(inboxDir)
    if (ensured.kind !== 'ok') {
      this.onWarn?.(`inbox-watcher: could not create ${inboxDir}: ${describeFailure(ensured) ?? ensured.kind}`)
      this.scheduleRebind()
      return
    }
    if (scanExisting) {
      // Previously handled files are remembered in the persisted ledger; anything else still in
      // `inbox/` is genuinely unprocessed and must surface after a restart/HMR/desk relocation.
      this.scanNow(false, false)
    }
    try {
      const opened = SafeBoundaryFs.open({ root: this.deskDir, label: 'desk directory' })
      if (opened.kind !== 'ok') {
        this.onWarn?.(`inbox-watcher: watch unavailable for ${inboxDir}: ${describeFailure(opened) ?? opened.kind}`)
        this.scheduleRebind()
        return
      }
      const inboxRel = asRelativePath('inbox')
      if (inboxRel.kind !== 'ok') return
      const watched = opened.value.watchDirectory(inboxRel.value, (_eventType, rawName) => {
        if (this.disposed) return
        if (typeof rawName !== 'string') {
          // macOS FSEvents can report a directory-level change without a name; debounce a rescan.
          this.scheduleRescan()
          return
        }
        const fileName = basename(rawName)
        if (fileName === '' || isIgnoredInboxName(fileName)) return
        this.scheduleStableCheck(fileName, this.debounceMs)
      })
      if (watched.kind !== 'ok') {
        this.onWarn?.(`inbox-watcher: watch unavailable for ${inboxDir}: ${describeFailure(watched) ?? watched.kind}`)
        this.scheduleRebind()
        return
      }
      const w = watched.value
      w.on('error', (err) => {
        this.onWarn?.(`inbox-watcher: watch error on ${inboxDir}: ${err.message}`)
        if (this.watcher === w) {
          try { w.close() } catch {}
          this.watcher = undefined
          this.scheduleRebind()
        }
      })
      this.watcher = w
      this.rebindAttempts = 0
    } catch (err) {
      this.onWarn?.(`inbox-watcher: watch unavailable for ${inboxDir}: ${err instanceof Error ? err.message : String(err)}`)
      this.scheduleRebind()
    }
  }

  /** Exponential-backoff rebind after a watcher error (capped, cleared on dispose/rebind). */
  private scheduleRebind(): void {
    if (this.disposed || this.rebindTimer !== undefined) return
    const delay = Math.min(REBIND_BACKOFF_BASE_MS * (2 ** this.rebindAttempts), REBIND_BACKOFF_MAX_MS)
    this.rebindAttempts += 1
    const timer = setTimeout(() => {
      this.rebindTimer = undefined
      if (this.disposed || this.watcher !== undefined) return
      this.bindWatcher(true)
      if (!this.isWatchingNow()) this.scheduleRebind()
    }, delay)
    if (typeof timer.unref === 'function') timer.unref()
    this.rebindTimer = timer
  }

  private scheduleRescan(): void {
    const prev = this.timers.get(RESCAN_TIMER_KEY)
    if (prev !== undefined) clearTimeout(prev)
    const timer = setTimeout(() => {
      this.timers.delete(RESCAN_TIMER_KEY)
      this.scanNow(false, false)
    }, this.debounceMs)
    if (typeof timer.unref === 'function') timer.unref()
    this.timers.set(RESCAN_TIMER_KEY, timer)
  }

  private scheduleStableCheck(fileName: string, delayMs: number): void {
    const prev = this.timers.get(fileName)
    if (prev !== undefined) clearTimeout(prev)
    const timer = setTimeout(() => {
      this.timers.delete(fileName)
      this.sampleForStability(fileName)
    }, delayMs)
    if (typeof timer.unref === 'function') timer.unref()
    this.timers.set(fileName, timer)
  }

  /** Two-sample stability gate: only emit `new` when (size, mtimeMs) is unchanged across samples. */
  private sampleForStability(fileName: string): void {
    if (this.disposed) return
    const sample = this.statFingerprint(fileName)
    const verdict = this.stabilityGate.observe(fileName, sample)
    if (verdict === 'removed') {
      this.removePendingArrival(fileName)
      return
    }
    if (verdict === 'stable') {
      this.recordFileIfNew(fileName, false)
      return
    }
    this.scheduleStableCheck(fileName, this.stabilityMs)
  }

  /**
   * Open the inbox boundary and stat one regular, non-empty file. Failures yield undefined so
   * the caller skips this observation (the next event/scan retries).
   */
  private inspectInboxEntry(fileName: string): {
    readonly opened: SafeBoundaryFs
    readonly rel: InboxRelativePath
    readonly size: number
    readonly mtimeMs: number
  } | undefined {
    const opened = SafeBoundaryFs.open({ root: this.watchedDir, label: 'inbox directory' })
    // fail-open-ok: best-effort sample; next event re-samples | owner: inbox-watcher | approver: arch | expires: 2027-06-30
    if (opened.kind !== 'ok') return undefined
    const rel = asRelativePath(fileName)
    // fail-open-ok: invalid name yields no sample; retried later | owner: inbox-watcher | approver: arch | expires: 2027-06-30
    if (rel.kind !== 'ok') return undefined
    const st = opened.value.statEntry(rel.value)
    // fail-open-ok: missing/0-byte not arrivals; next event re-samples | owner: inbox-watcher | approver: arch | expires: 2027-06-30
    if (st.kind !== 'ok' || st.value.kind !== 'file' || st.value.size <= 0) return undefined
    return {
      opened: opened.value,
      rel: rel.value,
      size: st.value.size,
      mtimeMs: Math.trunc(st.value.mtimeMs),
    }
  }

  private statFingerprint(fileName: string): { readonly size: number; readonly mtimeMs: number } | undefined {
    const entry = this.inspectInboxEntry(fileName)
    return entry === undefined ? undefined : { size: entry.size, mtimeMs: entry.mtimeMs }
  }

  private removePendingArrival(fileName: string): void {
    for (const [id, entry] of this.arrivals) {
      if (entry.fileName === fileName && entry.status === 'new') {
        this.arrivals.delete(id)
        this.fingerprintByArrivalId.delete(id)
      }
    }
  }

  /**
   * Content-addressed identity (`<name>:<sha256>`). Unlike mtime/size, this survives a relocation
   * copy that rewrites the file's timestamps, so settled files stay suppressed after a desk move.
   */
  private contentFingerprint(fileName: string): { readonly fingerprint: string; readonly sizeBytes: number } | undefined {
    const entry = this.inspectInboxEntry(fileName)
    if (entry === undefined) return undefined
    const bytes = entry.opened.readBytes(entry.rel)
    // fail-open-ok: transient read failure; next scan/event retries | owner: inbox-watcher | approver: arch | expires: 2027-06-30
    if (bytes.kind !== 'ok') return undefined
    const digest = createHash('sha256').update(bytes.value).digest('hex')
    return { fingerprint: `${fileName}:${digest}`, sizeBytes: entry.size }
  }

  private recordFileIfNew(fileName: string, baselineOnly: boolean): void {
    if (this.disposed) return
    const identity = this.contentFingerprint(fileName)
    if (identity === undefined) {
      this.removePendingArrival(fileName)
      return
    }
    const { fingerprint, sizeBytes } = identity
    if (this.seenFingerprints.has(fingerprint)) return
    this.seenFingerprints.add(fingerprint)
    this.stabilityGate.forget(fileName)
    if (baselineOnly) return

    const relativePath = `inbox/${fileName}`
    // BUG-186: updating/appending an already-queued inbox file supersedes its earlier `'new'`
    // arrival record so `getNewArrivals()` never surfaces duplicate entries for the same path.
    for (const [existingId, existingEntry] of this.arrivals) {
      if (existingEntry.relativePath === relativePath && existingEntry.status === 'new') {
        this.arrivals.delete(existingId)
        this.fingerprintByArrivalId.delete(existingId)
      }
    }
    // BUG-157: hashing the fingerprint keeps ids stable but collision-resistant; encoding the
    // plaintext and truncating made two files with a shared prefix overwrite each other.
    const id = `inb-${createHash('sha256').update(fingerprint).digest('hex').slice(0, 14)}`
    this.arrivals.set(id, {
      id,
      fileName,
      relativePath,
      sizeBytes,
      detectedAt: new Date().toISOString(),
      status: 'new',
    })
    this.fingerprintByArrivalId.set(id, fingerprint)
    // BUG-839: never evict a pending (`new`) arrival — only settled audit rows are eligible.
    // When every tracked arrival is still pending, keep them all rather than losing one forever.
    while (this.arrivals.size > MAX_ARRIVALS) {
      const oldestSettled = [...this.arrivals.entries()].find(([, entry]) => entry.status !== 'new')
      if (oldestSettled === undefined) break
      this.arrivals.delete(oldestSettled[0])
      this.fingerprintByArrivalId.delete(oldestSettled[0])
    }
  }

  private rememberSettled(item: InboxArrival, outcome: PersistedInboxSeenEntry['outcome']): void {
    let fingerprint = this.fingerprintByArrivalId.get(item.id)
    if (fingerprint === undefined) fingerprint = this.contentFingerprint(item.fileName)?.fingerprint
    if (fingerprint === undefined) return
    if (this.dataDir === undefined) return
    this.persistedSeen.delete(fingerprint)
    this.persistedSeen.set(fingerprint, {
      fingerprint,
      fileName: item.fileName,
      relativePath: item.relativePath,
      outcome,
      at: new Date().toISOString(),
    })
    while (this.persistedSeen.size > INBOX_SEEN_MAX) {
      const oldest = this.persistedSeen.keys().next().value
      if (oldest === undefined) break
      this.persistedSeen.delete(oldest)
    }
    this.writeSeenLedger()
  }

  private loadSeenLedger(): void {
    if (this.dataDir === undefined) return
    try {
      const opened = SafeBoundaryFs.open({ root: this.dataDir, label: 'cabinet data directory' })
      if (opened.kind !== 'ok') return
      const rel = asRelativePath(INBOX_SEEN_LEDGER_REL)
      if (rel.kind !== 'ok') return
      const read = opened.value.readText(rel.value)
      if (read.kind !== 'ok') return
      const parsed: unknown = JSON.parse(read.value)
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return
      const rawEntries = (parsed as { readonly entries?: unknown }).entries
      if (!Array.isArray(rawEntries)) return
      for (const raw of rawEntries.slice(-INBOX_SEEN_MAX)) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) continue
        const e = raw as Record<string, unknown>
        if (typeof e.fingerprint !== 'string' || e.fingerprint === '') continue
        if (typeof e.fileName !== 'string' || e.fileName === '') continue
        if (typeof e.relativePath !== 'string' || e.relativePath === '') continue
        if (e.outcome !== 'dispatched' && e.outcome !== 'dismissed') continue
        if (typeof e.at !== 'string' || e.at === '') continue
        this.persistedSeen.set(e.fingerprint, {
          fingerprint: e.fingerprint,
          fileName: e.fileName,
          relativePath: e.relativePath,
          outcome: e.outcome,
          at: e.at,
        })
      }
      for (const fingerprint of this.persistedSeen.keys()) this.seenFingerprints.add(fingerprint)
    } catch {
      // Corrupt/unreadable ledger: fail open for reads and rebuild from the next settle.
    }
  }

  private writeSeenLedger(): void {
    if (this.dataDir === undefined) return
    try {
      const opened = SafeBoundaryFs.open({ root: this.dataDir, label: 'cabinet data directory' })
      if (opened.kind !== 'ok') {
        this.onWarn?.(`inbox-watcher: cannot persist seen ledger: ${describeFailure(opened) ?? opened.kind}`)
        return
      }
      const rel = asRelativePath(INBOX_SEEN_LEDGER_REL)
      if (rel.kind !== 'ok') return
      const payload = `${JSON.stringify({ version: 1, entries: [...this.persistedSeen.values()] }, null, 2)}\n`
      const written = opened.value.writeTextSync(rel.value, payload)
      if (written.kind !== 'ok') {
        this.onWarn?.(`inbox-watcher: cannot persist seen ledger: ${describeFailure(written) ?? written.kind}`)
      }
    } catch (err) {
      this.onWarn?.(`inbox-watcher: cannot persist seen ledger: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
}
