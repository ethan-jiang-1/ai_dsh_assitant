/** Native `ui-workspace` & `ui-conversation` slots: leading avatar, hover card, rotate menu item, hero chip, and header utility pill. */
import type { CabinetClientStore } from './api'
import { findMatterBySession, findPrimarySeat, findSeatBySession, isDispatchAlert, isDispatchRunning, isMatterUnread, isPrimaryTopicSession, isSeatRunning, useCabinetState } from './api'
import { CABINET_PANEL_ID } from './cabinet-panel'
import { CABINET_MEMORY_PANEL_ID } from './memory-hub-panel'
import { applyTurnIntentWithSync } from './composer-controls'
import type { ClientContext } from './chrome/contracts'
import { archiveMatterWithToast, injectSlots, lobbyAwaitingTotals, matterView, safeOpenSession, svgBox } from './chrome/cards'
import { tr, useProductLang } from './chrome/i18n'
import { NButton, NStateDot } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

const TIER_ZH: Readonly<Record<string, string>> = { 'cabinet-general': '综合协调档', 'cabinet-external': '情报外联档', 'cabinet-sealed': '内密核算档' }
const TIER_EN: Readonly<Record<string, string>> = { 'cabinet-general': 'General Coordination', 'cabinet-external': 'External Intel', 'cabinet-sealed': 'Sealed Accounting' }
export const tierLabel = (preset: string, lang: 'zh' | 'en'): string => lang === 'zh' ? (TIER_ZH[preset] ?? preset) : (TIER_EN[preset] ?? preset)
export const clearanceLabel = (c: string, lang: 'zh' | 'en'): string => lang === 'zh' ? (c === 'confidential' ? '机密级' : c === 'internal' ? '内部级' : c) : (c === 'confidential' ? 'Confidential' : c === 'internal' ? 'Internal' : c)
export const seatBadge = (badge: string | undefined, fallback: string): string => Array.from(badge || Array.from(fallback).slice(0, 1).join('')).slice(0, 2).join('')

export function createSeatLeading(store: CabinetClientStore): (props: { readonly sessionId: string }) => ReturnType<typeof ce> | null {
  return function CabinetSeatLeading({ sessionId }) {
    const lang = useProductLang(), state = useCabinetState(store), seat = findSeatBySession(state, sessionId)
    if (seat === undefined) {
      const matter = findMatterBySession(state, sessionId)
      if (matter !== undefined) {
        const running = (state.activeDispatches ?? []).some(d => d.matterId === matter.matterId && isDispatchRunning(d))
        const waiting = matter.status === 'waiting_approval' || (state.activeDispatches ?? []).some(d => d.matterId === matter.matterId && d.status === 'waiting_approval')
        const unread = isMatterUnread(matter)
        const titleTail = matter.pendingQuestion ? tr(' · 待你回答', ' · Awaiting your answer', lang) : unread ? tr(' · 有新回复，点开查看', ' · New reply, open to clear', lang) : waiting ? tr(' · 等待你确认', ' · Needs your review', lang) : ''
        return ce('span', { className: `dsha-matter-dot${running ? ' running' : waiting ? ' warn' : unread ? ' unread' : ''}`, 'data-testid': `dsha-matter-leading-${matter.matterId}`, ...(matter.status === 'archived' ? { style: { opacity: 0.45 } } : {}), ...(unread ? { 'data-unread': 'true' } : {}), title: tr(`专项跟进 · ${matter.title}${titleTail}`, `Matter · ${matter.title}${titleTail}`, lang) }, tr('事', 'M', lang))
      }
      if (!isPrimaryTopicSession(state, sessionId)) return null
      const primary = findPrimarySeat(state)
      return ce('span', { className: 'dsha-topic-dot', 'data-testid': 'dsha-topic-leading', title: tr(`${primary?.displayName ?? '私人助理'} · 分话题（共享记忆与幕僚团）`, `${primary?.displayName ?? 'Assistant'} · Topic thread`, lang) }, tr('话', 'T', lang))
    }
    const off = seat.disabled === true, rot = state.rotatingSeatId === seat.id, running = isSeatRunning(state, seat.id)
    return ce('span', {
      className: `dsha-seat-dot${running ? ' running' : ''}`, 'data-testid': `dsha-seat-leading-${seat.id}`, ...(rot ? { 'data-rotating': 'true', 'aria-busy': true } : {}), ...(running ? { 'data-status': 'running' } : {}),
      style: { background: seat.color || 'var(--dsha-accent)', ...(off ? { opacity: 0.4, filter: 'grayscale(1)' } : {}) },
      title: rot ? tr(`${seat.displayName}（开启新篇章中…）`, `${seat.displayName} (Rotating…)`, lang) : off ? tr(`${seat.displayName}（已停用）`, `${seat.displayName} (Disabled)`, lang) : running ? tr(`${seat.displayName}（后台协同执行中…）`, `${seat.displayName} (Running handoff…)`, lang) : seat.displayName,
    }, rot ? '…' : seatBadge(seat.badge, seat.displayName))
  }
}

