/** Direct bridge to `@deepseek-ai/dsh-client-ui-primitives` + `shell.overlay` Toast bus with defensive fallbacks. */
import * as DshPrimitives from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Fragment, useEffect, useId, useRef, useState, type ChangeEvent, type CSSProperties, type ComponentType, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'
import { useT } from './i18n'
import type { ClientContext } from './contracts'
import primStyles from './primitives.module.css'
import sharedStyles from './shared.module.css'

export const cls = (...parts: ReadonlyArray<string | false | null | undefined>): string => parts.filter(Boolean).join(' ')

const CAB_TAG_TONE_CLASS = {
  ok: sharedStyles.ok,
  warn: sharedStyles.warn,
  err: sharedStyles.err,
  run: sharedStyles.run,
} as const

/**
 * Collapse a one-element children array so React sees a single child, not a list.
 *
 * `card([x])` and `muted(x)` both hand React an array, and React requires a key for every element
 * of an array regardless of length — so a wrapper that is not a list at all still produced
 * "each child in a list should have a unique key" warnings. Length-1 arrays are collapsed here;
 * genuine multi-child lists keep their array shape and still need keys at the call site.
 */
export const childOrList = (children: ReactNode): ReactNode =>
  Array.isArray(children) && children.length === 1 ? (children[0] as ReactNode) : children

const isComp = (v: unknown): v is ComponentType<Record<string, unknown>> =>
  typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)

const primComp = (key: keyof typeof DshPrimitives): ComponentType<Record<string, unknown>> | undefined => {
  const c: unknown = DshPrimitives[key]
  return isComp(c) ? c : undefined
}

export type NativeIconName =
  | 'Search' | 'Plus' | 'Edit' | 'Check' | 'Close' | 'Refresh' | 'Warning' | 'Clock'
  | 'Ellipsis' | 'ChevronRight' | 'DeliverDoc' | 'Think' | 'Trash' | 'Copy' | 'Link' | 'ChevronDown'
  | 'Archive' | 'Unarchive'

const ICON_KEYS: Readonly<Record<NativeIconName, keyof typeof DshPrimitives>> = {
  Search: 'IconSearchOutlineRegular',
  Plus: 'IconPlusOutlineRegular',
  Edit: 'IconEditOutlineRegular',
  Check: 'IconCheckOutlineRegular',
  Close: 'IconCloseOutlineRegular',
  Refresh: 'IconRefreshOutlineRegular',
  Warning: 'IconWarningOutlineRegular',
  Clock: 'IconClockOutlineRegular',
  Ellipsis: 'IconEllipsisOutlineRegular',
  ChevronRight: 'IconChevronRightOutlineRegular',
  ChevronDown: 'IconChevronDownOutlineRegular',
  DeliverDoc: 'IconDeliverDocRegular',
  Think: 'IconThinkOutlineRegular',
  Trash: 'IconTrashOutlineRegular',
  Copy: 'IconCopyOutlineRegular',
  Link: 'IconLinkOutlineRegular',
  Archive: 'IconArchiveOutlineRegular',
  Unarchive: 'IconUnarchiveOutlineRegular',
}

const FB_GLYPH: Readonly<Record<NativeIconName, string>> = {
  Search: '⌕',
  Plus: '+',
  Edit: '✎',
  Check: '✓',
  Close: '×',
  Refresh: '↻',
  Warning: '!',
  Clock: '◷',
  Ellipsis: '⋯',
  ChevronRight: '›',
  ChevronDown: '▾',
  DeliverDoc: '▤',
  Think: '✦',
  Trash: '⌫',
  Copy: '❐',
  Link: '↗',
  Archive: '▤',
  Unarchive: '↩',
}

export function NIcon(name: NativeIconName, size = 14, className?: string): ReactElement {
  const Icon = primComp(ICON_KEYS[name])
  if (Icon !== undefined) {
    return <Icon size={size} {...(className ? { className } : {})} />
  }
  return (
    <span
      {...(className ? { className } : {})}
      aria-hidden={true}
      style={{ fontSize: `${size}px`, lineHeight: 1, display: 'inline-flex', alignItems: 'center' }}
    >
      {FB_GLYPH[name]}
    </span>
  )
}

