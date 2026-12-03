/** V3.5 Green Box 2 (`conversation.view`): per-session companion tabs `进展与成果` and `TA 记得的` (replacing engineer-only `轨迹`). */
import type { SeatSpec } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { findMatterBySession, findPrimarySeat, findSeatBySession, isPrimarySurfaceSession, useCabinetState } from './api'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'
import { flattenSchedules, loadFilesMap, matterView, renderCommitmentList, renderConflictDiffCard, renderDeliverableCard, renderPendingItemsBlock, renderProposalsCard, renderReadableBullets, tierBadge } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import { openDeliverableInReader } from './reader-tab'
import { openSpecialistTarget } from './matter-cards'
import { clearanceLabel, tierLabel } from './sidebar-slots'

export const CABINET_PROGRESS_VIEW_ID = 'cabinet-progress'
export const CABINET_MEMORY_VIEW_ID = 'cabinet-memory'

function plainBoundarySummary(seat: SeatSpec, lang: 'zh' | 'en'): string {
  if (seat.preset === 'cabinet-sealed') return tr('物理断网隔离：不能访问公网、无通用命令行，只访问干净工作台与显式授权目录，确保私密财务与经营数据绝不外泄。', 'Physically offline sealed tier: no web access or shell; reads only the clean desk and explicitly authorized folders.', lang)
  if (seat.preset === 'cabinet-external') return tr('公网情报隔离：可搜索公开网络资料，物理禁止读取机密目录与执行命令行，所有外部信息均按不可信数据隔离处理。', 'External web-research tier: searches public web; physically blocked from confidential folders and shell execution.', lang)
  return tr('综合协调档：可维护长期记忆与日程，并按需单跳请托后台隔离专席并行处理重活。', 'General coordination tier: manages long-term memory and schedules, and delegates heavy work single-hop to isolated specialists.', lang)
}

/**
 * BUG-131: the handoff rail stores a raw Markdown slice, and a 240-char cut can land mid-link.
 * Strip fences, links (complete OR truncated), table separator rows and cell pipes before the
 * preview reaches the rail, then end on an ellipsis instead of a half sentence.
 */
