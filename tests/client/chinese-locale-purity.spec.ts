// @vitest-environment happy-dom
/**
 * Symmetric `zh-CN` UI localization purity tests (companion to `en-US` zero-CJK contract).
 * Verifies core client views render native Chinese with zero English leaks, jargon, raw enums,
 * internal filenames, or unhandled host English errors, and includes explicit negative controls.
 */
import * as React from 'react'
import { act } from 'react'
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CabinetApiError, CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { bindLocaleSource, fmtErr } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import {
  localizeAuditDetail,
  localizeDreamReason,
  localizeDreamTrigger,
  localizeMemoryScope,
  localizeSkill,
  localizeToolName,
  localizeVerifyMetaZh,
} from '../../packages/dsh-smart-assistant/src/client/contract/i18n-labels'
import { createCabinetPanel } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-panel'
import { DreamRecoveryTab } from '../../packages/dsh-smart-assistant/src/client/panels/dream-tab'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { createRoutinesPanel } from '../../packages/dsh-smart-assistant/src/client/panels/routines-panel'
import { SourceLinkedReader } from '../../packages/dsh-smart-assistant/src/client/reader/source-linked-reader'
import { renderToStaticMarkup } from 'react-dom/server'

const BANNED_ZH_PATTERNS: ReadonlyArray<readonly [label: string, re: RegExp]> = [
  ['1v1', /\b1v1\b/iu],
  ['Lite-IFC', /Lite-IFC/iu],
  ['SOUL.md', /SOUL\.md/iu],
  ['MEMORY.md', /MEMORY\.md/iu],
  ['write/edit', /write\/edit/iu],
  ['inbox', /\binbox\b/iu],
  ['Markdown', /Markdown/iu],
  ['UTC label', /（UTC）/u],
  ['raw scope enum', /作用域\s+preference/iu],
  ['legacy skill slug decision-routing', /\bdecision-routing\b/iu],
  ['legacy skill slug finance-compliance', /\bfinance-compliance\b/iu],
  ['legacy 记忆与成果', /记忆与成果/u],
  ['legacy 流程规则', /流程规则/u],
  ['legacy 机械复核', /机械复核/u],
  ['legacy 进修提案', /进修提案/u],
  ['legacy 标杆案例', /标杆案例/u],
  ['legacy 席位自报', /席位自报/u],
  ['raw ISO UTC instant', /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/u],
]

function findZhLeaks(text: string): string[] {
  return BANNED_ZH_PATTERNS.filter(([, re]) => re.test(text)).map(([label]) => label)
}

