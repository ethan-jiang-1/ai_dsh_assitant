/**
 * Advisor Persona (`SOUL.md`) editor tab (`tab === 'brain'`) inside Cabinet Room.
 * Owns file loading, conflict detection, and draft syncing via `panelDrafts.files`.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { CabinetApiError, type CabinetClientStore, type CabinetStateSnapshot } from '../../contract/api'
import { useLatest, useVersionedAsync } from '../../contract/hooks'
import { NTag, cabBetween as between, cabCard as card, cabRow as row, onVal, smBtn as btn, tid } from '../../contract/primitives'
import sharedStyles from '../../contract/shared.module.css'
import styles from '../panels.module.css'
import { panelDrafts, sel, type Notice } from './shared'

export interface PersonaTabProps {
  readonly t: (zh: string, en: string) => string
  readonly state: CabinetStateSnapshot
  readonly store: CabinetClientStore
  readonly saving: boolean
  readonly lockSave: (fn: () => Promise<unknown>) => void
  readonly clearErr: () => void
  readonly setErr: (e: unknown) => void
  readonly setOk: (msg: string) => void
  readonly setNotice: (n: Notice | undefined) => void
  readonly onGuardDirty: (zh: string, en: string, proceed: () => void) => void
  readonly panelAliveRef: { readonly current: boolean }
  readonly brainGuardRef: { current: { dirty: boolean; fileKey: string } }
}

export function PersonaTab({
  t,
  state,
  store,
  saving,
  lockSave,
  clearErr,
  setErr,
  setOk,
  setNotice,
  onGuardDirty,
  panelAliveRef,
  brainGuardRef,
}: PersonaTabProps): ReactElement {
  const [fileKey, setFileKeyState] = useState(() => panelDrafts.fileKey)
  const [fileText, setFileText] = useState('')
  const [savedText, setSavedText] = useState('')
  const [savedSha, setSavedSha] = useState<string>()
  const [fileLoad, setFileLoad] = useState<{ state: 'loading' | 'ready' | 'error'; key?: string }>({ state: 'loading' })
  const [fileConflict, setFileConflict] = useState(false)
  const [fileReloadTick, setFileReloadTick] = useState(0)

  const diskShaRef = useRef<string | undefined>(undefined)
  const mountedRef = useRef(true)
  const fileLoadReq = useVersionedAsync()

  const setFileKey = (k: string): void => {
    panelDrafts.fileKey = k
    setFileKeyState(k)
    setFileConflict(false)
  }

  const fileKeys = state.manifest.seats.map(s => `advisors/${s.id}/SOUL.md`)
  const activeFileKey = fileKeys.includes(fileKey) ? fileKey : (fileKeys[0] ?? '')
  const fileReady = activeFileKey !== '' && fileLoad.state === 'ready' && fileLoad.key === activeFileKey
  const fileDirty = fileReady && fileText !== savedText

  const fileKeyRef = useRef(activeFileKey)
  const fileTextRef = useRef(fileText)
  fileKeyRef.current = activeFileKey
  fileTextRef.current = fileText
  brainGuardRef.current = { dirty: fileDirty, fileKey: activeFileKey }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      brainGuardRef.current = { dirty: false, fileKey: '' }
    }
  }, [brainGuardRef])

  const onEditFile = (v: string): void => {
    setFileText(v)
    if (v !== savedText) {
      const existing = panelDrafts.files.get(fileKeyRef.current)
      panelDrafts.files.set(fileKeyRef.current, {
        draft: v,
        base: existing?.base ?? savedText,
        baseSha: existing?.baseSha ?? savedSha,
      })
    } else {
      panelDrafts.files.delete(fileKeyRef.current)
      setFileConflict(false)
      setSavedSha(diskShaRef.current)
    }
  }

  const applyFile = useCallback((key: string, r: { content: string; sha256?: string }, overwriteText: boolean): void => {
    panelDrafts.files.delete(key)
    diskShaRef.current = r.sha256
    setSavedText(r.content)
    setSavedSha(r.sha256)
    setFileLoad({ state: 'ready', key })
    if (overwriteText) setFileText(r.content)
  }, [])

  const reloadLatestFile = (): void => {
    if (activeFileKey === '') return
    setNotice(undefined)
    setFileConflict(false)
    void fileLoadReq.run(
      ({ signal }) => store.readFile(activeFileKey, signal),
      {
        onSuccess: (r) => {
          applyFile(activeFileKey, r, true)
          if (panelAliveRef.current) setOk(t('已载入磁盘最新内容。', 'Loaded the latest on-disk version.'))
        },
        onError: setErr,
      },
    )
  }

  const latestText = useLatest({ t, setErr, setNotice, run: fileLoadReq.run, invalidate: fileLoadReq.invalidate })
  useEffect(() => {
    const { invalidate } = latestText.current
    if (activeFileKey === '') {
      invalidate()
      return undefined
    }
    setFileLoad({ state: 'loading' })
    if (!panelDrafts.files.has(activeFileKey)) { setFileText(''); setSavedText('') }
    void latestText.current.run(
      ({ signal }) => store.readFile(activeFileKey, signal),
      {
        onSuccess: (r) => {
          const cached = panelDrafts.files.get(activeFileKey)
          diskShaRef.current = r.sha256
          if (cached == null) applyFile(activeFileKey, r, true)
          else {
            const diskChanged = cached.base !== r.content
            setSavedText(r.content)
            // Preserve the draft baseline SHA so saving against a modified disk file triggers 409 instead of overwriting.
            setSavedSha(diskChanged ? cached.baseSha : (cached.baseSha ?? r.sha256))
            setFileLoad({ state: 'ready', key: activeFileKey })
            setFileText(cached.draft)
            if (diskChanged) {
              setFileConflict(true)
              latestText.current.setNotice({
                text: latestText.current.t(
                  '磁盘文件在离开期间已被更新，已保留你未保存的草稿；请先载入最新内容核对后再保存，或放弃修改。',
                  'Disk file changed while away; kept your unsaved draft. Reload the latest version before saving or discard your draft.',
                ),
                tone: 'warn',
              })
            }
          }
        },
        onError: (e: unknown) => {
          setFileLoad({ state: 'error' })
          latestText.current.setErr(e)
        },
      },
    )
    return () => { invalidate() }
  }, [activeFileKey, latestText, fileReloadTick, store, applyFile])

  return (
    <div className={styles.col14}>
      {card([
        between([
          row([
            <span key="sel">
              {sel(activeFileKey, (nextK) => {
                onGuardDirty(
                  '当前文件有未保存的修改，切换将放弃改动，是否继续？',
                  'Discard unsaved edits and switch file?',
                  () => { setNotice(undefined); setFileKey(nextK) },
                )
              }, fileKeys.map((k) => {
                const seatObj = state.manifest.seats.find(s => `advisors/${s.id}/SOUL.md` === k)
                return [k, seatObj ? t(`${seatObj.displayName} · 角色设定`, `${seatObj.displayName} · Persona`) : k] as const
              }), tid('dsha-file-select', { 'aria-label': t('选择要编辑的角色设定', 'Choose a seat persona to edit') }))}
            </span>,
            fileDirty ? <NTag key="fd" data-testid="dsha-file-dirty" tone="warning">{t('未保存', 'Unsaved')}</NTag> : null,
          ], { key: 'l' }),
          btn('primary', saving ? t('保存中…', 'Saving…') : t('保存人设', 'Save Persona'), () => {
            if (!fileReady) return
            lockSave(() => {
              clearErr()
              const saveKey = activeFileKey
              const saveContent = fileText
              return store.saveFile(saveKey, saveContent, savedSha).then(async (res) => {
                const returnedSha = res.sha256.trim() !== '' ? res.sha256.trim() : undefined
                const refreshedSha = returnedSha ?? (await store.readFile(saveKey).catch(() => undefined))?.sha256.trim()
                const nextSha = refreshedSha != null && refreshedSha !== '' ? refreshedSha : savedSha
                const currentDraft = panelDrafts.files.get(saveKey)
                const typedInFlight = fileKeyRef.current === saveKey
                  ? fileTextRef.current !== saveContent
                  : (currentDraft != null && currentDraft.draft !== saveContent)
                if (typedInFlight) {
                  const latestTextVal = fileKeyRef.current === saveKey ? fileTextRef.current : (currentDraft?.draft ?? saveContent)
                  panelDrafts.files.set(saveKey, { draft: latestTextVal, base: saveContent, baseSha: nextSha })
                  if (mountedRef.current && fileKeyRef.current === saveKey) {
                    diskShaRef.current = nextSha
                    setSavedText(saveContent)
                    setSavedSha(nextSha)
                    setFileConflict(false)
                  }
                } else if (mountedRef.current && fileKeyRef.current === saveKey) {
                  setFileConflict(false)
                  applyFile(saveKey, { content: saveContent, ...(nextSha != null ? { sha256: nextSha } : {}) }, false)
                } else {
                  panelDrafts.files.delete(saveKey)
                }
                if (panelAliveRef.current) setOk(t('文件已保存。', 'File saved.'))
              }, (e: unknown) => {
                if (!panelAliveRef.current) return
                const isFileConflict = e instanceof CabinetApiError
                  && e.errorCode === 'file_modified'
                  && fileKeyRef.current === saveKey
                if (mountedRef.current && isFileConflict) {
                  setFileConflict(true)
                }
                setErr(e)
              })
            })
          }, tid('dsha-file-save', { key: 's', disabled: !fileReady || saving, 'aria-busy': saving })),
        ], { key: 'head' }),
        fileLoad.state === 'error' ? row([
          <span key="msg" className={sharedStyles.viewMuted}>
            {t('人设文件读取失败，编辑器已锁定。', 'Persona file failed to load; the editor is locked.')}
          </span>,
          btn('outline', t('重试读取', 'Retry read'), () => { setFileReloadTick(n => n + 1) }, tid('dsha-file-retry', { key: 'retry' })),
        ], { key: 'load-err', className: sharedStyles.mt8 }) : null,
        fileConflict ? row([
          <span key="msg" className={sharedStyles.viewMuted}>
            {t('磁盘文件已被其他改动更新；当前草稿尚未保存。', 'The on-disk file changed; your draft is not saved yet.')}
          </span>,
          btn('outline', t('载入磁盘最新内容', 'Load latest on disk'), () => {
            onGuardDirty(
              '载入磁盘最新内容会放弃当前草稿，是否继续？',
              'Loading the latest disk version discards your draft. Continue?',
              reloadLatestFile,
            )
          }, { key: 'reload' }),
          btn('ghost', t('保留草稿', 'Keep draft'), () => { setFileConflict(false) }, { key: 'keep' }),
        ], { key: 'conflict', className: sharedStyles.mt8 }) : null,
        <textarea
          key="ed"
          data-testid="dsha-file-editor"
          className={sharedStyles.cabTa}
          aria-label={t(
            `角色设定正文：${state.manifest.seats.find(s => `advisors/${s.id}/SOUL.md` === activeFileKey)?.displayName ?? ''}`,
            `Seat persona content: ${state.manifest.seats.find(s => `advisors/${s.id}/SOUL.md` === activeFileKey)?.displayName ?? activeFileKey}`,
          )}
          disabled={!fileReady}
          value={fileText}
          onChange={onVal(onEditFile)}
        />,
      ], { key: 'ed-card' })}
    </div>
  )
}
