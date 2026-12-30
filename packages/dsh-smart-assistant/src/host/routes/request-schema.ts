/**
 * Zero-dependency declarative HTTP request-body validators for `/api/cabinet.*` routes.
 * Rejects wrong-type fields with HTTP 400 (`errorCode: 'invalid_request'`) before any mutation.
 *
 * @module dsh-smart-assistant/host/routes/request-schema
 */

import type { CabinetRouteErrorResponse } from '../../shared/cabinet-routes-contract.ts'

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly response: Response }

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Build a standardized HTTP 400 validation error response (no circular import on `shared.ts`). */
export function invalidRequest(error: string): Response {
  const payload: CabinetRouteErrorResponse = { ok: false, errorCode: 'invalid_request', error }
  return Response.json(payload, { status: 400, headers: { 'cache-control': 'no-store' } })
}

/** Reject a non-undefined own value whose runtime type is not `string`. */
export function optString(body: Record<string, unknown>, field: string): ValidationResult<string | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'string') return { ok: false, response: invalidRequest(`${field} must be a string.`) }
  return { ok: true, value: raw }
}

/** Reject a non-undefined own value whose runtime type is not `string | null`. */
export function optNullableString(body: Record<string, unknown>, field: string): ValidationResult<string | null | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined || raw === null) return { ok: true, value: raw }
  if (typeof raw !== 'string') return { ok: false, response: invalidRequest(`${field} must be a string or null.`) }
  return { ok: true, value: raw }
}

/** Reject a non-undefined own value whose runtime type is not `boolean`. */
export function optBoolean(body: Record<string, unknown>, field: string): ValidationResult<boolean | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'boolean') return { ok: false, response: invalidRequest(`${field} must be a boolean.`) }
  return { ok: true, value: raw }
}

/** Reject a non-undefined own value whose runtime type is not a finite `number`. */
export function optNumber(body: Record<string, unknown>, field: string): ValidationResult<number | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined) return { ok: true, value: undefined }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return { ok: false, response: invalidRequest(`${field} must be a finite number.`) }
  }
  return { ok: true, value: raw }
}

/** Reject a non-undefined own value that is not a non-null plain object. */
export function optPlainObject(body: Record<string, unknown>, field: string): ValidationResult<Record<string, unknown> | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isPlainRecord(raw)) return { ok: false, response: invalidRequest(`${field} must be an object.`) }
  return { ok: true, value: raw }
}

/** Reject a non-undefined own value that is not a dense array of strings. */
export function optStringArray(body: Record<string, unknown>, field: string): ValidationResult<string[] | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined) return { ok: true, value: undefined }
  if (!Array.isArray(raw)) return { ok: false, response: invalidRequest(`${field} must be an array of strings.`) }
  for (let i = 0; i < raw.length; i += 1) {
    if (typeof raw[i] !== 'string') {
      return { ok: false, response: invalidRequest(`${field} must be an array of strings.`) }
    }
  }
  return { ok: true, value: raw as string[] }
}

/** Reject a non-undefined own value that is not a plain object whose values are all strings. */
export function optStringRecord(
  body: Record<string, unknown>,
  field: string,
): ValidationResult<Record<string, string> | undefined> {
  const raw = Object.hasOwn(body, field) ? body[field] : undefined
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isPlainRecord(raw)) return { ok: false, response: invalidRequest(`${field} must be an object of strings.`) }
  const out = Object.create(null) as Record<string, string>
  for (const key of Object.keys(raw)) {
    const value = raw[key]
    if (typeof value !== 'string') {
      return { ok: false, response: invalidRequest(`${field}.${key} must be a string.`) }
    }
    if (key.trim() === '') {
      return { ok: false, response: invalidRequest(`${field} keys must be non-empty item ids.`) }
    }
    out[key] = value
  }
  return { ok: true, value: out }
}

/** Validate multiple optional fields in order and return the first 400 response, if any. */
export function checkOptionalFields(
  body: Record<string, unknown>,
  spec: {
    readonly strings?: readonly string[]
    readonly nullableStrings?: readonly string[]
    readonly booleans?: readonly string[]
    readonly numbers?: readonly string[]
    readonly objects?: readonly string[]
    readonly stringArrays?: readonly string[]
    readonly stringRecords?: readonly string[]
  },
): Response | undefined {
  for (const field of spec.strings ?? []) {
    const res = optString(body, field)
    if (!res.ok) return res.response
  }
  for (const field of spec.nullableStrings ?? []) {
    const res = optNullableString(body, field)
    if (!res.ok) return res.response
  }
  for (const field of spec.booleans ?? []) {
    const res = optBoolean(body, field)
    if (!res.ok) return res.response
  }
  for (const field of spec.numbers ?? []) {
    const res = optNumber(body, field)
    if (!res.ok) return res.response
  }
  for (const field of spec.objects ?? []) {
    const res = optPlainObject(body, field)
    if (!res.ok) return res.response
  }
  for (const field of spec.stringArrays ?? []) {
    const res = optStringArray(body, field)
    if (!res.ok) return res.response
  }
  for (const field of spec.stringRecords ?? []) {
    const res = optStringRecord(body, field)
    if (!res.ok) return res.response
  }
  return undefined
}
