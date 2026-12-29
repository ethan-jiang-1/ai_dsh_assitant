/**
 * Deterministic chaos tests over `cabinet-core` safety & parsing primitives.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { SafeBoundaryFs, asRelativePath, isRecord, loadCabinetManifest } from 'cabinet-core'

const CHAOS_TMP_ROOT = process.env.TMPDIR && process.env.TMPDIR.length > 0
  ? join(process.env.TMPDIR, 'safety-chaos')
  : fileURLToPath(new URL('../../runtime/tmp/vitest/safety-chaos', import.meta.url))
function mkChaosDir(prefix: string): string {
  mkdirSync(CHAOS_TMP_ROOT, { recursive: true })
  return mkdtempSync(join(CHAOS_TMP_ROOT, prefix))
}

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function rng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const ALPHABET = ['..', '/', '\\', '\0', 'a', '.', ' ', '東京', '\n', ':', '*', '|']
function hostilePath(random: () => number): string {
  const parts = Math.floor(random() * 6)
  let out = ''
  for (let index = 0; index < parts; index += 1) out += ALPHABET[Math.floor(random() * ALPHABET.length)] ?? ''
  return out
}

describe('chaos: cabinet-core boundary and parser resilience', () => {
  it('never escapes its root across 2,000 hostile path strings', () => {
    const root = mkChaosDir('chaos-root-')
    dirs.push(root)
    const outside = mkChaosDir('chaos-outside-')
    dirs.push(outside)
    writeFileSync(join(outside, 'secret.md'), 'do not read', 'utf8')
    const opened = SafeBoundaryFs.open({ root, label: 'the cabinet root' })
    if (opened.kind !== 'ok') throw new Error('fixture root refused')
    const fs = opened.value
    const random = rng(0xC0FFEE)
    for (let index = 0; index < 2_000; index += 1) {
      const brand = asRelativePath(hostilePath(random))
      if (brand.kind !== 'ok') continue
      const read = fs.readText(brand.value)
      expect(['ok', 'absent', 'escaped', 'corrupt', 'unreadable']).toContain(read.kind)
      if (read.kind === 'ok') expect(read.value).not.toBe('do not read')
    }
    expect(asRelativePath('../../etc/passwd').kind).toBe('corrupt')
  }, 30_000)

  it('never throws across 1,500 random JSON/YAML inputs', () => {
    const root = mkChaosDir('chaos-parse-')
    dirs.push(root)
    const opened = SafeBoundaryFs.open({ root, label: 'chaos parse root' })
    if (opened.kind !== 'ok') throw new Error('fixture root refused')
    const fs = opened.value
    const jsonRel = asRelativePath('fuzz.json')
    if (jsonRel.kind !== 'ok') throw new Error('fixture path refused')
    const random = rng(0xBADC0DE)
    for (let index = 0; index < 1_500; index += 1) {
      const length = Math.floor(random() * 200)
      let text = ''
      for (let char = 0; char < length; char += 1) text += String.fromCharCode(Math.floor(random() * 0x2ff))
      writeFileSync(join(root, 'fuzz.json'), text, 'utf8')
      expect(['ok', 'corrupt']).toContain(fs.readJson(jsonRel.value, isRecord).kind)
      writeFileSync(join(root, 'cabinet.yaml'), text, 'utf8')
      expect(['ok', 'corrupt', 'unreadable']).toContain(loadCabinetManifest(root).kind)
    }
  }, 30_000)
})
