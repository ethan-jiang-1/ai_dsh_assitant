/**
 * Gate 16 (Agent Note half): the closed `{lifecycle}/{class}/` tree, the in-file format, the body's
 * cross-references, and the frozen archive. These are the single-language port of
 * `vendor/dsh/.agents/notes` machinery (`.agents/notes/README.md` § The file format there) — the
 * rules themselves live in `notes/README.md`, `notes/AGENTS.md`, `notes/implemented/AGENTS.md` and
 * `notes/archived/AGENTS.md`.
 *
 * Classification and filenames belong here; skill homes belong to `docs-collab.ts`.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import {
  extractInlineCodeSpans,
  extractMarkdownLinks,
  hasUriScheme,
  normalizeNewlines,
  stripInlineCodeSpans,
  stripMarkdownNonProse,
} from './markdown.ts'
import { guardDirectExecution, type SourceFileInput } from './shared.ts'

const NOTE_LIFECYCLES = ['proposed', 'implemented', 'rejected'] as const
type NoteLifecycle = (typeof NOTE_LIFECYCLES)[number]

const NOTE_CLASSES = ['feature', 'bug-fix', 'simplification', 'architecture', 'process', 'testing'] as const

const ARCHIVE = 'archived'

const ROOT_ALLOWLIST = new Set(['AGENTS.md', 'CLAUDE.md'])
const ARCHIVE_ROOT_ALLOWLIST = new Set(['AGENTS.md', 'manifest.json'])
const NOTE_FILENAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]*\.md$/
const NOTE_HEADER = /^# Agent Note: \S/

const NOTE_STATUS: Record<NoteLifecycle, RegExp> = {
  proposed: /^Status: proposed$/,
  implemented: /^Status: implemented$/,
  rejected: /^Status: rejected — .+$/,
}

const REQUIRED_SECTIONS: Record<NoteLifecycle, readonly string[]> = {
  proposed: ['## Proposal', '## Acceptance criteria', '## Risks'],
  implemented: ['## Decision', '## Consequences'],
  rejected: ['## Proposal'],
}

const BANNED_IMPLEMENTED = /^## (?:Proposal\b|Plan\b|Migration plan\b|Acceptance criteria\b|提案|计划|迁移计划|验收标准)/i
const BANNED_IMPLEMENTED_PLAN_PHRASE = /\b(?:TODO|TBD)\b|待实施|待补齐|待迁移|下一步将|接下来将|将迁移|将新增/
const BILINGUAL_UNSUPPORTED = /\.zh\.md$/

interface WalkedNote {
  readonly lifecycle: NoteLifecycle | typeof ARCHIVE
  readonly cls: string
  readonly rel: string
  readonly date: string
}

function listRelative(directory: string, base = directory): string[] {
  const out: string[] = []
  for (const entry of readdirSync(directory)) {
    const filePath = join(directory, entry)
    if (statSync(filePath).isDirectory()) out.push(...listRelative(filePath, base))
    else out.push(relative(base, filePath).split(sep).join('/'))
  }
  return out.sort()
}

function walkLifecycle(notesRoot: string, lifecycle: NoteLifecycle | typeof ARCHIVE, errors: string[]): WalkedNote[] {
  const notes: WalkedNote[] = []
  const root = join(notesRoot, lifecycle)
  if (!existsSync(root)) return notes
  for (const rel of listRelative(root)) {
    const segs = rel.split('/')
    const base = segs[segs.length - 1] ?? ''
    if (BILINGUAL_UNSUPPORTED.test(base) || base.endsWith('.i18n.yaml')) {
      errors.push(`${lifecycle}/${rel}: bilingual counterparts are not part of this tree (it is single-language; keep the note Chinese-only)`)
      continue
    }
    if (segs.length === 1 && ROOT_ALLOWLIST.has(base)) continue
    if (segs.length === 1 && lifecycle === ARCHIVE && ARCHIVE_ROOT_ALLOWLIST.has(base)) continue
    if (segs.length === 1 && base === '.gitkeep') continue
    if (!base.endsWith('.md')) {
      errors.push(`${lifecycle}/${rel}: expected a markdown Agent Note; a stray non-note file is not part of the tree`)
      continue
    }
    if (segs.length === 1) {
      errors.push(`${lifecycle}/${rel}: expected {lifecycle}/{class}/file.md — a file directly in a lifecycle folder is not a note (rules live in notes/README.md and notes/AGENTS.md)`)
      continue
    }
    const cls = segs[0] ?? ''
    if (segs.length !== 2) {
      errors.push(`${lifecycle}/${rel}: expected {lifecycle}/{class}/file.md (got depth ${segs.length + 1})`)
      continue
    }
    if (lifecycle === ARCHIVE && cls === 'implemented') {
      errors.push(`${lifecycle}/${rel}: the archive path is archived/{class}/, never archived/implemented/`)
      continue
    }
    if (!(NOTE_CLASSES as readonly string[]).includes(cls)) {
      errors.push(`${lifecycle}/${rel}: unknown class folder "${cls}" (allowed: ${NOTE_CLASSES.join(', ')})`)
      continue
    }
    if (!NOTE_FILENAME.test(base)) {
      errors.push(`${lifecycle}/${rel}: filename must be yyyy-mm-dd-topic.md`)
      continue
    }
    notes.push({ lifecycle, cls, rel: `${lifecycle}/${rel}`, date: base.slice(0, 10) })
  }
  return notes
}

/**
 * Gate 16a: the closed lifecycle/class tree, filenames, and the banned central index.
 */
