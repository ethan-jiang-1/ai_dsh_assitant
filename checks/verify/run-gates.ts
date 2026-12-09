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
 * @param options.fast - Skip checks declared `slow` (the routine `pnpm verify` path).
 * @param options.only - Restrict execution to these gate numbers. Named gates (`wiring`) never
 *   match. An explicit selection beats `fast`, because asking for one gate by name is a stronger
 *   statement of intent than the routine skip list: `pnpm probe:gates` relies on this to run only
 *   the gate a probe targeted, instead of all sixteen per probe.
 * @returns Zero when every executed check passes, otherwise one.
 */
export function runChecks(
  checks: readonly GateCheckSpec[],
  write: (line: string) => void,
  { fast = false, only }: { readonly fast?: boolean; readonly only?: readonly number[] } = {},
): number {
  const selected = only === undefined ? undefined : new Set(only)
  if (selected !== undefined && selected.size === 0) {
    write('verify: --gate selected no gates')
    return 1
  }
  let matched = 0
  let failed = 0
  let skipped = 0
  for (const { name, run, slow } of checks) {
    const gateNumber = /^gate (\d+)/.exec(name)
    const gate = gateNumber?.[1] === undefined ? undefined : Number(gateNumber[1])
    if (selected !== undefined) {
      if (gate === undefined || !selected.has(gate)) continue
      matched += 1
    } else if (fast && slow) {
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
  if (selected !== undefined && matched === 0) {
    write(`verify: --gate ${[...selected].join(',')} matched no gate`)
    return 1
  }
  const ran = selected !== undefined ? matched : checks.length - skipped
  const suffix = skipped > 0 ? ` (${skipped} skipped in --fast)` : ''
  write(failed === 0 ? `verify: ${ran} checks passed${suffix}` : `verify: ${failed} of ${ran} checks failed${suffix}`)
  return failed === 0 ? 0 : 1
}
