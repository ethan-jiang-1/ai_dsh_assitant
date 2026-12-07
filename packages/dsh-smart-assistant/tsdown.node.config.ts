/**
 * Node-side tsdown build for `dsh-smart-assistant` (Phase 0 verified config).
 *
 * Deliberately a zero-import plain object export (pnpm strict layout).
 * Bundles `cabinet-core` JS and `.d.ts` directly into `lib/` so the published tarball is 100%
 * self-contained with zero leftover `cabinet-core` specifiers (enforced by Gate 12).
 */
export default {
  entry: {
    index: 'src/index.ts',
    roster: 'src/roster.ts',
  },
  outDir: 'lib',
  format: 'esm',
  outputOptions: { entryFileNames: '[name].js' },
  platform: 'node',
  target: 'node24',
  tsconfig: './tsconfig.host.json',
  dts: {
    resolve: ['cabinet-core'],
  },
  sourcemap: false,
  minify: false,
  clean: false,
  deps: {
    alwaysBundle: ['cabinet-core'],
    neverBundle: [/^@deepseek-ai\//, /^node:/, 'yaml'],
  },
}