export interface NButtonProps {
  variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'
  size?: 'sm' | 'md'
  icon?: ReactNode
  className?: string | undefined
  disabled?: boolean | undefined
  title?: string | undefined
  readonly 'aria-label'?: string | undefined
  readonly 'aria-busy'?: boolean | undefined
  readonly 'aria-expanded'?: boolean | undefined
  readonly 'data-testid'?: string | undefined
  style?: CSSProperties | undefined
  onClick?: ((e: unknown) => void) | undefined
  children?: ReactNode
}

export function NButton(props: NButtonProps): ReactElement {
  const NativeButton = primComp('Button')
  if (NativeButton !== undefined) {
    return <NativeButton {...props} />
  }
  const { variant = 'outline', icon, className, children, size: _size, ...rest } = props
  return (
    <button
      type="button"
      className={cls(primStyles.readerBtn, variant === 'primary' && primStyles.pri, className)}
      {...rest}
    >
      {icon ?? null}
      {children}
    </button>
  )
}

export const smBtn = (
  variant: 'primary' | 'ghost' | 'outline',
  children: ReactNode,
  onClick: () => void,
  extra?: Partial<Omit<NButtonProps, 'variant' | 'size' | 'onClick' | 'children'>> & { key?: string | undefined },
): ReactElement => {
  const { key, ...rest } = extra ?? {}
  return <NButton key={key} variant={variant} size="sm" onClick={onClick} {...rest}>{children}</NButton>
}

export const cabRow = (
  kids: ReactNode,
  extra?: { className?: string | undefined; style?: CSSProperties | undefined; key?: string | undefined; 'data-testid'?: string | undefined },
): ReactElement => {
  const { key, className, ...rest } = extra ?? {}
  return <div key={key} className={cls(sharedStyles.cabRow, className)} {...rest}>{childOrList(kids)}</div>
}

export const cabBetween = (
  kids: ReactNode,
  extra?: { className?: string | undefined; style?: CSSProperties | undefined; key?: string | undefined; 'data-testid'?: string | undefined },
): ReactElement => {
  const { key, className, ...rest } = extra ?? {}
  return <div key={key} className={cls(sharedStyles.cabRow, sharedStyles.between, className)} {...rest}>{childOrList(kids)}</div>
}

export const cabCard = (
  kids: ReactNode,
  extra?: { className?: string | undefined; style?: CSSProperties | undefined; key?: string | undefined; 'data-testid'?: string | undefined },
): ReactElement => {
  const { key, className, ...rest } = extra ?? {}
  return <div key={key} className={cls(sharedStyles.cabCard, className)} data-dsha-cab-card="1" {...rest}>{childOrList(kids)}</div>
}

export const cabStack = (
  kids: ReactNode,
  extra?: { className?: string | undefined; style?: CSSProperties | undefined; key?: string | undefined; 'data-testid'?: string | undefined },
): ReactElement => {
  const { key, className, ...rest } = extra ?? {}
  return <div key={key} className={cls(sharedStyles.viewStack, className)} {...rest}>{childOrList(kids)}</div>
}

export const cabMuted = (...kids: ReactNode[]): ReactElement => (
  <div className={sharedStyles.viewMuted}>{tailSlots(kids)}</div>
)

/**
 * Give an element a key without adding a DOM node.
 *
 * Most helpers here accept `extra.key`, but a few (`cabMuted`, a local `emptyRow`) render a fixed
 * wrapper and offer no key channel. React still requires a key when such an element is one member of
 * a children array, so those sites wrap in a keyed Fragment instead of growing the helper API.
 */
export const keyed = (key: string, node: ReactNode): ReactElement => <Fragment key={key}>{node}</Fragment>

/**
 * Key a positional trailing-slot list (a `pill`'s count, primary action, dismiss action...).
 *
 * These tails are not data — position is the role, and the same pill always renders the same
 * sequence — so the index is a stable identity here. Anything driven by a changing collection must
 * carry a real key instead.
 */
export const tailSlots = (slots: ReactNode): ReactNode =>
  Array.isArray(slots) ? (slots as ReactNode[]).map((node, i) => <Fragment key={String(i)}>{node}</Fragment>) : slots

export const tid = <T extends Record<string, unknown> = Record<string, never>>(
  id: string,
  extra?: T,
): T & { readonly 'data-testid': string } => ({ ...(extra as T), 'data-testid': id })

export type TagTone = 'outline' | 'solid' | 'neutral' | 'quiet' | 'success' | 'info' | 'warning' | 'danger'

