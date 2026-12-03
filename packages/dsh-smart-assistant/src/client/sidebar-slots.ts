/** Native `ui-workspace` & `ui-conversation` slots: leading avatar, hover card, rotate menu item, hero chip, and header utility pill. */
import type { CabinetClientStore } from './api'
import { findMatterBySession, findPrimarySeat, findSeatBySession, isMatterUnread, isPrimaryTopicSession, useCabinetState } from './api'
import { CABINET_PANEL_ID } from './cabinet-panel'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'
import { applyTurnIntentWithSync } from './composer-controls'
import type { ClientContext } from './chrome/contracts'
import { lobbyAwaitingTotals, matterView } from './chrome/cards'
import { tr, useProductLang } from './chrome/i18n'
import { createElement as ce, reactSurface } from './chrome/runtime'
import type { SeatSpec } from 'cabinet-core'

const TIER_ZH: Readonly<Record<string, string>> = { 'cabinet-general': '综合协调档', 'cabinet-external': '情报外联档', 'cabinet-sealed': '内密核算档' }
export const tierLabel = (preset: string, lang: 'zh' | 'en'): string => lang === 'zh' ? (TIER_ZH[preset] ?? preset) : preset
export const clearanceLabel = (c: string, lang: 'zh' | 'en'): string => lang === 'zh' ? (c === 'confidential' ? '机密级' : c === 'internal' ? '内部级' : c) : c
export const seatBadge = (badge: string | undefined, fallback: string): string => Array.from(badge || Array.from(fallback).slice(0, 1).join('')).slice(0, 2).join('')

export function createSeatLeading(store: CabinetClientStore): (props: { readonly sessionId: string }) => ReturnType<typeof ce> | null {
  return function CabinetSeatLeading({ sessionId }) {
    const lang = useProductLang(), state = useCabinetState(store), seat = findSeatBySession(state, sessionId)
    if (seat === undefined) {
      const matter = findMatterBySession(state, sessionId)
      if (matter !== undefined) {
        const running = (state.activeDispatches ?? []).some(d => d.matterId === matter.matterId && (d.status === 'queued' || d.status === 'running'))
        const waiting = matter.status === 'waiting_approval' || (state.activeDispatches ?? []).some(d => d.matterId === matter.matterId && d.status === 'waiting_approval')
        const unread = isMatterUnread(matter)
        const titleTail = matter.pendingQuestion === true
          ? tr(' · 待你回答', ' · Awaiting your answer', lang)
          : unread ? tr(' · 有新回复，点开查看', ' · New reply, open to clear', lang)
            : waiting ? tr(' · 等待你确认', ' · Needs your review', lang) : ''
        return ce('span', {
          className: `dsha-matter-dot${running ? ' running' : waiting ? ' warn' : unread ? ' unread' : ''}`,
          'data-testid': `dsha-matter-leading-${matter.matterId}`,
          ...(matter.status === 'archived' ? { style: { opacity: 0.45 } } : {}),
          ...(unread ? { 'data-unread': 'true' } : {}),
          title: tr(`独立专事 · ${matter.title}${titleTail}`, `Matter · ${matter.title}${titleTail}`, lang),
        }, tr('事', 'M', lang))
      }
      if (!isPrimaryTopicSession(state, sessionId)) return null
      const primary = findPrimarySeat(state)
      return ce('span', {
        className: 'dsha-topic-dot',
        'data-testid': 'dsha-topic-leading',
        title: tr(`${primary?.displayName ?? '私人助理'} · 分话题（共享记忆与幕僚团）`, `${primary?.displayName ?? 'Assistant'} · Topic thread`, lang),
      }, tr('话', 'T', lang))
    }
    const off = seat.disabled === true, rot = state.rotatingSeatId === seat.id
    const running = (state.activeDispatches ?? []).some(d => d.toSeatId === seat.id && (d.status === 'queued' || d.status === 'running'))
    return ce('span', {
      className: `dsha-seat-dot${running ? ' running' : ''}`, 'data-testid': `dsha-seat-leading-${seat.id}`, ...(rot ? { 'data-rotating': 'true', 'aria-busy': true } : {}), ...(running ? { 'data-status': 'running' } : {}),
      style: { background: seat.color || 'var(--dsha-accent)', ...(off ? { opacity: 0.4, filter: 'grayscale(1)' } : {}) },
      title: rot ? tr(`${seat.displayName}（开启新篇章中…）`, `${seat.displayName} (Rotating…)`, lang) : (off ? tr(`${seat.displayName}（已停用）`, `${seat.displayName} (Disabled)`, lang) : running ? tr(`${seat.displayName}（后台协同执行中…）`, `${seat.displayName} (Running handoff…)`, lang) : seat.displayName),
    }, rot ? '…' : seatBadge(seat.badge, seat.displayName))
  }
}

