/**
 * Shared filesystem and parsing helpers for V2 gate modules.
 * Not re-exported by `checks/verify/verify-checks.ts`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'

export interface SourceFileInput {
  readonly path: string
  readonly text: string
}

/**
 * Refuse to run as a bare script.
 *
 * Every `checks/gates/*.ts` is a library: the sampling lives in `checks/verify/run.ts`, and only
 * that entry point can run a gate. Executing one directly used to print nothing and exit 0 —
 * indistinguishable from "the gate passed", which is how a false green got reported and trusted
 * (BUG-118). Exit 2 rather than 0 so the mistake is loud.
 */
export function guardDirectExecution(moduleUrl: string): void {
  const entry = process.argv[1]
  if (!entry) return
  if (moduleUrl !== pathToFileURL(resolve(entry)).href) return
  console.error('本文件是 gate 库模块，不能单独执行。请用 `pnpm verify` 或 `node checks/verify/run.ts`（加 `--fast` 跳过重构建门）。')
  process.exit(2)
}

const CORDIS_JS_TAG = {
  tag: 'tag:yaml.org,2002:js',
  identify: (): boolean => false,
  resolve: (value: string): string => value,
}

export class CordisJsExpr {
  readonly expr: string

  constructor(expr: string) {
    this.expr = expr
  }
}

const CORDIS_JS_MARKER_TAG = {
  tag: 'tag:yaml.org,2002:js',
  identify: (v: unknown): boolean => v instanceof CordisJsExpr,
  resolve: (value: string): CordisJsExpr => new CordisJsExpr(value),
}

/**
 * Parse Cordis patch YAML including DSH's `!!js` expression scalar tag.
 */
export function parseCordisYaml(text: string): unknown {
  return parseYaml(text, { customTags: [CORDIS_JS_TAG] })
}

/**
 * Parse Cordis YAML preserving `!!js` scalar expressions as {@link CordisJsExpr} markers so gates
 * can syntax-check `disabled: !!js` and forbid `!!js` in non-interpolated metadata fields.
 */
export function parseCordisYamlWithJsMarkers(text: string): unknown {
  return parseYaml(text, { customTags: [CORDIS_JS_MARKER_TAG] })
}

/**
 * Fail-loud empty-corpus self-guard so refactored directories never silently turn a gate into a no-op.
 */
export function nonEmptyCorpusProblems(label: string, items: readonly unknown[]): string[] {
  return items.length === 0 ? [`${label}: corpus matched 0 files — check directory layout or scan glob`] : []
}

/**
 * Read a UTF-8 text file synchronously.
 */
export const read = (filePath: string): string => readFileSync(filePath, 'utf8')

export const MAINTENANCE_SCAN_ROOTS: readonly string[] = ['checks', 'probes', 'tools']

/** Source suffixes covered by the maintenance-script isolation scans (Gates 9/10). */
export const MAINTENANCE_SOURCE_EXTENSIONS: readonly string[] = [
  '.mjs', '.cjs', '.js', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.sh', '.py',
]

/** TypeScript/JavaScript suffixes that can be parsed by the maintenance-root AST gates. */
export const MAINTENANCE_CODE_EXTENSIONS: readonly string[] = MAINTENANCE_SOURCE_EXTENSIONS.filter(
  extension => extension !== '.sh' && extension !== '.py',
)

/**
 * Recursively list files under `directory` filtered by extension, skipping VCS and node_modules.
 */
export function walk(directory: string, extensions: readonly string[]): string[] {
  if (!existsSync(directory)) return []
  const found: string[] = []
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === '.git') continue
    const filePath = join(directory, name)
    if (statSync(filePath).isDirectory()) found.push(...walk(filePath, extensions))
    else if (extensions.some(extension => name.endsWith(extension))) found.push(filePath)
  }
  return found.sort()
}

/** Ordered source files under the three maintenance roots, shared by Gates 9 and 10. */
export function maintenanceSourceFiles(repoRoot: string): string[] {
  return MAINTENANCE_SCAN_ROOTS.flatMap(root => walk(join(repoRoot, root), MAINTENANCE_SOURCE_EXTENSIONS))
}

/** Ordered JS/TS-family files under the three maintenance roots for AST-based gates. */
export function maintenanceCodeFiles(repoRoot: string): string[] {
  return MAINTENANCE_SCAN_ROOTS.flatMap(root => walk(join(repoRoot, root), MAINTENANCE_CODE_EXTENSIONS))
}

/**
 * Resolve the ordered list of DSH bundle patch files declared in `package.json` `dsh.bundle.patch`.
 */
export function resolveBundlePatchFiles(
  packageDir: string,
  packageManifest: { readonly dsh?: { readonly bundle?: { readonly patch?: unknown } } },
): string[] {
  const decl = packageManifest.dsh?.bundle?.patch
  if (typeof decl === 'string') {
    return decl.trim() === '' ? [] : [resolve(packageDir, decl.trim())]
  }
  if (Array.isArray(decl)) {
    return decl
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
      .map(entry => resolve(packageDir, entry.trim()))
  }
  return []
}