export const cabTag = (
  text: ReactNode,
  mod: '' | 'ok' | 'warn' | 'err' | 'run' = '',
  extra?: { className?: string | undefined; 'data-testid'?: string | undefined; key?: string | undefined },
): ReactElement => {
  const { key, className, ...rest } = extra ?? {}
  return <span key={key} className={cls(sharedStyles.cabTag, mod !== '' && CAB_TAG_TONE_CLASS[mod], className)} {...rest}>{text}</span>
}

export const rdrBtn = (
  label: ReactNode,
  onClick: () => void,
  opts?: { pri?: boolean; disabled?: boolean; testId?: string; style?: CSSProperties; key?: string },
): ReactElement => (
  <button
    key={opts?.key}
    type="button"
    className={cls(primStyles.readerBtn, opts?.pri && primStyles.pri)}
    {...(opts?.disabled !== undefined ? { disabled: opts.disabled } : {})}
    {...(opts?.testId ? { 'data-testid': opts.testId } : {})}
    {...(opts?.style ? { style: opts.style } : {})}
    onClick={onClick}
  >
    {label}
  </button>
)

export const onVal = (fn: (v: string) => void) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>): void => {
  fn(e.target.value)
}

export function useBusyLock(): readonly [boolean, (fn: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  return [busy, (fn) => {
    if (lock.current) return
    const previousFocus = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    lock.current = true
    setBusy(true)
    // The thunk runs only after the synchronous lock is held; callers can therefore create their
    // RPC inside it without a double-click slipping a second request ahead of the guard.
    let work: Promise<unknown>
    try {
      work = fn()
    } catch (e: unknown) {
      work = Promise.reject(e instanceof Error ? e : new Error(String(e)))
    }
    // Rejection is handled here so a forgotten catch (or a synchronously throwing thunk) misses
    // no handler; callers that own error feedback attach their own catch to the returned work.
    void work.catch(() => undefined).then(() => {
      lock.current = false
      setBusy(false)
      // Disabling the focused button moves focus to <body>. Restore it once the control is
      // re-enabled, unless the user has already moved focus elsewhere.
      if (previousFocus != null && typeof document !== 'undefined' && document.activeElement === document.body) {
        setTimeout(() => {
          if (document.contains(previousFocus) && !previousFocus.hasAttribute('disabled')) {
            previousFocus.focus({ preventScroll: true })
          }
        }, 0)
      }
    })
  }]
}

export const pageShell = (
  testId: string,
  ariaLabel: string,
  headLeft: ReactNode,
  headRight: ReactNode,
  body: ReactNode,
  overlay?: ReactNode,
  bodyProps?: { role?: 'tabpanel'; id?: string; 'aria-labelledby'?: string },
): ReactElement => (
  <section className={primStyles.page} aria-label={ariaLabel} data-testid={testId} data-dsha-page="1">
    <div className={primStyles.pageScroll}>
      <div className={sharedStyles.pageContent} data-dsha-page-content="1">
        <div className={primStyles.pageHead} data-dsha-page-head="1">
          {headLeft}
          {headRight}
        </div>
        {bodyProps === undefined
          ? tailSlots(body)
          : <div className={sharedStyles.pageBody} {...bodyProps}>{tailSlots(body)}</div>}
      </div>
    </div>
    {overlay ?? null}
  </section>
)

export function saveBarUi(t: (zh: string, en: string) => string, busy: boolean, o: {
  discarding: boolean
  dirty: boolean
  dirtyMsg: string
  cleanMsg: string
  onKeep: () => void
  onCancel: () => void
  onDiscard: () => void
  onSave: () => void
  saveLabel: string
  saveDisabled: boolean
  cancelId?: string
  discardId: string
  saveId: string
}): ReactElement {
  return (
    <div className={primStyles.saveBar}>
      <span>{o.discarding ? t('有未保存修改，确认放弃吗？', 'Discard unsaved changes?') : o.dirty ? o.dirtyMsg : o.cleanMsg}</span>
      {cabRow([
        o.discarding
          ? smBtn('outline', t('继续编辑', 'Keep editing'), o.onKeep, { key: 'keep' })
          : smBtn('outline', t('取消', 'Cancel'), o.onCancel, { key: 'cancel', disabled: busy, ...(o.cancelId ? { 'data-testid': o.cancelId } : {}) }),
        o.discarding
          ? smBtn('primary', t('放弃修改', 'Discard'), o.onDiscard, { key: 'discard', 'data-testid': o.discardId })
          : smBtn('primary', o.saveLabel, o.onSave, { key: 'save', disabled: o.saveDisabled, 'data-testid': o.saveId }),
      ])}
    </div>
  )
}

export function NInput(props: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
  icon?: ReactNode
  className?: string
  disabled?: boolean
  readonly 'aria-label'?: string
  readonly 'data-testid'?: string
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void
}): ReactElement {
  const NativeInput = primComp('Input')
  const { onChange, icon, className, ...rest } = props
  if (NativeInput !== undefined) {
    return (
      <NativeInput
        {...rest}
        {...(icon !== undefined ? { icon } : {})}
        {...(className ? { className } : {})}
        onChange={onVal(onChange)}
      />
    )
  }
  return (
    <span className={cls(primStyles.inputWrap, className)}>
      {icon ?? null}
      <input
        {...rest}
        className={sharedStyles.cabIn}
        style={{ flex: 1, minWidth: 0 }}
        onChange={onVal(onChange)}
      />
    </span>
  )
}

