/**
 * Pure presentation helpers (`stripUnsafeHtml`, `MarkdownSafe`) rendered with React text nodes only.
 * @module dsh-smart-assistant/client/contract/markdown-safe
 */
import type { ReactElement, ReactNode } from 'react'
import { closesMarkdownFence, openMarkdownFence, type MarkdownFence } from './markdown-fence'
import styles from './markdown.module.css'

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

const findInlineCodeEnd = (raw: string, from: number, tickLen: number): number => {
  let j = from
  while (j < raw.length) {
    if (raw[j] === '\n') return -1
    if (raw[j] !== '`') { j += 1; continue }
    let runEnd = j
    while (raw[runEnd] === '`') runEnd += 1
    if (runEnd - j === tickLen) return runEnd
    j = runEnd
  }
  return -1
}

function stripInlineAndOpenFence(line: string): { readonly text: string; readonly openedFence?: MarkdownFence } {
  let out = ''
  let plain = ''
  const flushPlain = (): void => {
    if (plain === '') return
    out += stripTagMarkup(plain)
    plain = ''
  }
  let i = 0
  while (i < line.length) {
    const c = line[i] ?? ''
    if (c === '`' || c === '~') {
      let runEnd = i
      while (line[runEnd] === c) runEnd += 1
      const runLen = runEnd - i
      if (runLen >= 3) {
        // Preserve the historical lenient opening (a fence may start mid-line); only the
        // closing side is a whole-line CommonMark fence.
        flushPlain()
        out += line.slice(i)
        return { text: out, openedFence: { char: c, len: runLen } }
      }
      if (c === '`') {
        const close = findInlineCodeEnd(line, runEnd, runLen)
        if (close >= 0) {
          flushPlain()
          out += line.slice(i, close)
          i = close
          continue
        }
      }
      plain += line.slice(i, runEnd)
      i = runEnd
      continue
    }
    plain += c
    i += 1
  }
  flushPlain()
  return { text: out }
}

export function stripUnsafeHtml(raw: string): string {
  // BUG-306 + BUG-1052: preserve angle brackets inside code spans (inline backticks and
  // backtick/tilde fences of any length >= 3); only strip tag-shaped markup from plain prose.
  // The fence state is line-based: a run of >= fence.len markers inside a code line is NOT a
  // closing fence unless it is a whole fence line (host `closesMarkdownFence` rule).
  const lines = raw.split('\n')
  let out = ''
  let fence: MarkdownFence | undefined
  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li] ?? ''
    if (fence != null) {
      out += line
      if (closesMarkdownFence(line, fence)) fence = undefined
    } else if (/^ {4}/u.test(line)) {
      // CommonMark indented code block: keep its angle brackets verbatim.
      out += line
    } else {
      const stripped = stripInlineAndOpenFence(line)
      out += stripped.text
      if (stripped.openedFence !== undefined) fence = stripped.openedFence
    }
    if (li < lines.length - 1) out += '\n'
  }
  return out
}

function renderInline(line: string, prefix: string, onOpenCitation?: (target: string) => void): ReactNode[] {
  const out: ReactNode[] = []
  const LOCAL_RE = new RegExp(
    String.raw`^(?:[\p{L}\p{N}_./()（）-]|%[0-9A-Fa-f]{2}|(?<=\S) (?=\S))+\.[A-Za-z0-9]{1,8}(?::L\d+(?:-L?\d+)?|#[^\s`
      + '<>]+)?$',
    'u',
  )
  let cursor = 0
  let idx = 0
  for (const m of line.matchAll(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]\n]+\]\((?:https?:\/\/[^)\s]+|(?:[^()\s]|\([^)\s]*\))+)\))/gu)) {
    const start = m.index
    if (start > cursor) out.push(line.slice(cursor, start))
    const raw = m[0]
    if (raw.startsWith('**')) {
      out.push(<strong key={`${prefix}:b:${idx++}`}>{raw.slice(2, -2)}</strong>)
    } else if (raw.startsWith('[')) {
      const lm = /^\[([^\]\n]+)\]\(((?:[^()\s]|\([^)\s]*\))+)\)$/u.exec(raw)
      const lbl = lm?.[1] ?? raw
      const href = lm?.[2] ?? ''
      if (href.startsWith('http://') || href.startsWith('https://')) {
        out.push(
          <a key={`${prefix}:a:${idx++}`} href={href} target="_blank" rel="noopener noreferrer" className={styles.mdLink}>
            {lbl}
          </a>,
        )
      } else if (onOpenCitation != null && !href.startsWith('/') && !href.includes('..') && LOCAL_RE.test(href)) {
        out.push(
          <button
            key={`${prefix}:c:${idx++}`}
            type="button"
            className={styles.mdCite}
            data-dsha-md-cite="1"
            onClick={() => { onOpenCitation(href) }}
          >
            {lbl}
          </button>,
        )
      } else {
        out.push(lbl)
      }
    } else {
      const code = raw.slice(1, -1)
      const isLocal = onOpenCitation != null && !code.startsWith('/') && !code.includes('..') && LOCAL_RE.test(code)
      if (isLocal) {
        out.push(
          <button
            key={`${prefix}:c:${idx++}`}
            type="button"
            className={styles.mdCite}
            data-dsha-md-cite="1"
            onClick={() => { onOpenCitation(code) }}
          >
            {code}
          </button>,
        )
      } else {
        out.push(<code key={`${prefix}:k:${idx++}`} className={styles.mdCode} data-dsha-md-code="1">{code}</code>)
      }
    }
    cursor = start + raw.length
  }
  if (cursor < line.length) out.push(line.slice(cursor))
  return out
}

