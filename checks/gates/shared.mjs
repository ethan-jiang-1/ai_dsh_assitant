/**
 * Shared filesystem and parsing helpers for V2 gate modules.
 * Not re-exported by `checks/verify/verify-checks.mjs`.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'

const CORDIS_JS_TAG = {
  tag: 'tag:yaml.org,2002:js',
  identify: () => false,
  /** @param {string} value */
  resolve: value => value,
}

/**
 * Parse Cordis patch YAML including DSH's `!!js` expression scalar tag.
 * @param {string} text
 * @returns {unknown}
 */
export function parseCordisYaml(text) {
  return parseYaml(text, { customTags: [CORDIS_JS_TAG] })
}

export const read = path => readFileSync(path, 'utf8')

export const MAINTENANCE_SCAN_ROOTS = ['checks', 'probes', 'tools']

/**
 * Recursively list files under `directory` filtered by extension, skipping VCS and node_modules.
 * @param {string} directory
 * @param {string[]} extensions
 * @returns {string[]}
 */
export function walk(directory, extensions) {
  if (!existsSync(directory)) return []
  const found = []
  for (const name of readdirSync(directory)) {
    if (name === 'node_modules' || name === '.git') continue
    const path = join(directory, name)
    if (statSync(path).isDirectory()) found.push(...walk(path, extensions))
    else if (extensions.some(extension => name.endsWith(extension))) found.push(path)
  }
  return found.sort()
}

/**
 * Extract the YAML frontmatter block between leading `---` delimiters, or undefined if absent.
 * @param {string} text
 * @returns {string | undefined}
 */
export function frontmatterBlock(text) {
  const firstLineEnd = text.indexOf('\n')
  if (firstLineEnd < 0 || text.slice(0, firstLineEnd).replace(/\r$/, '') !== '---') return undefined
  let lineStart = firstLineEnd + 1
  while (lineStart <= text.length) {
    const nextNewline = text.indexOf('\n', lineStart)
    const lineEnd = nextNewline < 0 ? text.length : nextNewline
    if (text.slice(lineStart, lineEnd).replace(/\r$/, '') === '---') return text.slice(firstLineEnd + 1, lineStart)
    if (nextNewline < 0) return undefined
    lineStart = nextNewline + 1
  }
  return undefined
}

/**
 * Strip single-line (`//`) and block (`/* ... *\/`) JS/TS comments while preserving strings/regexes.
 * @param {string} source
 * @returns {string}
 */
export function stripCodeComments(source) {
  let out = ''
  let state = 'code'
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i]
    const next = source[i + 1]
    if (state === 'code') {
      if (c === '/' && next === '/') { state = 'line'; i += 1; continue }
      if (c === '/' && next === '*') { state = 'block'; i += 1; continue }
      if (c === "'") state = 'single'
      else if (c === '"') state = 'double'
      else if (c === '`') state = 'template'
      out += c
    } else if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code' }
    } else if (state === 'block') {
      if (c === '*' && next === '/') { i += 1; state = 'code' }
      else if (c === '\n') out += '\n'
    } else {
      out += c
      if (c === '\\') { out += source[i + 1] ?? ''; i += 1 }
      else if ((state === 'single' && c === "'") || (state === 'double' && c === '"') || (state === 'template' && c === '`')) {
        state = 'code'
      }
    }
  }
  return out
}
