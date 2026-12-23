/**
 * Cohesive pure helpers, types, draft-cache store, and confirmation modal extracted from `memory-hub-panel.tsx`.
 *
 * Stays within Layer 1 (`src/client/panels/`) and consumes only Layer 0 contracts (`../contract/*`),
 * local stylesheet tokens, and `import type` from `../../core/types.ts`.
 */
import type {
  GrowthProposalRecord, MemoryBudgetReport, MemoryConflict,
  MemoryProposalRecord, MemoryWriteSourceKind,
} from '../../core/types.ts'
import type { ReactElement, ReactNode } from 'react'
import type { CabinetClientStore } from '../contract/api'
import { tr } from '../contract/i18n'
import { NIcon, NRiskConfirm, tailSlots, tid, type NativeIconName } from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import styles from './panels.module.css'

export const HUB_KEYS = ['USER.md', 'shared/MEMORY.md'] as const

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

export type HubLens = 'remembered' | 'playbooks'
export type HubSubView = 'main' | 'dream' | 'raw'

export interface MemoryDraftCache {
  quickText?: string | undefined
  editingKey?: string | undefined
  draftText?: string | undefined
  rawKey?: 'USER.md' | 'shared/MEMORY.md' | undefined
  draftShas?: Readonly<Record<string, string>> | undefined
  inlineEdit?: { key: string; lineIndex: number; value: string; original: string; rawTarget: string } | undefined
  editSkill?: EditSkillState | undefined
  lens?: HubLens | undefined
  subView?: HubSubView | undefined
}

const memoryDraftCaches = new WeakMap<CabinetClientStore, MemoryDraftCache>()

export const memoryDrafts = (store: CabinetClientStore): MemoryDraftCache => {
  const existing = memoryDraftCaches.get(store)
  if (existing !== undefined) return existing
  const next: MemoryDraftCache = {}
  memoryDraftCaches.set(store, next)
  return next
}

export type RiskModalState =
  | { kind: 'conflict'; item: MemoryConflict }
  | { kind: 'growth'; item: GrowthProposalRecord; bodyDraft?: string }
  | { kind: 'proposal'; item: MemoryProposalRecord }

/** Compute concise carry-budget notice copy when USER.md or shared/MEMORY.md nears or exceeds snapshot limits. */
export function describeCarryBudget(
  budget: MemoryBudgetReport | undefined,
  lang: 'zh' | 'en',
): { readonly show: boolean; readonly exceeded: boolean; readonly text: string } {
  if (budget == null || (!budget.anyPressure && !budget.anyExceeded)) {
    return { show: false, exceeded: false, text: '' }
  }
  const truncated = budget.user.truncatedBulletCount + budget.shared.truncatedBulletCount
  const userOver = `${budget.user.chars}/${budget.user.limitChars}`
  const sharedOver = `${budget.shared.chars}/${budget.shared.limitChars}`
  if (budget.anyExceeded) {
    const zh = [
      `对话每次仅携带前 ${budget.user.limitChars} 字个人记忆（当前 ${userOver}）`,
      `与前 ${budget.shared.limitChars} 字共享背景（当前 ${sharedOver}）`,
      truncated > 0 ? `，末尾约 ${truncated} 条暂未进入对话。` : '，已触及注入上限。',
    ].join('')
    const en = [
      `Dialog context carries only the first ${budget.user.limitChars} chars of personal (${userOver})`,
      ` and ${budget.shared.limitChars} chars of shared notes (${sharedOver})`,
      truncated > 0 ? `; ~${truncated} trailing items truncated.` : '; carry limit reached.',
    ].join('')
    return { show: true, exceeded: true, text: tr(zh, en, lang) }
  }
  const zh = `长期记忆接近对话携带上限（${budget.user.limitChars}/${budget.shared.limitChars} 字，当前 ${userOver}·${sharedOver}），建议整理。`
  const en = [
    `Memory is nearing the dialog carry limit (${budget.user.limitChars}/${budget.shared.limitChars} chars, `,
    `currently ${userOver} · ${sharedOver}).`,
  ].join('')
  return { show: true, exceeded: false, text: tr(zh, en, lang) }
}

const ORIGIN_LABEL: Readonly<Record<string, readonly [zh: string, en: string]>> = {
  reflection: ['后台归纳', 'Background reflection'],
}

/** Read string/record fields attached to a `CabinetApiError` without unsafe casts. */
export function readApiErrorDetails(details: unknown): Readonly<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  if (typeof details === 'object' && details != null && !Array.isArray(details)) {
    for (const [k, v] of Object.entries(details)) out[k] = v
  }
  return out
}

