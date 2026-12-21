/** V6 Slice 2 native client growth slots (`conversation.chat.turnTail` + `deliverables.file.actions`). */
import type { GrowthProposalView } from '../../core/types.ts'
import { useRef, useState, type ReactElement } from 'react'
import { useCabinetState, type CabinetClientStore, type CabinetStateSnapshot } from '../contract/api'
import { injectSlots } from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { fmtErr, useT } from '../contract/i18n'
import { localizeSkillName } from '../contract/i18n-labels'
import {
  NIcon, cabBetween as between, cabCard as card, cabRow as row, cls, nTag, onVal, smBtn, toastOk,
  toastWarn, useBusyLock,
} from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import styles from './conversation.module.css'

interface TurnGrowthScan { proposalIds: readonly string[]; skills: readonly string[]; kbDocs: readonly string[] }

const parseObj = (raw: string): Record<string, unknown> | undefined => {
  try {
    const v: unknown = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
  } catch { return undefined }
}

const resultText = (root: Record<string, unknown>): string => {
  const c = ((root.result ?? root) as { content?: ReadonlyArray<{ type?: unknown; text?: unknown }> }).content
  const blocks: readonly { readonly type?: unknown; readonly text?: unknown }[] = Array.isArray(c)
    ? (c as readonly { readonly type?: unknown; readonly text?: unknown }[])
    : []
  return blocks.map(b => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n')
}

function scanTurnGrowth(snap: unknown, turnNum: number): TurnGrowthScan {
  const s = snap as {
    locations?: { getTurn?: (t: number) => readonly string[] | undefined }
    nodes?: { get?: (k: string) => { kind?: string; data?: { root?: Record<string, unknown> } } | undefined }
  } | undefined
  const proposalIds: string[] = []
  const skills = new Set<string>()
  const kbDocs = new Set<string>()
  for (const k of s?.locations?.getTurn?.(turnNum) ?? []) {
    const node = s?.nodes?.get?.(k)
    const root = (node?.kind === 'tool-call' || node?.kind === 'tool') ? node.data?.root : undefined
    if (!root) continue
    const call = root.call as { name?: unknown; argsRaw?: unknown; arguments?: unknown } | undefined
    const rawName = root.name ?? call?.name
    const name = typeof rawName === 'string' ? rawName : ''
    const text = resultText(root)
    if (name === 'propose_skill' || name === 'ingest_knowledge') {
      const id = parseObj(text)?.proposalId
      if (typeof id === 'string' && !proposalIds.includes(id)) proposalIds.push(id)
    } else if (name === 'skill') {
      const rawArgs = call?.argsRaw ?? root.argsRaw ?? call?.arguments ?? root.arguments
      const n = (typeof rawArgs === 'string' ? parseObj(rawArgs) : (rawArgs !== null && typeof rawArgs === 'object' ? (rawArgs as Record<string, unknown>) : undefined))?.name
      if (typeof n === 'string' && n.trim() !== '') skills.add(n.trim())
    } else if (name === 'kb_search') {
      for (const m of text.matchAll(/^- \[([^\]]+)\]\s+([^:\n]+):L\d+/gmu)) kbDocs.add(`${m[1]}:${m[2]}`)
    }
  }
  return { proposalIds, skills: [...skills], kbDocs: [...kbDocs] }
}