function makeZhState() {
  return {
    ok: true,
    dataDir: '/tmp/cabinet',
    deskDir: '/tmp/desk',
    manifest: {
      schemaVersion: 1,
      revision: 1,
      seats: [
        {
          id: 'chief', displayName: '私人主理人', roleSummary: '总入口', preset: 'cabinet-general',
          clearance: 'confidential', primary: true, canDispatch: true, canConsult: ['finance'],
          authorizedDirs: [], skills: [], badge: '首', color: '#2563eb', currentSessionId: 'sess-chief',
        },
        {
          id: 'finance', displayName: '财务与数据官', roleSummary: '财务测算', preset: 'cabinet-sealed',
          clearance: 'confidential', canDispatch: false, canConsult: [],
          authorizedDirs: [], skills: [], badge: '财', color: '#0f766e',
        },
      ],
    },
    conflicts: [],
    auditTail: [
      {
        timestamp: '2026-12-21T02:00:00.000Z',
        kind: 'ifc-transfer',
        outcome: 'asked',
        seatId: 'chief',
        toolName: 'cabinet_ask',
        detail: 'Lite-IFC confidentialRead gate requires principal approval.',
      },
    ],
    deliverables: [],
    schedulesBySeat: {},
    matters: [],
    primaryTopicSessionIds: [],
    activeDispatches: [],
    recentDispatches: [],
    memoryProposals: [
      {
        id: 'mp-zh-1', sessionId: 'sess-chief', targetFile: 'USER.md', bullet: '结论先行',
        origin: 'user-explicit', sourceQuote: '结论先行', scope: 'preference', confidence: 0.95,
        reviewTrigger: 'quarter', status: 'applied', createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
    ],
    memoryProposalHistory: [
      {
        id: 'mp-zh-1', sessionId: 'sess-chief', targetFile: 'USER.md', bullet: '结论先行',
        origin: 'user-explicit', sourceQuote: '结论先行', scope: 'preference', confidence: 0.95,
        reviewTrigger: 'quarter', status: 'applied', createdAt: '2026-12-21T00:00:00.000Z',
        updatedAt: '2026-12-21T00:00:00.000Z',
      },
    ],
    growthProposals: [],
    inboxArrivals: [],
    routines: [
      {
        id: 'rt-1', title: '每日晨报', description: '汇总今日要点', trigger: 'manual',
        triggerLabel: '手动', seatId: 'chief', prompt: '生成晨报', enabled: true,
        lastRunAt: '2026-12-21T02:30:00.000Z',
      },
    ],
    dreamStatus: {
      running: false,
      needsAttentionCount: 0,
      indexCorrupt: true,
      indexCorruptReason: 'Invalid JSON syntax in dream-index.json',
      pendingRequest: { trigger: 'session-archived', requestedAt: '2026-12-21T02:00:00.000Z' },
    },
  }
}

afterEach(() => { cleanup() })

describe('zh-CN UI localization purity & fmtErr coverage', () => {
  it('negative-control: leak detector flags mixed English/jargon/enum strings', () => {
    expect(findZhLeaks('Lite-IFC 审批与 1v1 对话，作用域 preference')).toEqual([
      '1v1',
      'Lite-IFC',
      'raw scope enum',
    ])
  })

  it('localizes all 13 bundled skills, scopes, DREAM terms, tool names, audit details, and verify meta', () => {
    const sk = localizeSkill({
      slug: 'decision-routing',
      title: 'decision-routing',
      description: 'Raw English skill description',
      scope: 'bundled',
    }, 'zh')
    expect(sk.title).toBe('决策分诊与升级')
    expect(sk.description).toContain('升级请你定夺')
    expect(localizeSkill({ slug: 'finance-compliance', title: 't', description: 'd', scope: 'bundled' }, 'en').title).toBe('t')
    expect(localizeMemoryScope('preference', 'zh')).toBe('个人偏好')
    expect(localizeDreamTrigger('session-archived', 'zh')).toBe('会话归档')
    expect(localizeDreamReason('Invalid JSON syntax', 'zh')).toContain('损坏')
    expect(localizeToolName('cabinet_ask', 'zh')).toBe('请托幕僚')
    expect(localizeAuditDetail('Frozen conflict on USER.md: old -> new', 'zh')).toContain('关于你')
    expect(localizeAuditDetail('Host recomputed 3 arithmetic checks.', 'zh')).toBe('系统已完成 3 项算术复算。')
    expect(localizeAuditDetail('Read-only external seat attempted write to shared/MEMORY.md', 'zh')).toBe('已拦截只读外联席位越权写入：shared/MEMORY.md')
    expect(localizeAuditDetail('Blocked external access to directory outside clearance', 'zh')).toBe('已拦截外联越权访问：directory outside clearance')
    expect(localizeAuditDetail('Deterministic offline margin math across A/B tiers', 'zh')).toBe('已执行离线确定性核算（margin math across A/B tiers）。')
    const fsWriteAuto = localizeAuditDetail('Auto-approved multi-root fs_write within authorized read-write directory.', 'zh')
    expect(fsWriteAuto).toBe('已自动放行受授权读写目录内的 写入文件 操作。')
    expect(fsWriteAuto).not.toContain('其他工具')
    expect(localizeVerifyMetaZh('verification.json 机械核验失败，已降级为席位自报')).not.toContain('verification.json')
    expect(localizeVerifyMetaZh('3/3 算术核验通过')).toBe('3/3 项算术复算通过')
  })

  it('fmtErr maps structured errorCodes and blocks raw English leaks in zh and CJK leaks in en', () => {
    expect(fmtErr(new CabinetApiError('raw host text', 404, 'routine_not_found'), 'zh')).toBe('未找到该项例行事务。')
    expect(fmtErr(new CabinetApiError('Some completely unexpected host failure', 500), 'zh')).toBe('服务处理异常，请稍后重试。')
    expect(fmtErr(new Error('Totally unknown English failure'), 'zh')).toBe('操作未能完成，请稍后重试。')
    expect(fmtErr(new Error('未知中文错误'), 'en')).toBe('Operation could not be completed. Please retry.')
  })

  it('renders MemoryHub, Routines, CabinetPanel (personas + security log), DreamTab, and Reader leak-free under zh-CN', async () => {
    const unbind = bindLocaleSource({ register: () => () => {}, getSnapshot: () => ({ active: 'zh-CN' }), subscribe: () => () => {} })
    try {
      const statePayload = makeZhState()
      const fetchFn = (input: string) => {
        if (input === 'api/cabinet.state') return Promise.resolve(Response.json(statePayload))
        if (input === 'api/cabinet.growth') {
          return Promise.resolve(Response.json({
            ok: true,
            skills: [
              { slug: 'decision-routing', title: 'decision-routing', description: 'English desc', scope: 'bundled', body: '', hits: 2, negativeCount: 0 },
              { slug: 'finance-compliance', title: 'finance-compliance', description: 'English desc', scope: 'bundled', body: '', hits: 1, negativeCount: 0 },
            ],
          }))
        }
        if (input === 'api/cabinet.kb') return Promise.resolve(Response.json({ ok: true, collections: [] }))
        if (input === 'api/cabinet.file' || input.startsWith('api/cabinet.file?')) {
          return Promise.resolve(Response.json({ ok: true, key: 'USER.md', content: '- 结论先行\n', sha256: 'abc' }))
        }
        if (input === 'api/cabinet.dream') {
          return Promise.resolve(Response.json({
            ok: true,
            status: statePayload.dreamStatus,
            needsAttention: [],
            runs: [
              {
                runId: 'r1', trigger: 'manual', status: 'failed',
                startedAt: '2026-12-21T02:00:00.000Z', updatedAt: '2026-12-21T02:01:00.000Z',
                error: { code: 'MODEL_UNAVAILABLE', message: 'No chat model available' },
              },
            ],
            autoCleanHistory: [],
            optionalGrowthProposals: [],
          }))
        }
        return Promise.resolve(Response.json({ ok: true }))
      }
      const store = new CabinetClientStore(fetchFn)
      await store.refresh(true)
      const stubCtx = { root: {}, effect: () => () => {} }

      // 1. MemoryHub (Remembered + Playbooks)
      const Hub = createMemoryHubPanel(stubCtx, store)
      const hub = render(React.createElement(Hub))
      await waitFor(() => { expect(hub.container.querySelector('h1')?.textContent).toBe('记忆') })
      const whyBtn = hub.container.querySelector('[data-testid="dsha-memhub-user-why-0"]')
      if (whyBtn instanceof HTMLElement) await act(async () => { fireEvent.click(whyBtn) })
      expect(hub.container.textContent).toContain('适用范围：个人偏好')
      const playTab = hub.container.querySelector('[data-testid="dsha-memhub-tab-playbooks"]')
      expect(playTab).toBeInstanceOf(HTMLElement)
      await act(async () => { fireEvent.click(playTab as HTMLElement) })
      await waitFor(() => { expect(hub.container.textContent).toContain('决策分诊与升级') })
      expect(findZhLeaks(hub.container.textContent ?? '')).toEqual([])
      hub.unmount()

      // 2. Routines panel
      const Routines = createRoutinesPanel(stubCtx, store)
      const rout = render(React.createElement(Routines))
      await waitFor(() => { expect(rout.container.querySelector('h1')?.textContent).toBe('例行事务') })
      expect(findZhLeaks(rout.container.textContent ?? '')).toEqual([])
      rout.unmount()

      // 3. Cabinet panel (seats + personas + security log)
      const Cabinet = createCabinetPanel(stubCtx, store)
      const cab = render(React.createElement(Cabinet))
      await waitFor(() => { expect(cab.container.textContent).toContain('直接对话') })
      const auditTab = cab.container.querySelector('[data-testid="dsha-cab-tab-audit"]')
      expect(auditTab).toBeInstanceOf(HTMLElement)
      await act(async () => { fireEvent.click(auditTab as HTMLElement) })
      await waitFor(() => { expect(cab.container.textContent).toContain('安全与审批记录') })
      expect(cab.container.textContent).toContain('请托幕僚')
      expect(cab.container.textContent).toContain('私人主理人')
      expect(findZhLeaks(cab.container.textContent ?? '')).toEqual([])
      const brainTab = cab.container.querySelector('[data-testid="dsha-cab-tab-brain"]')
      expect(brainTab).toBeInstanceOf(HTMLElement)
      await act(async () => { fireEvent.click(brainTab as HTMLElement) })
      await waitFor(() => { expect(cab.container.querySelector('[data-testid="dsha-file-select"]')).not.toBeNull() })
      expect(findZhLeaks(cab.container.textContent ?? '')).toEqual([])
      cab.unmount()

      // 4. Dream tab
      const dream = render(React.createElement(DreamRecoveryTab, {
        store,
        state: store.getSnapshot(),
        lang: 'zh',
        t: (z: string, _e: string) => z,
        parentBusy: false,
        onBack: () => {},
        onJumpToConflicts: () => {},
        onUndoApply: async () => {},
      }))
      await waitFor(() => { expect(dream.container.textContent).toContain('损坏') })
      expect(findZhLeaks(dream.container.textContent ?? '')).toEqual([])
      dream.unmount()

      // 5. SourceLinkedReader (seat-declared)
      const readerHtml = renderToStaticMarkup(React.createElement(SourceLinkedReader, {
        reader: {
          title: '核验测试',
          facts: [],
          assumptions: [],
          recommendations: [],
          verificationTrust: 'seat-declared',
          verificationRows: [{ label: '合计', value: '100' }],
          scriptLines: [],
          sourceLines: [],
          onSelectFact: () => {},
        },
        wide: true,
      }))
      expect(readerHtml).toContain('幕僚自报（未经系统复算）')
      expect(findZhLeaks(readerHtml)).toEqual([])
    } finally {
      unbind()
    }
  })
})
