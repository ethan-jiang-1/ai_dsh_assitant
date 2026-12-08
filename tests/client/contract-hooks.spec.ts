// @vitest-environment happy-dom
/**
 * `useLatest` is the client contract that lets an effect stay keyed on identity primitives while
 * still reading per-render values (see `contract/hooks.ts`). This spec pins the three facts every
 * call site relies on: the ref object keeps its identity, it always exposes the newest render value,
 * and an effect that lists it as a dependency therefore re-runs only when its real keys change.
 */
import { act, createElement, useEffect, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { useLatest } from '../../packages/dsh-smart-assistant/src/client/contract/hooks'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface ProbeProps {
  readonly keyValue: string
  readonly latestValue: string
  readonly runs: { readonly key: string; readonly latest: string }[]
  readonly identities: object[]
}

/** Effect keyed on a primitive, reading a per-render value through the ref — the real call pattern. */
function Probe(props: ProbeProps): ReactElement {
  const latest = useLatest({ value: props.latestValue })
  props.identities.push(latest)
  useEffect(() => {
    props.runs.push({ key: props.keyValue, latest: latest.current.value })
  }, [props.keyValue, latest])
  return createElement('span', { 'data-latest': latest.current.value })
}

describe('useLatest', () => {
  let root: Root | undefined
  let host: HTMLDivElement | undefined

  afterEach(() => {
    if (root != null) act(() => { root?.unmount() })
    host?.remove()
    root = undefined
    host = undefined
  })

  const render = (element: ReactElement): void => {
    if (root == null) {
      host = document.createElement('div')
      document.body.appendChild(host)
      root = createRoot(host)
    }
    act(() => { root?.render(element) })
  }

  it('keeps one ref identity, exposes the newest value, and re-runs only when its real key changes', () => {
    const runs: { key: string; latest: string }[] = []
    const identities: object[] = []
    const props = (keyValue: string, latestValue: string): ProbeProps => ({ keyValue, latestValue, runs, identities })

    render(createElement(Probe, props('a', '1')))
    expect(host?.querySelector('span')?.getAttribute('data-latest')).toBe('1')
    expect(runs).toEqual([{ key: 'a', latest: '1' }])

    // Same key, newer latest value: no re-run (this is what prevents refetch storms), newest value visible.
    render(createElement(Probe, props('a', '2')))
    expect(host?.querySelector('span')?.getAttribute('data-latest')).toBe('2')
    expect(runs).toEqual([{ key: 'a', latest: '1' }])

    // Real key change: exactly one re-run, which observes the newest value.
    render(createElement(Probe, props('b', '3')))
    expect(runs).toEqual([{ key: 'a', latest: '1' }, { key: 'b', latest: '3' }])

    // Identity is what makes listing the ref as a dependency honest: it must never be rebuilt.
    expect(identities.length).toBeGreaterThanOrEqual(3)
    expect(identities.every(item => item === identities[0])).toBe(true)
  })
})
