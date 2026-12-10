/**
 * Node-side tsdown build for `dsh-smart-assistant` (Phase 0 verified config).
 *
 * Deliberately a zero-import plain object export (pnpm strict layout).
 * Bundles `src/core` JS and `.d.ts` directly into `lib/` via relative imports so the published
 * tarball is 100% self-contained (publication closure guarded by Gate 12 + release-smoke).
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
  dts: {},
  sourcemap: false,
  minify: false,
  clean: false,
  deps: {
    neverBundle: [/^@deepseek-ai\//, /^node:/, 'yaml'],
  },
}
