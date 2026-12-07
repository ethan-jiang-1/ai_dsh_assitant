/** Zero-bundle-cost bridge to DSH `@deepseek-ai/dsh-client-ui-primitives` + `shell.overlay` Toast bus. */
import type { ClientContext } from './contracts'
import { clientRequire, createElement as ce, reactSurface, type El } from './runtime'

interface PrimMod { readonly [key: string]: unknown }
const isComp = (v: unknown): boolean => typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
let cached: { resolved: boolean; mod: PrimMod | undefined } = { resolved: false, mod: undefined }
export function resetPrimitivesCache(): void { cached = { resolved: false, mod: undefined } }
export function primitives(): PrimMod | undefined {
  if (cached.resolved) return cached.mod
  try {
    const m = clientRequire('@deepseek-ai/dsh-client-ui-primitives')
    cached = { resolved: true, mod: typeof m === 'object' && m !== null ? (m as PrimMod) : undefined }
  } catch { cached = { resolved: true, mod: undefined } }
  return cached.mod
}
const primComp = (key: string): unknown => { const c = primitives()?.[key]; return isComp(c) ? c : undefined }

export type NativeIconName =
  | 'Search' | 'Plus' | 'Edit' | 'Check' | 'Close' | 'Refresh' | 'Warning' | 'Clock'
  | 'Ellipsis' | 'ChevronRight' | 'DeliverDoc' | 'Think' | 'Trash' | 'Copy' | 'Link' | 'ChevronDown'
const iconKey = (n: NativeIconName): string => (n === 'DeliverDoc' ? 'IconDeliverDocRegular' : `Icon${n}OutlineRegular`)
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
}
export function NIcon(name: NativeIconName, size = 14, className?: string): El {
  const Icon = primitives()?.[iconKey(name)]
  return isComp(Icon) ? ce(Icon as never, { size, ...(className ? { className } : {}) })
    : ce('span', { className, 'aria-hidden': true, style: { fontSize: `${size}px`, lineHeight: 1, display: 'inline-flex', alignItems: 'center' } }, FB_GLYPH[name])
}
export function NButton(props: {
  variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'
  size?: 'sm' | 'md'
  icon?: El
  className?: string
  disabled?: boolean
  title?: string
  readonly 'aria-label'?: string
  readonly 'aria-busy'?: boolean
  readonly 'aria-expanded'?: boolean
  readonly 'data-testid'?: string
  style?: Record<string, string | number>
  onClick?: (e: unknown) => void
  children?: unknown
}): El {
  const B = primComp('Button'); if (B !== undefined) return ce(B as never, props as never)
  const { variant = 'outline', icon, className, children, ...rest } = props
  return ce('button', { type: 'button', className: `${variant === 'primary' ? 'dsha-reader-btn pri' : 'dsha-reader-btn'}${className ? ` ${className}` : ''}`, ...rest }, icon ?? null,
    children as never)
}
export const smBtn = (variant: 'primary' | 'ghost' | 'outline', children: unknown, onClick: () => void, extra?: Record<string, unknown>): El =>
  NButton({ variant, size: 'sm', onClick, children, ...extra } as never)
export const cabRow = (kids: readonly unknown[], extra?: Record<string, unknown>): El =>
  ce('div', { className: 'dsha-cab-row', ...extra }, ...(kids as never[]))
export const cabBetween = (kids: readonly unknown[], extra?: Record<string, unknown>): El =>
  ce('div', { className: 'dsha-cab-row dsha-between', ...extra }, ...(kids as never[]))
export const cabCard = (kids: readonly unknown[], extra?: Record<string, unknown>): El =>
  ce('div', { className: 'dsha-cab-card', ...extra }, ...(kids as never[]))
export const cabStack = (kids: readonly unknown[], extra?: Record<string, unknown>): El =>
  ce('div', { className: 'dsha-view-stack', ...extra }, ...(kids as never[]))
export const cabMuted = (...kids: unknown[]): El =>
  ce('div', { className: 'dsha-view-muted' }, ...(kids as never[]))
