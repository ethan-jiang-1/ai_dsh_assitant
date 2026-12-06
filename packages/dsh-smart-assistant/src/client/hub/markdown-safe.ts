/**
 * Pure presentation helpers (`stripUnsafeHtml`, `MarkdownSafe`) rendered with React text nodes only.
 * @module dsh-smart-assistant/client/hub/markdown-safe
 */
import { createElement as ce } from '../chrome/runtime'

/**
 * BUG-170: React renders every node as an escaped text child (no `dangerouslySetInnerHTML`, no
 * hrefs), so the only job here is to drop markup that LOOKS like HTML. A greedy `<[^>]+>` and a
 * bare `on\w+=` bit legitimate prose (`a < b`, `one = 1`, `<占位符>`); matching real tag shapes
 * does not.
 */
const stripTagMarkup = (seg: string): string => seg
  .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/giu, '')
  .replace(/<\/?(?:img|svg|iframe|object|embed|link|meta|source|video|audio|form|input|button)\b[^>]*>/giu, '')
  .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/giu, '')
  .replace(/javascript\s*:/giu, '')

export function stripUnsafeHtml(raw: string): string {
  // BUG-306: preserve generic/placeholder angle brackets inside fenced code or inline backticks.
  return raw.split(/(```[\s\S]*?```|`[^`\n]+`)/gu).map((part, i) => (i % 2 === 1 ? part : stripTagMarkup(part))).join('')
}

function renderInline(line: string, prefix: string, onOpenCitation?: (target: string) => void): Array<string | ReturnType<typeof ce>> {
  const out: Array<string | ReturnType<typeof ce>> = [], LOCAL_RE = /^(?:[\p{L}\p{N}_./()（）-]|%[0-9A-Fa-f]{2}|(?<=\S) (?=\S))+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?|#[^\s`<>]+)?$/u
  let cursor = 0, idx = 0
  for (const m of line.matchAll(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]\n]+\]\((?:https?:\/\/[^)\s]+|(?:[^()\s]|\([^)\s]*\))+)\))/gu)) {
    const start = m.index ?? 0
    if (start > cursor) out.push(line.slice(cursor, start))
    const raw = m[0]
    if (raw.startsWith('**')) out.push(ce('strong', { key: `${prefix}:b:${String(idx++)}` }, raw.slice(2, -2)))
    else if (raw.startsWith('[')) {
      const lm = /^\[([^\]\n]+)\]\(((?:[^()\s]|\([^)\s]*\))+)\)$/u.exec(raw), lbl = lm?.[1] ?? raw, href = lm?.[2] ?? ''
      if (href.startsWith('http://')
        || href.startsWith('https://')) out.push(ce('a', { key: `${prefix}:a:${String(idx++)}`, href, target: '_blank', rel: 'noopener noreferrer', className: 'dsha-md-link' }, lbl))
      else if (onOpenCitation !== undefined && !href.startsWith('/') && !href.includes('..')
        && LOCAL_RE.test(href)) out.push(ce('button', { key: `${prefix}:c:${String(idx++)}`, type: 'button', className: 'dsha-md-cite', onClick: () => onOpenCitation(href) }, lbl))
      else out.push(lbl)
    } else {
      const code = raw.slice(1, -1)
      const isLocal = onOpenCitation !== undefined && !code.startsWith('/') && !code.includes('..') && LOCAL_RE.test(code)
      out.push(isLocal ? ce('button',
        { key: `${prefix}:c:${String(idx++)}`, type: 'button', className: 'dsha-md-cite', onClick: () => onOpenCitation(code) }, code)
          : ce('code', { key: `${prefix}:k:${String(idx++)}`, className: 'dsha-md-code' }, code))
    }
    cursor = start + raw.length
  }
  if (cursor < line.length) out.push(line.slice(cursor))
  return out
}

const splitRow = (line: string): string[] => line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split('|').map(c => c.trim())
const isSep = (line: string): boolean => line.includes('|') && splitRow(line).every(c => /^:?-{2,}:?$/u.test(c))