export function noteTreeProblems(input: { notesRoot: string }): string[] {
  const { notesRoot } = input
  const errors: string[] = []
  if (!existsSync(notesRoot)) return ['notes/: missing notes root']

  for (const entry of readdirSync(notesRoot, { withFileTypes: true })) {
    if (entry.name === 'INDEX.md') {
      errors.push('notes/INDEX.md: centralized note indexes are forbidden — browse the lifecycle/class tree or search the repository')
      continue
    }
    if (!entry.isDirectory()) continue
    if (!(NOTE_LIFECYCLES as readonly string[]).includes(entry.name) && entry.name !== ARCHIVE) {
      errors.push(`notes/${entry.name}/: unknown lifecycle folder (allowed: ${NOTE_LIFECYCLES.join(', ')}, plus ${ARCHIVE}/)`)
    }
  }

  for (const lifecycle of NOTE_LIFECYCLES) walkLifecycle(notesRoot, lifecycle, errors)

  const archiveRoot = join(notesRoot, ARCHIVE)
  if (existsSync(archiveRoot)) {
    for (const entry of readdirSync(archiveRoot, { withFileTypes: true })) {
      if (entry.isFile() && !ARCHIVE_ROOT_ALLOWLIST.has(entry.name)) {
        errors.push(`notes/${ARCHIVE}/${entry.name}: unexpected root file (allowed: ${[...ARCHIVE_ROOT_ALLOWLIST].join(', ')})`)
      }
    }
    walkLifecycle(notesRoot, ARCHIVE, errors)
  }
  return errors
}

/**
 * Gate 16b: header block, lifecycle skeleton, and the mandatory alternatives section.
 * Archived notes are frozen history and keep whatever format they were sealed with.
 */
