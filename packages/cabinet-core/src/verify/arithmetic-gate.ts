/**
 * The arithmetic gate: a number without a shipped script or verifiable computation behind it is
 * not evidence, and a total whose stated sum disagrees with its declared figures is refused.
 *
 * @module cabinet-core/verify/arithmetic-gate
 */
import { corrupt, ok, type ReadResult } from '../safety/result.ts'

/** One figure a delivery claims. */
export interface Figure {
  readonly label: string
  readonly value: number
  readonly script: string
}

/** A claimed total over a set of figures. */
export interface FigureTotal {
  readonly label: string
  readonly over: readonly string[]
  readonly value: number
  readonly script: string
}

/** Why the arithmetic gate refused. */
export interface ArithmeticProblem {
  readonly label: string
  readonly reason: 'no-script' | 'missing-script' | 'unknown-member' | 'total-mismatch' | 'not-finite' | 'duplicate-label'
  readonly detail: string
}

/** Optional file check for verifying that each named script actually ships in the bundle. */
export interface ArithmeticOptions {
  readonly scriptExists?: (scriptPath: string) => boolean
}

/** The gate's verdict. */
export interface ArithmeticVerdict {
  readonly figures: number
  readonly problems: readonly ArithmeticProblem[]
}

/** Check the numeric part of a delivery. */
export function checkArithmetic(
  figures: readonly Figure[],
  totals: readonly FigureTotal[] = [],
  options: ArithmeticOptions = {},
): ReadResult<ArithmeticVerdict> {
  if (figures.length === 0) return corrupt('no figures declared — an arithmetic delivery must declare at least one figure')
  const problems: ArithmeticProblem[] = []
  const byLabel = new Map<string, number>()
  const checkScript = (label: string, script: string): void => {
    const trimmed = script.trim()
    if (trimmed === '') {
      problems.push({ label, reason: 'no-script', detail: `${label} has no script behind it` })
      return
    }
    if (options.scriptExists !== undefined && !options.scriptExists(trimmed)) {
      problems.push({ label, reason: 'missing-script', detail: `${label} points to missing script "${trimmed}"` })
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
    checkScript(figure.label, figure.script)
  }
  for (const total of totals) {
    checkScript(total.label, total.script)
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
    const tolerance = Math.max(Math.abs(sum) * 1e-9, 1e-9)
    if (Math.abs(sum - total.value) > tolerance) {
      problems.push({
        label: total.label,
        reason: 'total-mismatch',
        detail: `${total.label} prints ${String(total.value)} but its figures sum to ${String(sum)}`,
      })
    }
  }
  return ok({ figures: figures.length, problems })
}

/** Whether the gate found nothing to refuse. */
export function arithmeticClean(verdict: ArithmeticVerdict): boolean {
  return verdict.problems.length === 0
}

export { corrupt }
