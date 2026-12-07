/** V6 Slice 2 native client growth slots (`conversation.chat.turnTail` + `deliverables.file.actions`). */
import type { GrowthProposalRecord } from 'cabinet-core'
import type { CabinetClientStore } from './api'
import { useCabinetState } from './api'
import { injectSlots } from './chrome/cards'
import type { ClientContext } from './chrome/contracts'
import { fmtErr, useT } from './chrome/i18n'
import { NIcon, cabBetween as between, cabCard as card, cabMuted as muted, cabRow as row, onVal, smBtn, useBusyLock, st, nTag, tid, sc, toastOk, toastWarn } from './chrome/primitives'
import { createElement as ce, reactSurface, type El } from './chrome/runtime'

interface TurnGrowthScan { proposalIds: readonly string[]; skills: readonly string[]; kbDocs: readonly string[] }
const parseObj = (raw: string): Record<string, unknown> | undefined => { try { const v = JSON.parse(raw) as unknown
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined } catch { return undefined } }
const resultText = (root: Record<string, unknown>): string => {
  const c = ((root.result ?? root) as { content?: ReadonlyArray<{ type?: string; text?: string }> }).content
  return Array.isArray(c) ? c.map(b => (b.type === 'text' ? (b.text ?? '') : '')).join('\n') : ''
}

function scanTurnGrowth(snap: unknown, turnNum: number): TurnGrowthScan {
  const s = snap as { locations?: { getTurn?: (t: number) => readonly string[] | undefined }
    nodes?: { get?: (k: string) => { kind?: string
      data?: { root?: Record<string, unknown> } } | undefined } } | undefined
  const proposalIds: string[] = [], skills = new Set<string>(), kbDocs = new Set<string>()
  for (const k of s?.locations?.getTurn?.(turnNum) ?? []) {
    const node = s?.nodes?.get?.(k), root = (node?.kind === 'tool-call' || node?.kind === 'tool') ? node.data?.root : undefined
    if (!root) continue
    const call = root.call as { name?: string; argsRaw?: string; arguments?: string } | undefined
    const name = String(root.name ?? call?.name ?? ''), text = resultText(root)
    if (name === 'propose_skill' || name === 'ingest_knowledge') {
      const id = parseObj(text)?.proposalId
      if (typeof id === 'string' && !proposalIds.includes(id)) proposalIds.push(id)
    } else if (name === 'skill') {
      const n = parseObj(String(call?.argsRaw ?? root.argsRaw ?? call?.arguments ?? root.arguments ?? ''))?.name
      if (typeof n === 'string' && n.trim() !== '') skills.add(n.trim())
    } else if (name === 'kb_search') {
      for (const m of text.matchAll(/^- \[([^\]]+)\]\s+([^:\n]+):L\d+/gmu)) kbDocs.add(`${m[1]}:${m[2]}`)
    }
  }
  return { proposalIds, skills: [...skills], kbDocs: [...kbDocs] }
}

function GrowthProposalCard({ store, proposal }: { store: CabinetClientStore; proposal: GrowthProposalRecord }) {
  const [lang, t] = useT()
  const { useState } = reactSurface()
  const [bodyDraft, setBodyDraft] = useState(proposal.skillBody ?? '')
  const [busy, lock] = useBusyLock()
  const act = (decision: 'confirm' | 'dismiss' | 'revert'): void => {
    lock(() => {
      const edits = proposal.kind === 'skill' && decision === 'confirm' && bodyDraft !== (proposal.skillBody ?? '')
        ? { body: bodyDraft }
        : undefined
      return store.growthOp({ action: 'resolve', id: proposal.id, decision, ...(edits ? { edits } : {}) }).then(
        () => {
          toastOk(
            decision === 'confirm'
              ? t('已生效（下一轮热加载）', 'Applied (hot-reloaded next turn)')
              : decision === 'revert'
                ? t('已撤回', 'Reverted')
                : t('已忽略', 'Dismissed'),
          )
        },
        (e: unknown) => {
          toastWarn(fmtErr(e, lang))
        },
      )
    })
  }
  const pending = proposal.status === 'pending'
  return card([
    between([
      st(
        proposal.kind === 'skill'
          ? t(`✨ 新打法草案：${proposal.title}`, `✨ Skill draft: ${proposal.title}`)
          : t(`📚 资料入库：${proposal.title}`, `📚 KB ingest: ${proposal.title}`),
      ),
      nTag(pending ? 'warning' : 'success', pending ? t('待你确认', 'Pending') : t('已生效', 'Applied')),
    ]),
    muted(proposal.summary),
    proposal.untrustedContext ? nTag('warning', t('含外源上下文 · 须人工确认', 'Untrusted context · confirm required')) : null,
    pending && proposal.kind === 'skill' && proposal.skillBody
      ? ce('textarea', { className: 'dsha-cab-ta', value: bodyDraft, onChange: onVal(setBodyDraft) })
      : null,
    row([
      pending
        ? smBtn(
          'primary',
          proposal.kind === 'skill' ? t('批准并生效', 'Approve & apply') : t('确认存入', 'Confirm ingest'),
          () => { act('confirm') },
          tid(`dsha-growth-confirm-${proposal.id}`, { disabled: busy }),
        )
        : null,
      pending ? smBtn('ghost', t('忽略', 'Dismiss'), () => { act('dismiss') }, { disabled: busy }) : null,
      proposal.status === 'applied' && proposal.kind === 'skill'
        ? smBtn('outline', t('撤回', 'Revert'), () => { act('revert') }, { disabled: busy })
        : null,
    ]),
  ], tid(`dsha-growth-card-${proposal.id}`))
}

