/**
 * The arithmetic gate: a number without a verifiable computation behind it is not evidence, and a
 * total whose stated sum disagrees with its declared figures is refused.
 *
 * BUG-115: `script` used to be free text that the gate never ran, while the receipt said
 * `verified`. It now has exactly two accepted forms and both are really checked here:
 * - a **restricted arithmetic expression** (`360+120+90`, `(2500*0.03)+2000`), evaluated by a
 *   tiny parser — never `eval`/`Function`, so no seat-authored JS runs in the host;
 * - a **shipped script path** (`calc.py`, `scripts/sum.mjs`), whose existence must be provable
 *   through {@link ArithmeticOptions.scriptExists} (wired to the bundle on the host side).
 * Anything else — prose such as `3.5kg x 168` — is refused as `not-computable` instead of being
 * counted as a script.
 *
 * @module src/core/verify/arithmetic-gate
 */
import { corrupt, ok, type ReadResult } from '../safety/result.ts'
import type { Figure, FigureTotal } from '../types.ts'
import { numbersMatchWithinTolerance } from './verification-trust.ts'

export type { Figure, FigureTotal } from '../types.ts'

/** Why the arithmetic gate refused one entry. */
export type ArithmeticProblemReason =
  | 'no-script'
  | 'missing-script'
  | 'not-computable'
  | 'expression-invalid'
  | 'expression-mismatch'
  | 'unknown-member'
  | 'total-mismatch'
  | 'not-finite'
  | 'duplicate-label'

/** One refused entry. */
export interface ArithmeticProblem {
  readonly label: string
  readonly reason: ArithmeticProblemReason
  readonly detail: string
}

/** Optional file check for verifying that each named script actually ships in the bundle. */
export interface ArithmeticOptions {
  readonly scriptExists?: (scriptPath: string) => boolean
}

/** The gate's verdict. */
export interface ArithmeticVerdict {
  readonly figures: number
  /** How many declared entries the gate actually recomputed from their expression. */
  readonly recomputed: number
  readonly problems: readonly ArithmeticProblem[]
}

/** How a `script` string is read: a computable expression, a shipped file, or useless prose. */
export type ScriptShape = 'expression' | 'path' | 'prose'

const EXPRESSION_CHARS_RE = /^[\d\s+\-*/().%,]+$/u
const SCRIPT_PATH_RE = /^(?:[^\s]+[/\\])?[^\s/\\]+\.(?:mjs|cjs|js|ts|py|sh|rb|xlsx?|csv)$/iu
const NUMBER_TOKEN_RE = /^\d+(?:,\d{3})*(?:\.\d+)?$/u

/** Classify one `script` argument without touching the filesystem. */
export function classifyScript(script: string): ScriptShape {
  const trimmed = script.trim()
  if (trimmed === '') return 'prose'
  // Arithmetic wins over the path probe: `/` is division far more often than a directory separator,
  // and the old order sent every `a / b` expression down the file branch (BUG-134).
  if (EXPRESSION_CHARS_RE.test(trimmed) && /\d/u.test(trimmed)) return 'expression'
  // A path has no spaces; prose that happens to contain a slash（「按 3 / 5 估算」）is prose.
  if (!/\s/u.test(trimmed) && SCRIPT_PATH_RE.test(trimmed)) return 'path'
  return 'prose'
}

/**
 * Evaluate a restricted arithmetic expression. Returns `undefined` for anything that is not a
 * well-formed `+ - * / %` expression over decimal numbers and parentheses. Pure parser — no
 * `eval`, no `Function`, no host access.
 */
export function evaluateArithmeticExpression(expression: string): number | undefined {
  const compact = expression.replace(/\s+/gu, '')
  if (compact === '' || !EXPRESSION_CHARS_RE.test(compact)) return undefined
  // Reject malformed commas (`1,2 + 3` or `1,2345`) before stripping valid US thousands separators.
  for (const numTok of compact.match(/[\d,]+(?:\.\d*)?/gu) ?? []) {
    if (numTok.includes(',') && !NUMBER_TOKEN_RE.test(numTok)) return undefined
  }
  const source = compact.replace(/,/gu, '')
  let pos = 0
  const eat = (char: string): boolean => {
    if (source[pos] === char) { pos += 1; return true }
    return false
  }
  const parseExpression = (): number => {
    let value = parseTerm()
    for (;;) {
      if (eat('+')) value += parseTerm()
      else if (eat('-')) value -= parseTerm()
      else return value
    }
  }
  const parseTerm = (): number => {
    let value = parseFactor()
    for (;;) {
      if (eat('*')) value *= parseFactor()
      else if (eat('/')) {
        const divisor = parseFactor()
        if (divisor === 0) throw new Error('division by zero')
        value /= divisor
      } else return value
    }
  }
  const parseFactor = (): number => {
    if (eat('-')) return -parseFactor()
    if (eat('+')) return parseFactor()
    let value: number
    if (eat('(')) {
      value = parseExpression()
      if (!eat(')')) throw new Error('unbalanced parenthesis')
    } else {
      const match = /^\d+(?:\.\d+)?/u.exec(source.slice(pos))
      if (match === null) throw new Error('expected a number')
      pos += match[0].length
      value = Number(match[0])
    }
    while (eat('%')) value *= 0.01
    return value
  }
  try {
    const value = parseExpression()
    if (pos !== source.length || !Number.isFinite(value)) return undefined
    return value
  } catch {
    return undefined
  }
}