export function noteFormatProblems(input: { notesRoot: string }): string[] {
  const { notesRoot } = input
  const errors: string[] = []
  for (const lifecycle of NOTE_LIFECYCLES) {
    for (const note of walkLifecycle(notesRoot, lifecycle, [])) {
      const fail = (message: string): void => { errors.push(`notes/${note.rel}: ${message}`) }
      const raw = normalizeNewlines(readFileSync(join(notesRoot, note.rel), 'utf8'))
      const lines = raw.split('\n')
      if (!NOTE_HEADER.test(lines[0] ?? '')) fail('line 1 must be `# Agent Note: <title>`')
      if (lines[1] !== '') fail('line 2 must be blank')
      const status = NOTE_STATUS[lifecycle]
      if (!status.test(lines[2] ?? '')) {
        fail(`line 3 must match the ${note.lifecycle} status grammar (${String(status)})`)
      }
      if (lines[3] !== '') fail('line 4 must be blank')

      const prose = stripMarkdownNonProse(raw).split('\n')
      if (prose.filter(line => line.startsWith('Status:')).length !== 1) {
        fail('the line-3 `Status:` line must be the only one in the file')
      }

      const h2s = prose.filter(line => line.startsWith('## ')).map(line => line.trimEnd())
      if (h2s[0] !== '## Problem') fail(`the first section must be \`## Problem\` (got ${JSON.stringify(h2s[0] ?? '<none>')})`)
      for (const required of REQUIRED_SECTIONS[lifecycle]) {
        if (!h2s.includes(required)) fail(`missing the required \`${required}\` section`)
      }
      if (note.lifecycle === 'implemented') {
        for (const h2 of h2s.filter(h => BANNED_IMPLEMENTED.test(h))) {
          fail(`\`${h2}\` is proposal-era spec-speak; an implemented note states what is (fold it into Decision/Consequences)`)
        }
        const plainProseLines = stripInlineCodeSpans(prose.join('\n')).split('\n')
        for (const plain of plainProseLines) {
          const match = BANNED_IMPLEMENTED_PLAN_PHRASE.exec(plain)
          if (match !== null) {
            fail(`inline plan-tense marker "${match[0]}" in implemented note — state shipped reality or move unbuilt work to proposed/ or _backlog/triggers.md`)
            break
          }
        }
      }
      if (!h2s.includes('## Alternatives considered')) {
        fail('missing `## Alternatives considered` — a decision recorded without what it beat invites re-litigation')
      }
    }
  }
  return errors
}

const CITED_PATH = new RegExp(
  '^(?:AGENTS\\.md|README\\.md|CLAUDE\\.md|package\\.json|pnpm-workspace\\.yaml|vitest\\.config\\.ts|'
  + '(?:packages|docs|notes|_backlog|tests|checks|probes|tools|vendor|_dist|\\.agents)/[A-Za-z0-9_./-]+)$',
)
const PACKAGE_CITED_PATH = /^(?:packs|seeds|presets|src)\/[A-Za-z0-9_./-]+$/

const OFF_LIMITS: readonly (readonly [string, string])[] = [
  ['_backlog/issues/', 'the exploratory backlog'],
  ['_backlog/bugs/', 'the exploratory backlog'],
  ['_backlog/research/', 'the exploratory backlog'],
  ['_backlog/_archive/', 'the exploratory backlog'],
  ['notes/proposed/', 'an unbuilt proposal'],
  ['notes/archived/', 'frozen history'],
]

// `_backlog/_archive/{AGENTS.md,ledger.json}` are stable archive contracts/charters (never move).
const OFF_LIMITS_ALLOWED = new Set([
  'notes/archived/AGENTS.md',
  'notes/archived/manifest.json',
  'notes/proposed/AGENTS.md',
  '_backlog/_archive/AGENTS.md',
  '_backlog/_archive/ledger.json',
])
const OFF_LIMIT_NAMES = new Set(['_backlog/', 'notes/proposed/', 'notes/archived/'])

function offLimitLayer(filePath: string): string | undefined {
  if (OFF_LIMITS_ALLOWED.has(filePath)) return undefined
  return OFF_LIMITS.find(([prefix]) => filePath.length > prefix.length && filePath.startsWith(prefix))?.[1]
}

/**
 * Gate 16d/16e: an implemented note states what is, so every repo path and relative link in its body
 * must resolve, and none may point into the exploratory backlog, an unbuilt proposal, or the frozen
 * archive.
 */
