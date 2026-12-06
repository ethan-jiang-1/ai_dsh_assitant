/** Zero-bundle-cost bridge to DSH `@deepseek-ai/dsh-client-ui-primitives` + `shell.overlay` Toast bus. */
import type { ClientContext } from './contracts'
import { clientRequire, createElement as ce, reactSurface } from './runtime'

type Comp = unknown
interface PrimMod { readonly [key: string]: Comp | undefined }
const isComp = (v: unknown): boolean => typeof v === 'function' || (typeof v === 'object' && v !== null && '$$typeof' in v)
let cached: { resolved: boolean; mod: PrimMod | undefined } = { resolved: false, mod: undefined }
export function resetPrimitivesCache(): void { cached = { resolved: false, mod: undefined } }
export function primitives(): PrimMod | undefined {
  if (cached.resolved) return cached.mod
  try { const m = clientRequire<PrimMod>('@deepseek-ai/dsh-client-ui-primitives'); cached = { resolved: true, mod: m && typeof m === 'object' ? m : undefined } }
  catch { cached = { resolved: true, mod: undefined } }
  return cached.mod
}

export type NativeIconName = 'Search' | 'Plus' | 'Edit' | 'Check' | 'Close' | 'Refresh' | 'Warning' | 'Clock' | 'Ellipsis' | 'ChevronRight' | 'DeliverDoc' | 'Think' | 'Trash' | 'Copy' | 'Link' | 'ChevronDown'
const ICON_KEYS: Readonly<Record<NativeIconName,
  string>> = { Search: 'IconSearchOutlineRegular', Plus: 'IconPlusOutlineRegular', Edit: 'IconEditOutlineRegular', Check: 'IconCheckOutlineRegular', Close: 'IconCloseOutlineRegular',
    Refresh: 'IconRefreshOutlineRegular', Warning: 'IconWarningOutlineRegular', Clock: 'IconClockOutlineRegular', Ellipsis: 'IconEllipsisOutlineRegular',
      ChevronRight: 'IconChevronRightOutlineRegular', ChevronDown: 'IconChevronDownOutlineRegular', DeliverDoc: 'IconDeliverDocRegular', Think: 'IconThinkOutlineRegular',
        Trash: 'IconTrashOutlineRegular', Copy: 'IconCopyOutlineRegular', Link: 'IconLinkOutlineRegular' }
const FB_GLYPH: Readonly<Record<NativeIconName,
  string>> = { Search: '⌕', Plus: '+', Edit: '✎', Check: '✓', Close: '×', Refresh: '↻', Warning: '!', Clock: '◷', Ellipsis: '⋯', ChevronRight: '›', ChevronDown: '▾', DeliverDoc: '▤', Think: '✦',
    Trash: '⌫', Copy: '❐', Link: '↗' }
export function NIcon(name: NativeIconName, size = 14, className?: string): ReturnType<typeof ce> {
  const Icon = primitives()?.[ICON_KEYS[name]]
  return isComp(Icon) ? ce(Icon as never, { size, ...(className ? { className } : {}) })
    : ce('span', { className, 'aria-hidden': true, style: { fontSize: `${String(size)}px`, lineHeight: 1, display: 'inline-flex', alignItems: 'center' } }, FB_GLYPH[name])
}
export function NButton(props: { variant?: 'primary' | 'ghost' | 'outline' | 'toolbar'; size?: 'sm' | 'md'; icon?: ReturnType<typeof ce>; className?: string; disabled?: boolean; title?: string;
  readonly 'aria-label'?: string; readonly 'aria-busy'?: boolean; readonly 'aria-expanded'?: boolean; readonly 'data-testid'?: string; style?: Record<string,
  string | number>; onClick?: (e: unknown) => void; children?: unknown }): ReturnType<typeof ce> {
  const B = primitives()?.Button; if (isComp(B)) return ce(B as never, props as never)
  const { variant = 'outline', icon, className, children, ...rest } = props;
  return ce('button', { type: 'button', className: `${variant === 'primary' ? 'dsha-reader-btn pri' : 'dsha-reader-btn'}${className ? ` ${className}` : ''}`, ...rest }, icon ?? null,
    children as never)
}
export const smBtn = (variant: 'primary' | 'ghost' | 'outline', children: unknown, onClick: () => void, extra?: Record<string, unknown>): ReturnType<typeof ce> =>
  NButton({ variant, size: 'sm', onClick, children, ...extra } as never)
export const cabRow = (kids: readonly unknown[], extra?: Record<string, unknown>): ReturnType<typeof ce> =>
  ce('div', { className: 'dsha-cab-row', ...extra }, ...(kids as never[]))
