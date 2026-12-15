/**
 * Pure client-safe parser & topic grouper for Markdown memory files (`USER.md`, `shared/MEMORY.md`,
 * and per-seat `MEMORY.md`). Zero Node built-in or core runtime imports so it compiles cleanly into
 * the browser bundle.
 */

export interface ParsedMemoryEntry {
  readonly lineIndex: number
  readonly rawText: string
  readonly text: string
  readonly displayBody: string
  readonly topic?: string
  readonly inlineQuote?: string
  readonly inlineSynthesis?: string
}

export type MemoryDisplayBlock =
  | { readonly kind: 'group'; readonly topic: string; readonly items: readonly ParsedMemoryEntry[] }
  | { readonly kind: 'item'; readonly item: ParsedMemoryEntry }

const BULLET_LINE_RE = /^\s*[-*•]\s+/u
const TOPIC_HEADING_RE = /^(?:\*\*([^*:：]{2,40})\*\*|([^\s*:：/]{2,24}))\s*[:：]\s*(.+)$/u
const INLINE_PROV_SPLIT_RE = /\s+[｜|]\s+(?=(?:原话|引申|Quote|Synthesis)\s*[:：])/u

const SEED_PLACEHOLDER_SET = new Set([
  '（当前无记录）',
  '(当前无记录)',
  '（首次对话或随时手动补充你当前最关心的 1–3 件大事）',
  '首次对话或随时手动补充你当前最关心的 1–3 件大事',
])

const SEED_FOCUS_RE = /^\*\*当前阶段重点\*\*\s*[:：]\s*（?首次对话或随时手动补充/u

function isClientSeedPlaceholder(rawText: string): boolean {
  const norm = rawText.replace(/\s+/gu, ' ').trim()
  if (norm === '' || SEED_PLACEHOLDER_SET.has(norm)) return true
  return SEED_FOCUS_RE.test(norm)
}

function splitInlineProvenance(rawText: string): {
  readonly text: string
  readonly inlineQuote?: string
  readonly inlineSynthesis?: string
} {
  const parts = rawText.split(INLINE_PROV_SPLIT_RE)
  const text = (parts[0] ?? rawText).trim()
  let inlineQuote: string | undefined
  let inlineSynthesis: string | undefined
  for (let i = 1; i < parts.length; i += 1) {
    const seg = (parts[i] ?? '').trim()
    const qm = /^(?:原话|Quote)\s*[:：]\s*(.+)$/u.exec(seg)
    if (qm?.[1] != null) {
      inlineQuote = qm[1].replace(/^「|」$/gu, '').trim()
      continue
    }
    const sm = /^(?:引申|Synthesis)\s*[:：]\s*(.+)$/u.exec(seg)
    if (sm?.[1] != null) {
      inlineSynthesis = sm[1].trim()
    }
  }
  return {
    text: text === '' ? rawText.trim() : text,
    ...(inlineQuote != null && inlineQuote !== '' ? { inlineQuote } : {}),
    ...(inlineSynthesis != null && inlineSynthesis !== '' ? { inlineSynthesis } : {}),
  }
}

function extractTopicAndBody(text: string): { readonly topic?: string; readonly displayBody: string } {
  if (/^[a-z]+:\/\//iu.test(text)) return { displayBody: text }
  const match = TOPIC_HEADING_RE.exec(text)
  if (match == null) return { displayBody: text }
  const label = (match[1] ?? match[2] ?? '').trim()
  const rest = (match[3] ?? '').trim()
  if (label === '' || rest === '' || /^(?:https?|ftp|file)$/iu.test(label)) {
    return { displayBody: text }
  }
  return { topic: label, displayBody: rest }
}

/** Parse bullet lines from a Markdown memory file, dropping factory placeholders and stripping inline provenance tags. */
export function parseMemoryEntries(raw?: string): readonly ParsedMemoryEntry[] {
  const out: ParsedMemoryEntry[] = []
  ;(raw ?? '').split(/\r?\n/u).forEach((line, lineIndex) => {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('>')) return
    if (!BULLET_LINE_RE.test(trimmed)) return
    const rawText = trimmed.replace(BULLET_LINE_RE, '').trim()
    if (isClientSeedPlaceholder(rawText)) return
    const { text, inlineQuote, inlineSynthesis } = splitInlineProvenance(rawText)
    if (isClientSeedPlaceholder(text)) return
    const { topic, displayBody } = extractTopicAndBody(text)
    out.push({
      lineIndex,
      rawText,
      text,
      displayBody,
      ...(topic != null ? { topic } : {}),
      ...(inlineQuote != null ? { inlineQuote } : {}),
      ...(inlineSynthesis != null ? { inlineSynthesis } : {}),
    })
  })
  return out
}

/**
 * Group entries by topic only when a topic contains >= 2 bullets; singleton topics and unheaded
 * bullets stay flat in original order so zero 1-item collapsible accordions ever appear.
 */
export function groupMemoryEntries(entries: readonly ParsedMemoryEntry[]): readonly MemoryDisplayBlock[] {
  const topicBuckets = new Map<string, ParsedMemoryEntry[]>()
  for (const entry of entries) {
    if (entry.topic == null) continue
    const list = topicBuckets.get(entry.topic)
    if (list != null) list.push(entry)
    else topicBuckets.set(entry.topic, [entry])
  }

  const emittedGroups = new Set<string>()
  const blocks: MemoryDisplayBlock[] = []
  for (const entry of entries) {
    if (entry.topic != null) {
      const bucket = topicBuckets.get(entry.topic)
      if (bucket != null && bucket.length >= 2) {
        if (!emittedGroups.has(entry.topic)) {
          emittedGroups.add(entry.topic)
          blocks.push({ kind: 'group', topic: entry.topic, items: bucket })
        }
        continue
      }
    }
    blocks.push({ kind: 'item', item: entry })
  }
  return blocks
}

/** Format ISO/date timestamp compactly as `MM/DD` (or `HH:mm` fallback). */
export function formatShortDate(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
}
