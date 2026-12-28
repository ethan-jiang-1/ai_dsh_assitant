/**
 * Zero-dependency JS/TS comment and literal scanner shared by `checks/test/lanes.ts`
 * and the fast bare-Node TDD entry (`checks/test/tdd.ts`).
 */

/** Strip JavaScript/TypeScript comments while preserving string, template, and regex literals. */
export function stripComments(text: string): string {
  return scanCode(text, false)
}

/**
 * Strip comments AND blank out string, template static text, and regex literal contents
 * (preserving line breaks and `${...}` template expressions) so literal text such as
 * `'RegExp.test('` or `'it.skip('` never triggers static test-counting or directive checks.
 */
export function stripNonCode(text: string): string {
  return scanCode(text, true)
}

type ScanMode = 'code' | 'line-comment' | 'block-comment' | 'single' | 'double' | 'template' | 'regex'

interface ScanFrame {
  readonly mode: ScanMode
  braceDepth: number
  regexCharClass: boolean
}

function scanCode(text: string, blankLiterals: boolean): string {
  const s = text
  let out = ''
  const stack: ScanFrame[] = [{ mode: 'code', braceDepth: 0, regexCharClass: false }]
  let prev = ''
  let recentWord = ''

  const top = (): ScanFrame => stack[stack.length - 1] ?? { mode: 'code', braceDepth: 0, regexCharClass: false }
  const regexAllowed = (): boolean => (
    prev === ''
    || /[=(:,;![?&|{}\n]/.test(prev)
    || /^(?:return|typeof|void|delete|throw|case|in|of|yield|await)$/.test(recentWord)
  )

  for (let i = 0; i < s.length; i += 1) {
    const c = s[i] ?? ''
    const next = s[i + 1] ?? ''
    const cur = top()

    if (cur.mode === 'code') {
      if (c === '/' && next === '/') {
        stack.push({ mode: 'line-comment', braceDepth: 0, regexCharClass: false })
        i += 1
        continue
      }
      if (c === '/' && next === '*') {
        stack.push({ mode: 'block-comment', braceDepth: 0, regexCharClass: false })
        i += 1
        continue
      }
      if (c === '\'') {
        stack.push({ mode: 'single', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (c === '"') {
        stack.push({ mode: 'double', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (c === '`') {
        stack.push({ mode: 'template', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (c === '/' && regexAllowed()) {
        stack.push({ mode: 'regex', braceDepth: 0, regexCharClass: false })
        out += c
        recentWord = ''
        continue
      }
      if (stack.length > 1) {
        if (c === '{') cur.braceDepth += 1
        else if (c === '}') {
          if (cur.braceDepth === 0) {
            stack.pop()
            out += c
            prev = '}'
            recentWord = ''
            continue
          }
          cur.braceDepth -= 1
        }
      }
      out += c
      if (/[A-Za-z0-9_$]/.test(c)) {
        recentWord += c
      } else if (!/[ \t]/.test(c)) {
        recentWord = ''
      }
      if (!/[ \t]/.test(c)) prev = c
    } else if (cur.mode === 'line-comment') {
      if (c === '\n') {
        out += '\n'
        prev = '\n'
        recentWord = ''
        stack.pop()
      }
    } else if (cur.mode === 'block-comment') {
      if (c === '*' && next === '/') {
        i += 1
        stack.pop()
      } else if (c === '\n') {
        out += '\n'
      }
    } else if (cur.mode === 'regex') {
      if (c === '\\') {
        const esc = s[i + 1] ?? ''
        out += blankLiterals ? '  '.slice(0, 1 + esc.length) : `${c}${esc}`
        i += 1
      } else if (c === '[') {
        cur.regexCharClass = true
        out += blankLiterals ? ' ' : c
      } else if (c === ']' && cur.regexCharClass) {
        cur.regexCharClass = false
        out += blankLiterals ? ' ' : c
      } else if (c === '/' && !cur.regexCharClass) {
        out += c
        stack.pop()
        prev = '/'
        recentWord = ''
      } else {
        out += blankLiterals ? (c === '\n' ? '\n' : ' ') : c
      }
    } else if (cur.mode === 'template') {
      if (c === '\\') {
        const esc = s[i + 1] ?? ''
        out += blankLiterals ? (esc === '\n' ? ' \n' : '  '.slice(0, 1 + esc.length)) : `${c}${esc}`
        i += 1
      } else if (c === '$' && next === '{') {
        out += '${'
        i += 1
        stack.push({ mode: 'code', braceDepth: 0, regexCharClass: false })
        prev = '{'
        recentWord = ''
      } else if (c === '`') {
        out += c
        stack.pop()
        prev = c
        recentWord = ''
      } else {
        out += blankLiterals ? (c === '\n' ? '\n' : ' ') : c
      }
    } else {
      if (c === '\\') {
        const esc = s[i + 1] ?? ''
        out += blankLiterals ? '  '.slice(0, 1 + esc.length) : `${c}${esc}`
        i += 1
      } else if ((cur.mode === 'single' && c === '\'') || (cur.mode === 'double' && c === '"')) {
        out += c
        stack.pop()
        prev = c
        recentWord = ''
      } else {
        out += blankLiterals ? (c === '\n' ? '\n' : ' ') : c
      }
    }
  }
  return out
}

/** Extract raw comment text (stripped of strings/code) for wide-suppression checking. */
export function extractCommentsOnly(text: string): string {
  const s = text
  const comments: string[] = []
  let inSingle = false
  let inDouble = false
  let inTemplate = false
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i] ?? ''
    const next = s[i + 1] ?? ''
    if (inSingle) {
      if (c === '\\') i += 1
      else if (c === '\'') inSingle = false
      continue
    }
    if (inDouble) {
      if (c === '\\') i += 1
      else if (c === '"') inDouble = false
      continue
    }
    if (inTemplate) {
      if (c === '\\') i += 1
      else if (c === '`') inTemplate = false
      continue
    }
    if (c === '/' && next === '/') {
      const nl = s.indexOf('\n', i + 2)
      const end = nl < 0 ? s.length : nl
      comments.push(s.slice(i, end))
      i = end
      continue
    }
    if (c === '/' && next === '*') {
      const close = s.indexOf('*/', i + 2)
      const end = close < 0 ? s.length : close + 2
      comments.push(s.slice(i, end))
      i = end - 1
      continue
    }
    if (c === '\'') inSingle = true
    else if (c === '"') inDouble = true
    else if (c === '`') inTemplate = true
  }
  return comments.join('\n')
}

/**
 * Fast zero-`typescript` directive check shared by `checks/test/lanes.ts` and `checks/test/tdd.ts`.
 * Catches `.skip`/`.only`/`.todo`, focused/excluded aliases (`fit`/`xit`/etc.), `vi.retryTimes()`,
 * and file-level `@ts-nocheck` / `eslint-disable` / `oxlint-disable` suppressions.
 */
export function regexDirectiveProblems(rel: string, text: string): string[] {
  const problems: string[] = []
  const code = stripNonCode(text)
  const skipOnlyRe = /\b(?:describe|suite|it|test)\s*\.\s*(skip|only|todo)\s*\(/g
  for (const match of code.matchAll(skipOnlyRe)) {
    const before = code.slice(0, match.index ?? 0).trimEnd()
    if (before.endsWith('.')) continue
    problems.push(`${rel}: forbids .${match[1]}() in test suites`)
  }
  const aliasRe = /\b(fit|fdescribe|xit|xdescribe|xtest)\s*\(/g
  for (const match of code.matchAll(aliasRe)) {
    const before = code.slice(0, match.index ?? 0).trimEnd()
    if (before.endsWith('.')) continue
    problems.push(`${rel}: forbids ${match[1]}() in test suites`)
  }
  const comments = extractCommentsOnly(text)
  if (/@ts-nocheck\b/.test(comments)) {
    problems.push(`${rel}: forbids file-level @ts-nocheck suppression`)
  }
  if (/\b(?:eslint|oxlint)-disable\b(?!-(?:next-line|line)\b)/.test(comments)) {
    problems.push(`${rel}: forbids file-level eslint/oxlint-disable suppression`)
  }
  if (/\bvi\s*\.\s*retryTimes\s*\(/.test(code)) {
    problems.push(`${rel}: forbids vi.retryTimes() — fix the flake or diagnose with --repeat instead (docs/testing.md §八)`)
  }
  return problems
}
