// @vitest-environment happy-dom
/**
 * Deterministic concurrency tests for `useVersionedAsync`, `useKeyedSingleFlight`, and all 5
 * migrated high-frequency client panels. Zero real timer races: every async turn uses
 * explicit deferred Promises.
 */
import * as React from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CabinetClientStore } from '../../packages/dsh-smart-assistant/src/client/contract/api'
import type { ClientContext, SidebarRightTabInfo } from '../../packages/dsh-smart-assistant/src/client/contract/contracts'
import { useKeyedSingleFlight, useVersionedAsync } from '../../packages/dsh-smart-assistant/src/client/contract/hooks'
import { clearCabinetToast, registerToastOverlay } from '../../packages/dsh-smart-assistant/src/client/contract/primitives'
import { createActionBoard } from '../../packages/dsh-smart-assistant/src/client/board/action-board'
import { createMemoryHubPanel } from '../../packages/dsh-smart-assistant/src/client/panels/memory-hub-panel'
import { DreamRecoveryTab } from '../../packages/dsh-smart-assistant/src/client/panels/dream-tab'
import { DeskRelocateCard } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/desk-relocate-card'
import { PersonaTab } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/persona-tab'
import { SeatsGallery } from '../../packages/dsh-smart-assistant/src/client/panels/cabinet-tabs/seats-tab'
import { createReaderTabBody, createRightSidebarGuide } from '../../packages/dsh-smart-assistant/src/client/reader/reader-tab'

afterEach(() => {
  clearCabinetToast()
  cleanup()
})

const zhT = (zh: string): string => zh

interface Deferred<T> {
  readonly promise: Promise<T>
  readonly resolve: (value: T) => void
  readonly reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>
}

function makeBaseState(overrides: Record<string, unknown> = {}) {
  return {
    ok: true as const,
    dataDir: '/data',
    deskDir: '/desk',
    primarySeatId: 'chief',
    manifest: {
      schemaVersion: 1 as const,
      revision: 1,
      seats: [
        {
          id: 'chief',
          displayName: 'Chief',
          roleSummary: 'Coordinator',
          preset: 'cabinet-general' as const,
          clearance: 'confidential' as const,
          canDispatch: true,
          canConsult: ['finance'],
          badge: 'C',
          color: '#336699',
          primary: true,
          currentSessionId: 'sess-chief',
          authorizedDirs: [],
        },
        {
          id: 'finance',
          displayName: 'Finance',
          roleSummary: 'Offline analyst',
          preset: 'cabinet-sealed' as const,
          clearance: 'confidential' as const,
          canDispatch: false,
          canConsult: [],
          badge: 'F',
          color: '#227755',
          currentSessionId: 'sess-fin',
          authorizedDirs: [],
        },
      ],
    },
    conflicts: [],
    auditTail: [],
    deliverables: [
      {
        dir: 'deliverables/2026-12-01-a',
        title: 'Alpha',
        files: ['README.md'],
        updatedAt: '2026-12-01T00:00:00Z',
        authorSeatId: 'finance',
      },
      {
        dir: 'deliverables/2026-12-02-b',
        title: 'Beta',
        files: ['README.md'],
        updatedAt: '2026-12-02T00:00:00Z',
        authorSeatId: 'finance',
      },
    ],
    schedulesBySeat: {},
    matters: [
      {
        matterId: 'm-done-1',
        title: 'Done Matter 1',
        brief: 'b1',
        status: 'delivered' as const,
        sessionId: 'sess-m1',
        originSessionId: 'sess-chief',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-02T00:00:00Z',
        deliverableDirs: [],
      },
      {
        matterId: 'm-done-2',
        title: 'Done Matter 2',
        brief: 'b2',
        status: 'delivered' as const,
        sessionId: 'sess-m2',
        originSessionId: 'sess-chief',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-02T00:00:00Z',
        deliverableDirs: [],
      },
      {
        matterId: 'm-arch-1',
        title: 'Archived Matter',
        brief: 'b3',
        status: 'archived' as const,
        sessionId: 'sess-arch',
        originSessionId: 'sess-chief',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-02T00:00:00Z',
        deliverableDirs: [],
      },
    ],
    activeDispatches: [],
    recentDispatches: [],
    memoryProposals: [],
    memoryProposalHistory: [],
    growthProposals: [],
    inboxArrivals: [],
    routines: [],
    ...overrides,
  }
}

