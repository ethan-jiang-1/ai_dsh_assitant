/**
 * Deliverable-contract state invariants: an explicit `状态:` line in a body `## 状态` section
 * closes a deliverable exactly like the header spelling (BUG-1083), while header draft/review
 * declarations keep their BUG-982 protection from body void banners.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { classifyDeliverableText, isDeliverableClosedOrVoid, loadDispatchRecords } from 'cabinet-core'

const temps: string[] = []
afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop()!, { recursive: true, force: true })
})

describe('deliverable contract: body 状态 section is an explicit state declaration', () => {
  it('closes a deliverable whose body 状态 section says 状态：已作废', () => {
    const body = '# 报告\n\n## 状态\n状态：已作废\n\n## 内容\n正文\n'
    expect(isDeliverableClosedOrVoid(body)).toBe(true)
    expect(classifyDeliverableText(body)).toBe('confirmed')

    // The header spelling keeps producing the same verdict.
    expect(isDeliverableClosedOrVoid('状态：已作废\n# 报告\n\n## 内容\n正文\n')).toBe(true)
    expect(classifyDeliverableText('# 报告\n\n## 状态\n状态：已定稿\n')).toBe('confirmed')
  })

  it('does not promote a body draft, a negated state, or a body void banner into closure', () => {
    expect(isDeliverableClosedOrVoid('# 报告\n\n## 状态\n状态：草稿\n')).toBe(false)
    expect(classifyDeliverableText('# 报告\n\n## 状态\n状态：草稿\n')).toBe('draft')
    expect(isDeliverableClosedOrVoid('# 报告\n\n## 状态\n状态：未作废\n')).toBe(false)
    expect(classifyDeliverableText('# 报告\n\n## 状态\n状态：未作废\n')).toBe('review')
    // BUG-982: a header draft declaration still beats a body void banner.
    expect(isDeliverableClosedOrVoid('状态：草稿\n\n## 历史\n⛔ 本方案已作废\n')).toBe(false)
  })

  it('prefers leading YAML frontmatter status over body prose and maps superseded to closed/confirmed', () => {
    const fmDraft = '---\nstatus: draft\n---\n# 报告\n状态：已定稿\n⛔ 本方案已作废\n'
    expect(isDeliverableClosedOrVoid(fmDraft)).toBe(false)
    expect(classifyDeliverableText(fmDraft)).toBe('draft')

    const fmReview = '---\nstatus: "review"\n---\n# 报告\n状态：已定稿\n'
    expect(isDeliverableClosedOrVoid(fmReview)).toBe(false)
    expect(classifyDeliverableText(fmReview)).toBe('review')

    const fmConfirmed = '---\nstatus: confirmed\n---\n# 报告\n状态：草稿\n'
    expect(isDeliverableClosedOrVoid(fmConfirmed)).toBe(false)
    expect(classifyDeliverableText(fmConfirmed)).toBe('confirmed')

    const fmSuperseded = '---\nstatus: superseded\n---\n# 报告\n状态：草稿\n'
    expect(isDeliverableClosedOrVoid(fmSuperseded)).toBe(true)
    expect(classifyDeliverableText(fmSuperseded)).toBe('confirmed')

    // Unknown or malformed frontmatter status falls back cleanly to legacy prose rules.
    const fmUnknown = '---\nstatus: custom_unknown\n---\n# 报告\n状态：草稿\n'
    expect(isDeliverableClosedOrVoid(fmUnknown)).toBe(false)
    expect(classifyDeliverableText(fmUnknown)).toBe('draft')

    const fmMalformed = '---\nstatus: [broken\n---\n# 报告\n状态：已作废\n'
    expect(isDeliverableClosedOrVoid(fmMalformed)).toBe(true)
    expect(classifyDeliverableText(fmMalformed)).toBe('confirmed')

    // Empty frontmatter closes immediately instead of swallowing body up to a later horizontal rule.
    const fmEmptyWithRule = '---\n---\n# Title\n状态：草稿\n---\nstatus: confirmed\n'
    expect(isDeliverableClosedOrVoid(fmEmptyWithRule)).toBe(false)
    expect(classifyDeliverableText(fmEmptyWithRule)).toBe('draft')

    // Frontmatter without status preserves a header void banner directly beneath it.
    const fmTitleOnlyBanner = '---\ntitle: Q4\n---\n# Q4\n⛔ 本方案已作废\n'
    expect(isDeliverableClosedOrVoid(fmTitleOnlyBanner)).toBe(true)
    expect(classifyDeliverableText(fmTitleOnlyBanner)).toBe('confirmed')

    // Non-string frontmatter status (`null` / `true`) falls back cleanly; legacy unclassifiable
    // header status does not skip down to a sub-item's `Status: closed`.
    expect(classifyDeliverableText('---\nstatus: null\n---\n状态：草稿\n')).toBe('draft')
    expect(isDeliverableClosedOrVoid('# 报告\nStatus: active\n\n## 子项\n- Status: closed\n')).toBe(false)
  })

  it('validates DispatchRecord verificationReceiptSha256 strictly as 64-char lowercase hex', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dispatch-receipt-sha-'))
    temps.push(dir)
    const base = {
      dispatchId: 'dsp-sha-1',
      fromSeatId: 'chief',
      fromSessionId: 'sess-1',
      toSeatId: 'finance',
      toDisplayName: '财务与数据官',
      title: '核验绑定',
      status: 'done',
      queuedAt: '2026-12-26T00:00:00.000Z',
    }
    const validSha = 'a'.repeat(64)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'dispatches.json'), JSON.stringify([{ ...base, verificationReceiptSha256: validSha }]), 'utf8')
    const okRes = loadDispatchRecords(dir)
    expect(okRes.kind).toBe('ok')
    if (okRes.kind === 'ok') expect(okRes.value[0]?.verificationReceiptSha256).toBe(validSha)

    for (const bad of ['not-a-sha', 'A'.repeat(64), 'a'.repeat(63), 12345]) {
      writeFileSync(join(dir, 'dispatches.json'), JSON.stringify([{ ...base, verificationReceiptSha256: bad }]), 'utf8')
      expect(loadDispatchRecords(dir).kind, String(bad)).toBe('corrupt')
    }
  })
})