export const dv = (className: string, ...kids: unknown[]): El => ce('div', { className }, ...(kids as never[]))
export const sc = (className: string, ...kids: unknown[]): El => ce('span', { className }, ...(kids as never[]))
export const tdv = (className: string, id: string, ...kids: unknown[]): El => ce('div', { className, 'data-testid': id }, ...(kids as never[]))
export const tsc = (className: string, id: string, ...kids: unknown[]): El => ce('span', { className, 'data-testid': id }, ...(kids as never[]))
export const hBtn = (props: Record<string, unknown>, ...kids: unknown[]): El => ce('button', { type: 'button', ...props }, ...(kids as never[]))
export const dv0 = (...kids: unknown[]): El => ce('div', undefined, ...(kids as never[]))
export const sp = (...kids: unknown[]): El => ce('span', undefined, ...(kids as never[]))
export const st = (...kids: unknown[]): El => ce('strong', undefined, ...(kids as never[]))
const ibSpan = (id: string | undefined, inner: El): El => id ? ce('span', { 'data-testid': id, className: 'dsha-ib' }, inner) : inner
export const tid = <T extends Record<string, unknown> = Record<string, never>>(
  id: string,
  extra?: T,
): T & { readonly 'data-testid': string } => ({ ...(extra as T), 'data-testid': id })
export const nTag = (tone: NonNullable<Parameters<typeof NTag>[0]['tone']>, children: unknown, id?: string): El =>
  NTag({ tone, children, ...(id ? { 'data-testid': id } : {}) })
export const cabTag = (text: unknown, mod = '', extra?: Record<string, unknown>): El =>
  ce('span', { className: `dsha-cab-tag${mod ? ` ${mod}` : ''}`, ...extra }, text as never)
export const rdrBtn = (
  label: unknown,
  onClick: () => void,
  opts?: { pri?: boolean; disabled?: boolean; testId?: string; style?: Record<string, string | number> },
): El =>
  ce('button', {
    type: 'button',
    className: `dsha-reader-btn${opts?.pri ? ' pri' : ''}`,
    disabled: opts?.disabled,
    'data-testid': opts?.testId,
    style: opts?.style,
    onClick,
  }, label as never)