export const cleanPreview = (raw: string): string => {
  const flat = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)?/g, '$1')
    .replace(/^\s*\|?[\s:|-]{3,}\|?\s*$/gm, ' ')
    .replace(/[|*`#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > 180 ? `${flat.slice(0, 180).replace(/[\s,，、;；:：.。]+$/u, '')}…` : flat
}

/**
 * BUG-126: the host keeps ONE scroll container for the chat tab and every companion tab, so a
 * newly mounted companion view inherits the chat's scrollTop (measured 100% at the bottom). Reset
 * the nearest scrollable ancestor on mount and on session switch only — never on a plain
 * re-render, or a user's own scroll would be yanked back every time a poll lands.
 */
function useCompanionTopAnchor(sessionId?: string): { readonly ref: (node: HTMLElement | null) => void } {
  const { useEffect, useRef } = reactSurface()
  const nodeRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const node = nodeRef.current
    if (node === null) return undefined
    const toTop = (): void => {
      if (typeof getComputedStyle !== 'function') return
      let el: HTMLElement | null = node
      while (el !== null) {
        const overflow = getComputedStyle(el).overflowY
        if (overflow === 'auto' || overflow === 'scroll') { el.scrollTop = 0; return }
        el = el.parentElement
      }
    }
    toTop()
    // The host commits its own「scroll to bottom」in the first frame after the tab swap; a single
    // follow-up reset covers that frame without fighting later user scrolling.
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(toTop) : undefined
    return () => { if (raf !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf) }
  }, [sessionId])
  return { ref: (node) => { nodeRef.current = node } }
}

export function createProgressView(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> {
  return function CabinetProgressView({ sessionId }) {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store)
    const topAnchor = useCompanionTopAnchor(sessionId)
    const [commitments, setCommitments] = useState(''), [busy, setBusy] = useState(false)
    const [err, setErr] = useState<string | undefined>()
    const [pendingAnswers, setPendingAnswers] = useState<Readonly<Record<string, string>>>({})

    useEffect(() => {
      let off = false; setErr(undefined); void store.refresh(true)
      void store.readFile('shared/commitments.md').then(r => { if (!off) setCommitments(r.content) }, () => {})
      return () => { off = true }
    }, [sessionId])

    const primary = findPrimarySeat(state), activeSid = sessionId ?? primary?.currentSessionId
    const currentMatter = findMatterBySession(state, activeSid)
    const isLobbyMain = primary?.currentSessionId !== undefined && activeSid === primary.currentSessionId
    const allDispatches = state.recentDispatches && state.recentDispatches.length > 0 ? state.recentDispatches : (state.activeDispatches ?? [])
    const dispatches = currentMatter !== undefined ? allDispatches.filter(d => d.matterId === currentMatter.matterId || d.fromSessionId === currentMatter.sessionId) : allDispatches
    const matterDelivSet = currentMatter !== undefined ? new Set([...currentMatter.deliverableDirs, ...dispatches.map(d => d.deliverableDir).filter((x): x is string => Boolean(x))]) : undefined
    const deliverables = matterDelivSet !== undefined ? state.deliverables.filter(item => matterDelivSet.has(item.dir)) : state.deliverables
    const activeMatters = (state.matters ?? []).filter(m => m.status !== 'archived')
    const arrivals = state.inboxArrivals ?? [], schedules = flattenSchedules(state)
    const run = (work: Promise<unknown>): void => { if (busy) return; setBusy(true); setErr(undefined); void work.catch((e: unknown) => setErr(fmtErr(e, lang))).finally(() => setBusy(false)) }
    const openDeliverable = (dir: string, title: string): void => {
      const sid = activeSid ?? currentMatter?.sessionId
      if (sid !== undefined) openDeliverableInReader(ctx, sid, { dir, title })
    }
    const submitPending = (matterId: string, itemId?: string): void => {
      const key = itemId !== undefined ? `${matterId}:${itemId}` : matterId
      const answer = itemId !== undefined ? (pendingAnswers[key] ?? '') : ''
      run(store.answerMatterPendingItems({ matterId, ...(itemId !== undefined ? { itemId } : {}), ...(answer !== '' ? { answer } : {}) }))
    }

    return ce('div', { className: 'dsha-view-wrap', ref: topAnchor.ref, 'data-testid': 'dsha-view-progress' },
      err ? ce('div', { className: 'dsha-cab-notice err' }, err) : null,
      currentMatter !== undefined ? (() => {
        const mv = matterView(currentMatter, lang)
        return ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-matter-scope' },
          ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
            ce('div', { className: 'dsha-cab-row' }, ce('span', { className: 'dsha-matter-dot' }, tr('事', 'M', lang)), ce('strong', undefined, `${tr('独立专事', 'Matter', lang)} · ${currentMatter.title}`), ce('span', { className: `dsha-cab-tag ${mv.cls}` }, mv.label)),
            currentMatter.status !== 'archived' ? ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, 'data-testid': 'dsha-view-close-matter', onClick: () => run(store.closeMatter(currentMatter.matterId).then(() => { if (primary?.currentSessionId) ctx.uiWorkspace?.openSession(primary.currentSessionId) })) }, tr('✓ 结案沉淀并归档', '✓ Close & archive', lang)) : null),
          ce('div', { className: 'dsha-view-muted' }, currentMatter.summary ?? tr('仅展示本专事内部的幕僚交接与成果，与其他专事完全隔离。', 'Scoped strictly to this matter; isolated from other threads.', lang)))
      })() : null,
      isLobbyMain && activeMatters.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-matters-board' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, tr(`活跃专事总览（${String(activeMatters.length)}）`, `Active Matters (${String(activeMatters.length)})`, lang)),
          ce('span', { className: 'dsha-view-muted' }, tr('每件重事各自独立窗口与污点隔离', 'Each matter runs in its own isolated thread', lang))),
        ce('div', { className: 'dsha-view-stack' }, ...activeMatters.map(m => {
          const mv = matterView(m, lang)
          return ce('div', { key: m.matterId, className: 'dsha-view-item', 'data-testid': `dsha-board-matter-${m.matterId}` },
            ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
              ce('div', { className: 'dsha-cab-row' }, ce('span', { className: 'dsha-matter-dot' }, tr('事', 'M', lang)), ce('strong', undefined, m.title), ce('span', { className: `dsha-cab-tag ${mv.cls}` }, mv.label),
                mv.deliverableDirs.length > 0 ? ce('span', { className: 'dsha-cab-tag ok' }, tr(`📎 ${String(mv.deliverableDirs.length)} 份`, `📎 ${String(mv.deliverableDirs.length)}`, lang)) : null),
              ce('div', { className: 'dsha-cab-row' },
                ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': `dsha-board-open-${m.matterId}`, onClick: () => ctx.uiWorkspace?.openSession(m.sessionId) }, tr('进入独立对话 →', 'Open →', lang)),
                ce('button', { type: 'button', className: 'dsha-reader-btn', disabled: busy, 'data-testid': `dsha-board-close-${m.matterId}`, onClick: () => run(store.closeMatter(m.matterId)) }, tr('结案归档', 'Archive', lang)))),
            m.summary ? ce('div', { className: 'dsha-view-muted' }, m.summary) : null,
            // BUG-111: deliverables open straight from the board; no window hopping required.
            mv.deliverableDirs.length > 0
              ? ce('div', { className: 'dsha-file-grid' }, ...mv.deliverableDirs.map(dir => renderDeliverableCard(
                state.deliverables.find(item => item.dir === dir) ?? { dir, title: dir.split('/').pop() ?? dir, files: [], updatedAt: '' },
                { testId: `dsha-board-deliv-${m.matterId}-${dir}`, lang, disabled: activeSid === undefined && m.sessionId === undefined, onOpen: () => openDeliverable(dir, m.title) },
              )))
              : null,
            // BUG-110: the board expands the decisions in place and sends them without opening the thread.
            renderPendingItemsBlock({
              matter: m, lang, busy, answers: pendingAnswers, testIdPrefix: 'dsha-board',
              onAnswerChange: (itemId, value) => setPendingAnswers(prev => ({ ...prev, [`${m.matterId}:${itemId}`]: value })),
              onSubmitItem: itemId => submitPending(m.matterId, itemId),
              onSubmitAll: () => submitPending(m.matterId),
            }))
        }))) : null,
      ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-handoff-rail' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, currentMatter !== undefined ? tr(`本专事幕僚交接轨（${String(dispatches.length)}）`, `Matter Handoffs (${String(dispatches.length)})`, lang) : tr(`幕僚协同交接轨（${String(dispatches.length)}）`, `Specialist Handoffs (${String(dispatches.length)})`, lang)),
          ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => void store.refresh(true) }, tr('刷新', 'Refresh', lang))),
        dispatches.length === 0
          ? ce('div', { className: 'dsha-view-muted' }, tr('当前没有幕僚协同任务；在输入框点将或交给主理人重活时，这里会实时展开协同交接轨。', 'No specialist handoffs yet.', lang))
          : ce('div', { className: 'dsha-view-stack' }, ...dispatches.map(d =>
            ce('div', { key: d.dispatchId, className: 'dsha-view-item', 'data-testid': `dsha-view-dispatch-${d.dispatchId}` },
              ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
                ce('div', { className: 'dsha-cab-row' },
                  ce('strong', undefined, `${d.toDisplayName} · ${d.title}`),
                  ce('span', { className: 'dsha-cab-tag' }, tierBadge(d.toPreset ?? state.manifest.seats.find(s => s.id === d.toSeatId)?.preset)),
                  d.taintProvenance === 'web-tainted' ? ce('span', { className: 'dsha-cab-tag warn' }, tr('🌐 外部来源', '🌐 Web', lang)) : null),
                ce('span', { className: `dsha-cab-tag ${d.status === 'waiting_approval' || d.status === 'interrupted' ? 'warn' : 'ok'}` },
                  d.status === 'waiting_approval' ? tr('待你确认', 'Needs approval', lang) : d.status === 'interrupted' ? tr('已中断', 'Interrupted', lang) : d.status === 'done' ? tr('已完成', 'Done', lang) : tr('进行中', 'Running', lang))),
              d.steps && d.steps.length > 0 ? ce('div', { className: 'dsha-handoff-steps', 'data-testid': `dsha-handoff-steps-${d.dispatchId}` }, ...d.steps.map((s, idx) => ce('span', { key: String(idx), className: `dsha-step-pill ${s.status}` }, `${s.status === 'done' ? '✓' : s.status === 'warn' ? '⚠' : '◉'} ${s.label}`))) : null,
              d.replyPreview ? ce('div', { className: 'dsha-view-muted' }, cleanPreview(d.replyPreview)) : null,
              ce('div', { className: 'dsha-cab-row' },
                d.toSessionId ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', 'data-testid': `dsha-rail-inspect-${d.dispatchId}`, onClick: () => openSpecialistTarget(ctx, d) }, d.status === 'waiting_approval' ? tr('前往确认', 'Review', lang) : d.executionMode === 'subagent' ? tr('右栏透视专席', 'Inspect in right pane', lang) : tr('查看专席', 'Open seat', lang)) : null,
                d.deliverableDir && activeSid ? ce('button', { type: 'button', className: 'dsha-reader-btn', 'data-testid': 'dsha-rail-open-deliverable', onClick: () => openDeliverableInReader(ctx, activeSid, { dir: d.deliverableDir!, title: d.title, authorLabel: d.toDisplayName }) }, tr('右栏溯源阅读', 'Open in reader', lang)) : null,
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
        ce('strong', undefined, tr(`成果与正式文档（${String(deliverables.length)}）`, `Deliverables (${String(deliverables.length)})`, lang)),
        deliverables.length === 0
          ? ce('div', { className: 'dsha-view-muted' }, currentMatter !== undefined ? tr('本专事暂未生成正式交付文档；生成后会仅归集在这里，不与其他专事混淆。', 'No formal deliverables in this matter yet.', lang) : tr('工作台暂无正式交付文档；需要成文方案或财务核验包时，产出会汇总在这里。', 'No formal deliverables yet.', lang))
          : ce('div', { className: 'dsha-file-grid' }, ...deliverables.map(item => renderDeliverableCard(item, { testId: `dsha-view-deliv-${item.dir}`, lang, disabled: activeSid === undefined, onOpen: () => { if (activeSid) openDeliverableInReader(ctx, activeSid, { dir: item.dir, title: item.title, ...(item.authorLabel ? { authorLabel: item.authorLabel } : {}) }) } })))),
      ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-commitments' },
        ce('strong', undefined, tr('承诺待办与日程提醒', 'Commitments & Schedules', lang)),
        schedules.length > 0 ? ce('div', { className: 'dsha-cab-row' }, ...schedules.slice(0, 6).map(s => ce('span', { key: s.id, className: 'dsha-cab-tag' }, `🕒 ${s.title}${s.scheduledAt ? ` (${s.scheduledAt})` : ''}`))) : null,
        renderCommitmentList(commitments, tr('暂无待跟踪的承诺事项。', 'No open commitments yet.', lang), lang, 12)))
  }
}

export function createMemoryView(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> {
  return function CabinetMemoryView({ sessionId }) {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store)
    const topAnchor = useCompanionTopAnchor(sessionId)
    const [files, setFiles] = useState<Readonly<Record<string, string>>>({})
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState<string | undefined>()
    useEffect(() => { setNotice(undefined) }, [sessionId])

    const primary = findPrimarySeat(state), seat = sessionId ? findSeatBySession(state, sessionId) : undefined
    const isPrimary = isPrimarySurfaceSession(state, sessionId), effectiveSeat = isPrimary ? primary : seat
    const keysToLoad = isPrimary && primary !== undefined ? ['USER.md', 'shared/MEMORY.md', `advisors/${primary.id}/MEMORY.md`] : (effectiveSeat !== undefined ? [`advisors/${effectiveSeat.id}/MEMORY.md`] : [])
    const keysSig = keysToLoad.join('|')

    // BUG-171: confirm/undo changes proposal state, not manifest.revision.
    const proposalSig = (state.memoryProposals ?? []).map(proposal => `${proposal.id}:${proposal.status}`).join(',')
    useEffect(() => {
      if (keysToLoad.length === 0) return undefined
      let off = false
      void loadFilesMap(store, keysToLoad).then(map => { if (!off) setFiles(map) })
      return () => { off = true }
    }, [keysSig, state.manifest.revision, state.conflicts.length, proposalSig])

    const run = (work: Promise<unknown>, okMsg: string): void => {
      if (busy) return
      setBusy(true); setNotice(undefined)
      void work.then(() => { setNotice(okMsg); return loadFilesMap(store, keysToLoad).then(setFiles) }, (e: unknown) => setNotice(fmtErr(e, lang))).finally(() => setBusy(false))
    }

    if (effectiveSeat === undefined) {
      return ce('div', { className: 'dsha-view-wrap', 'data-testid': 'dsha-view-memory-ephemeral' },
        ce('div', { className: 'dsha-cab-card' },
          ce('strong', undefined, tr('临时自由对话', 'Ephemeral Ad-Hoc Chat', lang)),
          ce('div', { className: 'dsha-view-muted' }, tr('当前会话不读取也不写入你的长期记忆与偏好；如需连贯上下文和后台幕僚协同，请回到你的私人主理人。', 'This temporary chat does not read or write your long-term memory. Return to your Personal Assistant for continuity.', lang)),
          primary?.currentSessionId ? ce('button', { type: 'button', className: 'dsha-reader-btn pri', onClick: () => ctx.uiWorkspace?.openSession(primary.currentSessionId!) }, tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang)) : null))
    }

    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending')
    const pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending')
    return ce('div', { className: 'dsha-view-wrap', ref: topAnchor.ref, 'data-testid': 'dsha-view-memory' },
      notice ? ce('div', { className: 'dsha-cab-notice ok', 'data-testid': 'dsha-view-memory-notice' }, notice) : null,
      isPrimary && pendingConflicts.length > 0 ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-conflicts' },
        ce('strong', undefined, tr(`⚖️ 待你裁决的记忆冲突（${String(pendingConflicts.length)}）`, `⚖️ Memory Conflicts (${String(pendingConflicts.length)})`, lang)),
        ce('div', { className: 'dsha-view-stack' }, ...pendingConflicts.map(c => renderConflictDiffCard(c, {
          testIdPrefix: 'dsha-view-conflict', busy, lang,
          onAccept: () => { if (c.untrusted) { setNotice(tr('外部来源的覆盖请在「记忆与成果」里确认后再采纳。', 'External-source overwrite: confirm in Memory & Vault.', lang)); return } run(store.resolveConflict(c.id, 'accept_proposed'), tr('已采纳新规矩并落盘生效。', 'Accepted and saved.', lang)) },
          onKeep: () => run(store.resolveConflict(c.id, 'keep_existing'), tr('已保留原规矩。', 'Kept existing.', lang)),
        })))) : null,
      isPrimary ? renderProposalsCard(pendingProposals, {
        testId: 'dsha-view-proposals', busy, lang,
        onConfirm: id => run(store.resolveMemoryProposal(id, 'confirm'), tr('已记住。', 'Saved.', lang)),
        onDismiss: id => run(store.resolveMemoryProposal(id, 'dismiss'), tr('已忽略。', 'Dismissed.', lang)),
      }) : null,
      !isPrimary ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-safety-boundary' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, `${effectiveSeat.displayName} · ${tr('安全与权限边界', 'Safety Boundary', lang)}`),
          ce('span', { className: 'dsha-cab-tag ok' }, `${tierLabel(effectiveSeat.preset, lang)} · ${clearanceLabel(effectiveSeat.clearance, lang)}`)),
        ce('div', { style: { fontSize: '12.5px' } }, plainBoundarySummary(effectiveSeat, lang)),
        ce('div', { className: 'dsha-view-muted' }, effectiveSeat.authorizedDirs.length > 0 ? tr(`显式授权目录：${effectiveSeat.authorizedDirs.map(d => `${d.path} (${d.mode})`).join('；')}`, `Authorized dirs: ${effectiveSeat.authorizedDirs.map(d => d.path).join(', ')}`, lang) : tr('显式授权目录：仅干净工作台（无额外外部目录权限）。', 'Authorized dirs: clean desk only.', lang))) : null,
      isPrimary ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-user-profile' },
        ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between' } },
          ce('strong', undefined, tr('我的画像与偏好', 'About Me & Preferences', lang)),
          ce('button', { type: 'button', className: 'dsha-reader-btn', onClick: () => ctx.layout?.selectPanel(CABINET_MEMORY_PANEL_ID) }, tr('编辑档案', 'Edit', lang))),
        renderReadableBullets(files['USER.md'] ?? '', tr('还没有记录你的偏好；对话里直接说「记住：…」即可自动保存。', 'No preferences saved yet.', lang), 12)) : null,
      isPrimary ? ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-shared-memory' },
        ce('strong', undefined, tr('跨幕僚共享背景', 'Shared Background', lang)),
        renderReadableBullets(files['shared/MEMORY.md'] ?? '', tr('暂无跨幕僚共享记录。', 'No shared notes yet.', lang), 12)) : null,
      ce('div', { className: 'dsha-cab-card', 'data-testid': 'dsha-view-seat-memory' },
        ce('strong', undefined, tr(`${effectiveSeat.displayName} 记住的要点`, `${effectiveSeat.displayName} Memory`, lang)),
        renderReadableBullets(files[`advisors/${effectiveSeat.id}/MEMORY.md`] ?? '', tr('这位顾问目前还没有沉淀专项记忆。', 'No advisor-specific notes yet.', lang), 12)))
  }
}

export function registerSessionViews(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  ctx.effect(() => {
    const disposers = [
      slots.inject('conversation.view', () => slots.register({ name: 'conversation.view', id: CABINET_PROGRESS_VIEW_ID, order: 10, label: () => tr('进展与成果', 'Progress & Files') }, createProgressView(ctx, store) as never)),
      slots.inject('conversation.view', () => slots.register({ name: 'conversation.view', id: CABINET_MEMORY_VIEW_ID, order: 20, label: () => tr('TA 记得的', 'Memory & Rules') }, createMemoryView(ctx, store) as never)),
    ]
    return () => { for (const d of disposers) if (typeof d === 'function') (d as () => void)() }
  }, 'cabinet-client: conversation companion views')
}
