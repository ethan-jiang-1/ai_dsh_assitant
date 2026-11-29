/** V3.5 Green Box 1 (`sidebar.panellist` order 3): human-friendly global `记忆与日程` hub panel. */
import type { CabinetClientStore } from './api'
import { findPrimarySeat, useCabinetState } from './api'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'

export const CABINET_MEMORY_PANEL_ID = 'cabinet-memory-hub'

function MemoryHubIcon({ size = 16 }: { readonly size?: number }): ReturnType<typeof ce> {
  return ce('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
    ce('rect', { x: 3.5, y: 3, width: 13, height: 14, rx: 2.5, stroke: 'currentColor', strokeWidth: 1.55 }),
    ce('path', { d: 'M6.8 7.4h6.4M6.8 10.6h6.4M6.8 13.8h4', stroke: 'currentColor', strokeWidth: 1.55, strokeLinecap: 'round' }))
}

function renderReadableBullets(text: string, emptyHint: string): ReturnType<typeof ce> {
  const lines = text.split(/\r?\n/u).map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#') && !l.startsWith('>'))
  if (lines.length === 0) return ce('div', { className: 'dsha-view-muted' }, emptyHint)
  return ce('ul', { className: 'dsha-view-list' }, ...lines.slice(0, 16).map((l, i) => {
    const clean = l.replace(/^[-*]\s+/u, '')
    const segs = clean.split(/(\*\*[^*]+\*\*)/gu).map((s, j) => s.startsWith('**') && s.endsWith('**') ? ce('strong', { key: String(j) }, s.slice(2, -2)) : s)
    return ce('li', { key: String(i) }, ...segs)
  }))
}