const MATTER_HOVER_STATUS: Readonly<Record<string, readonly [cls: string, zh: string, en: string]>> = {
  delivered: ['ok', '✓ 已交付', '✓ Ready'],
  waiting_approval: ['warn', '⚠ 待确认', '⚠ Approval'],
  turned: ['', '◉ 对话中', '◉ In conversation'],
  archived: ['', '已归档', 'Archived'],
}
const smTxt = (text: string) => ce('span', { style: { fontSize: '11px' } }, text)
const smTag = (text: string, mod = '') => ce('span', { className: `dsha-cab-tag${mod ? ` ${mod}` : ''}` }, text)

export function createSeatHover(store: CabinetClientStore): (props: { readonly sessionId: string }) => ReturnType<typeof ce> | null {
  return function CabinetSeatHover({ sessionId }) {
    const lang = useProductLang(), state = useCabinetState(store), seat = findSeatBySession(state, sessionId)
    if (seat === undefined) {
      const matter = findMatterBySession(state, sessionId); if (matter === undefined) return null
      const linked = Object.keys(matter.specialistChildren ?? {}).length
      const [cls, zh, en] = matter.pendingQuestion ? ['warn', '❓ 待你回答', '❓ Awaiting answer'] : (MATTER_HOVER_STATUS[matter.status] ?? ['', '◉ 执行中', '◉ Active'])
      return ce('div', { className: 'dsha-seat-hover', 'data-testid': `dsha-matter-hover-${matter.matterId}` },
        ce('div', { className: 'dsha-cab-row' }, smTag(tr('专项跟进', 'Matter', lang)), smTag(tr(zh, en, lang), cls),
          linked > 0 ? smTxt(tr(`${String(linked)} 位幕僚协同`, `${String(linked)} specialist(s)`, lang)) : null,
          matter.deliverableDirs.length > 0 ? smTxt(tr(`${String(matter.deliverableDirs.length)} 份交付物`, `${String(matter.deliverableDirs.length)} file(s)`, lang)) : null),
        matter.summary ? ce('div', undefined, matter.summary) : null,
        isMatterUnread(matter) ? ce('div', { style: { fontSize: '11px', color: 'var(--dsha-accent)' } }, tr('✉ 有新回复，点开专事即清零', '✉ New reply — open the thread to clear', lang)) : null)
    }
    const nextSched = state.schedulesBySeat[seat.id]?.[0], running = isSeatRunning(state, seat.id)
    return ce('div', { className: 'dsha-seat-hover', 'data-testid': `dsha-seat-hover-${seat.id}` },
      ce('div', { className: 'dsha-cab-row' }, smTag(tierLabel(seat.preset, lang)), running ? smTag(tr('● 执行中', '● RUN', lang), 'ok') : null, seat.disabled ? smTag(tr('已停用', 'Disabled', lang), 'warn') : null, smTxt(clearanceLabel(seat.clearance, lang)), seat.authorizedDirs.length > 0 ? smTxt(tr(`授权 ${String(seat.authorizedDirs.length)} 目录`, `${String(seat.authorizedDirs.length)} dirs`, lang)) : null),
      ce('div', undefined, seat.roleSummary),
      nextSched === undefined ? null : ce('div', { style: { fontSize: '11px', color: 'var(--dsha-accent)' } }, tr(`下次日程：${nextSched.title}`, `Next: ${nextSched.title}`, lang), nextSched.scheduledAt ? ` · ${nextSched.scheduledAt}` : ''))
  }
}

