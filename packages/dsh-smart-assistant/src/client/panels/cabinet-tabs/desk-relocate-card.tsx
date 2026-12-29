/**
 * Advanced collapsible card for desk-path validation, atomic relocation, and sub-tab links.
 */
import type { ReactElement } from 'react'
import type { CabinetClientStore } from '../../contract/api'
import { useVersionedAsync } from '../../contract/hooks'
import { tr } from '../../contract/i18n'
import { NTag, cabRow as row, cls, nTag, smBtn as btn, tid } from '../../contract/primitives'
import sharedStyles from '../../contract/shared.module.css'
import styles from '../panels.module.css'
import { deskErrText, deskWarnText, inp, type Notice } from './shared'

const RELOCATE_STEPS = (lang: 'zh' | 'en'): readonly string[] =>
  tr(
    '1.校验目录,2.迁移文件并补齐骨架,3.新建会话,4.迁入日程,5.切换清单,6.归档旧台',
    '1.Validated,2.Migrated files & scaffolded,3.New sessions,4.Migrated schedules,5.Switched manifest,6.Archived old',
    lang,
  ).split(',')

export interface DeskRelocateCardProps {
  readonly lang: 'zh' | 'en'
  readonly t: (zh: string, en: string) => string
  readonly store: CabinetClientStore
  readonly deskInput: string
  readonly setDeskInput: (v: string) => void
  readonly isRelocating: boolean
  readonly relocateDone: boolean
  readonly picking: boolean
  readonly browseOpen: boolean
  readonly subTabBtns: readonly ReactElement[]
  readonly onPickDesk: () => void
  readonly onRequestRelocate: () => void
  readonly setNotice: (n: Notice | undefined) => void
  readonly setErr: (e: unknown) => void
  readonly dirBrowser: ReactElement | null
}

export function DeskRelocateCard({
  lang,
  t,
  store,
  deskInput,
  setDeskInput,
  isRelocating,
  relocateDone,
  picking,
  browseOpen,
  subTabBtns,
  onPickDesk,
  onRequestRelocate,
  setNotice,
  setErr,
  dirBrowser,
}: DeskRelocateCardProps): ReactElement {
  const validateReq = useVersionedAsync()
  return (
    <details
      className={cls(sharedStyles.cabCard, sharedStyles.advDetails)}
      data-dsha-cab-card="1"
      data-testid="dsha-desk-advanced"
      open={isRelocating || relocateDone || browseOpen}
    >
      <summary className={sharedStyles.advSummary}>
        {t('高级设置、席位人设与安全审计', 'Advanced: Desk relocation, personas & audit')}
      </summary>
      {row(subTabBtns, { className: styles.mt10 })}
      <div className={styles.mt10}>
        <label htmlFor="dsha-desk-input" className={styles.cabLbl}>
          {t('当前工作台文件根', 'Desk workspace root')}
        </label>
        <div className={sharedStyles.viewMuted}>
          {t(
            '迁移将复制文件并切换全部席位到新目录与新会话，原目录会完整保留。',
            'Relocation copies desk files and rotates every seat to the new directory; the old desk stays intact.',
          )}
        </div>
      </div>
      {row([
        inp(deskInput, setDeskInput, tid('dsha-desk-input', {
          key: 'desk',
          id: 'dsha-desk-input',
          className: cls(sharedStyles.cabIn, styles.inDesk),
          disabled: isRelocating,
          placeholder: t('工作台绝对路径，支持 ~/', 'Absolute desk path, ~/ supported'),
        })),
        btn(
          'outline',
          picking ? t('选择中…', 'Picking…') : t('选择目录', 'Pick dir'),
          onPickDesk,
          tid('dsha-desk-pick', { key: 'pick', disabled: picking || isRelocating }),
        ),
        btn('outline', t('校验', 'Validate'), () => {
          store.clearRelocateFeedback()
          void validateReq.run(
            ({ signal }) => store.deskOp({ action: 'validate', deskDir: deskInput }, signal),
            {
              onSuccess: (r) => {
                const w = deskWarnText(r, lang)
                setNotice(
                  !r.ok
                    ? { text: deskErrText(r, lang), tone: 'err' }
                    : w.length > 0
                      ? { text: w.join(lang === 'zh' ? '；' : ' · '), tone: 'warn' }
                      : { text: t('路径校验通过，干净可用。', 'Desk path valid.'), tone: 'ok' },
                )
              },
              onError: setErr,
            },
          )
        }, { key: 'val', disabled: isRelocating }),
        btn(
          'primary',
          isRelocating ? t('搬家中…', 'Relocating…') : t('切换并搬家', 'Relocate'),
          onRequestRelocate,
          tid('dsha-desk-relocate', { key: 'rel', disabled: isRelocating, 'aria-busy': isRelocating }),
        ),
      ], { className: styles.mt10 })}
      {isRelocating
        ? row(
          [<span key="w">{nTag('warning', t('正在整理记忆并原子切换全部席位…', 'Consolidating & relocating all seats…'))}</span>],
          tid('dsha-relocate-busy'),
        )
        : null}
      {(!isRelocating && relocateDone)
        ? row(RELOCATE_STEPS(lang).map(rs => <NTag key={rs} tone="success">{`✓ ${rs}`}</NTag>), tid('dsha-relocate-steps'))
        : null}
      {dirBrowser}
    </details>
  )
}