export function NSwitch(props: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
  readonly 'data-testid'?: string
}): ReactElement {
  const NativeSwitch = primComp('Switch')
  const { 'data-testid': id, ...rest } = props
  if (NativeSwitch !== undefined) {
    return id ? <span data-testid={id} className={sharedStyles.ib}><NativeSwitch {...rest} /></span> : <NativeSwitch {...rest} />
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      {...(props.disabled !== undefined ? { disabled: props.disabled } : {})}
      {...(id ? { 'data-testid': id } : {})}
      className={cls(primStyles.switchFb, props.checked && primStyles.on)}
      onClick={() => { props.onChange(!props.checked) }}
    >
      <span className={primStyles.switchThumb} />
    </button>
  )
}

export function NTag(props: {
  tone?: TagTone
  className?: string
  readonly 'data-testid'?: string
  children?: ReactNode
}): ReactElement {
  const NativeTag = primComp('Tag')
  if (NativeTag !== undefined) {
    const tagEl = <NativeTag tone={props.tone ?? 'neutral'} {...(props.className ? { className: props.className } : {})}>{props.children}</NativeTag>
    return props['data-testid'] ? <span data-testid={props['data-testid']} className={sharedStyles.ib}>{tagEl}</span> : tagEl
  }
  const toneClass = props.tone === 'success' ? sharedStyles.ok
    : props.tone === 'warning' ? sharedStyles.warn
      : props.tone === 'danger' ? sharedStyles.err
        : undefined
  return (
    <span
      className={cls(sharedStyles.cabTag, toneClass, props.className)}
      {...(props['data-testid'] ? { 'data-testid': props['data-testid'] } : {})}
    >
      {props.children}
    </span>
  )
}

export const nTag = (tone: TagTone, children: ReactNode, id?: string): ReactElement => (
  <NTag tone={tone} {...(id ? { 'data-testid': id } : {})}>{children}</NTag>
)

const STATE_DOT_CLASS = {
  done: primStyles.done,
  warning: primStyles.warning,
  ongoing: primStyles.ongoing,
  error: primStyles.error,
} as const

export function NStateDot(props: { state: 'done' | 'warning' | 'ongoing' | 'error' | 'idle'; size?: number; className?: string }): ReactElement {
  const NativeStateDot = primComp('StateDot')
  if (NativeStateDot !== undefined) {
    return <NativeStateDot {...props} />
  }
  const stateCls = props.state !== 'idle' ? STATE_DOT_CLASS[props.state] : undefined
  return <span className={cls(primStyles.dotFb, stateCls, props.className)} aria-hidden={true} />
}

export function NTextShimmer(props: { active?: boolean; className?: string; children: ReactNode }): ReactElement {
  const NativeShimmer = primComp('TextShimmer')
  if (NativeShimmer !== undefined) {
    return <NativeShimmer {...props} />
  }
  return <span {...(props.className ? { className: props.className } : {})}>{props.children}</span>
}

export function NFileIcon(props: { path?: string; kind?: string; size?: number }): ReactElement {
  const NativeFileIcon = primComp('FileTypeIcon')
  if (NativeFileIcon !== undefined) {
    return props.path
      ? <NativeFileIcon path={props.path} size={props.size ?? 20} />
      : <NativeFileIcon kind={props.kind ?? 'markdown'} size={props.size ?? 20} />
  }
  return NIcon('DeliverDoc', props.size ?? 18)
}