const splitRow = (line: string): string[] => line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split('|').map(c => c.trim())
const isSep = (line: string): boolean => line.includes('|') && splitRow(line).every(c => /^:?-{2,}:?$/u.test(c))

export interface MarkdownSafeProps {
  content: string
  onOpenCitation?: ((target: string) => void) | undefined
}

export function MarkdownSafe(props: MarkdownSafeProps): ReactElement {
  const lines = stripUnsafeHtml(props.content).split(/\r?\n/u)
  const blocks: ReactElement[] = []
  let i = 0
  let bk = 0
  while (i < lines.length) {
    const trimmed = (lines[i] ?? '').trim()
    if (trimmed === '') { i++; continue }
    // CommonMark indented code (including a fence-looking line indented by 4 spaces, which
    // `openMarkdownFence` deliberately rejects): render it as code so `#` inside stays literal.
    if (/^ {4}/u.test(lines[i] ?? '')) {
      const code: string[] = []
      while (i < lines.length && /^ {4}/u.test(lines[i] ?? '')) {
        code.push((lines[i] ?? '').slice(4))
        i++
      }
      blocks.push(<pre key={`pre:${bk++}`} className={styles.mdPre}><code>{code.join('\n')}</code></pre>)
      continue
    }
    const openedFence = openMarkdownFence(lines[i] ?? '')
    if (openedFence != null) {
      const code: string[] = []
      i++
      while (i < lines.length && !closesMarkdownFence(lines[i] ?? '', openedFence)) { code.push(lines[i] ?? ''); i++ }
      if (i < lines.length) i++
      blocks.push(<pre key={`pre:${bk++}`} className={styles.mdPre}><code>{code.join('\n')}</code></pre>)
      continue
    }
    const h = /^(#{1,3})\s+(.+)$/u.exec(trimmed)
    const hPrefix = h?.[1]
    const hText = h?.[2]
    if (hPrefix !== undefined && hText !== undefined) {
      const inline = renderInline(hText, `hi:${bk}`, props.onOpenCitation)
      const hKey = `h:${bk++}`
      const hStyle = { margin: '10px 0 5px', fontWeight: 600 }
      blocks.push(
        hPrefix.length === 1
          ? <h3 key={hKey} style={hStyle}>{inline}</h3>
          : hPrefix.length === 2
            ? <h4 key={hKey} style={hStyle}>{inline}</h4>
            : <h5 key={hKey} style={hStyle}>{inline}</h5>,
      )
      i++
      continue
    }
    if (trimmed.startsWith('> ')) {
      const q: string[] = []
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('> ')) { q.push((lines[i] ?? '').trim().slice(2)); i++ }
      blocks.push(<blockquote key={`q:${bk++}`} className={styles.mdQ}>{renderInline(q.join(' '), `qi:${bk}`, props.onOpenCitation)}</blockquote>)
      continue
    }
    if (/^(?:[-*+]|\d+\.)\s+/u.test(trimmed)) {
      const ordered = /^\d+\./u.test(trimmed)
      const re = ordered ? /^\d+\.\s+/u : /^[-*+]\s+/u
      const items: ReactElement[] = []
      while (i < lines.length && re.test((lines[i] ?? '').trim())) {
        items.push(<li key={`li:${i}`}>{renderInline((lines[i] ?? '').trim().replace(re, ''), `lii:${i}`, props.onOpenCitation)}</li>)
        i++
      }
      const listKey = `l:${bk++}`
      const listStyle = { margin: '6px 0', paddingLeft: '18px' }
      blocks.push(ordered ? <ol key={listKey} style={listStyle}>{items}</ol> : <ul key={listKey} style={listStyle}>{items}</ul>)
      continue
    }
    if (trimmed.includes('|') && i + 1 < lines.length && isSep(lines[i + 1] ?? '')) {
      const headers = splitRow(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && (lines[i] ?? '').includes('|')) { rows.push(splitRow(lines[i] ?? '')); i++ }
      const tblKey = bk++
      blocks.push(
        <div key={`tw:${tblKey}`} style={{ overflowX: 'auto', margin: '8px 0' }}>
          <table className={styles.mdTbl}>
            <thead>
              <tr>
                {headers.map((c, ci) => (
                  <th key={String(ci)}>{renderInline(c, `th:${tblKey}:${ci}`, props.onOpenCitation)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={String(ri)}>
                  {headers.map((_, ci) => (
                    <td key={String(ci)}>{renderInline(r[ci] ?? '', `td:${tblKey}:${ri}:${ci}`, props.onOpenCitation)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    blocks.push(<p key={`p:${bk++}`} style={{ margin: '5px 0' }}>{renderInline(trimmed, `p:${bk}`, props.onOpenCitation)}</p>)
    i++
  }
  return <div data-testid="assistant-markdown-safe">{blocks}</div>
}