export interface MarkdownSafeProps { content: string; onOpenCitation?: (target: string) => void }
export function MarkdownSafe(props: MarkdownSafeProps): ReturnType<typeof ce> {
  const lines = stripUnsafeHtml(props.content).split(/\r?\n/u), blocks: Array<ReturnType<typeof ce>> = []
  let i = 0, bk = 0
  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim()
    if (trimmed === '') { i++; continue }
    if (trimmed.startsWith('```')) {
      const code: string[] = []; i++
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) { code.push(lines[i] ?? ''); i++ }
      if (i < lines.length) i++; blocks.push(ce('pre', { key: `pre:${String(bk++)}`, className: 'dsha-md-pre' }, ce('code', undefined, code.join('\n')))); continue
    }
    const h = /^(#{1,3})\s+(.+)$/u.exec(trimmed)
    if (h !== null) { const tag = h[1]!.length === 1 ? 'h3' : h[1]!.length === 2 ? 'h4' : 'h5';
      blocks.push(ce(tag, { key: `h:${String(bk++)}`, style: { margin: '10px 0 5px', fontWeight: 600 } }, ...renderInline(h[2]!, `hi:${String(bk)}`, props.onOpenCitation))); i++; continue }
    if (trimmed.startsWith('> ')) {
      const q: string[] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('> ')) { q.push((lines[i] ?? '').trim().slice(2)); i++ }
      blocks.push(ce('blockquote', { key: `q:${String(bk++)}`, className: 'dsha-md-q' }, ...renderInline(q.join(' '), `qi:${String(bk)}`, props.onOpenCitation))); continue
    }
    if (/^(?:[-*+]|\d+\.)\s+/u.test(trimmed)) {
      const ordered = /^\d+\./u.test(trimmed), re = ordered ? /^\d+\.\s+/u : /^[-*+]\s+/u, items: Array<ReturnType<typeof ce>> = []
      while (i < lines.length
        && re.test((lines[i] ?? '').trim())) { items.push(ce('li',
          { key: `li:${String(i)}` }, ...renderInline((lines[i] ?? '').trim().replace(re, ''), `lii:${String(i)}`, props.onOpenCitation))); i++ }
      blocks.push(ce(ordered ? 'ol' : 'ul', { key: `l:${String(bk++)}`, style: { margin: '6px 0', paddingLeft: '18px' } }, ...items)); continue
    }
    if (trimmed.includes('|') && i + 1 < lines.length && isSep(lines[i + 1] ?? '')) {
      const headers = splitRow(trimmed); i += 2; const rows: string[][] = []
      while (i < lines.length && (lines[i] ?? '').includes('|')) { rows.push(splitRow(lines[i] ?? '')); i++ }
      blocks.push(ce('div', { key: `tw:${String(bk)}`, style: { overflowX: 'auto', margin: '8px 0' } },
        ce('table', { key: `t:${String(bk++)}`, className: 'dsha-md-tbl' },
          ce('thead', undefined, ce('tr', undefined, ...headers.map((c, ci) => ce('th', { key: String(ci) }, ...renderInline(c, `th:${String(bk)}:${String(ci)}`, props.onOpenCitation))))),
          ce('tbody', undefined, ...rows.map((r, ri) =>
            ce('tr', { key: String(ri) },
              ...headers.map((_, ci) => ce('td', { key: String(ci) }, ...renderInline(r[ci] ?? '', `td:${String(bk)}:${String(ri)}:${String(ci)}`, props.onOpenCitation))))))))); continue
    }
    blocks.push(ce('p', { key: `p:${String(bk++)}`, style: { margin: '5px 0' } }, ...renderInline(trimmed, `p:${String(bk)}`, props.onOpenCitation))); i++
  }
  return ce('div', { 'data-testid': 'assistant-markdown-safe' }, ...blocks)
}
