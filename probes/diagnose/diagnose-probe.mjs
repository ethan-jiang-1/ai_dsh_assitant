#!/usr/bin/env node
/**
 * Read-only offline diagnosis & multi-seat incident reconstruction CLI (`pnpm diagnose`).
 *
 * Dual-home iron rule (Gate 9):
 * - Defaults strictly to `<repo>/runtime/harness-home` (NEVER inherits ambient `DSH_HOME` or `~/.dsh`).
 * - Pass explicit `--home <dir>` (or `ASSISTANT_DSH_HOME`) to inspect another isolated home or an
 *   unpacked `/export` archive.
 *
 * Usage:
 *   pnpm diagnose [--cabinet] [--session <id>] [--home <dir>] [--json]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  formatDiagnosisText,
  parseSessionJsonl,
  readSessionLogFile,
  summarizeCabinetFederation,
  summarizeCabinetSession,
} from './diagnose-core.mjs'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const defaultDevHome = join(repoRoot, 'runtime', 'harness-home')

function parseCliArgs(argv) {
  /** @type {{ cabinet: boolean, json: boolean, home: string, session: string | undefined }} */
  const opts = {
    cabinet: false,
    json: false,
    home: process.env.ASSISTANT_DSH_HOME ? resolve(process.env.ASSISTANT_DSH_HOME) : defaultDevHome,
    session: undefined,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--cabinet' || arg === '--tree') {
      opts.cabinet = true
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg === '--home' && argv[i + 1]) {
      opts.home = resolve(argv[++i])
    } else if (arg === '--session' && argv[i + 1]) {
      opts.session = argv[++i]
    }
  }
  return opts
}

/** Encode a workspace cwd to DSH's canonical session bucket directory name (matches `session-persistence-jsonl` `projectKey`). */
function encodeBucketDir(cwd) {
  const str = String(cwd)
  if (str.length === 0) return '--root--'
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += `~${code.toString(16).toUpperCase().padStart(4, '0')}`
      separatorRun = false
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root'
  return `--${slug.slice(0, 251)}--`
}