export function noteBodyProblems(input: { notesRoot: string; repoRoot: string }): string[] {
  const { notesRoot, repoRoot } = input
  const errors: string[] = []
  const packageRoots = ['dsh-smart-assistant'].map(name => join(repoRoot, 'packages', name))
  const resolves = (cited: string): boolean => [join(repoRoot, cited), ...packageRoots.map(root => join(root, cited))].some(existsSync)

  for (const note of walkLifecycle(notesRoot, 'implemented', [])) {
    const fail = (message: string): void => { errors.push(`notes/${note.rel}: ${message}`) }
    const noteDir = join(notesRoot, note.rel, '..')
    const raw = readFileSync(join(notesRoot, note.rel), 'utf8')

    for (const rawSpan of extractInlineCodeSpans(raw)) {
      const stripped = rawSpan.trim().replace(/[.,;:）)]+$/, '')
      const cited = stripped.replace(/:(\d+)(?:-\d+)?$/, '').replace(/#.*$/, '')
      if (!CITED_PATH.test(cited) && !PACKAGE_CITED_PATH.test(cited)) continue
      if (OFF_LIMIT_NAMES.has(cited)) continue
      const normalized = posix.normalize(cited)
      if (normalized.startsWith('..')) {
        fail(`cited path \`${stripped}\` escapes the repository`)
        continue
      }
      const layer = offLimitLayer(normalized)
      if (layer !== undefined) {
        fail(`cited path \`${stripped}\` points into ${layer} — an implemented note may depend only on the current state; cite the owner contract instead`)
        continue
      }
      if (!resolves(normalized)) {
        fail(`cited path \`${stripped}\` does not resolve — an implemented note states what is; cite what exists, or name the reason without the path`)
      }
    }

    for (const { target } of extractMarkdownLinks(raw)) {
      if (target === '' || hasUriScheme(target)) continue
      const absolute = resolve(noteDir, target)
      const relPath = relative(repoRoot, absolute).split(sep).join('/')
      if (relPath.startsWith('..')) {
        fail(`link target \`${target}\` escapes the repository`)
        continue
      }
      const layer = offLimitLayer(relPath)
      if (layer !== undefined) {
        fail(`link target \`${target}\` points into ${layer} — an implemented note may depend only on the current state; cite the owner contract instead`)
        continue
      }
      if (!existsSync(absolute)) fail(`link target \`${target}\` does not resolve`)
    }
  }
  return errors
}

function inboundNoteTargets(input: { repoRoot: string; files: readonly string[] }): Set<string> {
  const { repoRoot, files } = input
  const targets = new Set<string>()
  for (const file of files) {
    if (!existsSync(file)) continue
    const resolvedFile = resolve(file)
    for (const { target } of extractMarkdownLinks(readFileSync(file, 'utf8'), { stripComments: true })) {
      if (target === '' || hasUriScheme(target)) continue
      const absolute = resolve(dirname(resolvedFile), target)
      if (absolute === resolvedFile || !existsSync(absolute)) continue
      const rel = relative(repoRoot, absolute).split(sep).join('/')
      if (rel.startsWith('notes/')) targets.add(rel)
    }
  }
  return targets
}

/**
 * Gate 16f: class-aware inbound owner links for active `notes/rejected/` and `notes/implemented/`.
 */