describe('useVersionedAsync & useKeyedSingleFlight primitives', () => {
  it('discards out-of-order responses, aborts superseded/unmounted signals, and isolates local errors under StrictMode', async () => {
    const signals: AbortSignal[] = []
    const observed: string[] = []
    const errors: unknown[] = []
    let latestHandle!: ReturnType<typeof useVersionedAsync>

    function Probe() {
      const req = useVersionedAsync()
      latestHandle = req
      return React.createElement(
        'div',
        { 'data-testid': 'probe', 'data-loading': String(req.loading) },
        req.error instanceof Error ? req.error.message : '',
      )
    }

    const view = render(React.createElement(React.StrictMode, null, React.createElement(Probe)))
    const d1 = deferred<string>()
    const d2 = deferred<string>()
    const called: string[] = []

    act(() => {
      void latestHandle.run(
        ({ signal }) => { called.push('w1'); signals.push(signal); return d1.promise },
        { onSuccess: (v) => { observed.push(v) } },
      )
      void latestHandle.run(
        ({ signal }) => { called.push('w2'); signals.push(signal); return d2.promise },
        { onSuccess: (v) => { observed.push(v) } },
      )
    })
    await act(async () => { await Promise.resolve() })
    expect(called).toEqual(['w1', 'w2'])
    expect(signals).toHaveLength(2)
    expect(signals[0]?.aborted).toBe(true)
    expect(signals[1]?.aborted).toBe(false)

    await act(async () => { d2.resolve('second'); await d2.promise })
    expect(observed).toEqual(['second'])

    // Throwing inside onSuccess must not reject run() or skip onSettled.
    const settled: string[] = []
    await act(async () => {
      await expect(latestHandle.run(
        async () => 'ok',
        {
          onSuccess: () => { throw new Error('cb-boom') },
          onSettled: () => { settled.push('done') },
        },
      )).resolves.toBe('ok')
    })
    expect(settled).toEqual(['done'])
    expect(view.getByTestId('probe').textContent).toBe('cb-boom')

    const dErr = deferred<string>()
    act(() => {
      void latestHandle.run(
        ({ signal }) => { signals.push(signal); return dErr.promise },
        { onError: (e) => { errors.push(e) } },
      )
    })
    await act(async () => { dErr.reject(new Error('local boom')); await Promise.resolve() })
    expect(view.getByTestId('probe').textContent).toBe('local boom')
    expect(errors).toHaveLength(1)
    act(() => { latestHandle.clearError() })
    expect(view.getByTestId('probe').textContent).toBe('')

    const dUnmount = deferred<string>()
    act(() => {
      void latestHandle.run(
        ({ signal }) => { signals.push(signal); return dUnmount.promise },
        { onSuccess: (v) => { observed.push(v) } },
      )
    })
    await act(async () => { await Promise.resolve() })
    view.unmount()
    expect(signals[3]?.aborted).toBe(true)
    await act(async () => { dUnmount.resolve('after-unmount'); await dUnmount.promise })
    expect(observed).toEqual(['second'])
  })

  it('deduplicates same-key double-clicks while allowing distinct keys concurrently and releasing on error', async () => {
    let flight!: ReturnType<typeof useKeyedSingleFlight>
    function Probe() {
      flight = useKeyedSingleFlight()
      return React.createElement('div', { 'data-testid': 'keys' }, [...flight.pendingKeys].join(','))
    }
    const view = render(React.createElement(Probe))
    const a = deferred<string>()
    const b = deferred<string>()
    const calls: string[] = []

    act(() => {
      void flight.run('a', () => { calls.push('a1'); return a.promise }).catch(() => {})
      void flight.run('a', () => { calls.push('a2'); return Promise.resolve('dup') })
      void flight.run('b', () => { calls.push('b1'); return b.promise })
    })
    expect(calls).toEqual(['a1', 'b1'])
    expect(flight.isPending('a')).toBe(true)
    expect(flight.isPending('b')).toBe(true)

    await act(async () => { a.reject(new Error('fail-a')); await Promise.resolve() })
    expect(flight.isPending('a')).toBe(false)
    expect(flight.isPending('b')).toBe(true)
    await act(async () => {
      const retry = await flight.run('a', async () => { calls.push('a3'); return 'ok' })
      expect(retry).toBe('ok')
    })
    expect(calls).toEqual(['a1', 'b1', 'a3'])
    await act(async () => { b.resolve('done-b'); await b.promise })
    expect(view.getByTestId('keys').textContent).toBe('')
  })
})

