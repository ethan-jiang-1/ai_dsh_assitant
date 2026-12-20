/**
 * Shared adversarial input corpus for the Round-1 retro follow-through (S3).
 *
 * These are the string shapes that produced Round-1 defects in more than one guard/parser. Pass
 * them as a table, not as a hand-copied example per test: adding one alias or numeric spelling
 * should extend every same-judgment test at once.
 */
import { basename, dirname } from 'node:path'

export interface PathAliasCase {
  readonly label: string
  readonly value: string
}

/** Spellings of one absolute file path. Every consumer must reach the same verdict for each. */
export function pathAliasesFor(targetPath: string, userHome: string): readonly PathAliasCase[] {
  const dir = dirname(targetPath)
  const base = basename(targetPath)
  const out: PathAliasCase[] = [
    { label: 'as-written', value: targetPath },
    { label: 'dot-segment', value: `${dir}/./${base}` },
    { label: 'double-inner-separator', value: `${dir}//${base}` },
  ]
  if (targetPath.startsWith('/')) out.push({ label: 'double-leading-slash', value: `/${targetPath}` })
  if (targetPath.startsWith(`${userHome}/`)) {
    out.push({ label: 'tilde', value: `~${targetPath.slice(userHome.length)}` })
  }
  return out
}

export interface PrintedNumberCase {
  readonly label: string
  readonly text: string
  readonly value: number
  readonly expected: boolean
}

/** Sign/currency/quantifier variants around one declared number (BUG-704 family). */
export const PRINTED_NUMBER_CASES: readonly PrintedNumberCase[] = [
  { label: 'plain negative', text: '净亏损 -¥500', value: 500, expected: false },
  { label: 'dollar negative', text: 'Net loss -$500', value: 500, expected: false },
  { label: 'full-width negative', text: '净亏损 －500', value: 500, expected: false },
  { label: 'negative matches negative value', text: '净亏损 -¥500', value: -500, expected: true },
  { label: 'yi does not round up', text: '营收 1 亿', value: 100_000_049, expected: false },
  { label: 'yi exact', text: '营收 1 亿', value: 100_000_000, expected: true },
  { label: 'one-point-two yi', text: '营收 1.2 亿', value: 120_000_000, expected: true },
]
