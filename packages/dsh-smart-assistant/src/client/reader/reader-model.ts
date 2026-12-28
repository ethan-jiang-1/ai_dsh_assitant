/** Pure data transformations for `SourceLinkedReader`. */
import type { DeliverableBundleView, DeliverableFileView, Figure, FigureTotal } from '../../core/types.ts'
import { maskMultilineInlineCodeSpans, scanMarkdownFenceLines } from '../contract/markdown-fence'
import { currentProductLang, tr } from '../contract/i18n'
import { localizeVerifyMetaZh } from '../contract/i18n-labels'
import type {
  V4DraftTableRow,
  V4ReaderFact,
  V4ReaderScriptLine,
  V4ReaderSourceLine,
  V4ReaderVerifyRow,
  V4SourceLinkedReader,
} from './types'

const CITATION_PATH_RE = new RegExp(
  [
    '(?<![@\\w/.-])((?:[\\p{L}\\p{N}_. ()（）%-]+/)+',
    '[\\p{L}\\p{N}_./ ()（）%-]+\\.[A-Za-z][A-Za-z0-9]{0,7}',
    '(?::L\\d+(?:-L?\\d+)?|#[^\\s`"\'<>，。；、]+)?)',
  ].join(''),
  'u',
)
const CITATION_LINE_RE = new RegExp(
  [
    '(?<![@\\w/.-])([\\p{L}\\p{N}_. ()（）%-]+\\.[A-Za-z][A-Za-z0-9]{0,7}',
    '(?::L\\d+(?:-L?\\d+)?|#[^\\s`"\'<>，。；、]+))',
  ].join(''),
  'u',
)
const BARE_PATH_RE = new RegExp(
  [
    '(?<![@\\w/.-])((?:[\\p{L}\\p{N}_.-]+/)+',
    '[\\p{L}\\p{N}_./()-]+\\.[A-Za-z][A-Za-z0-9]{0,7}',
    '(?::L\\d+(?:-L?\\d+)?|#[^\\s`)\\]）"\'<>，。；、]+)?)',
  ].join(''),
  'u',
)
const BARE_LINE_RE = new RegExp(
  [
    '(?<![@\\w/.-])([\\p{L}\\p{N}_.-]+\\.[A-Za-z][A-Za-z0-9]{0,7}',
    '(?::L\\d+(?:-L?\\d+)?|#[^\\s`)\\]）"\'<>，。；、]+))',
  ].join(''),
  'u',
)
const UNSAFE_SCHEME_RE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/iu
const LOCAL_FILE_LINE_RE = /^[^/\\:*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,7}:L\d+(?:-L?\d+)?$/u

const validLocal = (f?: string): string | undefined => {
  const c = f?.trim()
  if (!c || c.includes('..') || c.startsWith('/')) return undefined
  if (UNSAFE_SCHEME_RE.test(c) && !LOCAL_FILE_LINE_RE.test(c)) return undefined
  return c
}
function extractCitation(rawBody: string): string | undefined {
  for (const m of rawBody.matchAll(/`([^`]+)`/gu)) {
    const inline = m[1]
    if (inline == null) continue
    const f = validLocal(CITATION_PATH_RE.exec(inline)?.[1] ?? CITATION_LINE_RE.exec(inline)?.[1])
    if (f) return f
  }
  for (const m of rawBody.matchAll(/\[[^\]\n]+\]\(((?:[^()\s]|\([^)\s]*\))+)\)/gu)) {
    const h = m[1]
    if (h != null) {
      const f = validLocal(h)
      if (f) return f
    }
  }
  const strippedLinks = rawBody.replace(
    /\[([^\]\n]+)\]\(((?:[^()\s]|\([^)\s]*\))+)\)/gu,
    (full, lbl: string, h: string) => (validLocal(h) != null ? full : lbl),
  )
  const p = strippedLinks.replace(/(?:\/\/|(?<![\w./-])[a-z][a-z0-9+.-]*:(?!L\d))\S+/giu, ' ')
  return validLocal(BARE_PATH_RE.exec(p)?.[1] ?? BARE_LINE_RE.exec(p)?.[1])
}

function findInlineCodeSpanEnd(line: string, start: number): number {
  let tickEnd = start
  while (line[tickEnd] === '`') tickEnd += 1
  const closer = new RegExp(`(?<!\`)\`{${tickEnd - start}}(?!\`)`, 'gu')
  closer.lastIndex = tickEnd
  const match = closer.exec(line)
  return match === null ? -1 : match.index + match[0].length
}