/**
 * Collect all package names under `vendor/dsh/packages/experimental/<dir>/package.json`.
 * Serves as the single source of truth for experimental DSH packages — including ones whose
 * npm name omits the `dsh-experimental-` prefix (e.g. `dsh-cua`, `dsh-tool-ralph`).
 */
export function collectVendorExperimentalPackages(experimentalRoot: string): string[] {
  if (!existsSync(experimentalRoot)) return []
  const names = new Set<string>()
  for (const entry of readdirSync(experimentalRoot)) {
    if (entry === 'node_modules' || entry === '.git') continue
    const pkgPath = join(experimentalRoot, entry, 'package.json')
    if (!existsSync(pkgPath) || !statSync(pkgPath).isFile()) continue
    try {
      const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { readonly name?: unknown }
      if (typeof parsed.name === 'string' && parsed.name.trim() !== '') {
        names.add(parsed.name.trim())
      }
    } catch {
      /* unreadable vendor manifest is ignored here; nonEmptyCorpusProblems guards total failure */
    }
  }
  return [...names].sort()
}

/**
 * Extract the YAML frontmatter block between leading `---` delimiters, or undefined if absent.
 */
export function frontmatterBlock(text: string): string | undefined {
  const firstLineEnd = text.indexOf('\n')
  if (firstLineEnd < 0 || text.slice(0, firstLineEnd).replace(/\r$/, '') !== '---') return undefined
  let lineStart = firstLineEnd + 1
  while (lineStart <= text.length) {
    const nextNewline = text.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? text.length : nextNewline
    if (text.slice(lineStart, lineEnd).replace(/\r$/, '') === '---') return text.slice(firstLineEnd + 1, lineStart)
    if (nextNewline < 0) return undefined
    lineStart = nextNewline + 1
  }
  return undefined
}

const REGEX_START_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete', 'in', 'instanceof', 'of', 'await', 'yield', 'new', 'else', 'do',
])

function stripHashComments(source: string): string {
  let out = ''
  let state: 'code' | 'line' | 'single' | 'double' = 'code'
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i] ?? ''
    if (state === 'code') {
      const prev = i > 0 ? (source[i - 1] ?? '') : ''
      if (c === '#' && (i === 0 || /[\s;(&|]/.test(prev))) { state = 'line'; continue }
      if (c === "'") state = 'single'
      else if (c === '"') state = 'double'
      out += c
    } else if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code' }
    } else if (state === 'single') {
      out += c
      if (c === "'") state = 'code'
    } else {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if (c === '"') state = 'code'
    }
  }
  return out
}

/**
 * Strip comments by language (`#` for shell/Python/YAML; `//` and `/* ... *\/` for JS/TS)
 * while preserving strings and JS regex literals (BUG-311).
 */
export function stripCodeComments(source: string, filePath = ''): string {
  if (/\.css$/i.test(filePath)) return source.replace(/\/\*[\s\S]*?\*\//g, '')
  if (/\.(?:sh|bash|zsh|py|ya?ml)$/i.test(filePath)) return stripHashComments(source)
  let out = ''
  let state: 'code' | 'line' | 'block' | 'regex' | 'single' | 'double' | 'template' = 'code'
  let inRegexClass = false
  let allowRegex = true
  let word = ''
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i] ?? ''
    const next = source[i + 1] ?? ''
    if (state === 'code') {
      if (c === '/' && next === '/') { state = 'line'; i += 1; word = ''; continue }
      if (c === '/' && next === '*') { state = 'block'; i += 1; word = ''; continue }
      if (c === '/' && allowRegex) { state = 'regex'; inRegexClass = false; out += c; word = ''; continue }
      if (c === "'") { state = 'single'; word = '' }
      else if (c === '"') { state = 'double'; word = '' }
      else if (c === '`') { state = 'template'; word = '' }
      else if (/[A-Za-z0-9_$]/.test(c)) {
        word += c
        allowRegex = false
      } else {
        if (word !== '') {
          allowRegex = REGEX_START_KEYWORDS.has(word)
          word = ''
        }
        if (!/\s/.test(c)) {
          allowRegex = '=(,[!&|?:;{}~^+-*%<>'.includes(c)
        }
      }
      out += c
    } else if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code'; allowRegex = true }
    } else if (state === 'block') {
      if (c === '*' && next === '/') { i += 1; state = 'code' }
      else if (c === '\n') { out += '\n'; allowRegex = true }
    } else if (state === 'regex') {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if (c === '[') inRegexClass = true
      else if (c === ']' && inRegexClass) inRegexClass = false
      else if (c === '/' && !inRegexClass) { state = 'code'; allowRegex = false }
      else if (c === '\n') { state = 'code'; allowRegex = true }
    } else {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if ((state === 'single' && c === "'") || (state === 'double' && c === '"') || (state === 'template' && c === '`')) {
        state = 'code'
        allowRegex = false
      }
    }
  }
  return out
}

/**
 * TTL & governance metadata required on every non-empty ratchet baseline file so grandfathered
 * exemptions cannot linger indefinitely without an owner, approver, reason, and expiration date.
 */