function menuActionBtn(store: CabinetClientStore, busy: boolean, setBusy: (b: boolean) => void, setMenuOpen: (o: boolean) => void, testId: string, runAction: () => Promise<void>, ...children: unknown[]): ReturnType<typeof ce> {
  return ce('button', { type: 'button', role: 'menuitem', disabled: busy, className: 'dsha-menu-btn', 'data-testid': testId, onClick: () => { if (busy) return; setBusy(true); setMenuOpen(false); void runAction().catch((err: unknown) => { store.setError(err instanceof Error ? err.message : String(err)) }).finally(() => setBusy(false)) } }, ...(children as never[]))
}

export function createCloseMatterMenuItem(store: CabinetClientStore, openSession: (sid: string) => void): (props: { readonly sessionId: string; readonly useMenuOpenState: () => readonly [boolean, (open: boolean) => void] }) => ReturnType<typeof ce> | null {
  return function CloseMatterMenuItem({ sessionId, useMenuOpenState }) {
    const lang = useProductLang(), { useState } = reactSurface(), [busy, setBusy] = useState(false), [, setMenuOpen] = useMenuOpenState(), state = useCabinetState(store), matter = findMatterBySession(state, sessionId), primary = findPrimarySeat(state)
    return matter === undefined || matter.status === 'archived' ? null : menuActionBtn(store, busy, setBusy, setMenuOpen, `dsha-menu-close-matter-${matter.matterId}`, () => store.closeMatter(matter.matterId).then(() => { if (primary?.currentSessionId) openSession(primary.currentSessionId) }), tr('✓ 结案沉淀并归档', '✓ Close, consolidate & archive', lang))
  }
}

export function createRotateMenuItem(store: CabinetClientStore, openSession: (sid: string) => void): (props: { readonly sessionId: string; readonly useMenuOpenState: () => readonly [boolean, (open: boolean) => void] }) => ReturnType<typeof ce> | null {
  return function RotateSeatMenuItem({ sessionId, useMenuOpenState }) {
    const lang = useProductLang(), { useState } = reactSurface(), [busy, setBusy] = useState(false), [, setMenuOpen] = useMenuOpenState(), seat = findSeatBySession(useCabinetState(store), sessionId)
    return seat === undefined ? null : menuActionBtn(store, busy, setBusy, setMenuOpen, `dsha-menu-rotate-${seat.id}`, () => store.mutateSeat({ action: 'rotate', seatId: seat.id }).then(res => { const nextId = (res.outcome as { newSessionId?: string } | undefined)?.newSessionId; if (typeof nextId === 'string' && nextId !== '') openSession(nextId) }), svgBox(14, '0 0 16 16', {}, ce('path', { d: 'M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.6h-2.6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' })), tr('开启新篇章（轮转会话并迁日程）', 'Start new chapter (rotate & migrate schedules)', lang))
  }
}