export function createSeatHover(store: CabinetClientStore): (props: { readonly sessionId: string }) => ReturnType<typeof ce> | null {
  return function CabinetSeatHover({ sessionId }) {
    const lang = useProductLang(), state = useCabinetState(store), seat = findSeatBySession(state, sessionId)
    if (seat === undefined) {
      const matter = findMatterBySession(state, sessionId)
      if (matter === undefined) return null
      const linked = Object.keys(matter.specialistChildren ?? {}).length
      const delivered = matter.status === 'delivered'
      const statusTxt = matter.pendingQuestion === true
        ? tr('❓ 待你回答', '❓ Awaiting answer', lang)
        : delivered ? tr('✓ 已交付', '✓ Ready', lang)
          : matter.status === 'waiting_approval' ? tr('⚠ 待确认', '⚠ Approval', lang)
            : matter.status === 'turned' ? tr('◉ 对话中', '◉ In conversation', lang)
              : matter.status === 'archived' ? tr('已归档', 'Archived', lang) : tr('◉ 执行中', '◉ Active', lang)
      const statusCls = matter.pendingQuestion === true || matter.status === 'waiting_approval'
        ? 'warn'
        : delivered ? 'ok' : ''
      return ce('div', { className: 'dsha-seat-hover', 'data-testid': `dsha-matter-hover-${matter.matterId}` },
        ce('div', { className: 'dsha-cab-row' },
          ce('span', { className: 'dsha-cab-tag' }, tr('独立专事', 'Matter', lang)),
          ce('span', { className: `dsha-cab-tag ${statusCls}` }, statusTxt),
          linked > 0 ? ce('span', { style: { fontSize: '11px' } }, tr(`${String(linked)} 位隔离专席`, `${String(linked)} specialist(s)`, lang)) : null,
          matter.deliverableDirs.length > 0 ? ce('span', { style: { fontSize: '11px' } }, tr(`${String(matter.deliverableDirs.length)} 份交付物`, `${String(matter.deliverableDirs.length)} file(s)`, lang)) : null),
        matter.summary ? ce('div', undefined, matter.summary) : null,
        isMatterUnread(matter) ? ce('div', { style: { fontSize: '11px', color: 'var(--dsha-accent)' } }, tr('✉ 有新回复，点开专事即清零', '✉ New reply — open the thread to clear', lang)) : null)
    }
    const nextSched = state.schedulesBySeat[seat.id]?.[0]
    const running = (state.activeDispatches ?? []).some(d => d.toSeatId === seat.id && (d.status === 'queued' || d.status === 'running'))
    return ce('div', { className: 'dsha-seat-hover', 'data-testid': `dsha-seat-hover-${seat.id}` },
      ce('div', { className: 'dsha-cab-row' },
        ce('span', { className: 'dsha-cab-tag' }, tierLabel(seat.preset, lang)),
        running ? ce('span', { className: 'dsha-cab-tag ok' }, tr('● 执行中', '● RUN', lang)) : null,
        seat.disabled === true ? ce('span', { className: 'dsha-cab-tag warn' }, tr('已停用', 'Disabled', lang)) : null,
        ce('span', { style: { fontSize: '11px' } }, clearanceLabel(seat.clearance, lang)),
        seat.authorizedDirs.length > 0 ? ce('span', { style: { fontSize: '11px' } }, tr(`授权 ${String(seat.authorizedDirs.length)} 目录`, `${String(seat.authorizedDirs.length)} dirs`, lang)) : null),
      ce('div', undefined, seat.roleSummary),
      nextSched === undefined ? null : ce('div', { style: { fontSize: '11px', color: 'var(--dsha-accent)' } }, tr(`下次日程：${nextSched.title}`, `Next: ${nextSched.title}`, lang), nextSched.scheduledAt ? ` · ${nextSched.scheduledAt}` : ''))
  }
}