function GrowthProposalCard({ store, proposal }: { store: CabinetClientStore; proposal: GrowthProposalView }): ReactElement {
  const [lang, t] = useT()
  const [bodyDraft, setBodyDraft] = useState(proposal.skillBody ?? '')
  const [revertArm, setRevertArm] = useState(false)
  const [riskArm, setRiskArm] = useState(false)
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
        (e: unknown) => { toastWarn(fmtErr(e, lang)) },
      )
    })
  }
  const pending = proposal.status === 'pending'
  const risky = proposal.untrustedContext || proposal.confidentialContext === true
  const requestConfirm = (): void => {
    if (risky && !riskArm) {
      setRiskArm(true)
      toastWarn(t(
        '该建议含外源或涉密上下文，请核对后再次点击确认批准。',
        'This proposal carries untrusted or confidential context; review it and click again to confirm.',
      ))
      return
    }
    setRiskArm(false)
    act('confirm')
  }
  return card([
    between([
      <strong key="t">
        {proposal.kind === 'skill'
          ? t(`✨ 新打法草案：${proposal.title}`, `✨ Skill draft: ${proposal.title}`)
          : t(`📚 资料入库：${proposal.title}`, `📚 KB ingest: ${proposal.title}`)}
      </strong>,
      <span key="tg">{nTag(pending ? 'warning' : 'success', pending ? t('待你确认', 'Pending') : t('已生效', 'Applied'))}</span>,
    ], { key: 'h' }),
    <div key="s" className={sharedStyles.viewMuted}>{proposal.summary}</div>,
    proposal.untrustedContext ? <span key="u">{nTag('warning', t('含外源上下文 · 须人工确认', 'Untrusted context · confirm required'))}</span> : null,
    proposal.confidentialContext === true ? <span key="c">{nTag('warning', t('涉密上下文 · 须人工确认', 'Confidential context · confirm required'))}</span> : null,
    pending && proposal.kind === 'skill' && proposal.skillBody
      ? <textarea key="ta" className={sharedStyles.cabTa} value={bodyDraft} onChange={onVal(setBodyDraft)} />
      : null,
    row([
      pending
        ? smBtn(
          'primary',
          risky
            ? (riskArm ? t('再次点击确认批准', 'Click again to approve') : t('核对并批准', 'Review & approve'))
            : (proposal.kind === 'skill' ? t('批准并生效', 'Approve & apply') : t('确认存入', 'Confirm ingest')),
          () => { requestConfirm() },
          { key: 'cf', 'data-testid': `dsha-growth-confirm-${proposal.id}`, disabled: busy },
        )
        : null,
      pending ? smBtn('ghost', t('忽略', 'Dismiss'), () => { act('dismiss') }, { key: 'dm', disabled: busy }) : null,
      proposal.status === 'applied' && proposal.kind === 'skill'
        ? smBtn('outline', revertArm ? t('再次点击确认撤回', 'Click again to revert') : t('撤回', 'Revert'), () => { if (!revertArm) { setRevertArm(true); toastWarn(t('撤回会删除已生效的技能文件；再次点击确认。', 'Revert deletes the applied skill file; click again to confirm.')); return } setRevertArm(false); act('revert') }, { key: 'rv', disabled: busy })
        : null,
    ], { key: 'acts' }),
  ], { 'data-testid': `dsha-growth-card-${proposal.id}` })
}

