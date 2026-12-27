/**
 * Zero-dependency lexical memory recall with CJK 2-gram segmentation (B6).
 *
 * Scores advisor topic files (`advisors/<seatId>/topics/*.md`) by weighted matches:
 * `label (×4) / summary (×2) / content (×1)`, and renders SUMMARY LINES ONLY — never dumps
 * full topic file bodies into the system prompt.
 *
 * @module src/core/brain/recall
 */
import { openExistingBoundaryOrAbsent } from '../safety/fs.ts'
import { asRelativePath } from '../safety/paths.ts'

export interface TopicEntry {
  readonly id: string
  readonly path: string
  readonly label: string
  readonly summary: string
  readonly content: string
}

export interface TopicRecallHit {
  readonly entry: TopicEntry
  readonly score: number
}

// Round-2 BUG-733: one shared ideograph class (CJK Ext-A + Unified + Compatibility) for both the
// tokenizer and the CJK query probe — they used to disagree, so Ext-A / compat single-char queries
// passed `queryHasCjk` but tokenized to nothing and scored 0.
const CJK_RUN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/gu
const CJK_QUERY_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u
const LATIN_WORD_RE = /[a-z0-9][a-z0-9_-]{1,}/giu
const QUERY_PHRASE_SPLIT_RE = /[\s,，、；;]+/u

/**
 * Extract ordered, TF-preserving lexical token stream (WITHOUT deduplication) for full-text BM25
 * indexing (BUG-443):
 * - ASCII/alphanumeric words (>= 2 chars, lowercased)
 * - Continuous CJK runs split into overlapping 2-grams (plus single-char fallback for 1-char runs)
 */
export function tokenizeLexicalStream(text: string): readonly string[] {
  const tokens: string[] = []
  for (const match of text.matchAll(LATIN_WORD_RE)) {
    tokens.push(match[0].toLowerCase())
  }
  for (const match of text.matchAll(CJK_RUN_RE)) {
    const run = match[0]
    if (run.length === 1) {
      tokens.push(run)
    } else {
      for (let i = 0; i < run.length - 1; i += 1) {
        tokens.push(run.slice(i, i + 2))
      }
    }
  }
  return tokens
}

/**
 * Extract unique lexical query terms:
 * - ASCII/alphanumeric words (>= 2 chars, lowercased)
 * - Continuous CJK runs split into overlapping 2-grams (plus single-char fallback for 1-char runs)
 */
export function tokenizeLexical(text: string): readonly string[] {
  return [...new Set(tokenizeLexicalStream(text))]
}

/** Return true when `text` contains any CJK Unified Ideograph character. */
export function queryHasCjk(text: string): boolean {
  return CJK_QUERY_RE.test(text)
}

function extractQueryPhrases(query: string): readonly string[] {
  const seen = new Set<string>()
  for (const part of query.trim().toLowerCase().split(QUERY_PHRASE_SPLIT_RE)) {
    if (Array.from(part).length >= 2) seen.add(part)
  }
  return [...seen]
}

function countMatches(haystackLower: string, terms: readonly string[]): number {
  let hits = 0
  for (const term of terms) {
    if (haystackLower.includes(term)) hits += 1
  }
  return hits
}

/**
 * Score `text` against `query` using exact query phrases plus CJK 2-gram / ASCII lexical terms.
 * When no full phrase matches, 3+ term queries require at least 2 matching terms to suppress
 * single-bigram noise.
 */
export function scoreLexicalText(text: string, query: string): number {
  const phrases = extractQueryPhrases(query)
  const terms = tokenizeLexical(query)
  if (phrases.length === 0 && terms.length === 0) return 0
  const lower = text.toLowerCase()
  const phraseHits = countMatches(lower, phrases)
  const termHits = countMatches(lower, terms)
  if (phraseHits === 0) {
    if (terms.length === 0) return 0
    const minTermHits = terms.length <= 2 ? 1 : 2
    if (termHits < minTermHits) return 0
  }
  return phraseHits * 6 + termHits * 2
}

