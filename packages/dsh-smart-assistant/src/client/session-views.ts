/** V3.5 Green Box 2 (`conversation.view`): per-session companion tabs `进展与成果` and `TA 记得的` (replacing engineer-only `轨迹`). */
import type { SeatSpec } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findPrimarySeat, findSeatBySession, isPrimaryTopicSession, useCabinetState } from './api'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'
import { clearanceLabel, tierLabel } from './sidebar-slots'

export const CABINET_PROGRESS_VIEW_ID = 'cabinet-progress'
export const CABINET_MEMORY_VIEW_ID = 'cabinet-memory'

function plainBoundarySummary(seat: SeatSpec, lang: 'zh' | 'en'): string {
  if (seat.preset === 'cabinet-sealed') {
    return tr(
      '物理断网隔离：不能访问公网、无通用命令行，只访问干净工作台与显式授权目录，确保私密财务与经营数据绝不外泄。',
      'Physically offline sealed tier: no web access or shell; reads only the clean desk and explicitly authorized folders.',
      lang,
    )
  }
  if (seat.preset === 'cabinet-external') {
    return tr(
      '公网情报隔离：可搜索公开网络资料，物理禁止读取机密目录与执行命令行，所有外部信息均按不可信数据隔离处理。',
      'External web-research tier: searches public web; physically blocked from confidential folders and shell execution.',
      lang,
    )
  }
  return tr(
    '综合协调档：可维护长期记忆与日程，并按需单跳请托后台隔离专席并行处理重活。',
    'General coordination tier: manages long-term memory and schedules, and delegates heavy work single-hop to isolated specialists.',
    lang,
  )
}