export function NInlineEditor(props: {
  value: string
  label: string
  onChange: (v: string) => void
  onSave: () => void
  onCancel: () => void
  className?: string
}): ReactElement {
  const NativeInlineEditor = primComp('InlineEditor')
  if (NativeInlineEditor !== undefined) {
    return <NativeInlineEditor {...props} />
  }
  return (
    <textarea
      className={cls(sharedStyles.cabTa, props.className)}
      rows={2}
      aria-label={props.label}
      value={props.value}
      autoFocus
      onChange={onVal(props.onChange)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') props.onCancel()
        else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); props.onSave() }
      }}
    />
  )
}

export function NDiffBlock(props: { path: string; oldText: string; newText: string; lang: 'zh' | 'en' }): ReactElement {
  const NativeDiffBlock = primComp('DiffBlock')
  const zh = props.lang === 'zh'
  const L = (z: string, e: string): string => (zh ? z : e)
  if (NativeDiffBlock !== undefined) {
    return (
      <NativeDiffBlock
        diffs={[{ path: props.path, oldText: props.oldText, newText: props.newText }]}
        maxLines={10}
        labels={{
          copy: L('复制', 'Copy'),
          copied: L('已复制', 'Copied'),
          wrap: L('自动换行', 'Wrap'),
          nowrap: L('不换行', 'No wrap'),
          collapseAria: L('收起对比', 'Collapse diff'),
          expandAria: (n: number) => L(`展开剩余 ${n} 行`, `Expand ${n} lines`),
          collapse: L('收起', 'Collapse'),
          expand: (n: number) => L(`展开 ${n} 行`, `Show ${n} more`),
        }}
      />
    )
  }
  return (
    <div className={sharedStyles.cabDiff}>
      <div className={cls(sharedStyles.cabBox, sharedStyles.keep)}>
        <strong>{L('现行约定', 'Current')}</strong>
        <div>{props.oldText}</div>
      </div>
      <div className={cls(sharedStyles.cabBox, sharedStyles.drop)}>
        <strong>{L('新提约定', 'Proposed')}</strong>
        <div>{props.newText}</div>
      </div>
    </div>
  )
}

export interface NMenuItem { id: string; label: string; icon?: ReactNode; disabled?: boolean; danger?: boolean }

export function NMenu(props: {
  open: boolean
  anchor: ReactNode
  items: readonly NMenuItem[]
  selectedId?: string
  onSelect: (id: string) => void
  onClose: () => void
  align?: 'start' | 'end'
  side?: 'bottom' | 'top'
  portal?: boolean
  readonly 'data-testid'?: string
}): ReactElement {
  const NativeMenu = primComp('Menu')
  const { 'data-testid': id, ...rest } = props
  if (NativeMenu !== undefined) {
    const menuEl = <NativeMenu {...rest} compact />
    return id ? <span data-testid={id} className={sharedStyles.ib}>{menuEl}</span> : menuEl
  }
  return <FallbackMenu {...props} {...(id !== undefined ? { testId: id } : {})} />
}

function FallbackMenu(props: {
  open: boolean
  items: readonly NMenuItem[]
  selectedId?: string
  align?: 'start' | 'end'
  side?: 'bottom' | 'top'
  portal?: boolean
  onClose: () => void
  onSelect: (id: string) => void
  anchor: ReactNode
  'data-testid'?: string
  testId?: string
}): ReactElement {
  const ref = useRef<HTMLDivElement>(null)
  const { open, onClose } = props
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event: MouseEvent): void => {
      if (!(event.target instanceof Node)) return
      if (ref.current != null && !ref.current.contains(event.target)) onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('mousedown', onDown) }
  }, [open, onClose])
  useEffect(() => {
    if (!props.open) return
    const first = ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
    first?.focus({ preventScroll: true })
  }, [props.open])
  return (
    <span className={primStyles.cardMore} data-testid={props.testId ?? ''}>
      {props.anchor}
      {props.open ? (
        <div
          ref={ref}
          className={primStyles.cardMenu}
          data-dsha-card-menu="1"
          role="menu"
          data-window-drag-exclude=""
          onKeyDown={(event) => {
            const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])]
            if (items.length === 0) return
            const at = items.indexOf(document.activeElement as HTMLElement)
            if (event.key === 'Escape') { event.preventDefault(); props.onClose(); return }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
              event.preventDefault()
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
              items[next]?.focus()
            }
          }}
        >
          {props.items.map(it => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              className={it.danger === true ? primStyles.menuDanger : undefined}
              {...(it.disabled !== undefined ? { disabled: it.disabled } : {})}
              onClick={() => { props.onSelect(it.id); props.onClose() }}
            >
              {it.label}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  )
}

