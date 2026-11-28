/** Reactive zh/en UI localization bound to DSH `ctx.locale`. */
import type { ClientContext } from './contracts'
import { reactSurface } from './runtime'

export type ProductLang = 'zh' | 'en'
const holder: { source?: ClientContext['locale']; readonly listeners: Set<() => void> } = { listeners: new Set() }

export function resolveProductLang(active: string | undefined): ProductLang {
  return typeof active === 'string' && active.trim().toLowerCase().startsWith('en') ? 'en' : 'zh'
}
export function currentProductLang(): ProductLang {
  const fromSource = holder.source?.getSnapshot?.().active
  if (typeof fromSource === 'string' && fromSource.trim() !== '') return resolveProductLang(fromSource)
  if (typeof document !== 'undefined' && typeof document.documentElement?.lang === 'string' && document.documentElement.lang.trim() !== '') {
    return resolveProductLang(document.documentElement.lang)
  }
  return 'zh'
}
function notify(): void { for (const fn of [...holder.listeners]) fn() }
export function bindLocaleSource(locale: ClientContext['locale']): () => void {
  holder.source = locale
  const unsub = locale?.subscribe?.(() => notify())
  notify()
  return () => { unsub?.(); if (holder.source === locale) { holder.source = undefined; notify() } }
}
export function useProductLang(): ProductLang {
  const { useEffect, useState } = reactSurface()
  const [lang, setLang] = useState<ProductLang>(currentProductLang)
  useEffect(() => {
    const sync = (): void => { const next = currentProductLang(); setLang(prev => (prev === next ? prev : next)) }
    sync(); holder.listeners.add(sync)
    return () => { holder.listeners.delete(sync) }
  }, [])
  return lang
}
export function tr(zhText: string, enText: string, lang: ProductLang = currentProductLang()): string {
  return lang === 'en' ? enText : zhText
}
