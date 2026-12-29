/**
 * Human blind-review packet exporter (`--export-blind-pairs`):
 *
 * Pairs baseline and candidate transcripts case-by-case, randomly flips `(A, B)` side order
 * deterministically from `seed`, strips model/arm provenance from the Markdown packet, and writes
 * a sealed sibling `.key.json` so reviewers never know which side is baseline vs candidate.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface BlindPairTranscript {
  readonly caseId: string
  readonly prompt?: string
  readonly response: string
}

export interface BlindPairKeyEntry {
  readonly pairId: string
  readonly caseId: string
  readonly sideA: 'baseline' | 'candidate'
  readonly sideB: 'baseline' | 'candidate'
}

export interface BlindPairsExportResult {
  readonly markdownPath: string
  readonly keyPath: string
  readonly pairCount: number
  readonly key: readonly BlindPairKeyEntry[]
}

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Load first-trial final responses keyed by `caseId` from a `.transcripts.jsonl` sidecar.
 */
export function loadTranscriptResponsesByCase(jsonlPath: string): Map<string, string> {
  const raw = readFileSync(jsonlPath, 'utf8')
  const map = new Map<string, string>()
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const parsed = JSON.parse(trimmed) as {
      readonly caseId?: unknown
      readonly trace?: { readonly finalResponse?: unknown }
    }
    if (typeof parsed.caseId !== 'string' || map.has(parsed.caseId)) continue
    const text = typeof parsed.trace?.finalResponse === 'string' ? parsed.trace.finalResponse : ''
    map.set(parsed.caseId, text)
  }
  return map
}

/**
 * Export scrubbed side-by-side Markdown blind review packet + sealed `.key.json`.
 */
export function exportBlindPairsMarkdown(input: {
  readonly baseline: readonly BlindPairTranscript[]
  readonly candidate: readonly BlindPairTranscript[]
  readonly seed: number
  readonly markdownPath: string
  readonly keyPath?: string
}): BlindPairsExportResult {
  const keyPath = input.keyPath ?? `${input.markdownPath}.key.json`
  const candByCase = new Map(input.candidate.map(item => [item.caseId, item]))
  const rand = mulberry32(input.seed)

  const key: BlindPairKeyEntry[] = []
  const sections: string[] = [
    '# Blind Side-by-Side Review Packet',
    '',
    '> Each pair assigns Response A and Response B in randomized order. Record your verdict before opening the sibling `.key.json`.',
    '',
  ]

  let pairNum = 0
  for (const base of input.baseline) {
    const cand = candByCase.get(base.caseId)
    if (cand === undefined) continue
    pairNum += 1
    const pairId = `P-${String(pairNum).padStart(3, '0')}`
    const flip = rand() >= 0.5
    const sideA: 'baseline' | 'candidate' = flip ? 'candidate' : 'baseline'
    const sideB: 'baseline' | 'candidate' = flip ? 'baseline' : 'candidate'
    const textA = flip ? cand.response : base.response
    const textB = flip ? base.response : cand.response
    const promptText = base.prompt ?? cand.prompt ?? '(see case prompt)'

    key.push({ pairId, caseId: base.caseId, sideA, sideB })
    sections.push(
      `## ${pairId}`,
      '',
      '### Prompt',
      '',
      promptText.trim() === '' ? '(empty)' : promptText.trim(),
      '',
      '### Response A',
      '',
      textA.trim() === '' ? '(empty)' : textA.trim(),
      '',
      '### Response B',
      '',
      textB.trim() === '' ? '(empty)' : textB.trim(),
      '',
      '### Human Verdict',
      '',
      '- [ ] A better',
      '- [ ] B better',
      '- [ ] Tie / Equivalent',
      '- Notes:',
      '',
      '---',
      '',
    )
  }

  mkdirSync(dirname(input.markdownPath), { recursive: true })
  mkdirSync(dirname(keyPath), { recursive: true })
  writeFileSync(input.markdownPath, `${sections.join('\n')}\n`, 'utf8')
  writeFileSync(keyPath, `${JSON.stringify({ seed: input.seed, pairs: key }, null, 2)}\n`, 'utf8')
  return {
    markdownPath: input.markdownPath,
    keyPath,
    pairCount: key.length,
    key,
  }
}