export function NModal(props: {
  open: boolean
  title: string
  description?: string | undefined
  closeLabel: string
  onClose: () => void
  footer?: ReactNode
  children?: ReactNode
}): ReactElement | null {
  const NativeModal = primComp('Modal')
  if (!props.open) return null
  if (NativeModal !== undefined) {
    return <NativeModal {...props} />
  }
  return <FallbackModal {...props} />
}

function FallbackModal(props: {
  open: boolean
  title: string
  description?: string | undefined
  closeLabel: string
  onClose: () => void
  footer?: ReactNode
  children?: ReactNode
}): ReactElement {
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const previous = useRef<HTMLElement | null>(null)
  useEffect(() => {
    previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const node = dialogRef.current
    if (node == null) return undefined
    const first = node.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
    ;(first ?? node).focus({ preventScroll: true })
    return () => { previous.current?.focus({ preventScroll: true }) }
  }, [])
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); props.onClose(); return }
    if (event.key !== 'Tab') return
    const node = dialogRef.current
    if (node == null) return
    const items = [...node.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    if (items.length === 0) return
    const first = items[0], last = items[items.length - 1]
    if (first == null || last == null) return
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
  }
  return (
    <div className={primStyles.modalFb} data-dsha-modal-fb="1" data-window-drag-exclude="" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose() }}>
      <div ref={(node) => { dialogRef.current = node }} className={primStyles.modalCard} role="dialog" aria-modal={true} aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
        <strong id={titleId}>{props.title}</strong>
        <button type="button" aria-label={props.closeLabel} className={primStyles.modalX} onClick={props.onClose}>×</button>
        {props.description ? cabMuted(props.description) : null}
        {props.children}
        {props.footer ? cabRow([props.footer], { className: cls(sharedStyles.end, sharedStyles.mt8) }) : null}
      </div>
    </div>
  )
}

export function NRiskConfirm(props: {
  open: boolean
  title: string
  description: string
  acknowledgeLabel: string
  cancelLabel: string
  closeLabel: string
  confirmLabel: string
  acknowledged: boolean
  disabled?: boolean
  onAcknowledgedChange: (v: boolean) => void
  onCancel: () => void
  onConfirm: () => void
}): ReactElement | null {
  if (!props.open) return null
  const NativeRiskConfirm = primComp('RiskConfirmation')
  if (NativeRiskConfirm !== undefined) {
    return <NativeRiskConfirm {...props} />
  }
  return NModal({
    open: props.open,
    title: props.title,
    description: props.description,
    closeLabel: props.closeLabel,
    onClose: props.onCancel,
    children: (
      <label className={cls(sharedStyles.cabRow, sharedStyles.lblChk)}>
        <input
          type="checkbox"
          checked={props.acknowledged}
          onChange={(e) => { props.onAcknowledgedChange(e.target.checked) }}
        />
        {props.acknowledgeLabel}
      </label>
    ),
    footer: cabRow([
      smBtn('outline', props.cancelLabel, props.onCancel, { key: 'cancel' }),
      smBtn('primary', props.confirmLabel, props.onConfirm, { key: 'confirm', disabled: props.disabled || !props.acknowledged }),
    ]),
  })
}

export interface ToastAction { label: string; prefix?: string; onClick: () => void }
interface ToastMsg { seq: number; text: string; tone?: 'success' | 'warning'; actions?: readonly ToastAction[]; holdMs?: number }
let toastQueue: readonly ToastMsg[] = []
let toastSeq = 0
const toastListeners = new Set<() => void>()
const emitToast = (next: readonly ToastMsg[]): void => {
  toastQueue = next
  for (const fn of [...toastListeners]) fn()
}