function renderInlineBold(text: string): readonly (string | ReturnType<typeof ce>)[] {
  const parts: (string | ReturnType<typeof ce>)[] = []
  const re = /\*\*([^*]+)\*\*/gu
  let last = 0
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0
    if (idx > last) parts.push(text.slice(last, idx))
    parts.push(ce('strong', { key: String(idx) }, m[1]))
    last = idx + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

function renderLinesPreview(text: string, emptyHint: string): ReturnType<typeof ce> {
  const lines = text.split(/\r?\n/u).map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#') && !l.startsWith('>'))
  if (lines.length === 0) return ce('div', { className: 'dsha-view-muted' }, emptyHint)
  return ce('ul', { className: 'dsha-view-list' }, ...lines.slice(0, 12).map((line, i) => ce('li', { key: String(i) }, ...renderInlineBold(line.replace(/^[-*]\s+/u, '')))))
}

export function createProgressView(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> {
  return function CabinetProgressView({ sessionId }) {
    const lang = useProductLang()
    const { useEffect, useState } = reactSurface()
    const state = useCabinetState(store)
    const [commitments, setCommitments] = useState('')
    const [busy, setBusy] = useState(false)
    const [err, setErr] = useState<string | undefined>()

    useEffect(() => {
      let off = false
      void store.refresh(true)
      void store.readFile('shared/commitments.md').then(r => { if (!off) setCommitments(r.content) }, () => {})
      return () => { off = true }
    }, [sessionId])

    const primary = findPrimarySeat(state)
    const activeSid = sessionId ?? primary?.currentSessionId
    const dispatches = state.activeDispatches ?? []
    const arrivals = state.inboxArrivals ?? []
    const schedules = Object.entries(state.schedulesBySeat).flatMap(([seatId, list]) => {
      const name = state.manifest.seats.find(s => s.id === seatId)?.displayName ?? seatId
      return list.map(item => ({ ...item, seatName: name }))
    })

    const run = (work: Promise<unknown>): void => {
      if (busy) return
      setBusy(true); setErr(undefined)
      void work.catch((e: unknown) => setErr(fmtErr(e, lang))).finally(() => setBusy(false))
    }

    return ce('div', { className: 'dsha-view-wrap', 'data-testid': 'dsha-view-progress' },
      err ? ce('div', { className: 'dsha-cab-notice err' }, err) : null,

      ce('div', { className: 'dsha-cab-card' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, tr(`后台幕僚进展（${String(dispatches.length)}）`, `Specialist Tasks (${String(dispatches.length)})`, lang)),
          ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => void store.refresh(true) }, tr('刷新', 'Refresh', lang))),
        dispatches.length === 0
          ? ce('div', { className: 'dsha-view-muted' }, tr('当前没有在后台跑的幕僚任务；有重活交给主理人时，这里会实时显示进度。', 'No active background specialist tasks right now.', lang))
          : ce('div', { className: 'dsha-view-stack' }, ...dispatches.map(d =>
            ce('div', { key: d.dispatchId, className: 'dsha-view-item', 'data-testid': `dsha-view-dispatch-${d.dispatchId}` },
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('strong', undefined, `${d.toDisplayName} · ${d.title}`),
                ce('span', { className: `dsha-cab-tag ${d.status === 'waiting_approval' || d.status === 'interrupted' ? 'warn' : 'ok'}` },
                  d.status === 'waiting_approval' ? tr('待你确认', 'Needs approval', lang)
                    : d.status === 'interrupted' ? tr('已中断', 'Interrupted', lang)
                      : tr('进行中', 'Running', lang))),
              ce('div', { className: 'dsha-cab-row' },
                d.toSessionId ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', onClick: () => ctx.uiWorkspace?.openSession(d.toSessionId!) }, d.status === 'waiting_approval' ? tr('前往确认', 'Review', lang) : tr('查看专席', 'Open seat', lang)) : null,
                d.status === 'interrupted' ? ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => run(store.dismissDispatch(d.dispatchId)) }, tr('已知悉', 'Dismiss', lang)) : null))))),

      arrivals.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-inbox' },
        ce('strong', undefined, tr(`桌台收件箱待拆解（${String(arrivals.length)}）`, `Desk Inbox (${String(arrivals.length)})`, lang)),
        ce('div', { className: 'dsha-view-stack' }, ...arrivals.map(a =>
          ce('div', { key: a.id, className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
            ce('span', undefined, `📥 ${a.fileName}`),
            ce('div', { className: 'dsha-cab-row' },
              ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, onClick: () => run(store.inboxOp(a.id, 'dispatch')) }, tr('交给主理人拆解', 'Analyze', lang)),
              ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => run(store.inboxOp(a.id, 'dismiss')) }, tr('忽略', 'Dismiss', lang))))))) : null,

      ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-deliverables' },
        ce('strong', undefined, tr(`成果与正式文档（${String(state.deliverables.length)}）`, `Deliverables (${String(state.deliverables.length)})`, lang)),
        state.deliverables.length === 0
          ? ce('div', { className: 'dsha-view-muted' }, tr('工作台暂无正式交付文档；需要成文方案或财务核验包时，产出会汇总在这里。', 'No formal deliverables yet.', lang))
          : ce('div', { className: 'dsha-cab-grid' }, ...state.deliverables.map(item =>
            ce('div', { key: item.dir, className: 'dsha-view-item', 'data-testid': `dsha-view-deliv-${item.dir}` },
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('strong', undefined, item.title),
                item.verified ? ce('span', { className: 'dsha-cab-tag ok' }, tr('已机械复核', 'Verified', lang)) : null),
              ce('div', { className: 'dsha-view-muted' }, `${item.authorLabel ?? ''}${item.authorLabel ? ' · ' : ''}${String(item.files.length)} ${tr('个文件', 'files', lang)} · ${item.updatedAt.slice(0, 10)}`),
              activeSid ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', onClick: () => openDeliverableInReader(ctx, activeSid, { dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}) }) }, tr('在右栏溯源阅读', 'Open in reader', lang)) : null)))),

      ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-commitments' },
        ce('strong', undefined, tr('承诺待办与日程提醒', 'Commitments & Schedules', lang)),
        schedules.length > 0 ? ce('div', { className: 'dsha-cab-row' }, ...schedules.slice(0, 6).map(s => ce('span', { key: s.id, className: 'dsha-cab-tag' }, `🕒 ${s.title}${s.scheduledAt ? ` (${s.scheduledAt})` : ''}`))) : null,
        renderLinesPreview(commitments, tr('暂无待跟踪的承诺事项。', 'No open commitments yet.', lang))))
  }
}