function GrowthTurnTailWithChat({
  store,
  state,
  turnNum,
  useChat,
}: {
  store: CabinetClientStore
  state: CabinetStateSnapshot
  turnNum: number
  useChat: <T>(sel: (snap: unknown) => T) => T
}): ReactElement | null {
  const [lang, t] = useT()
  const [openKey, setOpenKey] = useState<string>()
  const cacheRef = useRef<{ sig: string; scan: TurnGrowthScan }>({ sig: '', scan: { proposalIds: [], skills: [], kbDocs: [] } })
  const scan: TurnGrowthScan = useChat((snap: unknown) => {
    const next = scanTurnGrowth(snap, turnNum)
    const sig = `${next.proposalIds.join(',')}|${next.skills.join(',')}|${next.kbDocs.join(',')}`
    if (sig === cacheRef.current.sig) return cacheRef.current.scan
    return (cacheRef.current = { sig, scan: next }).scan
  })
  const map = new Map((state.growthProposals ?? []).map(p => [p.id, p]))
  const cards = scan.proposalIds
    .map(id => map.get(id))
    .filter((p): p is GrowthProposalView => p != null && (p.status === 'pending' || p.status === 'applied'))
  if (!cards.length && !scan.skills.length && !scan.kbDocs.length) return null
  const sendNeg = (kind: 'skills' | 'knowledge', key: string): void => {
    void store.growthOp({ action: 'feedback', kind, key }).then(
      () => { setOpenKey(undefined); toastOk(t('已记入负反馈', 'Feedback recorded')) },
      (e: unknown) => { toastWarn(fmtErr(e, lang)) },
    )
  }
  const pills: ReadonlyArray<readonly [key: string, label: string]> = [
    ...scan.skills.map(sk => [`s:${sk}`, `✨ ${localizeSkillName(sk, lang)}`] as const),
    ...scan.kbDocs.map(doc => [`k:${doc}`, `📚 ${doc}`] as const),
  ]
  return (
    <div className={styles.turnGrowth} data-testid="dsha-turn-growth">
      {cards.map(p => <GrowthProposalCard key={p.id} store={store} proposal={p} />)}
      {pills.length > 0 ? (
        <div className={styles.attrBar} data-testid="dsha-turn-attribution">
          <span className={sharedStyles.viewMuted}>{t('本轮调用：', 'Used this turn:')}</span>
          {pills.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={styles.attrPill}
              onClick={() => { setOpenKey(openKey === key ? undefined : key) }}
            >
              {label}
            </button>
          ))}
          {openKey ? (
            <button
              type="button"
              className={cls(sharedStyles.dockBtn, sharedStyles.ghost)}
              onClick={() => { sendNeg(openKey.startsWith('s:') ? 'skills' : 'knowledge', openKey.slice(2)) }}
            >
              {t('这次不该用', 'Not helpful')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function createGrowthTurnTail(
  store: CabinetClientStore,
): (props: { turn?: number | { turn?: number }; useChat?: <T>(sel: (snap: unknown) => T) => T }) => ReactElement | null {
  return function CabinetGrowthTurnTail({ turn, useChat }) {
    const state = useCabinetState(store)
    const turnNum = typeof turn === 'number' ? turn : turn?.turn
    if (useChat == null || typeof turnNum !== 'number') return null
    return <GrowthTurnTailWithChat store={store} state={state} turnNum={turnNum} useChat={useChat} />
  }
}

export function createDeliverableGrowthAction(store: CabinetClientStore): (props: { actionUrl?: string }) => ReactElement | null {
  return function CabinetDeliverableGrowthAction({ actionUrl }) {
    const [lang, t] = useT()
    const [busy, lock] = useBusyLock()
    if (typeof actionUrl !== 'string' || actionUrl.trim() === '') return null
    const run = (action: 'ingest-deliverable' | 'distill-deliverable'): void => {
      lock(() => store.growthOp<{ status?: string }>({ action, actionUrl }).then(
        (r) => {
          if (action === 'ingest-deliverable' && r.status !== 'applied') {
            toastWarn(t('已排队，尚未写入资料库；请在「记忆」中确认后才会可检索。', 'Queued, not ingested yet; confirm it in Memory before it becomes searchable.'), { holdMs: 5200 })
            return
          }
          toastOk(
            action === 'ingest-deliverable'
              ? t('已收入资料库并可即时检索', 'Saved to Knowledge Base')
              : t('已生成打法草案，请在「记忆」中确认', 'Skill draft queued for review'),
          )
        },
        (e: unknown) => { toastWarn(fmtErr(e, lang)) },
      ))
    }
    return (
      <span className={sharedStyles.cabRow} data-testid="dsha-deliv-growth-actions">
        {smBtn('ghost', t('收入资料库', 'Save to KB'), () => { run('ingest-deliverable') }, { disabled: busy, icon: NIcon('DeliverDoc', 12) })}
        {smBtn('ghost', t('沉淀打法', 'Distill skill'), () => { run('distill-deliverable') }, { disabled: busy, icon: NIcon('Think', 12) })}
      </span>
    )
  }
}

export function registerGrowthSlots(ctx: ClientContext, store: CabinetClientStore): void {
  injectSlots(ctx, 'cabinet-client: growth slots', slots => [
    slots.inject('conversation.chat.turnTail', () => slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-smart-assistant.growth-turn-tail', order: 18 }, createGrowthTurnTail(store) as never)),
    slots.inject('deliverables.file.actions', () => slots.register({ name: 'deliverables.file.actions', id: 'dsh-smart-assistant.deliv-growth', order: 20 }, createDeliverableGrowthAction(store) as never)),
  ])
}
