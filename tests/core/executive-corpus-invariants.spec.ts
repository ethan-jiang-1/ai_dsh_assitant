/**
 * Rung 2 — Shared Chinese-Executive & Adversarial Corpus Invariants (`cabinet-core`).
 *
 * Runs one shared realistic bilingual financial corpus across every pure verifier & brain parser
 * so future regex/parser refactors never silently break Chinese financial prose, subheadings,
 * URL-encoded/percent filenames, RFC 4180 CSVs, or adversarial decompression/entity inputs
 * (systemic guard for BUG-134, 136, 140, 141, 149, 150, 165, 166, 167).
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkArithmetic,
  checkCitations,
  checkDecisionMemo,
  checkRelativeLinks,
  citationsFromRecord,
  classifyScript,
  crossCheckDeclaredNumbers,
  extractDocumentText,
  parseAndApplyConsolidation,
  parseCommitmentsMarkdown,
  readAdvisorTopics,
  recordCommitment,
  renderCommitmentsMarkdown,
  runOfflineCalc,
} from '../../packages/dsh-smart-assistant/src/core/index.ts'
import {
  EXECUTIVE_MEMO_CORPUS,
  FINANCIAL_NUMBER_CASES,
  HOSTILE_NUMBER_MISMATCH_CASES,
  RFC4180_MULTILINE_CSV,
  SPARSE_XLSX_SHARED_STRINGS_XML,
  SPARSE_XLSX_SHEET_XML,
} from './helpers/executive-corpus.ts'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const TMP_ROOT = join(REPO_ROOT, 'runtime', 'tmp', 'vitest')

const tempDirs: string[] = []
function makeTmp(prefix: string): string {
  mkdirSync(TMP_ROOT, { recursive: true })
  const dir = mkdtempSync(join(TMP_ROOT, prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

/** Build a minimal valid ZIP buffer containing one deflate-compressed entry. */
function buildSingleEntryZip(entryName: string, payload: Buffer): Buffer {
  const nameBuf = Buffer.from(entryName, 'utf8')
  const comp = deflateRawSync(payload)
  const local = Buffer.alloc(30 + nameBuf.length)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(comp.length, 18)
  local.writeUInt32LE(payload.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  nameBuf.copy(local, 30)

  const cdOffset = local.length + comp.length
  const cd = Buffer.alloc(46 + nameBuf.length)
  cd.writeUInt32LE(0x02014b50, 0)
  cd.writeUInt16LE(20, 4)
  cd.writeUInt16LE(20, 6)
  cd.writeUInt16LE(8, 10)
  cd.writeUInt32LE(comp.length, 20)
  cd.writeUInt32LE(payload.length, 24)
  cd.writeUInt16LE(nameBuf.length, 28)
  cd.writeUInt32LE(0, 42)
  nameBuf.copy(cd, 46)

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(cdOffset, 16)

  return Buffer.concat([local, comp, cd, eocd])
}

describe('Executive bilingual & adversarial corpus invariants (cabinet-core)', () => {
  it('verifies division expressions, Chinese/financial numbers, subheadings, encoded/percent links, and Chinese citations together', () => {
    const dir = makeTmp('exec-corpus-')
    writeFileSync(join(dir, '100%_budget.md'), '# 100% 费用拆解\n总额 75,000\n', 'utf8')
    writeFileSync(join(dir, '报告.md'), '# 报告正文\n', 'utf8')
    mkdirSync(join(dir, 'subdir'), { recursive: true })

    // 1. Arithmetic gate: every division expression classifies as expression and recomputes cleanly.
    for (const c of FINANCIAL_NUMBER_CASES) {
      expect(classifyScript(c.expression), `classifyScript(${c.expression})`).toBe('expression')
    }
    const arith = checkArithmetic(
      FINANCIAL_NUMBER_CASES.map(c => ({ label: c.label, value: c.value, script: c.expression })),
      [],
    )
    expect(arith.kind).toBe('ok')
    if (arith.kind === 'ok') {
      expect(arith.value.problems).toEqual([])
      expect(arith.value.recomputed).toBe(FINANCIAL_NUMBER_CASES.length)
    }

    // 2. Declared numbers match realistic Chinese/financial formatting in the memo body.
    const cross = crossCheckDeclaredNumbers(
      EXECUTIVE_MEMO_CORPUS,
      FINANCIAL_NUMBER_CASES.map(c => ({ label: c.label, value: c.value, kind: 'figure' as const })),
    )
    expect(cross.mismatches).toEqual([])

    // 3. Decision memo gate: H1 alias + subheadings under ## + fenced code block comments.
    const memo = checkDecisionMemo(EXECUTIVE_MEMO_CORPUS)
    expect(memo.kind).toBe('ok')
    if (memo.kind === 'ok') {
      expect(memo.value.sectionsFound).toEqual(['Facts', 'Assumptions', 'Options', 'Recommendation', 'Open questions'])
      expect(memo.value.placeholders).toEqual([])
      expect(memo.value.backfills).toEqual([])
    }

    // 4. Relative links: literal `%`, URL-encoded Chinese, and code-block fake link.
    const links = checkRelativeLinks(EXECUTIVE_MEMO_CORPUS, dir)
    expect(links.problems).toEqual([])

    // 5. Citations: Chinese `## 依据` extracted and verified; directory citation rejected.
    const extracted = citationsFromRecord(EXECUTIVE_MEMO_CORPUS)
    expect(extracted.length).toBe(1)
    expect(extracted[0]?.target).toBe('100%_budget.md')
    const citeOk = checkCitations(dir, extracted)
    expect(citeOk.kind === 'ok' && citeOk.value.problems).toEqual([])
    const citeDir = checkCitations(dir, [{ target: 'subdir', claim: 'directory is not a file' }])
    expect(citeDir.kind === 'ok' && citeDir.value.problems.length).toBeGreaterThan(0)
  })

  it('bounds document-reader against ZIP bombs, giant single lines, and malformed/hex XML entities', () => {
    const dir = makeTmp('doc-corpus-')

    // 1. Giant single-line JSON cannot bypass maxChars.
    const giantLine = join(dir, 'minified.json')
    writeFileSync(giantLine, `{"k":"${'A'.repeat(200_000)}"}`, 'utf8')
    const resLine = extractDocumentText(giantLine, { maxChars: 1000 })
    expect(resLine.ok).toBe(true)
    if (resLine.ok) {
      expect(resLine.content.length).toBeLessThanOrEqual(1100)
      expect(resLine.truncated).toBe(true)
    }

    // 2. ZIP bomb (highly compressible 30 MB XML inside tiny .docx) is safely bounded without OOM.
    const hugeXml = Buffer.from(`<w:document><w:body><w:p><w:t>${'0'.repeat(30 * 1024 * 1024)}</w:t></w:p></w:body></w:document>`, 'utf8')
    const bombDocx = join(dir, 'bomb.docx')
    writeFileSync(bombDocx, buildSingleEntryZip('word/document.xml', hugeXml))
    const resBomb = extractDocumentText(bombDocx, { maxChars: 1000 })
    if (resBomb.ok) {
      expect(resBomb.content.length).toBeLessThanOrEqual(1100)
    }

    // 3. Out-of-range numeric entity never throws, &amp;lt; does not double-unescape, hex &#x4E2D; decodes.
    const entityXml = Buffer.from(
      '<w:document><w:body><w:p><w:t>Literal &amp;lt;b&amp;gt; &#x4E2D;&#x6587; &#99999999;</w:t></w:p></w:body></w:document>',
      'utf8',
    )
    const entityDocx = join(dir, 'entities.docx')
    writeFileSync(entityDocx, buildSingleEntryZip('word/document.xml', entityXml))
    const resEntity = extractDocumentText(entityDocx)
    expect(resEntity.ok).toBe(true)
    if (resEntity.ok) {
      expect(resEntity.content).toContain('&lt;b&gt;')
      expect(resEntity.content).toContain('中文')
    }
  })

  it('preserves RFC 4180 multiline CSV in cabinet_calc and preserves brain consolidation/commitments/emoji fidelity', async () => {
    const dir = makeTmp('brain-corpus-')
    const csvPath = join(dir, 'ledger.csv')
    writeFileSync(csvPath, RFC4180_MULTILINE_CSV, 'utf8')

    // 1. RFC 4180 CSV with BOM, quoted newline, doubled quotes, and thousands comma.
    const calc = await runOfflineCalc(
      'const rows = readCsv(\'ledger.csv\'); return { count: rows.length, r0: rows[0], r1: rows[1] }',
      [dir],
      dir,
    )
    expect(calc.ok).toBe(true)
    expect(calc.result).toEqual({
      count: 2,
      r0: { item: '研发服务器', note: '第一行说明\n第二行含"引号"与逗号,补充', amount: '1,234.56' },
      r1: { item: '办公采购', note: '正常单行', amount: '500' },
    })

    // 2. Consolidation: delete/rewrite freeze conflicts instead of silently overwriting; both preserve `$&` literally.
    const baseMem = '- 研发预算上限 100 万\n- 市场预算保持稳定\n- 法务条款不变\n'
    const cons = parseAndApplyConsolidation({
      currentMemory: baseMem,
      rawOutput: JSON.stringify({
        operations: [
          { op: 'delete', targetText: '研发预算上限 100 万', importance: 3 },
          { op: 'rewrite', targetText: '市场预算保持稳定', text: '市场预算按 $& 120% 封顶', importance: 3 },
        ],
      }),
      targetFile: 'USER.md',
      sessionId: 'session-corpus-1',
      untrustedInput: false,
    })
    // B3-P1-3: deletes are frozen conflicts; the standing line and its siblings stay intact.
    expect(cons.nextMemory).toContain('研发预算上限 100 万')
    // BUG-699: a rewrite without `contradicts` freezes as a conflict; the literal text is preserved there.
    expect(cons.nextMemory).toContain('市场预算保持稳定')
    expect(cons.nextMemory).not.toContain('$& 120%')
    expect(cons.newConflicts.some(c => c.proposedClaim.includes('市场预算按 $& 120% 封顶'))).toBe(true)
    expect(cons.newConflicts.some(c => c.proposedClaim === '[delete] 研发预算上限 100 万')).toBe(true)
    expect(cons.nextMemory).toContain('法务条款不变')

    // 3. Commitments round-trip with `<!--` / `-->` never loses `sourceSessionId`.
    const recorded = recordCommitment([], {
      text: '完成 `A` --> `B` 架构迁移 <!-- 备注 -->',
      quote: '周五前把 A --> B 方案给我',
      sourceSessionId: 'session-commit-real',
      sourceTurn: 3,
    })
    const reparsed = parseCommitmentsMarkdown(renderCommitmentsMarkdown(recorded.entries))
    expect(reparsed).toHaveLength(1)
    expect(reparsed[0]?.sourceSessionId).toBe('session-commit-real')

    // 4. Advisor topic summary never splits a UTF-16 emoji surrogate pair.
    const advDir = join(dir, 'advisors', 'demo', 'topics')
    mkdirSync(advDir, { recursive: true })
    writeFileSync(join(advDir, 'hot.md'), `# 热点\n${'a'.repeat(159)}🔥tail\n`, 'utf8')
    const topics = readAdvisorTopics(dir, 'demo')
    expect(topics).toHaveLength(1)
    const lastUnit = topics[0]!.summary.charCodeAt(topics[0]!.summary.length - 1)
    expect(lastUnit >= 0xd800 && lastUnit <= 0xdbff).toBe(false)

    // Read-only topic discovery stays fail-open when the topics directory escapes via symlink.
    const outside = makeTmp('topics-outside-')
    writeFileSync(join(outside, 'secret.md'), '# Secret\n', 'utf8')
    rmSync(advDir, { recursive: true, force: true })
    symlinkSync(outside, advDir, 'dir')
    expect(readAdvisorTopics(dir, 'demo')).toEqual([])
  })

  it('fails closed on hostile negative/compound/SI numbers and preserves sparse XLSX column alignment (BUG-368/370)', () => {
    for (const c of HOSTILE_NUMBER_MISMATCH_CASES) {
      const check = crossCheckDeclaredNumbers(c.hostileText, [{ label: c.label, value: c.value, kind: 'figure' }])
      expect(check.mismatches, `hostile case "${c.label}" must fail closed`).toHaveLength(1)
    }

    // Build a two-entry XLSX zip with sharedStrings (<si/>) and sparse columns (A1 + D1)
    const dir = makeTmp('xlsx-sparse-')
    const buildMultiZip = (entries: ReadonlyArray<{ name: string; data: Buffer }>): Buffer => {
      const locals: Buffer[] = []
      const cds: Buffer[] = []
      let offset = 0
      for (const e of entries) {
        const nameBuf = Buffer.from(e.name, 'utf8')
        const comp = deflateRawSync(e.data)
        const local = Buffer.alloc(30 + nameBuf.length)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(8, 8)
        local.writeUInt32LE(comp.length, 18)
        local.writeUInt32LE(e.data.length, 22)
        local.writeUInt16LE(nameBuf.length, 26)
        nameBuf.copy(local, 30)
        locals.push(local, comp)

        const cd = Buffer.alloc(46 + nameBuf.length)
        cd.writeUInt32LE(0x02014b50, 0)
        cd.writeUInt16LE(20, 4)
        cd.writeUInt16LE(20, 6)
        cd.writeUInt16LE(8, 10)
        cd.writeUInt32LE(comp.length, 20)
        cd.writeUInt32LE(e.data.length, 24)
        cd.writeUInt16LE(nameBuf.length, 28)
        cd.writeUInt32LE(offset, 42)
        nameBuf.copy(cd, 46)
        cds.push(cd)
        offset += local.length + comp.length
      }
      const cdBuf = Buffer.concat(cds)
      const eocd = Buffer.alloc(22)
      eocd.writeUInt32LE(0x06054b50, 0)
      eocd.writeUInt16LE(entries.length, 8)
      eocd.writeUInt16LE(entries.length, 10)
      eocd.writeUInt32LE(cdBuf.length, 12)
      eocd.writeUInt32LE(offset, 16)
      return Buffer.concat([...locals, cdBuf, eocd])
    }
    const xlsxPath = join(dir, 'sparse.xlsx')
    writeFileSync(xlsxPath, buildMultiZip([
      { name: 'xl/sharedStrings.xml', data: Buffer.from(SPARSE_XLSX_SHARED_STRINGS_XML, 'utf8') },
      { name: 'xl/worksheets/sheet1.xml', data: Buffer.from(SPARSE_XLSX_SHEET_XML, 'utf8') },
    ]))
    const res = extractDocumentText(xlsxPath)
    expect(res.ok).toBe(true)
    if (res.ok) {
      // Self-closing <si/> keeps index 2 ("合计") intact, and empty B/C columns are preserved (not shifted left)
      expect(res.content).toContain('项目\t\t\t合计')
      expect(res.content).toContain('研发\t\t\t8800')
    }
  })
})