export function createMemoryView(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> {
  return function CabinetMemoryView({ sessionId }) {
    const lang = useProductLang()
    const { useEffect, useState } = reactSurface()
    const state = useCabinetState(store)
    const [files, setFiles] = useState<Readonly<Record<string, string>>>({})
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState<string | undefined>()

    const primary = findPrimarySeat(state)
    const seat = sessionId ? findSeatBySession(state, sessionId) : undefined
    const isTopic = isPrimaryTopicSession(state, sessionId)
    const isPrimary = isTopic || (seat !== undefined && primary !== undefined && seat.id === primary.id)
    const effectiveSeat = isPrimary ? primary : seat

    const keysToLoad = isPrimary && primary !== undefined
      ? ['USER.md', 'shared/MEMORY.md', `advisors/${primary.id}/MEMORY.md`]
      : (effectiveSeat !== undefined ? [`advisors/${effectiveSeat.id}/MEMORY.md`] : [])
    const keysSig = keysToLoad.join('|')

    useEffect(() => {
      if (keysToLoad.length === 0) return undefined
      let off = false
      void Promise.all(keysToLoad.map(k => store.readFile(k).then(r => [k, r.content] as const, () => [k, ''] as const)))
        .then(entries => { if (!off) setFiles(Object.fromEntries(entries)) })
      return () => { off = true }
    }, [keysSig, state.manifest.revision, state.conflicts.length])

    const run = (work: Promise<unknown>, okMsg: string): void => {
      if (busy) return
      setBusy(true); setNotice(undefined)
      void work.then(() => {
        setNotice(okMsg)
        return Promise.all(keysToLoad.map(k => store.readFile(k).then(r => [k, r.content] as const, () => [k, ''] as const)))
          .then(entries => setFiles(Object.fromEntries(entries)))
      }, (e: unknown) => setNotice(fmtErr(e, lang))).finally(() => setBusy(false))
    }

    if (effectiveSeat === undefined) {
      return ce('div', { className: 'dsha-view-wrap', 'data-testid': 'dsha-view-memory-ephemeral' },
        ce('div', { className: 'dsha-cab-card' },
          ce('strong', undefined, tr('临时自由对话', 'Ephemeral Ad-Hoc Chat', lang)),
          ce('div', { className: 'dsha-view-muted' }, tr('当前会话不读取也不写入你的长期记忆与偏好；如需连贯上下文和后台幕僚协同，请回到你的私人主理人。', 'This temporary chat does not read or write your long-term memory. Return to your Personal Assistant for continuity.', lang)),
          primary?.currentSessionId
            ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', onClick: () => ctx.uiWorkspace?.openSession(primary.currentSessionId!) }, tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang))
            : null))
    }

    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending')
    const pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending')

    return ce('div', { className: 'dsha-view-wrap', 'data-testid': 'dsha-view-memory' },
      notice ? ce('div', { className: 'dsha-cab-notice ok', 'data-testid': 'dsha-view-memory-notice' }, notice) : null,

      isPrimary && pendingConflicts.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-conflicts' },
        ce('strong', undefined, tr(`⚖️ 待你裁决的记忆冲突（${String(pendingConflicts.length)}）`, `⚖️ Memory Conflicts (${String(pendingConflicts.length)})`, lang)),
        ce('div', { className: 'dsha-view-stack' }, ...pendingConflicts.map(c =>
          ce('div', { key: c.id, className: 'dsha-view-item', 'data-testid': `dsha-view-conflict-${c.id}` },
            ce('div', { className: 'dsha-cab-diff' },
              ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, tr('现行原规矩', 'Current', lang)), ce('div', undefined, c.existingClaim)),
              ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, tr('刚提出的新规矩', 'Proposed', lang)), ce('div', undefined, c.proposedClaim))),
            ce('div', { className: 'dsha-cab-row' },
              ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, 'data-testid': `dsha-view-conflict-accept-${c.id}`, onClick: () => run(store.resolveConflict(c.id, 'accept_proposed'), tr('已采纳新规矩并落盘生效。', 'Accepted and saved.', lang)) }, tr('采纳新规矩', 'Accept new', lang)),
              ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, 'data-testid': `dsha-view-conflict-keep-${c.id}`, onClick: () => run(store.resolveConflict(c.id, 'keep_existing'), tr('已保留原规矩。', 'Kept existing.', lang)) }, tr('保留原样', 'Keep current', lang))))))) : null,

      isPrimary && pendingProposals.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-proposals' },
        ce('strong', undefined, tr(`💡 待确认的新记忆（${String(pendingProposals.length)}）`, `💡 Pending Memories (${String(pendingProposals.length)})`, lang)),
        ce('div', { className: 'dsha-view-stack' }, ...pendingProposals.map(p =>
          ce('div', { key: p.id, className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
            ce('span', undefined, p.bullet),
            ce('div', { className: 'dsha-cab-row' },
              ce('button', { type: 'button', className: 'dsha-reader-btn pri', disabled: busy, onClick: () => run(store.resolveMemoryProposal(p.id, 'confirm'), tr('已记住。', 'Saved.', lang)) }, tr('确认记住', 'Confirm', lang)),
              ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, onClick: () => run(store.resolveMemoryProposal(p.id, 'dismiss'), tr('已忽略。', 'Dismissed.', lang)) }, tr('忽略', 'Ignore', lang))))))) : null,

      !isPrimary ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-safety-boundary' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, `${effectiveSeat.displayName} · ${tr('安全与权限边界', 'Safety Boundary', lang)}`),
          ce('span', { className: 'dsha-cab-tag ok' }, `${tierLabel(effectiveSeat.preset, lang)} · ${clearanceLabel(effectiveSeat.clearance, lang)}`)),
        ce('div', { style: { fontSize: '12.5px' } }, plainBoundarySummary(effectiveSeat, lang)),
        ce('div', { className: 'dsha-view-muted' }, effectiveSeat.authorizedDirs.length > 0
          ? tr(`显式授权目录：${effectiveSeat.authorizedDirs.map(d => `${d.path} (${d.mode})`).join('；')}`, `Authorized dirs: ${effectiveSeat.authorizedDirs.map(d => d.path).join(', ')}`, lang)
          : tr('显式授权目录：仅干净工作台（无额外外部目录权限）。', 'Authorized dirs: clean desk only.', lang))) : null,

      isPrimary ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-user-profile' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, tr('我的画像与偏好', 'About Me & Preferences', lang)),
          ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID) }, tr('编辑档案', 'Edit', lang))),
        renderLinesPreview(files['USER.md'] ?? '', tr('还没有记录你的偏好；对话里直接说「记住：…」即可自动保存。', 'No preferences saved yet.', lang))) : null,

      isPrimary ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-shared-memory' },
        ce('strong', undefined, tr('跨幕僚共享背景', 'Shared Background', lang)),
        renderLinesPreview(files['shared/MEMORY.md'] ?? '', tr('暂无跨幕僚共享记录。', 'No shared notes yet.', lang))) : null,

      ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-seat-memory' },
        ce('strong', undefined, tr(`${effectiveSeat.displayName} 记住的要点`, `${effectiveSeat.displayName} Memory`, lang)),
        renderLinesPreview(files[`advisors/${effectiveSeat.id}/MEMORY.md`] ?? '', tr('这位顾问目前还没有沉淀专项记忆。', 'No advisor-specific notes yet.', lang))))
  }
}

export function registerSessionViews(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots === undefined) return
  ctx.effect(() => {
    const disposers = [
      slots.inject('conversation.view', () => slots.register({
        name: 'conversation.view',
        id: CABINET_PROGRESS_VIEW_ID,
        order: 10,
        label: () => tr('进展与成果', 'Progress & Files'),
      }, createProgressView(ctx, store) as never)),
      slots.inject('conversation.view', () => slots.register({
        name: 'conversation.view',
        id: CABINET_MEMORY_VIEW_ID,
        order: 20,
        label: () => tr('TA 记得的', 'Memory & Rules'),
      }, createMemoryView(ctx, store) as never)),
    ]
    return () => { for (const d of disposers) if (typeof d === 'function') (d as () => void)() }
  }, 'cabinet-client: conversation companion views')
}
