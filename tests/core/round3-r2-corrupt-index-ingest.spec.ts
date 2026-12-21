/**
 * Round-3 remediation (R2) — a present-but-unparseable knowledge index.yaml is fail-closed:
 * ingest must refuse instead of silently overwriting it and downgrading classification/trust
 * (BUG-742).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { discoverKnowledgeDirectory } from 'cabinet-core'
import { ingestFileIntoKnowledgeDir } from '../../packages/dsh-smart-assistant/src/host/host-fs-gateway.ts'

const TMP_BASE = fileURLToPath(new URL('../../runtime/tmp/vitest/round3-r2', import.meta.url))
const roots: string[] = []
function tempRoot(prefix: string): string {
  mkdirSync(TMP_BASE, { recursive: true })
  const dir = mkdtempSync(join(TMP_BASE, prefix))
  roots.push(dir)
  return dir
}
afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

function discoverShared(dataDir: string) {
  return discoverKnowledgeDirectory(dataDir, {
    defaultId: 'shared-knowledge', defaultTitle: 'S', defaultDescription: '',
    scope: 'shared', relDir: 'shared/knowledge',
    defaultClassification: 'internal', defaultTrust: 'curated',
  })
}

describe('Round-3 R2: corrupt knowledge index is fail-closed on ingest', () => {
  it('BUG-742 corrupt index.yaml refuses ingest and never downgrades classification/trust', () => {
    const root = tempRoot('742-')
    const dataDir = join(root, 'cabinet')
    const kb = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kb, { recursive: true })
    const corrupt = 'collections: [unclosed\n'
    writeFileSync(join(kb, 'index.yaml'), corrupt, 'utf8')
    writeFileSync(join(kb, 'board.md'), 'BOARD\n', 'utf8')

    const before = discoverShared(dataDir)
    expect(before[0]?.classification).toBe('confidential')
    expect(before[0]?.trust).toBe('external-untrusted')

    const src = join(root, 'new.md')
    writeFileSync(src, 'NEW CONTENT\n', 'utf8')
    expect(() => ingestFileIntoKnowledgeDir({
      sourceCanonicalPath: src,
      targetDir: kb,
      fileName: 'new.md',
      indexMeta: {
        id: 'shared-knowledge', title: 'S', description: 'd',
        classification: 'internal', trust: 'curated',
      },
    })).toThrow(/index/i)

    // The corrupt index is preserved byte-for-byte; no new document landed; discovery stays locked down.
    expect(readFileSync(join(kb, 'index.yaml'), 'utf8')).toBe(corrupt)
    const after = discoverShared(dataDir)
    expect(after[0]?.classification).toBe('confidential')
    expect(after[0]?.trust).toBe('external-untrusted')
    expect(after[0]?.docCount).toBe(before[0]?.docCount)
  })
})