type StarterTuple = readonly [zhKicker: string, enKicker: string, zhTitle: string, enTitle: string, zhDetail: string, enDetail: string, zhPrompt: string, enPrompt: string, autoSend?: boolean, deep?: boolean]
const HERO_STARTERS: readonly StarterTuple[] = [
  ['深度思考', 'Deep think', '深想拆解难题', 'Deep analysis', '切换高思考深度，先拆核心矛盾', 'Switch to Deep mode & structure trade-offs', '帮我深度拆解一下：', 'Please deeply analyze: ', false, true],
  ['多事分办', 'Multi-matter', '同时交办多件事', 'Delegate multiple matters', '一次交代多件无关事项，自动分窗并行推进', 'Hand off unrelated matters into isolated threads', '帮我同时推进这几件事，按独立事项分别建窗并派对应幕僚处理：\n1. ', 'Please open separate isolated Matter threads for these tasks:\n1. ', false, false],
  ['定时与例行', 'Schedules', '常规流程与定时', 'Routines & schedules', '查看或一键试跑晨报、周复盘与收件箱例行', 'List or run standing routines & schedules', '/routine', '/routine', true, false],
]
/** BUG-113: preset-shaped first tasks for a blank specialist session so the first click teaches what this seat is for. */
const SPECIALIST_STARTERS: Readonly<Record<string, readonly StarterTuple[]>> = {
  'cabinet-external': [
    ['公开调研', 'Web research', '帮我查清一个外部问题', 'Research an outside question', '公开信息检索 + 来源标注 + 结论摘要', 'Public sources, citations, and a conclusion', '请帮我调研这个问题的公开资料，给出带来源链接的结论摘要：', 'Research this question from public sources and give me a cited summary: '],
    ['方案对比', 'Comparison', '对比两三个可选方案', 'Compare shortlisted options', '列出维度、优劣势与推荐项', 'Criteria, trade-offs, and a recommendation', '请对比这几个可选方案，按维度列出优劣势并给出推荐：', 'Compare these options by criteria and recommend one: '],
    ['事实核对', 'Fact-check', '核对我手头这些说法', 'Fact-check claims I have', '逐条标注可信 / 存疑 / 无法证实', 'Mark each claim verified, doubtful, or unverifiable', '请核对我下面这些说法，逐条标注可信度与来源：', 'Verify these claims and mark each with a confidence and source: '],
  ],
  'cabinet-sealed': [
    ['数字复算', 'Arithmetic', '帮我复算一组数字', 'Recompute a set of numbers', '离线确定性测算，不联网', 'Deterministic offline arithmetic', '请用离线测算复算这组数字，并指出与我的口径是否一致：', 'Recompute these numbers offline and tell me whether they match my figures: '],
    ['口径核验', 'Verification', '核验一份表格或方案', 'Verify a sheet or plan', '金额一致性、引用、结构与口径', 'Totals, citations, structure, and definitions', '请核验工作台里这份交付文档的口径一致性：', 'Verify the internal consistency of this deliverable: '],
    ['预算测算', 'Sensitivity', '做一版预算敏感性测算', 'Model budget sensitivity', '按三档假设给出结果区间', 'Range under three assumption tiers', '请基于这几项假设做一版预算敏感性测算，给出三档结果：', 'Model budget sensitivity under three assumption tiers: '],
  ],
  'cabinet-general': [
    ['决策备忘', 'Decision memo', '立一份决策备忘', 'Draft a decision memo', '结论、依据、代价、下一步', 'Conclusion, evidence, cost, next step', '请就这件事写一份决策备忘，包含结论、依据、代价与下一步：', 'Draft a decision memo for this: conclusion, evidence, cost, next step: '],
    ['步骤拆解', 'Step breakdown', '把一件事拆成可执行步骤', 'Break one job into steps', '排序、负责人、时间点与验收', 'Ordering, owner, timing, acceptance', '请把这件事拆成可执行步骤，标明顺序、负责人与验收标准：', 'Break this into executable steps with ordering, owners, and acceptance: '],
    ['风险排查', 'Risk review', '挑出方案里的风险', 'Surface the risks', '最坏情况、触发条件与兜底', 'Worst case, triggers, and fallbacks', '请挑出这个方案的主要风险，说明触发条件与兜底动作：', 'Surface the main risks with triggers and fallbacks: '],
  ],
}
const PRESET_PROMPTS = new Set([...HERO_STARTERS, ...Object.values(SPECIALIST_STARTERS).flat()].flatMap(([, , , , , , z, e]) => [z.trim(), e.trim()]))
const hasCabAlert = (s: ReturnType<CabinetClientStore['getSnapshot']>): boolean => s.conflicts.some(c => c.status === 'pending') || (s.activeDispatches ?? []).some(isDispatchAlert)
const heroCard = (key: string, testId: string, pri: boolean, title: string, kicker: string, heading: string, detail: string, onClick: () => void) =>
  ce('button', { key, type: 'button', className: `dsha-hero-card dsha-hero-starter${pri ? ' pri' : ''}`, 'data-testid': testId, title, onClick },
    ce('span', { className: 'dsha-hero-card-k' }, kicker), ce('span', { className: 'dsha-hero-card-t' }, heading), ce('span', { className: 'dsha-hero-card-d' }, detail))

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
    const heroShell = (lead: ReturnType<typeof ce>, backText: string | undefined, ...tail: Array<ReturnType<typeof ce> | null>) =>
      ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' }, ce('div', { className: 'dsha-hero-row' }, lead, backText !== undefined ? backBtn(backText) : null, cabBtn), ...tail)
    const matter = findMatterBySession(state, activeSid), isTopic = isPrimaryTopicSession(state, activeSid)
    if (seat === undefined) {
      if (primary?.currentSessionId === undefined) return null
      if (matter !== undefined) {
        // BUG-107 & BUG-111: persistent identity anchor consuming shared matterView.
        const mv = matterView(matter, lang), dlvTxt = mv.deliverableDirs.length > 0 ? tr(`${String(mv.deliverableDirs.length)} 份成果`, `${String(mv.deliverableDirs.length)} file(s)`, lang) : tr('尚无成果', 'No deliverables yet', lang)
        return heroShell(
          ce('span', { className: 'dsha-hero-seat', 'data-testid': 'dsha-hero-matter' },
            NStateDot({ state: mv.awaiting ? 'warning' : matter.status === 'active' ? 'ongoing' : 'done', size: 8 }),
            ce('strong', undefined, matter.title),
            ce('span', { className: `dsha-cab-tag ${mv.cls}`, 'data-testid': 'dsha-hero-matter-status' }, mv.label),
            ce('span', { className: 'dsha-hero-role' }, tr(`· ${dlvTxt} · 仅针对此事讨论与交付`, `· ${dlvTxt} · scoped to this matter`, lang))),
          tr(`← ${primary.displayName}`, `← ${primary.displayName}`, lang))
      }
      if (isTopic) return heroShell(ce('span', { className: 'dsha-hero-seat', 'data-testid': 'dsha-hero-topic' }, ce('strong', undefined, `${primary.displayName} · ${tr('分话题', 'Topic', lang)}`), ce('span', { className: 'dsha-hero-role' }, tr('· 共享你的偏好与幕僚团', '· Shares your preferences & team', lang))), tr(`← ${primary.displayName}`, `← ${primary.displayName}`, lang))
      return heroShell(ce('span', { className: 'dsha-hero-seat muted', 'data-testid': 'dsha-hero-unbound' }, tr('临时对话 · 不写入长期记忆', 'Temporary chat · does not update memory', lang)), tr(`← ${primary.displayName}`, `← ${primary.displayName}`, lang))
    }
    if (seat.disabled === true) return null
    const isPrimary = primary?.id === seat.id, arr = state.inboxArrivals?.[0]
    const chip = ce('span', { className: 'dsha-hero-seat', 'data-testid': 'dsha-hero-seat', title: seat.roleSummary }, ce('span', { className: 'dsha-seat-dot', style: { background: seat.color || 'var(--dsha-accent)' } }, seatBadge(seat.badge, seat.displayName)), ce('strong', undefined, seat.displayName), isPrimary ? null : ce('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary)' } }, clearanceLabel(seat.clearance, lang)), ce('span', { className: 'dsha-hero-role' }, isPrimary ? tr('· 随时吩咐，复杂事项自动分项跟进', '· Ask anything; heavy tasks run in parallel', lang) : `· ${seat.roleSummary}`))
    if (!isPrimary) {
      const sealMsg = seat.preset === 'cabinet-sealed' ? tr('离线核算 · 无法联网，仅读取工作台与显式授权目录并做确定性复算', 'Offline sealed tier · no web access; reads desk & authorized folders only', lang)
        : seat.preset === 'cabinet-external' ? tr('公网查证 · 可检索公开资料，不接触内部机密目录', 'Public web research · searches public web; blocked from confidential folders', lang) : tr('1 对 1 专项沟通', 'Dedicated 1-on-1 advisor chat', lang)
      return heroShell(chip, tr(`← ${primary?.displayName ?? ''}`, `← ${primary?.displayName ?? ''}`, lang),
        ce('div', { className: 'dsha-seal-banner', 'data-testid': 'dsha-specialist-boundary' }, sealMsg),
        // BUG-113: a first-time blank specialist explains itself and offers task-shaped entrances.
        state.seatBlankById?.[seat.id] === true ? ce('div', { className: 'dsha-hero-cards', 'data-testid': 'dsha-specialist-onboarding' },
          // BUG-130: the explainer spans the whole row in the 3-column grid.
          ce('div', { className: 'dsha-seal-banner dsha-specialist-intro', 'data-testid': 'dsha-specialist-intro' },
            ce('strong', undefined, tr(`${seat.displayName} 还没接到过任务`, `${seat.displayName} has no work yet`, lang)),
            ce('div', undefined, tr(`这里是 ${seat.displayName} 的 1 对 1 专属对话：${withoutTrailingStop(seat.roleSummary ?? tr('专职处理分配到的活', 'Handles assigned work', lang))}。现在空白，是因为还没有人交办；你在这里说的话只有它读得到，${primary?.displayName ?? ''} 在主理人对话里也能把活派过来。`, `This is ${seat.displayName}'s dedicated 1-on-1 chat: ${withoutTrailingStop(seat.roleSummary ?? 'handles assigned work')}. It is empty because nothing has been assigned yet — anything you say here stays in this thread, and ${primary?.displayName ?? 'the assistant'} can also assign work from the home chat.`, lang))),
          ...((SPECIALIST_STARTERS[seat.preset] ?? SPECIALIST_STARTERS['cabinet-general'])!).map(([zk, ek, zT, eT, zD, eD, zP, eP], index) =>
            heroCard(String(index), `dsha-specialist-starter-${String(index)}`, false, tr('点击填入并聚焦输入框', 'Click to prefill and focus', lang), tr(zk, ek, lang), tr(zT, eT, lang), tr(zD, eD, lang), () => trigger(tr(zP, eP, lang), false)))) : null)
    }
    const starters = arr !== undefined ? HERO_STARTERS.slice(0, 2) : HERO_STARTERS
    return ce('div', { className: 'dsha-hero-wrap', 'data-testid': 'dsha-hero-wrap' },
      ce('div', { className: 'dsha-hero-row' }, chip, cabBtn),
      ce('div', { className: 'dsha-hero-cards', 'data-testid': 'dsha-hero-starters-row' },
        ...starters.map(([zk, ek, zL, eL, zD, eD, zP, eP, send = false, deep = false], i) =>
          heroCard(String(i), `dsha-hero-starter-${String(i)}`, send, send ? tr('点击立即发送开场白', 'Click to send immediately', lang) : tr('点击填入并聚焦输入框', 'Click to prefill and focus', lang), tr(zk, ek, lang), tr(zL, eL, lang), tr(zD, eD, lang), () => trigger(tr(zP, eP, lang), send, deep))),
        arr === undefined ? null : heroCard('inb', 'dsha-hero-inbox', true, arr.fileName, tr('桌面收件箱', 'Inbox file', lang), `📥 ${arr.fileName}`, tr('交给幕僚团并行拆解', 'Analyze with team', lang), () => trigger(tr(`帮我拆解桌台 inbox 新文件：${arr.relativePath}`, `Analyze new desk inbox file: ${arr.relativePath}`, lang), true))))
  }
}

