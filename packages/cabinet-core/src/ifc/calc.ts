/**
 * Zero-network deterministic local arithmetic & tabular calculation sandbox (`cabinet_calc`)
 * for `cabinet-sealed` advisors (P0-1).
 *
 * Executes a short JS calculation body inside an isolated `node:vm` context with ZERO network,
 * process, require, or import globals — exposing only path-fenced read-only helpers (`readText`,
 * `readCsv`, `round`, `sum`, `mean`).
 *
 * @module cabinet-core/ifc/calc
 */
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import vm from 'node:vm'
import { isInsideDir, resolveCanonicalSync } from './paths.ts'

export interface OfflineCalcResult {
  readonly ok: boolean
  readonly result?: unknown
  readonly error?: string
  readonly filesRead: readonly string[]
}

const MAX_READ_BYTES = 2 * 1024 * 1024

function parseCsvSimple(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0)
  if (lines.length < 2) return []
  const splitRow = (row: string): string[] => {
    const cells: string[] = []
    let cur = ''
    let quoted = false
    for (let i = 0; i < row.length; i += 1) {
      const ch = row[i]
      if (ch === '"') {
        if (quoted && row[i + 1] === '"') { cur += '"'; i += 1 }
        else quoted = !quoted
      } else if (ch === ',' && !quoted) {
        cells.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    cells.push(cur.trim())
    return cells
  }
  const headers = splitRow(lines[0]!)
  return lines.slice(1).map((line) => {
    const vals = splitRow(line)
    const obj: Record<string, string> = {}
    for (let i = 0; i < headers.length; i += 1) {
      obj[headers[i]!] = vals[i] ?? ''
    }
    return obj
  })
}

/**
 * Run deterministic JS arithmetic inside an isolated, zero-network `node:vm` context.
 * All file reads are fenced via `resolveCanonicalSync` against `allowedReadRoots` and reject
 * credential paths.
 */
export function runOfflineCalc(
  code: string,
  allowedReadRoots: readonly string[],
  cwd: string,
  options: { readonly timeoutMs?: number; readonly dshHome?: string; readonly userHome?: string } = {},
): OfflineCalcResult {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2_000, 100), 10_000)
  const canonicalRoots = allowedReadRoots.map(r => resolveCanonicalSync(r, cwd))
  const dshHomeCanonical = options.dshHome ? resolveCanonicalSync(options.dshHome, cwd) : undefined
  const userHomeCanonical = options.userHome ? resolveCanonicalSync(options.userHome, cwd) : undefined
  const filesRead: string[] = []

  const readText = (relPath: string): string => {
    if (typeof relPath !== 'string' || relPath.trim() === '') {
      throw new Error('readText requires a non-empty file path')
    }
    const canonical = resolveCanonicalSync(relPath, cwd)
    if (dshHomeCanonical && isInsideDir(canonical, dshHomeCanonical) && basename(canonical).startsWith('.credentials')) {
      throw new Error(`access denied to credential file: ${relPath}`)
    }
    if (userHomeCanonical) {
      for (const secret of ['.ssh', '.aws', '.gnupg', '.netrc', '.npmrc']) {
        if (isInsideDir(canonical, join(userHomeCanonical, secret))) {
          throw new Error(`access denied to credential path: ${relPath}`)
        }
      }
    }
    if (!canonicalRoots.some(root => isInsideDir(canonical, root))) {
      throw new Error(`path outside authorized calculation roots: ${relPath}`)
    }
    const content = readFileSync(canonical, 'utf8')
    if (Buffer.byteLength(content, 'utf8') > MAX_READ_BYTES) {
      throw new Error(`file exceeds ${MAX_READ_BYTES} byte calculation read limit: ${relPath}`)
    }
    filesRead.push(canonical)
    return content
  }

  const readCsv = (relPath: string): Record<string, string>[] => parseCsvSimple(readText(relPath))
  const round = (n: number, digits = 2): number => {
    const factor = 10 ** digits
    return Math.round((n + Number.EPSILON) * factor) / factor
  }
  const sum = (values: readonly number[]): number => values.reduce((acc, v) => acc + v, 0)
  const mean = (values: readonly number[]): number => (values.length === 0 ? 0 : sum(values) / values.length)

  const sandbox = Object.create(null) as Record<string, unknown>
  sandbox.readText = readText
  sandbox.readCsv = readCsv
  sandbox.round = round
  sandbox.sum = sum
  sandbox.mean = mean
  sandbox.Math = Math
  sandbox.Number = Number
  sandbox.String = String
  sandbox.Boolean = Boolean
  sandbox.Array = Array
  sandbox.Object = Object
  sandbox.JSON = JSON
  sandbox.Date = Date
  sandbox.Map = Map
  sandbox.Set = Set
  // Explicitly shadow dangerous/network globals to undefined
  sandbox.fetch = undefined
  sandbox.process = undefined
  sandbox.require = undefined
  sandbox.globalThis = undefined

  try {
    const context = vm.createContext(sandbox, {
      codeGeneration: { strings: false, wasm: false },
    })
    const wrapped = `"use strict"; (function() {\n${code}\n})()`
    const script = new vm.Script(wrapped, { filename: 'cabinet-calc.vm.js' })
    const rawResult: unknown = script.runInContext(context, { timeout: timeoutMs })
    // Normalize through JSON so returned values are pure data (no VM prototype leakage)
    const normalized: unknown = rawResult === undefined ? null : JSON.parse(JSON.stringify(rawResult))
    return { ok: true, result: normalized, filesRead }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      filesRead,
    }
  }
}
