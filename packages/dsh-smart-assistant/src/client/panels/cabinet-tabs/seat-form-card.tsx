/**
 * Create / Edit / Safe-Clone seat form card (`dsha-seat-form`) inside Cabinet Room.
 * Remounted via `key={draftKey}` on each `openDraft` so transient UI fields reset atomically.
 */
import type {
  AuthorizedDir,
  CabinetPresetId,
  KnowledgeClassification,
  SeatReasoningEffort,
  SeatSpec,
} from '../../../core/types.ts'
import { useState, type CSSProperties, type ReactElement } from 'react'
import { CabinetApiError, type CabinetClientStore, type CabinetStateSnapshot, type SeatRouteRequest } from '../../contract/api'
import { autoSlug, clearanceLabel, tierLabel } from '../../contract/cards'
import { fmtErr, pluralEn, tr } from '../../contract/i18n'
import { NIcon, NTag, cabRow as row, cls, smBtn as btn, tid } from '../../contract/primitives'
import sharedStyles from '../../contract/shared.module.css'
import styles from '../panels.module.css'
import { inp, panelDrafts, seatDraftFromSeat, sel, type Notice, type SeatDraft } from './shared'

const fmtSeatErr = (e: unknown, lang: 'zh' | 'en'): string => {
  if (e instanceof CabinetApiError && e.errorCode === 'revision_conflict') {
    return tr(
      '席位配置已被其他标签页或操作更新，请刷新核对后再保存。',
      'Seat settings changed in another tab or operation; refresh and review before saving.',
      lang,
    )
  }
  const m = fmtErr(e, lang)
  if (/invalid authorizeddirs/iu.test(m)) {
    return tr(
      '授权目录路径不合法或指向受禁目录，请使用有效的绝对路径（支持 ~/）。',
      'Invalid or forbidden authorized directory; use a valid absolute path.',
      lang,
    )
  }
  const badConsult = /canConsult references unknown or self seat "([^"]+)"/iu.exec(m)?.[1]
  if (badConsult != null) {
    return tr(
      `可咨询席位「${badConsult}」不存在或指向自身；请改用有效席位的编号。`,
      `Can-consult seat "${badConsult}" is unknown or refers to this seat; use a valid seat id.`,
      lang,
    )
  }
  return !m.includes('invalid cabinet.yaml') ? m
    : m.includes('.color') ? tr('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).', lang)
      : m.includes('.roleSummary') ? tr('请填写席位职责简介。', 'Role summary is required.', lang)
        : tr('席位配置校验未通过，请检查输入项后重试。', 'Invalid seat settings; please verify inputs.', lang)
}

const EFFORT_LABELS: Readonly<Record<SeatReasoningEffort, readonly [zh: string, en: string]>> = {
  inherit: ['跟随全局', 'Inherit'], off: ['关闭', 'Off'], low: ['低', 'Low'], medium: ['中', 'Medium'], high: ['高', 'High'], max: ['最高', 'Max'],
}
const effortLabel = (e: SeatReasoningEffort, lang: 'zh' | 'en'): string => tr(EFFORT_LABELS[e][0], EFFORT_LABELS[e][1], lang)

const DIR_CLASS_LABELS: Readonly<Record<KnowledgeClassification, readonly [zh: string, en: string]>> = {
  confidential: ['机密', 'Confidential'], internal: ['内部', 'Internal'], public: ['公开', 'Public'],
}
const dirClassLabel = (c: KnowledgeClassification | undefined, lang: 'zh' | 'en'): string => {
  const p = DIR_CLASS_LABELS[c ?? 'confidential']
  return tr(p[0], p[1], lang)
}

const field = (label: string, child: ReactElement, style?: CSSProperties): ReactElement => (
  <label className={styles.cabLbl} style={style}>
    {label}
    {child}
  </label>
)

const clampDirClass = (preset: CabinetPresetId, clsVal: KnowledgeClassification): KnowledgeClassification =>
  (preset === 'cabinet-external' && clsVal === 'confidential' ? 'internal' : clsVal)

