/**
 * The result of touching a file in a bounded root: five states, never `T | null | undefined`.
 *
 * Why five and not two: the difference between "there is no file" and "there is a file we cannot
 * trust" is the difference between scaffolding an empty directory and silently discarding a person's
 * data. Callers must switch on `kind`; TypeScript then refuses to let a `corrupt` or `escaped`
 * value reach code that only handles the happy path.
 *
 * @module src/core/safety/result
 */

/** A successful read or write. */
export interface OkResult<T> {
  readonly kind: 'ok'
  readonly value: T
}

/** The file does not exist. Distinct from unreadable and corrupt. */
export interface AbsentResult {
  readonly kind: 'absent'
}

/** The path resolves outside its bounded root, such as through a symbolic link. */
export interface EscapedResult {
  readonly kind: 'escaped'
  /** The boundary the path escaped, as a repo/home-relative description. */
  readonly boundary: string
  /** What was attempted, for the operator's message. */
  readonly attempted: string
}

/** The file exists but its content cannot be trusted: bad UTF-8, invalid syntax, wrong shape. */
export interface CorruptResult {
  readonly kind: 'corrupt'
  readonly reason: string
}

/** The file exists and is inside the boundary, but the process may not read or write it. */
export interface UnreadableResult {
  readonly kind: 'unreadable'
  readonly reason: string
}

/**
 * Five-way result. Every branch carries what a caller needs to act or to tell the person:
 * `escaped` says which boundary, `corrupt` and `unreadable` say why.
 */
export type ReadResult<T> = OkResult<T> | AbsentResult | EscapedResult | CorruptResult | UnreadableResult

/** Narrow to the success branch. */
export function isOk<T>(result: ReadResult<T>): result is OkResult<T> {
  return result.kind === 'ok'
}

/** Build the success branch. */
export function ok<T>(value: T): OkResult<T> {
  return { kind: 'ok', value }
}

/** The single `absent` value; carries nothing, so one instance is enough. */
export const ABSENT: AbsentResult = { kind: 'absent' }

/** Build an `escaped` result. */
export function escaped(boundary: string, attempted: string): EscapedResult {
  return { kind: 'escaped', boundary, attempted }
}

/** Build a `corrupt` result. */
export function corrupt(reason: string): CorruptResult {
  return { kind: 'corrupt', reason }
}

/** Build an `unreadable` result. */
export function unreadable(reason: string): UnreadableResult {
  return { kind: 'unreadable', reason }
}

/**
 * Exhaustiveness guard: a new state must be handled everywhere before the compiler lets the
 * switch fall through. Throwing here is deliberate — an unhandled state is a programming error,
 * not data.
 */
export function assertNever(value: never): never {
  throw new Error(`unhandled ReadResult kind: ${String(value)}`)
}

/**
 * A person-facing sentence for a non-success result, or `undefined` for success. The wording is
 * English because it can reach the model through tool output; callers may wrap it with context.
 */
export function describeFailure(result: ReadResult<unknown>): string | undefined {
  switch (result.kind) {
    case 'ok':
      return undefined
    case 'absent':
      return 'the file does not exist'
    case 'escaped':
      return `${result.attempted} resolves outside ${result.boundary}, which this workspace refuses`
    case 'corrupt':
      return `the file is corrupt: ${result.reason}`
    case 'unreadable':
      return `the file cannot be read: ${result.reason}`
    default:
      return assertNever(result)
  }
}

/**
 * 取成功值；只有 `absent` 可以使用调用方给的默认值。`corrupt`/`unreadable`/`escaped`
 * 是可诊断的失败，不能悄悄和「没有文件」合并成同一条空路径。
 */
export function readValueOrAbsent<T>(result: ReadResult<T>, absentValue: T): T {
  switch (result.kind) {
    case 'ok':
      return result.value
    case 'absent':
      return absentValue
    case 'escaped':
    case 'corrupt':
    case 'unreadable':
      throw new Error(`refusing to collapse ${describeFailure(result) ?? result.kind} into an absent value`)
  }
}

/** 同 `readValueOrAbsent`，但 `absent` 用 `undefined` 表示（可选读的显示/摘要路径）。 */
export function readValueOrUndefined<T>(result: ReadResult<T>): T | undefined {
  switch (result.kind) {
    case 'ok':
      return result.value
    case 'absent':
      return undefined
    case 'escaped':
    case 'corrupt':
    case 'unreadable':
      throw new Error(`refusing to collapse ${describeFailure(result) ?? result.kind} into undefined`)
  }
}
