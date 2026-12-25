/**
 * Pure client-safe parser & topic grouper for Markdown memory files (`USER.md`, `shared/MEMORY.md`,
 * and per-seat `MEMORY.md`). Zero Node built-in or core runtime imports so it compiles cleanly into
 * the browser bundle.
 */

export interface ParsedMemoryEntry {
  readonly lineIndex: number
  readonly indent: string
  readonly rawLine: string
  readonly parentPath: readonly string[]
  readonly rawText: string
  readonly text: string
  readonly displayBody: string
  readonly fencedCollision?: boolean
  readonly topic?: string
  readonly inlineQuote?: string
  readonly inlineSynthesis?: string
}

export type MemoryDisplayBlock =
  | { readonly kind: 'group'; readonly topic: string; readonly items: readonly ParsedMemoryEntry[] }
  | { readonly kind: 'item'; readonly item: ParsedMemoryEntry }

const BULLET_LINE_RE = /^\s*[-*•]\s+/u
const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})(.*)$/u
const FENCE_CLOSE_RE = /^[ ]{0,3}(`{3,}|~{3,})\s*$/u

const visualIndent = (indent: string): number => indent.replace(/\t/gu, '  ').length
const normalizeEntryKey = (rawText: string): string => rawText.replace(/\s+/gu, ' ').trim().toLowerCase()

/**
 * Returns `false` for indented nested bullets (host `targetLine` trims and rewrite drops indent),
 * bullets colliding with a bullet inside a fenced code block, or entries whose normalized text
 * collides with another parsed bullet (ambiguous first-match).
 */
export function isMemoryEntryInlineEditable(
  entry: ParsedMemoryEntry,
  allEntries: readonly ParsedMemoryEntry[],
): boolean {
  if (entry.indent.length > 0 || entry.fencedCollision === true) return false
  const key = normalizeEntryKey(entry.rawText)
  if (key === '') return false
  let count = 0
  for (const item of allEntries) {
    if (normalizeEntryKey(item.rawText) === key) {
      count += 1
      if (count > 1) return false
    }
  }
  return true
}
export interface InlineEditAnchor {
  readonly lineIndex: number
  readonly rawText: string
  readonly rawTarget: string
}

/**
 * Re-anchor an open inline edit after the memory file changed on disk (BUG-1034).
 * Prefers the uniquely matching original bullet text (the entry moved); otherwise falls back to
 * the bullet now occupying the same line index (the entry was rewritten in place). Returns
 * `undefined` when neither is still an inline-editable bullet.
 */
export function findInlineEditAnchor(
  content: string,
  edit: { readonly lineIndex: number; readonly original: string },
): InlineEditAnchor | undefined {
  const entries = parseMemoryEntries(content)
  const key = normalizeEntryKey(edit.original)
  const byText = key === '' ? [] : entries.filter(e => normalizeEntryKey(e.rawText) === key)
  const sameLine = entries.find(e => e.lineIndex === edit.lineIndex)
  const match = byText.length === 1 ? byText[0] : byText.length === 0 ? sameLine : undefined
  if (match == null || !isMemoryEntryInlineEditable(match, entries)) return undefined
  return { lineIndex: match.lineIndex, rawText: match.rawText, rawTarget: `- ${match.rawText}` }
}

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

/** Parse bullet lines from a Markdown memory file, ignoring code fences, tracking nesting, and stripping inline provenance tags. */
export function parseMemoryEntries(raw?: string): readonly ParsedMemoryEntry[] {
  const out: ParsedMemoryEntry[] = []
  const fencedBulletKeys = new Set<string>()
  const parentStack: Array<{ readonly width: number; readonly label: string }> = []
  let fence: { readonly char: '`' | '~'; readonly len: number } | undefined
  ;(raw ?? '').split(/\r?\n/u).forEach((line, lineIndex) => {
    if (fence != null) {
      const close = FENCE_CLOSE_RE.exec(line)
      if (close?.[1] != null && close[1][0] === fence.char && close[1].length >= fence.len) {
        fence = undefined
        return
      }
      const fencedTrimmed = line.trim()
      if (BULLET_LINE_RE.test(fencedTrimmed)) {
        const key = normalizeEntryKey(fencedTrimmed.replace(BULLET_LINE_RE, ''))
        if (key !== '') fencedBulletKeys.add(key)
      }
      return
    }
    const open = FENCE_OPEN_RE.exec(line)
    if (open?.[1] != null) {
      const marker = open[1]
      const info = open[2] ?? ''
      if (marker[0] !== '`' || !info.includes('`')) {
        fence = { char: marker[0] as '`' | '~', len: marker.length }
        return
      }
    }
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('>')) return
    if (!BULLET_LINE_RE.test(trimmed)) return
    const indentMatch = /^(\s*)/u.exec(line)
    const indent = indentMatch?.[1] ?? ''
    const width = visualIndent(indent)
    while (parentStack.length > 0 && (parentStack.at(-1)?.width ?? 0) >= width) {
      parentStack.pop()
    }
    const parentPath = parentStack.map(p => p.label)
    const rawText = trimmed.replace(BULLET_LINE_RE, '').trim()
    if (isClientSeedPlaceholder(rawText)) return
    const { text, inlineQuote, inlineSynthesis } = splitInlineProvenance(rawText)
    if (isClientSeedPlaceholder(text)) return
    const { topic, displayBody } = extractTopicAndBody(text)
    out.push({
      lineIndex,
      indent,
      rawLine: line,
      parentPath,
      rawText,
      text,
      displayBody,
      ...(topic != null ? { topic } : {}),
      ...(inlineQuote != null ? { inlineQuote } : {}),
      ...(inlineSynthesis != null ? { inlineSynthesis } : {}),
    })
    parentStack.push({ width, label: text })
  })
  if (fencedBulletKeys.size === 0) return out
  return out.map(entry => (
    fencedBulletKeys.has(normalizeEntryKey(entry.rawText))
      ? { ...entry, fencedCollision: true }
      : entry
  ))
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
