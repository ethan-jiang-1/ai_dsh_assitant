/** V6 Slice 2 native client growth slots (`conversation.chat.turnTail` + `deliverables.file.actions`). */
import type { GrowthProposalRecord } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { useCabinetState } from './api'
import { injectSlots } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, tr, useProductLang } from './chrome/i18n'
import { NButton, NIcon, NTag, showCabinetToast } from './chrome/primitives'
import { createElement as ce, reactSurface } from './chrome/runtime'

interface TurnGrowthScan { readonly proposalIds: readonly string[]; readonly skills: readonly string[]; readonly kbDocs: readonly string[] }
const parseObj = (raw: string): Record<string, unknown> | undefined => { try { const v = JSON.parse(raw) as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined } catch { return undefined } }
const resultText = (root: Record<string, unknown>): string => {
  const c = ((root.result ?? root) as { readonly content?: ReadonlyArray<{ readonly type?: string; readonly text?: string }> }).content
  return Array.isArray(c) ? c.map(b => (b.type === 'text' ? (b.text ?? '') : '')).join('\n') : ''
}

function scanTurnGrowth(snap: unknown, turnNum: number): TurnGrowthScan {
  const s = snap as { readonly locations?: { readonly getTurn?: (t: number) => readonly string[] | undefined }; readonly nodes?: { readonly get?: (k: string) => { readonly kind?: string; readonly data?: { readonly root?: Record<string, unknown> } } | undefined } } | undefined
  const proposalIds: string[] = [], skills = new Set<string>(), kbDocs = new Set<string>()
  for (const k of s?.locations?.getTurn?.(turnNum) ?? []) {
    const node = s?.nodes?.get?.(k), root = (node?.kind === 'tool-call' || node?.kind === 'tool') ? node.data?.root : undefined
    if (!root) continue
    const call = root.call as { name?: string; arguments?: string } | undefined
    const name = String(root.name ?? call?.name ?? ''), text = resultText(root)
    if (name === 'propose_skill' || name === 'ingest_knowledge') {
      const id = parseObj(text)?.proposalId
      if (typeof id === 'string' && !proposalIds.includes(id)) proposalIds.push(id)
    } else if (name === 'skill') {
      const n = parseObj(String(call?.arguments ?? root.arguments ?? ''))?.name
      if (typeof n === 'string' && n.trim() !== '') skills.add(n.trim())
    } else if (name === 'kb_search') {
      for (const m of text.matchAll(/^- \[([^\]]+)\]\s+([^:\n]+):L\d+/gmu)) kbDocs.add(`${m[1]}:${m[2]}`)
    }
  }
  return { proposalIds, skills: [...skills], kbDocs: [...kbDocs] }
}

function GrowthProposalCard({ store, proposal }: { readonly store: CabinetClientStore; readonly proposal: GrowthProposalRecord }) {
  const lang = useProductLang(), t = (z: string, e: string): string => tr(z, e, lang), { useState } = reactSurface()
  const [bodyDraft, setBodyDraft] = useState(proposal.skillBody ?? ''), [busy, setBusy] = useState(false)
  const act = (decision: 'confirm' | 'dismiss' | 'revert'): void => {
    if (busy) return; setBusy(true)
    const edits = proposal.kind === 'skill' && decision === 'confirm' && bodyDraft !== (proposal.skillBody ?? '') ? { body: bodyDraft } : undefined
    void store.growthOp({ action: 'resolve', id: proposal.id, decision, ...(edits ? { edits } : {}) }).then(
      () => showCabinetToast(decision === 'confirm' ? t('已生效（下一轮热加载）', 'Applied (hot-reloaded next turn)') : decision === 'revert' ? t('已撤回', 'Reverted') : t('已忽略', 'Dismissed'), { tone: 'success' }),
      (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning' }),
    ).finally(() => setBusy(false))
  }
  const pending = proposal.status === 'pending'
  return ce('div', { className: 'dsha-cab-card', 'data-testid': `dsha-growth-card-${proposal.id}` },
    ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'space-between', alignItems: 'center' } },
      ce('strong', undefined, proposal.kind === 'skill' ? t(`✨ 新打法草案：${proposal.title}`, `✨ Skill draft: ${proposal.title}`) : t(`📚 资料入库：${proposal.title}`, `📚 KB ingest: ${proposal.title}`)),
      NTag({ tone: pending ? 'warning' : 'success', children: pending ? t('待你确认', 'Pending') : t('已生效', 'Applied') })),
    ce('div', { className: 'dsha-view-muted' }, proposal.summary),
    proposal.untrustedContext ? NTag({ tone: 'warning', children: t('含外源上下文 · 须人工确认', 'Untrusted context · confirm required') }) : null,
    pending && proposal.kind === 'skill' && proposal.skillBody ? ce('textarea', { className: 'dsha-cab-ta', value: bodyDraft, onChange: (e: { target: { value: string } }) => setBodyDraft(e.target.value) }) : null,
    ce('div', { className: 'dsha-cab-row' },
      pending ? NButton({ variant: 'primary', size: 'sm', disabled: busy, 'data-testid': `dsha-growth-confirm-${proposal.id}`, onClick: () => act('confirm'), children: proposal.kind === 'skill' ? t('批准并生效', 'Approve & apply') : t('确认存入', 'Confirm ingest') }) : null,
      pending ? NButton({ variant: 'ghost', size: 'sm', disabled: busy, onClick: () => act('dismiss'), children: t('忽略', 'Dismiss') }) : null,
      proposal.status === 'applied' && proposal.kind === 'skill' ? NButton({ variant: 'outline', size: 'sm', disabled: busy, onClick: () => act('revert'), children: t('撤回', 'Revert') }) : null))
}