export function createCloseMatterMenuItem(store: CabinetClientStore, openSession: (sid: string) => void): (props: { readonly sessionId: string; readonly useMenuOpenState: () => readonly [boolean, (open: boolean) => void] }) => ReturnType<typeof ce> | null {
  return function CloseMatterMenuItem({ sessionId, useMenuOpenState }) {
    const lang = useProductLang(), { useState } = reactSurface(), [busy, setBusy] = useState(false), [, setMenuOpen] = useMenuOpenState()
    const state = useCabinetState(store), matter = findMatterBySession(state, sessionId), primary = findPrimarySeat(state)
    if (matter === undefined || matter.status === 'archived') return null
    return ce('button', {
      type: 'button', role: 'menuitem', disabled: busy, className: 'dsha-menu-btn', 'data-testid': `dsha-menu-close-matter-${matter.matterId}`,
      onClick: () => {
        if (busy) return
        setBusy(true); setMenuOpen(false)
        void store.closeMatter(matter.matterId).then(() => { if (primary?.currentSessionId) openSession(primary.currentSessionId) }, (err: unknown) => { store.setError(err instanceof Error ? err.message : String(err)) }).finally(() => setBusy(false))
      },
    }, tr('✓ 结案沉淀并归档', '✓ Close, consolidate & archive', lang))
  }
}