/** Display/failure-message tolerance mirroring {@link numbersMatchWithinTolerance}: relative 1e-9, no floor. */
function toleranceFor(expected: number): number {
  return Math.abs(expected) * 1e-9
}

function nearEnough(actual: number, expected: number): boolean {
  // Single tolerance source with the reader's number cross-check (strict zero/sign isolation).
  return numbersMatchWithinTolerance(actual, expected)
}

/**
 * Check the numeric part of a delivery. Every declared entry must carry a computable expression or
 * an existing shipped script; expressions are evaluated and compared with the declared value.
 */
export function checkArithmetic(
  figures: readonly Figure[],
  totals: readonly FigureTotal[] = [],
  options: ArithmeticOptions = {},
): ReadResult<ArithmeticVerdict> {
  if (figures.length === 0) return corrupt('no figures declared — an arithmetic delivery must declare at least one figure')
  const problems: ArithmeticProblem[] = []
  const byLabel = new Map<string, number>()
  let recomputed = 0

  const checkSupport = (label: string, value: number, script: string): void => {
    const trimmed = script.trim()
    if (trimmed === '') {
      problems.push({ label, reason: 'no-script', detail: `${label} 没有给出可复算算式或随包脚本文件名` })
      return
    }
    const shape = classifyScript(trimmed)
    if (shape === 'path') {
      if (options.scriptExists !== undefined && !options.scriptExists(trimmed)) {
        problems.push({ label, reason: 'missing-script', detail: `${label} 指向的脚本 "${trimmed}" 在交付目录里不存在` })
      }
      return
    }
    if (shape === 'prose') {
      problems.push({
        label,
        reason: 'not-computable',
        detail: `${label} 的 script "${trimmed.slice(0, 40)}" 不是可求值算式也不是随包脚本文件名（散文无法复算）— 请写 "360+120+90" 这样的算式或 "calc.py" 这样的文件名`,
      })
      return
    }
    const evaluated = evaluateArithmeticExpression(trimmed)
    if (evaluated === undefined) {
      problems.push({ label, reason: 'expression-invalid', detail: `${label} 的算式 "${trimmed.slice(0, 60)}" 无法求值（只支持 + - * / % 与括号）` })
      return
    }
    recomputed += 1
    if (!nearEnough(evaluated, value)) {
      problems.push({
        label,
        reason: 'expression-mismatch',
        // BUG-611: show the exact recomputed value (never a rounded copy that can look identical to the
        // declaration) together with the difference and the tolerance that actually decided the verdict.
        detail: `${label} 声明 ${String(value)}，但算式 "${trimmed.slice(0, 60)}" 求得 ${String(evaluated)}（差 ${String(Math.abs(evaluated - value))} 超出容差 ${String(toleranceFor(value))}，即相对 1e-9；循环小数请声明约 10 位有效数字并让正文印出同一数字）`,
      })
    }
  }

  for (const figure of figures) {
    if (!Number.isFinite(figure.value)) {
      problems.push({ label: figure.label, reason: 'not-finite', detail: `${figure.label} is not a finite number` })
      continue
    }
    if (byLabel.has(figure.label)) {
      problems.push({ label: figure.label, reason: 'duplicate-label', detail: `${figure.label} is declared more than once` })
    } else {
      byLabel.set(figure.label, figure.value)
    }
    checkSupport(figure.label, figure.value, figure.script)
  }
  for (const total of totals) {
    checkSupport(total.label, total.value, total.script)
    if (!Number.isFinite(total.value)) {
      problems.push({ label: total.label, reason: 'not-finite', detail: `${total.label} is not a finite number` })
      continue
    }
    const members = total.over.map(label => byLabel.get(label))
    if (members.some(value => value === undefined)) {
      const missing = total.over.filter(label => !byLabel.has(label))
      problems.push({ label: total.label, reason: 'unknown-member', detail: `${total.label} sums figures that are not declared: ${missing.join(', ')}` })
      continue
    }
    const sum = members.reduce<number>((acc, value) => acc + (value ?? 0), 0)
    if (!nearEnough(sum, total.value)) {
      problems.push({
        label: total.label,
        reason: 'total-mismatch',
        detail: `${total.label} prints ${String(total.value)} but its figures sum to ${String(sum)}`,
      })
    }
  }
  return ok({ figures: figures.length, recomputed, problems })
}

/** Whether the gate found nothing to refuse. */
export function arithmeticClean(verdict: ArithmeticVerdict): boolean {
  return verdict.problems.length === 0
}

export { corrupt }
