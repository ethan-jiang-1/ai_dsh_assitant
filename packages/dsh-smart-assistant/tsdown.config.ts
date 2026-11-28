/**
 * Browser-side tsdown build for `dsh-smart-assistant/client`.
 *
 * Zero-import plain object export. Emits a single classic-script IIFE bundle (`lib/client/index.js`)
 * with zero sourcemaps and zero ESM import/export statements so DSH's combo script loader parses it cleanly.
 */
export default {
  entry: 'src/client/index.ts',
  outDir: 'lib/client',
  format: 'iife',
  outputOptions: { entryFileNames: '[name].js' },
  platform: 'browser',
  target: 'es2024',
  minify: false,
  sourcemap: false,
  clean: false,
}