export function noteOwnerProblems(input: {
  notesRoot: string
  repoRoot: string
  liveDocsFiles: readonly string[]
  packageAgentsFiles: readonly string[]
  processOwnerFiles: readonly string[]
}): string[] {
  const { notesRoot, repoRoot, liveDocsFiles, packageAgentsFiles, processOwnerFiles } = input
  const errors: string[] = []
  const implemented = walkLifecycle(notesRoot, 'implemented', [])
  const rejected = walkLifecycle(notesRoot, 'rejected', [])
  if (implemented.length === 0) {
    errors.push('notes/implemented/: empty active implemented corpus — owner-link check has no target')
  }
  if (liveDocsFiles.length === 0) {
    errors.push('docs/: empty live docs surface — owner-link check has no live domain docs to scan')
    return errors
  }

  const docsTargets = inboundNoteTargets({ repoRoot, files: liveDocsFiles })
  const domainOwnerTargets = new Set([
    ...docsTargets,
    ...inboundNoteTargets({ repoRoot, files: packageAgentsFiles }),
  ])
  const processTargets = new Set([
    ...domainOwnerTargets,
    ...inboundNoteTargets({ repoRoot, files: processOwnerFiles }),
  ])

  for (const note of rejected) {
    const repoRel = `notes/${note.rel}`
    if (!docsTargets.has(repoRel)) {
      errors.push(`${repoRel}: rejected Agent Note has no inbound link from a live docs/ domain doc (attach a short pointer on its owning contract/backbone/guide)`)
    }
  }
  for (const note of implemented) {
    const repoRel = `notes/${note.rel}`
    if (note.cls === 'process') {
      if (!processTargets.has(repoRel)) {
        errors.push(`${repoRel}: active process Agent Note has no inbound link from a live docs/ or process owner doc (attach a pointer on its owning rulebook/guide, or archive/delete if obsolete)`)
      }
    } else if (!domainOwnerTargets.has(repoRel)) {
      errors.push(`${repoRel}: active ${note.cls} Agent Note has no inbound link from a live docs/ domain doc or packages/*/AGENTS.md (notes/README.md, skills, and _backlog/ cards do not substitute for a domain contract pointer)`)
    }
  }
  return errors
}

const LIVE_NOTE_POINTER_RE = /(?<![A-Za-z0-9_./:-])notes\/(?:proposed|implemented|rejected)\/[A-Za-z0-9._/-]+\.md\b/g

export interface AdrEntrySpec {
  readonly file: string
  readonly where: string
  readonly patterns: readonly RegExp[]
  readonly hint: string
}

/**
 * Gate 16g: ADR discovery guard — protects the two-tier disclosure substrate from silent erosion.
 */
export function adrDiscoveryGuardProblems(input: {
  notesRoot: string
  rgignorePath: string
  entrySpecs: readonly AdrEntrySpec[]
}): string[] {
  const { notesRoot, rgignorePath, entrySpecs } = input
  const errors: string[] = []
  if (!existsSync(rgignorePath)) {
    errors.push('.rgignore: missing root .rgignore (must exclude /notes/archived/ and /_backlog/_archive/ from default search)')
  } else {
    const ignoreLines = normalizeNewlines(readFileSync(rgignorePath, 'utf8'))
      .split('\n')
      .map(line => line.trim())
      .filter(line => line !== '' && !line.startsWith('#'))
    const isEffectivelyExcluded = (excludeRe: RegExp, negateRe: RegExp): boolean => {
      let excluded = false
      for (const line of ignoreLines) {
        if (excludeRe.test(line)) excluded = true
        else if (negateRe.test(line)) excluded = false
      }
      return excluded
    }
    if (!isEffectivelyExcluded(/^\/?notes\/archived\/?$/, /^!\/?notes\/archived\/?$/)) {
      errors.push('.rgignore: must exclude /notes/archived/ so default search stays on active notes')
    }
    if (!isEffectivelyExcluded(/^\/?_backlog\/_archive\/?$/, /^!\/?_backlog\/_archive\/?$/)) {
      errors.push('.rgignore: must exclude /_backlog/_archive/ so default search skips archived backlog cards')
    }
  }

  for (const charter of ['proposed/AGENTS.md', 'implemented/AGENTS.md', 'rejected/AGENTS.md', 'archived/AGENTS.md']) {
    if (!existsSync(join(notesRoot, charter))) {
      errors.push(`notes/${charter}: missing lifecycle charter`)
    }
  }

  for (const { file, where, patterns, hint } of entrySpecs) {
    if (!existsSync(file)) {
      errors.push(`${where}: missing ADR discovery entrypoint`)
      continue
    }
    const text = stripMarkdownNonProse(readFileSync(file, 'utf8'))
    if (patterns.some(re => !re.test(text))) {
      errors.push(`${where}: missing ADR discovery pointer (${hint})`)
    }
  }
  return errors
}

