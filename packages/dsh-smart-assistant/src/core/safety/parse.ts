/**
 * The parsing owner: JSON and YAML text becomes a value or a `corrupt` result, never a throw and
 * never a `null` that a caller might pass on.
 *
 * Two failure classes are kept apart on purpose: *syntax* (not valid JSON/YAML) and *shape*
 * (valid syntax that does not match the caller's contract). Both surface as `corrupt` with a
 * reason naming which one it was.
 *
 * @module cabinet-core/safety/parse
 */

import { parse as parseYaml } from 'yaml'
import { corrupt, ok, type ReadResult } from './result.ts'

/** A guard that narrows an unknown parsed value to the caller's shape. */
export type ShapeGuard<T> = (value: unknown) => value is T

/** Parse JSON text into a caller-validated shape. */
export function parseJson<T>(text: string, guard: ShapeGuard<T>): ReadResult<T> {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    return corrupt(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  return shape(value, guard)
}

/** Parse one YAML document into a caller-validated shape (multi-document streams are refused). */
export function parseYamlDocument<T>(text: string, guard: ShapeGuard<T>): ReadResult<T> {
  let value: unknown
  try {
    value = parseYaml(text)
  } catch (error) {
    return corrupt(`invalid YAML: ${error instanceof Error ? error.message : String(error)}`)
  }
  return shape(value, guard)
}

function shape<T>(value: unknown, guard: ShapeGuard<T>): ReadResult<T> {
  if (value === null || value === undefined) return corrupt('the document is empty (null); an empty file is not a valid document')
  if (typeof value !== 'object') return corrupt(`the document is a ${typeof value}, not a mapping or sequence`)
  return guard(value) ? ok(value) : corrupt('the document does not match the expected shape')
}

/** Whether a parsed value is a plain record (not an array, not null). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Whether a parsed value is an array of unknown items. */
export function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value)
}
