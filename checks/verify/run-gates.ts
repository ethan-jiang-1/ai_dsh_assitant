/**
 * Check descriptor consumed by `runChecks`.
 */
export interface GateCheckSpec {
  readonly name: string
  readonly run: () => string[]
  readonly slow?: boolean
}

/**
 * Run checks in declaration order, contain individual check failures, and report the final exit code.
 * Each thrown check becomes one reported problem and does not prevent later checks from running.
 * @param checks - Ordered checks whose runners return problem strings or throw.
 * @param write - Synchronous sink for each output line, including the blank separator.
 * @returns Zero when every check passes, otherwise one.
 */
export function runChecks(
  checks: readonly GateCheckSpec[],
  write: (line: string) => void,
  { fast = false }: { readonly fast?: boolean } = {},
): number {
  let failed = 0
  let skipped = 0
  for (const { name, run, slow } of checks) {
    if (fast && slow) {
      skipped += 1
      write(`  skip ${name} (--fast)`)
      continue
    }
    let problems: string[]
    try {
      problems = run()
    } catch (error) {
      problems = [`check threw: ${error instanceof Error ? error.message : String(error)}`]
    }
    if (problems.length === 0) {
      write(`  ok   ${name}`)
    } else {
      failed += 1
      write(`  FAIL ${name}`)
      for (const problem of problems) write(`         ${problem}`)
    }
  }

  write('')
  const ran = checks.length - skipped
  const suffix = skipped > 0 ? ` (${skipped} skipped in --fast)` : ''
  write(failed === 0 ? `verify: ${ran} checks passed${suffix}` : `verify: ${failed} of ${ran} checks failed${suffix}`)
  return failed === 0 ? 0 : 1
}