/** BUG-130: seed role summaries already end with a full stop; trim before joining. */
const withoutTrailingStop = (text: string): string => text.replace(/[。．.!！?？\s]+$/u, '')
export function createMatterHeaderBack(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetMatterHeaderBack({ sessionId }) {
    const lang = useProductLang(), state = useCabinetState(store), activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot(), primary = findPrimarySeat(state)
    if (primary?.currentSessionId === undefined || activeSid === undefined || activeSid === primary.currentSessionId) return null
    const label = tr(`← ${primary.displayName}`, `← ${primary.displayName}`, lang)
    return NButton({ variant: 'outline', size: 'sm', className: 'dsha-matter-back', 'data-testid': 'dsha-header-back-primary', title: label, onClick: () => safeOpenSession(ctx, primary.currentSessionId!, lang), children: ce('span', { 'data-short': tr('返回', 'Back', lang) }, '← ', ce('span', { className: 'dsha-back-name' }, primary.displayName)) })
  }
}

function syncSurfaceDataset(state: ReturnType<CabinetClientStore['getSnapshot']>, activeSid: string | undefined): void {
  if (typeof document === 'undefined') return
  const primary = findPrimarySeat(state), seat = activeSid ? findSeatBySession(state, activeSid) : undefined, matter = findMatterBySession(state, activeSid)
  document.documentElement.dataset.dshaSurface = matter !== undefined ? 'matter' : seat !== undefined && seat.id !== primary?.id ? 'specialist' : 'lobby'
}