export const onVal = (fn: (v: string) => void) => (e: { target: { value: string } }): void => { fn(e.target.value) }
export function useBusyLock(): readonly [boolean, (fn: () => Promise<unknown>) => void] {
  const { useRef, useState } = reactSurface(), [busy, setBusy] = useState(false), lock = useRef(false)
  return [busy, (fn) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    void fn().finally(() => { lock.current = false; setBusy(false) })
  }]
}
export const pageShell = (
  testId: string,
  ariaLabel: string,
  headLeft: El,
  headRight: El,
  body: readonly unknown[],
  overlay?: El | null,
): El =>
  ce('section', tid(testId, { className: 'dsha-page', 'aria-label': ariaLabel }),
    dv('dsha-page-scroll', dv('dsha-page-content', dv('dsha-page-head', headLeft, headRight), ...(body as never[]))),
    overlay ?? null)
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
}): El {
  return ce('div', { className: 'dsha-save-bar' },
    ce('span', undefined, o.discarding ? t('有未保存修改，确认放弃吗？', 'Discard unsaved changes?') : o.dirty ? o.dirtyMsg : o.cleanMsg),
    cabRow([
      o.discarding ? smBtn('outline', t('继续编辑', 'Keep editing'), o.onKeep)
        : smBtn('outline', t('取消', 'Cancel'), o.onCancel, { disabled: busy, ...(o.cancelId ? { 'data-testid': o.cancelId } : {}) }),
      o.discarding ? smBtn('primary', t('放弃修改', 'Discard'), o.onDiscard, { 'data-testid': o.discardId })
        : smBtn('primary', o.saveLabel, o.onSave, { disabled: o.saveDisabled, 'data-testid': o.saveId }),
    ]))
}
export function NInput(props: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  type?: string
  icon?: El
  className?: string
  disabled?: boolean
  readonly 'aria-label'?: string
  readonly 'data-testid'?: string
  onKeyDown?: (e: { key: string; shiftKey?: boolean; nativeEvent?: { isComposing?: boolean }; preventDefault: () => void }) => void
}): El {
  const I = primComp('Input'), { onChange, icon, className, ...rest } = props
  if (I !== undefined) {
    return ce(I as never, { ...rest, ...(icon ? { icon } : {}), ...(className ? { className } : {}), onChange: onVal(onChange) })
  }
  return ce('span', { className: `dsha-input-wrap${className ? ` ${className}` : ''}` }, icon ?? null,
    ce('input', { ...rest, className: 'dsha-cab-in', style: { flex: 1, minWidth: 0 }, onChange: onVal(onChange) }))
}
export function NSwitch(props: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; readonly 'data-testid'?: string }): El {
  const S = primComp('Switch'), { 'data-testid': id, ...rest } = props; if (S !== undefined) return ibSpan(id, ce(S as never, rest as never))
  return hBtn({ role: 'switch', 'aria-checked': props.checked, 'aria-label': props.label, disabled: props.disabled, 'data-testid': id,
    className: `dsha-switch-fb${props.checked ? ' on' : ''}`, onClick: () => { props.onChange(!props.checked) } }, sc('dsha-switch-thumb'))
}
export function NTag(props: {
  tone?: 'outline' | 'solid' | 'neutral' | 'quiet' | 'success' | 'info' | 'warning' | 'danger'
  className?: string
  readonly 'data-testid'?: string
  children?: unknown
}): El {
  const T = primComp('Tag')
  if (T !== undefined) return ibSpan(props['data-testid'], ce(T as never, { tone: props.tone ?? 'neutral', ...(props.className ? { className: props.className } : {}) }, props.children as never))
  const map: Record<string, string> = { success: ' ok', warning: ' warn', danger: ' err' }
  return ce('span', {
    className: `dsha-cab-tag${map[props.tone ?? 'neutral'] ?? ''}${props.className ? ` ${props.className}` : ''}`,
    'data-testid': props['data-testid'],
  }, props.children as never)
}
export const NStateDot = (props: { state: 'done' | 'warning' | 'ongoing' | 'error' | 'idle'; size?: number; className?: string }): El => {
  const C = primComp('StateDot')
  return C !== undefined ? ce(C as never, props as never)
    : ce('span', { className: `dsha-dot-fb ${props.state}${props.className ? ` ${props.className}` : ''}`, 'aria-hidden': true })
}
export const NTextShimmer = (props: { active?: boolean; className?: string; children: unknown }): El => {
  const C = primComp('TextShimmer')
  return C !== undefined ? ce(C as never, props as never) : ce('span', { className: props.className }, props.children as never)
}
export const NFileIcon = (props: { path?: string; kind?: string; size?: number }): El => {
  const C = primComp('FileTypeIcon')
  return C !== undefined
    ? ce(C as never, (props.path ? { path: props.path, size: props.size ?? 20 } : { kind: props.kind ?? 'markdown', size: props.size ?? 20 }) as never)
    : NIcon('DeliverDoc', props.size ?? 18)
}

export function NInlineEditor(props: {
  value: string
  label: string
  onChange: (v: string) => void
  onSave: () => void
  onCancel: () => void
  className?: string
}): El {
  const E = primComp('InlineEditor')
  if (E !== undefined) return ce(E as never, props as never)
  return ce('textarea', { className: `dsha-cab-ta dsha-inline-fb${props.className ? ` ${props.className}` : ''}`, rows: 2, 'aria-label': props.label, value: props.value, autoFocus: true,
    onChange: onVal(props.onChange), onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault: () => void }) => {
      if (e.key === 'Escape') props.onCancel(); else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); props.onSave() }
    } })
}

