/**
 * `学会的打法与资料` (Playbooks & Knowledge) lens view inside Memory Hub:
 * unifies V6 skills (with inline edit + partial redaction export) and 4ms FTS5 knowledge search.
 */
import type { KnowledgeSearchHit, ResolvedKnowledgeCollection, SeatSpec } from '../../core/types.ts'
import type { ReactElement } from 'react'
import { pluralEn } from '../contract/i18n'
import { localizeSkill } from '../contract/i18n-labels'
import {
  NInput, cabBetween as between, cabCard as card, cabMuted as muted,
  cabRow as row, cabStack as stack, cls, nTag, onVal, saveBarUi, smBtn, tid, toastOk, toastWarn,
} from '../contract/primitives'
import sharedStyles from '../contract/shared.module.css'
import { emptyRow, sec, secHead, type EditSkillState, type HubSkillItem } from './memory-hub-helpers'
import styles from './panels.module.css'

export interface PlaybooksViewProps {
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly busy: boolean
  readonly queryEmpty: boolean
  readonly matchText: (s: string) => boolean
  readonly seats: readonly SeatSpec[]
  readonly skills: readonly HubSkillItem[]
  readonly skillsState: 'idle' | 'loading' | 'ready' | 'error'
  readonly editSkill: EditSkillState | undefined
  readonly skillDirty: boolean
  readonly skillDiscardPending: boolean
  readonly exportMd: string | undefined
  readonly kbCollections: readonly ResolvedKnowledgeCollection[]
  readonly kbQuery: string
  readonly kbHits: readonly KnowledgeSearchHit[]
  readonly kbMeta: string | undefined
  readonly kbLoading: boolean
  readonly onReloadSkills: () => void
  readonly onExportSkills: () => void
  readonly onCloseExport: () => void
  readonly onOpenSkill: (sk: HubSkillItem) => void
  readonly onChangeSkill: (next: EditSkillState) => void
  readonly onCancelSkill: () => void
  readonly onKeepSkill: () => void
  readonly onDiscardSkill: () => void
  readonly onSaveSkill: () => void
  readonly onKbQueryChange: (v: string) => void
  readonly onRunKbSearch: () => void
}

const mId = <T extends Record<string, unknown> = Record<string, never>>(s: string, extra?: T) =>
  tid(`dsha-memhub-${s}`, extra)

