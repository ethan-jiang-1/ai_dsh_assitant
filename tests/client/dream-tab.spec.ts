// @vitest-environment happy-dom
/**
 * Slice D4 Background Organize & Recovery (`dream-tab.tsx`) unit & interaction tests:
 * - All 7 DREAM states (idle, queued + cancel, running, interrupted, failed, degraded, corrupt/needs_attention)
 * - Index rebuild (`rebuild-index`) and `needs_attention` dual terminal resolution buttons
 * - Read-only conflict pointer back to homepage, auto-clean undo, optional 旧/新 diff + batch run actions, en-US CJK-free
 */
import * as React from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import { clearCabinetToast } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { DreamRecoveryTab } from '../../packages/dsh-smart-assistant/src/client/panels/dream-tab'

afterEach(() => {
  clearCabinetToast()
  cleanup()
})

const zhT = (zh: string): string => zh
const enT = (_zh: string, en: string): string => en

function jsonRes(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

function renderDreamTab(store: CabinetClientStore, state = store.getSnapshot()): React.ReactElement {
  return React.createElement(DreamRecoveryTab, {
    store,
    state,
    lang: 'zh',
    t: zhT,
    parentBusy: false,
    onBack: () => {},
    onJumpToConflicts: () => {},
    onUndoApply: async () => {},
  })
}

describe('D4 DreamRecoveryTab', () => {
  it('renders all 7 runtime states with aria-live status banner and trigger/cancel controls', async () => {
    const cases = [
      {
        label: 'idle',
        dreamStatus: {
          indexCorrupt: false,
          running: false,
          lastDeepRunAt: '2026-12-14T10:00:00.000Z',
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
      {
        label: 'queued',
        dreamStatus: {
          indexCorrupt: false,
          running: false,
          pendingRequest: { requestId: 'req-1', requestedAt: '2026-12-15T10:00:00.000Z', trigger: 'idle' },
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
      {
        label: 'running',
        dreamStatus: {
          indexCorrupt: false,
          running: true,
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
      {
        label: 'interrupted',
        dreamStatus: {
          indexCorrupt: false,
          running: false,
          lastRun: {
            version: 1,
            runId: 'r-int',
            trigger: 'idle',
            status: 'interrupted',
            stage: 'model',
            createdAt: '2026-12-15T00:00:00Z',
            updatedAt: '2026-12-15T00:01:00Z',
            attempts: { model: 1, restart: 1 },
            lease: { owner: 'o', generation: 1, expiresAt: '2026-12-15T01:00:00Z' },
            sourceFingerprint: 'fp',
          },
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
      {
        label: 'failed',
        dreamStatus: {
          indexCorrupt: false,
          running: false,
          lastRun: {
            version: 1,
            runId: 'r-fail',
            trigger: 'manual',
            status: 'failed',
            stage: 'validate',
            error: { code: 'INVALID_OUTPUT', message: 'schema mismatch' },
            createdAt: '2026-12-15T00:00:00Z',
            updatedAt: '2026-12-15T00:01:00Z',
            attempts: { model: 2, restart: 0 },
            lease: { owner: 'o', generation: 1, expiresAt: '2026-12-15T01:00:00Z' },
            sourceFingerprint: 'fp',
          },
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
      {
        label: 'degraded',
        dreamStatus: {
          indexCorrupt: false,
          running: false,
          lastRun: {
            version: 1,
            runId: 'r-deg',
            trigger: 'startup',
            status: 'completed',
            stage: 'done',
            result: { degraded: true, autoCleanedCount: 1, memoryProposalIds: [], growthProposalIds: [], conflictIds: [] },
            createdAt: '2026-12-15T00:00:00Z',
            updatedAt: '2026-12-15T00:01:00Z',
            attempts: { model: 0, restart: 0 },
            lease: { owner: 'o', generation: 1, expiresAt: '2026-12-15T01:00:00Z' },
            sourceFingerprint: 'fp',
          },
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
      {
        label: 'corrupt',
        dreamStatus: {
          indexCorrupt: true,
          indexCorruptReason: 'checksum mismatch',
          running: false,
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
        },
      },
    ] as const

    for (const c of cases) {
      const actions: Array<Record<string, unknown>> = []
      const store = new CabinetClientStore(async (url, init) => {
        if (url.startsWith('api/cabinet.state')) {
          return jsonRes({
            ok: true,
            dataDir: '/tmp/d',
            deskDir: '/tmp/desk',
            manifest: { schemaVersion: 1, revision: 1, seats: [] },
            conflicts: [],
            auditTail: [],
            deliverables: [],
            schedulesBySeat: {},
            dreamStatus: c.dreamStatus,
          })
        }
        if (url === 'api/cabinet.dream' && (!init?.method || init.method === 'GET')) {
          return jsonRes({
            ok: true,
            status: c.dreamStatus,
            runs: [],
            recentApplies: [],
            needsAttention: [],
            budget: {},
            journal: [],
          })
        }
        if (url === 'api/cabinet.dream' && init?.method === 'POST') {
          actions.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
          return jsonRes({ ok: true })
        }
        return jsonRes({ ok: true })
      })
      await store.refresh()

      const view = render(React.createElement(DreamRecoveryTab, {
        store,
        state: store.getSnapshot(),
        lang: 'zh',
        t: zhT,
        parentBusy: false,
        onBack: () => {},
        onJumpToConflicts: () => {},
        onUndoApply: async () => {},
      }))
      const banner = view.getByTestId('dsha-dream-status-banner')
      expect(banner.getAttribute('aria-live')).toBe('polite')
      expect(banner.getAttribute('data-dream-state')).toBe(c.label)

      if (c.label === 'queued') {
        fireEvent.click(view.getByTestId('dsha-dream-cancel-queue'))
        await waitFor(() => { expect(actions.some(a => a.action === 'cancel')).toBe(true) })
      }
      if (c.label === 'corrupt') {
        expect(view.getByTestId('dsha-dream-corrupt-card')).toBeTruthy()
        expect((view.getByTestId('dsha-dream-run-now') as HTMLButtonElement).disabled).toBe(true)
        fireEvent.click(view.getByTestId('dsha-dream-rebuild-index'))
        await waitFor(() => { expect(actions.some(a => a.action === 'rebuild-index')).toBe(true) })
      }
      if (c.label === 'idle') {
        fireEvent.click(view.getByTestId('dsha-dream-run-now'))
        await waitFor(() => { expect(actions.some(a => a.action === 'run' && a.force === true)).toBe(true) })
      }
      view.unmount()
    }
  })

  it('a stale getDreamDetails response cannot overwrite a newer refresh (BUG-1116)', async () => {
    const pending: Array<(res: Response) => void> = []
    const makeRun = (runId: string, status: string): Record<string, unknown> => ({
      version: 1, runId, trigger: 'manual', status, stage: status === 'running' ? 'gather' : 'done',
      createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:01Z',
      attempts: { model: 0, restart: 0 },
      lease: { owner: 'o', generation: 1, expiresAt: '2026-12-27T01:00:00Z' },
      sourceFingerprint: 'fp',
    })
    const oldRun = makeRun('drm-old-1116', 'empty')
    const newRun = makeRun('drm-new-1116', 'running')
    const makeStatus = (running: boolean, run: Record<string, unknown>): Record<string, unknown> => ({
      indexCorrupt: false, running, lastRun: run, needsAttentionCount: 0, optionalMemoryCount: 0, optionalGrowthCount: 0,
    })
    let dreamStatus = makeStatus(false, oldRun)
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, dreamStatus,
        })
      }
      if (url === 'api/cabinet.dream' && (!init?.method || init.method === 'GET')) {
        return new Promise<Response>((resolve) => { pending.push(resolve) })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const view = render(renderDreamTab(store))
    await waitFor(() => { expect(pending).toHaveLength(1) })

    dreamStatus = makeStatus(true, newRun)
    await store.refresh()
    view.rerender(renderDreamTab(store))
    await waitFor(() => { expect(pending).toHaveLength(2) })

    pending[1]!(jsonRes({
      ok: true, status: dreamStatus, runs: [newRun], recentApplies: [], needsAttention: [], budget: {}, journal: [],
    }))
    await waitFor(() => { expect(view.getByTestId('dsha-dream-run-drm-new-1116')).toBeTruthy() })

    await act(async () => {
      pending[0]!(jsonRes({
        ok: true, status: makeStatus(false, oldRun), runs: [], recentApplies: [], needsAttention: [], budget: {}, journal: [],
      }))
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(view.queryByTestId('dsha-dream-run-drm-new-1116')).not.toBeNull()
    view.unmount()
  })

  it('a stale getDreamDetails error cannot surface over a newer successful refresh (BUG-1116)', async () => {
    const pending: Array<(res: Response) => void> = []
    const run = {
      version: 1, runId: 'drm-new-1116e', trigger: 'manual', status: 'running', stage: 'gather',
      createdAt: '2026-12-27T00:00:00Z', updatedAt: '2026-12-27T00:00:01Z',
      attempts: { model: 0, restart: 0 },
      lease: { owner: 'o', generation: 1, expiresAt: '2026-12-27T01:00:00Z' },
      sourceFingerprint: 'fp',
    }
    let dreamStatus = {
      indexCorrupt: false, running: false, lastRun: run,
      needsAttentionCount: 0, optionalMemoryCount: 0, optionalGrowthCount: 0,
    }
    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) {
        return jsonRes({
          ok: true, dataDir: '/tmp/d', deskDir: '/tmp/desk',
          manifest: { schemaVersion: 1, revision: 1, seats: [] },
          conflicts: [], auditTail: [], deliverables: [], schedulesBySeat: {}, dreamStatus,
        })
      }
      if (url === 'api/cabinet.dream' && (!init?.method || init.method === 'GET')) {
        return new Promise<Response>((resolve) => { pending.push(resolve) })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()
    const view = render(renderDreamTab(store))
    await waitFor(() => { expect(pending).toHaveLength(1) })
    dreamStatus = { ...dreamStatus, running: true }
    await store.refresh()
    view.rerender(renderDreamTab(store))
    await waitFor(() => { expect(pending).toHaveLength(2) })

    pending[1]!(jsonRes({
      ok: true, status: dreamStatus, runs: [run], recentApplies: [], needsAttention: [], budget: {}, journal: [],
    }))
    await waitFor(() => { expect(view.getByTestId('dsha-dream-run-drm-new-1116e')).toBeTruthy() })
    await act(async () => {
      pending[0]!(new Response(JSON.stringify({ ok: false, error: 'old details failed' }), { status: 500 }))
      await new Promise(resolve => setTimeout(resolve, 0))
    })
    expect(view.queryByTestId('dsha-dream-error')).toBeNull()
    expect(view.getByTestId('dsha-dream-run-drm-new-1116e')).toBeTruthy()
    view.unmount()
  })

  it('handles needs_attention dual exit, read-only conflict pointer, auto-clean undo, optional diffs & en-US', async () => {
    const dreamPosts: Array<Record<string, unknown>> = []
    const memoryPosts: Array<Record<string, unknown>> = []
    const undoneOps: string[] = []
    const jumpedToConflicts = vi.fn()
    const growthPosts: Array<Record<string, unknown>> = []

    const statePayload = {
      ok: true,
      dataDir: '/tmp/d',
      deskDir: '/tmp/desk',
      manifest: { schemaVersion: 1, revision: 1, seats: [] },
      conflicts: [{
        id: 'cfl-front',
        targetFile: 'USER.md',
        existingClaim: 'Weekly brief',
        proposedClaim: 'Daily brief',
        sourceSessionId: 's-1',
        untrusted: false,
        status: 'pending',
        createdAt: '2026-12-15T00:00:00Z',
      }],
      auditTail: [],
      deliverables: [],
      schedulesBySeat: {},
      memoryProposals: [{
        id: 'mp-opt-1',
        targetFile: 'USER.md',
        bullet: '**Briefing**: Send bulleted summary first',
        previousLine: '- **Briefing**: Send long paragraphs',
        origin: 'dream',
        attention: 'optional',
        dreamRunId: 'run-77',
        synthesis: 'Deduped duplicate briefing styles from 2 sessions.',
        untrustedContext: true,
        status: 'pending',
        createdAt: '2026-12-15T08:00:00Z',
        sessionId: 'dream',
      }],
      growthProposals: [{
        id: 'gp-opt-1',
        kind: 'skill',
        origin: 'sleep',
        attention: 'optional',
        status: 'pending',
        targetScope: 'shared',
        title: 'Clean Summary Checklist',
        summary: 'Three-point checklist for weekly review.',
        untrustedContext: false,
        createdAt: '2026-12-15T08:00:00Z',
      }],
      dreamStatus: {
        indexCorrupt: false,
        running: false,
        lastRun: {
          version: 1,
          runId: 'run-77',
          trigger: 'idle',
          status: 'completed',
          stage: 'done',
          result: {
            degraded: false,
            autoCleanedCount: 1,
            memoryProposalIds: ['mp-opt-1'],
            growthProposalIds: ['gp-opt-1'],
            conflictIds: [],
          },
          createdAt: '2026-12-15T08:00:00Z',
          updatedAt: '2026-12-15T08:01:00Z',
          attempts: { model: 1, restart: 0 },
          lease: { owner: 'o', generation: 1, expiresAt: '2026-12-15T09:00:00Z' },
          sourceFingerprint: 'fp-1',
        },
        needsAttentionCount: 1,
        optionalMemoryCount: 1,
        optionalGrowthCount: 1,
      },
    }

    const detailsPayload = {
      ok: true,
      status: statePayload.dreamStatus,
      runs: [statePayload.dreamStatus.lastRun],
      recentApplies: [{
        version: 1,
        opId: 'op-ac-1',
        sourceKind: 'auto_clean',
        targetFile: 'USER.md',
        status: 'committed',
        beforeHash: 'bh',
        afterHash: 'ah',
        beforeSnapshot: '',
        linePatch: { insertedLines: [], removedLines: ['- （当前无记录）'] },
        summary: 'Removed factory seed placeholder',
        createdAt: '2026-12-15T08:00:30Z',
        updatedAt: '2026-12-15T08:00:30Z',
      }],
      needsAttention: [{
        record: {
          version: 1,
          opId: 'op-att-1',
          sourceKind: 'manual_edit',
          targetFile: 'USER.md',
          status: 'needs_attention',
          beforeHash: 'b1',
          afterHash: 'a1',
          beforeSnapshot: '- Original claim',
          linePatch: { insertedLines: ['- Edited claim'], removedLines: ['- Original claim'] },
          createdAt: '2026-12-15T07:00:00Z',
          updatedAt: '2026-12-15T07:30:00Z',
          lastError: 'Target line changed on disk',
        },
        beforeText: '- Original claim',
        currentText: '- Modified externally',
      }],
      budget: {},
      journal: [],
    }

    const store = new CabinetClientStore(async (url, init) => {
      if (url.startsWith('api/cabinet.state')) return jsonRes(statePayload)
      if (url === 'api/cabinet.dream' && (!init?.method || init.method === 'GET')) return jsonRes(detailsPayload)
      if (url === 'api/cabinet.dream' && init?.method === 'POST') {
        dreamPosts.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
        return jsonRes({ ok: true })
      }
      if (url === 'api/cabinet.growth' && init?.method === 'POST') {
        growthPosts.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
        return jsonRes({ ok: true })
      }
      if (url.startsWith('api/cabinet.memory-proposal') && init?.method === 'POST') {
        memoryPosts.push(JSON.parse(typeof init.body === 'string' ? init.body : '{}') as Record<string, unknown>)
        return jsonRes({ ok: true })
      }
      return jsonRes({ ok: true })
    })
    await store.refresh()

    // Check zh-CN interactions first
    const viewZh = render(React.createElement(DreamRecoveryTab, {
      store,
      state: store.getSnapshot(),
      lang: 'zh',
      t: zhT,
      parentBusy: false,
      onBack: () => {},
      onJumpToConflicts: jumpedToConflicts,
      onUndoApply: async (opId) => { undoneOps.push(opId) },
    }))
    await waitFor(() => {
      expect(viewZh.getByTestId('dsha-dream-attention-op-att-1')).toBeTruthy()
    })

    // Needs-attention comparison + both terminal buttons
    expect(viewZh.getByTestId('dsha-dream-attention-op-att-1').textContent).toContain('- Original claim')
    expect(viewZh.getByTestId('dsha-dream-attention-op-att-1').textContent).toContain('- Modified externally')
    fireEvent.click(viewZh.getByTestId('dsha-dream-keep-op-att-1'))
    await waitFor(() => {
      expect(dreamPosts).toContainEqual({ action: 'resolve-attention', opId: 'op-att-1', resolution: 'resolved_keep_current' })
    })
    fireEvent.click(viewZh.getByTestId('dsha-dream-revert-op-att-1'))
    await waitFor(() => {
      expect(dreamPosts).toContainEqual({ action: 'resolve-attention', opId: 'op-att-1', resolution: 'resolved_force_reverted' })
    })

    // Read-only conflict pointer (no accept/keep conflict buttons duplicated here)
    expect(viewZh.queryByTestId('dsha-memhub-conflict-accept-cfl-front')).toBeNull()
    fireEvent.click(viewZh.getByTestId('dsha-dream-jump-conflicts'))
    expect(jumpedToConflicts).toHaveBeenCalledTimes(1)

    // Auto-clean independent undo
    fireEvent.click(viewZh.getByTestId('dsha-dream-undo-op-ac-1'))
    await waitFor(() => { expect(undoneOps).toEqual(['op-ac-1']) })

    // Optional suggestion explicit Old/New text labels + Why toggle + batch dismiss/revert
    const optCard = viewZh.getByTestId('dsha-dream-opt-mp-opt-1')
    expect(optCard.textContent).toContain('旧')
    expect(optCard.textContent).toContain('新')
    fireEvent.click(viewZh.getByTestId('dsha-dream-opt-why-mp-opt-1'))
    expect(viewZh.getByTestId('dsha-dream-opt-detail-mp-opt-1').textContent).toContain('Deduped duplicate briefing styles')
    // BUG-696: untrusted optional memory needs an explicit second click before confirmUntrusted=true.
    fireEvent.click(viewZh.getByTestId('dsha-dream-opt-accept-mp-opt-1'))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(memoryPosts.filter(p => p.id === 'mp-opt-1')).toHaveLength(0)
    fireEvent.click(viewZh.getByTestId('dsha-dream-opt-accept-mp-opt-1'))
    await waitFor(() => {
      expect(memoryPosts).toContainEqual({ id: 'mp-opt-1', action: 'confirm', confirmUntrusted: true })
    })
    fireEvent.click(viewZh.getByTestId('dsha-dream-dismiss-run-run-77'))
    await waitFor(() => {
      expect(dreamPosts).toContainEqual({ action: 'dismiss-run', runId: 'run-77' })
    })
    fireEvent.click(viewZh.getByTestId('dsha-dream-revert-run-run-77'))
    await waitFor(() => {
      expect(dreamPosts).toContainEqual({ action: 'revert-run', runId: 'run-77' })
    })
    expect(viewZh.getByTestId('dsha-dream-run-run-77')).toBeTruthy()
    viewZh.unmount()

    // Check en-US renders zero CJK characters anywhere
    const viewEn = render(React.createElement(DreamRecoveryTab, {
      store,
      state: store.getSnapshot(),
      lang: 'en',
      t: enT,
      parentBusy: false,
      onBack: () => {},
      onJumpToConflicts: jumpedToConflicts,
      onUndoApply: async () => {},
    }))
    await waitFor(() => {
      expect(viewEn.getByTestId('dsha-dream-attention-op-att-1')).toBeTruthy()
    })
    expect(/[\u4e00-\u9fff]/u.test(viewEn.container.textContent ?? '')).toBe(false)
    viewEn.unmount()
  })
})