export function createRotateMenuItem(store: CabinetClientStore, openSession: (sid: string) => void): (props: { readonly sessionId: string; readonly useMenuOpenState: () => readonly [boolean, (open: boolean) => void] }) => ReturnType<typeof ce> | null {
  return function RotateSeatMenuItem({ sessionId, useMenuOpenState }) {
    const lang = useProductLang(), { useState } = reactSurface(), [busy, setBusy] = useState(false), [, setMenuOpen] = useMenuOpenState()
    const seat = findSeatBySession(useCabinetState(store), sessionId)
    if (seat === undefined) return null
    return ce('button', {
      type: 'button', role: 'menuitem', disabled: busy, className: 'dsha-menu-btn', 'data-testid': `dsha-menu-rotate-${seat.id}`,
      onClick: () => {
        if (busy) return
        setBusy(true); setMenuOpen(false)
        void store.mutateSeat({ action: 'rotate', seatId: seat.id }).then((res) => { const nextId = (res.outcome as { newSessionId?: string } | undefined)?.newSessionId; if (typeof nextId === 'string' && nextId !== '') openSession(nextId) }, (err: unknown) => { store.setError(err instanceof Error ? err.message : String(err)) }).finally(() => setBusy(false))
      },
    }, ce('svg', { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true }, ce('path', { d: 'M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.6h-2.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })), tr('开启新篇章（轮转会话并迁日程）', 'Start new chapter (rotate & migrate schedules)', lang))
  }
}

const HERO_STARTERS: ReadonlyArray<readonly [string, string, string, string, string, string, string, boolean, boolean]> = [
  ['MODE · DEEP', '深想拆解难题', 'Deep analysis', '切换高思考深度，先拆核心矛盾', 'Switch to Deep mode & structure trade-offs', '帮我深度拆解一下：', 'Please deeply analyze: ', false, true],
  ['MATTER · MULTI', '同时交办多件事', 'Delegate multiple matters', '一次交代多件无关事项，自动分窗并行推进', 'Hand off unrelated matters into isolated threads', '帮我同时推进这几件事，按独立专事分别建窗并派对应幕僚处理：\n1. ', 'Please open separate isolated Matter threads for these tasks:\n1. ', false, false],
  ['ROUTINE · RUN', '常规流程与定时', 'Routines & schedules', '查看或一键试跑晨报、周复盘与收件箱例行', 'List or run standing routines & schedules', '/routine', '/routine', true, false],
]
const PRESET_PROMPTS = new Set(HERO_STARTERS.flatMap(([, , , , , z, e]) => [z.trim(), e.trim()]))
const hasCabAlert = (s: ReturnType<CabinetClientStore['getSnapshot']>): boolean => s.conflicts.some(c => c.status === 'pending') || (s.activeDispatches ?? []).some(d => d.status === 'waiting_approval' || d.status === 'interrupted')

interface SpecialistStarter { readonly kicker: string; readonly title: string; readonly detail: string; readonly prompt: string }

/**
 * BUG-113: preset-shaped first tasks for a blank specialist session. Each one is a real,
 * small assignment the seat's capability tier can actually finish, so the first click teaches
 * what this seat is for instead of dropping the principal into an empty box.
 */
function specialistStarters(seat: SeatSpec, lang: 'zh' | 'en'): readonly SpecialistStarter[] {
  if (seat.preset === 'cabinet-external') {
    return [
      { kicker: 'RESEARCH · BRIEF', title: tr('帮我查清一个外部问题', 'Research an outside question', lang), detail: tr('公开信息检索 + 来源标注 + 结论摘要', 'Public sources, citations, and a conclusion', lang), prompt: tr('请帮我调研这个问题的公开资料，给出带来源链接的结论摘要：', 'Research this question from public sources and give me a cited summary: ', lang) },
      { kicker: 'RESEARCH · COMPARE', title: tr('对比两三个可选方案', 'Compare shortlisted options', lang), detail: tr('列出维度、优劣势与推荐项', 'Criteria, trade-offs, and a recommendation', lang), prompt: tr('请对比这几个可选方案，按维度列出优劣势并给出推荐：', 'Compare these options by criteria and recommend one: ', lang) },
      { kicker: 'SOURCES · CHECK', title: tr('核对我手头这些说法', 'Fact-check claims I have', lang), detail: tr('逐条标注可信 / 存疑 / 无法证实', 'Mark each claim verified, doubtful, or unverifiable', lang), prompt: tr('请核对我下面这些说法，逐条标注可信度与来源：', 'Verify these claims and mark each with a confidence and source: ', lang) },
    ]
  }
  if (seat.preset === 'cabinet-sealed') {
    return [
      { kicker: 'CALC · VERIFY', title: tr('帮我复算一组数字', 'Recompute a set of numbers', lang), detail: tr('离线确定性测算，不联网', 'Deterministic offline arithmetic', lang), prompt: tr('请用离线测算复算这组数字，并指出与我的口径是否一致：', 'Recompute these numbers offline and tell me whether they match my figures: ', lang) },
      { kicker: 'DOC · CHECK', title: tr('核验一份表格或方案', 'Verify a sheet or plan', lang), detail: tr('金额一致性、引用、结构与口径', 'Totals, citations, structure, and definitions', lang), prompt: tr('请核验工作台里这份交付文档的口径一致性：', 'Verify the internal consistency of this deliverable: ', lang) },
      { kicker: 'BUDGET · MODEL', title: tr('做一版预算敏感性测算', 'Model budget sensitivity', lang), detail: tr('按三档假设给出结果区间', 'Range under three assumption tiers', lang), prompt: tr('请基于这几项假设做一版预算敏感性测算，给出三档结果：', 'Model budget sensitivity under three assumption tiers: ', lang) },
    ]
  }
  return [
    { kicker: 'DRAFT · MEMO', title: tr('立一份决策备忘', 'Draft a decision memo', lang), detail: tr('结论、依据、代价、下一步', 'Conclusion, evidence, cost, next step', lang), prompt: tr('请就这件事写一份决策备忘，包含结论、依据、代价与下一步：', 'Draft a decision memo for this: conclusion, evidence, cost, next step: ', lang) },
    { kicker: 'PLAN · SPLIT', title: tr('把一件事拆成可执行步骤', 'Break one job into steps', lang), detail: tr('排序、负责人、时间点与验收', 'Ordering, owner, timing, acceptance', lang), prompt: tr('请把这件事拆成可执行步骤，标明顺序、负责人与验收标准：', 'Break this into executable steps with ordering, owners, and acceptance: ', lang) },
    { kicker: 'REVIEW · RISK', title: tr('挑出方案里的风险', 'Surface the risks', lang), detail: tr('最坏情况、触发条件与兜底', 'Worst case, triggers, and fallbacks', lang), prompt: tr('请挑出这个方案的主要风险，说明触发条件与兜底动作：', 'Surface the main risks with triggers and fallbacks: ', lang) },
  ]
}

function focusComposerEnd(): void {
  const el = typeof document !== 'undefined' ? document.querySelector('[contenteditable="true"], textarea') as HTMLElement | null : null
  if (el === null) return
  el.focus()
  if (el instanceof HTMLTextAreaElement) { el.setSelectionRange?.(el.value.length, el.value.length); return }
  if (typeof window === 'undefined' || typeof document.createRange !== 'function') return
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false)
  const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(r)
}

export function createHeroSeatChip(ctx: ClientContext, store: CabinetClientStore): (props?: { readonly sessionId?: string; readonly useInput?: <T>(sel: (s: { readonly draft: string }) => T) => T; readonly inputActions?: { readonly setDraft?: (text: string) => void; readonly submit?: () => void } }) => ReturnType<typeof ce> | null {
  return function CabinetHeroSeat(props) {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), state = useCabinetState(store)
    const liveDraft = props?.useInput ? props.useInput(s => s.draft) : ''
    const [sid, setSid] = useState<string | undefined>(() => ctx.sidebarRight?.mounted?.getSnapshot())
    useEffect(() => { const m = ctx.sidebarRight?.mounted; setSid(m?.getSnapshot()); return m?.subscribe?.(() => setSid(m.getSnapshot())) }, [ctx.sidebarRight?.mounted])
    const activeSid = props?.sessionId ?? sid, seat = activeSid ? findSeatBySession(state, activeSid) : undefined
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    const primary = findPrimarySeat(state), specialists = state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary?.id)
    const cabBtn = ce('button', { type: 'button', className: 'dsha-util-pill', 'data-testid': 'dsha-hero-cabinet-btn', onClick: () => ctx.layout?.selectPanel(CABINET_PANEL_ID) }, tr(`我的幕僚 · ${String(specialists.length)} 专席`, `My Team · ${String(specialists.length)}`, lang), hasCabAlert(state) ? ce('span', { className: 'dsha-util-dot' }) : null)
    const backBtn = (lbl: string) => primary?.currentSessionId === undefined ? null : ce('button', { type: 'button', className: 'dsha-hero-starter pri', 'data-testid': 'dsha-hero-back-primary', title: lbl, onClick: () => ctx.uiWorkspace?.openSession(primary.currentSessionId!) }, lbl)
    const trigger = (prompt: string, autoSend: boolean, deepMode = false): void => {
      const dom = props?.useInput !== undefined || typeof document === 'undefined' ? '' : (document.querySelector('[contenteditable="true"]')?.textContent ?? (document.querySelector('textarea') as HTMLTextAreaElement | null)?.value ?? '')
      const cur = (props?.useInput !== undefined ? liveDraft : dom).trim()
      if (cur !== '' && !PRESET_PROMPTS.has(cur) && !cur.startsWith('帮我拆解桌台 inbox') && !cur.startsWith('Analyze new desk inbox')) { focusComposerEnd(); return }
      if (deepMode && activeSid !== undefined) void applyTurnIntentWithSync(store, activeSid, { depthMode: 'deep' }, lang)
      props?.inputActions?.setDraft?.(prompt)
      if (autoSend && typeof props?.inputActions?.submit === 'function') { queueMicrotask(() => { props.inputActions?.submit?.() }); return }
      queueMicrotask(focusComposerEnd)
    }
    const matter = findMatterBySession(state, activeSid)
    const isTopic = isPrimaryTopicSession(state, activeSid)
    if (seat === undefined) {
      if (primary?.currentSessionId === undefined) return null
      if (matter !== undefined) {
        // BUG-107: persistent identity anchor — title, live status, and deliverable count
        // answer「我在哪 / 事情到哪一步了 / 有没有产出」without scrolling.
        // BUG-111: the matter Hero consumes the same derived view as every other surface.
        const mv = matterView(matter, lang)
        const st = { cls: mv.cls, txt: mv.label }
        const dlvTxt = mv.deliverableDirs.length > 0
          ? tr(`${String(mv.deliverableDirs.length)} 份交付物`, `${String(mv.deliverableDirs.length)} file(s)`, lang)
          : tr('尚无交付', 'No deliverables yet', lang)
        return ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' },
          ce('div', { className: 'dsha-hero-row' },
            ce('span', { className: 'dsha-hero-seat', 'data-testid': 'dsha-hero-matter' },
              ce('span', { className: `dsha-matter-dot${matter.status === 'active' ? ' running' : matter.status === 'waiting_approval' ? ' warn' : isMatterUnread(matter) ? ' unread' : ''}` }, tr('事', 'M', lang)),
              ce('strong', undefined, `${tr('独立专事', 'Matter', lang)} · ${matter.title}`),
              ce('span', { className: `dsha-cab-tag ${st.cls}`, 'data-testid': 'dsha-hero-matter-status' }, st.txt),
              ce('span', { className: 'dsha-hero-role' }, tr(`· ${dlvTxt} · 独立上下文与污点隔离 · 后台专席可点页头分栏透视`, `· ${dlvTxt} · isolated context & taint boundary · inspect specialists in right pane`, lang))),
            backBtn(tr(`← 回客厅（${primary.displayName}）`, `← Back to ${primary.displayName}`, lang)),
            cabBtn))
      }
      if (isTopic) {
        return ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' },
          ce('div', { className: 'dsha-hero-row' },
            ce('span', { className: 'dsha-hero-seat', 'data-testid': 'dsha-hero-topic' },
              ce('span', { className: 'dsha-topic-dot' }, tr('话', 'T', lang)),
              ce('strong', undefined, `${primary.displayName} · ${tr('新话题', 'Topic', lang)}`),
              ce('span', { className: 'dsha-hero-role' }, tr('· 共享你的全部长期记忆与幕僚团', '· Shares your long-term memory & specialists', lang))),
            backBtn(tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang)),
            cabBtn))
      }
      return ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' }, ce('div', { className: 'dsha-hero-row' }, ce('span', { className: 'dsha-hero-seat muted', 'data-testid': 'dsha-hero-unbound' }, tr('临时自由对话 · 不联动长期记忆与后台幕僚', 'Ad-hoc chat · no shared memory or specialist dispatch', lang)), backBtn(tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang)), cabBtn))
    }
    if (seat.disabled === true) return null
    const isPrimary = primary?.id === seat.id, arr = state.inboxArrivals?.[0]
    const chip = ce('span', { className: 'dsha-hero-seat', 'data-testid': 'dsha-hero-seat', title: seat.roleSummary }, ce('span', { className: 'dsha-seat-dot', style: { background: seat.color || 'var(--dsha-accent)' } }, seatBadge(seat.badge, seat.displayName)), ce('strong', undefined, seat.displayName), isPrimary ? null : ce('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' } }, clearanceLabel(seat.clearance, lang)), ce('span', { className: 'dsha-hero-role' }, isPrimary ? tr('· 随时开聊，重活自动交后台专席并行消化', '· Chat freely; heavy tasks dispatch in parallel', lang) : `· ${seat.roleSummary}`))
    if (!isPrimary) {
      const sealMsg = seat.preset === 'cabinet-sealed'
        ? tr('🔒 物理断网核算区 · 零外网工具 · 仅本地确定性核算与授权目录', '🔒 SEALED offline zone · zero network tools · local calc & authorized dirs only', lang)
        : seat.preset === 'cabinet-external'
          ? tr('🌐 外联情报隔离区 · 物理禁 Shell · 外部来源自动标记污点', '🌐 EXT isolated zone · no shell · external sources taint-marked', lang)
          : tr('🧭 独立专席 1v1 直连', '🧭 Dedicated 1v1 specialist session', lang)
      return ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' },
        ce('div', { className: 'dsha-hero-row' }, chip, backBtn(tr(`← 返回${primary?.displayName ?? ''}`, `← Back to ${primary?.displayName ?? ''}`, lang)), cabBtn),
        ce('div', { className: 'dsha-seal-banner', 'data-testid': 'dsha-specialist-boundary' }, sealMsg),
        // BUG-113: a first-time blank specialist explains itself and offers task-shaped entrances
        // instead of a mute empty window; once the thread starts it disappears on its own.
        state.seatBlankById?.[seat.id] === true
          ? ce('div', { className: 'dsha-hero-cards', 'data-testid': 'dsha-specialist-onboarding' },
            // BUG-130: the explainer spans the whole row; sharing a 3-column grid with the three
            // starters left the fourth card stranded on its own line.
            ce('div', { className: 'dsha-seal-banner dsha-specialist-intro', 'data-testid': 'dsha-specialist-intro' },
              ce('strong', undefined, tr(`${seat.displayName} 还没接到过任务`, `${seat.displayName} has no work yet`, lang)),
              ce('div', undefined, tr(`这里是 ${seat.displayName} 的独立专席会话：${withoutTrailingStop(seat.roleSummary ?? tr('专职处理分配到的活', 'Handles assigned work', lang))}。现在空白，是因为还没有人交办；你在这里说的话只有它读得到，${primary?.displayName ?? ''} 在客厅可以把活派过来。`, `This is ${seat.displayName}'s dedicated session: ${withoutTrailingStop(seat.roleSummary ?? 'handles assigned work')}. It is empty because nothing has been assigned yet — anything you say here stays in this thread, and ${primary?.displayName ?? 'the assistant'} can dispatch work to it from the Lobby.`, lang))),
            ...specialistStarters(seat, lang).map((starter, index) => ce('button', {
              key: String(index), type: 'button', className: 'dsha-hero-card dsha-hero-starter',
              'data-testid': `dsha-specialist-starter-${String(index)}`,
              title: tr('点击填入并聚焦输入框', 'Click to prefill and focus', lang),
              onClick: () => trigger(starter.prompt, false),
            },
              ce('span', { className: 'dsha-hero-card-k' }, starter.kicker),
              ce('span', { className: 'dsha-hero-card-t' }, starter.title),
              ce('span', { className: 'dsha-hero-card-d' }, starter.detail))) )
          : null)
    }
    const starters = arr !== undefined ? HERO_STARTERS.slice(0, 2) : HERO_STARTERS
    return ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' },
      ce('div', { className: 'dsha-hero-row' }, chip, cabBtn),
      ce('div', { className: 'dsha-hero-cards', 'data-testid': 'dsha-hero-starters-row' },
        ...starters.map(([kicker, zL, eL, zD, eD, zP, eP, send, deep], i) => ce('button', {
          key: String(i), type: 'button',
          className: `dsha-hero-card dsha-hero-starter${send ? ' pri' : ''}`,
          'data-testid': `dsha-hero-starter-${String(i)}`,
          title: send ? tr('点击立即发送开场白', 'Click to send immediately', lang) : tr('点击填入并聚焦输入框', 'Click to prefill and focus', lang),
          onClick: () => trigger(tr(zP, eP, lang), send, deep),
        },
          ce('span', { className: 'dsha-hero-card-k' }, kicker),
          ce('span', { className: 'dsha-hero-card-t' }, tr(zL, eL, lang)),
          ce('span', { className: 'dsha-hero-card-d' }, tr(zD, eD, lang)))),
        arr === undefined ? null : ce('button', {
          key: 'inb', type: 'button', className: 'dsha-hero-card dsha-hero-starter pri', 'data-testid': 'dsha-hero-inbox', title: arr.fileName,
          onClick: () => trigger(tr(`帮我拆解桌台 inbox 新文件：${arr.relativePath}`, `Analyze new desk inbox file: ${arr.relativePath}`, lang), true),
        },
          ce('span', { className: 'dsha-hero-card-k' }, 'INBOX · FILE'),
          ce('span', { className: 'dsha-hero-card-t' }, `📥 ${arr.fileName}`),
          ce('span', { className: 'dsha-hero-card-d' }, tr('交给幕僚团并行拆解', 'Analyze with team', lang)))))
  }
}

