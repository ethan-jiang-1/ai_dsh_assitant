/**
 * Publish-shape judges: pure predicates over what a packed artifact and its manifest actually
 * contain. They take data (never paths they read themselves) so every accept/reject form can run
 * on a throwaway fixture — the discipline in `checks/README.md`.
 *
 * Why these live apart from `tools/release/export-dist.ts`: the export script owns "what is
 * shipped and which files are read"; the rules own "what makes a shipped shape wrong". A rule that
 * can only be exercised by producing a real tarball cannot be proven red.
 *
 * @module checks/release/publish-shape
 */

/** One artifact member and its decoded text. */
export interface ArtifactMember {
  readonly path: string
  readonly text: string
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Source that must never reach a published artifact: the package's own TypeScript tree.
 * Shipped sourcemaps are useless to a consumer (the sources are not shipped) and hand away the
 * development surface; `export-dist` used to miss them because it only judged entry names.
 */
const OWN_SOURCE = /(^|\/)\.\.?\/.*\/src\//

/** A `sourcesContent` entry counts as shipped source unless it belongs to a dependency. */
function embeddedOwnSource(source: string): boolean {
  if (source.startsWith('node_modules/')) return false
  return OWN_SOURCE.test(source) || /(^|\/)src\//.test(source)
}

/**
 * Judge the macOS/Linux path is irrelevant; the rule is "no shipped map embeds our own sources".
 */
export function sourcemapLeakProblems(maps: readonly ArtifactMember[]): string[] {
  const problems: string[] = []
  for (const map of maps) {
    let parsed: unknown
    try {
      parsed = JSON.parse(map.text)
    } catch {
      problems.push(`${map.path}: not valid JSON — a published map must be parseable or absent`)
      continue
    }
    const record = isRecord(parsed) ? parsed : {}
    const sources = Array.isArray(record.sources) ? record.sources.filter((s): s is string => typeof s === 'string') : []
    const contents = Array.isArray(record.sourcesContent) ? record.sourcesContent as unknown[] : []
    const leaking = sources.filter(embeddedOwnSource)
    if (contents.length > 0 && sources.length === 0) {
      problems.push(`${map.path}: carries sourcesContent with no sources list — its payload cannot be reviewed`)
      continue
    }
    for (const source of leaking) {
      const index = sources.indexOf(source)
      if (contents[index] !== undefined && contents[index] !== null) {
        problems.push(`${map.path}: embeds the source of ${source}`)
      }
    }
  }
  return problems
}

export interface PublishManifestShape {
  readonly private?: unknown
  readonly dsh?: { readonly bundle?: { readonly patch?: unknown } }
  readonly engines?: unknown
  readonly icon?: unknown
  readonly description?: unknown
}

/**
 * Manifest shape a publishable bundle must have. `private` blocks `npm publish` with `EPRIVATE`
 * (a dry run does not exercise it); display metadata is what the Plugins page and the market read.
 */
export function manifestShapeProblems(manifest: PublishManifestShape): string[] {
  const problems: string[] = []
  if (manifest.private === true) problems.push('package.json: "private": true — `npm publish` refuses with EPRIVATE')
  const dsh = manifest.dsh
  const patchDecl = dsh?.bundle?.patch
  if (patchDecl === undefined) {
    problems.push('package.json: declares no dsh.bundle.patch — the host would treat it as a plain dependency')
  } else if (typeof patchDecl === 'string') {
    if (patchDecl.trim() === '') {
      problems.push('package.json: dsh.bundle.patch string must be non-empty')
    }
  } else if (Array.isArray(patchDecl)) {
    if (patchDecl.length === 0 || patchDecl.some(item => typeof item !== 'string' || item.trim() === '')) {
      problems.push('package.json: dsh.bundle.patch array must contain one or more non-empty paths')
    }
  } else {
    problems.push('package.json: dsh.bundle.patch must be a string or non-empty string[]')
  }
  const engines = manifest.engines
  if (engines !== undefined && !isRecord(engines)) {
    problems.push('package.json: engines must be an object — DSH refuses non-object engines as malformed')
  } else {
    const engineMap = isRecord(engines) ? engines : undefined
    if (typeof engineMap?.dsh !== 'string' || engineMap.dsh.trim() === '') {
      problems.push('package.json: declares no engines.dsh — install and boot would have no version gate')
    } else if (engineMap.dsh.trim().startsWith('workspace:')) {
      problems.push(`package.json: engines.dsh (${engineMap.dsh}) must not use workspace: protocol — DSH refuses workspace: in engines.dsh`)
    }
    if (typeof engineMap?.node !== 'string' || engineMap.node.trim() === '') {
      problems.push('package.json: declares no engines.node — runtime Node floor is undeclared')
    }
  }
  if (typeof manifest.icon !== 'string' || manifest.icon.trim() === '') {
    problems.push('package.json: declares no icon — the Plugins page falls back to a generic mark')
  }
  if (typeof manifest.description !== 'string' || manifest.description.trim() === '') {
    problems.push('package.json: declares no description — the Plugins card has no one-liner')
  }
  return problems
}

export interface LocaleDocShape {
  readonly meta?: Record<string, unknown>
}

/**
 * The locale dictionaries the host reads for display text.
 */
export function localeShapeProblems(locales: Record<string, LocaleDocShape | undefined>): string[] {
  const problems: string[] = []
  const english = locales.en
  if (english === undefined) {
    problems.push('locale/en.json: missing — the Plugins page title falls back to the package name')
    return problems
  }
  for (const [language, document] of Object.entries(locales)) {
    const meta = document?.meta
    if (meta === undefined || !isRecord(meta)) {
      problems.push(`locale/${language}.json: no "meta" object — the host reads nothing from this file`)
      continue
    }
    for (const field of ['title', 'description'] as const) {
      const value = meta[field]
      if (typeof value !== 'string' || value.trim() === '') {
        problems.push(`locale/${language}.json: meta.${field} must be a non-empty string`)
      }
    }
  }
  return problems
}

/**
 * BUG-028: `--from-default-profile` is a destructive reset, and without `--dump-config` it boots.
 */
export function manualProfileCreateProblems(manual: string): string[] {
  return manual.split('\n')
    .filter(line => /\bdsh\s/.test(line) && line.includes('--from-default-profile') && !line.includes('--dump-config'))
    .map(line => `manual quotes a booting profile create (needs --dump-config): ${line.trim().slice(0, 120)}`)
}

/**
 * When the manual invokes `bootstrap.mjs --package ./package`, it must precede that line with
 * `tar -xzf ...tgz` so a user holding only `_dist/*.tgz` + `bootstrap.mjs` does not hit missing `./package`.
 */
export function manualBootstrapUnpackProblems(manual: string): string[] {
  const lines = manual.split('\n')
  const bootstrapIdx = lines.findIndex(line => /\bnode\s+bootstrap\.mjs\b/.test(line) && /--package\s+\.\/package\b/.test(line))
  if (bootstrapIdx === -1) return []
  const unpackIdx = lines.findIndex(line => /\btar\s+-xzf\s+\S+\.tgz\b/.test(line))
  if (unpackIdx === -1 || unpackIdx > bootstrapIdx) {
    return ['manual runs `node bootstrap.mjs --package ./package` without a preceding `tar -xzf <tarball>.tgz` unpack step']
  }
  return []
}

export function docShapeProblems({ readme, manual }: { readonly readme: string; readonly manual: string }): string[] {
  const problems: string[] = []
  const readmeHeadings = [
    '## 装什么、装到哪',
    '## 安装',
    '## 验证',
    '## 配置',
    '## 升级',
    '## 卸载与数据',
    '## 排障',
  ]
  const readmeLines = readme.split('\n')
  for (const heading of readmeHeadings) {
    if (!readmeLines.some(line => line.startsWith(heading))) problems.push(`README: missing "${heading}" — the plugin README keeps the host's seven sections`)
  }
  const manualHeadings = [
    ['## 产品是什么', 'what the distribution is'],
    ['## 〇、安装前提', 'prerequisites'],
    ['## 一、安装', 'install'],
    ['## 二、验证安装', 'verify'],
    ['## 三、配置与目录', 'configuration'],
    ['## 四、升级与卸载', 'upgrade & uninstall'],
    ['## 五、Headless / 自动化', 'headless overlay'],
    ['## 六、安全与常见问题', 'security & troubleshooting'],
  ] as const
  const manualLines = manual.split('\n')
  for (const [heading, label] of manualHeadings) {
    if (!manualLines.some(line => line.startsWith(heading))) problems.push(`manual: missing "${heading}" (${label}) — the install manual keeps the eight-section skeleton`)
  }
  return problems
}