/** Extract a code-point-safe snippet centered around the first matching phrase or lexical term. */
export function extractLexicalSnippet(text: string, query: string, maxChars = 240): string {
  const compact = text.replace(/\s+/gu, ' ').trim()
  if (compact === '') return ''
  const cps = Array.from(compact)
  if (cps.length <= maxChars) return compact
  const phrases = [...extractQueryPhrases(query)].sort((a, b) => b.length - a.length)
  const candidates = [...phrases, ...tokenizeLexical(query)]
  // Round-2 BUG-732: `toLowerCase()` can change length (U+0130 → i + U+0307), so a lowercased
  // index is not a code-point index in the original. Lowercase per code point and keep a map.
  let lower = ''
  const lowerCp: number[] = []
  for (let i = 0; i < cps.length; i += 1) {
    const cp = cps[i]
    if (cp === undefined) continue
    const folded = cp.toLowerCase()
    lower += folded
    for (let k = 0; k < folded.length; k += 1) lowerCp.push(i)
  }
  let matchCp = 0
  for (const candidate of candidates) {
    const idx = lower.indexOf(candidate)
    if (idx >= 0) {
      matchCp = lowerCp[idx] ?? 0
      break
    }
  }
  let start = Math.max(0, matchCp - Math.floor(maxChars / 4))
  const end = Math.min(cps.length, start + maxChars)
  if (end === cps.length) start = Math.max(0, end - maxChars)
  const body = cps.slice(start, end).join('').trim()
  return `${start > 0 ? '…' : ''}${body}${end < cps.length ? '…' : ''}`
}

/** Rank topic entries against `query` using `label(×4) + summary(×2) + content(×1)`. */
export function recallTopics(
  entries: readonly TopicEntry[],
  query: string,
  limit = 5,
): readonly TopicRecallHit[] {
  const terms = tokenizeLexical(query)
  if (terms.length === 0 || limit <= 0) return []
  const hits: TopicRecallHit[] = []
  for (const entry of entries) {
    const score =
      countMatches(entry.label.toLowerCase(), terms) * 4
      + countMatches(entry.summary.toLowerCase(), terms) * 2
      + countMatches(entry.content.toLowerCase(), terms)
    if (score > 0) hits.push({ entry, score })
  }
  hits.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
  return hits.slice(0, limit)
}

/** Render recall hits as concise summary lines ONLY (never injects full content). */
export function renderTopicRecall(hits: readonly TopicRecallHit[]): string {
  if (hits.length === 0) return ''
  return hits
    .map(({ entry }) => `- [${entry.label}](${entry.path}): ${entry.summary}`)
    .join('\n')
}

function parseTopicMeta(fileName: string, relPath: string, raw: string): TopicEntry {
  const id = fileName.replace(/\.md$/iu, '')
  let label = id
  let summary = ''
  const lines = raw.split(/\r?\n/)
  let bodyStart = 0
  if (lines[0]?.trim() === '---') {
    const end = lines.indexOf('---', 1)
    if (end > 0) {
      for (const line of lines.slice(1, end)) {
        const m = /^(label|title|summary)\s*:\s*(.+)$/i.exec(line.trim())
        if (m === null) continue
        const key = (m[1] ?? '').toLowerCase()
        const val = (m[2] ?? '').trim().replace(/^['"]|['"]$/g, '')
        if ((key === 'label' || key === 'title') && val !== '') label = val
        if (key === 'summary' && val !== '') summary = val
      }
      bodyStart = end + 1
    }
  }
  const bodyLines = lines.slice(bodyStart)
  for (const line of bodyLines) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    if (label === id && trimmed.startsWith('#')) {
      label = trimmed.replace(/^#+\s*/, '').trim() || id
      continue
    }
    if (summary === '' && !trimmed.startsWith('#')) {
      // Code points, not UTF-16 units: never split an emoji or surrogate pair (BUG-167).
      summary = Array.from(trimmed).slice(0, 160).join('')
      break
    }
  }
  return {
    id,
    path: relPath,
    label,
    summary: summary || label,
    content: raw,
  }
}

/** Read all Markdown topic files under `<dataDir>/advisors/<seatId>/topics/`. */
export function readAdvisorTopics(dataDir: string, seatId: string): readonly TopicEntry[] {
  const opened = openExistingBoundaryOrAbsent(dataDir, 'cabinet data directory')
  // fail-open-ok: read-only topic listing; empty if dataDir absent/unreadable | owner: cabinet-core | approver: arch | expires: 2027-06-30
  if (opened.kind !== 'ok') return []
  const fs = opened.value
  const topicsRel = asRelativePath(`advisors/${seatId}/topics`)
  if (topicsRel.kind !== 'ok') throw new Error(`invalid advisor topics path: ${topicsRel.reason}`)
  const listedResult = fs.list(topicsRel.value)
  if (listedResult.kind !== 'ok') {
    // fail-open-ok: read-only topic listing; empty on unreadable/escaped | owner: cabinet-core | approver: arch | expires: 2027-06-30
    return []
  }
  const entries: TopicEntry[] = []
  for (const name of listedResult.value) {
    if (!name.endsWith('.md')) continue
    const relStr = `advisors/${seatId}/topics/${name}`
    const rel = asRelativePath(relStr)
    if (rel.kind !== 'ok') continue
    const read = fs.readText(rel.value)
    if (read.kind === 'ok') {
      entries.push(parseTopicMeta(name, relStr, read.value))
    }
  }
  return entries
}