/**
 * Gate 16h: any non-Markdown source/config file that cites an active `notes/{proposed,implemented,rejected}/...md`
 * path must point to a file that currently exists.
 */
export function liveNotePointerProblems(input: {
  repoRoot: string
  files: readonly SourceFileInput[]
}): string[] {
  const { repoRoot, files } = input
  const errors: string[] = []
  for (const { path: filePath, text } of files) {
    for (const match of text.matchAll(LIVE_NOTE_POINTER_RE)) {
      const target = match[0]
      if (!existsSync(join(repoRoot, target))) {
        errors.push(`${filePath}: dead Agent Note pointer \`${target}\` (target does not exist)`)
      }
    }
  }
  return errors
}

/**
 * Hash one archived artifact independently of the repository's Git object format.
 */
export function noteContentHash(content: Buffer): string {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`
}

/**
 * Every sealed artifact, keyed by its path relative to `notes/archived/`.
 */
export function readArchivedArtifacts(input: { notesRoot: string }): Map<string, Buffer> {
  const { notesRoot } = input
  const archiveRoot = join(notesRoot, ARCHIVE)
  const artifacts = new Map<string, Buffer>()
  if (!existsSync(archiveRoot)) return artifacts
  for (const entry of readdirSync(archiveRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    for (const name of readdirSync(join(archiveRoot, entry.name))) {
      const filePath = join(archiveRoot, entry.name, name)
      if (statSync(filePath).isFile()) artifacts.set(`${entry.name}/${name}`, readFileSync(filePath))
    }
  }
  return artifacts
}

export interface NoteArchiveManifest {
  readonly version: 1
  readonly files: Record<string, string>
}

/**
 * Parse the archive manifest, rejecting fields or hashes outside its closed schema.
 */
export function parseNoteArchiveManifest(content: string): NoteArchiveManifest {
  const value: unknown = JSON.parse(content)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('expected a JSON object')
  if (Object.keys(value).sort().join(',') !== 'files,version') throw new Error('expected exactly the fields `version` and `files`')
  const rec = value as { version?: unknown; files?: unknown }
  if (rec.version !== 1) throw new Error('unsupported manifest version (expected 1)')
  const rawFiles = rec.files
  if (typeof rawFiles !== 'object' || rawFiles === null || Array.isArray(rawFiles)) throw new Error('`files` must be an object')
  const files: Record<string, string> = {}
  for (const [filePath, hash] of Object.entries(rawFiles)) {
    if (typeof hash !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(hash)) throw new Error(`invalid content hash for ${filePath}`)
    files[filePath] = hash
  }
  return { version: 1, files }
}

/**
 * Render the manifest with deterministic path ordering.
 */
export function renderNoteArchiveManifest(files: Readonly<Record<string, string>>): string {
  return `${JSON.stringify({
    version: 1,
    files: Object.fromEntries(Object.entries(files).sort(([left], [right]) => left.localeCompare(right))),
  }, null, 2)}\n`
}

/**
 * A sealed artifact may never change: every existing entry must still hash to its sealed value.
 */
export function noteArchiveExtensionProblems(
  sealed: Readonly<Record<string, string>>,
  artifacts: ReadonlyMap<string, Buffer>,
): string[] {
  const errors: string[] = []
  for (const [filePath, expected] of Object.entries(sealed)) {
    const content = artifacts.get(filePath)
    if (content === undefined) errors.push(`notes/${ARCHIVE}/${filePath}: sealed artifact is missing`)
    else if (noteContentHash(content) !== expected) {
      errors.push(`notes/${ARCHIVE}/${filePath}: sealed content hash changed (a sealed artifact is frozen)`)
    }
  }
  return errors
}

function validDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * Archive tree and per-artifact metadata: class folder, filename, `Status: implemented` and
 * `Archived: YYYY-MM-DD`.
 */
export function noteArchiveArtifactProblems(input: { notesRoot: string }): string[] {
  const { notesRoot } = input
  const errors: string[] = []
  const archiveRoot = join(notesRoot, ARCHIVE)
  if (!existsSync(archiveRoot)) return errors
  if (!existsSync(join(archiveRoot, 'AGENTS.md'))) errors.push(`notes/${ARCHIVE}/AGENTS.md is required (owning the frozen-archive rules)`)

  for (const [rel, content] of readArchivedArtifacts({ notesRoot })) {
    const segs = rel.split('/')
    const cls = segs[0] ?? ''
    const base = segs[1] ?? ''
    if (segs.length !== 2) {
      errors.push(`notes/${ARCHIVE}/${rel}: expected {class}/yyyy-mm-dd-topic.md`)
      continue
    }
    if (cls === 'implemented') {
      errors.push(`notes/${ARCHIVE}/${rel}: the archive path is archived/{class}/, never archived/implemented/`)
      continue
    }
    if (!(NOTE_CLASSES as readonly string[]).includes(cls)) {
      errors.push(`notes/${ARCHIVE}/${rel}: unknown class folder "${cls}" (allowed: ${NOTE_CLASSES.join(', ')})`)
      continue
    }
    if (!base.endsWith('.md') || !NOTE_FILENAME.test(base)) {
      errors.push(`notes/${ARCHIVE}/${rel}: filename must be yyyy-mm-dd-topic.md`)
      continue
    }
    const lines = normalizeNewlines(content.toString('utf8')).split('\n')
    const status = lines.findIndex(line => line.startsWith('Status:'))
    if (status < 0 || lines[status] !== 'Status: implemented') {
      errors.push(`notes/${ARCHIVE}/${rel}: requires \`Status: implemented\``)
      continue
    }
    const archivedLine = lines[status + 1] ?? ''
    const archived = /^Archived: (\d{4}-\d{2}-\d{2})$/.exec(archivedLine)?.[1]
    if (!archivedLine.startsWith('Archived: ')) {
      errors.push(`notes/${ARCHIVE}/${rel}: requires \`Archived: YYYY-MM-DD\` immediately after the status`)
    } else if (archived === undefined) {
      errors.push(`notes/${ARCHIVE}/${rel}: \`Archived:\` value must be a calendar date in YYYY-MM-DD form (got ${JSON.stringify(archivedLine.slice('Archived: '.length))})`)
    } else if (!validDate(archived)) {
      errors.push(`notes/${ARCHIVE}/${rel}: \`Archived: ${archived}\` is not a calendar date`)
    } else if (archived < base.slice(0, 10)) {
      errors.push(`notes/${ARCHIVE}/${rel}: archive date ${archived} predates the note filename`)
    }
  }
  return errors
}