export function createMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): () => ReturnType<typeof ce> {
  return function CabinetMemoryHubPanel() {
    const lang = useProductLang()
    const { useEffect, useState } = reactSurface()
    const state = useCabinetState(store)
    const [files, setFiles] = useState<Readonly<Record<string, string>>>({})
    const [editingKey, setEditingKey] = useState<string | undefined>()
    const [draftText, setDraftText] = useState('')
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState<string | undefined>()

    const keys = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md'] as const
    const loadAll = (): Promise<void> => Promise.all(keys.map(k => store.readFile(k).then(r => [k, r.content] as const, () => [k, ''] as const)))
      .then(entries => setFiles(Object.fromEntries(entries)))

    useEffect(() => {
      let off = false
      void store.refresh(true)
      void Promise.all(keys.map(k => store.readFile(k).then(r => [k, r.content] as const, () => [k, ''] as const)))
        .then(entries => { if (!off) setFiles(Object.fromEntries(entries)) })
      return () => { off = true }
    }, [state.manifest.revision, state.conflicts.length])

    const run = (work: Promise<unknown>, okMsg: string): void => {
      if (busy) return
      setBusy(true); setNotice(undefined)
      void work.then(async () => { await loadAll(); setNotice(okMsg) }, (e: unknown) => setNotice(fmtErr(e, lang))).finally(() => setBusy(false))
    }

    const startEdit = (key: string): void => { setEditingKey(key); setDraftText(files[key] ?? ''); setNotice(undefined) }
    const saveEdit = (): void => {
      if (editingKey === undefined) return
      const key = editingKey
      run(store.saveFile(key, draftText).then(() => setEditingKey(undefined)), tr('已保存更新。', 'Saved.', lang))
    }

    const primary = findPrimarySeat(state)
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending')
    const pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending')
    const arrivals = state.inboxArrivals ?? []
    const schedules = Object.entries(state.schedulesBySeat).flatMap(([seatId, list]) => {
      const seatName = state.manifest.seats.find(s => s.id === seatId)?.displayName ?? seatId
      return list.map(s => ({ ...s, seatName }))
    })

    const renderEditableCard = (testId: string, title: string, key: string, emptyHint: string) =>
      ce('div', { className: 'dsha-cab-card', 'data-testid': testId },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, title),
          editingKey === key
            ? ce('div', { className: 'dsha-cab-row' },
                ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, 'data-testid': `${testId}-save`, onClick: saveEdit }, tr('保存', 'Save', lang)),
                ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => setEditingKey(undefined) }, tr('取消', 'Cancel', lang)))
            : ce('button', { type: 'button', className: 'dsha-reader-btn', 'data-testid': `${testId}-edit`, onClick: () => startEdit(key) }, tr('编辑', 'Edit', lang))),
        editingKey === key
          ? ce('textarea', { className: 'dsha-cab-ta', style: { minHeight: '140px' }, 'data-testid': `${testId}-ta`, value: draftText, onChange: (e: { target: { value: string } }) => setDraftText(e.target.value) })
          : renderReadableBullets(files[key] ?? '', emptyHint))

    return ce('div', { className: 'dsha-cab', 'data-testid': 'dsha-memory-hub-panel' },
      ce('div', { className: 'dsha-cab-top' },
        ce('div', { className: 'dsha-cab-row' },
          ce('strong', { style: { fontSize: '16px' } }, tr('记忆与日程', 'Memory & Schedule', lang)),
          pendingConflicts.length > 0 ? ce('span', { className: 'dsha-cab-tag warn' }, tr(`${String(pendingConflicts.length)} 条冲突待裁决`, `${String(pendingConflicts.length)} conflicts`, lang)) : null),
        ce('div', { className: 'dsha-cab-row' },
          primary?.currentSessionId
            ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': 'dsha-memhub-back-primary', onClick: () => ctx.uiWorkspace?.openSession(primary.currentSessionId!) }, tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang))
            : null,
          ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => void Promise.all([store.refresh(true), loadAll()]) }, tr('刷新', 'Refresh', lang)))),
      ce('div', { className: 'dsha-cab-body' },
        notice ? ce('div', { className: 'dsha-cab-notice ok', 'data-testid': 'dsha-memhub-notice' }, notice) : null,

        pendingConflicts.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-memhub-conflicts' },
          ce('strong', undefined, tr(`⚖️ 待你裁决的记忆冲突（${String(pendingConflicts.length)}）`, `⚖️ Conflicts (${String(pendingConflicts.length)})`, lang)),
          ce('div', { className: 'dsha-view-stack' }, ...pendingConflicts.map(c =>
            ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `dsha-memhub-conflict-${c.id}` },
              ce('div', { className: 'dsha-cab-diff' },
                ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, tr('现行原规矩', 'Current', lang)), ce('div', undefined, c.existingClaim)),
                ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, tr('新提出规矩', 'Proposed', lang)), ce('div', undefined, c.proposedClaim))),
              ce('div', { className: 'dsha-cab-row' },
                ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, onClick: () => run(store.resolveConflict(c.id, 'accept_proposed'), tr('已采纳新规矩。', 'Accepted.', lang)) }, tr('采纳新规矩', 'Accept', lang)),
                ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => run(store.resolveConflict(c.id, 'keep_existing'), tr('已保留原规矩。', 'Kept.', lang)) }, tr('保留原样', 'Keep', lang))))))) : null,

        pendingProposals.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-memhub-proposals' },
          ce('strong', undefined, tr(`💡 待确认的新记忆（${String(pendingProposals.length)}）`, `💡 Pending (${String(pendingProposals.length)})`, lang)),
          ce('div', { className: 'dsha-view-stack' }, ...pendingProposals.map(p =>
            ce('div', { key: p.id, className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
              ce('span', undefined, p.bullet),
              ce('div', { className: 'dsha-cab-row' },
                ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, onClick: () => run(store.resolveMemoryProposal(p.id, 'confirm'), tr('已记住。', 'Saved.', lang)) }, tr('确认记住', 'Confirm', lang)),
                ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => run(store.resolveMemoryProposal(p.id, 'dismiss'), tr('已忽略。', 'Ignored.', lang)) }, tr('忽略', 'Ignore', lang))))))) : null,

        renderEditableCard('dsha-memhub-user', tr('我的画像与偏好', 'About Me & Preferences', lang), 'USER.md', tr('尚未记录个人偏好；聊天时直接说「记住：…」会自动保存。', 'No personal preferences yet.', lang)),
        renderEditableCard('dsha-memhub-shared', tr('跨幕僚共享背景', 'Shared Background', lang), 'shared/MEMORY.md', tr('暂无跨幕僚共享记忆。', 'No shared notes yet.', lang)),

        ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-memhub-schedules' },
          ce('strong', undefined, tr('承诺待办与定时提醒', 'Commitments & Reminders', lang)),
          schedules.length > 0 ? ce('div', { className: 'dsha-cab-row' }, ...schedules.map(s => ce('span', { key: s.id, className: 'dsha-cab-tag' }, `🕒 ${s.title}${s.scheduledAt ? ` · ${s.scheduledAt}` : ''}`))) : null,
          renderReadableBullets(files['shared/commitments.md'] ?? '', tr('暂无待跟踪的承诺事项。', 'No open commitments yet.', lang))),

        ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-memhub-deliverables' },
          ce('strong', undefined, tr(`收件箱与历史交付文档（${String(arrivals.length + state.deliverables.length)}）`, `Inbox & Deliverables (${String(arrivals.length + state.deliverables.length)})`, lang)),
          arrivals.length > 0 ? ce('div', { className: 'dsha-view-stack' }, ...arrivals.map(a =>
            ce('div', { key: a.id, className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
              ce('span', undefined, `📥 ${a.fileName}`),
              ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, onClick: () => run(store.inboxOp(a.id, 'dispatch'), tr('已派发给主理人拆解。', 'Dispatched.', lang)) }, tr('交给主理人拆解', 'Analyze', lang))))) : null,
          state.deliverables.length === 0
            ? ce('div', { className: 'dsha-view-muted' }, tr('工作台暂无正式交付文档。', 'No formal deliverables yet.', lang))
            : ce('div', { className: 'dsha-cab-grid' }, ...state.deliverables.map(item =>
              ce('div', { key: item.dir, className: 'dsha-view-item' },
                ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                  ce('strong', undefined, item.title),
                  item.verified ? ce('span', { className: 'dsha-cab-tag ok' }, tr('已机械复核', 'Verified', lang)) : null),
                primary?.currentSessionId
                  ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', onClick: () => openDeliverableInReader(ctx, primary.currentSessionId!, { dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}) }) }, tr('在右栏溯源阅读', 'Open in reader', lang))
                  : null))))))
  }
}

export function registerMemoryHubPanel(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return
  const NavIcon = (props: { readonly size?: number }) => {
    const snap = useCabinetState(store)
    const count = snap.conflicts.filter(c => c.status === 'pending').length + (snap.memoryProposals ?? []).filter(p => p.status === 'pending').length
    return ce('span', { style: { position: 'relative', display: 'inline-flex' } },
      ce(MemoryHubIcon, props),
      count > 0 ? ce('span', { className: 'dsha-nav-badge', 'data-testid': 'dsha-nav-memory-badge' }, String(count)) : null)
  }
  ctx.effect(() => {
    const d1 = slots.inject('sidebar.panellist', () => slots.register({
      name: 'sidebar.panellist',
      id: CABINET_MEMORY_PANEL_ID,
      order: 3,
      label: () => tr('记忆与日程', 'Memory & Schedule'),
    }, NavIcon as never))
    const d2 = slots.inject('main', () => slots.register({ name: 'main', key: CABINET_MEMORY_PANEL_ID }, createMemoryHubPanel(ctx, store) as never))
    return () => { if (typeof d1 === 'function') (d1 as () => void)(); if (typeof d2 === 'function') (d2 as () => void)() }
  }, 'cabinet-client: memory hub panel')
}