/**
 * Blank closed HTML comments (`<!-- ... -->`) across unfenced lines while preserving line count
 * and column offsets. Uses the shared scanner (`src/shared/markdown-scan.ts`): `<!--` inside an
 * inline code span is left alone and an unclosed `<!--` stays verbatim (BUG-1053).
 */
function stripHtmlCommentsOutsideFences(lines: readonly string[]): string[] {
  const out = [...lines]
  // Host-parity fence state: blockquote/list containers and indented code (BUG-1019/1082).
  const inFence = scanMarkdownFenceLines(lines.join('\n')).map(state => state.inFence)
  // Inline code spans may cross a line break; comments inside them are literal text.
  const masked = maskMultilineInlineCodeSpans(lines)
  const findEnd = (fromLine: number, fromCol: number): { line: number; col: number } | undefined => {
    for (let l = fromLine; l < lines.length; l += 1) {
      if (inFence[l] === true) continue
      const scan = masked[l] ?? ''
      const idx = scan.indexOf('-->', l === fromLine ? fromCol : 0)
      if (idx >= 0) return { line: l, col: idx + 3 }
    }
    return undefined
  }
  let i = 0
  while (i < lines.length) {
    if (inFence[i] === true) { i += 1; continue }
    const raw = out[i] ?? ''
    const scan = masked[i] ?? raw
    if (!scan.includes('<!--')) { i += 1; continue }
    let result = ''
    let col = 0
    let jumpedTo: number | undefined
    while (col < raw.length) {
      if (scan[col] === '`') {
        const spanEnd = findInlineCodeSpanEnd(scan, col)
        if (spanEnd >= 0) { result += raw.slice(col, spanEnd); col = spanEnd; continue }
        let tickEnd = col
        while (scan[tickEnd] === '`') tickEnd += 1
        result += raw.slice(col, tickEnd)
        col = tickEnd
        continue
      }
      if (scan.startsWith('<!--', col)) {
        const closer = findEnd(i, col + 4)
        if (closer === undefined) { result += '<!--'; col += 4; continue }
        if (closer.line === i) {
          result += ' '.repeat(closer.col - col)
          col = closer.col
          continue
        }
        result += ' '.repeat(raw.length - col)
        for (let mid = i + 1; mid < closer.line; mid += 1) {
          if (inFence[mid] !== true) out[mid] = ' '.repeat((out[mid] ?? '').length)
        }
        const closeLine = out[closer.line] ?? ''
        out[closer.line] = ' '.repeat(closer.col) + closeLine.slice(closer.col)
        jumpedTo = closer.line
        break
      }
      result += raw[col] ?? ''
      col += 1
    }
    out[i] = result
    i = jumpedTo ?? i + 1
  }
  return out
}

export interface ParsedDeliverableSections {
  facts: ReadonlyArray<Omit<V4ReaderFact, 'active'>>
  assumptions: readonly string[]
  recommendations: readonly string[]
  extraMarkdown?: string
}

