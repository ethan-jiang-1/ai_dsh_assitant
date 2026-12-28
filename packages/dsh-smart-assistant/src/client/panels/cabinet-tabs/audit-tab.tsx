/**
 * Read-only Security & Approval Log tab (`tab === 'audit'`) inside Cabinet Room.
 */
import type { ReactElement, ReactNode } from 'react'
import type { CabinetStateSnapshot } from '../../contract/api'
import { tr } from '../../contract/i18n'
import { localizeAuditDetail, localizeSeatDisplayName, localizeToolName } from '../../contract/i18n-labels'
import { NTag, cabCard as card, cabMuted as muted, cls, keyed } from '../../contract/primitives'
import sharedStyles from '../../contract/shared.module.css'
import styles from '../panels.module.css'

const auditTone = (o: string, kind = ''): 'danger' | 'warning' | 'success' | 'neutral' => {
  if (kind === 'hard-deny' || /deny|denied|reject|fail|error/iu.test(o)) return 'danger'
  if (/ask|pending|frozen|unwound|untrusted|confidential/iu.test(o)) return 'warning'
  if (/allow|ok|approved|done/iu.test(o)) return 'success'
  return 'neutral'
}

const fmtTime = (iso: string, lang: 'zh' | 'en' = 'zh'): string => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(
      lang === 'zh' ? 'zh-CN' : 'en-US',
      { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false },
    )
}

const auditKindLabel = (kind: string, lang: 'zh' | 'en'): string => {
  const map: Readonly<Record<string, readonly [string, string]>> = {
    fs: ['文件', 'File'], schedule: ['日程', 'Schedule'], dispatch: ['派单', 'Dispatch'],
    tool: ['工具', 'Tool'], ask: ['问询', 'Ask'], memory: ['记忆', 'Memory'], ifc: ['安全隔离', 'IFC'],
    'hard-deny': ['强制拦截', 'Hard deny'], 'ifc-transfer': ['跨席转移', 'IFC transfer'],
    'tool-policy-ask': ['工具策略问询', 'Tool policy ask'],
    'write-auto-approved': ['写入自动放行', 'Write auto-approved'], 'write-budget-ask': ['写入预算问询', 'Write budget ask'],
    'write-budget-overflow-allowed': ['写入超预算放行', 'Write over budget allowed'], 'memory-conflict': ['记忆冲突', 'Memory conflict'],
    'approval-decided': ['审批裁决', 'Approval decided'], taint: ['污染标记', 'Taint'],
    'untrusted-marked': ['外源标记', 'Untrusted marked'], 'confidential-marked': ['机密标记', 'Confidential marked'],
    'cabinet-consult': ['幕僚咨询', 'Cabinet consult'], deny: ['拒绝', 'Denied'], allow: ['允许', 'Allowed'],
  }
  const pair = map[kind]
  return pair ? tr(pair[0], pair[1], lang) : kind
}

const auditOutcomeLabel = (outcome: string, lang: 'zh' | 'en'): string => {
  const map: Readonly<Record<string, readonly [string, string]>> = {
    allow: ['允许', 'Allowed'], allowed: ['允许', 'Allowed'], allowed_once: ['单次允许', 'Allowed once'],
    deny: ['拒绝', 'Denied'], denied: ['拒绝', 'Denied'], pending: ['待确认', 'Pending'],
    frozen: ['已冻结', 'Frozen'], unwound: ['已回滚', 'Unwound'], ask: ['待问询', 'Awaiting answer'],
    asked: ['待问询', 'Awaiting answer'], 'allowed-once': ['单次允许', 'Allowed once'],
    ok: ['通过', 'OK'], error: ['失败', 'Failed'],
    'allowed-clean-query': ['干净查询允许', 'Clean query allowed'], 'untrusted-marked': ['未可信标记', 'Untrusted marked'],
    'confidential-marked': ['机密标记', 'Confidential marked'], 'approval-decided': ['审批已裁决', 'Approval decided'],
    'write-auto-approved': ['自动放行', 'Auto-approved'], 'write-budget-ask': ['预算问询', 'Budget ask'],
    'write-budget-overflow-allowed': ['超预算放行', 'Over-budget allowed'], 'memory-conflict': ['记忆冲突', 'Memory conflict'],
    'cabinet-consult': ['幕僚咨询', 'Cabinet consult'], taint: ['污染标记', 'Taint'],
  }
  const pair = map[outcome]
  return pair ? tr(pair[0], pair[1], lang) : outcome
}

export interface AuditTabProps {
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly state: CabinetStateSnapshot
}

export function AuditTab({ lang, t, state }: AuditTabProps): ReactElement {
  const td = (c: ReactNode, tdCls?: string): ReactElement => (
    <td {...(tdCls ? { className: tdCls } : {})} {...(typeof c === 'string' ? { title: c } : {})}>{c}</td>
  )

  return card([
    <strong key="ttl">{t('安全与审批记录（只读）', 'Security & Approval Log (read-only)')}</strong>,
    !state.auditTail.length ? keyed('none', muted(t('暂无审批记录。', 'No audit entries yet.'))) : (
      <div
        key="wrap"
        className={styles.auditWrap}
        data-testid="dsha-audit-wrap"
        tabIndex={0}
        role="region"
        aria-label={t('安全与审批记录，可横向滚动', 'Security & approval log, horizontally scrollable')}
      >
        <table
          className={cls(sharedStyles.dataTable, styles.auditTbl)}
          data-dsha-audit-tbl="1"
          aria-label={t('安全与审批记录', 'Security & approval log')}
        >
          <thead>
            <tr>
              {[t('时间', 'Time'), t('类型 / 结果', 'Type / Outcome'), t('席位', 'Seat'), t('工具', 'Tool'), t('详情', 'Detail')].map(h => (
                <th key={h} scope="col">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.auditTail.slice().reverse().map((e, i) => (
              <tr key={String(i)}>
                {td(fmtTime(e.timestamp, lang), sharedStyles.readerMono)}
                {td(
                  <span title={`${auditKindLabel(e.kind, lang)} / ${auditOutcomeLabel(e.outcome, lang)}`}>
                    <NTag tone={auditTone(e.outcome, e.kind)}>
                      {`${auditKindLabel(e.kind, lang)} / ${auditOutcomeLabel(e.outcome, lang)}`}
                    </NTag>
                  </span>,
                )}
                {td(<span title={e.seatId}>{localizeSeatDisplayName(e.seatId, state.manifest.seats, lang)}</span>)}
                {td(<span title={e.toolName}>{localizeToolName(e.toolName, lang)}</span>)}
                {td(localizeAuditDetail(e.detail, lang))}
              </tr>
            ))}
          </tbody>
        </table>
        {state.auditTail.length >= 40 ? (
          <div className={sharedStyles.viewMuted} data-testid="dsha-audit-window-note">
            {t('仅显示最近 40 条审批记录。', 'Showing the most recent 40 audit entries.')}
          </div>
        ) : null}
      </div>
    ),
  ])
}