export function MemoryPlaybooksView(props: PlaybooksViewProps): ReactElement {
  const {
    lang, t, busy, queryEmpty, matchText, seats, skills, skillsState, editSkill, skillDirty,
    skillDiscardPending, exportMd, kbCollections, kbQuery, kbHits, kbMeta, kbLoading,
    onReloadSkills, onExportSkills, onCloseExport, onOpenSkill, onChangeSkill,
    onCancelSkill, onKeepSkill, onDiscardSkill, onSaveSkill, onKbQueryChange, onRunKbSearch,
  } = props

  const localizedSkills = skills.map((sk) => {
    const loc = localizeSkill(sk, lang)
    return { ...sk, displayTitle: loc.title, displayDescription: loc.description }
  })
  const filteredSkills = localizedSkills.filter(s => matchText(`${s.displayTitle} ${s.displayDescription} ${s.title}`))
  const tSave = t('保存', 'Save')
  const tRetry = t('重试加载', 'Retry')

  return (
    <div data-testid="dsha-memhub-playbooks">
      {sec(
        'dsha-memhub-skills',
        secHead(
          'Think',
          t(`学会的打法（${filteredSkills.length}）`, `Learned Playbooks (${filteredSkills.length})`),
          smBtn('outline', t('导出（未完全脱敏）', 'Export (partial redaction)'), onExportSkills, mId('skills-export')),
        ),
        exportMd != null ? card([
          <textarea
            key="ta"
            className={sharedStyles.cabTa}
            readOnly={true}
            value={exportMd}
            aria-label={t('打法导出包（部分脱敏，分享前请复核）', 'Playbook export (partial redaction; review before sharing)')}
          />,
          row([
            smBtn('primary', t('一键复制', 'Copy'), () => {
              const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
              if (clip?.writeText == null) {
                toastWarn(t('当前环境不支持自动复制，请手动全选复制。', 'Clipboard unavailable; please copy manually.'))
                return
              }
              void clip.writeText(exportMd).then(
                () => { toastOk(t('已复制导出内容', 'Copied export')) },
                () => { toastWarn(t('复制失败，请手动复制。', 'Copy failed; please copy manually.')) },
              )
            }, mId('skills-export-copy', { key: 'cp' })),
            smBtn('ghost', t('收起', 'Close'), onCloseExport, { key: 'cl' }),
          ], { key: 'acts', className: sharedStyles.end }),
        ], mId('skills-export-box')) : null,
        editSkill != null ? card([
          <strong key="t">{t(`微调：${editSkill.title}`, `Edit: ${editSkill.title}`)}</strong>,
          <textarea
            key="body"
            className={sharedStyles.cabTa}
            data-testid="dsha-memhub-skill-body"
            aria-label={t(`打法正文：${editSkill.title}`, `Playbook body: ${editSkill.title}`)}
            value={editSkill.body}
            onChange={onVal((v) => { onChangeSkill({ ...editSkill, body: v }) })}
          />,
          editSkill.scope === 'shared' ? row(seats.map(s => (
            <label key={s.id} className={sharedStyles.cabRow} style={{ fontSize: '12px' }}>
              <input
                type="checkbox"
                checked={editSkill.seats.length === 0 || editSkill.seats.includes(s.id)}
                onChange={(e) => {
                  const all = seats.map(x => x.id)
                  const base = editSkill.seats.length > 0 ? editSkill.seats : all
                  const next = e.target.checked ? [...new Set([...base, s.id])] : base.filter(x => x !== s.id)
                  if (next.length === 0) {
                    toastWarn(t('至少保留一个席位；如需全席可见，请保持全部勾选。', 'Keep at least one seat; check all for shared visibility.'))
                    return
                  }
                  onChangeSkill({ ...editSkill, seats: next.length === all.length ? [] : next })
                }}
              />
              {s.displayName}
            </label>
          )), { key: 'seats' }) : null,
          <div key="sb">
            {saveBarUi(t, busy, {
              discarding: skillDiscardPending,
              dirty: skillDirty,
              dirtyMsg: t('有未保存的打法修改', 'Unsaved playbook edits'),
              cleanMsg: t('打法正文编辑模式', 'Playbook editor'),
              onKeep: onKeepSkill,
              onCancel: onCancelSkill,
              onDiscard: onDiscardSkill,
              onSave: onSaveSkill,
              saveLabel: tSave,
              saveDisabled: busy,
              cancelId: 'dsha-memhub-skill-cancel',
              discardId: 'dsha-memhub-skill-discard',
              saveId: 'dsha-memhub-skill-save',
            })}
          </div>,
        ], mId('skill-editor')) : null,
        skillsState === 'loading'
          ? emptyRow(t('正在加载打法库…', 'Loading playbooks…'))
          : skillsState === 'error'
            ? (
              <div role="alert" data-testid="dsha-memhub-skills-error">
                {emptyRow(t('打法库加载失败。', 'Failed to load playbooks.'), smBtn('outline', tRetry, onReloadSkills, mId('skills-retry')))}
              </div>
            )
            : filteredSkills.length === 0
              ? emptyRow(!queryEmpty ? t('无匹配的打法条目。', 'No matching playbooks.') : t('暂无学会的打法。', 'No learned playbooks yet.'))
              : stack(filteredSkills.map(sk => card([
                between([
                  <strong key="t">{sk.displayTitle}</strong>,
                  row([
                    <span key="sc">
                      {nTag(
                        sk.scope === 'bundled' ? 'quiet' : 'info',
                        sk.scope === 'bundled' ? t('内置', 'Bundled') : sk.scope === 'shared' ? t('共享', 'Shared') : t('专属', 'Seat'),
                      )}
                    </span>,
                    <span key="ht">{nTag('neutral', t(`命中 ${sk.hits}`, pluralEn(sk.hits, 'hit', 'hits')))}</span>,
                    sk.negativeCount > 0
                      ? <span key="ng">{nTag('warning', t(`负反馈 ${sk.negativeCount}`, `${sk.negativeCount} flagged`))}</span>
                      : null,
                    sk.scope !== 'bundled'
                      ? smBtn('ghost', t('微调', 'Edit'), () => { onOpenSkill(sk) }, mId(`skill-edit-${sk.slug}`, { key: 'ed' }))
                      : null,
                  ], { key: 'r' }),
                ], { key: 'h' }),
                <div key="d" className={sharedStyles.viewMuted}>{sk.displayDescription}</div>,
              ], mId(`skill-${sk.slug}`, { key: `${sk.scope}:${sk.ownerSeatId ?? ''}:${sk.slug}` })))),
      )}

      {sec(
        'dsha-memhub-kb',
        secHead('Search', t(`资料库与试搜（${kbCollections.length}）`, `Knowledge & Search (${kbCollections.length})`)),
        card([
          kbCollections.length === 0
            ? (
              <div key="kbc" className={sharedStyles.viewMuted}>
                {t('尚未挂载资料库；拖入文件或将成果收入资料库后即可检索。', 'No knowledge collections yet; drop files or ingest a deliverable.')}
              </div>
            )
            : row(
              kbCollections.map(c => (
                <span key={c.id}>
                  {nTag(
                    c.classification === 'confidential' ? 'warning' : 'outline',
                    `${c.title} · ${c.docCount} · ${c.classification === 'confidential'
                      ? t('机密', 'Confidential')
                      : c.classification === 'internal' ? t('内部', 'Internal') : t('公开', 'Public')}`,
                  )}
                </span>
              )),
              { key: 'kbc' },
            ),
          <div key="kbs" className={styles.kbSearch} data-dsha-kb-search="1">
            <NInput
              data-testid="dsha-memhub-kb-input"
              value={kbQuery}
              onChange={onKbQueryChange}
              aria-label={t('搜索本地资料库', 'Search local knowledge base')}
              placeholder={t('关键词即时检索本地资料库…', 'Search local knowledge base…')}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onRunKbSearch() } }}
            />
            {smBtn('primary', kbLoading ? t('搜索中…', 'Searching…') : t('试搜', 'Search'), onRunKbSearch, mId('kb-search', { disabled: kbLoading }))}
          </div>,
          kbMeta != null && kbMeta !== '' ? <div key="kbm" className={cls(sharedStyles.viewMuted, styles.mt6)}>{kbMeta}</div> : null,
          kbHits.length > 0 ? stack(kbHits.map((h, i) => (
            <div key={`${h.collectionId}:${h.relativePath}:${String(h.lineStart)}:${String(i)}`} className={sharedStyles.viewItem} data-dsha-view-item="1">
              {row([
                <strong key="p">{`${h.relativePath}:L${h.lineStart}`}</strong>,
                h.collectionTitle ? <span key="c">{nTag('outline', h.collectionTitle)}</span> : null,
                h.sectionPath ? <span key="s">{nTag('quiet', h.sectionPath)}</span> : null,
              ])}
              {muted(
                h.snippet
                  .split(/\r?\n/u)
                  .map(line => line.replace(/^L\d+:\s?/u, '').trimEnd())
                  .filter(line => line.trim() !== '')
                  .join(' · '),
              )}
            </div>
          )), { key: 'kbh', className: styles.mt6, 'data-testid': 'dsha-memhub-kb-hits' }) : null,
        ]),
      )}
    </div>
  )
}