export function parseDeliverableSections(markdown: string): ParsedDeliverableSections {
  const facts: Array<Omit<V4ReaderFact, 'active'>> = [], lists: [string[], string[]] = [[], []], extra: string[] = []
  let section: 'facts' | 'assumptions' | 'recommendations' | undefined
  let lastHeading = ''
  const appendList = (k: 'assumptions' | 'recommendations', txt: string, join: boolean): void => {
    const arr = k === 'assumptions' ? lists[0] : lists[1], prev = arr.at(-1)
    if (join && prev != null) arr[arr.length - 1] = `${prev}\n${txt}`; else arr.push(txt)
  }
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u, '')
  const rawLines = body.split('\n')
  const fenceState = scanMarkdownFenceLines(body)
  const lines = stripHtmlCommentsOutsideFences(rawLines)
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const rawLine = lines[lineIndex] ?? ''
    const line = rawLine.trim()
    if (fenceState[lineIndex]?.inFence === true) { extra.push(rawLine); continue }
    if (line === '') { if (extra.length > 0 && extra.at(-1) !== '') extra.push(''); continue }
    if (/^(?:---+|\*\*\*+|___+)$/u.test(line)) continue
    if (/^#{1,4}\s+/u.test(line)) {
      const h = line.replace(/^#{1,4}\s+/u, '').toLowerCase()
      section = /(?:事实|结论|摘要|要点|发现|fact|summary|conclusion|finding)/u.test(h) ? 'facts' : /(?:假设|前提|assumption)/u.test(h) ? 'assumptions' : /(?:建议|行动|下一步|recommend|next step|action)/u.test(h)
        ? 'recommendations' : undefined
      if (section == null) { lastHeading = rawLine; if (!line.startsWith('# ')) extra.push(rawLine) } else lastHeading = ''
      continue
    }
    const bullet = /^(?:[-*+]|\d+\.)\s+(.+)$/u.exec(line)
    if (section != null && bullet === null && !/^[|>]/u.test(line)) {
      const note = line.replace(/\*\*([^*]+)\*\*/gu, '$1').replace(/`([^`]+)`/gu, '$1').trim()
      if (section === 'facts') {
        const last = facts.at(-1)
        if (last != null) facts[facts.length - 1] = { ...last, text: `${last.text}\n${note}` }
        else facts.push({ id: `fact-${facts.length}`, text: note })
      } else appendList(section, note, true)
      continue
    }
    const bulletText = bullet?.[1]
    if (bulletText == null || section == null) { if (lastHeading !== '' && extra.at(-1) !== lastHeading) extra.push(lastHeading); lastHeading = ''; extra.push(rawLine); continue }
    const rawBody = bulletText.trim()
    const citation = section === 'facts' ? extractCitation(rawBody) : undefined
    const unwrapped = rawBody
      .replace(
        /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+|(?:[^()\s]|\([^)\s]*\))+)\)/gu,
        (_, lbl: string, url: string) => (
          (url.startsWith('http://') || url.startsWith('https://'))
            ? `${lbl} (${url})`
            : (citation === url ? lbl : `${lbl} (${url})`)
        ),
      )
      .replace(/`([^`]+)`/gu, '$1')
      .replace(/\*\*([^*]+)\*\*/gu, '$1')
    const stripped = citation != null ? unwrapped.replace(citation, '') : unwrapped
    const cleanText = stripped
      .replace(/(?:（|\()\s*(?:见|详见|来源[：:]?|出处[：:]?|see|source[：:]?)?\s*(?:）|\))/giu, '')
      .replace(/\[\s*\]/gu, '')
      .replace(/\s+([，。、；：,.;:!?])/gu, '$1')
      .replace(/\s+/gu, ' ')
      .trim()
    if (section === 'facts') facts.push({ id: `fact-${facts.length}`, text: cleanText, ...(citation == null ? {} : { citation }) })
    else appendList(section, cleanText, false)
  }
  const extraMarkdown = extra.join('\n').trim()
  return { facts, assumptions: lists[0], recommendations: lists[1], ...(extraMarkdown !== '' ? { extraMarkdown } : {}) }
}

export interface ReaderTarget {
  title: string
  dir: string
  authorLabel?: string | undefined
  verifierLabels?: readonly string[] | undefined
  arithmetic?: { figures: readonly Figure[]; totals: readonly FigureTotal[] } | undefined
}
export interface LiveReaderSession {
  target: ReaderTarget
  bundle?: DeliverableBundleView | undefined
  activeFactId?: string | undefined
  verificationHeader?: string | undefined
  verificationRows?: readonly V4ReaderVerifyRow[] | undefined
  verificationTrust?: 'host-recomputed' | 'seat-declared' | undefined
  verificationTrustReason?: string | undefined
  receiptStale?: boolean | undefined
  scriptLines: readonly V4ReaderScriptLine[]
  scriptTitle?: string | undefined
  sourceLines: readonly V4ReaderSourceLine[]
  sourceTitle?: string | undefined
  sourceTruncated?: boolean | undefined
  /** Sub-file whose read failed; the error banner's Retry must reload this file (BUG-1057). */
  retryFile?: string | undefined
  error?: string | undefined
}