/**
 * Gate 16c: the frozen archive — artifact metadata plus a manifest that seals every artifact.
 */
export function noteArchiveProblems(input: { notesRoot: string }): string[] {
  const { notesRoot } = input
  const errors = noteArchiveArtifactProblems({ notesRoot })
  const archiveRoot = join(notesRoot, ARCHIVE)
  if (!existsSync(archiveRoot)) return errors

  const artifacts = readArchivedArtifacts({ notesRoot })
  const manifestPath = join(archiveRoot, 'manifest.json')
  if (!existsSync(manifestPath)) {
    errors.push(`notes/${ARCHIVE}/manifest.json: missing seal manifest (create it with \`pnpm verify-notes-archive --write\`)`)
    return errors
  }
  let manifest: NoteArchiveManifest
  try {
    manifest = parseNoteArchiveManifest(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    errors.push(`notes/${ARCHIVE}/manifest.json: ${msg}`)
    return errors
  }
  errors.push(...noteArchiveExtensionProblems(manifest.files, artifacts))
  for (const rel of artifacts.keys()) {
    if (manifest.files[rel] === undefined) {
      errors.push(`notes/${ARCHIVE}/${rel}: not sealed in manifest.json (run \`pnpm verify-notes-archive --write\`)`)
    }
  }
  return errors
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