const clampDirsForPreset = (dirs: readonly AuthorizedDir[], preset: CabinetPresetId): AuthorizedDir[] =>
  preset === 'cabinet-external'
    ? dirs.map(d => (d.classification == null || d.classification === 'confidential' ? { ...d, classification: 'internal' as const } : d))
    : [...dirs]

function buildSeatToolsCapabilities(
  existingTools: NonNullable<SeatSpec['capabilities']>['tools'] | undefined,
  existingPreset: CabinetPresetId | undefined,
  nextPreset: CabinetPresetId,
  fsMode: 'read-only' | 'read-write',
): Record<string, unknown> {
  const tools: Record<string, unknown> = { ...(existingTools ?? {}) }
  if (existingPreset !== undefined && nextPreset !== existingPreset) {
    if (nextPreset === 'cabinet-external') delete tools.calc
    if (nextPreset !== 'cabinet-general') delete tools.sessionRecall
    // BUG-659: which `disableNativeTools` entries a target tier can inherit is owned by the server
    // (`restrictableNativeToolsForPreset`); a second hand-written copy here drifted and 400'd every
    // tier switch that mentioned `session_recall`. The server converges the list on a preset change,
    // so the client forwards what the principal declared and never guesses.
  }
  tools.fsMode = fsMode
  return tools
}

export interface SeatFormCardProps {
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly state: CabinetStateSnapshot
  readonly store: CabinetClientStore
  readonly draft: SeatDraft
  readonly setDraft: (next: SeatDraft) => void
  readonly onOpenDraft: (next: SeatDraft | undefined) => void
  readonly primarySeatId: string | undefined
  readonly banner: Notice | undefined
  readonly saving: boolean
  readonly lockSave: (fn: () => Promise<unknown>) => void
  readonly picking: boolean
  readonly browseTarget: 'desk' | 'seat-dir' | undefined
  readonly clearBrowse: () => void
  readonly onPickDir: (onPicked: (p: string) => void, initialPath?: string) => void
  readonly renderDirBrowser: (onSelect: (p: string) => void) => ReactElement | null
  readonly clearErr: () => void
  readonly setNotice: (n: Notice | undefined) => void
  readonly setOk: (msg: string) => void
  readonly panelAliveRef: { readonly current: boolean }
  readonly reconcileSeatDraftRevision: (nextRevision: number) => boolean
}

