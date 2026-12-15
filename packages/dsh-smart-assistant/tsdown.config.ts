/**
 * Browser-side tsdown build for `dsh-smart-assistant/client`.
 *
 * Emits a classic-script CJS factory (`lib/client/index.js`) wrapped in
 * `window.__ModuleLoader__.load({ id: 'dsh-smart-assistant', factory: (require) => { ... } })`,
 * sharing React and DSH UI runtime modules through the shell module table while compiling
 * `*.module.css` and `*.css?inline` via deterministic `lightningcss`.
 */
import { readFile } from 'node:fs/promises'
import { dirname, relative, resolve as resolvePath, sep } from 'node:path'
import { transform } from 'lightningcss'
import type { TsdownPlugin, UserConfig } from 'tsdown'

const PLUGIN_ID = 'dsh-smart-assistant'
const PACKAGE_DIR = import.meta.dirname
const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const INLINE_CSS_VIRTUAL_PREFIX = '\0dsh-inline-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'
const INLINE_CSS_QUERY = '?inline'

/** Exact browser platform modules mirrored from `@deepseek-ai/dsh-client-web` without importing `vendor/`. */
const PLATFORM_MODULES = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
])

/**
 * Whether a specifier stays a module-table `require`. Mirrors upstream
 * `coversRequest` (`packages/client/tsdown.client.ts`): the module table resolves a
 * `<specifier>/client` it does not hold exactly through `stripClientSuffix`, so both spellings of a
 * requested row resolve to the same entry.
 */
const stripClientSuffix = (specifier: string): string =>
  specifier.endsWith('/client') ? specifier.slice(0, -'/client'.length) : specifier
const isPlatformExternal = (specifier: string): boolean =>
  PLATFORM_MODULES.has(specifier) || PLATFORM_MODULES.has(stripClientSuffix(specifier))

const posixRelativeToPackage = (absPath: string): string =>
  relative(PACKAGE_DIR, absPath).split(sep).join('/')

function styleInjectionModule(relPath: string, css: string, classMap: Readonly<Record<string, string>>): string {
  const tagId = `${PLUGIN_ID}/${relPath}`
  return [
    `const css = ${JSON.stringify(css)};`,
    `const tagId = ${JSON.stringify(tagId)};`,
    'if (typeof document !== \'undefined\' && document.querySelector(\'style[data-plugin-css=\' + JSON.stringify(tagId) + \']\') === null) {',
    '  const tag = document.createElement(\'style\');',
    `  tag.dataset.plugin = ${JSON.stringify(PLUGIN_ID)};`,
    '  tag.dataset.pluginCss = tagId;',
    '  tag.textContent = css;',
    '  document.head.appendChild(tag);',
    '}',
    `export default ${JSON.stringify(classMap)};`,
  ].join('\n')
}

function bundlePurityPlugin(): TsdownPlugin {
  return {
    name: 'dsh-client-bundle-purity',
    resolveId(source: string) {
      if (source.startsWith('node:')) {
        throw new Error(`client bundle purity: Node builtin "${source}" is forbidden in browser client bundle`)
      }
      if (!source.startsWith('@deepseek-ai/')) return null
      if (isPlatformExternal(source)) return null
      throw new Error(
        `client bundle purity: "${source}" is not in PLATFORM_MODULES — `
        + 'browser client may only import shared platform modules or type-only declarations',
      )
    },
  }
}

const toVirtualCssId = (prefix: string, source: string, importer: string | undefined): string => {
  const abs = importer !== undefined ? resolvePath(dirname(importer), source) : resolvePath(PACKAGE_DIR, source)
  return prefix + posixRelativeToPackage(abs) + CSS_VIRTUAL_SUFFIX
}

const fromVirtualCssId = (virtualId: string, prefix: string): { relPath: string; fileId: string } => {
  const relPath = virtualId.slice(prefix.length, -CSS_VIRTUAL_SUFFIX.length)
  return { relPath, fileId: resolvePath(PACKAGE_DIR, relPath) }
}

function cssModulesInlinePlugin(): TsdownPlugin {
  return {
    name: 'dsh-css-modules-inline',
    resolveId(source: string, importer: string | undefined) {
      if (!source.endsWith('.module.css')) return null
      return toVirtualCssId(CSS_VIRTUAL_PREFIX, source, importer)
    },
    async load(virtualId: string) {
      if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX)) return null
      const { relPath, fileId } = fromVirtualCssId(virtualId, CSS_VIRTUAL_PREFIX)
      this.addWatchFile(fileId)
      const source = await readFile(fileId)
      const { code, exports: cssExports } = transform({
        filename: relPath,
        code: source,
        cssModules: { pattern: 'dsha-[hash]_[local]' },
        minify: true,
      })
      const classMap: Record<string, string> = {}
      const sortedEntries = Object.entries(cssExports ?? {})
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      for (const [local, exp] of sortedEntries) {
        classMap[local] = exp.name
      }
      return styleInjectionModule(relPath, code.toString(), classMap)
    },
  }
}

function cssTextInlinePlugin(): TsdownPlugin {
  return {
    name: 'dsh-css-text-inline',
    resolveId(source: string, importer: string | undefined) {
      if (!source.endsWith(`.css${INLINE_CSS_QUERY}`)) return null
      return toVirtualCssId(INLINE_CSS_VIRTUAL_PREFIX, source.slice(0, -INLINE_CSS_QUERY.length), importer)
    },
    async load(virtualId: string) {
      if (!virtualId.startsWith(INLINE_CSS_VIRTUAL_PREFIX)) return null
      const { relPath, fileId } = fromVirtualCssId(virtualId, INLINE_CSS_VIRTUAL_PREFIX)
      this.addWatchFile(fileId)
      const source = await readFile(fileId)
      const { code } = transform({
        filename: relPath,
        code: source,
        minify: true,
      })
      return `export default ${JSON.stringify(code.toString())};`
    },
  }
}

const config: UserConfig = {
  entry: { index: 'src/client/index.ts' },
  outDir: 'lib/client',
  format: 'cjs',
  platform: 'browser',
  target: 'es2024',
  tsconfig: './tsconfig.client.json',
  dts: false,
  sourcemap: false,
  minify: false,
  clean: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  deps: {
    neverBundle: isPlatformExternal,
    alwaysBundle: (specifier: string) => !isPlatformExternal(specifier),
  },
  plugins: [
    bundlePurityPlugin(),
    cssModulesInlinePlugin(),
    cssTextInlinePlugin(),
  ],
  outputOptions: {
    entryFileNames: 'index.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    footer: 'return module.exports; } });',
  },
}

export default config