export function createGrowthTurnTail(
  store: CabinetClientStore,
): (props: { turn?: number | { turn?: number }; useChat?: <T>(sel: (snap: unknown) => T) => T }) => El | null {
  return function CabinetGrowthTurnTail({ turn, useChat }) {
    const [lang, t] = useT(), { useRef, useState } = reactSurface(), state = useCabinetState(store)
    const [openKey, setOpenKey] = useState<string>(), cacheRef = useRef<{ sig: string; scan: TurnGrowthScan }>({ sig: '', scan: { proposalIds: [], skills: [], kbDocs: [] } })
    const turnNum = typeof turn === 'number' ? turn : turn?.turn
    const scan: TurnGrowthScan = useChat && typeof turnNum === 'number' ? useChat((snap: unknown) => {
      const next = scanTurnGrowth(snap, turnNum), sig = `${next.proposalIds.join(',')}|${next.skills.join(',')}|${next.kbDocs.join(',')}`
      if (sig === cacheRef.current.sig) return cacheRef.current.scan
      return (cacheRef.current = { sig, scan: next }).scan
    }) : cacheRef.current.scan
    const map = new Map((state.growthProposals ?? []).map(p => [p.id, p]))
    const cards = scan.proposalIds.map(id => map.get(id)).filter((p): p is GrowthProposalRecord => p != null && (p.status === 'pending' || p.status === 'applied'))
    if (!cards.length && !scan.skills.length && !scan.kbDocs.length) return null
    const sendNeg = (kind: 'skills' | 'knowledge', key: string): void => {
      void store.growthOp({ action: 'feedback', kind, key }).then(
        () => { setOpenKey(undefined); toastOk(t('已记入负反馈', 'Feedback recorded')) },
        (e: unknown) =>{  toastWarn(fmtErr(e, lang)) },
      )
    }
    return ce('div', { className: 'dsha-turn-growth', 'data-testid': 'dsha-turn-growth' },
      ...cards.map(p => ce(GrowthProposalCard, { key: p.id, store, proposal: p })),
      (scan.skills.length > 0 || scan.kbDocs.length > 0) ? ce('div', { className: 'dsha-attr-bar', 'data-testid': 'dsha-turn-attribution' },
        sc('dsha-view-muted', t('本轮调用：', 'Used this turn:')),
        ...scan.skills.map(sk => ce('button', { key: `s:${sk}`, type: 'button', className: 'dsha-attr-pill', onClick: () =>{  setOpenKey(openKey === `s:${sk}` ? undefined : `s:${sk}`) } }, `✨ ${sk}`)),
        ...scan.kbDocs.map(doc => ce('button', { key: `k:${doc}`, type: 'button', className: 'dsha-attr-pill', onClick: () =>{  setOpenKey(openKey === `k:${doc}` ? undefined : `k:${doc}`) } }, `📚 ${doc}`)),
        openKey ? ce('button', { type: 'button', className: 'dsha-dock-btn ghost', onClick: () =>{  sendNeg(openKey.startsWith('s:') ? 'skills' : 'knowledge', openKey.slice(2)) } },
          t('这次不该用', 'Not helpful')) : null) : null)
  }
}

export function createDeliverableGrowthAction(store: CabinetClientStore): (props: { actionUrl?: string }) => El | null {
  return function CabinetDeliverableGrowthAction({ actionUrl }) {
    const [lang, t] = useT(), [busy, lock] = useBusyLock()
    if (typeof actionUrl !== 'string' || actionUrl.trim() === '') return null
    const run = (action: 'ingest-deliverable' | 'distill-deliverable'): void => {
      lock(() => store.growthOp({ action, actionUrl }).then(
        () => {
          toastOk(
            action === 'ingest-deliverable'
              ? t('已收入资料库并可即时检索', 'Saved to Knowledge Base')
              : t('已生成打法草案，请在下方确认', 'Skill draft queued for review'),
          )
        },
        (e: unknown) => {
          toastWarn(fmtErr(e, lang))
        },
      ))
    }
    return ce('span', { className: 'dsha-cab-row', 'data-testid': 'dsha-deliv-growth-actions' },
      smBtn('ghost', t('收入资料库', 'Save to KB'), () =>{  run('ingest-deliverable') }, { disabled: busy, icon: NIcon('DeliverDoc', 12) }),
      smBtn('ghost', t('沉淀打法', 'Distill skill'), () =>{  run('distill-deliverable') }, { disabled: busy, icon: NIcon('Think', 12) }))
  }
}

export function registerGrowthSlots(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: growth slots', slots => [
    slots.inject('conversation.chat.turnTail', () => slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-smart-assistant.growth-turn-tail', order: 18 }, createGrowthTurnTail(store) as never)),
    slots.inject('deliverables.file.actions', () => slots.register({ name: 'deliverables.file.actions', id: 'dsh-smart-assistant.deliv-growth', order: 20 }, createDeliverableGrowthAction(store) as never)),
  ])
}