describe('5 high-frequency panels concurrency migration', () => {
  it('DreamRecoveryTab drops stale out-of-order details, aborts on unmount, and keeps load error local', async () => {
    const reqs: { signal: AbortSignal | null | undefined; d: Deferred<Response> }[] = []
    const store = new CabinetClientStore(async (input, init) => {
      if (input === 'api/cabinet.dream') {
        const d = deferred<Response>()
        reqs.push({ signal: init?.signal, d })
        return d.promise
      }
      return jsonResp(makeBaseState())
    })
    await store.refresh()

    const makeRun = (runId: string) => ({
      version: 1 as const,
      runId,
      trigger: 'manual' as const,
      status: 'completed' as const,
      stage: 'done' as const,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      attempts: { model: 1, restart: 0 },
      lease: { owner: 'o', generation: 1, expiresAt: '2026-12-01T01:00:00Z' },
      sourceFingerprint: 'fp',
    })

    const makeDetails = (runId: string) => ({
      ok: true,
      status: {
        indexCorrupt: false,
        running: false,
        needsAttentionCount: 0,
        optionalMemoryCount: 0,
        optionalGrowthCount: 0,
        lastRun: makeRun(runId),
      },
      runs: [makeRun(runId)],
      recentApplies: [],
      needsAttention: [],
      budget: {
        userChars: 0, userLimit: 2500, sharedChars: 0, sharedLimit: 3000,
        user: { file: 'USER.md', chars: 0, limit: 2500, level: 'ok' },
        shared: { file: 'shared/MEMORY.md', chars: 0, limit: 3000, level: 'ok' },
      },
      journal: [],
    })

    const props = (runId: string) => ({
      store,
      state: {
        ...store.getSnapshot(),
        dreamStatus: {
          indexCorrupt: false,
          running: false,
          needsAttentionCount: 0,
          optionalMemoryCount: 0,
          optionalGrowthCount: 0,
          lastRun: makeRun(runId),
        },
      },
      lang: 'zh' as const,
      t: zhT,
      parentBusy: false,
      onBack: () => {},
      onJumpToConflicts: () => {},
      onUndoApply: async () => {},
    })

    const view = render(React.createElement(DreamRecoveryTab, props('run-old')))
    expect(reqs).toHaveLength(1)
    view.rerender(React.createElement(DreamRecoveryTab, props('run-new')))
    expect(reqs).toHaveLength(2)
    expect(reqs[0]?.signal?.aborted).toBe(true)

    await act(async () => { reqs[1]?.d.resolve(jsonResp(makeDetails('run-new'))); await Promise.resolve() })
    await waitFor(() => { expect(view.queryByTestId('dsha-dream-run-run-new')).not.toBeNull() })
    await act(async () => { reqs[0]?.d.resolve(jsonResp(makeDetails('run-old'))); await Promise.resolve() })
    expect(view.queryByTestId('dsha-dream-run-run-new')).not.toBeNull()
    expect(view.queryByTestId('dsha-dream-run-run-old')).toBeNull()

    view.rerender(React.createElement(DreamRecoveryTab, props('run-err')))
    expect(reqs).toHaveLength(3)
    await act(async () => { reqs[2]?.d.reject(new Error('dream down')); await Promise.resolve() })
    await waitFor(() => { expect(view.queryByTestId('dsha-dream-error')).not.toBeNull() })
    expect(store.getSnapshot().error).toBeUndefined()

    view.rerender(React.createElement(DreamRecoveryTab, props('run-unmount')))
    expect(reqs).toHaveLength(4)
    view.unmount()
    expect(reqs[3]?.signal?.aborted).toBe(true)
  })

  it('MemoryHubPanel drops stale out-of-order list-skills and KB hits, keeps errors local, and aborts on unmount', async () => {
    const kbReqs: { term: string; signal: AbortSignal | null | undefined; d: Deferred<Response> }[] = []
    const skillReqs: { signal: AbortSignal | null | undefined; d: Deferred<Response> }[] = []
    const emptyTel = {
      schemaVersion: 1,
      skills: {},
      knowledge: {},
      memories: {},
      goldenDeliverables: [],
      knowledgeGaps: [],
    }
    const store = new CabinetClientStore(async (input, init) => {
      if (input === 'api/cabinet.growth') {
        const body = parseBody(init) as { action?: string; query?: string }
        if (body.action === 'kb-search') {
          const d = deferred<Response>()
          kbReqs.push({ term: body.query ?? '', signal: init?.signal, d })
          return d.promise
        }
        if (body.action === 'list-skills') {
          const d = deferred<Response>()
          skillReqs.push({ signal: init?.signal, d })
          return d.promise
        }
        return jsonResp({ ok: true, skills: [], telemetry: emptyTel })
      }
      if (input.startsWith('api/cabinet.file')) return jsonResp({ ok: true, key: 'USER.md', content: '', sha256: 'abc' })
      return jsonResp(makeBaseState({
        knowledgeBySeat: {
          chief: [{ id: 'kb1', title: 'KB', scope: 'shared', path: 'k', classification: 'internal', trust: 'trusted' }],
        },
      }))
    })
    await store.refresh()
    const Panel = createMemoryHubPanel({ root: {}, effect: () => () => {} }, store)
    const view = render(React.createElement(Panel))
    await waitFor(() => { expect(view.queryByTestId('dsha-memory-hub-panel')).not.toBeNull() })
    fireEvent.click(view.getByTestId('dsha-memhub-tab-playbooks'))
    await waitFor(() => { expect(skillReqs.length).toBe(1) })
    // Fail initial load -> retry button stays strictly local (zero store.error pollution).
    await act(async () => {
      skillReqs[0]?.d.reject(new Error('skills down'))
      await Promise.resolve()
    })
    await waitFor(() => { expect(view.queryByTestId('dsha-memhub-skills-retry')).not.toBeNull() })
    expect(store.getSnapshot().error).toBeUndefined()
    fireEvent.click(view.getByTestId('dsha-memhub-skills-retry'))
    await waitFor(() => { expect(skillReqs.length).toBe(2) })
    await act(async () => {
      skillReqs[1]?.d.resolve(jsonResp({
        ok: true,
        skills: [{ slug: 'fresh-skill', title: 'FreshSkill', description: 'd', scope: 'shared', body: 'b', hits: 0, negativeCount: 0 }],
        telemetry: emptyTel,
      }))
      await Promise.resolve()
    })
    await waitFor(() => { expect(view.container.textContent).toContain('FreshSkill') })
    await waitFor(() => { expect(view.queryByTestId('dsha-memhub-kb-input')).not.toBeNull() })

    const input = view.getByTestId('dsha-memhub-kb-input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'first' } })
    fireEvent.click(view.getByTestId('dsha-memhub-kb-search'))
    await waitFor(() => { expect(kbReqs.length).toBe(1) })

    fireEvent.change(input, { target: { value: 'second' } })
    expect(kbReqs[0]?.signal?.aborted).toBe(true)
    fireEvent.click(view.getByTestId('dsha-memhub-kb-search'))
    await waitFor(() => { expect(kbReqs.length).toBe(2) })

    // Stale first KB response resolves after second is active; stale hit must never render.
    await act(async () => {
      kbReqs[0]?.d.resolve(jsonResp({
        ok: true,
        backend: 'fake',
        indexedFiles: 1,
        hits: [{
          collectionId: 'kb1',
          relativePath: 'stale.md',
          lineStart: 1,
          lineEnd: 2,
          snippet: 'STALE_KB_HIT',
          score: 1,
        }],
        gaps: [],
      }))
      await Promise.resolve()
    })
    expect(view.container.textContent).not.toContain('STALE_KB_HIT')

    await act(async () => { kbReqs[1]?.d.reject(new Error('kb boom')); await Promise.resolve() })
    expect(store.getSnapshot().error).toBeUndefined()

    fireEvent.click(view.getByTestId('dsha-memhub-kb-search'))
    await waitFor(() => { expect(kbReqs.length).toBe(3) })
    view.unmount()
    expect(kbReqs[2]?.signal?.aborted).toBe(true)
  })

  it('ReaderTab preserves BUG-665 byte-identical refresh, drops stale deliverable, and isolates keyed golden clicks', async () => {
    const delivReqs: { dir: string; signal: AbortSignal | null | undefined; d: Deferred<Response> }[] = []
    const srcReqs: { target: string; signal: AbortSignal | null | undefined; d: Deferred<Response> }[] = []
    const goldenCalls: { dir: string; d: Deferred<Response> }[] = []
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.deliverable')) {
        const dir = new URL(`http://x/${input}`).searchParams.get('dir') ?? ''
        const d = deferred<Response>()
        delivReqs.push({ dir, signal: init?.signal, d })
        return d.promise
      }
      if (input.startsWith('api/cabinet.source')) {
        const target = new URL(`http://x/${input}`).searchParams.get('target') ?? ''
        const d = deferred<Response>()
        srcReqs.push({ target, signal: init?.signal, d })
        return d.promise
      }
      if (input === 'api/cabinet.growth') {
        const body = parseBody(init) as { dir: string }
        const d = deferred<Response>()
        goldenCalls.push({ dir: body.dir, d })
        return d.promise
      }
      return jsonResp(makeBaseState())
    })
    await store.refresh()

    const bundleResp = (dir: string, title: string) => jsonResp({
      ok: true,
      bundle: {
        ok: true,
        dir,
        files: ['README.md'],
        primaryFile: 'README.md',
        primaryContent: `# ${title}\n\n## 事实与依据\n- fact ${title} [src.md:L1](src.md:L1)\n`,
        citations: ['src.md:L1'],
      },
      attribution: { authorSeatId: 'finance', authorLabel: 'Finance' },
    })

    const Reader = createReaderTabBody(store)
    const makeTab = (dir: string, rev: number): SidebarRightTabInfo => ({
      sidebar: { expanded: true, fullscreen: false },
      panel: { id: 'right-panel' },
      tab: {
        id: 'tab-1',
        kind: 'dsha-reader',
        contentId: '',
        visible: true,
        navigation: { params: { dir, title: dir }, revision: rev },
        actions: { close: () => {}, openTab: () => {} },
      },
    })

    const view = render(React.createElement(Reader, { sessionId: 'sess-chief', useTabInfo: () => makeTab('deliverables/2026-12-01-a', 1) }))
    expect(delivReqs).toHaveLength(1)
    view.rerender(React.createElement(Reader, { sessionId: 'sess-chief', useTabInfo: () => makeTab('deliverables/2026-12-02-b', 2) }))
    expect(delivReqs[0]?.signal?.aborted).toBe(true)

    await act(async () => { delivReqs[1]?.d.resolve(bundleResp('deliverables/2026-12-02-b', 'BetaDoc')); await Promise.resolve() })
    await waitFor(() => { expect(view.container.textContent).toContain('BetaDoc') })
    await act(async () => { delivReqs[0]?.d.resolve(bundleResp('deliverables/2026-12-01-a', 'AlphaDoc')); await Promise.resolve() })
    expect(view.container.textContent).toContain('BetaDoc')
    expect(view.container.textContent).not.toContain('AlphaDoc')

    // BUG-665: byte-identical revision refresh must keep an in-flight citation read alive.
    const citeBtn = view.container.querySelector<HTMLElement>('[data-testid^="dsha-reader-fact-"], button[data-dsha-md-cite]')
    expect(citeBtn).not.toBeNull()
    if (citeBtn === null) throw new Error('expected real citation button in SourceLinkedReader')
    fireEvent.click(citeBtn)
    await waitFor(() => { expect(srcReqs.length).toBe(1) })
    view.rerender(React.createElement(Reader, { sessionId: 'sess-chief', useTabInfo: () => makeTab('deliverables/2026-12-02-b', 3) }))
    await waitFor(() => { expect(delivReqs.length).toBe(3) })
    await act(async () => { delivReqs[2]?.d.resolve(bundleResp('deliverables/2026-12-02-b', 'BetaDoc')); await Promise.resolve() })
    expect(srcReqs[0]?.signal?.aborted).toBe(false)
    await act(async () => {
      srcReqs[0]?.d.resolve(jsonResp({ ok: true, path: 'src.md', content: 'CITED LINE', truncated: false }))
      await Promise.resolve()
    })
    await waitFor(() => { expect(view.container.textContent).toContain('CITED LINE') })
    view.unmount()

    // CabinetRightGuide: keyed single-flight dedups same deliverable while allowing distinct deliverables concurrently.
    const Guide = createRightSidebarGuide({ root: {}, effect: () => () => {} }, store)
    const gView = render(React.createElement(Guide, { sessionId: 'sess-chief' }))
    const gA = gView.getByTestId('dsha-guide-golden-deliverables/2026-12-01-a')
    const gB = gView.getByTestId('dsha-guide-golden-deliverables/2026-12-02-b')
    fireEvent.click(gA)
    fireEvent.click(gA)
    fireEvent.click(gB)
    expect(goldenCalls.map(c => c.dir)).toEqual(['deliverables/2026-12-01-a', 'deliverables/2026-12-02-b'])
    const emptyTelemetry = { schemaVersion: 1, skills: {}, knowledge: {}, memories: {}, goldenDeliverables: [], knowledgeGaps: [] }
    await act(async () => {
      goldenCalls[0]?.d.resolve(jsonResp({ ok: true, marked: true, telemetry: emptyTelemetry }))
      await Promise.resolve()
    })
    await act(async () => {
      goldenCalls[1]?.d.resolve(jsonResp({ ok: true, marked: true, telemetry: emptyTelemetry }))
      await Promise.resolve()
    })
    expect(store.getSnapshot().error).toBeUndefined()
  })

  it('PersonaTab, DeskRelocateCard, and SeatsGallery guard out-of-order reads and keyed double-clicks', async () => {
    const fileReqs: { key: string; signal: AbortSignal | null | undefined; d: Deferred<Response> }[] = []
    const deskReqs: { deskDir: string; d: Deferred<Response> }[] = []
    const openReqs: { seatId: string; d: Deferred<Response> }[] = []
    const store = new CabinetClientStore(async (input, init) => {
      if (input.startsWith('api/cabinet.file')) {
        const key = new URL(`http://x/${input}`).searchParams.get('key') ?? ''
        const d = deferred<Response>()
        fileReqs.push({ key, signal: init?.signal, d })
        return d.promise
      }
      if (input === 'api/cabinet.desk') {
        const body = parseBody(init) as { deskDir: string }
        const d = deferred<Response>()
        deskReqs.push({ deskDir: body.deskDir, d })
        return d.promise
      }
      if (input === 'api/cabinet.seat-direct') {
        const body = parseBody(init) as { seatId: string }
        const d = deferred<Response>()
        openReqs.push({ seatId: body.seatId, d })
        return d.promise
      }
      return jsonResp(makeBaseState())
    })
    await store.refresh()

    const notices: string[] = []
    const setNotice = (n?: { readonly text: string }): void => { if (n) notices.push(n.text) }
    const pView = render(React.createElement(PersonaTab, {
      t: zhT,
      state: store.getSnapshot(),
      store,
      saving: false,
      lockSave: () => {},
      clearErr: () => {},
      setErr: (e) => { notices.push(String(e)) },
      setOk: (m) => { notices.push(m) },
      setNotice,
      onGuardDirty: (_z, _e, proceed) => { proceed() },
      panelAliveRef: { current: true },
      brainGuardRef: { current: { dirty: false, fileKey: '' } },
    }))
    expect(fileReqs).toHaveLength(1)
    fireEvent.change(pView.getByTestId('dsha-file-select'), { target: { value: 'advisors/finance/SOUL.md' } })
    expect(fileReqs[0]?.signal?.aborted).toBe(true)
    await act(async () => {
      fileReqs[1]?.d.resolve(jsonResp({ ok: true, key: 'advisors/finance/SOUL.md', content: 'FINANCE_SOUL', sha256: 's2' }))
      await Promise.resolve()
    })
    await act(async () => {
      fileReqs[0]?.d.resolve(jsonResp({ ok: true, key: 'advisors/chief/SOUL.md', content: 'CHIEF_SOUL', sha256: 's1' }))
      await Promise.resolve()
    })
    expect((pView.getByTestId('dsha-file-editor') as HTMLTextAreaElement).value).toBe('FINANCE_SOUL')
    pView.unmount()

    const dView = render(React.createElement(DeskRelocateCard, {
      lang: 'zh',
      t: zhT,
      store,
      deskInput: '/desk-1',
      setDeskInput: () => {},
      isRelocating: false,
      relocateDone: false,
      picking: false,
      browseOpen: true,
      subTabBtns: [],
      onPickDesk: () => {},
      onRequestRelocate: () => {},
      setNotice,
      setErr: (e) => { notices.push(String(e)) },
      dirBrowser: null,
    }))
    fireEvent.click(dView.getByText('校验'))
    dView.rerender(React.createElement(DeskRelocateCard, {
      lang: 'zh',
      t: zhT,
      store,
      deskInput: '/desk-2',
      setDeskInput: () => {},
      isRelocating: false,
      relocateDone: false,
      picking: false,
      browseOpen: true,
      subTabBtns: [],
      onPickDesk: () => {},
      onRequestRelocate: () => {},
      setNotice,
      setErr: (e) => { notices.push(String(e)) },
      dirBrowser: null,
    }))
    fireEvent.click(dView.getByText('校验'))
    await act(async () => {
      deskReqs[1]?.d.resolve(jsonResp({ ok: true, canonicalPath: '/desk-2', warnings: [] }))
      await Promise.resolve()
    })
    await act(async () => {
      deskReqs[0]?.d.resolve(jsonResp({ ok: false, errorCode: 'empty_or_relative', error: 'bad-1', warnings: [] }))
      await Promise.resolve()
    })
    expect(notices.at(-1)).toContain('路径校验通过')
    dView.unmount()

    const sView = render(React.createElement(SeatsGallery, {
      lang: 'zh',
      t: zhT,
      ctx: { root: {}, effect: () => () => {}, uiWorkspace: { openSession: () => {} } },
      state: store.getSnapshot(),
      store,
      primarySeatId: 'chief',
      sessionsById: {},
      statusMap: new Map(),
      archivedSet: new Set<string>(),
      onOpenDraft: () => {},
      setConfirmDlg: () => {},
      runAction: () => {},
      clearErr: () => {},
      setErr: (e) => { notices.push(String(e)) },
    }))
    const openChief = sView.getByTestId('dsha-seat-open-chief')
    const openFin = sView.getByTestId('dsha-seat-open-finance')
    fireEvent.click(openChief)
    fireEvent.click(openChief)
    fireEvent.click(openFin)
    expect(openReqs.map(r => r.seatId)).toEqual(['chief', 'finance'])
    await act(async () => {
      openReqs[0]?.d.resolve(jsonResp({ ok: true, seatId: 'chief', sessionId: 'sess-chief', manifest: store.getSnapshot().manifest }))
      await Promise.resolve()
    })
    await act(async () => {
      openReqs[1]?.d.resolve(jsonResp({ ok: true, seatId: 'finance', sessionId: 'sess-fin', manifest: store.getSnapshot().manifest }))
      await Promise.resolve()
    })
    expect(store.getSnapshot().error).toBeUndefined()
  })

  it('ActionBoard deduplicates archive clicks per matter, runs distinct matters concurrently, and cancels stale reopen nav', async () => {
    const matterReqs: { action: string; matterId: string; d: Deferred<Response> }[] = []
    const unarchiveReqs: Deferred<undefined>[] = []
    const opened: string[] = []
    const archiveSession = vi.fn(async () => {})
    const unarchiveSession = vi.fn(async () => {
      const d = deferred<undefined>()
      unarchiveReqs.push(d)
      return d.promise
    })
    function useWorkspaces<R>(sel: (snap: { readonly archivedSessionIds?: readonly string[] }) => R): R {
      return sel({ archivedSessionIds: ['sess-arch'] })
    }
    const store = new CabinetClientStore(async (input, init) => {
      if (input === 'api/cabinet.matter') {
        const body = parseBody(init) as { action: string; matterId: string }
        const d = deferred<Response>()
        matterReqs.push({ action: body.action, matterId: body.matterId, d })
        return d.promise
      }
      return jsonResp(makeBaseState())
    })
    await store.refresh()

    let ToastOverlay: React.ComponentType | null = null
    const ctx: ClientContext = {
      root: {},
      effect: (fn) => { const cleanupFn = fn(); return typeof cleanupFn === 'function' ? cleanupFn : () => {} },
      slots: {
        inject: (_slot, factory) => { factory(); return () => {} },
        register: (_meta, comp) => { ToastOverlay = comp as React.ComponentType; return () => {} },
      },
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }), subscribe: () => () => {} }, selectPanel: () => {} },
      uiWorkspace: {
        openSession: (sid) => { opened.push(sid) },
        archiveSession,
        unarchiveSession,
      },
    }
    registerToastOverlay(ctx)
    const Board = createActionBoard(ctx, store) as React.ComponentType<{
      readonly wide?: boolean
      readonly useWorkspaces?: typeof useWorkspaces
    }>
    const overlayView = render(ToastOverlay !== null ? React.createElement(ToastOverlay) : null)
    const view = render(React.createElement(Board, { wide: true, useWorkspaces }))

    const arch1 = view.getByTestId('dsha-board-archive-matter-m-done-1')
    const arch2 = view.getByTestId('dsha-board-archive-matter-m-done-2')
    fireEvent.click(arch1)
    fireEvent.click(arch1)
    fireEvent.click(arch2)
    expect(matterReqs.map(r => `${r.action}:${r.matterId}`)).toEqual(['close-and-archive:m-done-1', 'close-and-archive:m-done-2'])
    await act(async () => {
      matterReqs[0]?.d.resolve(jsonResp({ ok: true, matter: { ...makeBaseState().matters[0], status: 'archived' } }))
      matterReqs[1]?.d.resolve(jsonResp({ ok: true, matter: { ...makeBaseState().matters[1], status: 'archived' } }))
      await Promise.resolve()
    })
    clearCabinetToast()

    fireEvent.click(view.getByTestId('dsha-board-arch-toggle'))

    // Cancelling mid-unarchiveSession skips store.reopenMatter, navigation, and toast.
    fireEvent.click(view.getByTestId('dsha-board-item-m-arch-1'))
    fireEvent.click(view.getByTestId('dsha-home-anchor'))
    expect(unarchiveReqs).toHaveLength(1)
    expect(opened).toEqual(['sess-chief'])
    await act(async () => {
      unarchiveReqs[0]?.resolve(undefined)
      await Promise.resolve()
    })
    expect(matterReqs).toHaveLength(2)
    expect(opened).toEqual(['sess-chief'])
    expect(document.body.textContent).not.toContain('已恢复办理')
    await act(async () => { await Promise.resolve() })

    // Superseded reopen resolve must not navigate or emit a toast.
    fireEvent.click(view.getByTestId('dsha-board-item-m-arch-1'))
    await act(async () => {
      unarchiveReqs[1]?.resolve(undefined)
      await Promise.resolve()
    })
    expect(matterReqs).toHaveLength(3)
    fireEvent.click(view.getByTestId('dsha-home-anchor'))
    await act(async () => {
      matterReqs[2]?.d.resolve(jsonResp({ ok: true, matter: { ...makeBaseState().matters[2], status: 'archived' } }))
      await Promise.resolve()
    })
    expect(opened).toEqual(['sess-chief', 'sess-chief'])
    expect(document.body.textContent).not.toContain('已恢复办理')
    expect(document.body.textContent).not.toContain('Reopened')
    expect(store.getSnapshot().error).toBeUndefined()

    // Superseded reopen rejection must not emit a toast either.
    await act(async () => { await Promise.resolve() })
    fireEvent.click(view.getByTestId('dsha-board-item-m-arch-1'))
    await act(async () => {
      unarchiveReqs[2]?.resolve(undefined)
      await Promise.resolve()
    })
    expect(matterReqs).toHaveLength(4)
    fireEvent.click(view.getByTestId('dsha-home-anchor'))
    await act(async () => {
      matterReqs[3]?.d.reject(new Error('stale reopen failed'))
      await Promise.resolve()
    })
    expect(document.body.textContent).not.toContain('stale reopen failed')
    expect(document.body.textContent).not.toContain('已恢复办理')

    // Active (non-superseded) reopen emits the restored toast, proving the overlay assertion is live.
    await act(async () => { await Promise.resolve() })
    const openedBeforeActive = opened.length
    fireEvent.click(view.getByTestId('dsha-board-item-m-arch-1'))
    await act(async () => {
      unarchiveReqs[3]?.resolve(undefined)
      await Promise.resolve()
    })
    expect(matterReqs).toHaveLength(5)
    expect(ToastOverlay).not.toBeNull()
    await act(async () => {
      matterReqs[4]?.d.resolve(jsonResp({ ok: true, matter: { ...makeBaseState().matters[2], status: 'turned' } }))
      await Promise.resolve()
    })
    await waitFor(() => { expect(opened.length).toBe(openedBeforeActive + 1) })
    await waitFor(() => { expect(document.body.textContent).toContain('已恢复办理') })
    clearCabinetToast()

    // Unmounted reopen resolve must not emit a toast or navigate.
    await act(async () => { await Promise.resolve() })
    const openedBeforeUnmount = opened.length
    fireEvent.click(view.getByTestId('dsha-board-item-m-arch-1'))
    await act(async () => {
      unarchiveReqs[4]?.resolve(undefined)
      await Promise.resolve()
    })
    expect(matterReqs).toHaveLength(6)
    view.unmount()
    await act(async () => {
      matterReqs[5]?.d.resolve(jsonResp({ ok: true, matter: { ...makeBaseState().matters[2], status: 'turned' } }))
      await Promise.resolve()
    })
    expect(opened).toHaveLength(openedBeforeUnmount)
    expect(document.body.textContent).not.toContain('已恢复办理')
    expect(document.body.textContent).not.toContain('Reopened')

    // Unmounted reopen rejection (second mount) must not emit a warning toast.
    const view2 = render(React.createElement(Board, { wide: true, useWorkspaces }))
    fireEvent.click(view2.getByTestId('dsha-board-arch-toggle'))
    fireEvent.click(view2.getByTestId('dsha-board-item-m-arch-1'))
    await act(async () => {
      unarchiveReqs[5]?.resolve(undefined)
      await Promise.resolve()
    })
    expect(matterReqs).toHaveLength(7)
    view2.unmount()
    await act(async () => {
      matterReqs[6]?.d.reject(new Error('unmounted reopen failed'))
      await Promise.resolve()
    })
    expect(document.body.textContent).not.toContain('unmounted reopen failed')
    overlayView.unmount()
    clearCabinetToast()
  })
})