/** Lightweight parser for `cabinet.yaml` (extracts `deskDir` + seat `id`/`displayName`/`preset`/`primary`/`currentSessionId` without external deps). */
function readManifestLite(cabinetDir) {
  const file = join(cabinetDir, 'cabinet.yaml')
  if (!existsSync(file)) return { deskDir: join(cabinetDir, 'desk'), seats: [] }
  const text = readFileSync(file, 'utf8')
  const deskMatch = /^deskDir:\s*['"]?([^'"\n]+)['"]?/m.exec(text)
  const deskDir = deskMatch?.[1]?.trim() ?? join(cabinetDir, 'desk')
  const seats = []
  const seatsIdx = text.indexOf('\nseats:')
  if (seatsIdx >= 0) {
    const blocks = text.slice(seatsIdx + 7).split(/\n\s*-\s+id:\s*/)
    for (const raw of blocks.slice(1)) {
      const lines = raw.split('\n')
      const id = (lines[0] ?? '').trim().replace(/^['"]|['"]$/g, '')
      if (!id) continue
      const pick = (key) => {
        const m = new RegExp(`^\\s*${key}:\\s*['"]?([^'"\\n]+)['"]?`, 'm').exec(raw)
        return m?.[1]?.trim()
      }
      const primaryVal = pick('primary')
      const sid = pick('currentSessionId')
      seats.push({
        id,
        displayName: pick('displayName') ?? id,
        preset: pick('preset') ?? 'cabinet-general',
        ...(primaryVal === 'true' ? { primary: true } : {}),
        ...(sid ? { currentSessionId: sid } : {}),
      })
    }
  }
  return { deskDir, seats }
}

function readJsonFileSafe(filePath, fallback) {
  if (!existsSync(filePath)) return fallback
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return fallback
  }
}

function readJsonlFileSafe(filePath) {
  if (!existsSync(filePath)) return []
  try {
    return parseSessionJsonl(readFileSync(filePath, 'utf8'))
  } catch {
    return []
  }
}

/** Find the session log file inside one session directory (prefers v4 zstd or jsonl). */
function findSessionLogInDir(dir) {
  for (const name of ['session.v4.jsonl.zstd', 'session.v4.jsonl', 'session.v3.jsonl.zstd', 'session.v3.jsonl']) {
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

/** Load all sessions inside ONLY the target workspace bucket (never scans unrelated buckets). */
function loadBucketSessions(sessionsRoot, deskDir, explicitSessionId) {
  const sessionsById = new Map()
  const mtimes = new Map()
  if (!existsSync(sessionsRoot)) return { bucketDir: undefined, sessionsById, mtimes }

  // Prefer the encoded bucket matching deskDir; if absent (e.g. unpacked export), check single bucket containing explicitSessionId
  let bucketDir = join(sessionsRoot, encodeBucketDir(deskDir))
  if (!existsSync(bucketDir)) {
    const dirs = readdirSync(sessionsRoot, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => join(sessionsRoot, d.name))
    if (explicitSessionId) {
      bucketDir = dirs.find(d => existsSync(join(d, explicitSessionId))) ?? dirs[0] ?? ''
    } else {
      bucketDir = dirs.find(d => d.includes('cabinet-desk')) ?? dirs[0] ?? ''
    }
  }
  if (!bucketDir || !existsSync(bucketDir)) return { bucketDir: undefined, sessionsById, mtimes }

  for (const entry of readdirSync(bucketDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const logFile = findSessionLogInDir(join(bucketDir, entry.name))
    if (!logFile) continue
    const recs = readSessionLogFile(logFile)
    if (recs.length === 0) continue
    const hdr = /** @type {{ id?: unknown, data?: { id?: unknown } } | undefined} */ (recs.find(r => r?.type === 'session'))
    const sid = String(hdr?.id ?? hdr?.data?.id ?? entry.name)
    sessionsById.set(sid, recs)
    try { mtimes.set(sid, statSync(logFile).mtimeMs) } catch { mtimes.set(sid, 0) }
  }
  return { bucketDir, sessionsById, mtimes }
}

/**
 * Every workspace entry point a cabinet federation must scan (BUG-132). Order matters: the primary
 * seat first (it is the report's headline root), then bound seats, matters and topic roots.
 * @param {{ manifest: { seats?: readonly { currentSessionId?: string }[], deskDir?: string }, matters: readonly Record<string, any>[], sessionsById: Map<string, readonly Record<string, any>[]>, primarySeat?: { currentSessionId?: string } }} input
 * @returns {string[]}
 */
function collectCabinetRoots({ manifest, matters, sessionsById, primarySeat }) {
  const roots = []
  const add = (sid) => {
    if (typeof sid !== 'string' || sid === '' || !sessionsById.has(sid) || roots.includes(sid)) return
    roots.push(sid)
  }
  add(primarySeat?.currentSessionId)
  for (const seat of manifest.seats ?? []) add(seat.currentSessionId)
  for (const m of matters) {
    if (!m || typeof m !== 'object' || m.status === 'archived') continue
    add(m.sessionId)
    add(m.originSessionId)
  }
  for (const [sid, recs] of sessionsById.entries()) {
    const hdr = recs.find(r => r?.type === 'session')
    const parent = hdr?.parentSession ?? hdr?.data?.parentSession
    const cwd = hdr?.cwd ?? hdr?.data?.cwd
    if (parent !== undefined && parent !== '') continue
    if (typeof manifest.deskDir === 'string' && cwd !== manifest.deskDir) continue
    add(sid)
  }
  return roots
}

const opts = parseCliArgs(process.argv.slice(2))
const cabinetDir = join(opts.home, 'cabinet')
const manifest = readManifestLite(cabinetDir)
const { bucketDir, sessionsById, mtimes } = loadBucketSessions(join(opts.home, 'sessions'), manifest.deskDir, opts.session)

if (sessionsById.size === 0) {
  console.error(`diagnose: no sessions found under ${join(opts.home, 'sessions')} (deskDir=${manifest.deskDir})`)
  process.exit(2)
}

const dispatchesRaw = readJsonFileSafe(join(cabinetDir, 'dispatches.json'), [])
const dispatches = Array.isArray(dispatchesRaw) ? dispatchesRaw : (Array.isArray(dispatchesRaw?.records) ? dispatchesRaw.records : [])
const mattersRaw = readJsonFileSafe(join(cabinetDir, 'shared', 'matters.json'), [])
const matters = Array.isArray(mattersRaw) ? mattersRaw : []
const hostLogs = readJsonlFileSafe(join(opts.home, 'logs', 'cabinet-host.log'))
const ifcAudit = readJsonlFileSafe(join(cabinetDir, 'audit', 'ifc-approvals.jsonl'))

const primarySeat = manifest.seats.find(s => s.primary === true) ?? manifest.seats[0]
let targetSid = opts.session
if (!targetSid) {
  if (primarySeat?.currentSessionId && sessionsById.has(primarySeat.currentSessionId)) {
    targetSid = primarySeat.currentSessionId
  } else {
    targetSid = [...mtimes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  }
}

// BUG-132: `--cabinet` is a federation of the whole workspace, not the reachable tree under one
// root. Roots = the primary seat, every bound seat, every unarchived matter (session + origin) and
// every workspace-level root session (a `+ 新会话` topic has no parent and no seat binding).
const cabinetRoots = opts.cabinet
  ? (opts.session ? [opts.session] : collectCabinetRoots({ manifest, matters, sessionsById, primarySeat }))
  : []
if (opts.cabinet) {
  if (cabinetRoots.length === 0) {
    console.error(`diagnose: no cabinet root session found in bucket ${String(bucketDir)}`)
    process.exit(2)
  }
  targetSid = cabinetRoots[0]
} else if (!targetSid || !sessionsById.has(targetSid)) {
  console.error(`diagnose: session "${String(targetSid)}" not found in bucket ${String(bucketDir)}`)
  process.exit(2)
}

const report = opts.cabinet
  ? summarizeCabinetFederation({
      rootSessionId: targetSid,
      rootSessionIds: cabinetRoots,
      sessionsById,
      manifest,
      dispatches,
      matters,
      hostLogs,
      ifcAudit,
    })
  : (() => {
      const seat = manifest.seats.find(s => s.currentSessionId === targetSid)
      const matter = matters.find(m => m.sessionId === targetSid)
      const single = summarizeCabinetSession(sessionsById.get(targetSid) ?? [], {
        ...(seat ? { seatId: seat.id, seatDisplayName: seat.displayName, isPrimary: primarySeat?.id === seat.id && matter === undefined } : {}),
        ...(matter ? { isMatter: true, matterId: matter.matterId, matterTitle: matter.title } : {}),
        siblingMatters: matters.map(m => ({ matterId: m.matterId, title: m.title, sessionId: m.sessionId })),
      })
      return {
        ...single,
        hostLogs: hostLogs.slice(-20),
      }
    })()

if (opts.json) {
  console.log(JSON.stringify(report, null, 2))
} else {
  console.log(formatDiagnosisText(report))
}
