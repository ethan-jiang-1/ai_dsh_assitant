/**
 * Cohesive pure helpers, types, draft-cache store, and confirmation modal extracted from `memory-hub-panel.tsx`.
 *
 * Stays within Layer 1 (`src/client/panels/`) and consumes only Layer 0 contracts (`../contract/*`),
 * local stylesheet tokens, and `import type` from `../../core/types.ts`.
 */
import type { GrowthProposalRecord, MemoryConflict, MemoryProposalRecord } from '../../core/types.ts'
import type { ReactElement, ReactNode } from 'react'
import type { CabinetClientStore } from '../contract/api'
import { tr } from '../contract/i18n'
import { NIcon, NRiskConfirm, tailSlots, tid, type NativeIconName } from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import styles from './panels.module.css'

export const HUB_KEYS = ['USER.md', 'shared/MEMORY.md', 'shared/commitments.md'] as const

export interface HubSkillItem {
  slug: string
  title: string
  description: string
  scope: 'bundled' | 'shared' | 'seat'
  tiers?: readonly string[]
  requiresTools?: readonly string[]
  modelInvocable?: boolean
  userInvocable?: boolean
  ownerSeatId?: string
  seats?: readonly string[]
  body: string
  hits: number
  negativeCount: number
}

export interface EditSkillState {
  slug: string
  title: string
  description: string
  body: string
  originalBody: string
  scope: string
  seats: readonly string[]
  originalSeats: readonly string[]
}

export interface MemoryDraftCache {
  quickText?: string | undefined
  editingKey?: string | undefined
  draftText?: string | undefined
  inlineEdit?: { key: string; lineIndex: number; value: string; original: string } | undefined
  editSkill?: EditSkillState | undefined
}

const memoryDraftCaches = new WeakMap<CabinetClientStore, MemoryDraftCache>()

export const memoryDrafts = (store: CabinetClientStore): MemoryDraftCache => {
  const existing = memoryDraftCaches.get(store)
  if (existing !== undefined) return existing
  const next: MemoryDraftCache = {}
  memoryDraftCaches.set(store, next)
  return next
}

export type HubTab = 'all' | 'memory' | 'kb' | 'skills' | 'commitments' | 'deliverables'

export type RiskModalState =
  | { kind: 'conflict'; item: MemoryConflict }
  | { kind: 'growth'; item: GrowthProposalRecord; bodyDraft?: string }
  | { kind: 'proposal'; item: MemoryProposalRecord }

const ORIGIN_LABEL: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  reflection: ['后台归纳', 'Background reflection'],
}

export function memoryBadge(
  p: { origin: string; sourceQuote?: string } | undefined,
  lang: 'zh' | 'en',
): { tone: 'quiet' | 'success' | 'neutral' | 'warning'; label: string } {
  if (p == null) return { tone: 'quiet', label: tr('来源未记录', 'Provenance unknown', lang) }
  if (p.origin === 'user-explicit') {
    return typeof p.sourceQuote === 'string' && p.sourceQuote.trim() !== ''
      ? { tone: 'success', label: tr('你的原话', 'Your verbatim words', lang) }
      : { tone: 'neutral', label: tr('你确认记入（无逐字原话）', 'Confirmed (no verbatim quote)', lang) }
  }
  const pair = ORIGIN_LABEL[p.origin] ?? (['主理人引申', 'Assistant synthesis'] as const)
  return { tone: 'warning', label: tr(pair[0], pair[1], lang) }
}

export const sec = (testId: string, ...kids: ReactNode[]): ReactElement => (
  <section className={styles.section} data-dsha-section="1" data-testid={testId}>{tailSlots(kids)}</section>
)

export const emptyRow = (msg: string, extra?: ReactNode, testId?: string): ReactElement => (
  <div className={sharedStyles.emptyRow} {...(testId ? tid(testId) : {})}>
    <span>{msg}</span>
    {extra ?? null}
  </div>
)

export const secHead = (iconName: NativeIconName, title: string, extra?: ReactNode): ReactElement => (
  <div className={sharedStyles.secHd}>
    <span className={sharedStyles.secTitle}>{NIcon(iconName, 14)}{title}</span>
    {extra ?? null}
  </div>
)

export function MemoryHubRiskModal(props: {
  readonly riskModal: RiskModalState | undefined
  readonly riskAck: boolean
  readonly busy: boolean
  readonly t: (zh: string, en: string) => string
  readonly onAcknowledgedChange: (v: boolean) => void
  readonly onCancel: () => void
  readonly onConfirm: (target: RiskModalState) => void
}): ReactElement {
  const { riskModal, riskAck, busy, t, onAcknowledgedChange, onCancel, onConfirm } = props
  const isG = riskModal?.kind === 'growth'
  const isP = riskModal?.kind === 'proposal'
  const gi = isG ? riskModal.item : undefined
  const giConfOnly = gi !== undefined && !gi.untrustedContext && gi.confidentialContext === true
  const ci = riskModal?.kind === 'conflict' ? riskModal.item : undefined
  const pi = isP ? riskModal.item : undefined
  return (
    <NRiskConfirm
      open={riskModal != null}
      title={gi
        ? (giConfOnly
          ? t('确认批准含涉密上下文的进修提案？', 'Approve growth proposal from confidential context?')
          : t('确认批准含外源上下文的进修提案？', 'Approve growth proposal from external context?'))
        : isP
          ? t('确认记住来自外源的内容？', 'Remember content from an external source?')
          : t('确认采纳外部来源的记忆覆盖？', 'Overwrite memory from external source?')}
      description={gi
        ? (giConfOnly
          ? t(`该进修提案「${gi.title}」来源于涉密上下文，且目标范围/密级发生降级：${gi.summary}`, `Confidential context: approving "${gi.title}" affects a lower-clearance target: ${gi.summary}`)
          : t(`该进修提案「${gi.title}」来源于含外部网页/不可信内容的会话：${gi.summary}`, `Untrusted context: approving "${gi.title}" will activate: ${gi.summary}`))
        : pi
          ? t(`该记忆条目来自外部网页/不可信来源：将写入「${pi.bullet}」。`, `This memory came from untrusted external content: writes "${pi.bullet}".`)
          : ci
            ? t(`该更新来自外部网页/不可信来源：将覆盖「${ci.existingClaim}」为「${ci.proposedClaim}」。`, `Untrusted provenance: replaces "${ci.existingClaim}" with "${ci.proposedClaim}".`)
            : ''}
      acknowledgeLabel={gi
        ? (giConfOnly
          ? t('我已核对不含未脱敏机密信息，确认批准生效', 'I verified no unredacted confidential data leaks and confirm activating it')
          : t('我已核对提案内容可信，确认批准生效', 'I reviewed this draft and confirm activating it'))
        : isP
          ? t('我已核实该外源内容可信，确认写入长期记忆', 'I verified this external content and confirm writing it')
          : t('我已核实该外部信息可信，确认写入长期记忆', 'I verified this external claim and confirm writing it to memory')}
      cancelLabel={t('取消', 'Cancel')}
      closeLabel={t('关闭', 'Close')}
      confirmLabel={isG ? t('确认批准', 'Confirm approve') : isP ? t('确认记住', 'Confirm remember') : t('确认采纳', 'Confirm overwrite')}
      acknowledged={riskAck}
      disabled={busy}
      onAcknowledgedChange={onAcknowledgedChange}
      onCancel={onCancel}
      onConfirm={() => { if (riskModal != null) onConfirm(riskModal) }}
    />
  )
}
