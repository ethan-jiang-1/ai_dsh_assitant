/**
 * Native `conversation.composer` chain participant (`priority: 5`) presenting a calm read-only
 * preview bar when viewing a Cabinet specialist subagent inside the right sidebar or directly.
 *
 * Why `priority: 5`: DSH `conversation.composer` resolves in ascending priority (`ui-subagent`
 * `-10`, `ui-user-questions` `0`, `ui-approval` `1`), so pending approvals and user questions
 * always take precedence while normal continuable Cabinet specialist children stay read-only
 * instead of spawning ghost-branch instructions that bypass the Matter coordinator.
 *
 * @module dsh-smart-assistant/client/conversation/subagent-preview-composer
 */
import type { ReactElement } from 'react'
import { useCabinetState, type CabinetClientStore } from '../contract/api'
import { openSessionAndClose, seatBadge, seatInk } from '../contract/cards'
import type { ClientContext } from '../contract/contracts'
import { tr, useT } from '../contract/i18n'
import { openSeatDirectAndClose } from '../contract/navigation'
import { smBtn } from '../contract/primitives'
import { findCabinetSpecialistChild, type SpecialistChildMatch } from '../contract/role-projection'
import styles from './conversation.module.css'

export interface SubagentPreviewComposerOwner {
  readonly sessionId?: string | undefined
  readonly pendingInteraction?: unknown
  readonly session?: {
    readonly subagent?: {
      readonly address?: {
        readonly parentSessionId?: string
        readonly childSessionId?: string
        readonly mode?: string
      }
    } | null
  } | null
}

export interface SubagentPreviewComposerProps {
  readonly sessionId?: string | undefined
  /** Chain selector result injected by DSH `SlotOutlet` (`scoped-slots.tsx`). */
  readonly matched?: SpecialistChildMatch | undefined
}

function specialistChildKey(state: ReturnType<CabinetClientStore['getSnapshot']>): string {
  const ids: string[] = []
  // BUG-768: the key must cover the seat / matter BINDING too, not only the child ids — a child
  // rebound to another seat or matter has the same id but a different selector result.
  for (const m of state.matters ?? []) {
    for (const [seatId, cid] of Object.entries(m.specialistChildren ?? {})) {
      if (cid) ids.push(`${cid}@${m.matterId}:${seatId}`)
    }
  }
  // Round-2 BUG-722: `findCabinetSpecialistChild` also resolves dispatch-only children; the
  // re-register key must cover that source too or the chain selector never re-runs for them.
  for (const d of [...(state.activeDispatches ?? []), ...(state.recentDispatches ?? [])]) {
    if (d.childSessionId !== undefined && d.childSessionId !== '') ids.push(`${d.childSessionId}@${d.matterId ?? ''}:${d.toSeatId}`)
  }
  ids.sort()
  return ids.join(',')
}

export function selectCabinetSubagentPreview(
  store: CabinetClientStore,
  owner: SubagentPreviewComposerOwner,
): SpecialistChildMatch | null {
  if (owner.pendingInteraction != null || owner.session?.subagent == null || owner.sessionId == null) {
    return null
  }
  return findCabinetSpecialistChild(store.getSnapshot(), owner.sessionId) ?? null
}

export function createSubagentPreviewComposer(
  ctx: ClientContext,
  store: CabinetClientStore,
): (props: SubagentPreviewComposerProps) => ReactElement | null {
  return function CabinetSubagentPreviewComposer({ sessionId, matched }) {
    const [lang, t] = useT()
    const state = useCabinetState(store)
    const match = findCabinetSpecialistChild(state, sessionId) ?? matched
    if (match == null) return null
    const { matter, seat } = match
    return (
      <div
        className={styles.subagentPreviewBar}
        data-testid="dsha-subagent-preview-bar"
        role="region"
        aria-label={tr(
          `${seat.displayName} 只读过程预览`,
          `Read-only preview of ${seat.displayName}'s run`,
          lang,
        )}
      >
        <span
          className={styles.subagentPreviewBadge}
          style={{ background: seat.color || 'var(--dsha-accent)', color: seatInk(seat.color) }}
          aria-hidden={true}
        >
          {seatBadge(seat.badge, seat.displayName)}
        </span>
        <span className={styles.subagentPreviewText}>
          {t(
            `${seat.displayName} 执行过程只读预览 · 如需补充指示，请回到专事或单独对话`,
            `Read-only preview of ${seat.displayName}'s run · Give instructions in the Matter or direct chat`,
          )}
        </span>
        <span className={styles.subagentPreviewActions}>
          {smBtn('outline', t('回到专事', 'Open Matter'), () => {
            openSessionAndClose(ctx, matter.sessionId)
          }, { key: 'matter', 'data-testid': 'dsha-subagent-open-matter' })}
          {seat.disabled !== true
            ? smBtn('primary', t('直接对话', 'Direct Chat'), () => {
              void openSeatDirectAndClose(ctx, store, seat, lang)
            }, { key: 'direct', 'data-testid': 'dsha-subagent-open-direct' })
            : null}
        </span>
      </div>
    )
  }
}

export function registerSubagentPreviewComposer(ctx: ClientContext, store: CabinetClientStore): void {
  const slots = ctx.slots
  if (slots == null) return
  const Component = createSubagentPreviewComposer(ctx, store)
  const mountEntry = (): (() => void) | undefined => {
    const dispose = slots.inject('conversation.composer', () => slots.register({
      name: 'conversation.composer',
      id: 'dsh-smart-assistant.subagent-preview',
      priority: 5,
      select: (owner: SubagentPreviewComposerOwner) => selectCabinetSubagentPreview(store, owner),
    }, Component as never))
    return typeof dispose === 'function' ? (dispose as () => void) : undefined
  }
  ctx.effect(() => {
    let activeKey = specialistChildKey(store.getSnapshot())
    let disposeEntry = mountEntry()
    // Re-register when the specialist child map hydrates or changes so DSH `SlotOutlet`
    // re-runs the chain selector even if a `subagentchat` tab opened before `store.refresh()`.
    const unsub = store.subscribe(() => {
      const nextKey = specialistChildKey(store.getSnapshot())
      if (nextKey === activeKey) return
      activeKey = nextKey
      disposeEntry?.()
      disposeEntry = mountEntry()
    })
    return () => {
      unsub()
      disposeEntry?.()
      disposeEntry = undefined
    }
  }, 'cabinet-client: subagent preview composer')
}