export function SeatFormCard({
  lang,
  t,
  state,
  store,
  draft,
  setDraft,
  onOpenDraft,
  primarySeatId,
  banner,
  saving,
  lockSave,
  picking,
  browseTarget,
  clearBrowse,
  onPickDir,
  renderDirBrowser,
  clearErr,
  setNotice,
  setOk,
  panelAliveRef,
  reconcileSeatDraftRevision,
}: SeatFormCardProps): ReactElement {
  const [advOpen, setAdvOpen] = useState(false)
  const [newDirPath, setNewDirPath] = useState('')
  const [newDirMode, setNewDirMode] = useState<'read' | 'read-write'>('read')
  const [newDirClass, setNewDirClass] = useState<KnowledgeClassification>(
    () => (draft.preset === 'cabinet-external' ? 'internal' : 'confidential'),
  )

  const setD = <K extends keyof SeatDraft>(k: K) => (v: SeatDraft[K]): void => {
    if (panelDrafts.seatDraft != null) setDraft({ ...panelDrafts.seatDraft, [k]: v })
  }
  const fIn = (label: string, key: 'whenToConsult', placeholder: string, minWidth = '200px'): ReactElement =>
    field(label, inp(draft[key], setD(key), { className: cls(sharedStyles.cabIn, styles.inFull), placeholder }), { flex: '1', minWidth })

  const editingPrimary = draft.mode === 'edit' && primarySeatId === draft.id

  const addAuthDir = (): void => {
    const p = newDirPath.trim()
    if (!p) return
    if (!/^(?:\/|~\/)/u.test(p)) {
      setNotice({ text: t('授权目录须为绝对路径或 ~/ 开头。', 'Authorized directory must start with / or ~/.'), tone: 'err', field: 'dir' })
      return
    }
    if (draft.authorizedDirs.some(d => d.path === p && d.mode === newDirMode)) {
      setNotice({ text: t('该授权目录已在列表中。', 'Authorized directory already added.'), tone: 'warn' })
      return
    }
    clearErr()
    const effClass = clampDirClass(draft.preset, newDirClass)
    setDraft({
      ...draft,
      authorizedDirs: [
        ...draft.authorizedDirs,
        { path: p, mode: newDirMode, ...(effClass !== 'confidential' ? { classification: effClass } : {}) },
      ],
    })
    setNewDirPath('')
    if (browseTarget === 'seat-dir') clearBrowse()
  }

  const submitDraft = (): void => {
    if (saving || draft.staleBase === true) return
    const dname = draft.displayName.trim()
    const rawSid = draft.id.trim()
    const sid = draft.mode !== 'edit' && rawSid === '' && dname !== ''
      ? autoSlug('seat', dname, state.manifest.seats.map(s => s.id), 32)
      : rawSid
    const role = draft.roleSummary.trim()
    const color = draft.color.trim()
    const badge = draft.badge.trim() || Array.from(dname)[0] || tr('幕', 'A', lang)
    const pendingDir = draft.mode !== 'clone' ? newDirPath.trim() : ''
    const badAuthDir = draft.mode !== 'clone' && draft.authorizedDirs.some(d => !/^(?:\/|~\/)/u.test(d.path.trim()))
    const advErr = (draft.mode !== 'edit' && (!/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) || state.manifest.seats.some(s => s.id === sid)))
      || !/^#[0-9a-fA-F]{3,8}$/u.test(color) || (pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir)) || badAuthDir
    const errMsg = dname === ''
      ? t('请填写席位显示名称。', 'Display name is required.')
      : draft.mode !== 'edit' && !/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid)
        ? t('席位编号须为小写字母、数字或短横线。', 'Seat ID must use lowercase letters, digits, or hyphens.')
        : draft.mode !== 'edit' && state.manifest.seats.some(s => s.id === sid)
          ? t(`席位编号「${sid}」已存在，请更换。`, `Seat ID "${sid}" already exists.`)
          : role === ''
            ? t('请填写席位职责简介。', 'Role summary is required.')
            : !/^#[0-9a-fA-F]{3,8}$/u.test(color)
              ? t('色值须为十六进制颜色（如 #0f766e）。', 'Color must be a hex color (e.g. #0f766e).')
              : (pendingDir !== '' && !/^(?:\/|~\/)/u.test(pendingDir)) || badAuthDir
                ? t('授权目录须为绝对路径或 ~/ 开头。', 'Authorized directory must start with / or ~/.')
                : undefined
    const errField = dname === '' ? 'display' as const
      : draft.mode !== 'edit' && (!/^[a-z0-9][a-z0-9-]{0,31}$/u.test(sid) || state.manifest.seats.some(s => s.id === sid)) ? 'id' as const
        : role === '' ? 'role' as const
          : !/^#[0-9a-fA-F]{3,8}$/u.test(color) ? 'color' as const
            : 'dir' as const
    if (errMsg != null) {
      if (advErr) setAdvOpen(true)
      setNotice({ text: errMsg, tone: 'err', field: errField })
      requestAnimationFrame(() => {
        const map = {
          display: 'dsha-seat-display-name',
          id: 'dsha-seat-id',
          color: 'dsha-seat-color',
          dir: 'dsha-seat-dir-path',
          role: 'dsha-seat-role-summary',
        } as const
        const el = document.querySelector(`[data-testid="${map[errField]}"]`)
        if (el instanceof HTMLElement) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }) }
      })
      return
    }
    const effDirClass = clampDirClass(draft.preset, newDirClass)
    const baseDirs = clampDirsForPreset(draft.authorizedDirs, draft.preset)
    const authorizedDirs = pendingDir !== '' && !baseDirs.some(d => d.path === pendingDir && d.mode === newDirMode)
      ? [...baseDirs, { path: pendingDir, mode: newDirMode, ...(effDirClass !== 'confidential' ? { classification: effDirClass } : {}) }]
      : baseDirs
    const canConsult = draft.canConsultText.split(',').map(s => s.trim()).filter(Boolean)
    const existingSeat = draft.mode === 'edit' ? state.manifest.seats.find(s => s.id === draft.id) : undefined
    // The edit form only exposes whenToConsult; preserve every other declared routing field.
    const routing: { whenToConsult?: string; cannotHandle?: string; typicalOutputs?: readonly string[] } = {
      ...(existingSeat?.routing ?? {}),
    }
    if (draft.whenToConsult.trim() !== '') routing.whenToConsult = draft.whenToConsult.trim()
    else delete routing.whenToConsult
    const existingCaps = existingSeat?.capabilities
    // The edit form only renders fsMode, skills and reasoningEffort. Preserve every other
    // declarative capability (calc, sessionRecall, disableNativeTools, modelHint, maxTokens) that
    // remains valid on `draft.preset`, while clamping tier-incompatible fields on preset switch (BUG-649).
    const modelProfile = draft.reasoningEffort !== 'inherit'
      ? { ...(existingCaps?.modelProfile ?? {}), reasoningEffort: draft.reasoningEffort }
      : existingCaps?.modelProfile != null
        ? Object.fromEntries(Object.entries(existingCaps.modelProfile).filter(([k]) => k !== 'reasoningEffort'))
        : undefined
    const capabilities = {
      tools: buildSeatToolsCapabilities(existingCaps?.tools, existingSeat?.preset, draft.preset, draft.fsMode),
      ...(existingCaps?.skills != null ? { skills: existingCaps.skills } : {}),
      ...(modelProfile !== undefined ? { modelProfile } : {}),
    }
    const payload: SeatRouteRequest = draft.mode === 'clone'
      ? { action: 'clone', sourceSeatId: draft.sourceSeatId ?? '', id: sid, displayName: dname, roleSummary: role, badge, color }
      : draft.mode === 'edit'
        ? {
          action: 'update',
          seatId: sid,
          ...(draft.baseRevision !== undefined ? { expectedRevision: draft.baseRevision } : {}),
          displayName: dname,
          roleSummary: role,
          preset: draft.preset,
          clearance: draft.clearance,
          badge,
          color,
          canDispatch: draft.canDispatch,
          canConsult,
          // Host replaces the whole routing block when present: send the preserved baseline
          // fields so clearing whenToConsult cannot wipe cannotHandle / typicalOutputs.
          routing,
          capabilities,
          authorizedDirs,
        }
        : {
          action: 'create',
          id: sid,
          displayName: dname,
          roleSummary: role,
          preset: draft.preset,
          clearance: draft.clearance,
          badge,
          color,
          canDispatch: draft.canDispatch,
          canConsult,
          routing,
          capabilities,
          authorizedDirs,
        }
    lockSave(() => {
      clearErr()
      return store.mutateSeat(payload).then((res) => {
        onOpenDraft(undefined)
        setOk('rotated' in res && res.rotated === true
          ? t('席位已保存，已切换新会话。', 'Seat saved; started fresh session.')
          : t('席位已保存。', 'Seat saved.'))
      }, async (e: unknown) => {
        setNotice({ text: fmtSeatErr(e, lang), tone: 'err' })
        if (e instanceof CabinetApiError && e.errorCode === 'revision_conflict') {
          await store.refresh()
          if (panelAliveRef.current) reconcileSeatDraftRevision(store.getSnapshot().manifest.revision)
        }
      })
    })
  }

  return (
    <div className={sharedStyles.cabCard} data-dsha-cab-card="1" data-testid="dsha-seat-form">
      <strong>
        {(() => {
          const srcName = state.manifest.seats.find(s => s.id === draft.sourceSeatId)?.displayName ?? draft.sourceSeatId ?? ''
          const editName = draft.displayName.trim() || state.manifest.seats.find(s => s.id === draft.id)?.displayName || draft.id
          return draft.mode === 'clone'
            ? t(`安全克隆席位（源席位：${srcName}）`, `Safe Clone Seat (${srcName})`)
            : draft.mode === 'edit' ? t(`编辑席位：${editName}`, `Edit Seat: ${editName}`) : t('新增幕僚席位', 'New Advisor Seat')
        })()}
      </strong>
      {draft.mode === 'clone' ? (
        <div className={sharedStyles.cabDiff}>
          <div className={cls(sharedStyles.cabBox, sharedStyles.keep)}>
            <strong>{t('克隆继承项', 'Inherited')}</strong>
            <div>{t('工作档位与密级、角色设定与擅长打法', 'Preset tier, clearance, persona & skills')}</div>
          </div>
          <div className={cls(sharedStyles.cabBox, sharedStyles.drop)}>
            <strong>{t('强制剥离项', 'Stripped for safety')}</strong>
            <div>{t('原席位的私有记忆、授权目录、旧会话与定时日程', 'Private memory, authorized dirs, old sessions & schedules')}</div>
          </div>
        </div>
      ) : null}
      {row([
        <span key="dn">
          {field(t('显示名', 'Display name'),
            inp(draft.displayName, setD('displayName'), tid('dsha-seat-display-name', {
              className: cls(sharedStyles.cabIn, styles.w165),
              placeholder: t('法务顾问', 'Legal Counsel'),
              ...(banner?.tone === 'err' && banner.field === 'display' ? { 'aria-invalid': true, 'aria-describedby': 'dsha-cab-notice' } : {}),
            })))}
        </span>,
        <span key="rs" style={{ flex: '1', minWidth: '200px', display: 'flex' }}>
          {field(
            t('职责简介', 'Role summary'),
            inp(draft.roleSummary, setD('roleSummary'), tid('dsha-seat-role-summary', {
              className: cls(sharedStyles.cabIn, styles.inFull),
              placeholder: t('一句说明职责与把关边界', 'Concise role summary'),
              ...(banner?.tone === 'err' && banner.field === 'role' ? { 'aria-invalid': true, 'aria-describedby': 'dsha-cab-notice' } : {}),
            })),
            { flex: '1', minWidth: '200px' },
          )}
        </span>,
        draft.mode !== 'clone' ? (
          <span key="pr">
            {field(t('能力档位', 'Tier'), sel(draft.preset, (p) => {
              if (p === 'cabinet-external' && newDirClass === 'confidential') setNewDirClass('internal')
              setDraft({
                ...draft,
                preset: p,
                authorizedDirs: clampDirsForPreset(draft.authorizedDirs, p),
                ...(p === 'cabinet-external' ? { clearance: 'internal' } : {}),
                ...(p !== 'cabinet-general' ? { canDispatch: false } : {}),
              })
            }, (['cabinet-general', 'cabinet-external', 'cabinet-sealed'] as const).map(p => [p, tierLabel(p, lang)] as const),
            tid('dsha-seat-preset', {
              disabled: editingPrimary,
              title: editingPrimary ? t('主入口席位须保持综合协调档', 'Primary seat stays on General tier') : undefined,
            })))}
          </span>
        ) : null,
      ])}
      <details
        className={sharedStyles.advDetails}
        data-testid="dsha-seat-form-advanced"
        open={advOpen}
        onToggle={(e) => { setAdvOpen(e.currentTarget.open) }}
      >
        <summary className={sharedStyles.advSummary}>
          {t('高级安全与权限设置（编号、授权目录与密级）', 'Advanced permissions, folders & technical ID')}
        </summary>
        <div className={sharedStyles.viewStack} style={{ marginTop: '8px' }}>
          {row(([
            ['id', 'dsha-seat-id', '席位编号', 'Seat ID', '185px', '留空自动生成（小写字母、数字或短横线）', 'Auto if blank (a-z, 0-9, -)', draft.mode === 'edit'],
            ['badge', 'dsha-seat-badge', '徽章', 'Badge', '56px', '幕', 'A', false],
            ['color', 'dsha-seat-color', '色值', 'Color', '88px', '#0f766e', '#0f766e', false],
          ] as const).map(([k, idKey, zl, el, w, zp, ep, dis]) => (
            <span key={k}>
              {field(t(zl, el), inp(
                draft[k],
                setD(k),
                tid(idKey, {
                  style: { width: w },
                  disabled: dis,
                  placeholder: t(zp, ep),
                  ...(banner?.tone === 'err' && banner.field === k ? { 'aria-invalid': true, 'aria-describedby': 'dsha-cab-notice' } : {}),
                }),
              ))}
            </span>
          )))}
          {draft.mode !== 'clone' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {row([
                <span key="cl">
                  {field(t('保密级别', 'Clearance'), sel(draft.clearance, setD('clearance'),
                    [['internal', clearanceLabel('internal', lang)], ['confidential', clearanceLabel('confidential', lang)]],
                    { disabled: draft.preset === 'cabinet-external' }))}
                </span>,
                <label key="cd" className={sharedStyles.cabRow} style={{ fontSize: '12px', alignSelf: 'flex-end', paddingBottom: '6px', gap: '6px' }}>
                  <input
                    type="checkbox"
                    data-testid="dsha-seat-can-dispatch"
                    disabled={editingPrimary || draft.preset !== 'cabinet-general'}
                    checked={draft.canDispatch}
                    onChange={(e) => { setD('canDispatch')(e.target.checked) }}
                  />
                  {t('允许跨席调度', 'Can dispatch')}
                </label>,
              ])}
              {(() => {
                const selectedIds = new Set(draft.canConsultText.split(',').map(s => s.trim()).filter(Boolean))
                const seatById = new Map(state.manifest.seats.map(s => [s.id, s]))
                const candidates: Array<{ id: string; label: string }> = state.manifest.seats
                  .filter(s => !s.disabled && s.id !== draft.id)
                  .map(s => ({ id: s.id, label: s.displayName }))
                for (const id of selectedIds) {
                  if (candidates.some(c => c.id === id)) continue
                  const existing = seatById.get(id)
                  const suffix = id === draft.id
                    ? t('（自身，建议取消）', ' (self, uncheck)')
                    : existing?.disabled === true
                      ? t('（已停用）', ' (disabled)')
                      : t('（无效编号，建议取消）', ' (unknown, uncheck)')
                  candidates.push({ id, label: `${existing?.displayName ?? id}${suffix}` })
                }
                if (candidates.length === 0) return null
                return (
                  <div className={styles.cabLbl} data-testid="dsha-seat-consult-group">
                    <span>{t('可咨询席位', 'Consultable seats')}</span>
                    <div className={cls(sharedStyles.cabRow, styles.wrapG4)}>
                      {candidates.map(c => (
                        <label key={c.id} className={sharedStyles.cabRow} style={{ fontSize: '12px', gap: '4px' }}>
                          <input
                            type="checkbox"
                            data-testid={`dsha-seat-consult-${c.id}`}
                            checked={selectedIds.has(c.id)}
                            onChange={(e) => {
                              const next = new Set(selectedIds)
                              if (e.target.checked) next.add(c.id)
                              else next.delete(c.id)
                              setD('canConsultText')([...next].join(', '))
                            }}
                          />
                          {c.label}
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })()}
              {row([
                <span key="wtc" style={{ flex: '1', minWidth: '200px', display: 'flex' }}>
                  {fIn(t('何时请托（路由提示）', 'When to consult'), 'whenToConsult', t('如：合同审查、风险条款核对', 'e.g. Contract review & risk clauses'))}
                </span>,
                <span key="fsm">
                  {field(t('文件写入', 'FS mode'), sel(draft.fsMode, setD('fsMode'),
                    [['read-write', t('允许工作台读写', 'read-write')], ['read-only', t('只读（不可改写文件）', 'read-only')]]))}
                </span>,
                <span key="re">
                  {field(t('推理深度', 'Reasoning'), sel(draft.reasoningEffort, setD('reasoningEffort'),
                    (['inherit', 'off', 'low', 'medium', 'high', 'max'] as const).map(e => [e, effortLabel(e, lang)])))}
                </span>,
              ])}
              {(draft.mode === 'edit' && (state.knowledgeBySeat?.[draft.id]?.length ?? 0) > 0) ? row([
                <span key="klbl" className={sharedStyles.readerLabel}>{t('已挂载知识库：', 'Knowledge:')}</span>,
                ...(state.knowledgeBySeat?.[draft.id] ?? []).map(k => (
                  <NTag key={k.id} tone={k.classification === 'confidential' ? 'warning' : 'outline'}>
                    {`${k.title} · ${dirClassLabel(k.classification, lang)} · ${t(`${k.docCount} 份`, pluralEn(k.docCount, 'doc', 'docs'))}`}
                  </NTag>
                )),
              ], { className: styles.wrapG4 }) : null}
              <div className={sharedStyles.readerLabel}>{t('显式授权业务目录', 'Authorized business directories')}</div>
              {draft.authorizedDirs.map((d, idx) => row([
                <span key="p" className={cls(sharedStyles.readerMono, sharedStyles.f11)}>
                  {`${d.path} [${d.mode === 'read-write' ? t('读写', 'read-write') : t('只读', 'read')} · ${dirClassLabel(d.classification, lang)}]`}
                </span>,
                btn('ghost', NIcon('Close', 12), () => { setD('authorizedDirs')(draft.authorizedDirs.filter((_, i) => i !== idx)) }, {
                  key: 'del',
                  'aria-label': t(`移除授权目录 ${d.path}`, `Remove authorized directory ${d.path}`),
                }),
              ], { key: `${d.path}:${idx}` }))}
              {row([
                inp(newDirPath, setNewDirPath, tid('dsha-seat-dir-path', {
                  key: 'path',
                  className: cls(sharedStyles.cabIn, styles.flex1),
                  placeholder: t('输入目录路径（支持 ~/）或点选', '/path/to/folder'),
                  'aria-label': t('目录路径', 'Directory path'),
                  ...(banner?.tone === 'err' && banner.field === 'dir' ? { 'aria-invalid': true, 'aria-describedby': 'dsha-seat-dir-err' } : {}),
                })),
                <span key="mode">
                  {sel(
                    newDirMode,
                    setNewDirMode,
                    [['read', t('只读', 'read')], ['read-write', t('读写', 'read-write')]],
                    { 'aria-label': t('访问模式', 'Access mode') },
                  )}
                </span>,
                <span key="cls">
                  {sel(clampDirClass(draft.preset, newDirClass), setNewDirClass, [
                    ...(draft.preset !== 'cabinet-external' ? [['confidential', t('机密', 'confidential')] as const] : []),
                    ['internal', t('内部', 'internal')],
                    ['public', t('公开', 'public')],
                  ], { 'aria-label': t('目录密级', 'Directory classification') })}
                </span>,
                btn(
                  'outline',
                  t('选目录', 'Pick'),
                  () => { onPickDir(setNewDirPath, newDirPath) },
                  tid('dsha-seat-dir-pick', { key: 'pick', disabled: picking }),
                ),
                btn('outline', t('添加', 'Add'), addAuthDir, { key: 'add' }),
              ])}
              {banner?.tone === 'err' && banner.field === 'dir' ? (
                <div
                  id="dsha-seat-dir-err"
                  data-testid="dsha-seat-dir-error"
                  role="alert"
                  className={cls(sharedStyles.cabNotice, sharedStyles.err)}
                >
                  <span>{banner.text}</span>
                </div>
              ) : null}
              {renderDirBrowser(setNewDirPath)}
            </div>
          ) : null}
        </div>
      </details>
      {row([
        draft.mode === 'edit' && draft.staleBase === true ? btn('outline', t('载入最新配置', 'Load latest settings'), () => {
          const latest = store.getSnapshot().manifest.seats.find(s => s.id === draft.id)
          if (latest === undefined) return
          setNotice(undefined)
          onOpenDraft(seatDraftFromSeat(latest, store.getSnapshot().manifest.revision))
        }, tid('dsha-seat-reload-latest', { key: 'reload' })) : null,
        btn(
          'primary',
          saving ? t('保存中…', 'Saving…') : t('保存', 'Save'),
          submitDraft,
          tid('dsha-seat-submit', { key: 'save', disabled: saving || draft.staleBase === true, 'aria-busy': saving }),
        ),
        btn('outline', t('取消', 'Cancel'), () => { onOpenDraft(undefined) }, { key: 'cancel', disabled: saving }),
      ])}
    </div>
  )
}