/**
 * BUG-130: seed role summaries already end with a full stop, so `…${roleSummary}。现在空白` produced
 * `。。`. Trim the tail before joining instead of editing every seed.
 */
const withoutTrailingStop = (text: string): string => text.replace(/[。．.!！?？\s]+$/u, '')

export function createHeaderUtility(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetHeaderUtility({ sessionId }) {
    const lang = useProductLang(), { useEffect } = reactSurface(), state = useCabinetState(store), activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    const seat = activeSid ? findSeatBySession(state, activeSid) : undefined, primary = findPrimarySeat(state)
    const matter = findMatterBySession(state, activeSid)
    const isTopic = isPrimaryTopicSession(state, activeSid)
    const specialists = state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary?.id)
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending').length
    const pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending').length
    const dispatches = state.activeDispatches ?? []
    const waitingCount = dispatches.filter(d => d.status === 'waiting_approval' || d.status === 'interrupted').length
    const runningCount = dispatches.filter(d => d.status === 'queued' || d.status === 'running').length
    // BUG-110: matters awaiting a verdict / backfill are alerts too, not a calm「待命」.
    const awaitingTotals = lobbyAwaitingTotals(state.matters)
    const alertCount = pendingConflicts + pendingProposals + waitingCount + awaitingTotals.items
    const dot = alertCount > 0 ? ce('span', { className: 'dsha-util-dot', 'data-testid': 'dsha-header-alert-dot' }) : null

    const isPrimaryMain = primary?.currentSessionId !== undefined && activeSid === primary.currentSessionId
    if (!isPrimaryMain && primary?.currentSessionId !== undefined) {
      const backLabel = matter !== undefined
        ? tr('← 回客厅', '← Back to Lobby', lang)
        : tr(`← 回到${primary.displayName}`, `← Back to ${primary.displayName}`, lang)
      return ce('span', { style: { display: 'inline-flex', gap: '6px', alignItems: 'center', minWidth: '0' } },
        matter !== undefined
          ? ce('span', { className: 'dsha-cab-tag', 'data-testid': 'dsha-header-matter-tag' }, tr('事 · 独立专事', 'Matter', lang))
          : seat === undefined && !isTopic
            ? ce('span', { className: 'dsha-cab-tag', 'data-testid': 'dsha-header-ephemeral-tag' }, tr('临时对话', 'Ad-hoc', lang))
            : null,
        ce('button', {
          type: 'button',
          className: 'dsha-util-pill pri',
          'data-testid': 'dsha-header-back-primary',
          title: backLabel,
          onClick: () => ctx.uiWorkspace?.openSession(primary.currentSessionId!),
        }, ce('span', { className: 'dsha-util-txt' }, backLabel)),
        ce('button', {
          type: 'button',
          className: 'dsha-util-pill',
          'data-testid': 'dsha-header-cabinet-btn',
          onClick: () => ctx.layout?.selectPanel(CABINET_PANEL_ID),
        }, tr('我的幕僚', 'Team', lang), dot))
    }

    const liveLabel = awaitingTotals.items > 0
      ? tr(`${String(awaitingTotals.matters)} 个事项在等你 · ${String(awaitingTotals.items)} 项`, `${String(awaitingTotals.matters)} matter(s) await you · ${String(awaitingTotals.items)}`, lang)
      : alertCount > 0
        ? tr(`${String(alertCount)} 项待确认`, `${String(alertCount)} needs review`, lang)
        : runningCount > 0
          ? tr(`⏳ ${String(runningCount)} 项进行中`, `⏳ ${String(runningCount)} working`, lang)
          : tr(`幕僚团 · ${String(specialists.length)} 位待命`, `Team · ${String(specialists.length)} ready`, lang)
    const targetPanelId = waitingCount === 0 && (pendingConflicts > 0 || pendingProposals > 0) ? CABINET_MEMORY_PANEL_ID : CABINET_PANEL_ID
    return ce('button', {
      type: 'button',
      className: `dsha-util-pill${alertCount > 0 ? ' warn' : ''}`,
      'data-testid': 'dsha-header-cabinet-btn',
      onClick: () => ctx.layout?.selectPanel(targetPanelId),
    }, dot, liveLabel)
  }
}

