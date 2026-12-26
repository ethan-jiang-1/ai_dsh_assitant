/**
 * Delivery-contract state of a deliverable bundle (BUG-109): does the work declare itself
 * final, or does it still sit at `draft` / `for review` waiting for the principal?
 *
 * Pure text parsing over the bundle's own self-declaration plus pure path normalization for
 * tool-event paths — zero DSH imports, zero filesystem access.
 *
 * @module src/core/roster/deliverable-contract
 */
import { parse as parseYaml } from 'yaml'
import { scanMarkdownLines } from '../verify/markdown-scan.ts'
import { DELIVERABLES_ROOT } from '../verify/reader.ts'
import type { DeliverableContractState } from '../types.ts'

export type { DeliverableContractState } from '../types.ts'

type FrontmatterContractStatus = DeliverableContractState | 'superseded'

const FRONTMATTER_BLOCK_RE = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/u

/**
 * Leading YAML frontmatter `status:` parser (M2-A): takes precedence over free-text heuristics
 * when set to one of the four structured contract states (`draft | review | confirmed | superseded`).
 */
function parseFrontmatterStatus(text: string): FrontmatterContractStatus | undefined {
  const match = FRONTMATTER_BLOCK_RE.exec(text)
  if (match?.[1] === undefined) return undefined
  let parsed: unknown
  try {
    parsed = parseYaml(match[1])
  } catch {
    return undefined
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
  const raw = (parsed as Record<string, unknown>).status
  if (typeof raw !== 'string') return undefined
  const norm = raw.trim().toLowerCase()
  if (norm === 'draft' || norm === 'review' || norm === 'confirmed' || norm === 'superseded') {
    return norm
  }
  return undefined
}

/** Explicit declaration line, e.g. `**状态**：已定稿` or `Status: for review`. */
const STATE_LINE_RE = /(?:^|\n)[ \t>*_-]*(?:\*\*|__)?(?:交付状态|状态|status)(?:\*\*|__)?[ \t]*[:：][ \t]*([^\n]{1,90})/iu
const CLOSED_STATE_RE = new RegExp(
  [
    String.raw`(?<![\p{L}])(?:archived|superseded|obsolete|void(?:ed)?|closed|cancell?ed)(?![\p{L}])`,
    String.raw`|已关档|关档|已作废|作废|已取代|废弃|不再推进|不再执行`,
  ].join(''),
  'iu',
)
const CLOSED_BANNER_RE = /⛔[^\n]{0,30}(?:关档|作废|不再执行|不再推进)|本(?:方案|文件|文档|包|版本)[ \t]*(?:已)?(?:整体作废|已作废|作废|已关档|不再执行|不再推进|已被[^\n]{0,16}取代)/iu
const CONFIRMED_RE = /(?<![\p{L}])(?:confirmed|approved|finali[sz]ed|final|delivered)(?![\p{L}])|已(?:定稿|确认|拍板|批准)|定稿|终稿/iu
const EXPLICIT_REVIEW_RE = new RegExp(
  [
    String.raw`(?<![\p{L}])(?:for[ \t]+review|in[ \t]+review|review)(?![\p{L}])`,
    String.raw`|待(?:主人|你|您)?[ \t]*(?:拍板|确认|审阅|审批|核定|回填)`,
    String.raw`|待回填|待补充|待核定|未定稿|草案|草稿|(?<![\p{L}])draft(?![\p{L}])`,
  ].join(''),
  'iu',
)
const BODY_REVIEW_RE = new RegExp(
  [
    String.raw`(?<![\p{L}])(?:for[ \t]+review|in[ \t]+review)(?![\p{L}])`,
    String.raw`|待(?:主人|你|您)?[ \t]*(?:拍板|确认|审阅|审批|核定|回填)`,
    String.raw`|待回填|待补充|待核定|未定稿|草案|草稿|(?<![\p{L}])draft(?![\p{L}])`,
  ].join(''),
  'iu',
)
const NEGATED_OR_HISTORICAL_DRAFT_RE = new RegExp(
  [
    String.raw`非(?:[ \t]*(?:draft|草稿|草案))+|不是(?:[ \t]*(?:draft|草稿|草案))+`,
    String.raw`|(?<![\p{L}])not[ \t]+(?:a[ \t]+)?draft(?![\p{L}])`,
    String.raw`|(?:从|由)(?:[ \t]*(?:draft|草稿|草案))+[ \t]*(?:阶段)?[ \t]*(?:升级|转为|变为|改为)`,
    String.raw`|(?<![\p{L}])from[ \t]+draft[ \t]+to[ \t]+(?:confirmed|final)(?![\p{L}])`,
  ].join(''),
  'giu',
)

/**
 * BUG-815: a terminal word with a negation / pending / question cue (`未作废`, `待定稿`,
 * `是否作废`, `not final`, `to be confirmed`) is not a terminal self-declaration.
 */
const NEGATED_TERMINAL_CN_RE = new RegExp(
  String.raw`(?:未|非|待|尚未|还未|是否|有待|不是|并非|暂未|暂不|不予|没有|没)[ \t]*[^\n，。；;、,.:：()（）]{0,4}?(?:已(?:定稿|确认|拍板|批准)|定稿|终稿|已关档|关档|已作废|作废|已取代|废弃|不再推进|不再执行)`,
  'gu',
)
const NEGATED_TERMINAL_EN_RE = new RegExp(
  [
    String.raw`(?<![\p{L}])(?:not|never)[ \t]+(?:yet[ \t]+)?(?:confirmed|approved|finali[sz]ed|final|delivered|closed|void(?:ed)?|cancell?ed)(?![\p{L}])`,
    String.raw`|(?<![\p{L}])(?:unconfirmed|unapproved|unfinali[sz]ed|undelivered|unclosed)(?![\p{L}])`,
    String.raw`|(?<![\p{L}])(?:pending|awaiting|to[ \t]+be|tbd)[ \t]+(?:confirm(?:ation|ed)?|approv(?:al|ed)?|finali[sz](?:ation|ed)?|final|deliver(?:y|ed)?|clos(?:e|ed|ure)?|void(?:ed)?|cancel(?:led|ed)?)(?![\p{L}])`,
  ].join(''),
  'giu',
)

function stripNegatedTerminalMarkers(text: string): string {
  return text.replace(NEGATED_TERMINAL_CN_RE, ' ').replace(NEGATED_TERMINAL_EN_RE, ' ')
}

/**
 * Strip a leading YAML frontmatter block when falling back to prose scanning ONLY if the block
 * carries no legacy classifiable state line (like `---\n状态：草稿\n---`). This keeps header
 * banners beneath `---\ntitle: Q4\n---` inside `header` and prevents malformed/unknown YAML
 * `status:` lines from shadowing a body `状态：` line, without breaking legacy Chinese blocks.
 */
function textForProseFallback(text: string): string {
  const match = FRONTMATTER_BLOCK_RE.exec(text)
  if (match === null) return text
  const fmBody = match[1] ?? ''
  const line = STATE_LINE_RE.exec(fmBody)?.[1]
  if (line !== undefined) {
    if (CLOSED_STATE_RE.test(stripNegatedTerminalMarkers(line)) || classifySnippet(line, true) !== undefined) {
      return text
    }
  }
  return text.slice(match[0].length)
}

function extractUnfencedText(text: string): { readonly full: string; readonly header: string } {
  const unfenced: string[] = []
  const header: string[] = []
  let pastHeader = false
  let seenContent = false
  for (const entry of scanMarkdownLines(textForProseFallback(text))) {
    if (entry.inFence) continue
    unfenced.push(entry.raw)
    if (!pastHeader) {
      if (seenContent && /^#{1,6}\s+/u.test(entry.trimmed)) pastHeader = true
      else {
        header.push(entry.raw)
        if (entry.trimmed !== '') seenContent = true
      }
    }
  }
  return { full: unfenced.join('\n'), header: header.join('\n') }
}

/**
 * BUG-452 / BUG-982: True when a deliverable explicitly declares itself closed, archived, voided,
 * or superseded (on its header `状态:` line or via a header-level self-voiding banner outside
 * fenced code blocks). An explicit `draft`/`review` header declaration is never overridden by a
 * void banner in body prose or historical notes, and a body `状态：草稿` line never suppresses a
 * header void banner.
 */
export function isDeliverableClosedOrVoid(text: string): boolean {
  if (text.trim() === '') return false
  const fmStatus = parseFrontmatterStatus(text)
  if (fmStatus !== undefined) return fmStatus === 'superseded'
  const { full, header } = extractUnfencedText(text)
  const headerExplicit = STATE_LINE_RE.exec(header)?.[1]
  if (headerExplicit !== undefined) {
    if (CLOSED_STATE_RE.test(stripNegatedTerminalMarkers(headerExplicit))) return true
    const explicitState = classifySnippet(headerExplicit, true)
    if (explicitState === 'draft' || explicitState === 'review') return false
  }
  // BUG-1083: an explicit `状态:` line in the body (e.g. under `## 状态`) is the same terminal
  // declaration. The earliest state line wins; banners stay header-scoped (BUG-982).
  const explicit = STATE_LINE_RE.exec(full)?.[1]
  if (explicit !== undefined && CLOSED_STATE_RE.test(stripNegatedTerminalMarkers(explicit))) return true
  return CLOSED_BANNER_RE.test(header)
}

function classifySnippet(text: string, allowBareReviewWord: boolean): DeliverableContractState | undefined {
  const sanitized = text.replace(NEGATED_OR_HISTORICAL_DRAFT_RE, ' ')
  const withoutNegatedTerminal = stripNegatedTerminalMarkers(sanitized)
  const pattern = allowBareReviewWord ? EXPLICIT_REVIEW_RE : BODY_REVIEW_RE
  if (pattern.test(sanitized)) {
    const isReview = allowBareReviewWord
      ? /(?<![\p{L}])(?:for[ \t]+review|in[ \t]+review|review)(?![\p{L}])|待(?:主人|你|您)?[ \t]*(?:拍板|确认|审阅|审批)/iu.test(sanitized)
      : /(?<![\p{L}])(?:for[ \t]+review|in[ \t]+review)(?![\p{L}])|待(?:主人|你|您)?[ \t]*(?:拍板|确认|审阅|审批)/iu.test(sanitized)
    return isReview ? 'review' : 'draft'
  }
  if (CONFIRMED_RE.test(withoutNegatedTerminal)) return 'confirmed'
  // A negated/pending terminal marker (`待定稿`, `未关档`, `not final`) still declares the
  // deliverable is NOT final — classify it conservatively as review instead of `undefined`.
  if (withoutNegatedTerminal !== sanitized) return 'review'
  return undefined
}

/**
 * Classify one deliverable text. A closed/voided declaration wins first (terminal), then an
 * explicit `状态/status` line; otherwise the whole text is scanned. `draft` markers beat
 * `confirmed` markers (never claim delivery on a mixed file).
 */
export function classifyDeliverableText(text: string): DeliverableContractState | undefined {
  if (text.trim() === '') return undefined
  const fmStatus = parseFrontmatterStatus(text)
  if (fmStatus !== undefined) return fmStatus === 'superseded' ? 'confirmed' : fmStatus
  if (isDeliverableClosedOrVoid(text)) return 'confirmed'
  const { full } = extractUnfencedText(text)
  const explicit = STATE_LINE_RE.exec(full)?.[1]
  if (explicit !== undefined) {
    const fromLine = classifySnippet(explicit, true)
    if (fromLine !== undefined) return fromLine
  }
  return classifySnippet(full, false)
}

/**
 * Classify a bundle from its texts (README first, then the primary document). The most
 * conservative declaration wins: any `draft`/`review` declaration makes the whole bundle
 * non-final, because the principal must not be told「已交付」while one part still asks for a verdict.
 */
export function classifyDeliverableTexts(texts: readonly string[]): DeliverableContractState | undefined {
  let confirmed = false
  for (const text of texts) {
    const state = classifyDeliverableText(text)
    if (state === 'draft' || state === 'review') return state
    if (state === 'confirmed') confirmed = true
  }
  return confirmed ? 'confirmed' : undefined
}

const MAX_DELIVERABLE_SLUG = 96
const MAX_WALK_NODES = 400
const MAX_WALK_DEPTH = 6
/** BUG-436: a glob is not a deliverable bundle — `deliverables/**` must never bake into a card. */
const GLOB_SEGMENT_RE = /[*?[\]{}]/u

/**
 * Normalize a tool-argument path into a desk-relative `deliverables/<slug>` directory.
 * Absolute paths outside the desk, bare directories, traversal attempts, and glob patterns
 * (`deliverables/**`, `deliverables/*`, `deliverables/[a]`) return `undefined`.
 */
export function toDeskDeliverableDir(candidate: string, deskDir: string): string | undefined {
  const raw = candidate.trim().replace(/^file:\/\//u, '')
  if (raw === '') return undefined
  const withoutQuery = raw.split(/[?#]/u)[0] ?? ''
  if (withoutQuery === '') return undefined
  const desk = deskDir.trim().replace(/\/+$/u, '')
  let rel = withoutQuery.replace(/\\/gu, '/')
  if (desk !== '' && (rel === desk || rel.startsWith(`${desk}/`))) {
    rel = rel === desk ? '' : rel.slice(desk.length + 1)
  } else if (rel.startsWith('/')) {
    return undefined
  }
  rel = rel.replace(/^\.\//u, '').replace(/^\/+/u, '')
  const segments = rel.split('/').filter(segment => segment !== '')
  // BUG-163: a traversal segment anywhere in the path is a refusal, not something to drop later.
  if (segments.some(segment => segment === '..')) return undefined
  // BUG-436: a wildcard segment matches many bundles, never one; refusing here keeps every
  // downstream consumer (matter dirs, dispatch dirs, cards) glob-free by construction.
  if (segments.some(segment => GLOB_SEGMENT_RE.test(segment))) return undefined
  if (segments[0] !== DELIVERABLES_ROOT || segments.length < 2) return undefined
  const slug = segments[1]
  if (slug === undefined || slug === '.' || slug === '..' || slug.length > MAX_DELIVERABLE_SLUG) return undefined
  return `${DELIVERABLES_ROOT}/${slug}`
}

/**
 * Collect desk-relative deliverable directories from a tool's parsed arguments
 * (`present` file paths, `write`/`verify_deliverable` paths, `deliverables/presented` payloads).
 * Walks nested arrays/objects, bounded by depth and node count.
 */
export function collectDeliverableDirs(value: unknown, deskDir: string): readonly string[] {
  const found = new Set<string>()
  let nodes = 0
  const walk = (node: unknown, depth: number): void => {
    if (node === null || node === undefined || nodes >= MAX_WALK_NODES || depth > MAX_WALK_DEPTH) return
    nodes += 1
    if (typeof node === 'string') {
      const dir = toDeskDeliverableDir(node, deskDir)
      if (dir !== undefined) found.add(dir)
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1)
      return
    }
    if (typeof node !== 'object') return
    for (const item of Object.values(node as Record<string, unknown>)) walk(item, depth + 1)
  }
  walk(value, 0)
  return [...found].sort()
}

/**
 * BUG-1021: the only argument fields that can prove a call produced/declared a deliverable.
 * A path that merely appears in a read/glob/grep argument, or inside free text such as
 * `verify_deliverable.workspace` / `figures[].script`, is an input, never ownership evidence.
 */
const DELIVERABLE_TOOL_ARG_FIELDS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  write: [['file_path']],
  edit: [['file_path']],
  verify_deliverable: [['file_path']],
  present: [['files', 'path']],
}

function valuesAtFieldPath(value: unknown, fieldPath: readonly string[]): unknown[] {
  let nodes: unknown[] = [value]
  for (const key of fieldPath) {
    const next: unknown[] = []
    for (const node of nodes) {
      if (Array.isArray(node)) {
        for (const item of node) {
          if (item !== null && typeof item === 'object') next.push((item as Record<string, unknown>)[key])
        }
      } else if (node !== null && typeof node === 'object') {
        next.push((node as Record<string, unknown>)[key])
      }
    }
    nodes = next
  }
  return nodes
}

/**
 * Collect desk-relative deliverable directories from a single `tool/call` argument object,
 * honouring only the tool's producing fields (BUG-1021). Unknown tools yield no attribution.
 */
export function collectDeliverableDirsForToolCall(
  toolName: string,
  value: unknown,
  deskDir: string,
): readonly string[] {
  const fieldPaths = DELIVERABLE_TOOL_ARG_FIELDS[toolName]
  if (fieldPaths === undefined) return []
  const found = new Set<string>()
  for (const fieldPath of fieldPaths) {
    for (const node of valuesAtFieldPath(value, fieldPath)) {
      if (typeof node !== 'string') continue
      const dir = toDeskDeliverableDir(node, deskDir)
      if (dir !== undefined) found.add(dir)
    }
  }
  return [...found].sort()
}
