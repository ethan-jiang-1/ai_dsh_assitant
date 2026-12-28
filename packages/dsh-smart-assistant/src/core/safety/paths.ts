/**
 * Branded path types: the two grounds (the cabinet data directory and a project/desk workspace)
 * are different roots with different rules, and a path read from one must never be handed to code
 * that writes the other.
 *
 * The brands exist only in the type system; a runtime value is still a plain string. Validation
 * happens once at the boundary (see {@link asRelativePath}), and every function below that
 * boundary can state which ground it expects.
 *
 * @module src/core/safety/paths
 */
import { join } from 'node:path'

declare const brand: unique symbol

/** A string the compiler treats as belonging to one named ground. */
type Brand<T, B extends string> = T & { readonly [brand]: B }

/** The cabinet data root (`<cabinetHome>`). */
export type HomeRootPath = Brand<string, 'HomeRootPath'>

/** A desk or authorized business workspace root (`<deskDir>` / `deliverables/`). */
export type WorkspaceRootPath = Brand<string, 'WorkspaceRootPath'>

/**
 * A relative POSIX path with no `..` segment, no leading slash and no empty segment. It names a
 * location *inside* a root; the root decides which ground.
 */
export type RelativePath = Brand<string, 'RelativePath'>

/** The outcome of validating user-supplied relative text. */
export type RelativePathResult =
  | { readonly kind: 'ok'; readonly value: RelativePath }
  | { readonly kind: 'corrupt'; readonly reason: string }

/**
 * Validate a relative path. The rules are deliberately strict: `..` is rejected outright rather
 * than normalized, because normalizing would silently accept a path that tried to leave.
 */
export function asRelativePath(input: string): RelativePathResult {
  if (input === '') return { kind: 'corrupt', reason: 'a relative path cannot be empty' }
  if (input.startsWith('/')) return { kind: 'corrupt', reason: 'the path must be relative to its root' }
  if (input.includes('\\')) return { kind: 'corrupt', reason: 'the path must use "/" separators' }
  if (input.includes('\0')) return { kind: 'corrupt', reason: 'the path cannot contain NUL' }
  const segments = input.split('/')
  for (const segment of segments) {
    if (segment === '') return { kind: 'corrupt', reason: 'the path cannot contain an empty segment' }
    if (segment === '.') return { kind: 'corrupt', reason: 'the path cannot contain a "." segment' }
    if (segment === '..') return { kind: 'corrupt', reason: 'the path cannot contain a ".." segment — paths never leave their root' }
  }
  return { kind: 'ok', value: input as RelativePath }
}

/**
 * Join a validated relative path under its root, as a POSIX-style string. Kept free of `node:path`
 * so domain code can call it in tests that never touch a real filesystem.
 */
export function underRoot(root: string, path: RelativePath): string {
  const trimmed = root.endsWith('/') ? root.slice(0, -1) : root
  return `${trimmed}/${path}`
}

/**
 * Expand a leading `~`, `~/`, or `~\\` against `userHome` after trimming whitespace.
 * Canonical single implementation reused by `core/ifc/paths`, `core/roster/store`, and `core/knowledge/catalog`.
 */
export function expandTildePath(inputPath: string, userHome: string): string {
  const trimmed = inputPath.trim()
  if (trimmed === '~') return userHome
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) return join(userHome, trimmed.slice(2))
  return trimmed
}
