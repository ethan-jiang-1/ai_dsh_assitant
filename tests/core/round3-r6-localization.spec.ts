/**
 * Round-3 remediation (R6) — localization correctness: audit detail fidelity, dream details,
 * review trigger, errorCode dictionary gaps, memory scope free text, verify meta field names,
 * and the stale model-prompt UI label (BUG-753, 754, 755, 756, 758, 760, 763, 764).
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildFrozenPromptSnapshot, type SeatSpec } from 'cabinet-core'
import { fmtErr } from '../../packages/dsh-smart-assistant/src/client/contract/i18n.ts'
import {
  localizeAuditDetail, localizeDreamDetail, localizeMemoryScope, localizeReviewTrigger,
  localizeToolName, localizeVerifyMetaZh,
} from '../../packages/dsh-smart-assistant/src/client/contract/i18n-labels.ts'
import { routeErrorResponse } from '../../packages/dsh-smart-assistant/src/host/routes/shared.ts'
import { CabinetDomainError } from '../../packages/dsh-smart-assistant/src/host/roster-shared.ts'

const tempDirs: string[] = []
afterEach(() => { for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true }) })

const SEAT: SeatSpec = {
  id: 'probe', displayName: 'probe', roleSummary: 'probe', preset: 'cabinet-general', clearance: 'confidential',
  canDispatch: false, canConsult: [], authorizedDirs: [], skills: [], badge: 'C', color: '#334155',
}

describe('Round-3 R6: localization correctness', () => {
  it('BUG-753 unknown English audit detail keeps its facts instead of a generic sentence', () => {
    const raw = 'Blocked cross-session @reference from chief to sess-xyz'
    expect(localizeAuditDetail(raw, 'zh')).toBe(raw)
  })

  it('BUG-754 model-visible prompt no longer references the renamed 私人助理 label', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cabinet-r6-prompt-'))
    tempDirs.push(dir)
    const snap = buildFrozenPromptSnapshot({ dataDir: dir, deskDir: dir, seat: SEAT, sessionRole: 'ephemeral' })
    expect(snap).not.toContain('私人助理')
    expect(snap).toContain('私人主理人')
  })

  it('BUG-755 dream lastError/summary details are localized in zh', () => {
    expect(localizeDreamDetail('Target file modified externally during crash window.', 'zh')).toContain('外部修改')
    expect(localizeDreamDetail('USER.md: removed 2 duplicate line(s)', 'zh')).toContain('2 条重复行')
    expect(localizeDreamDetail('USER.md: removed 2 duplicate line(s)', 'zh')).not.toContain('duplicate')
  })

  it('BUG-756 reviewTrigger enum is localized; free text is kept verbatim (BUG-775)', () => {
    expect(localizeReviewTrigger('quarter', 'zh')).toBe('每季度')
    // BUG-775: `reviewTrigger` is free text (core/types.ts) — an unknown value must not collapse
    // into the generic 「按计划复审」 sentence (same rule as BUG-763's free-text memory scope).
    expect(localizeReviewTrigger('Q4 planning', 'zh')).toBe('Q4 planning')
  })

  it('BUG-758 errorCode dictionary covers invalid/conflict/ABORTED/DreamErrorCode and routeErrorResponse emits it', () => {
    expect(fmtErr({ errorCode: 'invalid' }, 'zh')).toBe('提交内容有误，请检查后重试。')
    expect(fmtErr({ errorCode: 'conflict' }, 'zh')).toBe('当前状态已发生变化，请刷新后再试。')
    expect(fmtErr({ errorCode: 'ABORTED' }, 'zh')).toBe('操作已取消。')
    expect(fmtErr({ errorCode: 'MODEL_UNAVAILABLE' }, 'zh')).toContain('对话模型')
    const res = routeErrorResponse(new CabinetDomainError('NOT_FOUND', 404, 'Matter not found: m1'))
    expect(res.status).toBe(404)
    return res.json().then((body) => { expect((body as { errorCode?: string }).errorCode).toBe('not_found') })
  })

  it('BUG-760 localize helpers tolerate missing audit fields (malformed JSONL)', () => {
    expect(localizeToolName(undefined as never, 'zh')).toBe('')
    expect(localizeAuditDetail(undefined as never, 'zh')).toBe('')
  })

  it('BUG-763 unknown free-text memory scope is preserved, not collapsed to 通用', () => {
    expect(localizeMemoryScope('Q4 planning', 'zh')).toBe('Q4 planning')
    expect(localizeMemoryScope('preference', 'zh')).toBe('个人偏好')
  })

  it('BUG-764 verify meta zh leaves no English field names', () => {
    const out = localizeVerifyMetaZh('verification.json checks 字段格式非法，已降级为席位自报')
    expect(out).not.toContain('checks')
    expect(out).not.toContain('verification.json')
  })
})