export const cabCard = (kids: readonly unknown[], extra?: Record<string, unknown>): ReturnType<typeof ce> =>
  ce('div', { className: 'dsha-cab-card', ...extra }, ...(kids as never[]))
export const cabStack = (kids: readonly unknown[], extra?: Record<string, unknown>): ReturnType<typeof ce> =>
  ce('div', { className: 'dsha-view-stack', ...extra }, ...(kids as never[]))
export const cabMuted = (...kids: unknown[]): ReturnType<typeof ce> =>
  ce('div', { className: 'dsha-view-muted' }, ...(kids as never[]))
export const onVal = (fn: (v: string) => void) => (e: { target: { value: string } }): void => fn(e.target.value)
export function NInput(props: { value: string; onChange: (v: string) =>
  void;
  placeholder?: string;
  type?: string;
  icon?: ReturnType<typeof ce>;
  className?: string;
  disabled?: boolean;
  readonly 'aria-label'?: string;
  readonly 'data-testid'?: string;
  onKeyDown?: (e: { key: string; shiftKey?: boolean; nativeEvent?: { isComposing?: boolean }; preventDefault: () => void }) => void }): ReturnType<typeof ce> {
  const I = primitives()?.Input, { onChange, icon, className, ...rest } = props
  if (isComp(I)) return ce(I as never, { ...rest, ...(icon ? { icon } : {}), ...(className ? { className } : {}), onChange: (e: { target: { value: string } }) => onChange(e.target.value) })
  return ce('span', { className: `dsha-input-wrap${className ? ` ${className}` : ''}` }, icon ?? null,
    ce('input', { ...rest, className: 'dsha-cab-in', style: { flex: 1, minWidth: 0 }, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }))
}
export function NSwitch(props: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; readonly 'data-testid'?: string }): ReturnType<typeof ce> {
  const S = primitives()?.Switch, { 'data-testid': tid, ...rest } = props; if (isComp(S)) return ce('span', { 'data-testid': tid, style: { display: 'inline-flex' } }, ce(S as never, rest as never))
  return ce('button', { type: 'button', role: 'switch', 'aria-checked': props.checked, 'aria-label': props.label, disabled: props.disabled, 'data-testid': tid,
    className: `dsha-switch-fb${props.checked ? ' on' : ''}`, onClick: () => props.onChange(!props.checked) }, ce('span', { className: 'dsha-switch-thumb' }))
}
export function NTag(props: { tone?: 'outline' | 'solid' | 'neutral' | 'quiet' | 'success' | 'info' | 'warning' | 'danger'; className?: string; readonly 'data-testid'?: string;
  children?: unknown }): ReturnType<typeof ce> {
  const T = primitives()?.Tag
  if (isComp(T)) { const inner = ce(T as never, { tone: props.tone ?? 'neutral', ...(props.className ? { className: props.className } : {}) }, props.children as never);
    return props['data-testid'] ? ce('span', { 'data-testid': props['data-testid'], style: { display: 'inline-flex' } }, inner) : inner }
  const map: Record<string, string> = { success: ' ok', warning: ' warn', danger: ' err' }
  return ce('span', { className: `dsha-cab-tag${map[props.tone ?? 'neutral'] ?? ''}${props.className ? ` ${props.className}` : ''}`, 'data-testid': props['data-testid'] }, props.children as never)
}
export const NStateDot = (props: { state: 'done' | 'warning' | 'ongoing' | 'error' | 'idle'; size?: number; className?: string }): ReturnType<typeof ce> =>
  isComp(primitives()?.StateDot) ? ce(primitives()!.StateDot as never, props as never)
    : ce('span', { className: `dsha-dot-fb ${props.state}${props.className ? ` ${props.className}` : ''}`, 'aria-hidden': true })
export const NTextShimmer = (props: { active?: boolean; className?: string; children: unknown }): ReturnType<typeof ce> =>
  isComp(primitives()?.TextShimmer) ? ce(primitives()!.TextShimmer as never, props as never) : ce('span', { className: props.className }, props.children as never)
export const NFileIcon = (props: { path?: string; kind?: string; size?: number }): ReturnType<typeof ce> =>
  isComp(primitives()?.FileTypeIcon)
    ? ce(primitives()!.FileTypeIcon as never, (props.path ? { path: props.path, size: props.size ?? 20 } : { kind: props.kind ?? 'markdown', size: props.size ?? 20 }) as never)
      : NIcon('DeliverDoc', props.size ?? 18)