export function NDiffBlock(props: { path: string; oldText: string; newText: string; lang: 'zh' | 'en' }): El {
  const D = primComp('DiffBlock'), zh = props.lang === 'zh', L = (z: string, e: string) => (zh ? z : e)
  if (D !== undefined) {
    return ce(D as never, { diffs: [{ path: props.path, oldText: props.oldText, newText: props.newText }], maxLines: 10,
      labels: { copy: L('复制', 'Copy'), copied: L('已复制', 'Copied'), wrap: L('自动换行', 'Wrap'), nowrap: L('不换行', 'No wrap'), collapseAria: L('收起对比', 'Collapse diff'),
        expandAria: (n: number) => L(`展开剩余 ${n} 行`, `Expand ${n} lines`), collapse: L('收起', 'Collapse'), expand: (n: number) => L(`展开 ${n} 行`, `Show ${n} more`) } })
  }
  return dv('dsha-cab-diff', dv('dsha-cab-box keep', st(L('现行原规矩', 'Current')), dv0(props.oldText)),
    dv('dsha-cab-box drop', st(L('刚提出的新规矩', 'Proposed')), dv0(props.newText)))
}

export interface NMenuItem { id: string; label: string; icon?: El; disabled?: boolean; danger?: boolean }
export function NMenu(props: {
  open: boolean
  anchor: El
  items: readonly NMenuItem[]
  selectedId?: string
  onSelect: (id: string) => void
  onClose: () => void
  align?: 'start' | 'end'
  side?: 'bottom' | 'top'
  portal?: boolean
  readonly 'data-testid'?: string
}): El {
  const M = primComp('Menu'), { 'data-testid': id, ...rest } = props
  if (M !== undefined) return ibSpan(id, ce(M as never, { ...rest, compact: true } as never))
  return tsc('dsha-card-more', id ?? '', props.anchor, props.open
    ? ce('div', { className: 'dsha-card-menu', role: 'menu', 'data-window-drag-exclude': '' },
      ...props.items.map(it => hBtn({ key: it.id, role: 'menuitem', disabled: it.disabled, onClick: () => { props.onSelect(it.id); props.onClose() } }, it.label))) : null)
}

export function NModal(props: {
  open: boolean
  title: string
  description?: string | undefined
  closeLabel: string
  onClose: () => void
  footer?: El
  children?: unknown
}): El | null {
  if (!props.open) return null
  const M = primComp('Modal')
  if (M !== undefined) return ce(M as never, props as never)
  return ce('div', { className: 'dsha-modal-fb', role: 'dialog', 'aria-modal': true, 'aria-label': props.title, 'data-window-drag-exclude': '' },
    dv('dsha-modal-card', st(props.title), props.description ? cabMuted(props.description) : null,
      props.children as never, props.footer ? cabRow([props.footer], { className: 'dsha-cab-row dsha-end dsha-mt8' }) : null))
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
}): El | null {
  if (!props.open) return null
  const R = primComp('RiskConfirmation')
  if (R !== undefined) return ce(R as never, props as never)
  return NModal({
    open: props.open,
    title: props.title,
    description: props.description,
    closeLabel: props.closeLabel,
    onClose: props.onCancel,
    children: ce('label', { className: 'dsha-cab-row dsha-lbl-chk' },
      ce('input', { type: 'checkbox', checked: props.acknowledged, onChange: (e: { target: { checked: boolean } }) => { props.onAcknowledgedChange(e.target.checked) } }),
      props.acknowledgeLabel),
    footer: cabRow([
      smBtn('outline', props.cancelLabel, props.onCancel),
      smBtn('primary', props.confirmLabel, props.onConfirm, { disabled: props.disabled || !props.acknowledged }),
    ]),
  })
}

