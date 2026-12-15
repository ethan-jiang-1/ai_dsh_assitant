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
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { groupMemoryEntries, parseMemoryEntries } from '../../packages/dsh-smart-assistant/src/client/panels/memory-parse'

afterEach(() => {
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
})