export function NInlineEditor(props: { value: string; label: string; onChange: (v: string) => void; onSave: () => void; onCancel: () => void; className?: string }): ReturnType<typeof ce> {
  const E = primitives()?.InlineEditor
  if (isComp(E)) return ce(E as never, props as never)
  return ce('textarea', { className: `dsha-cab-ta dsha-inline-fb${props.className ? ` ${props.className}` : ''}`, rows: 2, 'aria-label': props.label, value: props.value, autoFocus: true,
    onChange: (e: { target: { value: string } }) => props.onChange(e.target.value),
      onKeyDown: (e: { key: string; shiftKey?: boolean; preventDefault: () => void }) => { if (e.key === 'Escape') props.onCancel();
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault();
        props.onSave() } } })
}

export function NDiffBlock(props: { path: string; oldText: string; newText: string; lang: 'zh' | 'en' }): ReturnType<typeof ce> {
  const D = primitives()?.DiffBlock, zh = props.lang === 'zh'
  if (isComp(D)) {
    return ce(D as never, { diffs: [{ path: props.path, oldText: props.oldText, newText: props.newText }], maxLines: 10,
      labels: { copy: zh ? '复制' : 'Copy', copied: zh ? '已复制' : 'Copied', wrap: zh ? '自动换行' : 'Wrap', nowrap: zh ? '不换行' : 'No wrap', collapseAria: zh ? '收起对比' : 'Collapse diff',
        expandAria: (n: number) => zh
          ? `展开剩余 ${String(n)} 行` : `Expand ${String(n)} lines`, collapse: zh ? '收起' : 'Collapse', expand: (n: number) => zh ? `展开 ${String(n)} 行` : `Show ${String(n)} more` } })
  }
  return ce('div', { className: 'dsha-cab-diff' }, ce('div', { className: 'dsha-cab-box keep' }, ce('strong', undefined, zh ? '现行原规矩' : 'Current'), ce('div', undefined, props.oldText)),
    ce('div', { className: 'dsha-cab-box drop' }, ce('strong', undefined, zh ? '刚提出的新规矩' : 'Proposed'), ce('div', undefined, props.newText)))
}

export interface NMenuItem { id: string; label: string; icon?: ReturnType<typeof ce>; disabled?: boolean; danger?: boolean }
export function NMenu(props: { open: boolean; anchor: ReturnType<typeof ce>; items: readonly NMenuItem[]; selectedId?: string; onSelect: (id: string) => void; onClose: () =>
  void; align?: 'start' | 'end'; side?: 'bottom' | 'top'; portal?: boolean; readonly 'data-testid'?: string }): ReturnType<typeof ce> {
  const M = primitives()?.Menu, { 'data-testid': tid, ...rest } = props
  if (isComp(M)) return ce('span', { 'data-testid': tid, style: { display: 'inline-flex' } }, ce(M as never, { ...rest, compact: true } as never))
  return ce('span', { className: 'dsha-card-more', 'data-testid': tid }, props.anchor, props.open
    ? ce('div', { className: 'dsha-card-menu', role: 'menu' },
      ...props.items.map(it => ce('button', { key: it.id, type: 'button', role: 'menuitem', disabled: it.disabled, onClick: () => { props.onSelect(it.id); props.onClose() } }, it.label))) : null)
}

export function NModal(props: { open: boolean; title: string; description?: string | undefined; closeLabel: string; onClose: () =>
  void; footer?: ReturnType<typeof ce>; children?: unknown }): ReturnType<typeof ce> | null {
  if (!props.open) return null
  const M = primitives()?.Modal
  if (isComp(M)) return ce(M as never, props as never)
  return ce('div', { className: 'dsha-modal-fb', role: 'dialog', 'aria-modal': true, 'aria-label': props.title },
    ce('div', { className: 'dsha-modal-card' }, ce('strong', undefined, props.title), props.description ? ce('div', { className: 'dsha-view-muted' }, props.description) : null,
      props.children as never, props.footer ? ce('div', { className: 'dsha-cab-row', style: { justifyContent: 'flex-end', marginTop: '8px' } }, props.footer) : null))
}

export function NRiskConfirm(props: { open: boolean; title: string; description: string; acknowledgeLabel: string; cancelLabel: string; closeLabel: string; confirmLabel: string;
  acknowledged: boolean; disabled?: boolean; onAcknowledgedChange: (v: boolean) =>
  void; onCancel: () => void; onConfirm: () => void }): ReturnType<typeof ce> | null {
  if (!props.open) return null
  const R = primitives()?.RiskConfirmation
  if (isComp(R)) return ce(R as never, props as never)
  return NModal({ open: props.open, title: props.title, description: props.description, closeLabel: props.closeLabel, onClose: props.onCancel,
    children: ce('label', { className: 'dsha-cab-row', style: { fontSize: '12.5px', cursor: 'pointer' } },
      ce('input', { type: 'checkbox', checked: props.acknowledged, onChange: (e: { target: { checked: boolean } }) => props.onAcknowledgedChange(e.target.checked) }), props.acknowledgeLabel),
        footer: ce('div', { className: 'dsha-cab-row' }, NButton({ variant: 'outline', size: 'sm', onClick: props.onCancel, children: props.cancelLabel }),
          NButton({ variant: 'primary', size: 'sm', disabled: props.disabled || !props.acknowledged, onClick: props.onConfirm, children: props.confirmLabel })) })
}