/** Human-facing label for a `MemoryWriteSourceKind` entry inside Recent Changes / DREAM views. */
export function formatApplySourceLabel(sourceKind: MemoryWriteSourceKind, lang: 'zh' | 'en'): string {
  switch (sourceKind) {
    case 'auto_clean': return tr('自动精简', 'Auto-tidy', lang)
    case 'dream_apply': return tr('后台整理', 'Organize', lang)
    case 'conflict_resolve': return tr('冲突裁决', 'Conflict resolved', lang)
    case 'manual_edit': return tr('手动修改', 'Edited', lang)
  }
}

/** Readable target name (`关于你` / `一起记得的事`) hiding raw filenames in default views. */
export function formatMemoryTargetLabel(targetFile: string, lang: 'zh' | 'en'): string {
  if (targetFile === 'USER.md') return tr('关于你', 'About You', lang)
  if (targetFile === 'shared/MEMORY.md') return tr('一起记得的事', 'Shared Context', lang)
  return targetFile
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
  const giBoth = gi !== undefined && gi.untrustedContext && gi.confidentialContext === true
  const ci = riskModal?.kind === 'conflict' ? riskModal.item : undefined
  const pi = isP ? riskModal.item : undefined
  const piConfOnly = pi !== undefined && !pi.untrustedContext && pi.confidentialContext === true
  const piBoth = pi !== undefined && pi.untrustedContext && pi.confidentialContext === true
  return (
    <NRiskConfirm
      open={riskModal != null}
      title={gi
        ? (giBoth
          ? t('确认批准含外源与涉密上下文的能力建议？', 'Approve growth proposal from external & confidential context?')
          : giConfOnly
            ? t('确认批准含涉密上下文的能力建议？', 'Approve growth proposal from confidential context?')
            : t('确认批准含外源上下文的能力建议？', 'Approve growth proposal from external context?'))
        : isP
          ? (piBoth
            ? t('确认记住含外源与涉密上下文的内容？', 'Remember content from external & confidential context?')
            : piConfOnly
              ? t('确认将涉密来源内容写入全局共享记忆？', 'Write confidential-context content to shared memory?')
              : t('确认记住来自外源的内容？', 'Remember content from an external source?'))
          : t('确认采纳外部来源的记忆覆盖？', 'Overwrite memory from external source?')}
      description={gi
        ? (giBoth
          ? t(`该能力建议「${gi.title}」同时含外源不可信内容与涉密上下文，批准生效可能带来注入或涉密泄露风险：${gi.summary}`, `External & confidential context: approving "${gi.title}" carries both untrusted-input and confidential-leak risk: ${gi.summary}`)
          : giConfOnly
            ? t(`该能力建议「${gi.title}」来源于涉密上下文，且目标范围/密级发生降级：${gi.summary}`, `Confidential context: approving "${gi.title}" affects a lower-clearance target: ${gi.summary}`)
            : t(`该能力建议「${gi.title}」来源于含外部网页/不可信内容的会话：${gi.summary}`, `Untrusted context: approving "${gi.title}" will activate: ${gi.summary}`))
        : pi
          ? (piBoth
            ? t(`该记忆条目同时含外源不可信内容与涉密上下文，写入全局共享记忆可能带来注入或涉密外泄风险：「${pi.bullet}」。`, `External & confidential context: writing "${pi.bullet}" to shared memory carries injection and confidential-leak risk.`)
            : piConfOnly
              ? t(`该记忆条目来自涉密会话，写入全局共享记忆后所有席位（含联网外联席）均可见：「${pi.bullet}」。`, `Confidential context: writing "${pi.bullet}" to shared memory exposes it to all seats including external web-connected seats.`)
              : t(`该记忆条目来自外部网页/不可信来源：将写入「${pi.bullet}」。`, `This memory came from untrusted external content: writes "${pi.bullet}".`))
          : ci
            ? t(`该更新来自外部网页/不可信来源：将覆盖「${ci.existingClaim}」为「${ci.proposedClaim}」。`, `Untrusted provenance: replaces "${ci.existingClaim}" with "${ci.proposedClaim}".`)
            : ''}
      acknowledgeLabel={gi
        ? (giBoth
          ? t('我已核对提案内容可信且不含未脱敏机密信息，确认批准生效', 'I reviewed this draft for trustworthiness and verified no unredacted confidential data leaks')
          : giConfOnly
            ? t('我已核对不含未脱敏机密信息，确认批准生效', 'I verified no unredacted confidential data leaks and confirm activating it')
            : t('我已核对提案内容可信，确认批准生效', 'I reviewed this draft and confirm activating it'))
        : isP
          ? (piBoth
            ? t('我已核实该内容可信且不含未脱敏机密信息，确认写入共享记忆', 'I verified this content is trustworthy and contains no unredacted confidential data')
            : piConfOnly
              ? t('我已核实不含未脱敏机密信息，确认写入全局共享记忆', 'I verified no unredacted confidential data leaks and confirm writing to shared memory')
              : t('我已核实该外源内容可信，确认写入长期记忆', 'I verified this external content and confirm writing it'))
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
