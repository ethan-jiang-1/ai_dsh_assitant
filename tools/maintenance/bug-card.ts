/**
 * Shared frontmatter parsing for bug cards.
 *
 * Two tools need to read the same `classes:` field — `mistake:classes` audits the registry against
 * every card, `backlog:close-bug` refuses to close a card that never declared one. Keeping the
 * parser in one place is what stops the two from drifting into disagreeing about what a card says.
 */

/** The explicit escape hatch: a card that genuinely does not fit any registered class. */
export const UNCLASSIFIED = '未归类'

/** The leading `---` block of a Markdown card, or undefined when there is none. */
export function frontmatterBlock(text: string): string | undefined {
  return /^---\n([\s\S]*?)\n---\n/u.exec(text)?.[1]
}

/**
 * Frontmatter `classes: [M4, M8]` (or a bare comma list), as trimmed ids.
 * Returns undefined when the field is absent, and `[]` when it is present but empty — the two
 * mean different things to a caller: "never declared" versus "declared nothing".
 */
export function cardClasses(text: string): string[] | undefined {
  const frontmatter = frontmatterBlock(text)
  if (frontmatter === undefined) return undefined
  const line = /^classes:\s*(.+)$/mu.exec(frontmatter)?.[1]
  if (line === undefined) return undefined
  const inline = /^\[(.*)\]$/u.exec(line.trim())
  const body = inline !== null ? inline[1]! : line
  return body
    .split(',')
    .map(part => part.trim().replace(/^['"]|['"]$/gu, ''))
    .filter(part => part !== '')
}