export function showCabinetToast(text: string, opts?: { tone?: 'success' | 'warning'; actions?: readonly ToastAction[]; holdMs?: number }): void {
  const item: ToastMsg = {
    seq: ++toastSeq,
    text,
    ...(opts?.tone ? { tone: opts.tone } : {}),
    ...(opts?.actions ? { actions: opts.actions } : {}),
    ...(opts?.holdMs ? { holdMs: opts.holdMs } : {}),
  }
  const deduped = toastQueue.filter(m => m.text !== text)
  const head = deduped[0]
  const native = primComp('Toast') !== undefined
  // BUG-403: protect an actionable Undo toast at head; in native single-portal mode, replace non-action head
  // immediately instead of hiding newer feedback behind it.
  const next = native && !(head?.actions != null && head.actions.length > 0) ? [item, ...deduped.slice(1)] : [...deduped, item]
  emitToast(next.slice(-4))
}

export const toastOk = (text: string, opts?: { actions?: readonly ToastAction[]; holdMs?: number }): void => {
  showCabinetToast(text, { ...opts, tone: 'success' })
}

export const toastWarn = (text: string, opts?: { actions?: readonly ToastAction[]; holdMs?: number }): void => {
  showCabinetToast(text, { ...opts, tone: 'warning' })
}

export function clearCabinetToast(seq?: number): void {
  emitToast(seq == null ? [] : toastQueue.filter(m => m.seq !== seq))
}

export function registerToastOverlay(ctx: ClientContext): void {
  const slots = ctx.slots
  if (slots == null) return
  function CabinetToastOverlay(): ReactElement | null {
    const [, t] = useT()
    const [list, setList] = useState<readonly ToastMsg[]>(() => toastQueue)
    const [paused, setPaused] = useState(false)
    const NativeToast = primComp('Toast')
    const native = NativeToast !== undefined
    useEffect(() => {
      setList(toastQueue)
      const fn = (): void => { setList(toastQueue) }
      toastListeners.add(fn)
      return () => { toastListeners.delete(fn) }
    }, [])
    useEffect(() => {
      if (native || !list.length || paused) return undefined
      const timers = list.map(cur => setTimeout(() => { clearCabinetToast(cur.seq) }, cur.holdMs ?? 3600))
      return () => { for (const id of timers) clearTimeout(id) }
    }, [native, list, paused])
    if (!list.length) return null
    const renderItem = (cur: ToastMsg): ReactElement => {
      const acts = cur.actions?.map(a => ({ ...a, onClick: () => { clearCabinetToast(cur.seq); a.onClick() } }))
      if (NativeToast !== undefined) {
        return (
          <NativeToast
            key={`cab-toast-${cur.seq}`}
            text={cur.text}
            {...(cur.tone === 'success' ? { tone: 'success' } : { icon: NIcon('Warning', 15) })}
            {...(acts ? { actions: acts } : {})}
            {...(cur.holdMs ? { holdMs: cur.holdMs } : {})}
            onDone={() => { clearCabinetToast(cur.seq) }}
          />
        )
      }
      return (
        <div
          key={`cab-toast-${cur.seq}`}
          data-testid="dsha-toast-fallback"
          role="status"
          data-window-drag-exclude=""
          className={primStyles.toastFb}
          onMouseEnter={() => { setPaused(true) }}
          onMouseLeave={() => { setPaused(false) }}
          onFocus={() => { setPaused(true) }}
          onBlur={() => { setPaused(false) }}
        >
          <span>{cur.text}</span>
          {(acts ?? []).map((a, i) => (
            <button key={String(i)} type="button" className={primStyles.toastAct} onClick={a.onClick}>
              {a.label}
            </button>
          ))}
          <button type="button" aria-label={t('关闭', 'Close')} className={primStyles.toastX} onClick={() => { clearCabinetToast(cur.seq) }}>
            ×
          </button>
        </div>
      )
    }
    // BUG-403: native <Toast> portals all instances to top:40px;left:50%, so render only head sequentially in native mode.
    const head = list[0]
    if (head == null) return null
    if (native || list.length === 1) return renderItem(head)
    return (
      <div className={primStyles.toastStack} data-testid="dsha-toast-stack" data-window-drag-exclude="" onMouseEnter={() => { setPaused(true) }} onMouseLeave={() => { setPaused(false) }} onFocus={() => { setPaused(true) }} onBlur={() => { setPaused(false) }}>
        {list.map(renderItem)}
      </div>
    )
  }
  ctx.effect(() => {
    const d = slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'dsh-smart-assistant.toast' }, CabinetToastOverlay))
    return () => {
      clearCabinetToast()
      if (typeof d === 'function') (d as () => void)()
    }
  }, 'cabinet-client: toast overlay')
}