export function createHeaderUtility(ctx: ClientContext, store: CabinetClientStore): (props: { readonly sessionId?: string }) => ReturnType<typeof ce> | null {
  return function CabinetHeaderUtility({ sessionId }) {
    const lang = useProductLang(), { useEffect, useState } = reactSurface(), [archiving, setArchiving] = useState(false)
    const state = useCabinetState(store), activeSid = sessionId ?? ctx.sidebarRight?.mounted?.getSnapshot()
    useEffect(() => { store.probeUnknownSession(activeSid) }, [activeSid, state.ready])
    const seat = activeSid ? findSeatBySession(state, activeSid) : undefined, primary = findPrimarySeat(state)
    const matter = findMatterBySession(state, activeSid), isTopic = isPrimaryTopicSession(state, activeSid)
    useEffect(() => { syncSurfaceDataset(state, activeSid) }, [matter !== undefined, seat?.id, primary?.id, activeSid])

    const specialists = state.manifest.seats.filter(s => s.disabled !== true && s.id !== primary?.id)
    const pendingConflicts = state.conflicts.filter(c => c.status === 'pending').length
    const pendingProposals = (state.memoryProposals ?? []).filter(p => p.status === 'pending').length
    const dispatches = state.activeDispatches ?? []
    const waitingCount = dispatches.filter(isDispatchAlert).length
    const runningCount = dispatches.filter(isDispatchRunning).length
    const awaitingTotals = lobbyAwaitingTotals(state.matters)
    const topWaitingMatter = (state.matters ?? []).find(m => m.status !== 'archived' && matterView(m, lang).awaiting)
    const nonMatterAlerts = pendingConflicts + pendingProposals + waitingCount
    const dot = nonMatterAlerts > 0 ? ce('span', { className: 'dsha-util-dot', 'data-testid': 'dsha-header-alert-dot' }) : null
    const isPrimaryMain = primary?.currentSessionId !== undefined && activeSid === primary.currentSessionId

    const collapsedPill = (count: number, target?: NonNullable<typeof state.matters>[number]) => count > 0 && target !== undefined
      ? ce('button', { type: 'button', className: 'dsha-util-pill warn dsha-collapsed-alert', 'data-testid': 'dsha-header-collapsed-alert', title: tr(`${String(count)} 件其他事项等你拍板 · 点击前往`, `${String(count)} matter(s) awaiting you · Click to open`, lang), 'aria-label': tr(`${String(count)} 件其他事项等你拍板`, `${String(count)} matter(s) awaiting you`, lang), onClick: () => { safeOpenSession(ctx, target.sessionId, lang); void store.markMatterSeen(target.matterId).catch(() => {}) } },
        NStateDot({ state: 'warning', size: 7 }), ce('span', undefined, String(count), ce('span', { className: 'dsha-alert-suffix' }, tr(' 件等你拍板', ' awaiting you', lang)), ce('span', { className: 'dsha-alert-short' }, tr(' 待拍板', ' due', lang))))
      : null

    if (!isPrimaryMain && primary?.currentSessionId !== undefined) {
      const mv = matter !== undefined ? matterView(matter, lang) : undefined, otherWaiting = (state.matters ?? []).filter(m => m.status !== 'archived' && m.matterId !== matter?.matterId && matterView(m, lang).awaiting)
      const onArchive = (): void => { if (matter === undefined || archiving) return; setArchiving(true); void archiveMatterWithToast(ctx, store, matter, lang, true).finally(() => setArchiving(false)) }
      const openMatterPending = (): void => { if (typeof document === 'undefined' || matter === undefined) return; const el = [...document.querySelectorAll('[data-conversation-tabs] [role="tab"], [role="tab"]')].find(t => (t.textContent ?? '').includes('进展与成果') || (t.textContent ?? '').includes('Progress')) as HTMLElement | undefined; el?.click(); setTimeout(() => { document.querySelector(`[data-testid="dsha-view-pending-${matter.matterId}"]`)?.scrollIntoView?.({ block: 'nearest' }) }, 40) }
      return ce('span', { className: 'dsha-header-utils' }, collapsedPill(otherWaiting.length, otherWaiting[0]),
        matter !== undefined && mv !== undefined ? (mv.pendingCount > 0 ? ce('button', { type: 'button', className: `dsha-cab-tag dsha-header-matter-tag ${mv.cls}`, 'data-testid': 'dsha-header-matter-tag', title: tr('点击查看并答复待拍板项', 'Click to review pending items', lang), onClick: openMatterPending }, mv.label) : ce('span', { className: `dsha-cab-tag dsha-header-matter-tag ${mv.cls}`, 'data-testid': 'dsha-header-matter-tag' }, mv.label)) : seat === undefined && !isTopic ? ce('span', { className: 'dsha-cab-tag', 'data-testid': 'dsha-header-ephemeral-tag' }, tr('临时对话', 'Temporary', lang)) : null,
        matter !== undefined && matter.status !== 'archived' ? NButton({ variant: 'outline', size: 'sm', className: 'dsha-matter-archive', disabled: archiving, 'data-testid': 'dsha-header-archive-matter', onClick: onArchive, children: ce('span', undefined, '✓ ', ce('span', { className: 'dsha-arch-verb' }, tr('办完', '', lang)), tr('归档', 'Archive', lang)) }) : null)
    }

    // Lobby header: single-point alerting — stays calm while sidebar Action Board is open;
    // reveals compact waiting pill ONLY when the left sidebar is collapsed (`[data-sidebar-collapsed]`).
    const liveLabel = runningCount > 0 ? tr(`${String(runningCount)} 位幕僚办理中`, `${String(runningCount)} working`, lang) : nonMatterAlerts > 0 ? tr(`${String(nonMatterAlerts)} 项待确认`, `${String(nonMatterAlerts)} needs review`, lang) : tr(`幕僚 · ${String(specialists.length)} 位待命`, `Team · ${String(specialists.length)} ready`, lang)
    const targetPanelId = waitingCount === 0 && (pendingConflicts > 0 || pendingProposals > 0) ? CABINET_MEMORY_PANEL_ID : CABINET_PANEL_ID
    return ce('span', { className: 'dsha-header-utils' }, collapsedPill(awaitingTotals.matters, topWaitingMatter), ce('button', { type: 'button', className: `dsha-util-pill${nonMatterAlerts > 0 ? ' warn' : ''}`, 'data-testid': 'dsha-header-cabinet-btn', onClick: () => ctx.layout?.selectPanel(targetPanelId) }, dot, liveLabel))
  }
}