export function registerSidebarSlots(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots; if (slots === undefined) return
  const openSession = (sid: string): void => { ctx.uiWorkspace?.openSession(sid) }
  ctx.effect(() => {
    const disposers = [
      slots.inject('sidebar.session.row.leading', () => slots.register({ name: 'sidebar.session.row.leading', id: 'dsh-smart-assistant.seat-leading', order: 10 }, createSeatLeading(store) as never)),
      slots.inject('sidebar.session.row.hover', () => slots.register({ name: 'sidebar.session.row.hover', id: 'dsh-smart-assistant.seat-hover', order: 10 }, createSeatHover(store) as never)),
      slots.inject('sidebar.workspaces.session.menu.item', () => slots.register({ name: 'sidebar.workspaces.session.menu.item', id: 'dsh-smart-assistant.close-matter', order: 340 }, createCloseMatterMenuItem(store, openSession) as never)),
      slots.inject('sidebar.workspaces.session.menu.item', () => slots.register({ name: 'sidebar.workspaces.session.menu.item', id: 'dsh-smart-assistant.rotate-seat', order: 350 }, createRotateMenuItem(store, openSession) as never)),
      slots.inject('conversation.hero.options', () => slots.register({ name: 'conversation.hero.options', id: 'dsh-smart-assistant.hero-seat', order: 10 }, createHeroSeatChip(ctx, store) as never)),
      slots.inject('conversation.session.header.utilities', () => slots.register({ name: 'conversation.session.header.utilities', id: 'dsh-smart-assistant.header-cabinet', order: 30 }, createHeaderUtility(ctx, store) as never)),
    ]
    return () => { for (const d of disposers) if (typeof d === 'function') (d as () => void)() }
  }, 'cabinet-client: sidebar slots')
}