export function createGrowthTurnTail(store: CabinetClientStore): (props: { readonly turn?: number | { readonly turn?: number }; readonly useChat?: <T>(sel: (snap: unknown) => T) => T }) => ReturnType<typeof ce> | null {
  return function CabinetGrowthTurnTail({ turn, useChat }) {
    const lang = useProductLang(), t = (z: string, e: string): string => tr(z, e, lang), { useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [openKey, setOpenKey] = useState<string | undefined>(), cacheRef = useRef<{ sig: string; scan: TurnGrowthScan }>({ sig: '', scan: { proposalIds: [], skills: [], kbDocs: [] } })
    const turnNum = typeof turn === 'number' ? turn : turn?.turn
    const scan: TurnGrowthScan = useChat && typeof turnNum === 'number' ? useChat((snap: unknown) => {
      const next = scanTurnGrowth(snap, turnNum), sig = `${next.proposalIds.join(',')}|${next.skills.join(',')}|${next.kbDocs.join(',')}`
      if (sig === cacheRef.current.sig) return cacheRef.current.scan
      return (cacheRef.current = { sig, scan: next }).scan
    }) : cacheRef.current.scan
    const map = new Map((state.growthProposals ?? []).map(p => [p.id, p]))
    const cards = scan.proposalIds.map(id => map.get(id)).filter((p): p is GrowthProposalRecord => p !== undefined && (p.status === 'pending' || p.status === 'applied'))
    if (cards.length === 0 && scan.skills.length === 0 && scan.kbDocs.length === 0) return null
    const sendNeg = (kind: 'skills' | 'knowledge', key: string): void => {
      void store.growthOp({ action: 'feedback', kind, key }).then(
        () => { setOpenKey(undefined); showCabinetToast(t('已记入负反馈，后续自动降低该项权重', 'Feedback recorded'), { tone: 'success' }) },
        (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning' }),
      )
    }
    return ce('div', { className: 'dsha-turn-growth', 'data-testid': 'dsha-turn-growth' },
      ...cards.map(p => ce(GrowthProposalCard, { key: p.id, store, proposal: p })),
      (scan.skills.length > 0 || scan.kbDocs.length > 0) ? ce('div', { className: 'dsha-attr-bar', 'data-testid': 'dsha-turn-attribution' },
        ce('span', { className: 'dsha-view-muted' }, t('本轮调用：', 'Used this turn:')),
        ...scan.skills.map(sk => ce('button', { key: `s:${sk}`, type: 'button', className: 'dsha-attr-pill', onClick: () => setOpenKey(openKey === `s:${sk}` ? undefined : `s:${sk}`) }, `✨ ${sk}`)),
        ...scan.kbDocs.map(doc => ce('button', { key: `k:${doc}`, type: 'button', className: 'dsha-attr-pill', onClick: () => setOpenKey(openKey === `k:${doc}` ? undefined : `k:${doc}`) }, `📚 ${doc}`)),
        openKey ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', onClick: () => sendNeg(openKey.startsWith('s:') ? 'skills' : 'knowledge', openKey.slice(2)) }, t('这次不该用', 'Not helpful')) : null) : null)
  }
}

export function createDeliverableGrowthAction(store: CabinetClientStore): (props: { readonly actionUrl?: string }) => ReturnType<typeof ce> | null {
  return function CabinetDeliverableGrowthAction({ actionUrl }) {
    const lang = useProductLang(), t = (z: string, e: string): string => tr(z, e, lang), { useState } = reactSurface(), [busy, setBusy] = useState(false)
    if (typeof actionUrl !== 'string' || actionUrl.trim() === '') return null
    const run = (action: 'ingest-deliverable' | 'distill-deliverable'): void => {
      if (busy) return; setBusy(true)
      void store.growthOp({ action, actionUrl }).then(
        () => showCabinetToast(action === 'ingest-deliverable' ? t('已收入资料库并可即时检索', 'Saved to Knowledge Base') : t('已生成打法草案，请在下方确认', 'Skill draft queued for review'), { tone: 'success' }),
        (e: unknown) => showCabinetToast(fmtErr(e, lang), { tone: 'warning' }),
      ).finally(() => setBusy(false))
    }
    return ce('span', { className: 'dsha-cab-row', 'data-testid': 'dsha-deliv-growth-actions' },
      NButton({ variant: 'ghost', size: 'sm', disabled: busy, icon: NIcon('DeliverDoc', 12), onClick: () => run('ingest-deliverable'), children: t('收入资料库', 'Save to KB') }),
      NButton({ variant: 'ghost', size: 'sm', disabled: busy, icon: NIcon('Think', 12), onClick: () => run('distill-deliverable'), children: t('沉淀打法', 'Distill skill') }))
  }
}

export function registerGrowthSlots(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: growth slots', slots => [
    slots.inject('conversation.chat.turnTail', () => slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-smart-assistant.growth-turn-tail', order: 18 }, createGrowthTurnTail(store) as never)),
    slots.inject('deliverables.file.actions', () => slots.register({ name: 'deliverables.file.actions', id: 'dsh-smart-assistant.deliv-growth', order: 20 }, createDeliverableGrowthAction(store) as never)),
  ])
}