export function buildSourceLines(file: DeliverableFileView): readonly V4ReaderSourceLine[] {
  const raw = file.content.split('\n')
  if (raw.length > 1 && raw[raw.length - 1] === '') raw.pop()
  const hl = file.highlightLines, base = file.startLine ?? 1
  return raw.map((rawLine, idx) => {
    const lineNo = base + idx, prefix = `L${lineNo}: `
    const text = rawLine.startsWith(prefix) ? rawLine.slice(prefix.length) : rawLine
    return { lineNo, text, ...(hl != null && lineNo >= hl[0] && lineNo <= hl[1] ? { highlight: true } : {}) }
  })
}

export function buildVerifyRows(target: ReaderTarget): readonly V4ReaderVerifyRow[] {
  const rows: V4ReaderVerifyRow[] = []
  // BUG-116: nothing here is host-checked, so no row may wear a green tick.
  if (target.arithmetic != null) {
    for (const t of target.arithmetic.totals) rows.push({ label: t.label, value: t.value.toLocaleString('en-US') })
    for (const f of target.arithmetic.figures.slice(0, 4)) rows.push({ label: f.label, value: f.value.toLocaleString('en-US') })
  }
  return rows
}

export function parseCsvDraftTable(content: string): { headers: readonly string[]; rows: readonly V4DraftTableRow[] } | undefined {
  const lines = content.split('\n').map(l => l.trim()).filter(l => l !== '')
  if (lines.length < 2) return undefined
  const split = (l: string): string[] => l.split(',').map(c => c.trim())
  const firstLine = lines[0]
  if (firstLine == null) return undefined
  const headers = split(firstLine)
  return !headers.length ? undefined : { headers, rows: lines.slice(1, 9).map(l => ({ cells: split(l) })) }
}

const VERIFY_META_EN: ReadonlyArray<readonly [RegExp, string, boolean?]> = [
  [/没有声明任何可复算/, 'Verification record declared no recomputable numbers'],
  [/外包脚本/, 'External verification script was not re-run by the host', true],
  [/软链|非普通文件/, 'Verification file is a symlink or non-regular file', true],
  [/JSON 损坏|结构非法/, 'Verification JSON is corrupt or invalid', true],
  [/checks 字段格式非法|checks 包含非法条目/, 'Verification checks field is malformed', true],
  [/checks 包含未通过/, 'Verification checks include failed entries', true],
  [/totals 字段格式非法|totals 包含(?:非法|非数字)/, 'Verification totals field is malformed', true],
  [/figures 字段格式非法|figures 包含(?:非法|非数字)/, 'Verification figures field is malformed', true],
  [/算术复核未通过/, 'Host arithmetic verification failed', true],
  [/算术复核无法执行|算术复核结论/, 'Host arithmetic check could not complete', true],
  [/在交付正文里找不到/, 'Declared number missing from deliverable body; host could not recompute'],
]
export function fmtVerifyMeta(raw: string | undefined, lang: 'zh' | 'en'): string | undefined {
  if (raw == null) return raw
  if (lang === 'zh') return localizeVerifyMetaZh(raw)
  const passed = /^(\d+)\/(\d+)\s*算术核验通过$/u.exec(raw.trim())
  if (passed !== null) return `${passed[1]}/${passed[2]} arithmetic checks passed`
  const hit = VERIFY_META_EN.find(([re]) => re.test(raw))
  if (hit != null) return hit[2] ? `${hit[1]} (seat-declared)` : hit[1]
  return /[\u4e00-\u9fff]/u.test(raw) ? 'Seat-declared verification (not recomputed by host)' : raw
}