export interface ToastAction { label: string; prefix?: string; onClick: () => void }
interface ToastMsg { seq: number; text: string; tone?: 'success' | 'warning'; actions?: readonly ToastAction[]; holdMs?: number }
let toastQueue: readonly ToastMsg[] = [], toastSeq = 0
const toastListeners = new Set<() => void>()
const emitToast = (next: readonly ToastMsg[]): void => { toastQueue = next; for (const fn of [...toastListeners]) fn() }
export function showCabinetToast(text: string, opts?: { tone?: 'success' | 'warning'; actions?: readonly ToastAction[]; holdMs?: number }): void {
  const item: ToastMsg = { seq: ++toastSeq, text, ...(opts?.tone ? { tone: opts.tone } : {}), ...(opts?.actions ? { actions: opts.actions } : {}), ...(opts?.holdMs ? { holdMs: opts.holdMs } : {}) }
  const deduped = toastQueue.filter(m => m.text !== text), head = deduped[0], native = isComp(primitives()?.Toast)
  // BUG-403: protect an actionable Undo toast at head; in native single-portal mode, replace non-action head immediately instead of hiding newer feedback behind it.
  const next = native && !(head?.actions !== undefined && head.actions.length > 0) ? [item, ...deduped.slice(1)] : [...deduped, item]
  emitToast(next.slice(-4))
}
export function clearCabinetToast(seq?: number): void { emitToast(seq === undefined ? [] : toastQueue.filter(m => m.seq !== seq)) }
export function registerToastOverlay(ctx: ClientContext): void {
  const slots = ctx.slots; if (slots === undefined) return
  function CabinetToastOverlay(): ReturnType<typeof ce> | null {
    const { useEffect, useState } = reactSurface(), [list, setList] = useState<readonly ToastMsg[]>(() => toastQueue), T = primitives()?.Toast, native = isComp(T)
    useEffect(() => { setList(toastQueue); const fn = (): void => setList(toastQueue); toastListeners.add(fn); return () => { toastListeners.delete(fn) } }, [])
    const seqSig = list.map(m => m.seq).join(',')
    useEffect(() => {
      if (native || list.length === 0) return undefined
      const timers = list.map(cur => setTimeout(() => clearCabinetToast(cur.seq), cur.holdMs ?? 3600))
      return () => { for (const id of timers) clearTimeout(id) }
    }, [native, seqSig])
    if (list.length === 0) return null
    const renderItem = (cur: ToastMsg) => {
      const acts = cur.actions?.map(a => ({ ...a, onClick: () => { clearCabinetToast(cur.seq); a.onClick() } }))
      if (native) return ce(T as never,
        { key: `cab-toast-${String(cur.seq)}`, text: cur.text, ...(cur.tone === 'success' ? { tone: 'success' } : { icon: NIcon('Warning', 15) }), ...(acts ? { actions: acts } : {}),
          ...(cur.holdMs ? { holdMs: cur.holdMs } : {}), onDone: () => clearCabinetToast(cur.seq) })
      return ce('div', {
        key: `cab-toast-${String(cur.seq)}`,
        role: 'status',
        'data-testid': 'dsha-toast-fallback',
        className: `dsha-toast-fb ${cur.tone ?? 'warning'}`,
      },
      ce('span', undefined, cur.text),
      ...(acts ?? []).map((a, i) =>
        ce('button', { key: String(i), type: 'button', className: 'dsha-toast-act', onClick: a.onClick }, a.label)),
      ce('button', { type: 'button', 'aria-label': 'Close', className: 'dsha-toast-x', onClick: () => clearCabinetToast(cur.seq) }, '×'))
    }
    // BUG-403: native <Toast> portals all instances to top:40px;left:50%, so render only head sequentially in native mode.
    if (native) return renderItem(list[0]!)
    return list.length === 1 ? renderItem(list[0]!) : ce('div', { className: 'dsha-toast-stack', 'data-testid': 'dsha-toast-stack' }, ...list.map(renderItem))
  }
  ctx.effect(() => { const d = slots.inject('shell.overlay', () => slots.register({ name: 'shell.overlay', id: 'dsh-smart-assistant.toast' }, CabinetToastOverlay as never)); return () => {
    clearCabinetToast(); if (typeof d === 'function') (d as () => void)() } }, 'cabinet-client: toast overlay')
}
