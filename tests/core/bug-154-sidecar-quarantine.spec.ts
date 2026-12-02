/**
 * BUG-154: a sidecar that cannot be parsed is preserved beside the new file, not silently replaced
 * by an empty table. Proves the guarantee on the two most destructive stores (matters, proposals).
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMemoryProposals, loadMatters, saveMemoryProposals, saveMatters } from 'cabinet-core'

const tmpRoot = process.env.DSH_HOME ?? join(fileURLToPath(new URL('../..', import.meta.url)), 'runtime', 'tmp', 'vitest')
const temps: string[] = []
function makeTemp(): string {
  mkdirSync(tmpRoot, { recursive: true })
  const d = mkdtempSync(join(tmpRoot, 'sidecar-'))
  temps.push(d)
  return d
}
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('BUG-154 corrupt sidecar quarantine', () => {
  it('keeps the unreadable matters.json under a .corrupt-* name before writing the repaired table', () => {
    const dataDir = makeTemp()
    mkdirSync(join(dataDir, 'shared'), { recursive: true })
    writeFileSync(join(dataDir, 'shared', 'matters.json'), '{"broken": tru')
    expect(loadMatters(dataDir).kind).toBe('corrupt')

    saveMatters(dataDir, [])

    expect(loadMatters(dataDir).kind).toBe('ok')
    const backups = readdirSync(join(dataDir, 'shared')).filter(name => name.startsWith('matters.json.corrupt-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(dataDir, 'shared', backups[0]!), 'utf8')).toBe('{"broken": tru')
  })

  it('does not quarantine a healthy or absent sidecar', () => {
    const dataDir = makeTemp()
    saveMemoryProposals(dataDir, [])
    expect(readdirSync(join(dataDir, 'shared')).some(name => name.includes('.corrupt-'))).toBe(false)
    saveMemoryProposals(dataDir, [])
    expect(loadMemoryProposals(dataDir).kind).toBe('ok')
    expect(existsSync(join(dataDir, 'shared', 'memory-proposals.json'))).toBe(true)
  })

  it('quarantines a corrupt proposals table too', () => {
    const dataDir = makeTemp()
    mkdirSync(join(dataDir, 'shared'), { recursive: true })
    writeFileSync(join(dataDir, 'shared', 'memory-proposals.json'), 'not json')
    saveMemoryProposals(dataDir, [])
    expect(loadMemoryProposals(dataDir).kind).toBe('ok')
    expect(readdirSync(join(dataDir, 'shared')).filter(name => name.startsWith('memory-proposals.json.corrupt-'))).toHaveLength(1)
  })
})
