/**
 * One React per test process — the invariant behind the client integration suites.
 *
 * A clean Linux install hoists a second React into `vendor/dsh/node_modules`; externalized CJS
 * (`use-sync-external-store`, `react-dom`) resolves `react` with Node's resolver and cannot see
 * Vite aliases, so the vendored sources and the renderer ended up on different copies and the
 * hooks dispatcher was null on CI only (`Cannot read properties of null (reading 'useRef')`).
 *
 * `checks/test/preload.ts` redirects bare `react`/`react-dom` requires to the repo-root copy.
 * This test pins that: resolving `react` from a vendored location must land on the same file as
 * resolving it from the repo root. On a warm macOS checkout both point at the root copy already,
 * so the assertion is trivially true there — on a clean Linux install it is the regression guard.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const requires = {
  root: createRequire(join(repoRoot, 'package.json')),
  vendor: createRequire(join(repoRoot, 'vendor/dsh/package.json')),
}

describe('single React instance', () => {
  it('resolves react, react-dom and jsx-runtime to the root copy from any parent', () => {
    for (const request of ['react', 'react-dom', 'react/jsx-runtime']) {
      expect(requires.vendor.resolve(request), `${request} must come from the root copy`)
        .toBe(requires.root.resolve(request))
    }
  })
})