export interface RatchetBaselineMeta {
  readonly reason: string
  readonly owner: string
  readonly approver: string
  readonly expires: string
}

/** Per-entry approval carried by every remaining grandfather allowance. */
export interface RatchetEntryApproval {
  readonly reason: string
  readonly approver: string
  readonly expires: string
}

const META_PLACEHOLDER_RE = /^(?:@?(?:tbd|todo|n\/a|none|unknown|self|me|agent|auto|bot|author)(?:[-_].*)?|无|待定|不适用|-+)$/iu
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/u

/** Maximum TTL (in calendar days) allowed on any ratchet baseline or `fail-open-ok` exemption. */
export const MAX_EXEMPTION_TTL_DAYS = 200

/** True when a governance metadata string is empty or a placeholder/self-approval token. */
export function isPlaceholderMetaValue(value: string): boolean {
  const trimmed = value.trim()
  return trimmed === '' || META_PLACEHOLDER_RE.test(trimmed)
}

/** True when `value` is a real calendar date formatted as `YYYY-MM-DD`. */
export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** Signed whole-day difference `toDate - fromDate` for validated ISO `YYYY-MM-DD` strings. */
export function daysBetweenIsoDates(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000)
}

function validateRatchetMetaRecord(input: {
  readonly label: string
  readonly meta: unknown
  readonly today: string
  readonly fields: readonly string[]
  readonly missingMessage: string
  readonly fieldPrefix: string
  readonly expiresLabel: string
  readonly expired: (expires: string, today: string) => string
}): string[] {
  const { label, meta, today, fields, missingMessage, fieldPrefix, expiresLabel, expired } = input
  if (!isValidIsoCalendarDate(today)) {
    return [`${label}: invalid comparison date "${today}" — expected YYYY-MM-DD`]
  }
  if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
    return [missingMessage]
  }
  const rec = meta as Record<string, unknown>
  const problems: string[] = []
  for (const field of fields) {
    const raw = rec[field]
    if (typeof raw !== 'string' || isPlaceholderMetaValue(raw)) {
      problems.push(`${label}: ${fieldPrefix}${field} must be a non-empty real value (not blank or placeholder)`)
    }
  }
  if (
    typeof rec.owner === 'string'
    && typeof rec.approver === 'string'
    && !isPlaceholderMetaValue(rec.owner)
    && !isPlaceholderMetaValue(rec.approver)
    && rec.owner.trim().replace(/^@+/u, '').toLowerCase() === rec.approver.trim().replace(/^@+/u, '').toLowerCase()
  ) {
    problems.push(`${label}: ${fieldPrefix}approver must differ from ${fieldPrefix}owner (no self-approval)`)
  }
  const expires = rec.expires
  if (typeof expires !== 'string' || !isValidIsoCalendarDate(expires)) {
    problems.push(`${label}: ${expiresLabel} must be a valid calendar date in YYYY-MM-DD format`)
  } else if (expires < today) {
    problems.push(`${label}: ${expired(expires, today)}`)
  } else if (daysBetweenIsoDates(today, expires) > MAX_EXEMPTION_TTL_DAYS) {
    problems.push(
      `${label}: ${expiresLabel} (${expires}) exceeds maximum TTL of ${MAX_EXEMPTION_TTL_DAYS} days from ${today} — `
      + 'set a shorter review window or retire the exemption',
    )
  }
  return problems
}

/**
 * Validate `_meta` on a ratchet baseline JSON file. Rejects missing, malformed, placeholder,
 * invalid-calendar, or expired TTL metadata.
 */
export function validateRatchetBaselineMeta(
  label: string,
  meta: unknown,
  today: string = new Date().toISOString().slice(0, 10),
): string[] {
  return validateRatchetMetaRecord({
    label,
    meta,
    today,
    fields: ['reason', 'owner', 'approver'],
    missingMessage: `${label}: missing or invalid _meta block — non-empty ratchet baselines must declare `
      + '_meta: { reason, owner, approver, expires: "YYYY-MM-DD" }',
    fieldPrefix: '_meta.',
    expiresLabel: '_meta.expires',
    expired: (expires, day) =>
      `_meta.expires (${expires}) expired before ${day} — `
      + 'retire remaining baseline entries or explicitly renew _meta with owner & approver review',
  })
}

/**
 * Validate one per-entry approval. The file-level `_meta` explains the migration campaign;
 * this record is what makes each remaining line independently reviewable and expiring.
 */
export function validateRatchetEntryApproval(
  label: string,
  meta: unknown,
  today: string = new Date().toISOString().slice(0, 10),
): string[] {
  return validateRatchetMetaRecord({
    label,
    meta,
    today,
    fields: ['reason', 'approver'],
    missingMessage: `${label}: missing or invalid per-entry approval — expected `
      + '{ reason, approver, expires: "YYYY-MM-DD" }',
    fieldPrefix: '',
    expiresLabel: 'expires',
    expired: (expires, day) => `expired on ${expires} before ${day} — renew or remove the exemption`,
  })
}

// 库模块：单独执行时必须响亮失败，绝不静默 exit 0（BUG-118）。
guardDirectExecution(import.meta.url)