export interface ToastAction { label: string; prefix?: string; onClick: () => void }
interface ToastMsg { seq: number; text: string; tone?: 'success' | 'warning'; actions?: readonly ToastAction[]; holdMs?: number }
let toastQueue: readonly ToastMsg[] = [], toastSeq = 0
const toastListeners = new Set<() => void>()
const emitToast = (next: readonly ToastMsg[]): void => { toastQueue = next; for (const fn of [...toastListeners]) fn() }
export function showCabinetToast(text: string, opts?: { tone?: 'success' | 'warning'; actions?: readonly ToastAction[]; holdMs?: number }): void {
  const item: ToastMsg = {
    seq: ++toastSeq,
    text,
    ...(opts?.tone ? { tone: opts.tone } : {}),
    ...(opts?.actions ? { actions: opts.actions } : {}),
    ...(opts?.holdMs ? { holdMs: opts.holdMs } : {}),
  }
  const deduped = toastQueue.filter(m => m.text !== text), head = deduped[0], native = isComp(primitives()?.Toast)
  // BUG-403: protect an actionable Undo toast at head; in native single-portal mode, replace non-action head
  // immediately instead of hiding newer feedback behind it.
  const next = native && !(head?.actions != null && head.actions.length > 0) ? [item, ...deduped.slice(1)] : [...deduped, item]
  emitToast(next.slice(-4))
}
export const toastOk = (text: string, opts?: { actions?: readonly ToastAction[]; holdMs?: number }): void => { showCabinetToast(text, { ...opts, tone: 'success' }) }
export const toastWarn = (text: string, opts?: { actions?: readonly ToastAction[]; holdMs?: number }): void => { showCabinetToast(text, { ...opts, tone: 'warning' }) }
export function clearCabinetToast(seq?: number): void { emitToast(seq == null ? [] : toastQueue.filter(m => m.seq !== seq)) }
export function registerToastOverlay(ctx: ClientContext): void {
  const slots = ctx.slots; if (slots == null) return
  function CabinetToastOverlay(): El | null {
    const { useEffect, useState } = reactSurface()
    const [list, setList] = useState<readonly ToastMsg[]>(() => toastQueue), T = primitives()?.Toast, native = isComp(T)
    useEffect(() => {
      setList(toastQueue)
      const fn = (): void => { setList(toastQueue) }
      toastListeners.add(fn)
      return () => { toastListeners.delete(fn) }
    }, [])
    const seqSig = list.map(m => m.seq).join(',')
    useEffect(() => {
      if (native || !list.length) return undefined
      const timers = list.map(cur => setTimeout(() =>{  clearCabinetToast(cur.seq) }, cur.holdMs ?? 3600))
      return () => { for (const id of timers) clearTimeout(id) }
    }, [native, seqSig])
    if (!list.length) return null
    const renderItem = (cur: ToastMsg) => {
      const acts = cur.actions?.map(a => ({ ...a, onClick: () => { clearCabinetToast(cur.seq); a.onClick() } }))
      if (native) return ce(T as never,
        { key: `cab-toast-${cur.seq}`, text: cur.text, ...(cur.tone === 'success' ? { tone: 'success' } : { icon: NIcon('Warning', 15) }), ...(acts ? { actions: acts } : {}),
          ...(cur.holdMs ? { holdMs: cur.holdMs } : {}), onDone: () =>{  clearCabinetToast(cur.seq) } })
      return ce('div', tid('dsha-toast-fallback', {
        key: `cab-toast-${cur.seq}`, role: 'status', 'data-window-drag-exclude': '', className: `dsha-toast-fb ${cur.tone ?? 'warning'}`,
      }),
      sp(cur.text),
      ...(acts ?? []).map((a, i) => hBtn({ key: String(i), className: 'dsha-toast-act', onClick: a.onClick }, a.label)),
      hBtn({ 'aria-label': 'Close', className: 'dsha-toast-x', onClick: () => { clearCabinetToast(cur.seq) } }, '×'))
    }
    // BUG-403: native <Toast> portals all instances to top:40px;left:50%, so render only head sequentially in native mode.
    const head = list[0]
    if (head == null) return null
    if (native || list.length === 1) return renderItem(head)
    return ce('div', { className: 'dsha-toast-stack', 'data-testid': 'dsha-toast-stack', 'data-window-drag-exclude': '' }, ...list.map(renderItem))
  }
  ctx.effect(() => { const d = slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'dsh-smart-assistant.toast' }, CabinetToastOverlay as never)); return () => {
    clearCabinetToast(); if (typeof d === 'function') (d as () => void)() } }, 'cabinet-client: toast overlay')
}
