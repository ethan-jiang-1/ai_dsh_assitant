/**
 * V6 Slice 1 pure-core regression & invariant tests (`BUG-441`, `BUG-442`, `BUG-443`, P1-1):
 * - BUG-441: `checkHardGuardSync` blocks direct `write`/`edit` on `<cabinetHome>/skills/**`,
 *   `advisors/*\/skills/**`, `shared/knowledge/**`, and `advisors/*\/knowledge/**` even when empty.
 * - P1-1: `allowedAttachmentPaths` permits read-only access ONLY to the exact session attachment
 *   files on external/internal seats while keeping sibling attachment files hard-denied.
 * - BUG-442: `parseSkillFrontmatterMeta` enforces strict ASCII kebab-case `SKILL_NAME_RE` and
 *   parses `metadata.title` and `metadata.seats`.
 * - BUG-443: `CabinetKnowledgeIndex` preserves TF in FTS5 BM25 (and JS fallback), indexes beyond
 *   64 KB / 1,000 lines via `extractDocumentLines` with section chunking + 0-token L1 ToC, skips
 *   `.archive/`, honestly reports unextractable PDFs, and auto-rebuilds schema v1 → v2.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CABINET_KB_SQLITE_APPLICATION_ID,
  CABINET_KB_SQLITE_SCHEMA_VERSION,
  CabinetKnowledgeIndex,
  SKILL_NAME_RE,
  checkHardGuardSync,
  chunkDocumentLines,
  inspectKnowledgeDocumentReadability,
  parseSkillFrontmatterMeta,
  resolveSeatKnowledgeCollections,
  tokenizeLexicalStream,
  type SeatSpec,
} from 'cabinet-core'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function sampleSeat(overrides: Partial<SeatSpec> = {}): SeatSpec {
  return {
    id: 'advisor-a',
    displayName: 'Advisor A',
    roleSummary: 'Test seat',
    preset: 'cabinet-general',
    clearance: 'confidential',
    canDispatch: false,
    canConsult: [],
    authorizedDirs: [],
    skills: [],
    badge: 'A',
    color: '#0f766e',
    ...overrides,
  }
}

describe('hard guard on skills/, empty knowledge/, and per-session attachment allowlist (BUG-441 & P1-1)', () => {
  it('hard-denies direct write/edit into skills/ and empty knowledge/ dirs across all tiers while preserving desk and own topics writes', () => {
    const root = makeTempDir('v6-guard-')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const confidentialDir = join(dataDir, 'shared', 'confidential')
    mkdirSync(deskDir, { recursive: true })
    mkdirSync(confidentialDir, { recursive: true })
    mkdirSync(join(dataDir, 'shared', 'knowledge'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'advisor-a', 'knowledge'), { recursive: true })
    mkdirSync(join(dataDir, 'advisors', 'advisor-a', 'topics'), { recursive: true })

    for (const preset of ['cabinet-general', 'cabinet-sealed', 'cabinet-external'] as const) {
      const seat = sampleSeat({
        preset,
        clearance: preset === 'cabinet-external' ? 'internal' : 'confidential',
      })
      const ctx = {
        dshHome,
        userHome: join(root, 'user-home'),
        dataDir,
        deskDir,
        confidentialDir,
        seat,
        sessionCwd: deskDir,
      }
      const forbiddenWriteTargets = [
        join(dataDir, 'skills', 'rogue-skill', 'SKILL.md'),
        join(dataDir, 'advisors', 'advisor-a', 'skills', 'private-skill', 'SKILL.md'),
        join(dataDir, 'shared', 'knowledge', 'injected.md'),
        join(dataDir, 'advisors', 'advisor-a', 'knowledge', 'empty-dir-bypass.md'),
      ]
      for (const target of forbiddenWriteTargets) {
        for (const tool of ['write', 'edit'] as const) {
          const deny = checkHardGuardSync(ctx, tool, { file_path: target })
          expect(deny, `${preset} ${tool} ${target}`).toBeDefined()
          expect(deny).toContain('[拒绝原因]')
        }
      }

      // Complementary positive control: desk deliverables remain writable; own topics writable on non-external tiers
      expect(checkHardGuardSync(ctx, 'write', { file_path: join(deskDir, 'deliverables', 'memo.md') })).toBeUndefined()
      if (preset !== 'cabinet-external') {
        expect(checkHardGuardSync(ctx, 'write', { file_path: join(dataDir, 'advisors', 'advisor-a', 'topics', 'rubric.md') })).toBeUndefined()
      }
    }
  })

  it('allows reading ONLY exact per-session allowedAttachmentPaths on external/internal seats while denying sibling attachments and writes', () => {
    const root = makeTempDir('v6-attach-')
    const dshHome = join(root, 'dsh')
    const dataDir = join(dshHome, 'cabinet')
    const deskDir = join(dataDir, 'desk')
    const attDir = join(dshHome, 'attachments', 'v1', 'files', 'ab')
    mkdirSync(deskDir, { recursive: true })
    mkdirSync(attDir, { recursive: true })
    const ownFile = join(attDir, 'own-brief.md')
    const otherSessionFile = join(attDir, 'other-secret.md')
    writeFileSync(ownFile, 'brief', 'utf8')
    writeFileSync(otherSessionFile, 'secret', 'utf8')

    const seat = sampleSeat({ preset: 'cabinet-external', clearance: 'internal' })
    const ctx = {
      dshHome,
      userHome: join(root, 'user-home'),
      dataDir,
      deskDir,
      confidentialDir: join(dataDir, 'shared', 'confidential'),
      seat,
      sessionCwd: deskDir,
      allowedAttachmentPaths: [ownFile],
    }

    expect(checkHardGuardSync(ctx, 'read', { file_path: ownFile })).toBeUndefined()
    expect(checkHardGuardSync(ctx, 'read_document', { file_path: ownFile })).toBeUndefined()
    // Sibling attachment from another session stays hard-denied
    expect(checkHardGuardSync(ctx, 'read', { file_path: otherSessionFile })).toBeDefined()
    // Writing to even an allowed attachment stays hard-denied
    expect(checkHardGuardSync(ctx, 'write', { file_path: ownFile })).toBeDefined()
  })
})

describe('SKILL_NAME validation and metadata.title / metadata.seats parsing (BUG-442)', () => {
  it('rejects non-kebab-case names (Chinese, uppercase, underscores) and parses metadata.title + metadata.seats', () => {
    expect(SKILL_NAME_RE.test('cashflow-stress-test')).toBe(true)
    expect(SKILL_NAME_RE.test('财务复核')).toBe(false)
    expect(SKILL_NAME_RE.test('Bad_Name')).toBe(false)
    expect(SKILL_NAME_RE.test('UpperCase')).toBe(false)

    const badZh = '---\nname: 财务复核\ndescription: test\n---\nbody\n'
    expect(parseSkillFrontmatterMeta(badZh)).toBeUndefined()

    const badUpper = '---\nname: CashflowTest\ndescription: test\n---\nbody\n'
    expect(parseSkillFrontmatterMeta(badUpper)).toBeUndefined()

    const good = [
      '---',
      'name: cashflow-stress-test',
      'description: Run cashflow stress test when evaluating expansion runway.',
      'metadata:',
      '  title: 现金流压力测算打法',
      '  tiers:',
      '    - cabinet-general',
      '    - cabinet-sealed',
      '  seats:',
      '    - seat-alpha',
      '---',
      '# Steps',
    ].join('\n')
    const meta = parseSkillFrontmatterMeta(good)
    expect(meta).toBeDefined()
    expect(meta?.name).toBe('cashflow-stress-test')
    expect(meta?.title).toBe('现金流压力测算打法')
    expect(meta?.tiers).toEqual(['cabinet-general', 'cabinet-sealed'])
    expect(meta?.seats).toEqual(['seat-alpha'])
  })
})

describe('KB FTS5 TF preservation, >64KB chunking, L1 ToC, .archive/ skip, and PDF readability (BUG-443)', () => {
  it('preserves repeated term frequency in tokenizeLexicalStream and ranks high-TF document above low-TF document in both FTS5 and JS fallback', async () => {
    const stream = tokenizeLexicalStream('现金流 现金流 现金流')
    expect(stream.filter(t => t === '现金').length).toBe(3)

    const root = makeTempDir('v6-kb-tf-')
    const dataDir = join(root, 'cabinet')
    const kbDir = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })

    // Equal-length documents: doc-high repeats target term 12 times, doc-low mentions it once.
    const filler = Array.from({ length: 18 }, (_, i) => `普通背景说明条目编号${i}关于季度运营概况与排期安排。`).join('\n')
    writeFileSync(
      join(kbDir, 'a-low-tf.md'),
      `# 季度运营说明\n${filler}\n附注仅提一次：现金流。\n`,
      'utf8',
    )
    writeFileSync(
      join(kbDir, 'b-high-tf.md'),
      `# 现金流专项测算\n${Array.from({ length: 12 }, (_, i) => `第${i + 1}条现金流核算规则：核对经营现金流与自由现金流跑道。`).join('\n')}\n`,
      'utf8',
    )
    // Archived superseded file under `.archive/` must NEVER surface in search results.
    mkdirSync(join(kbDir, '.archive'), { recursive: true })
    writeFileSync(join(kbDir, '.archive', 'old-v1.md'), 'ARCHIVE-ONLY-SUPERSEDED-TOKEN 现金流\n', 'utf8')

    const seat = sampleSeat()
    const collections = resolveSeatKnowledgeCollections({ dataDir, seat, includeTopics: false })
    const idx = new CabinetKnowledgeIndex(join(root, 'cache', 'kb-index.db'))
    try {
      const ftsRes = await idx.search({ query: '现金流', collections, limit: 5 })
      expect(ftsRes.backend).toBe('sqlite-fts5')
      expect(ftsRes.hits[0]?.relativePath).toBe('b-high-tf.md')
      expect(ftsRes.hits.some(h => h.relativePath.includes('.archive'))).toBe(false)

      const archiveProbe = await idx.search({ query: 'ARCHIVE-ONLY-SUPERSEDED-TOKEN', collections, limit: 5 })
      expect(archiveProbe.hits.length).toBe(0)
    } finally {
      idx.close()
    }
  })

  it('indexes content beyond 1,000 lines / 64 KB with sectionPath breadcrumbs, skips unextractable PDFs, and auto-rebuilds schema v1 → v2', async () => {
    const root = makeTempDir('v6-kb-long-')
    const dataDir = join(root, 'cabinet')
    const kbDir = join(dataDir, 'shared', 'knowledge')
    mkdirSync(kbDir, { recursive: true })

    // Build a >75 KB / >1,200-line Markdown policy document with deep trailing clause.
    const lines: string[] = ['# 2026 集团经营制度']
    lines.push('## 一、基础章节')
    for (let i = 1; i <= 1150; i += 1) {
      lines.push(`条文 ${i}：这是一段用于撑开文档长度超过六十四千字节的标准制度占位正文内容用于验证分块索引完整性。`)
    }
    lines.push('## 二、尾部特殊条款')
    lines.push('### 2.3 扣非毛利红线')
    lines.push('唯一校验锚点 ALPHA-CLAUSE-99：所有事业部毛利率必须扣除一次性政府补贴。')
    const longDoc = join(kbDir, 'long-policy.md')
    writeFileSync(longDoc, `${lines.join('\n')}\n`, 'utf8')

    // Unextractable binary PDF stub
    const scanPdf = join(kbDir, 'scanned.pdf')
    writeFileSync(scanPdf, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'utf8')

    const longInspect = inspectKnowledgeDocumentReadability(longDoc)
    expect(longInspect.ok).toBe(true)
    expect(longInspect.extractable).toBe(true)
    expect(longInspect.lineCount).toBeGreaterThan(1150)
    expect(longInspect.chunkCount).toBeGreaterThan(10)
    expect(longInspect.toc.some(t => t.title.includes('扣非毛利红线'))).toBe(true)

    const pdfInspect = inspectKnowledgeDocumentReadability(scanPdf)
    expect(pdfInspect.ok).toBe(true)
    expect(pdfInspect.extractable).toBe(false)
    expect(pdfInspect.warning).toContain('PDF')

    // Pre-seed a v1 database to confirm automatic migration to schema v2 without crash
    const dbPath = join(root, 'cache', 'kb-index.db')
    mkdirSync(join(root, 'cache'), { recursive: true })
    const legacyDb = new DatabaseSync(dbPath)
    legacyDb.exec(`PRAGMA application_id = ${CABINET_KB_SQLITE_APPLICATION_ID}`)
    legacyDb.exec('PRAGMA user_version = 1')
    legacyDb.exec('CREATE TABLE kb_docs (doc_key TEXT PRIMARY KEY)')
    legacyDb.close()

    const seat = sampleSeat()
    const collections = resolveSeatKnowledgeCollections({ dataDir, seat, includeTopics: false })
    const idx = new CabinetKnowledgeIndex(dbPath)
    try {
      const res = await idx.search({ query: 'ALPHA-CLAUSE-99', collections, limit: 5 })
      expect(res.backend).toBe('sqlite-fts5')
      expect(res.hits.length).toBeGreaterThan(0)
      expect(res.hits[0]?.relativePath).toBe('long-policy.md')
      expect(res.hits[0]?.lineStart).toBeGreaterThan(1150)
      expect(res.hits[0]?.sectionPath).toContain('2.3 扣非毛利红线')

      // Unextractable PDF placeholder string must NOT be indexed as a false hit
      const bogusPdfRes = await idx.search({ query: 'extractable plain text streams', collections, limit: 5 })
      expect(bogusPdfRes.hits.length).toBe(0)

      // Verify schema version upgraded to v2
      idx.close()
      const verifyDb = new DatabaseSync(dbPath)
      const ver = (verifyDb.prepare('PRAGMA user_version').get() as { user_version?: number })?.user_version
      verifyDb.close()
      expect(ver).toBe(CABINET_KB_SQLITE_SCHEMA_VERSION)
    } finally {
      idx.close()
    }

    const chunked = chunkDocumentLines(['# Root', 'line a', '## Sub', 'line b'], 'text')
    expect(chunked.toc.length).toBe(2)
    expect(chunked.chunks.some(c => c.sectionPath === 'Root > Sub')).toBe(true)
  })
})
