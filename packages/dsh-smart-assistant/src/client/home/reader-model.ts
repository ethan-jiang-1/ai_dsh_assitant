/** Pure data transformations for `SourceLinkedReader`. */
import type { DeliverableBundleView, DeliverableFileView, Figure, FigureTotal } from 'cabinet-core'
import { currentProductLang, tr } from '../chrome/i18n'
import type { V4DraftTableRow, V4ReaderFact, V4ReaderScriptLine, V4ReaderSourceLine, V4ReaderVerifyRow, V4SourceLinkedReader } from './types'

export const VERIFY_SCRIPT_RE = /\.(?:mjs|js|ts|py|sh)$/iu
const CITATION_PATH_RE = /(?<![@\w/.-])((?:[\p{L}\p{N}_. ()（）%-]+\/)+[\p{L}\p{N}_./ ()（）%-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?::L\d+(?:-L?\d+)?|#[^\s`"'<>，。；、]+)?)/u
const CITATION_LINE_RE = /(?<![@\w/.-])([\p{L}\p{N}_. ()（）%-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?::L\d+(?:-L?\d+)?|#[^\s`"'<>，。；、]+))/u
const BARE_PATH_RE = /(?<![@\w/.-])((?:[\p{L}\p{N}_.-]+\/)+[\p{L}\p{N}_./()-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?::L\d+(?:-L?\d+)?|#[^\s`)\]）"'<>，。；、]+)?)/u
const BARE_LINE_RE = /(?<![@\w/.-])([\p{L}\p{N}_.-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?::L\d+(?:-L?\d+)?|#[^\s`)\]）"'<>，。；、]+))/u
const validLocal = (f?: string): string | undefined => { const c = f?.trim(); return c && !c.includes('..') && !c.startsWith('/') ? c : undefined }
function extractCitation(rawBody: string): string | undefined {
  for (const m of rawBody.matchAll(/`([^`]+)`/gu)) { const f = validLocal(CITATION_PATH_RE.exec(m[1]!)?.[1] ?? CITATION_LINE_RE.exec(m[1]!)?.[1]); if (f) return f }
  for (const m of rawBody.matchAll(/\[[^\]\n]+\]\(((?:[^()\s]|\([^)\s]*\))+)\)/gu)) { const h = m[1]!; if (!/^https?:\/\//iu.test(h)) { const f = validLocal(h); if (f) return f } }
  const p = rawBody.replace(/https?:\/\/\S+/gu, ' ')
  return validLocal(BARE_PATH_RE.exec(p)?.[1] ?? BARE_LINE_RE.exec(p)?.[1])
}

export interface ParsedDeliverableSections {
  readonly facts: ReadonlyArray<Omit<V4ReaderFact, 'active'>>
  readonly assumptions: readonly string[]
  readonly recommendations: readonly string[]
  readonly extraMarkdown?: string
}

export function parseDeliverableSections(markdown: string): ParsedDeliverableSections {
  const facts: Array<Omit<V4ReaderFact, 'active'>> = [], assumptions: string[] = [], recommendations: string[] = [], extra: string[] = []
  let section: 'facts' | 'assumptions' | 'recommendations' | undefined, inFence = false, lastHeading = ''
  for (const rawLine of markdown.split('\n')) {
    const line = rawLine.trim()
    if (/^```/u.test(line)) { inFence = !inFence; extra.push(rawLine); continue }
    if (inFence) { extra.push(rawLine); continue }
    if (line === '') { if (extra.length > 0 && extra.at(-1) !== '') extra.push(''); continue }
    if (/^#{1,4}\s+/u.test(line)) {
      const h = line.replace(/^#{1,4}\s+/u, '').toLowerCase()
      section = /(?:事实|结论|摘要|要点|发现|fact|summary|conclusion|finding)/u.test(h) ? 'facts' : /(?:假设|前提|assumption)/u.test(h) ? 'assumptions' : /(?:建议|行动|下一步|recommend|next step|action)/u.test(h) ? 'recommendations' : undefined
      if (section === undefined) { lastHeading = rawLine; if (!line.startsWith('# ')) extra.push(rawLine) } else lastHeading = ''
      continue
    }
    const bullet = /^(?:[-*+]|\d+\.)\s+(.+)$/u.exec(line)
    if (section !== undefined && bullet === null && !/^[|>]/u.test(line)) {
      const note = line.replace(/\*\*([^*]+)\*\*/gu, '$1').replace(/`([^`]+)`/gu, '$1').trim()
      if (section === 'facts') {
        const last = facts.at(-1)
        if (last !== undefined) facts[facts.length - 1] = { ...last, text: `${last.text}\n${note}` }
        else facts.push({ id: `fact-${String(facts.length)}`, text: note })
      } else if (section === 'assumptions') {
        if (assumptions.length > 0) assumptions[assumptions.length - 1] = `${assumptions.at(-1)!}\n${note}`; else assumptions.push(note)
      } else {
        if (recommendations.length > 0) recommendations[recommendations.length - 1] = `${recommendations.at(-1)!}\n${note}`; else recommendations.push(note)
      }
      continue
    }
    if (bullet === null || section === undefined) { if (lastHeading !== '' && extra.at(-1) !== lastHeading) extra.push(lastHeading); lastHeading = ''; extra.push(rawLine); continue }
    const rawBody = bullet[1]!.trim(), citation = section === 'facts' ? extractCitation(rawBody) : undefined
    const unwrapped = rawBody.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+|(?:[^()\s]|\([^)\s]*\))+)\)/gu, (_, lbl: string, url: string) => (url.startsWith('http://') || url.startsWith('https://')) ? `${lbl} (${url})` : (citation === url ? lbl : `${lbl} (${url})`)).replace(/`([^`]+)`/gu, '$1').replace(/\*\*([^*]+)\*\*/gu, '$1')
    const stripped = citation !== undefined ? unwrapped.replace(citation, '') : unwrapped
    const cleanText = stripped.replace(/(?:（|\()\s*(?:见|详见|来源[：:]?|出处[：:]?|see|source[：:]?)?\s*(?:）|\))/giu, '').replace(/\[\s*\]/gu, '').replace(/\s+([，。、；：,.;:!?])/gu, '$1').replace(/\s+/gu, ' ').trim()
    if (section === 'facts') facts.push({ id: `fact-${String(facts.length)}`, text: cleanText, ...(citation === undefined ? {} : { citation }) })
    else if (section === 'assumptions') assumptions.push(cleanText)
    else recommendations.push(cleanText)
  }
  const extraMarkdown = extra.join('\n').trim()
  return { facts, assumptions, recommendations, ...(extraMarkdown !== '' ? { extraMarkdown } : {}) }
}

export interface ReaderTarget {
  readonly title: string; readonly dir: string; readonly authorLabel?: string | undefined
  readonly verifierLabels?: readonly string[] | undefined
  readonly arithmetic?: { readonly figures: readonly Figure[]; readonly totals: readonly FigureTotal[] } | undefined
}
export interface LiveReaderSession {
  readonly target: ReaderTarget; readonly bundle?: DeliverableBundleView | undefined; readonly activeFactId?: string | undefined
  readonly verificationHeader?: string | undefined; readonly verificationRows?: readonly V4ReaderVerifyRow[] | undefined; readonly verificationTrust?: 'host-recomputed' | 'seat-declared' | undefined; readonly verificationTrustReason?: string | undefined
  readonly scriptLines: readonly V4ReaderScriptLine[]; readonly scriptTitle?: string | undefined
  readonly sourceLines: readonly V4ReaderSourceLine[]; readonly sourceTitle?: string | undefined; readonly error?: string | undefined
}

export function buildSourceLines(file: DeliverableFileView): readonly V4ReaderSourceLine[] {
  const raw = file.content.split('\n')
  if (raw.length > 1 && raw[raw.length - 1] === '') raw.pop()
  const hl = file.highlightLines, base = file.startLine ?? 1
  return raw.map((rawLine, idx) => {
    const lineNo = base + idx, prefix = `L${String(lineNo)}: `
    const text = rawLine.startsWith(prefix) ? rawLine.slice(prefix.length) : rawLine
    return { lineNo, text, ...(hl !== undefined && lineNo >= hl[0] && lineNo <= hl[1] ? { highlight: true } : {}) }
  })
}

export function buildVerifyRows(target: ReaderTarget): readonly V4ReaderVerifyRow[] {
  const rows: V4ReaderVerifyRow[] = []
  // BUG-116: nothing here is host-checked, so no row may wear a green tick.
  if (target.arithmetic !== undefined) {
    for (const t of target.arithmetic.totals) rows.push({ label: t.label, value: t.value.toLocaleString('en-US') })
    for (const f of target.arithmetic.figures.slice(0, 4)) rows.push({ label: f.label, value: f.value.toLocaleString('en-US') })
  }
  return rows
}

export function parseCsvDraftTable(content: string): { readonly headers: readonly string[]; readonly rows: readonly V4DraftTableRow[] } | undefined {
  const lines = content.split('\n').map(l => l.trim()).filter(l => l !== '')
  if (lines.length < 2) return undefined
  const split = (l: string): string[] => l.split(',').map(c => c.trim())
  const headers = split(lines[0]!)
  return headers.length === 0 ? undefined : { headers, rows: lines.slice(1, 9).map(l => ({ cells: split(l) })) }
}

function fmtVerifyMeta(raw: string | undefined, lang: 'zh' | 'en'): string | undefined {
  if (raw === undefined || lang === 'zh') return raw
  const passed = /^(\d+)\/(\d+)\s*算术核验通过$/u.exec(raw.trim())
  if (passed !== null) return `${passed[1]}/${passed[2]} arithmetic checks passed`
  if (raw.includes('没有声明任何可复算')) return 'Verification record declared no recomputable numbers'
  if (raw.includes('外包脚本')) return 'External verification script was not re-run by the host (seat-declared)'
  if (raw.includes('JSON 损坏') || raw.includes('结构非法')) return 'Verification JSON is corrupt or invalid (seat-declared)'
  if (raw.includes('checks 包含未通过')) return 'Verification checks include failed entries (seat-declared)'
  if (raw.includes('在交付正文里找不到')) return 'Declared number missing from deliverable body; host could not recompute'
  return raw
}

export function buildReaderViewProps(
  session: LiveReaderSession,
  callbacks: { readonly onSelectFact: (factId: string, citation: string | undefined) => void; readonly onOpenCitation?: ((citation: string) => void) | undefined; readonly onSelectFile?: ((file: string) => void) | undefined; readonly onClose?: (() => void) | undefined },
): V4SourceLinkedReader {
  const parsed = session.bundle !== undefined ? parseDeliverableSections(session.bundle.primaryContent || session.bundle.readmeContent || '') : { facts: [], assumptions: [], recommendations: [], extraMarkdown: undefined }
  const facts: V4ReaderFact[] = parsed.facts.map((fact, idx) => ({ ...fact, active: session.activeFactId !== undefined ? fact.id === session.activeFactId : idx === 0 }))
  const lang = currentProductLang()
  const { authorLabel: author, verifierLabels: verifiers } = session.target
  const badge = author === undefined ? undefined : verifiers !== undefined && verifiers.length > 0 ? tr(`${author}起草 · ${verifiers.join('/')}复核 ✓`, `Drafted by ${author} · Verified by ${verifiers.join('/')} ✓`, lang) : tr(`${author}起草`, `Drafted by ${author}`, lang)
  const verifyRows = session.verificationRows !== undefined && session.verificationRows.length > 0
    ? session.verificationRows
    : buildVerifyRows(session.target)
  const hasExtracted = facts.length > 0 || parsed.assumptions.length > 0 || parsed.recommendations.length > 0
  const fallbackMarkdown = !hasExtracted ? (session.bundle?.primaryContent ?? session.error ?? tr('正在读取交付内容…', 'Loading deliverable content…', lang)) : parsed.extraMarkdown
  const bundleFiles = session.bundle?.files.filter(f => /\.(?:md|markdown|txt|csv|py|js|ts|mjs|sh|json)$/iu.test(f) && !/^verif(?:y|ication)\.json$/iu.test(f))
  const vHead = fmtVerifyMeta(session.verificationHeader, lang), vReason = fmtVerifyMeta(session.verificationTrustReason, lang)
  return {
    ...(session.target.dir !== '' ? { dir: session.target.dir } : {}), title: session.target.title, ...(badge === undefined ? {} : { attributionBadge: badge }),
    ...(bundleFiles !== undefined && bundleFiles.length > 1 ? { bundleFiles, activeFile: session.bundle?.primaryFile, ...(callbacks.onSelectFile ? { onSelectFile: callbacks.onSelectFile } : {}) } : {}),
    facts, assumptions: parsed.assumptions, recommendations: parsed.recommendations,
    ...(fallbackMarkdown === undefined ? {} : { fallbackMarkdown }),
    ...(vHead === undefined ? {} : { verificationHeader: vHead }), verificationRows: verifyRows,
    ...(session.verificationTrust === undefined ? {} : { verificationTrust: session.verificationTrust }),
    ...(vReason === undefined ? {} : { verificationTrustReason: vReason }),
    ...(session.scriptTitle === undefined ? {} : { scriptTitle: session.scriptTitle }), scriptLines: session.scriptLines,
    ...(session.sourceTitle === undefined ? {} : { sourceTitle: session.sourceTitle }), sourceLines: session.sourceLines,
    onSelectFact: factId => callbacks.onSelectFact(factId, facts.find(f => f.id === factId)?.citation),
    ...(callbacks.onOpenCitation === undefined ? {} : { onOpenCitation: callbacks.onOpenCitation }), ...(callbacks.onClose === undefined ? {} : { onClose: callbacks.onClose }),
  }
}
