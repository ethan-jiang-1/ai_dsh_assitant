/**
 * Synchronous canonical path resolution & tool argument path extraction for Lite-IFC hard guards.
 *
 * Uses `realpathSync.native` walking up to the deepest existing ancestor so symlinks pointing
 * outside allowed roots are ALWAYS caught synchronously before tool execution or approval prompts.
 *
 * @module cabinet-core/ifc/paths
 */
import { lstatSync, readlinkSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, parse, resolve, sep } from 'node:path'

function splitPathSegments(rest: string): string[] {
  const pattern = sep === '\\' ? /[/\\]+/u : /\/+/u
  return rest.split(pattern)
}

function walkPhysical(
  inputPath: string,
  baseDir: string,
  symlinkDepth = 0,
): { readonly base: string; readonly missing: readonly string[] } {
  let current: string
  let missing: string[]
  let rest: string

  if (isAbsolute(inputPath)) {
    const rootPart = parse(inputPath).root
    try {
      current = realpathSync.native(rootPart)
    } catch {
      current = rootPart
    }
    missing = []
    rest = inputPath.slice(rootPart.length)
  } else {
    const absBase = isAbsolute(baseDir) ? baseDir : resolve(baseDir)
    const baseWalk = walkPhysical(absBase, '/', symlinkDepth)
    current = baseWalk.base
    missing = [...baseWalk.missing]
    rest = inputPath
  }

  for (const seg of splitPathSegments(rest)) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (missing.length > 0) {
        missing.pop()
      } else {
        const parent = dirname(current)
        try {
          current = realpathSync.native(parent)
        } catch {
          current = parent
        }
      }
      continue
    }
    if (missing.length > 0) {
      missing.push(seg)
      continue
    }
    const candidate = join(current, seg)
    try {
      current = realpathSync.native(candidate)
    } catch {
      if (symlinkDepth < 40) {
        let linkInfo
        try {
          linkInfo = lstatSync(candidate, { throwIfNoEntry: false })
        } catch {
          linkInfo = undefined
        }
        if (linkInfo?.isSymbolicLink()) {
          try {
            const target = readlinkSync(candidate)
            const resolvedLink = walkPhysical(target, current, symlinkDepth + 1)
            current = resolvedLink.base
            missing = [...resolvedLink.missing]
            continue
          } catch {
            // Unreadable symlink falls through to missing segment handling.
          }
        }
      }
      missing.push(seg)
    }
  }

  return { base: current, missing }
}

/**
 * Resolve `inputPath` (relative to `baseDir` if not absolute) to a canonical filesystem path
 * synchronously. Walks segment-by-segment from left to right and resolves symlinks via
 * `realpathSync.native` (and `readlinkSync` for dangling symlinks) BEFORE folding `..`,
 * matching POSIX kernel traversal so `<symlink>/../<secret>` can never collapse lexically.
 */
export function resolveCanonicalSync(inputPath: string, baseDir: string): string {
  const { base, missing } = walkPhysical(inputPath, baseDir)
  return missing.length === 0 ? base : join(base, ...missing)
}

/** True when `canonicalTarget` equals or resides strictly inside `canonicalRoot`. */
export function isInsideDir(canonicalTarget: string, canonicalRoot: string): boolean {
  const root = canonicalRoot.endsWith(sep) && canonicalRoot.length > 1
    ? canonicalRoot.slice(0, -1)
    : canonicalRoot
  return canonicalTarget === root || canonicalTarget.startsWith(`${root}${sep}`)
}

const SINGLE_PATH_KEYS = [
  'file_path',
  'filePath',
  'path',
  'dir',
  'directory',
  'cwd',
  'cd',
  'target',
  'source',
  'destination',
  'deliverable_dir',
  'deliverableDir',
  'workspace',
] as const

const ARRAY_PATH_KEYS = ['paths', 'files', 'file_paths', 'filePaths', 'contextFiles', 'attachments'] as const
/** `[container, field]` pairs whose field names a path (BUG-139: `present`/`cabinet_calc` shapes). */
const NESTED_PATH_KEYS: ReadonlyArray<readonly [string, string]> = [['figures', 'script'], ['totals', 'script'], ['checks', 'script'], ['source_fingerprints', 'path']] as const

const PATH_DEFAULTING_TOOLS = new Set([
  'read',
  'read_image',
  'write',
  'edit',
  'glob',
  'grep',
  'present',
  'read_document',
  'verify_deliverable',
  'cabinet_calc',
])

/**
 * Extract all path-like arguments from a tool call.
 * When a path-bearing tool omits its path argument (e.g. `grep({ pattern: 'secret' })` or
 * `glob({ pattern: '*' })`), defaults to `[sessionCwd]` so omitted paths can never slip past fences.
 */
export function extractToolPathArgs(
  toolName: string,
  args: Record<string, unknown>,
  sessionCwd: string,
): readonly string[] {
  const found: string[] = []
  for (const key of SINGLE_PATH_KEYS) {
    const val = args[key]
    if (typeof val === 'string' && val.trim() !== '') {
      found.push(val.trim())
    }
  }
  for (const key of ARRAY_PATH_KEYS) {
    const val = args[key]
    if (!Array.isArray(val)) continue
    for (const item of val) {
      if (typeof item === 'string' && item.trim() !== '') { found.push(item.trim()); continue }
      // `present` passes `{ path, description }` objects; a string-only reader was blind to them
      // (BUG-139), so the hard guard never saw the real target.
      if (item !== null && typeof item === 'object') {
        for (const nested of ['path', 'file_path', 'filePath', 'dir', 'directory'] as const) {
          const value = (item as Record<string, unknown>)[nested]
          if (typeof value === 'string' && value.trim() !== '') { found.push(value.trim()); break }
        }
      }
    }
  }
  for (const [key, inner] of NESTED_PATH_KEYS) {
    const val = args[key]
    if (!Array.isArray(val)) continue
    for (const item of val) {
      if (item === null || typeof item !== 'object') continue
      const value = (item as Record<string, unknown>)[inner]
      if (typeof value === 'string' && value.trim() !== '') found.push(value.trim())
    }
  }
  if (found.length === 0 && PATH_DEFAULTING_TOOLS.has(toolName)) {
    found.push(sessionCwd)
  }
  return found
}

const URL_KEYS = new Set([
  'url', 'uri', 'href', 'startUrl', 'targetUrl', 'target', 'pageUrl', 'link', 'src', 'address', 'endpoint', 'navigationUrl',
])
const EMBEDDED_SCHEME_RE = /^(?:file|view-source|javascript|data|vbscript|about|https?):/iu
const INVISIBLE_URL_CHARS = /[\u0000-\u001F\u007F-\u009F\u200B-\u200D\u2060\uFEFF]/gu

/** Extract URL-like arguments (direct keys plus nested URL-schemed strings, BUG-351). */
export function extractUrlArgs(args: Record<string, unknown>): readonly string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (value: string): void => {
    const trimmed = value.trim()
    if (trimmed !== '' && !seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  const walk = (node: unknown, depth: number, inUrlKey: boolean): void => {
    if (node === null || node === undefined || depth > 5) return
    if (typeof node === 'string') {
      const normalized = node.replace(INVISIBLE_URL_CHARS, '').trim()
      if (inUrlKey || EMBEDDED_SCHEME_RE.test(normalized)) {
        push(node)
      }
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1, inUrlKey)
      return
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        walk(v, depth + 1, URL_KEYS.has(k))
      }
    }
  }
  walk(args, 0, false)
  return out
}