export function buildReaderViewProps(
  session: LiveReaderSession,
  callbacks: {
    onSelectFact: (factId: string, citation: string | undefined) => void
    onOpenCitation?: ((citation: string) => void) | undefined
    onSelectFile?: ((file: string) => void) | undefined
    onClose?: (() => void) | undefined
    onRetry?: (() => void) | undefined
  },
): V4SourceLinkedReader {
  const parsed = session.bundle != null
    ? parseDeliverableSections(session.bundle.primaryContent || session.bundle.readmeContent || '')
    : { facts: [], assumptions: [], recommendations: [], extraMarkdown: undefined }
  const facts: V4ReaderFact[] = parsed.facts.map((fact, idx) => ({
    ...fact,
    active: session.activeFactId != null ? fact.id === session.activeFactId : idx === 0,
  }))
  const lang = currentProductLang()
  const { authorLabel: author, verifierLabels: verifiers } = session.target
  const verifiedHost = session.verificationTrust === 'host-recomputed'
  const showStaleVerifier = !verifiedHost && verifiers != null && verifiers.length > 0 && session.receiptStale === true
  const badge = author == null ? undefined : verifiedHost && verifiers != null && verifiers.length > 0
    ? tr(`${author}起草 · ${verifiers.join('/')}复核 ✓`, `Drafted by ${author} · Verified by ${verifiers.join('/')} ✓`, lang)
    : showStaleVerifier
      ? tr(`${author}起草 · 曾由${verifiers.join('/')}复核（正文已变）`, `Drafted by ${author} · Previously checked by ${verifiers.join('/')} (edited)`, lang)
      : tr(`${author}起草`, `Drafted by ${author}`, lang)
  const verifyRows = session.verificationRows != null && session.verificationRows.length > 0
    ? session.verificationRows
    : buildVerifyRows(session.target)
  const hasExtracted = facts.length > 0 || parsed.assumptions.length > 0 || parsed.recommendations.length > 0
  const contentTruncated = session.bundle?.truncated === true
  const fallbackMarkdown = !hasExtracted
    ? (session.bundle?.primaryContent ?? session.error ?? tr('正在读取交付内容…', 'Loading deliverable content…', lang))
    : parsed.extraMarkdown
  const bundleFiles = session.bundle?.files.filter(
    f => /\.(?:md|markdown|txt|csv|py|js|ts|mjs|sh|json)$/iu.test(f) && !/^verif(?:y|ication)\.json$/iu.test(f),
  )
  const vHead = fmtVerifyMeta(session.verificationHeader, lang), vReason = fmtVerifyMeta(session.verificationTrustReason, lang)
  const ifDef = <K extends string, V>(k: K, v: V | undefined): Partial<Record<K, V>> =>
    (v == null ? {} : ({ [k]: v } as Partial<Record<K, V>>))
  return {
    ...(session.target.dir !== '' ? { dir: session.target.dir } : {}),
    title: session.target.title,
    ...ifDef('attributionBadge', badge),
    ...(bundleFiles != null && bundleFiles.length > 1
      ? { bundleFiles, activeFile: session.bundle?.primaryFile, ...ifDef('onSelectFile', callbacks.onSelectFile) } : {}),
    facts,
    assumptions: parsed.assumptions,
    recommendations: parsed.recommendations,
    ...ifDef('fallbackMarkdown', fallbackMarkdown),
    ...ifDef('verificationHeader', vHead),
    verificationRows: verifyRows,
    ...ifDef('verificationTrust', session.verificationTrust),
    ...ifDef('verificationTrustReason', vReason),
    ...ifDef('scriptTitle', session.scriptTitle),
    scriptLines: session.scriptLines,
    ...ifDef('sourceTitle', session.sourceTitle),
    ...ifDef('sourceTruncated', session.sourceTruncated),
    ...(contentTruncated ? { contentTruncated: true } : {}),
    sourceLines: session.sourceLines,
    onSelectFact: (factId) => { callbacks.onSelectFact(factId, facts.find(f => f.id === factId)?.citation) },
    ...ifDef('onOpenCitation', callbacks.onOpenCitation),
    ...ifDef('onClose', callbacks.onClose),
    ...ifDef('error', session.error),
    ...ifDef('onRetry', callbacks.onRetry),
  }
}
