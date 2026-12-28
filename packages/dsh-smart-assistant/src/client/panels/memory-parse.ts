/**
 * Pure client-safe parser & topic grouper for Markdown memory files (`USER.md`, `shared/MEMORY.md`,
 * and per-seat `MEMORY.md`). Zero Node built-in or core runtime imports so it compiles cleanly into
 * the browser bundle.
 */
import { closesMarkdownFence, openMarkdownFence, type MarkdownFence } from '../../shared/markdown-scan.ts'
import {
  isSeedMemoryPlaceholder,
  MEMORY_BULLET_LINE_RE,
  splitMemoryHeadingAndBody,
  splitMemoryInlineProvenance,
} from '../../shared/memory-markdown.ts'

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

/** Parse bullet lines from a Markdown memory file, ignoring code fences, tracking nesting, and stripping inline provenance tags. */
export function parseMemoryEntries(raw?: string): readonly ParsedMemoryEntry[] {
  const out: ParsedMemoryEntry[] = []
  const fencedBulletKeys = new Set<string>()
  const parentStack: Array<{ readonly width: number; readonly label: string }> = []
  let fence: MarkdownFence | undefined
  ;(raw ?? '').split(/\r?\n/u).forEach((line, lineIndex) => {
    if (fence != null) {
      if (closesMarkdownFence(line, fence)) {
        fence = undefined
        return
      }
      const fencedTrimmed = line.trim()
      if (MEMORY_BULLET_LINE_RE.test(fencedTrimmed)) {
        const key = normalizeEntryKey(fencedTrimmed.replace(MEMORY_BULLET_LINE_RE, ''))
        if (key !== '') fencedBulletKeys.add(key)
      }
      return
    }
    const opened = openMarkdownFence(line)
    if (opened !== undefined) {
      fence = opened
      return
    }
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('>')) return
    if (!MEMORY_BULLET_LINE_RE.test(trimmed)) return
    const indentMatch = /^(\s*)/u.exec(line)
    const indent = indentMatch?.[1] ?? ''
    const width = visualIndent(indent)
    while (parentStack.length > 0 && (parentStack.at(-1)?.width ?? 0) >= width) {
      parentStack.pop()
    }
    const parentPath = parentStack.map(p => p.label)
    const rawText = trimmed.replace(MEMORY_BULLET_LINE_RE, '').trim()
    if (isSeedMemoryPlaceholder(rawText)) return
    const { text, inlineQuote, inlineSynthesis } = splitMemoryInlineProvenance(rawText)
    if (isSeedMemoryPlaceholder(text)) return
    const { topic, displayBody } = splitMemoryHeadingAndBody(text)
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