export function registerSidebarSlots(ctx: ClientContext, store: CabinetClientStore): void {
  const openSession = (sid: string): void => { ctx.uiWorkspace?.openSession(sid) }
  ctx.effect(() => {
    const sync = (): void => { syncSurfaceDataset(store.getSnapshot(), ctx.sidebarRight?.mounted?.getSnapshot()) }
    sync()
    const u1 = store.subscribe(sync), u2 = ctx.sidebarRight?.mounted?.subscribe?.(sync)
    return () => { u1(); u2?.(); if (typeof document !== 'undefined') delete document.documentElement.dataset.dshaSurface }
  }, 'cabinet-client: surface dataset owner')
  const defs: ReadonlyArray<readonly [name: string, id: string, order: number, comp: unknown]> = [
    ['sidebar.session.row.leading', 'dsh-smart-assistant.seat-leading', 10, createSeatLeading(store)],
    ['sidebar.session.row.hover', 'dsh-smart-assistant.seat-hover', 10, createSeatHover(store)],
    ['sidebar.workspaces.session.menu.item', 'dsh-smart-assistant.close-matter', 340, createCloseMatterMenuItem(store, openSession)],
    ['sidebar.workspaces.session.menu.item', 'dsh-smart-assistant.rotate-seat', 350, createRotateMenuItem(store, openSession)],
    ['conversation.hero.options', 'dsh-smart-assistant.hero-seat', 10, createHeroSeatChip(ctx, store)],
    ['conversation.session.header.actions', 'dsh-smart-assistant.matter-back', -15, createMatterHeaderBack(ctx, store)],
    ['conversation.session.header.utilities', 'dsh-smart-assistant.header-cabinet', 30, createHeaderUtility(ctx, store)],
  ]
  injectSlots(ctx, 'cabinet-client: sidebar slots', slots => defs.map(([name, id, order, comp]) => slots.inject(name, () => slots.register({ name, id, order }, comp as never))))
}
