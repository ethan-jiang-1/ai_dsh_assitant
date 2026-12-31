// @vitest-environment happy-dom
/**
 * Slice M2 Memory Hub redesign tests:
 * - Dirty-data parsing (`｜原话：`, seed placeholders, >=2 topic grouping vs flat singletons/loose lines)
 * - Dual-lens layout (`它记得的 | 学会的打法与资料`), empty-section hiding, & footer maintenance links
 * - Dialog carry budget warning bar (2,500 / 3,000 char limits) + DREAM optional gating + en-US CJK-free
 */
import * as React from 'react'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { bindLocaleSource } from '../../packages/dsh-smart-assistant/src/client/contract/i18n'
import { CABINET_MEMORY_PANEL_ID } from '../../packages/dsh-smart-assistant/src/client/contract/ids'
import { clearCabinetToast, registerToastOverlay } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { createAmbientDock } from '../../packages/dsh-smart-assistant/src/client/conversation/ambient-dock'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import {
  findInlineEditAnchor, groupMemoryEntries, isMemoryEntryInlineEditable, parseMemoryEntries,
} from '../../packages/dsh-smart-assistant/src/client/panels/memory-parse'

afterEach(() => {
  clearCabinetToast()
  cleanup()
})

function jsonRes(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

describe('M2 Memory Parse & Dual-Lens Memory Hub', () => {
  it('filters factory seed placeholders, strips inline provenance, and groups >=2 same-topic entries only', () => {
    const dirtyMd = [
      '# User Memory',
      '- **当前阶段重点**：（首次对话或随时手动补充你当前最关心的 1–3 件大事）',
      '- （当前无记录）',
      '- **沟通偏好**：先给结论再展开 ｜ 原话：「别上来先铺背景」 ｜ 引申：偏好结论前置',
      '- **沟通偏好**：金额保留两位小数',
      '- **汇报风格**：周报附关键风险',
      '- 每周五下午五点前发提醒',
      '- https://example.com/guide',
    ].join('\n')

    const parsed = parseMemoryEntries(dirtyMd)
    expect(parsed.map(p => p.text)).toEqual([
      '**沟通偏好**：先给结论再展开',
      '**沟通偏好**：金额保留两位小数',
      '**汇报风格**：周报附关键风险',
      '每周五下午五点前发提醒',
      'https://example.com/guide',
    ])
    expect(parsed[0]?.inlineQuote).toBe('别上来先铺背景')
    expect(parsed[0]?.inlineSynthesis).toBe('偏好结论前置')
    expect(parsed[4]?.topic).toBeUndefined()

    const blocks = groupMemoryEntries(parsed)
    expect(blocks.map(b => b.kind)).toEqual(['group', 'item', 'item', 'item'])
    const first = blocks[0]
    expect(first?.kind).toBe('group')
    if (first?.kind === 'group') {
      expect(first.topic).toBe('沟通偏好')
      expect(first.items).toHaveLength(2)
    }
  })

  it('renders dual lenses, hides empty shared section, shows carry budget alert, and omits optional DREAM items', async () => {
    const dirtyUser = [
      '- **当前阶段重点**：（首次对话或随时手动补充你当前最关心的 1–3 件大事）',
      '- **沟通偏好**：先给结论再展开 ｜ 原话：「先写结论」',
      '- **沟通偏好**：数字保留两位小数',
      '- 周五提醒核对账单',
    ].join('\n')
    const emptyShared = '- （当前无记录）\n'

    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [
              {
                id: 'chief',
                primary: true,
                displayName: 'Chief',
                roleSummary: 'Lead',
                preset: 'cabinet-general',
                clearance: 'internal',
                badge: 'C',
                color: '#0f766e',
                canDispatch: true,
                canConsult: [],
                skills: [],
                authorizedDirs: [],
                currentSessionId: 's-1',
              },
              {
                id: 'vault',
                displayName: 'Sealed Vault',
                roleSummary: 'Offline audit',
                preset: 'cabinet-sealed',
                clearance: 'confidential',
                badge: 'V',
                color: '#7c2d12',
                canDispatch: false,
                canConsult: [],
                skills: [],
                authorizedDirs: [],
              },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          memoryProposals: [
            {
              id: 'mp-decision',
              targetFile: 'USER.md',
              bullet: 'Decision proposal visible',
              origin: 'model-synthesis',
              attention: 'decision',
              untrustedContext: false,
              status: 'pending',
              createdAt: '2026-12-15T00:00:00.000Z',
              sessionId: 's-1',
            },
            {
              id: 'mp-optional-dream',
              targetFile: 'USER.md',
              bullet: 'Optional DREAM proposal hidden on front page',
              origin: 'dream',
              attention: 'optional',
              untrustedContext: false,
              status: 'pending',
              createdAt: '2026-12-15T00:00:00.000Z',
              sessionId: 'dream',
            },
          ],
          memoryBudget: {
            user: {
              file: 'USER.md',
              chars: 2680,
              limitChars: 2500,
              pressureChars: 1875,
              lines: 34,
              maxLines: 200,
              pressure: true,
              exceeded: true,
              truncatedBulletCount: 3,
            },
            shared: {
              file: 'shared/MEMORY.md',
              chars: 0,
              limitChars: 3000,
              pressureChars: 2250,
              lines: 1,
              maxLines: 200,
              pressure: false,
              exceeded: false,
              truncatedBulletCount: 0,
            },
            anyPressure: true,
            anyExceeded: true,
          },
        })
      }
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key')
        if (key === 'USER.md') return jsonRes({ ok: true, key, content: dirtyUser, sha256: 'sha-u' })
        if (key === 'shared/MEMORY.md') return jsonRes({ ok: true, key, content: emptyShared, sha256: 'sha-s' })
        return jsonRes({ ok: true, key, content: '- Isolated private memo\n', sha256: 'sha-seat' })
      }
      if (input === 'api/cabinet.growth') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string } : {}
        if (body.action === 'list-skills') {
          return jsonRes({
            ok: true,
            skills: [{
              slug: 'clean-memo',
              title: 'Clean Memo Playbook',
              description: 'Concise executive format.',
              scope: 'shared',
              body: '# Clean Memo',
              hits: 2,
              negativeCount: 0,
            }],
          })
        }
      }
      return jsonRes({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Hub))

      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-user').textContent).toContain('先给结论再展开')
      })

      // Dual lens tabs only
      expect(view.getByTestId('dsha-memhub-tab-remembered')).toBeTruthy()
      expect(view.getByTestId('dsha-memhub-tab-playbooks')).toBeTruthy()
      expect(view.queryByTestId('dsha-memhub-tab-all')).toBeNull()
      expect(view.queryByTestId('dsha-memhub-tab-memory')).toBeNull()
      expect(view.queryByTestId('dsha-memhub-tab-kb')).toBeNull()
      expect(view.queryByTestId('dsha-memhub-tab-skills')).toBeNull()
      expect(view.queryByTestId('dsha-memhub-tab-deliverables')).toBeNull()

      // Seed placeholder & raw inline provenance must not leak into list items
      const userText = view.getByTestId('dsha-memhub-user').textContent ?? ''
      expect(userText).not.toContain('首次对话或随时手动补充')
      expect(userText).not.toContain('｜ 原话')

      // >=2 topic group folds into <details>; singleton loose line renders flat
      expect(view.getByTestId('dsha-memhub-user-group-沟通偏好')).toBeTruthy()
      expect(view.queryAllByTestId(/^dsha-memhub-user-group-/)).toHaveLength(1)

      // Empty shared section is hidden completely
      expect(view.queryByTestId('dsha-memhub-shared')).toBeNull()

      // Decision proposal shown, DREAM optional excluded
      expect(view.getByTestId('dsha-memhub-proposals').textContent).toContain('Decision proposal visible')
      expect(view.getByTestId('dsha-memhub-proposals').textContent).not.toContain('Optional DREAM proposal hidden')

      // Carry budget warning cites 2,500 / 3,000 char limits and truncated lines
      const budgetBar = view.getByTestId('dsha-memhub-budget-bar')
      expect(budgetBar.textContent).toContain('2500')
      expect(budgetBar.textContent).toContain('3000')
      expect(budgetBar.textContent).toContain('3')

      // Sealed seat displays explicit physical isolation disclosure
      fireEvent.change(view.getByTestId('dsha-memhub-seat-select'), { target: { value: 'vault' } })
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-seat-mem').textContent).toContain('Isolated private memo')
      })
      expect(view.getByTestId('dsha-memhub-seat-mem').textContent).toContain('严格隔离')

      // Budget CTA navigates to Background Organize & Recovery subview
      fireEvent.click(view.getByTestId('dsha-memhub-budget-open-dream'))
      expect(view.getByTestId('dsha-memhub-dream-view')).toBeTruthy()
      fireEvent.click(view.getByTestId('dsha-memhub-dream-back'))

      // Switch to Playbooks & Knowledge lens
      fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-skill-clean-memo')).toBeTruthy()
      })
      expect(view.getByTestId('dsha-memhub-kb')).toBeTruthy()
      view.unmount()
    } finally {
      unbind()
    }
  })

  it('stays completely CJK-free under en-US across remembered, budget bar, and playbooks', async () => {
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [{
              id: 'chief',
              primary: true,
              displayName: 'Chief',
              roleSummary: 'Lead',
              preset: 'cabinet-general',
              clearance: 'internal',
              badge: 'C',
              color: '#0f766e',
              canDispatch: true,
              canConsult: [],
              skills: [],
              authorizedDirs: [],
              currentSessionId: 's-1',
            }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          memoryBudget: {
            user: {
              file: 'USER.md',
              chars: 2600,
              limitChars: 2500,
              pressureChars: 1875,
              lines: 25,
              maxLines: 200,
              pressure: true,
              exceeded: true,
              truncatedBulletCount: 2,
            },
            shared: {
              file: 'shared/MEMORY.md',
              chars: 100,
              limitChars: 3000,
              pressureChars: 2250,
              lines: 2,
              maxLines: 200,
              pressure: false,
              exceeded: false,
              truncatedBulletCount: 0,
            },
            anyPressure: true,
            anyExceeded: true,
          },
        })
      }
      if (input.startsWith('api/cabinet.file')) {
        return jsonRes({ ok: true, key: 'USER.md', content: '- **Format**: Use bullet lists\n', sha256: 'sha-en' })
      }
      if (input === 'api/cabinet.growth') {
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) as { action?: string } : {}
        if (body.action === 'list-skills') return jsonRes({ ok: true, skills: [] })
      }
      return jsonRes({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'en-US' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Hub))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-user').textContent).toContain('Use bullet lists')
      })
      expect(/[\u4e00-\u9fff]/u.test(view.container.textContent ?? '')).toBe(false)
      fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-playbooks')).toBeTruthy()
      })
      expect(/[\u4e00-\u9fff]/u.test(view.container.textContent ?? '')).toBe(false)
      view.unmount()
    } finally {
      unbind()
    }
  })

  it('M3: shows honest scope & manual-edit provenance, handles 409 conflicts, and supports independent multi-step undo', async () => {
    let userMd = [
      '- **汇报风格**：结论先行',
      '- **偏好项**：周五晚发送周报',
      '- 每周检查合同台账',
    ].join('\n') + '\n'
    let userSha = 'sha-m3-1'
    let failNextEdit409 = false
    let recentApplies = [
      {
        version: 1,
        opId: 'op-1',
        sourceKind: 'manual_edit',
        targetFile: 'USER.md',
        status: 'committed',
        beforeHash: 'h0',
        afterHash: 'h1',
        beforeSnapshot: '',
        linePatch: { insertedLines: ['- **汇报风格**：结论先行'], removedLines: [] },
        summary: '添加汇报风格偏好',
        createdAt: '2026-12-15T08:00:00.000Z',
        updatedAt: '2026-12-15T08:00:00.000Z',
      },
      {
        version: 1,
        opId: 'op-2',
        sourceKind: 'auto_clean',
        targetFile: 'USER.md',
        status: 'committed',
        beforeHash: 'h1',
        afterHash: 'h2',
        beforeSnapshot: '',
        linePatch: { insertedLines: [], removedLines: ['- （当前无记录）'] },
        summary: '自动精简空占位行',
        createdAt: '2026-12-15T09:00:00.000Z',
        updatedAt: '2026-12-15T09:00:00.000Z',
      },
      {
        version: 1,
        opId: 'op-3-ext',
        sourceKind: 'manual_edit',
        targetFile: 'USER.md',
        status: 'committed',
        beforeHash: 'h2',
        afterHash: 'h3',
        beforeSnapshot: '',
        linePatch: { insertedLines: ['- 每周检查合同台账'], removedLines: [] },
        summary: '添加合同检查提醒',
        createdAt: '2026-12-15T10:00:00.000Z',
        updatedAt: '2026-12-15T10:00:00.000Z',
      },
    ]
    const itemCalls: Array<Record<string, unknown>> = []

    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [
              {
                id: 'chief',
                primary: true,
                displayName: 'Chief',
                roleSummary: 'Lead',
                preset: 'cabinet-general',
                clearance: 'internal',
                badge: 'C',
                color: '#0f766e',
                canDispatch: true,
                canConsult: [],
                skills: [],
                authorizedDirs: [],
                currentSessionId: 's-1',
              },
              {
                id: 'ext',
                displayName: 'External Researcher',
                roleSummary: 'Web search',
                preset: 'cabinet-external',
                clearance: 'public',
                badge: 'E',
                color: '#2563eb',
                canDispatch: false,
                canConsult: [],
                skills: [],
                authorizedDirs: [],
              },
            ],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          memoryProposalHistory: [{
            id: 'mp-manual-1',
            targetFile: 'USER.md',
            bullet: '**汇报风格**：结论先行',
            origin: 'user-explicit',
            sourceKind: 'manual_edit',
            editedAt: '2026-12-15T08:05:00.000Z',
            untrustedContext: false,
            status: 'applied',
            createdAt: '2026-12-15T08:00:00.000Z',
            sessionId: 'manual',
          }],
          recentMemoryApplies: recentApplies,
        })
      }
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        return jsonRes({ ok: true, key, content: key === 'USER.md' ? userMd : '', sha256: userSha })
      }
      if (input === 'api/cabinet.memory-item' && init?.method === 'POST') {
        const body = JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>
        itemCalls.push(body)
        const bulletText = typeof body.bullet === 'string' ? body.bullet : ''
        if (body.action === 'add' && body.replaces == null && bulletText.includes('汇报风格')) {
          return new Response(JSON.stringify({
            ok: false,
            errorCode: 'same_heading_conflict',
            existingClaim: '**汇报风格**：结论先行',
            error: 'same heading exists',
          }), { status: 409, headers: { 'content-type': 'application/json' } })
        }
        if (body.action === 'add' && body.replaces != null) {
          userMd = userMd.replace('- **汇报风格**：结论先行', `- ${bulletText}`)
          userSha = 'sha-m3-2'
          return jsonRes({ ok: true, key: 'USER.md', changed: true, content: userMd, sha256: userSha, recentMemoryApplies: recentApplies })
        }
        if (body.action === 'edit') {
          if (failNextEdit409) {
            failNextEdit409 = false
            return new Response(JSON.stringify({
              ok: false,
              errorCode: 'file_modified',
              error: 'modified externally',
            }), { status: 409, headers: { 'content-type': 'application/json' } })
          }
          const targetText = typeof body.targetLine === 'string' ? body.targetLine : ''
          userMd = userMd.replace(targetText, `- ${bulletText}`)
          userSha = 'sha-m3-3'
          return jsonRes({ ok: true, key: 'USER.md', changed: true, content: userMd, sha256: userSha, recentMemoryApplies: recentApplies })
        }
        if (body.action === 'undo') {
          if (body.opId === 'op-3-ext') {
            return new Response(JSON.stringify({
              ok: false,
              errorCode: 'needs_attention',
              error: 'line changed externally',
            }), { status: 409, headers: { 'content-type': 'application/json' } })
          }
          recentApplies = recentApplies.map(a => (a.opId === body.opId ? { ...a, status: 'reverted' } : a))
          return jsonRes({ ok: true, key: 'USER.md', content: userMd, sha256: userSha, recentMemoryApplies: recentApplies })
        }
      }
      return jsonRes({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
    })
    let overlayView: ReturnType<typeof render> | undefined
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const overlayCtx = {
        root: {},
        effect: (fn: () => () => void) => fn(),
        slots: {
          inject: (_n: string, f: () => unknown) => f(),
          register: (_d: { name: string }, comp: (props: never) => unknown) => {
            overlayView = render(React.createElement(comp as () => React.ReactElement))
            return () => {}
          },
        },
      }
      registerToastOverlay(overlayCtx)

      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Hub))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-user').textContent).toContain('结论先行')
      })

      // 1. Clicking bullet text toggles inline detail drawer with manual-edit date & external-seat scope
      fireEvent.click(view.getByText(/结论先行/u))
      const detail = view.getByTestId('dsha-memhub-user-prov-detail-0')
      expect(detail.textContent).toContain('你于 12/15 手动修改')
      expect(detail.textContent).toContain('含可联网查证的外联幕僚')

      // 2. Quick-add with same heading surfaces 409 conflict bar and allows explicit overwrite
      fireEvent.change(view.getByTestId('dsha-memhub-quick-input'), { target: { value: '**汇报风格**：一页纸汇总' } })
      fireEvent.click(view.getByTestId('dsha-memhub-quick-submit'))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-same-heading-conflict')).toBeTruthy()
      })
      fireEvent.click(view.getByTestId('dsha-memhub-same-heading-replace'))
      await waitFor(() => {
        expect(view.queryByTestId('dsha-memhub-same-heading-conflict')).toBeNull()
      })
      expect(itemCalls.some(c => c.action === 'add' && c.replaces === '**汇报风格**：结论先行')).toBe(true)

      // 3. Inline edit 409 file_modified preserves unsaved draft & warns via toast
      failNextEdit409 = true
      fireEvent.click(view.getByTestId('dsha-memhub-user-edit-1'))
      const ta = view.container.querySelector('textarea') as HTMLTextAreaElement
      fireEvent.change(ta, { target: { value: '**偏好项**：周四提前定稿' } })
      fireEvent.click(view.getByTestId('dsha-memhub-user-inline-save'))
      await waitFor(() => {
        expect(document.body.textContent).toContain('文件已被外部修改')
      })
      expect((view.container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('**偏好项**：周四提前定稿')

      // 4. Recent Changes stack allows independent out-of-order Undo (#1 undone, #2/#3 remain)
      expect(view.getByTestId('dsha-memhub-recent-changes')).toBeTruthy()
      fireEvent.click(view.getByTestId('dsha-memhub-undo-op-1'))
      await waitFor(() => {
        expect(view.queryByTestId('dsha-memhub-recent-op-1')).toBeNull()
      })
      expect(view.getByTestId('dsha-memhub-recent-op-2')).toBeTruthy()
      expect(view.getByTestId('dsha-memhub-recent-op-3-ext')).toBeTruthy()

      // 5. Undo returning 409 needs_attention offers toast CTA jumping directly to Background Organize view
      fireEvent.click(view.getByTestId('dsha-memhub-undo-op-3-ext'))
      await waitFor(() => {
        expect(document.body.textContent).toContain('前往处理')
      })
      const jumpBtn = [...document.body.querySelectorAll('button')].find(b => b.textContent === '前往处理')
      expect(jumpBtn).toBeDefined()
      fireEvent.click(jumpBtn as HTMLButtonElement)
      expect(view.getByTestId('dsha-memhub-dream-view')).toBeTruthy()

      view.unmount()
      overlayView?.unmount()
    } finally {
      unbind()
    }
  })

  it('M4: AmbientDock applied memory/revision receipt exposes [为什么] jump alongside [撤回]', async () => {
    const selectedPanels: Array<string | null> = []
    const fetchMock = vi.fn(async (input: string) => {
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [{
              id: 'chief',
              primary: true,
              displayName: 'Chief',
              roleSummary: 'Lead',
              preset: 'cabinet-general',
              clearance: 'internal',
              badge: 'C',
              color: '#0f766e',
              canDispatch: true,
              canConsult: [],
              skills: [],
              authorizedDirs: [],
              currentSessionId: 's-1',
            }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
          memoryProposals: [{
            id: 'mp-dock-1',
            targetFile: 'USER.md',
            bullet: '周五提前一小时发周报',
            origin: 'user-explicit',
            sourceKind: 'manual_edit',
            editedAt: '2026-12-15T11:00:00.000Z',
            untrustedContext: false,
            status: 'applied',
            createdAt: '2026-12-15T11:00:00.000Z',
            sessionId: 's-1',
          }],
        })
      }
      return jsonRes({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const Dock = createAmbientDock({
        root: {},
        effect: () => () => {},
        layout: {
          panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} },
          selectPanel: (id) => { selectedPanels.push(id) },
        },
      }, store)
      const view = render(React.createElement(Dock, { sessionId: 's-1' }))
      const pill = view.getByTestId('dsha-dock-memory')
      expect(pill.textContent).toContain('已修改「周五提前一小时发周报」')
      expect(view.getByTestId('dsha-dock-mem-revert')).toBeTruthy()
      fireEvent.click(view.getByTestId('dsha-dock-mem-why'))
      expect(selectedPanels).toEqual([CABINET_MEMORY_PANEL_ID])
      expect(store.getSnapshot().memoryFocus?.tab).toBe('remembered')
      view.unmount()
    } finally {
      unbind()
    }
  })

  it('ignores code fences, preserves indent/rawLine/parentPath, and disables inline edit/forget on nested, duplicate, or fenced-collision bullets', async () => {
    const md = [
      '# USER',
      '```markdown',
      '- FAKE BULLET IN BACKTICK FENCE',
      '- Fenced collision rule',
      '```',
      '~~~',
      '- FAKE BULLET IN TILDE FENCE',
      '~~~',
      '- Project A',
      '  - Deadline: Friday',
      '- Project B',
      '  - Deadline: Friday',
      '- Unique top-level rule',
      '- Fenced collision rule',
      '- Duplicate top-level',
      '- Duplicate top-level',
    ].join('\n')

    const parsed = parseMemoryEntries(md)
    expect(parsed.map(p => p.text)).toEqual([
      'Project A',
      'Deadline: Friday',
      'Project B',
      'Deadline: Friday',
      'Unique top-level rule',
      'Fenced collision rule',
      'Duplicate top-level',
      'Duplicate top-level',
    ])
    expect(parsed[1]?.indent).toBe('  ')
    expect(parsed[1]?.rawLine).toBe('  - Deadline: Friday')
    expect(parsed[1]?.parentPath).toEqual(['Project A'])
    expect(parsed[3]?.indent).toBe('  ')
    expect(parsed[3]?.parentPath).toEqual(['Project B'])
    expect(parsed[4]?.indent).toBe('')
    expect(parsed[4]?.parentPath).toEqual([])
    expect(parsed[5]?.fencedCollision).toBe(true)
    expect(isMemoryEntryInlineEditable(parsed[1]!, parsed)).toBe(false)
    expect(isMemoryEntryInlineEditable(parsed[3]!, parsed)).toBe(false)
    expect(isMemoryEntryInlineEditable(parsed[4]!, parsed)).toBe(true)
    expect(isMemoryEntryInlineEditable(parsed[5]!, parsed)).toBe(false)
    expect(isMemoryEntryInlineEditable(parsed[6]!, parsed)).toBe(false)
    expect(isMemoryEntryInlineEditable(parsed[7]!, parsed)).toBe(false)

    const fetchMock = vi.fn(async (input: string) => {
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true,
          dataDir: '/tmp/d',
          deskDir: '/tmp/desk',
          manifest: {
            schemaVersion: 1,
            revision: 1,
            seats: [{
              id: 'chief',
              primary: true,
              displayName: 'Chief',
              roleSummary: 'Lead',
              preset: 'cabinet-general',
              clearance: 'internal',
              badge: 'C',
              color: '#0f766e',
              canDispatch: true,
              canConsult: [],
              skills: [],
              authorizedDirs: [],
              currentSessionId: 's-1',
            }],
          },
          conflicts: [],
          auditTail: [],
          deliverables: [],
          schedulesBySeat: {},
        })
      }
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? 'USER.md'
        return jsonRes({ ok: true, key, content: key === 'USER.md' ? md : '', sha256: 'sha-996' })
      }
      return jsonRes({ ok: true })
    })

    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Hub))
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-user').textContent).toContain('Unique top-level rule')
      })
      expect(view.getByTestId('dsha-memhub-user').textContent).not.toContain('FAKE BULLET')
      // Nested child (lineIndex 9), fenced collision (lineIndex 13), and duplicate top-level (lineIndex 14) disable edit/forget
      expect((view.getByTestId('dsha-memhub-user-edit-9') as HTMLButtonElement).disabled).toBe(true)
      expect((view.getByTestId('dsha-memhub-user-forget-9') as HTMLButtonElement).disabled).toBe(true)
      expect(view.getByTestId('dsha-memhub-user-raw-hint-9')).toBeTruthy()
      expect((view.getByTestId('dsha-memhub-user-edit-13') as HTMLButtonElement).disabled).toBe(true)
      expect((view.getByTestId('dsha-memhub-user-forget-13') as HTMLButtonElement).disabled).toBe(true)
      expect(view.getByTestId('dsha-memhub-user-raw-hint-13')).toBeTruthy()
      expect((view.getByTestId('dsha-memhub-user-edit-14') as HTMLButtonElement).disabled).toBe(true)
      expect((view.getByTestId('dsha-memhub-user-forget-14') as HTMLButtonElement).disabled).toBe(true)
      // Unique top-level entry (lineIndex 12) stays inline-editable
      expect((view.getByTestId('dsha-memhub-user-edit-12') as HTMLButtonElement).disabled).toBe(false)
      expect((view.getByTestId('dsha-memhub-user-forget-12') as HTMLButtonElement).disabled).toBe(false)
      expect(view.queryByTestId('dsha-memhub-user-raw-hint-12')).toBeNull()
      view.unmount()
    } finally {
      unbind()
    }
  })

  it('re-anchors an inline edit to the moved or rewritten bullet and reports a lost target', () => {
    expect(findInlineEditAnchor('- New line\n- Pref V1\n', { lineIndex: 0, original: 'Pref V1' }))
      .toEqual({ lineIndex: 1, rawText: 'Pref V1', rawTarget: '- Pref V1' })
    expect(findInlineEditAnchor('- Pref V2 external\n', { lineIndex: 0, original: 'Pref V1' }))
      .toEqual({ lineIndex: 0, rawText: 'Pref V2 external', rawTarget: '- Pref V2 external' })
    expect(findInlineEditAnchor('- Something else\n', { lineIndex: 3, original: 'Pref V1' })).toBeUndefined()
    expect(findInlineEditAnchor('- Pref V1\n- Pref V1\n', { lineIndex: 0, original: 'Pref V1' })).toBeUndefined()
  })

  it('keeps KB search hits from different collections that share a path and line', async () => {
    const chiefSeat = {
      id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general',
      clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [],
      skills: [], authorizedDirs: [], currentSessionId: 's-1',
    }
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [chiefSeat] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
          knowledgeBySeat: {
            chief: [{ id: 'c1', title: '库A', docCount: 1, classification: 'internal', trust: 'curated' }],
            analyst: [{ id: 'c2', title: '库B', docCount: 1, classification: 'internal', trust: 'curated' }],
          },
        })
      }
      if (input === 'api/cabinet.growth' && body.action === 'kb-search') {
        const fromChief = body.seatId === 'chief'
        return jsonRes({
          ok: true, backend: 'fts', indexedFiles: 1,
          hits: [{
            collectionId: fromChief ? 'c1' : 'c2', collectionTitle: fromChief ? '库A' : '库B',
            relativePath: 'notes.md', absolutePath: `/tmp/${fromChief ? 'chief' : 'analyst'}/notes.md`,
            format: 'md', lineStart: 3, lineEnd: 3,
            snippet: fromChief ? 'HIT-FROM-CHIEF' : 'HIT-FROM-ANALYST', score: 1,
            classification: 'internal', trust: 'curated',
          }],
        })
      }
      if (input === 'api/cabinet.growth' && body.action === 'list-skills') return jsonRes({ ok: true, skills: [] })
      if (input.startsWith('api/cabinet.file')) return jsonRes({ ok: true, key: 'USER.md', content: '', sha256: 'sha-x' })
      return jsonRes({ ok: true })
    })
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
    const view = render(React.createElement(Hub))
    fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
    fireEvent.change(view.getByTestId('dsha-memhub-kb-input'), { target: { value: 'notes' } })
    fireEvent.click(view.getByTestId('dsha-memhub-kb-search'))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-kb-hits')).toBeTruthy() })
    const hits = view.getByTestId('dsha-memhub-kb-hits').textContent ?? ''
    expect(hits).toContain('HIT-FROM-CHIEF')
    expect(hits).toContain('HIT-FROM-ANALYST')
    expect(hits).toContain('库A')
    expect(hits).toContain('库B')
    expect(view.container.textContent).toContain('命中 2 条')
    view.unmount()
  })

  it('shows both untrusted and confidential badges on a growth proposal carrying both risks', async () => {
    const chiefSeat = {
      id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general',
      clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [],
      skills: [], authorizedDirs: [], currentSessionId: 's-1',
    }
    const both = {
      id: 'gp-both', kind: 'skill', status: 'pending', title: 'Both-risk skill', summary: 'Both-risk summary',
      origin: 'model-synthesis', createdAt: '2026-12-24T00:00:00Z', targetScope: 'shared',
      untrustedContext: true, confidentialContext: true, skillBody: 'body', allowedActions: ['confirm', 'dismiss'],
    }
    const plain = {
      id: 'gp-plain', kind: 'skill', status: 'pending', title: 'Plain skill', summary: 'Plain summary',
      origin: 'model-synthesis', createdAt: '2026-12-24T00:00:00Z', targetScope: 'shared',
      untrustedContext: false, skillBody: 'body', allowedActions: ['confirm', 'dismiss'],
    }
    const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [chiefSeat] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
          growthProposals: [both, plain],
        })
      }
      if (input === 'api/cabinet.growth' && body.action === 'list-skills') return jsonRes({ ok: true, skills: [] })
      if (input.startsWith('api/cabinet.file')) return jsonRes({ ok: true, key: 'USER.md', content: '', sha256: 'sha-x' })
      return jsonRes({ ok: true })
    })
    const store = new CabinetClientStore(fetchMock)
    await store.refresh()
    const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
    const view = render(React.createElement(Hub))
    await waitFor(() => { expect(view.getByTestId('dsha-memhub-growth-gp-both')).toBeTruthy() })
    const bothText = view.getByTestId('dsha-memhub-growth-gp-both').textContent ?? ''
    expect(bothText).toContain('外源上下文')
    expect(bothText).toContain('涉密上下文')
    expect(bothText).not.toContain('待批准')
    const plainText = view.getByTestId('dsha-memhub-growth-gp-plain').textContent ?? ''
    expect(plainText).toContain('待批准')
    expect(plainText).not.toContain('外源上下文')
    view.unmount()
  })

  it('shows a loading state instead of an empty memory card while USER.md is still loading', async () => {
    const chiefSeat = {
      id: 'chief', primary: true, displayName: 'Chief', roleSummary: 'Lead', preset: 'cabinet-general',
      clearance: 'confidential', badge: 'C', color: '#0f766e', canDispatch: true, canConsult: [],
      skills: [], authorizedDirs: [], currentSessionId: 's-1',
    }
    let releaseUserFile!: () => void
    const userFileGate = new Promise<void>((resolve) => { releaseUserFile = resolve })
    const fetchMock = vi.fn(async (input: string) => {
      if (input.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [chiefSeat] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {},
        })
      }
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(input, 'http://localhost').searchParams.get('key') ?? ''
        if (key === 'USER.md') {
          await userFileGate
          return jsonRes({ ok: true, key, content: '- **沟通偏好**：先给结论\n', sha256: 'sha-u' })
        }
        return jsonRes({ ok: true, key, content: '', sha256: 'sha-s' })
      }
      return jsonRes({ ok: true })
    })
    const unbind = bindLocaleSource({
      register: () => () => {},
      getSnapshot: () => ({ active: 'zh-CN' }),
      subscribe: () => () => {},
    })
    try {
      const store = new CabinetClientStore(fetchMock)
      await store.refresh()
      const Hub = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
      const view = render(React.createElement(Hub))
      await waitFor(() => { expect(view.queryByTestId('dsha-memhub-user')).toBeTruthy() })
      const loadingText = view.getByTestId('dsha-memhub-user').textContent ?? ''
      expect(loadingText).toContain('正在读取记忆')
      expect(loadingText).not.toContain('还没有记住的个人偏好')
      releaseUserFile()
      await waitFor(() => {
        expect(view.getByTestId('dsha-memhub-user').textContent).toContain('先给结论')
      })
      view.unmount()
    } finally {
      unbind()
    }
  })
})
